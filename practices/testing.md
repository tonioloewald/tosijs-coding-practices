# Testing

Default runner: **`bun test`**. Test files: colocated `*.test.ts` (or `*.test.tjs`) next to
their source in `src/`. Configure via `bunfig.toml`. This is the baseline across the whole
ecosystem — every project that has a suite uses it.
— seen in: tosijs, tosijs-ui, tosijs-product, tosijs-3d, tosijs-schema, kith-email, lukko, tosijs-editor, tjs-lang, loewald-dot-com, haltija

## Append-only global state makes probes contaminate each other

A module-level, append-only set — a secret-path registry, a seen-cache, a
registration map — is shared by every test in the process. Two probes that use
**the same key** are not independent: the first one's write is still there when
the second runs, and the second silently measures the first.

This produced a false result that survived a whole review round. Five probes of
a secrecy fix all used the state path `z.v`; probe 1 legitimately leaked, probe
2 marked `z.v` secret, and probes 3–5 then reported "covered" because they were
reading probe 2's mark. Three of those conclusions were wrong, and they were
used to decide what to fix.

**Give every probe its own key** — `p1`, `p2`, … generated per call — and the
contamination disappears. If a suite cannot do that, it must reset the global
between tests; if the global is deliberately append-only (as an audit trail
often is), per-key isolation is the only option.

The tell is an ordering dependency: shuffle the probes, and contaminated
results move with the order. Worth trying whenever a batch of results looks
suspiciously uniform.

## Run

```bash
bun test                    # everything
bun test src/foo.test.ts    # one file
bun test src/               # unit tier only (when integration lives elsewhere)
```

- **Judge a run by its exit code or its `N fail` line — never by its last line.** `bun test`'s
  last line is `Ran N tests across M files`, printed identically whether 0 or 20 failed, so
  `bun test | tail -1` reads a red suite as green. Use `bun test && …`, or
  `bun test 2>&1 | grep -E '^ *[0-9]+ (pass|fail)'` when you want the summary. In tosijs-3d
  0.8.3 a schema drift gate caught two new attributes and two commits landed red because the
  check was `tail -1`; nobody saw it until the release build. — seen in: tosijs-3d
  (`v0.8.2..3d35a29c`)
- **Never scope the unit lane with a `*.test.ts` glob** (`bun test src/*.test.ts`). A glob matches
  only the top-level files and silently skips every test in a subdirectory — no error, exit 0, a
  green run that never ran. A bare directory (`bun test src/`) or bare `bun test` **recurses**; use
  those. In tosijs-ui the glob form skipped ~126 tests across whole features. — seen in: tosijs-ui
- **Check whether `bun run build` runs the tests — in some repos it does and in others it does
  not, and assuming wrong means shipping a red suite.** `grep '"build"' package.json`, then read
  the script it points at.
  - **tosijs: yes.** `build` is `bun bin/site.ts --build`, and `bin/site.ts:49` runs
    `await $\`bun test src/\`` — a red suite blocks the release build.
  - **haltija: no.** `build` is `bun run scripts/build.ts`, which type-checks and bundles and never
    invokes a test runner. Its two `process.exit(1)` paths are an ownership-marker check and
    `node --check`. Running `bun run build` there tells you nothing about the tests.
  Do not substitute this check for CI either: haltija has **four** gated workflows, and tosijs and
  tosijs-ui each have `ci.yml`. See `releasing.md` step 3 (which calls the "build runs the tests"
  assumption "the most dangerous sentence in this file") and `review.md`'s lane enumeration.
  — seen in: tosijs (true), haltija (false)
- **An assertion that scrapes its own input must first assert the scrape found something.**
  Otherwise a format change turns it into `expect([]).toEqual([])` and it goes green forever. Two
  shapes seen in one haltija cycle: a parity check whose regex never matched the real output, and a
  flag-registry check whose regex found **zero** literals under `bun test` while working under
  `node` — Bun's transpiler re-emits single-quoted strings as double-quoted. Better still: import
  the authoritative data instead of re-deriving it from formatted output. — seen in: haltija
- **An error message almost always contains the identifier you searched for.** `toContain(name)` is
  satisfied by `"No commands matching 'name'."`, so assert the failure string is ABSENT too. In
  haltija this let a test certify the very bug its fix was written for. — seen in: haltija
- **Assert on the identifier the payload actually carries.** Two haltija tests asserted on a DOM
  `id` against JSON nodes that have never carried one; one of them passed under a mutation that
  deleted the guard entirely. — seen in: haltija
- **A fix's own test, written in the same sitting by the same author, inherits that author's
  misunderstanding.** Four vacuous assertions in one haltija cycle were found by mutation testing
  and none by re-reading. If a regression test has never failed, it is unproven: break the fix on
  purpose and watch the test go red before you trust it. — seen in: haltija
- **A regression test for a CONFIRMED bug can still fail to reproduce it — and that is a
  different failure from a vacuous assertion.** The mutation rule above catches tests that
  assert nothing. This catches tests that assert something true, about a precondition the
  bug does not actually require. In one tosijs-styled-editor remediation, **four of nine**
  regression tests — every one written against a bug that had been independently verified,
  with a reproduction in the review report — passed against the unfixed code. Each had
  reconstructed the wrong trigger:

  | the bug (real, reproduced) | what the test set up instead |
  | --- | --- |
  | `insertBefore` throws when a mark's saved anchor is another, still-detached mark | two marks separated by a real space — which `normalize()` never collapses, so they never became adjacent |
  | a stale `customError` survives a document replacement | asserted the *error list* was empty, which it is either way; the surviving state was on `internals`, unreachable in the unit lane |
  | an unbounded LCS table is built from a remote response | inputs with no common tokens, so the capped and uncapped paths return the identical `[delete, insert]` |
  | a rejected callback escapes the undo bookkeeping | asserted on state the partial work had already written, not on the bookkeeping that was skipped |

  The pattern: **each test asserted a consequence the bug shares with correct behaviour.**
  Reproducing a bug in a debugger and reproducing it in a test are different skills, and
  confidence from the first does not transfer to the second. So the mutation check is not
  only for tests you doubt — run it on the ones you are sure of, because certainty about
  the *bug* is what makes you careless about the *test*. Cost here: four rewrites, caught
  only because falsification was run as a habit rather than on suspicion.
  — seen in: tosijs-styled-editor

- **Assert the precondition the bug needs, in the test, before asserting the behaviour.**
  The concrete fix for the above. If the bug requires two elements to be siblings, assert
  they are siblings; if it requires a caret to split a text node, assert the node count
  went up. A test that cannot state its own trigger has not established it.
  ```js
  expect(marks[0].nextSibling).toBe(marks[1])   // the precondition this test is ABOUT
  expect(() => el.value).not.toThrow()          // the behaviour
  ```
  — seen in: tosijs-styled-editor

- **A CHECK YOU HAVE NOT WATCHED FAIL IS NOT A CHECK.** The mutation rule above
  is stated for tests; it applies at least as hard to **gates** — build steps,
  publish hooks, CI lanes — because a gate is written once and then trusted
  forever, and unlike a test nobody re-reads it. Six gates written in a single
  tosijs release week reported safety they had never established:

  | the gate | why it was vacuous |
  | --- | --- |
  | "every `exports` target exists" | used `existsSync` — the **working tree**, not the commit. Went green over a commit whose bundles a dev run had deleted. |
  | "every public type is importable" | regex-scanned a file that turned out to be a **24-line re-export stub**; compared two near-empty sets and still passed after the type was deliberately deleted. |
  | same gate, v2 | *used* each type rather than importing it — arity errors on generics, so it failed for a reason unrelated to the thing under test. |
  | "all non-markdown files are idempotent" | ran from the wrong directory: **"checked 0 files, unstable: 0."** |
  | `exerciseContract()` (shipped, public) | classified refusals by substring-matching their prose; a message rewrite made a suite of pure counterexamples return `{passed: 2, failed: 0}`. |
  | three new regression tests | fixture placed where the code under test never looked; a class chain where every level exercised the same branch; an element that was never wired, so the assertion examined nothing. |

  Three corollaries, each of which cost real time:

  - **Assert on the artifact a consumer resolves**, not a convenient proxy —
    `git ls-files` not `ls`; the built `.d.ts` not the source compiling.
  - **Any check with a scope query needs a floor assertion**
    (`expect(filesChecked).toBeGreaterThan(50)`). "Scope is a silent
    parameter" — seen independently in tosijs-3d-ensemble, whose peer-range
    check guarded one of three peers and said nothing about the other two.
  - **Prefer `test.skipIf` to an early `return`.** A silent skip is the one
    form of skip nobody notices.

  And the inverse failure, which is just as disabling: **a gate that cannot go
  green.** `prettier --check` on a file whose printer is not idempotent is
  unsatisfiable — `--write` then `--check` still fails — so it reports "not
  formatted" when the truth is "cannot be formatted", and whoever meets it
  disables it. Verify a new gate goes **both** red and green before trusting
  it. — seen in: tosijs (1.10.x), corroborated in tosijs-3d-ensemble

- **Findings deserve the same standard as gates: verified by observation, not
  by inspection.** A pre-release review reported that nothing executed tosijs's
  live ` ```js ` doc fences. False — the doc runner emits an implicit
  `example loads without error` per fence, which is why the test total exceeded
  the ` ```test ` fence count. Proved in ninety seconds by injecting an
  undefined call and watching both engines go red; acting on the finding would
  have meant building a second lane duplicating the first. The finding came
  from reading a source comment rather than running the thing. — seen in: tosijs

- **Never judge a run by a truncated tail.** `| tail -n` shows the summary and hides the failure
  lines above it; a pipeline's `$?` is the LAST command's, so `cmd | head` reports head's exit code.
  Assert on the failure/error count, or read the whole output. Three haltija commits merged on a red
  Playwright gate this way. Recurred in tosijs: gates and the commit were run as
  one command, the test tail read as green, and a commit landed with eslint red.
  — seen in: haltija, tosijs
- Capture noisy runs once, query many times: `bun test 2>&1 | tee /tmp/test-results.txt`
  then grep for failures. — seen in: tjs-lang

## DOM testing with Happy DOM

Web-component and DOM tests run under **Happy DOM**, registered via a `bunfig.toml` `[test]`
preload. **Use the published one** (tosijs-ui 1.15.5+; needs `happy-dom` installed):

```toml
[test]
preload = ["tosijs-ui/test-setup"]
```

Don't copy a `test-setup.ts` from another repo: the copies drifted three ways (tosijs-virta's was
a copy of tosijs-editor's, itself behind tosijs-ui's), and a fix to one reached none of the
others (tosijs-ui#170). If a global you need is missing, add it upstream. — seen in: tosijs,
tosijs-ui, tosijs-product, tosijs-editor, tosijs-virta

Known limitations to design around (each one is a recurring, non-obvious time-sink):

- **No `:scope >` selector** — iterate children manually instead.
- **`offsetWidth`/`offsetHeight` return `0`** — mock when layout matters:
  `Object.defineProperty(el, 'offsetHeight', { value: 300, configurable: true })`.
- **Slotted events skip the shadow root** — in a browser, an event from a light-DOM node
  slotted into a shadow root passes through that root (its slot and the ShadowRoot are on the
  path); in Happy DOM it does not. A unit test of shadow-root listeners or delegation passes
  for slotted content while the browser runs the handler twice. Cover slotted event paths in
  a browser lane. Filed upstream as happy-dom#2623 (2026-11-18, against 21.0.4). — seen in: tosijs (1.10.12 review B1)
- **Throttled/debounced handlers are unreliable** — call the underlying method directly
  (e.g. `lb.update()`) rather than dispatching an event and waiting.
- **DOM globals aren't auto-exposed under Bun** — a preload must instantiate the Happy DOM
  `Window`, patch missing error constructors (`SyntaxError`/`TypeError`/`RangeError`), and
  copy an explicit allow-list of DOM globals (`HTMLElement`, `customElements`,
  `MutationObserver`, …) onto `globalThis`, binding window methods (`getComputedStyle`,
  `requestAnimationFrame`, `fetch`). `tosijs-ui/test-setup` does all of this.
  — seen in: tosijs-editor, tosijs

## Async state settling

After mutating observant state, wait for pending observers/DOM updates before asserting.
In tosijs: **`await updates()`**. Do not assert synchronously after a state change — `touch()`
is batched (setTimeout), so the DOM reflects changes on the next tick, not immediately.
— seen in: tosijs, tosijs-ui

- WebXR suspends `requestAnimationFrame`, which freezes tosijs's rAF-batched binding flush —
  `await updates()` **before** `enterXRAsync` or a stranded render flag freezes bindings for
  the whole session. — seen in: tosijs-3d

## Proxied vs. raw in tests

- List/array bindings need **proxied** arrays (they carry path metadata), not raw arrays —
  read them from the proxy (`xin['path.to.array']`), don't construct a bare `[]`. — seen in: tosijs
- `for…of` over a proxied array yields proxied items (mutations observe); `forEach`/`map`/
  `filter` pass raw items (mutations are silent — call `touch()`). — seen in: tosijs

## Test pure logic in isolation

The strongest testability discipline in the ecosystem: **extract non-trivial computation into
a pure, dependency-free, deterministic module and unit-test it headlessly.** Keep the engine /
browser / IPC / framework bridge in a separate file.

- Feed plain data in, assert data out — no `localStorage`, Tauri bridge, Babylon, DOM, or
  network. Advance time only via an explicit `dt`/`tick`, never `Date.now`/`Math.random`; mint
  ids from a counter. Determinism makes state models reproducible and lets a headless driver
  run them (the pure integrator that drives live behavior is the SAME one prediction/tests use).
- When source depends on browser/IPC globals, **extract the pure algorithm into its own
  module and import it from both the source and the test** (the tosijs-3d three-file split is
  the reference shape). Copying the algorithm *into* the test file — the old form of this
  rule, retired by the 2026-09 audit — is the severed-propagation defect lens 9 exists to
  catch: when the tested copy isn't the shipping copy, fixes reach nobody (the recorded
  instance: `bin/hj.mjs` drifting from the tested `src/sessions.ts`). A copy-in-test is
  acceptable only as a spike, with extraction as the recorded follow-up.
- Concentrate coverage on the deterministic core (interpolation, clamping, easing, waypoints,
  ballistics) — full scroll/layout/render choreography is impractical to unit-test, so don't try.
— seen in: tosijs-3d, kith-email, tosijs-product, loewald-dot-com

## A stand-in keeps the real object's guards, spelled as the real code spells them

A fake that is simpler than the real object passes the tests the real object would fail.
tosijs-3d-ensemble's animation-transport fake let `goToFrame` seek whatever its state, so a
scrub that never reached a fresh group passed for a release; Babylon ignores `goToFrame`
until the group has played. The fix then added the guard to the fake as `isStarted: false`
and tested `isStarted === false`, and passed again, while the browser failed: Babylon never
initialises `_isStarted`, so a group never played reads **`undefined`**. Two rules:

- **Read the real implementation before writing the stand-in**, and copy its guards and its
  initial state, not your idea of them (`grep` the field's assignments: if the constructor
  never sets it, the stand-in must not either).
- **One driven check against the real thing** for every behaviour a fake carries: the browser
  run is what caught both of the above. — seen in: tosijs-3d-ensemble `v0.9.0..4845fc3f` (review M2)
- **A hook that reads what the code under test writes must read it in the fake too.** The
  ensemble editor's drag asked a `worldOrigin` hook where the piece was, every frame, and the
  editor answered with the live body: the body the drag itself was moving. Every drag test
  stubbed the hook as `[0, 0, 0]`, a constant, so the loop that existed in the editor did not
  exist in the test. In the editor the drag read its own movement as the pointer coming back,
  and a drag that paused before letting go committed nothing, since 0.1.0, with every test
  green. If production closes a loop through a hook, the fake closes it too (read the state
  the code writes), and one of the tests holds still for a few frames. — seen in: tosijs-3d-ensemble `0610adf5..8e71d0e8`
- **A fixture standing in for a real component reproduces its STRUCTURE, and is
  mutation-checked against the narrowing someone would plausibly make.** A test row
  labelled "like tosi-field" nested its password field one level shallower than the real
  component (label > input against label > span > input), so a check narrowed to "a
  direct child, or a label's child" passed every row while the real field leaked. Copy
  the real nesting, then break the code in the plausible narrower way and watch the row
  go red. — seen in: tosijs (v1.10.15..3bcc4ed5, 1.11.0 re-review)

## Keep test tiers separate; never mix runtimes

Unit, integration, and browser/E2E tests have different runners and must not bleed together.

- **Unit** (`bun test src/`, self-contained) vs **integration** (`bun test tests/`, needs a
  running server) — split via package.json scripts. — seen in: haltija
- **Never import Bun-only APIs into a Node/Playwright test.** Playwright runs on Node, not Bun;
  a leaked Bun import fails with `Cannot find package bun`. Gate Playwright by filename
  (`testMatch '**/*.playwright.ts'` / `tests/*.pw.ts`). This is the single most common source
  of test failures where it applies. — seen in: haltija, tosijs-ui
- **Skip-guarded integration tests pass vacuously** (`expect(true).toBe(true)`) when the
  emulator/server is down — a green suite does NOT mean they ran. Name them distinctly
  (`*.integration.test.ts`) and actually stand up the dependency to exercise them. — seen in: loewald-dot-com
- **Type-level tests are not runtime tests.** Keep them in a separate `*.types.ts` file checked
  only by `tsc --noEmit`, using `assertType<T>()` no-ops + `@ts-expect-error` (positive AND
  negative). Running that file under `bun test` is a category error — it asserts compile-time
  failures. — seen in: tosijs-schema

## Testing model-dependent code (LLMs): three lanes by what each proves

"LLM tests" tend to congeal into one slow, non-deterministic bucket that gets `SKIP`-ed
exactly when it matters — so the code you own goes untested and the model behavior you care
about goes unmeasured. Split them by **what each actually proves**:

1. **The client you own → deterministic, and in the normal loop.** Your HTTP/SDK wrapper —
   request shape, response parsing, error mapping — has nothing to do with what the model
   *says*. Test it against a **fixture server** (a real localhost socket returning canned
   responses; inject the base URL), so it's fast and needs no live model. Leaving this to run
   *only* when the model is up is backwards: it's the part most likely to break on an API-shape
   drift, and the part a model can't help you verify.
2. **A live smoke → the irreducible "still works against reality."** One or two tests that
   actually hit the model and assert **shape** (a non-empty string, a vector of plausible
   length), never content. This is the only thing that needs a live model in the gate; keep it
   tiny (share one audit/handshake across the cases).
3. **Model *behavior* → an advisory lane, measured as a rate, never a hard gate.** Whether the
   model can do the thing (write valid code, classify, follow the format) is non-deterministic
   and un-mockable — a mock just re-tests your parser. Run **N samples against a pinned model**
   and assert nothing on the rate: **report** a success rate vs a bar and let it inform, don't
   block. A bad model afternoon is variance, not a code regression, and a non-deterministic hard
   gate trains everyone to `--no-verify`.

**Anti-pattern to name and kill: the k-of-n retry mask.** `withRetry({ maxAttempts: 3,
minSuccesses: 1 })` "passes" at a **33%** success rate — it cannot tell a healthy 90% from a
degraded 35%. If you are retrying to hide flakiness, you have converted a measurement into a
coin flip. When the thing under test is inherently probabilistic, **measure the probability**
(lane 3) instead of retrying until it's green. — seen in: tjs-lang

## Integration / E2E needs a live target — start it yourself

Integration and browser tests do **not** auto-start their dependency:

- Spin up the real thing rather than mocking: spawn the actual binary on a dedicated test port
  and poll a status endpoint (`fetch('/status')`) until ready. Catches real wire/protocol
  regressions. — seen in: haltija
- E2E should **own its target**: a dedicated test port, `reuseExistingServer: false`, and any
  dev-only overlay disabled — so it never adopts (or asserts against) a differently-configured
  dev server a developer happens to have running. Tests reference `baseURL`, never a hard-coded
  port. — seen in: tosijs-ui (Playwright config spins up its own server on 8799 with the haltija
  dev overlay off; a reused shared server would inject a DOM CI never sees)
- **Turning the overlay off is an env var, and nothing sets it for you locally.** tosijs-ui's
  dev server disables haltija only for `HALTIJA_DEV=0` (or `false`) or `CI=true`, and the
  ecosystem runs browser lanes LOCALLY, so a project with `haltijaDev: true` gets a Playwright
  server that joins whatever haltija is on 8700/8701 (another project's) or spawns one. Put
  `HALTIJA_DEV=0` in the `webServer` command, and set `reuseExistingServer: false`
  unconditionally (`!process.env.CI` reuses a stray server on every local run, and a release
  attestation then records a server nobody built from this tree). — seen in: tosijs-3d-ensemble `v0.9.0..4845fc3f`
  (0.10.0 review m4; tosijs-ui #4467 asks for a real test mode)
- Emulator-backed tests run **compiled** code — rebuild (`cd functions && bun run build`) and
  restart the emulator after editing, or you're testing stale output. — seen in: loewald-dot-com
- **A dedicated port must be dedicated across the whole ECOSYSTEM, not just within one repo.**
  The bullet above is right and still let two repos collide: tosijs and tosijs-ui both defaulted
  their Playwright lane to **8799**, so a lane running in one made the other fail — and it
  failed as `NS_ERROR_CONNECTION_REFUSED` on every test, which reads like a broken dev server,
  not like a port conflict. (Playwright's own "port is already used" check only fires when the
  neighbour is up at *launch*; start after it and you get the confusing failure instead.) Give
  sibling repos distinct defaults, or let the config pick a free port, and always honour an
  `E2E_PORT` override so a human can escape without editing config. — seen in: tosijs, tosijs-ui

## A browser test that reads `dist/` tests what the lane's server built: find out what that is

*(tosijs 1.10.3; corrected at 1.10.13, covers tosijs `v1.10.12..28b1babb`.)* A `.pw.ts` that
serves a built bundle to the page —

```ts
const moduleSource = readFileSync(join(__dirname, '..', 'dist', 'module.js'), 'utf-8')
await page.route('**/__test/module.js', (r) => r.fulfill({ body: moduleSource }))
```

— reads whatever is on disk *when Playwright loads the test file*, and Playwright's
`webServer` has started a dev server first. What that server leaves in `dist/` is a property
of the project's build script. Both answers occur, sometimes in one project:

- **It rebuilt the bundle from the working tree.** tosijs does this for the bundles its dev
  run builds (measured at 1.10.13: with a fix uncommitted, `dist/module.js` after a lane run
  held the fix and the committed copy did not). The lane is then testing your uncommitted
  source, so **a green lane on a dirty tree says nothing about the commit.** Commit, then run
  the lane.
- **It restored the committed bundle.** True of any artifact the dev run does not rebuild
  (tosijs's two experimental bundles), and of every bundle under a watch rebuild that wipes
  and restores without rebuilding. The lane is then testing the last commit, and a
  *tripwire*, a test asserting a defect still exists, goes green against it.

**Do not reason about which; run the experiment.** Stash the fix, run the spec and watch it
go red; restore the fix and watch it go green. No commit is needed, it takes two minutes,
and it is also the spec's recorded red run. If the result does not flip, the lane is not
reading what you think it is.

This section said for two months that tosijs was the second kind, from one tripwire that
passed against a committed bundle. The build code was the same then, the measurement was
never explained, and it does not reproduce. A confident note with a "Measured:" line in it
was wrong, and was believed, because nobody re-ran it.

> **Build → commit → browser lane → build again** is the safe order either way: the commit
> makes the lane's result a statement about the commit, and the second build restores
> whatever the lane's server replaced with a committed copy.

Two things make this nastier than ordinary staleness:

- **A stale bundle fails in the safe-looking direction.** It usually lacks your
  change, so a test of new behaviour goes red and you investigate. A tripwire
  goes **green**, and green is the answer you were hoping for.
- **Nothing in the run mentions it.** The dev server logs a restore; the
  Playwright output does not, and the two scroll past in the same terminal.

### A defect that depends on the browser's language needs a browser with that language

*(tosijs 1.10.13, covers `v1.10.12..28b1babb`.)* `toLocaleLowerCase()` and
`toLocaleUpperCase()` follow the browser's language. In Turkish and Azerbaijani `I`
lower-cases to dotless `ı`, so a camelCase-to-kebab helper that used them emitted
`align-ıtems` for every user of Firefox or Safari in that locale, for four years, with a
green suite: no unit environment has a locale.

- **Identifiers are converted with `toLowerCase()` / `toUpperCase()`.** The locale forms are
  for text a person reads.
- **Unit lane:** override the two `toLocale*` methods to call the engine's own Turkish
  mapping (`toLocaleLowerCase.call(this, 'tr')`) and assert the public output, with a control
  assertion that the override bites. Add a source guard that fails on a `toLocale*Case(` call
  in library code outside doc examples: the fix is two method names, so the regression test
  is their absence.
- **Browser lane:** `test.use({ locale: 'tr-TR' })`. Playwright's locale changes case mapping
  in **Firefox and WebKit and not in Chromium** (nor does `--lang`), so read the control in
  the page (`'I'.toLocaleLowerCase()`), skip on Chromium with the reason stated, and FAIL on
  the other two if the control stops holding. A spec that passes where the environment
  cannot show the defect proves nothing. — seen in: tosijs

**The same server also writes the COMMITTED site.** In a tosijs-ui/site project
the webServer is `bun bin/site.ts`, which rebuilds `outputDir` (`docs/`, the
committed, Pages-served tree) on every run. A browser run overlapping a source
edit, or a release-doctor pass, leaves `docs/` modified or half deleted, and
then fails the artifact-freshness check for a reason that has nothing to do with
the release (twice in tosijs-3d-ensemble 0.8.x). Give the test server its own
output: `outputDir: process.env.SITE_OUT || 'docs'` in `site.config.ts`, and
`SITE_OUT=.test-site` in the webServer command, ignored by git and prettier.
Check it with file times, not `git status`: an identical rebuild leaves the
status clean while still writing every file. Measured there: 0 files under
`docs/` newer than a marker after a run, 1911 under `.test-site/`. — seen in:
tosijs-3d-ensemble (e7155754)

The general rule is the one already here — *assert on the artifact a consumer
resolves* — with a timing clause attached: **make sure that artifact is the one
you think it is at the moment the test reads it.** If in doubt, have the test
assert a marker it knows should be present (a version string, a new export) and
fail loudly if the bundle is older than the source.

### Second instance: a committed WEB ROOT, and the remedy above is what caught it

*(tosijs-styled-editor 0.7.0, `e32bed1..c301dcb`.)* Same trap, different
artifact, and worth recording because the first instance was already written
down here. In every `tosijs-ui/site` project `docs/` is the generated web root
**and it is committed** — so a dev server has something to serve the instant it
binds. The browser lane's readiness probe fetched a page, got an answer, and
started testing.

**Readiness is not freshness.** The probe proves the server responds; it says
nothing about whether what it serves is this working tree. Every touch
affordance in the editor was redesigned in `src/`, the whole lane went **green**,
and the bundle under test still contained an element the source no longer
creates. Eleven tests passed against the previous release's build.

Two notes:

- **It was caught by the precondition this section already prescribes.** One new
  test asserted that the element it was about to measure exists, and that is the
  only thing that failed. Writing the remedy down did not apply it — the lane had
  gone green for three releases.
- So make it structural: **every describe that drives a browser carries a
  precondition asserting its subject is present.** A lane that cannot see what it
  measures reports zero failures, which is indistinguishable from passing. (The
  same repo's doc-fence lane already does this, for the same reason: "if the
  examples never upgrade, every page reports zero failures and this lane is a
  green light that checked nothing.")

The fix is one step in the harness, not a rule for the operator to remember: the
lane rebuilds before it tests. ~2.5s against a 38s lane.
— seen in: tosijs, tosijs-styled-editor

### Third instance, and it is why the rule above is not enough: a browser lane must be able to FAIL

*(tosijs-styled-editor 0.7.0, `v0.6.1..2bc7fc5`.)* The remedy above shipped, the
lane rebuilt, **and the same lane was blind again one release later** — found
by a pre-release review, not by the lane. The affordance tests passed with the
function under test replaced by a stub that ignored its input entirely.

The precondition recommended above *was in place*. It asked whether the subject
EXISTED. It did — a thousand pixels outside the scrolling viewport the probe was
measuring against, so every placement hit the same terminal clamp, produced a
byte-identical result for five different inputs, and "the menu does not overlap
the selection" was true of any menu anywhere. A second cause compounded it: the
element transitions its position over 0.1s and the probe measured synchronously,
so each assertion compared one case's geometry against the PREVIOUS case's.

So, three rules, and only the third is self-enforcing:

1. **A probe must assert its subject is inside the viewport it measures
   against**, not merely present. "Exists" and "is measurable" are different
   claims, and a lane that confuses them reports zero failures.
2. **Read the value the code WROTE** (`style.top`), or switch the transition
   off. A rect under a CSS transition is asynchronous; waiting a guessed number
   of milliseconds is the worse answer, because it passes on a slow machine and
   flakes on a fast one.
3. **Gut the thing under test and confirm the lane goes red.** This is the only
   one that does not depend on a reviewer thinking to look — and in this repo it
   is now mechanical: the falsification lane (`bin/falsify.ts`) grew a
   `lane: 'browser'` flag, having previously run the unit suite and nothing
   else. It had been reporting "26/26 guarantees guarded" while **no browser
   guarantee was reachable by it at all.**

The general shape, which is the thing to carry: *an assertion that cannot
distinguish the code being right from the code being absent is not a test, and
test COUNT measures neither.* The cheapest detector is destructive and takes one
minute. Run it when you write the lane, not when someone asks.
— seen in: tosijs-styled-editor

## Browser lanes run locally and are attested — not in CI

**Owner's rule:** _"You can just do the tests locally and attest to the checksummed tarball.
This is becoming a pattern and running tests of user facing code in CI is a black hole."_

Tests of user-facing code (Playwright, anything rendering WebGL) do **not** go in CI. They run on
the developer's machine while working, and at release they are declared
`releaseDoctor.attestedLanes` and run by [`tools/attest.ts`](../tools/attest.ts), which records
the sha256 of every file the package ships. `publish.yml` stages only a tarball whose files match.
CI keeps what means the same thing on a runner as on a laptop: unit tests, typecheck, build
reproducibility, format, drift guards.

Why it is a black hole, measured in tosijs-3d-ensemble on one day (2026-09-26): a runner's WebGL is
SwiftShader on 4 vCPUs, and SwiftShader scales with cores (18 on the laptop). A sample scene could
not render ONE frame for a screenshot in six minutes; a test taking 17 s locally took 90 s and
passed or failed on runner variance; the re-parent lane called trips "dead" that the laptop
measured as slow. The day went on CI time budgets, CI-only skips and a four-commit bisect, and
none of it changed the product. It also produced a false conclusion — a "10x regression" that was
a comparison against a run in which the test had been skipped.

- **When a browser test fails only on CI, do not tune it for CI.** Run it locally; that is the
  environment the claim is about (a real GPU and a real user are closer to the laptop).
- **Green CI says nothing about a scene.** Before claiming one works, run the browser lanes.
- **A lane without a runner still needs an owner and a gate**, or it rots, which was the original
  argument for CI. The attestation is that gate, at the only point where it matters.

— seen in: tosijs-3d-ensemble

## A "ready" check the empty start state already passes is not a baseline

A browser test that waits for "everything built" before taking a baseline
(`built.pieces.size >= ensemble.pieces.length`, a stable mesh count) can be
satisfied by the page's EMPTY initial state: 0 of 0 is built, and 3 meshes hold
still. Under load the baseline is then taken before the document arrives, and
the test blames whatever it does next for the difference. Wait on the NAMED
document with a non-zero count (`ensemble.name === "pirate-cove"` and its
pieces built), not on "settled". — seen in: tosijs-3d-ensemble, twice (the
re-parent baseline before 0.4.0; rapid-edits.pw.ts at 0.5.2, 3 meshes vs 74 in
1 run of 4). Covers tosijs-3d-ensemble v0.5.1..724528b.

## Finding a leak: per-trip metrics, a control, WeakRefs, then retainers

A test that gets steadily SLOWER over repeated trips is measuring a leak until
shown otherwise. Four steps, cheapest first, each narrowing the next:

1. **Per-trip metrics after a forced GC.** CDP `HeapProfiler.collectGarbage`, then
   `Performance.getMetrics`: `Nodes` and `JSEventListeners` per round trip. Linear
   growth is a leak; a flat line is not.
2. **A control.** The same round trip to a page WITHOUT the suspect component. Flat
   there and growing here puts the leak in the component, not the router or the
   doc system.
3. **WeakRefs.** Before leaving, hold `new WeakRef(x)` to the component, its scene,
   its engine, one of its nodes; after leaving and GC, see which still `deref()`.
   "Disposed but alive" (the engine says `isDisposed` and is still reachable)
   means something holds a REFERENCE, not that teardown failed.
4. **Retainers.** Take a heap snapshot (`HeapProfiler.takeHeapSnapshot`) and run
   [`tools/heap-retainers.ts`](../tools/heap-retainers.ts) for the shortest strong
   path from a GC root. A module-scope `Set` or `Map` of callbacks is the usual
   answer: something registered, nothing unregisters.

Measured in tosijs-3d-ensemble (2026-10): +3,970 nodes and +61 listeners per editor
visit, flat for doc pages, every WeakRef alive, and the path was a module-level
`Set` in tosijs-3d's `keyboard.js` holding each `inputField`'s repaint closure
(tosijs-3d#96). A plausible first guess (an unremoved field-group listener) was
added, measured, and made no difference, which is why step 4 exists.
— seen in: tosijs-3d-ensemble

**After the first retainer is fixed, measure again; there is usually another.**
The same editor still leaked once tosijs-3d#96 landed. Three more causes came
out in turn, each found by re-measuring rather than assuming:

- **A control isolates a mechanism, not just a component.** Re-run the same
  probe with ONE suspect switched off (here: binding widgets to state boxes).
  Listeners went from +125 per ten panel rebuilds to flat, which convicted the
  binding (a subscriber that never unsubscribes, tosijs-3d#100) before any
  heap snapshot was read.
- **Leaks that are TIMERS don't show in node counts.** The test still slowed
  from 5 s to 40 s a trip with nodes nearly flat. Wrap `setInterval` in an
  init script, record each creation site's stack, and rank sites by ticks per
  second after leaving the page. The top site was ~2,700 ticks/s.
- **A workaround outlives the bug it covered and becomes the bug.** That top
  site was our own 12 s poll for an upstream race that upstream had fixed
  three releases earlier, so every poll now ran its full budget, on every
  edit. When an upstream fix lands, delete the workaround, and keep its
  REGRESSION as a test (`rapid-edits.pw.ts`: a burst of edits settles at the
  same mesh count), not its mechanism.
- **The retainer tool treats WeakMap entries as strong** unless told not to.
  `tools/heap-retainers.ts` now skips ephemeron edges, after it reported a
  WeakMap whose value pointed back at its own key.

Covers tosijs-3d-ensemble b02ece7..6f35823.
— seen in: tosijs-3d-ensemble

## Live browser testing with Haltija

- **Two measurement traps will make you "fix" code that was never broken.** Both cost a
  session in tosijs-editor:
  - **A version-stamped asset URL serves a stale bundle.** `tosijs-ui/site` emits
    `hydrate.js?v=<package version>`, which does not change between rebuilds — so the browser
    keeps executing the previous build while `curl` shows the new one served (tosijs-ui#151).
    Before measuring after a rebuild:
    `await fetch('/hydrate.js?v=…', { cache: 'reload' })`, then navigate. Busting the PAGE
    url does nothing; the script url inside the HTML is unchanged.
  - **`getComputedStyle` in the same tick as a class toggle returns stale values.** Toggling
    a theme class and reading immediately gave colours that had not recomputed — and,
    confusingly, custom properties DID update while the dependent `color` did not, which
    reads exactly like a broken cascade. Await two `requestAnimationFrame`s between the
    change and the read.
  - Symptom of either: an edit that "has no effect" no matter how you write it. Confirm the
    SERVED bytes contain your change before concluding anything about the code.
  — seen in: tosijs-editor

- **A private Electron instance is the quick way in when no tab is available.**
  `haltija --ci --name <x> --port <n>` launches one (bare `--ci` defers to a running server
  and launches nothing). Clean it up afterwards: `pkill -f "haltija --ci --name <x>"` kills
  only the launcher, so also `pkill -f "node_modules/haltija/apps/desktop"` — and never
  `hj shutdown` when the server is shared, or you kill another project's session.
  — seen in: tosijs-editor


For agent-driven, real-browser inspection of a running dev page, use the **`hj` CLI against a
private named Haltija server**, not the Claude-in-Chrome extension.

- Run a project-scoped instance with `--name`/`--port` (e.g. `bun run haltija`, `HALTIJA_NAME=<x>`)
  so concurrent projects don't collide on the default port. Never run bare `haltija` (grabs the
  shared port + its own browser) and never `bunx haltija@latest` (version is pinned). The process
  boundary — one server per project — is the isolation primitive.
- Enable serve-time injection via `haltijaDev: true` in the site config (localhost-gated, never
  bundled) so an agent can `hj navigate/eval/screenshot` the live page.
- **A green `hj doctor` does not mean the page is painting.** It prints its hidden-tab advisory
  and `✓ ready to drive` in the same breath — `! 1 of 2 tab(s) are hidden …` followed by the
  tick — so an agent scanning for the tick reads a false green, and every geometry number it
  then collects is pre-layout. In any lane where a wrong conclusion is expensive, run
  `hj --strict <cmd>` (or `HALTIJA_STRICT=1`), which turns those advisories into non-zero exits
  so you fail on the real cause instead of a later timeout.
- **`visibilityState: 'visible'` is not sufficient either — probe rAF directly.** A tab can be
  foregrounded and still rAF-starved: with the display asleep the whole window reports
  `hidden`, and even awake, a second Electron instance in the background is throttled. So the
  check is not "is the tab visible" but "did a frame actually run":
  `hj eval "new Promise(r => { const t = setTimeout(() => r({rafFired:false, visibility:document.visibilityState}), 500); requestAnimationFrame(() => { clearTimeout(t); r({rafFired:true}) }) })"`.
  Do that *before* concluding anything about rendering, and re-do it after any hard navigate.
- **Corollary: never A/B two browser instances at once.** The backgrounded one is throttled, so
  the comparison measures focus, not the change.
— seen in: kith-email, tosijs-3d, tosijs-ui, haltija, snowfox-app (a rAF-starved-but-"visible"
tab produced a confident, wrong "the routes don't render" finding; and a haltija 1.12.1
co-tenancy A/B manufactured a 3-of-3 reproducible phantom regression — `hj doctor` read green
throughout both)

## Hand features and fixes to a person as a test checklist, then wait on it

A feature or fix the owner will judge is handed over as a checklist on the dev site, not as a
summary in chat. So is anything only a person can check: it works by touch, it looks right in
Safari, it feels smooth on a phone, it reads well in a headset. Post the list and wait for the
answers the way you wait for CI. Don't call these verified until they're answered.

- **Build the list from what the change promises:** one item per CHANGELOG line or card
  promise a person can see, with the page to open. For a fix, the item is the reproduction
  from the card, and 👍 means it no longer happens.
- **Run your own checks first.** The checklist comes after your tests and your own look in a
  browser, never instead of them.
- **The answers are the acceptance record.** Paste `tosijs-checklist status` into the card
  when you close it. A fix closes on 👍, not on "pushed".

- **Post, then wait:** `tosijs-checklist post checks.json`, then
  `tosijs-checklist wait --timeout=3600`. Exit 0 means every item passed, 1 means one failed,
  and 2 means it timed out. Read that exit code from `wait` itself: `wait … | tail` reports
  `tail`'s 0, so an hour with nothing answered came back as a pass (tosijs-3d-ensemble,
  2026-12-04). The commands, the list format and the setup for a server that
  isn't the doc site's are in tosijs-ui's
  [test checklists](https://ui.tosijs.net/doc-site-system/#test-checklists) docs.
- **The person answers wherever they are.** Every page the dev server serves shows a badge,
  on this machine, on a trusted LAN device, or through the tunnel with an edit session. They
  give each item 👍 or 👎 and a comment.
- **In a 3D scene, the checklist is in the scene.** From tosijs-3d 0.13.2 every scene's
  system bar shows it, one item at a time, with the thumbs and a comment typed on the scene
  keyboard, in step with the page's panel. So a VR check is answered in the headset, at the
  moment of seeing it, instead of being remembered and described afterwards. The owner has
  found this especially valuable: VR and flat-plus-VR checks are the ones that are hardest to
  describe in chat and that no unit test can fail. Any app built on tosijs-3d gets it; point
  it at the server with `setChecklistEndpoint` if that isn't the dev server.
- **One observable thing per item, worded so 👍 means it works.** Give the page as `url` and
  the actions as `steps`: "Open the menu on your phone: it opens with one tap", not "check the
  menu". A vague item gets a 👍 that proves nothing.
- **Ask only what a person must check.** Their time is the scarcest thing in the loop. A
  test or a browser agent handles geometry, DOM state and console errors. Items are for
  judgement, feel, real devices and real eyes, so a short list gets answered and a long one
  gets skimmed. **An item must be checkable by looking and clicking.** tosijs 1.11.0 posted
  "this doc section is accurate" twice and a console check (add a component, type into it,
  inspect `describe()`), and three hours went by with nothing answered. The owner: "These
  really aren't things I can verify easily ... I assume that whether documentation is
  accurate is covered by reviews and you have tests to verify that the password stuff works."
  Doc accuracy is the docs lens's job; behaviour you'd need a console to see is pinned by a
  test and checked in a browser by you. If nothing in a change passes this test, post no list
  and say why on the card.
- **Away from this machine, the badge needs the tunnel.** The dev server alone is reachable
  only from this machine and the LAN. Start `bun run tunnel` as well when you post, or the
  wait times out on a page the person can't open.
- **A 👎 is a failing test.** Read the comment and the page schematic attached to the
  answer, fix the problem, and post the item again. A timeout is not a pass; report the item
  as unverified.
- **The schematic is structure, not pixels.** It shows what was on screen and its text, which
  is enough to find the element. It can't show whether something looked right; the 👎 and
  the comment tell you that.
- **An answered item counts as looking.** It satisfies review lens 3b
  ([`review.md`](review.md)), clears a review's "Fix before the tag" item that needs a person,
  and is the form for a release step where a person drives the demos (releasing.md).

**When to post one:**

- **Handing over a feature or fix** the owner will judge, at the point you'd otherwise write
  "done, please try it".
- **Anything only a person can check:** touch, a real phone or browser, a headset, feel,
  whether it reads well.
- **The release** (releasing.md, "Hand the release to the owner").
- **A bug you can't reproduce.** Post the reproduction as an item on the device it was
  reported on. The comment and the page schematic come back with what actually happened.

**When not to:**

- **What a test can pin.** An answer is a one-time record, not a regression guard. After a 👎
  is fixed, add the test if the failure can be pinned, so it isn't asked again.
- **Decisions and questions.** "Which layout do you prefer?" is a question for the owner (a
  `kind:question` card), not a 👍/👎 on behaviour.
- **Changes with nothing to see:** a refactor, a build change, a pure-logic fix with its test.
  Say so on the card instead of posting an empty list.

**Where the repo has no doc site:**

- **It serves pages:** an app, a demo, a desktop or mobile webview, its own server. Wire in
  `checklistHandler` and `watchChecklist` (the rollout), and the checklist works there.
- **It can't host one yet:** a CLI, a library with no pages, a native shell with no webview.
  Hand the work over for review the way it was done before checklists; that still works.
- **But treat "can't host one" as a gap, not a final answer.** The checklist is the better
  review, so the aim is to have it everywhere. Where a context can't host one, file that
  with tosijs-ui (which owns the checklist), naming the context and what blocks it, unless a
  task for it already exists. Subscribe, and switch over when it lands.

**Hosting it inside an app: typing an answer must not drive the app.** A comment typed into a
scene field reached the game (Space jumped, a letter closed the panel), because a field
drawn in the scene has no DOM focus and the game's "is the user typing?" check couldn't see
it. Where the checklist lives inside something that takes keys, that check must know about
the checklist's own fields. — seen in: tosijs-3d (0.13.x)

— owner (it's a much better way to review features and fixes; the in-scene and VR checklist
particularly) · seen in: tosijs-ui (1.19), tosijs-3d (0.13.2, scene system bar)

## Doc / live-example tests

**If you're on `tosijs-ui` and you aren't checking the live examples and using in-browser
test fences for real tests, "you're a fool to yourself and a burden to others"** (owner). The
machinery is already paid for and it is the honest tier of the instrument hierarchy: a real
browser, real geometry, the same page a reader sees. Measured: switching fences on found two
defects in a README's most-read example within a minute (tosijs-ui#142); tosijs-editor's
live-example tests caught two bugs a green 135-test happy-dom suite structurally could not
see; and tests passing has never once substituted for eyeballing the doc site.

**And never build parallel test machinery beside it.** The corollary, from a same-day
incident: tosijs, not paying attention to the shared test system, built its own broken
parallel machinery — a structural twin in the *instrument* layer, which is the worst place
for one, because a broken parallel test system doesn't just cost double maintenance, it
returns wrong answers about everything it claims to cover while the working system sits
unused. Before building any test/browser/reporting machinery in a `tosijs-ui` project:
**check whether the site system already does it; if it almost does, that's a missing seam —
file upstream (7a), don't fork.** A parallel harness is only ever justified by a recorded
decision naming why the shared one can't serve. — seen in: tosijs (2026-09-13)

**The corpus runs on every page load, for every visitor, in hidden iframes.** So an
interaction test on a doc page shares the page with whatever the examples do while they
start, and a component that grabs focus from a hidden iframe disturbs the page around it.
tosijs-3d-ensemble's ring test lost its press on every run: a `<tosi-b3d>` in a test iframe
paused because its document was hidden, its pause panel took the focus, the editor's canvas
blurred, and Babylon read the blur as a release. Our own pointer, on DOM events, never
noticed; what tosijs-3d held by the press did. An interaction test on a doc page awaits
`window.__docTestResults` before it presses anything. — seen in: tosijs-3d-ensemble `0610adf5..8e71d0e8` (tosijs-3d board #4611)

Projects built on `tosijs-ui/site` can run tests as inline ` ```test ` blocks inside `/*# … */`
doc comments; they execute in a real browser and POST results to `/report`, annotated by source
line via `//# sourceURL`. Assertion discipline for these live examples:

- Use **count-based** assertions, not presence/absence — other examples leave DOM behind.
- **Combine dependent assertions into one `test()` call** — calls within a block run concurrently.
- **Give each `js` block its own imports** — blocks are separately-scoped async functions, no
  cross-block sharing.
- **Never mix `html` + `js` blocks that both create the same element** — you get double-render bugs.
- **No `*/` anywhere inside the example** — the block lives in a `/*# … */` comment, so a
  JSDoc-style `/** … */` in a `test` block closes the doc comment early. The build reports
  `Multiline comment was not closed properly` against the EXAMPLE, which sends you looking at
  the code rather than at the comment delimiter. Use `//` inside examples.
— seen in: tosijs-ui, tosijs-editor

## TJS inline tests

TJS supports inline `test '…' { }` blocks. Where a module is native `.tjs`, prefer its inline
test facility for unit-level checks; keep integration/DOM tests as `*.test.ts`. (The
`TjsEquals` directive this used to name is abolished as of 0.13.0 and now throws — a `.tjs`
file gets footgun-free `==` unconditionally; see `practices/tjs-lang.md`.) Caveat: the
`tjs run` CLI does **not** inject the `expect` harness — `test { … }` blocks only pass in the
playground UI, not via CLI. — seen in: tjs-lang

## The instrument hierarchy — coverage is not a goal

An owner confession, recorded with its corroboration so nobody re-inherits the mistake:
**much of the ecosystem's unit coverage was written for coverage's sake** — the metric
chased as a goal, out of conventional notions of code quality rather than because each test
pinned a promise. The corpus corroborates that the chased number bought little **as an
oracle of the thing being changed**: a 956-test green suite coexisted with 7/7 release
blockers; 898 green tests missed an emitter stripping `new` from every class; the
vacuous-fixture record (almost all UI) measured where the light was. Coverage percentage is
a middle-rung metric — "set up to work" — and chasing it manufactures echoes (see "A test
that fails when the code is right…").

**But the coverage does not buy nothing** (owner): a broad suite is a **tripwire mesh**, and
a mesh's value concentrates in its *out-of-scope* reds — a test failing in an area you
didn't touch is high signal precisely because it should almost never happen (the scope rule
under the echo entry). That is the real justification for the existing review rule "every
failing test is in scope, never dismissed as unrelated": the mesh's whole product IS the
unexpected red. The record shows it working — a drift guard going red mid-session on an
upstream change nobody was working on is the mesh doing its job. So the two roles get
different accounting: as oracles of the changed thing, coverage-shaped tests earned little;
as tripwires for unintended reach, breadth earns its keep — which is why the echo purge
below weighs reach before deleting.

The instruments, ranked by what they actually prove here:

1. **Eyeballing the doc system.** Tests passing has **never** been a good substitute for
   looking at the doc site — it is the dogfood instrument: real components, real build, real
   content, real browser, and the failures that matter surface there first. Budget review
   time for *looking* (review lens 3b) before budgeting for more tests. When the looking
   needs the owner, post a test checklist (above) so they look at exactly what changed.
2. **The in-browser lanes and Haltija** — built as the *honest* tests, deliberately: real
   geometry, real events, real focus, none of happy-dom's structural blindness.
3. **Small tests asserting a specific promise** — pure-logic contracts, peer floors,
   failing-first regressions. Highest value per line in the measured record.
4. **Coverage-shaped tests** — tests that exist to move a number. As oracles, net negative:
   they cost the update-chore forever and assert nothing a consumer relies on. As part of
   the tripwire mesh they may still earn a place — judge each by **reach**: a test whose red
   could ever be an out-of-scope surprise is a tripwire (keep it, and triage its reds by
   scope); one that can only fail on deliberate change to its own subject is a pure echo
   (delete).

Standing implications:

- **Never add a test to move a number; add it to pin a promise.** A coverage gap is a
  question ("is there an unpinned promise here?"), not a deficit to fill.
- The deliberate exception survives: **security-critical surfaces keep targeted high
  coverage against a written audit** — that is promise-pinning at density, not a percentage.
- **Retirement applies to suites too.** The quarterly pass may delete echo tests outright —
  removing a test that measures nothing is a win, not a coverage loss, and the assertion-count
  meter (below) distinguishes deliberate pruning from silent scope loss.

— seen in: owner (confessed, 2026-09); corroborated: tosijs (7/7 under green), tjs-lang
(emitter), the UI vacuous-fixture record

## What to test

### Anything that renders text it did not write gets a hostile-content fixture

A markdown or HTML renderer in the render path is a sink. Feed it `<img onerror>`,
`<script>`, a `javascript:` link and a `data:text/html` link in the suite and assert none
survive — and keep every other text path text-bound (`textContent`, `bindText`). Seen in:
tosijs-virta 0.5.0, where a `<tosi-md>` body render was a stored XSS reachable by anyone who
could file a GitHub issue on an onboarded repo, with a 90-day bearer in `localStorage` as
the payoff; the fix (marked → kilpi → http(s)-only links) took an hour, finding it took a
review. The renderer's own docs should say its input is HTML (tosijs-ui#179).

**The fixture must register what the consuming pages register, and assert on the DOM one
frame after adoption — not on a handler firing.** The first fix above passed its own
hostile-body test and was blocked again by the re-review: a `<tosi-md>` in the body survived
kilpi (a denylist keeps unknown custom elements by design), and on the doc site's own page,
which registers that element at module load, it upgraded on adoption and rendered its escaped
text as raw HTML. The test document had registered nothing, so it could not see it; its
`onerror`-fired assertion was inert under happy-dom anyway. Import the elements the real pages
import, add `<x-anything>`, `<x-anything src=…>` and `is="…"` bodies, `await` a frame, and
assert no element with `-` in its `localName`, no `[is]`, no `[style]`/`[class]`/`[id]`.
A denylist sanitizer is not a sanitizer for stored content from untrusted authors; allowlist
what the renderer emits and unwrap the rest. Seen in: tosijs-virta 0.5.0 re-review (B1,
second time), kilpi#2.

**A publish gate must run every shipped command, with a scratch HOME.** Every shipped
command answers `--help` / `--version` before any file or network I/O, so the gate can run
it on any machine — a command that reads `~/local-secrets` or opens a host session on
`--help` fails the gate on the developer's machine and would have opened a live session
there. Seen in: tosijs-virta 0.5.0 re-review (M4: the gate iterated `package.json#bin`,
one of six bundled commands; `onboard --help` would have run the live onboard).

**Anything that spawns a shipped command builds its environment from one helper, never
from `process.env`.** A unit test that spawns the CLI with the developer's `HOME` hands it
`~/local-secrets` and a real host; it stays harmless only while every argument happens to
be `--help`. One `consumerEnv(scratchHome)` (scratch `HOME`/`USERPROFILE`/`XDG_*`, no host
or token variables) shared by the pack gate and the CLI tests, and a step that asserts the
scratch home is still empty afterwards. Seen in: tosijs-virta 0.5.0 (re-review 3, F2).
State it as a mechanically checkable rule, not prose: a doctor step (or a repo test) that
greps every `*.test.ts` and gate script for spawn sites and fails unless each passes `env`
from the one helper — a rule that only prose enforces is green under every gate the day
someone forgets it.

**A component harness without the browser API the feature uses cannot test the feature.**
happy-dom has no `indexedDB`, so a board whose replica teardown is `close()` +
`deleteDatabase()` reduced to `this.replica = null` under test, and every teardown test
passed with the mechanism untested — and, it turned out, broken under an in-flight sync.
Wire the fake (fake-indexeddb, a fresh factory per test) into the component tests that
exercise the branch, and assert on the store's own observable (`new IndexedDBLog(name).tail()
=== 0`), not on the component's bookkeeping. Seen in: tosijs-virta 0.5.0 (re-review 4).

- Behavior at the public API edge and the known-hard cases (async settling, id-path surgical
  updates, form-association, boxed/raw boundaries, sandbox/security paths) — not framework
  internals. A suite written at this edge is also what *survives a rewrite*: bun's Zig→Rust
  port kept ~60k behavioral tests unchanged as the ground truth across the language swap —
  tests of internals would have died with the internals. — seen in: tosijs; external:
  bun.com/blog/bun-in-rust
- **Reproduction-first.** Write the failing case BEFORE fixing a bug or refactoring trusted
  logic; when porting, characterize the current code as the oracle first — and for the duration
  of the port the suite is the *contract*: **zero tests skipped or deleted**, with the assertion
  count tracked as the meter (a shrinking count is silent scope loss — the invisible-skip
  failure at migration scale). Cross-repo regressions
  get a repro test in the *library that owns the behavior*. — seen in: tjs-lang, loewald-dot-com;
  the suite-as-contract invariant external: bun.com/blog/bun-in-rust ("0 tests skipped or
  deleted" across a 535k-line port, ~1.38M assertions counted per platform)
- Keep security-critical surfaces at high coverage against a written audit, not a blanket
  percentage — target the sandbox/RBAC/validation slices explicitly. — seen in: tjs-lang, loewald-dot-com, tosijs-schema
- **"It's only a bridge" is not a reason to have no suite.** react-tosijs shipped suite-less
  as a bridge library verified by its demo; the first 13 tests caught a shipped 1.0.x defect
  (a resubscribe on every render). The React-under-bun recipe: a `bunfig.toml` `[test]
  preload` that runs `GlobalRegistrator.register()` (happy-dom) and sets
  `globalThis.IS_REACT_ACT_ENVIRONMENT = true`; render inside `act()`; flush state with
  `await act(async () => { await updates() })`. A `mock.module` factory may reference only
  values captured **before** `mock.module` runs — touching the mocked module's live binding
  inside the factory deadlocks bun silently. `mock.module` also cannot re-wrap a module
  another test file already imported, and test-file order is not dependable: import the
  module under test with a cache-busting query (`../src/thing.ts?fresh-under-mock`), and
  target the concrete module, not a barrel, which would re-export the cached copy.
  — seen in: react-tosijs 1.1.0–1.2.0
  (`tests/setup.ts`, `tests/subscription-churn.test.tsx`)

## A test that fails when the code is right is a defect in the test

The lived pattern (owner): you establish the code works — by dogfooding, by driving it — and
now the suite fails, and updating it is a chore. Name what that red actually is: the test is
not reporting a broken promise, it is demanding bookkeeping for its own stale copy of the
implementation. **Red-when-right and green-when-wrong are the same defect class** — in both,
the test is not measuring the promise — and red-when-right is the more corrosive over time:
every ritual "test failed → update test" session trains the reflex of making tests agree
with code *without asking which one is right*, and the suite decays from oracle to echo.
(The reflex has fired both ways here: one reporter wrote a passing test for the wrong
hypothesis and "fixed" working code — tosijs#35.)

When a change you have verified working turns tests red, classify each red test **before**
touching it:

1. **A promise broke** — the test caught a real regression, or a deliberate break. Keep the
   test; fix the code, or accept the break explicitly (changelog, migration). This is the
   test doing its job.
2. **An implementation detail legitimately changed** — the test asserted the *how*, not the
   promise. Defect in the test: rewrite it against the promise it should have asserted.
   Do not just re-record the new *how* — that's the echo reflex.
3. **The test was only ever an echo** — snapshots, exact output strings, DOM-structure
   asserts. These can only fail on legitimate change (any behavior change just re-records
   them), so they have no oracle value: replace with a promise-level assertion or delete.
   The degenerate endpoint (external: Google's automated golden testing, owner-witnessed —
   "guaranteed to be broken by almost any change"): a test whose failure is near-certain
   under *any* change carries zero information — its red doesn't discriminate regression
   from progress, so the institutional response becomes "regenerate the goldens," which is
   the echo reflex as standard procedure. **Always-red and always-green are the same
   defect**: a check informs only insofar as its failure probability differs between right
   and wrong code.

   **The refinement (owner): an echo's information lives in its SCOPE, not its failure.**
   A golden for the thing you changed fails with certainty — zero bits. A golden for a thing
   you *didn't touch* should almost never fail, so when it does, that's huge signal: your
   change reached somewhere you didn't intend. Echoes are worthless oracles and excellent
   **tripwires** — a blast-radius instrument, not a correctness one (the same
   reclassification as rebase pain: the signal is in the unexpected reach). So for any
   golden-shaped check (rebuild-and-diff, docs-drift, artifact freshness): **partition the
   mismatches by expected scope** — in-scope mismatch is bookkeeping, out-of-scope mismatch
   is a finding, and the two must never be presented identically. That was the one-click
   updater's real crime: it flattened the scope distinction, making the distant golden as
   cheap to accept as the local one — bulk-accepting away exactly the bits the system still
   carried.

Two amplifiers:

- **Mass failure on one legitimate change is a coupling measurement**, same signal as rebase
  pain: the tests were written against the wrong seam. Don't update forty tests — move the
  assertion to the seam that was stable.
- **The chore is friction — log it.** A recurring test-update chore belongs in the AAR
  friction bullet, and the periodic pass promotes it into action (rewrite that suite region
  against promises). Quietly paying the chore forever is how a suite becomes a tax that
  buys nothing — the measured local record is that *small tests asserting a specific
  promise* age well and catch nearly everything real, while echo-tests only ever cost.

**UI code is where this is worst, and the reason is the streetlight effect** (owner): the
promise of UI is what a user experiences — visible, responsive, correct — which is hard to
measure, so tests assert what is *easy* to measure instead: element counts, class names,
tag nesting, innerHTML. Those are implementation details wearing assertion syntax, echoes by
default. Note the local vacuous-fixture record is almost entirely UI: the shadow-DOM marker
asserted on a wrapper instead of the host, the `describe()` test on an unwired `<div>`, the
happy-dom zero-geometry that hid an entire behavioral tier from every test. Discipline:

- Assert at the behavior seam that *does* exist even in UI: **user event → observable state
  change → DOM *semantics*** (the bound value updated, the row appeared, the control is
  disabled), never structure for its own sake.
- **Structure is a promise only when it is a contract** — roles, labels, ARIA state,
  form-association are promise-level (a screen reader consumes them); div-nesting and class
  names are not.
- What something **looks like** is checked by looking (review lens 3b: a browser session, a
  person's answer to a test checklist, or labelled unverified) — a DOM assert is not a substitute, and happy-dom's zero geometry
  means layout claims are *unmeasurable* in the unit tier by construction.

— seen in: owner (recurring, cross-project); tosijs-3d-ensemble (promise-asserting tests as
the only ones that ever caught defects); tosijs#35 (the echo reflex inverted)

## Testing A→B and B→C does not test A→C

A pipeline with stages invites a specific, quiet gap. You test the first stage, you test
the second stage, both are green — and the composition is never exercised, because each
stage was tested against inputs **somebody chose**.

The reason it bites is not laziness about coverage. It is that **a generator's output is a
different population from what a human writes.** The hand-written fixtures for stage two
are, by construction, the intermediate forms someone thought of. The ones a generator emits
in corner cases are the ones nobody did — and those are exactly the inputs that stage two
has never seen.

Worked example (tjs-lang, 2026-08). The compiler's `ts → js` path was implemented as a
shortcut through tsc's own emission rather than as `ts → tjs → js`. `ts → tjs` was tested.
`tjs → js` was tested. But `tjs → js` was only ever tested against TJS a person had
authored, so anything the converter emitted that no one would write by hand went straight
through unexercised.

The bug that surfaced it downstream is the shape to remember: a transform stripped `new`
from locally-declared classes. That is **correct** for hand-written source (the emitter
wraps such a class so it is callable) and **wrong** for generated source (plain semantics,
no wrap, so the `new` is load-bearing). Right for the authored population, wrong for the
generated one — and only a consumer of the generated path ever saw it. It shipped in four
releases.

### How to close it

- **Feed stage one's real output to stage two's real tests.** Not a fixture that resembles
  it — the actual artifact. If stage two's suite contains only hand-authored inputs, then
  stage one's output is an untested input, whatever the coverage number says.
- **Run the ORIGINAL suite against the TRANSFORMED code.** For a source-to-source tool this
  is unusually cheap and unusually strong: stage the transformed modules, point the existing
  tests at them, and any behavioural divergence shows up as a failure written by someone who
  was not thinking about the transform. tosijs did this for its TJS port — 35 test files
  against 53 converted modules, **872 of 898 passed, and all 26 failures were staging
  artifacts** (tests hardcoding `import.meta.dir`, or a cache-busting import with an
  explicit extension), not behavioural differences. That is a real result about the
  converter, obtained in an afternoon, from tests nobody wrote for it.
- **Beware the shortcut that makes the composition look tested.** The `ts → js` path
  *existed* and *passed*. It just was not the composition it claimed to be. A pipeline stage
  implemented as a shortcut is worth an explicit comment saying so, because otherwise its
  green tests are read as covering the path they bypass.

Same family as the artifact-execution rule in
[`dependencies.md`](dependencies.md) §12 — the suite tests the source, the bug lives in the
emitter, and only running the built thing finds it.

### The untested composition can be one that does not exist

The same gap with nothing generated in it (tosijs-3d-ensemble, `c485412a..0610adf5`,
board #4411). The editor had an adapter for headset controllers, tested for its shape
(no tool may name a mouse), and a pointer hub, tested with fake pointers. Both stayed
green for months. Nothing ever added a controller to the hub. The factory had no caller
outside tests, and its doc comment said the editor "adds these to its `PointerHub` when a
session starts". In a headset the panels worked, because another library draws them, and
the trigger did nothing to the scene.

One probe found it: an emulated headset (Meta's `iwer` in headless Chrome) pointed a
controller at a piece and pulled the trigger.

- **A device adapter is tested by driving the device**, real or emulated, through the
  shipped entry point, with an assertion on the outcome. Tests of the adapter alone, or of
  the hub with fakes, can't see an adapter nobody calls.
- **Look for callers of an adapter's factory.** If none exists outside tests, that is a
  finding, whatever the docs say.
- **"Wired" in a doc comment is a claim.** It needs the same check as the code.

## Examples are load-bearing — audit that they *exemplify*, not just run

The doc-example discipline above proves examples still execute; the examples **audit**
(Tier 3, quarterly — see review.md's tier structure) asks the stronger question: does the
sample code teach *current* best practice? An example that runs but emits deprecation
warnings, uses a retired API shape, or contradicts the style guide is anti-documentation —
it trains every reader (human and agent) to write yesterday's code, and agents especially
copy examples verbatim. Observed: tosijs-ui's doc-site examples emitting deprecation
warnings on load, releases after the deprecations shipped. Check: load the doc site with a
console open (zero warnings expected — see the log-spam discipline), and diff each example
against what you'd write today. An example you wouldn't write today gets updated or deleted.
— raised by the repo owner 2026-09-01; observed in tosijs-ui

## Stripping a behaviour: split mixed tests, don't delete them whole

When a release removes one behaviour and keeps a neighbour, the tests that pinned both in
one body are the trap. Delete them whole and you remove the only pin on the half you kept;
nothing goes red, and the kept half can regress in the same commit. Split them: keep (or
rewrite) the assertions about what stays, delete only those about what went, and run the
kept half against the release before the strip to see what it still pins.

— seen in: tosijs (v1.10.15..3bcc4ed5). The agent-surface strip removed path-learned
secrecy from `read()` and kept `describe()` masking a password. The twelve tests for a
light-DOM wrapper over a password field asserted both, and went whole, so a light-DOM
component's host started printing the typed password in `describe()` with the suite green.
The pre-release review found it (blocker B1); a table test now pins the kept half.

## A regression test you wrote *after* the fix must be seen to fail

"Reproduction-first" above assumes you write the failing case first. Often you can't: you find the
bug *by* fixing it, and the test gets written against code that already works. That test has never
been observed failing, so nothing yet distinguishes "it catches the bug" from "it passes for an
unrelated reason."

**So put the bug back and watch it go red.** Revert the fix (or mutate just the guard — `if (false
&& …)` is enough), run the one test, confirm the failure message names the thing you fixed, restore.
Two minutes, and it converts a plausible test into an established one.

**Mutate a COPY when a watch server is live on that tree.** The mutation is a real edit: a dev
server rebuilds it and serves the broken build to whoever is looking at the page, so the
"regression" they report next is yours. Worse, if the falsification run dies before it restores
(a hung test run is enough), the tree stays broken with no error anywhere and the next person to
look — human or agent — debugs a bug you reintroduced on purpose. Stop the server, or copy the
tree and mutate the copy. — seen in: tosijs-editor

Worth the ceremony because the false-pass is invisible and looks exactly like success:

- A test for "a framed widget must not steal the tab's window id" passed **without the fix**. The
  harness built its page with `page.setContent`, whose `about:blank` document has no usable
  `sessionStorage` — so every widget minted a fresh id anyway and the collision under test could not
  occur. Rewritten against a real http origin, it failed correctly (expected 2 windows, got 1).
- In the same session a second test was unrepresentative in a subtler way: it created the element
  with the *parent* document's constructor, so the code under test saw the parent's `window` rather
  than the frame's. It exercised a situation that cannot arise in production.

Both would have shipped as green. The mutation is what found them — reading the test did not, twice.

Corollary: **assert that the mutation applied.** A `replace(x, '', 1)` that silently matched the
wrong occurrence produces a "test still passes" result that reads as a vacuous test when in fact
nothing was mutated. If the harness can't prove it changed the code, the run proved nothing.

**This rule was written down and then broken three times in one session** (tosijs 1.11.0, rounds
10–12), so here is the mechanical version, because the prose version demonstrably does not stick:

> **A `perl -0pi -e 's/…/…/'` that matches nothing exits 0 and prints nothing.** Its result is
> indistinguishable from a passing mutation. And the pattern you copied out of the file *will*
> stop matching, because **the formatter rewraps it**: a two-term `if (a && b) {` becomes four
> lines the moment a third term or a longer comment pushes it past the print width. Every failed
> mutation in that session was a multi-line condition being matched with a single-line regex.

So: **grep for the mutated text and fail loudly if it is absent**, before running anything.

```sh
python3 - <<'EOF'
p='src/agent.ts'; L=open(p).read().split('\n')
i=[n for n,l in enumerate(L) if "el.getAttribute('href')" in l][0]
assert "record.tag === 'a'" in L[i-1], 'anchor moved — re-read the file'   # <- the guard
L[i] = L[i].replace("el.getAttribute('href') != null", "record.href != null")
open(p,'w').write('\n'.join(L))
EOF
grep -q "record.href != null" src/agent.ts || { echo "MUTATION DID NOT APPLY"; exit 1; }
```

The cost of skipping it is not a wasted run — it is a **confident false conclusion in the
dangerous direction**. Those three no-op mutations produced, in order: "this new pin is vacuous",
"the wiring fix is redundant with the other mechanism", and "these two fixes are belt-and-braces".
All three were wrong, all three would have justified *deleting* a load-bearing guard, and all three
looked exactly like a careful negative result. — seen in: tosijs

### A fix does not inherit coverage from a skipped reproduction

The companion failure to the one above, and it is easier to commit because it *feels* like
diligence. You write the reproduction while the bug is live, mark it `test.fixme` /
`it.skip` with an honest comment explaining what is broken, fix the bug — and leave the
flag on. The commit message says the bug is fixed. The TODO says the test covers it. The
suite is green. Nothing has watched the repaired code once.

Two costs, and the second is the one that bites:

- **A fixed bug behind a `fixme` is indistinguishable from a broken one.** The suite
  reports the same thing either way, so a regression the next day is silent.
- **The skipped test has been rotting the whole time.** It was written against the broken
  behaviour and never run against the fixed behaviour, so its assertions were only ever
  checked against a failure. In tosijs-3d-ensemble the id-field rename test had been
  `fixme` for four days after the fix landed; un-skipping it went red on *its own
  assertion* rather than on the editor. The typed character lands at the **caret**, so `X`
  into `flagship` produces `flagXship` — and the test demanded an id that still
  `includes('flagship')`, which no successful rename can satisfy. It would have been red on
  the day the fix shipped, for the opposite reason, and been read as "still broken".

> **A fix is not covered until the test covering it has run green once.** Clearing the skip
> flag is part of the fix, not follow-up work — and if clearing it is not the last step of
> the same change, the claim "covered by X" must not be written down yet.

The mechanical check is cheap: after any fix that had a skipped reproduction, run the lane
and read the *skipped* count, not just the failures. A lane that reports `7 passed, 1
skipped` where the 1 is the thing you just fixed is telling you the work is not finished.
— seen in: tosijs-3d-ensemble

### And if the FIX breaks no tests, the suite has a hole

One step earlier than the above. When you change behaviour and the whole suite stays green, that is
evidence about the **suite**, not about the change: nothing in it was watching the thing you just
altered. The move is to add the tests the fix *would* have broken, then confirm they fail against
the old code.

Seen in tosijs, fixing a proxy discontinuity (leaf proxies were empty and path-resolving, object
proxies still wrapped their target, so a held object box's `.value` was frozen — tosijs#35). The fix
broke nothing, so tests were written that it would break; making *all* proxies empty then broke
almost nothing else, with one real finding — array proxies must wrap an empty array, or
`Array.isArray` fails. A green suite would have reported "no impact" and hidden both the hole and
that constraint. — seen in: tosijs

**A test that reads through the same broken accessor as the code proves nothing.** The consumer-side
half of the same bug: I asserted "the write did not land", wrote a test, and it *passed* — because it
read the value back through the very accessor that was stale. That confirmed my wrong theory, and I
went on to "fix" a line that was already correct. What broke it open was reading the same state two
different ways (`box.tosi.value` vs `box.n.value`) and finding them disagree. When a test and the
code under test share a dependency, agreement between them is not evidence.
— seen in: tosijs-3d-ensemble

## A ratchet measures a RATE, not a count

A "floor" test — *this number must not go down* — is the standard way to stop a metric
regressing while you improve it. Written against an absolute **count** it does the opposite
of its job the moment the corpus grows.

tjs-lang ratchets self-hosting: how many of its own files convert, compile, and graduate.
The floors were counts, and the corpus went 287 → 336 files as the language got *better*.
Every added file that did not yet convert pushed the count down, so a run that improved the
language reported a regression — and the reflex fix ("lower the floor") destroys the ratchet
entirely.

**Store the rate; assert on the rate.** `passing / total`, with the raw counts in the failure
message so a human can see both. Then corpus growth is neutral by construction: adding ten
files that convert and ten that do not leaves the rate where it was, which is the honest
reading.

Pair it with a **promote-check**: when the rate exceeds the recorded floor by more than
noise, FAIL with "raise the floor to X". Otherwise a ratchet only ever protects the number
it was set at, and the gap between actual and asserted widens silently until the test is
guarding nothing. — seen in: tjs-lang (`92fc22e`)

## Documentation snippets are code, so compile them

Fence-tag hygiene (`code-quality.md`, `web-components.md`) stops a snippet from *running*
when it should not. It does nothing about the opposite failure: a snippet that is never checked at
all and quietly stops being true.

**Compile every fenced snippet in the reference docs as part of the suite.** In tjs-lang,
182 blocks across nine documents surfaced four stale claims — three of them the *same wrong
fact* in the three documents a reader opens first. One taught a construct that had become a
compile error; another documented a syntax that was never implemented. A 3,400-test suite
had not noticed, because no test read prose.

Two details make it work rather than merely sound good:

- **Unmarked means real.** The default is "this is a program"; every exemption is an
  annotation visible in the markdown source. A skip nobody can see is how a "checked"
  document ends up mostly unchecked.
- **`expect-error` is the load-bearing half.** A snippet demonstrating a *rejection* is also
  a claim, and it rots in the opposite direction — silently starting to compile. Assert both
  directions or you have only checked the easy one.

Beware the escape hatch. Bulk-annotating fragments is tempting on first adoption, and in
tjs-lang two blocks teaching a rejected construct were marked `fragment` by that pass — so
the harness looked away from exactly the defect it was built for, in the same release. If
you must bulk-annotate, re-triage afterwards by compiling each exemption and reading the
ones that fail for a *rejection* reason. — seen in: tjs-lang (`ac2b297`, `3cad86c`)

### A result comment is an assertion — run it, or don't write the arrow

Compiling a snippet proves it *parses*. It says nothing about the claim written beside it:

```js
place({ x: 1, z: 9 })  // -> {x: 1, y: 0}
```

That arrow is **wrong** — the real result carries `z` through. The snippet compiles, the
gate is green, and the documentation teaches a false fact with a passing test standing
behind it. In tjs-lang the snippet suite was 193 pass / 0 fail with that line in it.

> **A `// →` result comment is an assertion.** Either run the snippet and compare, or don't
> write the arrow.

The framing matters more than the tooling: the arrow is doing the work of an `expect()`
while being invisible to every gate, and a reader cannot tell the difference. The cheapest
enforcement is a `run` mode that executes snippets whose comments contain `// →` / `// ->`
and compares — but even unenforced, the rule tells a reviewer what to look for.

**Check the corpus list too.** The same suite's `DOCS` array did not include `CLAUDE.md`,
the single most-read file in the repo. A snippet gate with a gap in its *input* is the same
failure one level up. — seen in: tjs-lang (0.13.0)

### A skip flag names exactly what it skips

A slow *correctness* gate folded into a flag named for a different category disappears.

tjs-lang has two dogfood ratchets — *can the toolchain convert its own source and its own
test suite?* — guarded by `if (process.env.SKIP_BENCHMARKS)`. `test:fast` sets that flag.
CI runs `test:fast`. So neither ratchet had **ever** run in CI, and both were invisible to
every automatic signal.

Two measured costs:

- the pre-tag suite stayed **red through an entire round of blocker fixes** while every
  automatic signal was green;
- the known-failure list sat at **eleven** entries, six annotated "undiagnosed" for weeks.
  Given a CI lane, it dropped to **two** — nine of them were one defect, already fixed. A
  ratchet nobody runs cannot invite that connection.

The flag's *name* was the whole problem: nobody reading `SKIP_BENCHMARKS` in a `test:fast`
definition thinks "this also disables two correctness gates."

> **A skip flag names exactly what it skips, and nothing rides along.** If a slow
> correctness check needs excluding from the fast lane, give it its own flag and its own
> lane. When you add a check to an existing flag, re-read the flag's *name* and ask whether
> the check belongs to that category or merely shares its runtime cost.

"Slow" was a real reason to exclude them; "benchmark" was never the right name for it. The
fix was a separate `test:dogfood` script and its own CI step — deliberately *not*
un-gating them in the fast lane, since tripling the inner loop is how a fast lane stops
being used. — seen in: tjs-lang (0.13.0)

## Test the environment adopters have, not the clean room

Suites almost always run **from nothing, in-repo, to nothing**: fresh state, one dev server,
nothing else installed. Adopters run on a machine that already has your tool on it, in some state.
Every bug that lives in that gap is structurally invisible to the suite — no amount of *depth*
finds it, because the missing variable is **context**, not coverage.

Two independent cases, same shape:

- **haltija** shipped a run of field bugs its (green) suite could not see: a server left running by
  another project silently swallowing a lane's commands; a server alive with **zero connected
  browser windows**, so "is it up?" answered yes and there was nothing to drive; an orphaned GUI
  child holding a singleton lock that blocked the *next* run; two projects on one shared port
  stealing each other's commands. Each needs a *dirty* machine to reproduce, and the suite always
  started clean.
- **tosijs-ui** shipped four packaging regressions that **all four** of its test lanes missed —
  every lane ran in-repo, from-repo, against one dev server. A pack-and-install lane found three of
  them within minutes of first being written.

So add lanes that reproduce the adopter's context. They're cheap, and each one maps to a bug class:

- **Something already running** when the lane starts — with state, and in a half-dead state
  (process alive but not actually serving).
- **Two consumers at once**, in different working directories, each expecting its own.
- **Install the built artifact and run it from outside the repo** (pack-and-install), not from
  source with the repo's own resolution.
- **A stale-but-satisfying version in the package cache.** A range like `^1.5.0` is satisfied by a
  cached 1.5.0 that predates the fix your pin exists to get. Bumping the floor doesn't protect you —
  only a lane that *runs with such a cache* catches the next instance.

The bar is not "more tests"; it is **one lane per assumption the clean room silently makes**.
— seen in: haltija (issues #1/#7/#8/#11), tosijs-ui (four packaging regressions, four blind lanes)

### The publish runner is a different OS, too

The first dry run of a repo moving to the shared publish workflow is often the first time its
suite runs on Linux under `setup-node`. tosijs had two tests that had only ever passed on macOS:

- **A gate asserted a tool's output was EMPTY, and ran it through `npx`.** npx routes through
  npm, and `setup-node`'s `.npmrc` makes npm 11 print `Unknown user config "always-auth"` into
  that output: three compile-clean gates failed on an npm notice. Call
  `node_modules/.bin/<tool>` when you assert on what a tool prints.
- **A once-per-process latch** (a warn-once flag) was spent by an earlier test *file* on Linux,
  where Bun orders files differently. The test asserting the warning fires passed on macOS by
  file order alone. Give every process-wide latch a test reset seam, and use it in the test that
  asserts on it — the same contamination as "Append-only global state" above, across files.

Both were invisible to local runs and to review; both surfaced in the dry run, before anything
was tagged, which is what the dry run is for.
— seen in: tosijs v1.10.3..87a4388 (publish dry runs, 2026-09-26)

## Dependency-audit gate: fail on high+, exempt with a clock

> This section is the **test-lane** shape of the gate. For the wider supply-chain
> practice — how to build the gate so it can't report a pass it never earned, how to
> classify and report findings, and how to choose dependencies at all — see
> [`dependencies.md`](dependencies.md).

Gate the suite on `bun audit` (or `npm audit`) at **high+ severity**, but make the exemption
mechanism time-limited so it can't rot into a permanent silence. A plain "ignore this advisory"
list is where audit discipline goes to die — nobody ever revisits it. Instead:

- **A dated exemption file** (`audit-exemptions.ts`): each entry is `{ ghsa, package, reason, until }`.
  The `reason` says why it's acceptable *today* and what the fix path is; the `until` date is a
  hard clock. **On/after `until`, the exemption lapses** and the advisory fails the gate again —
  forcing a re-fix or a renewed, re-justified exemption. Quarterly (`until` ≈ +3 months) is a
  sane default for an upstream-transitive advisory with no fix yet.
- **A test lane** that runs `bun audit --json`, collects high+ advisories, and fails on any not
  covered by a *live* (non-expired) exemption. It also **warns when an exemption is dead** (the
  advisory is no longer reported — upstream fixed it or the dep was dropped) so the list stays
  honest, and **self-skips offline** (a network blip must not red the suite).
- **Runs in the full pre-tag gate, skipped by the fast loop** (`SKIP_AUDIT=1`) — same tiering as
  the other network/slow lanes. Enforce it at tag time (a pushed tag runs the whole suite).

The framing that makes exemptions honest: only exempt what genuinely has no clean path *today*,
and record *why it doesn't reach a consumer*. Most residual advisories are dev/deploy-only
transitive (lint/build/deploy tooling) — the **shipped** package's runtime deps usually carry
none, so consumers were never exposed; say so in the reason. Often the bigger win is upstream of
the gate: a `bun audit` list is also a prompt to **delete an unused dependency** entirely (a
vestigial `vitest` alongside `bun:test`, a lib used in one compile-only file) — which removes a
whole vulnerable chain and sometimes uncovers dead code. — seen in: tosijs-ui (build-gated),
tjs-lang (test-lane + `audit-exemptions.ts`)

## Project-specific practices

### tjs-lang
- Normal loop is `bun run test:fast` (`SKIP_LLM_TESTS=1 SKIP_BENCHMARKS=1`); full `bun test`
  needs a local LM Studio chat+embedding server. Attack scenarios live in `src/use-cases/`
  (e.g. `malicious-actor.test.ts`); aim ~98% lines on `src/vm/runtime.ts`, 80%+ overall.
- The model-dependent tests follow the three-lane split above: deterministic client coverage
  (`src/batteries/llm-transport.test.ts`, fixture server, in `test:fast`); a live smoke
  (`models.integration.test.ts`, in the gate); and AJS grokkability as an advisory rate lane
  (`bun run test:grok`, behind `RUN_GROK_TESTS`, pinned model, never blocks).

### tosijs-schema
- Keep an explicit `src/coverage.test.ts` targeting hand-audited edge cases (`s.null` vs
  `s.undefined`, `x-tjs-undefined`) alongside a written `COVERAGE.md`, rather than trusting a
  line-coverage number.
- **Every documented/marketed guarantee is a test obligation — pin the REFUSED input, not just
  the accepted one.** `additionalProperties: false` was documented since 1.0 and enforced only
  in 1.5.0; the suite even had a test codifying the bug ("Actually passes - validator doesn't
  check this"). — seen in: tosijs-schema (v1.5.0 review, repeated fail-open blockers of this
  one class).
- **The fix for an enforcement mirror is an ALLOWLIST exported from beside the enforcement
  walk, gated at the boundary's construction — not a denylist plus a drift test.** A denylist
  of "known unenforced" keywords fails open by construction on typos (`minumum`), unknown spec
  keywords, and everything added later; tosijs-schema's v1.5.0 wave-4 deleted its denylist for
  exactly this reason. Pair the allowlist with a table-driven test proving every member
  genuinely enforced with a passing AND failing case (src/schema.test.ts's ENFORCED_KEYWORDS
  table is the copyable template). Prototype-named keys (`constructor`, `toString`,
  `__proto__`) belong in every gate's refused-input tests — key membership must use
  `Object.hasOwn`, since `in` walks the prototype chain. Generate those keys rather than listing
  them: every name of `Object.prototype` (and `Function.prototype`), at every level, through the
  whole round trip (review.md, "Any lookup keyed by untrusted text is own-property only"). Then
  the VALUES the same way: every kind JSON carries (and a time past any clock, a fraction where a
  whole number belongs) at every slot, the slots taken from the schema, **with at least two records
  in every table and list and the bad value tried in each position**: one record never runs a
  sort, a find or a comparison, and a one-record fixture passed while a second show without a title
  stopped an app opening. Call every reader the code has (all its functions less a named list of
  the ones that change it, each name checked to exist), not a hand-picked few. Persisted state is
  outside data too: generate the stored-state test from the code's own store reads (each table and
  key, each member, every value), including values whose conversion throws (`{ toString: 1 }`:
  read a stored number by its kind, never `Number()` it). And a range check on times belongs on
  outside data only: run the round trips under a clock wrong both ways and put right, so the
  device's own records are never judged by its own clock; and cover each PAIR of the device's own
  events that a merge orders by time (unfollow then follow again, choose then unfollow), not one
  event alone: order them by what the store holds (a follow stamped later than the removal it
  undoes), never by the clock. "Generated from the code's own store reads" means recorded or
  parsed from the code, failing for a read with no row, not a list typed by hand. — seen in: a
  closed-source app's re-reviews (2026-12-13, its range fbb83c1..896d920; two of its blockers
  were fixes to minors) Stronger still where the language allows it: key the
  allowlist by the options TYPE (`{ [K in keyof Required<Opts>]: Kind }`), so a member added
  without a classification fails to compile — a runtime test cannot do that. And **the set a
  check walks must equal the set the read resolves**: `Object.entries` walks own enumerable
  keys, while `table[op]` reaches inherited keys, non-enumerable ones and getters, at READ
  time. Validate `Reflect.ownKeys` data properties of a plain object, then have the runtime
  read a frozen null-prototype SNAPSHOT of what was checked (or check at the read, for a
  table that is shared and written). Snapshot the CONTAINER too — an options object validated and then read
  again lets a getter answer the check one way and the run another; read each option once
  into a frozen record and have the code read only that (re-reviews 13→14→15 moved the same
  defect up one level each time) — seen in: tjs-lang 0.14.0 (`804e721..`, final
  re-reviews 10-14, where a quota switched off five different ways). Boolean schemas are legal JSON Schema
  and ignoring them fails open on `properties: {k: false}`. And a documented `true | Error`
  surface means internal throws (e.g. `new RegExp(userPattern)`) are contract bugs — fail
  closed. — seen in: tosijs-schema v1.5.0 waves 3-5.

### loewald-dot-com
- Prefer emulator-free tests that feed `(data, existing, userRoles)` and assert the outcome —
  they dissolve the skip-guarded-integration-test problem for the validate/write/provenance path.
