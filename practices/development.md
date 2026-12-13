# Development

How to work in a project day-to-day.

## Getting oriented

- **Read the project's `CLAUDE.md`/`AGENTS.md` first.** It records the non-obvious: build
  entry points, watch-mode caveats, environment quirks. This shared repo is the *default*;
  the project file is the *exception*.
- **The returning-from-a-gap checkpoint (owner, 2026-09): if this repo's HEAD is more than
  ~24h old, re-sync with the world before working.** Two checks, both cheap, both facts:
  1. **Practices updates**: pull the shared practices checkout (`git -C
     <practices-checkout> pull --no-rebase`) and skim
     `git -C <practices-checkout> log --oneline --since=<HEAD date>` — disposition anything
     touching how this project works (adopt / already compliant / diverge-and-record).
  2. **Incoming asks for THIS repo**: `virta brief` on the board, else `gh issue list --state
     open` — they are the ecosystem's cross-repo mail, and a >24h gap means unread mail: a consumer may have filed the exact
     defect you're about to trip over, or the fix you're about to duplicate.
  Rationale: the structured practices consult otherwise happens only at review/release time,
  so a repo touched rarely can run weeks on stale rules. The trigger is deterministic (HEAD
  age), fires exactly when re-sync matters, and costs nothing on active repos.
- **There is ONE build/dev entry per repo — find it, don't reinvent it.** Almost every
  project funnels dev server + build + version stamping + doc generation through a single
  hand-written script; looking for a webpack/vite config or extra npm scripts wastes time.
  Learn the one script and edit *it*.
  - `bin/site.ts` (thin wrapper over `tosijs-ui/site` `buildSite`/`devServer`, config in a
    `*-site.config.ts` via `defineSiteConfig`) — tosijs, tosijs-ui, tosijs-3d, tosijs-product,
    tosijs-editor.
  - A bespoke `dev.ts`/`serve.ts`/`build.ts` (prebuild → `Bun.build` → watch → serve) —
    react-tosijs, lukko, loewald-dot-com.
  - `bun run make` — tjs-lang (see project note on why it isn't named `build`).
  — seen in: tosijs, tosijs-ui, tosijs-3d, tosijs-product, react-tosijs, tosijs-editor, lukko, tjs-lang

## Bun is the toolchain

- **Use Bun for everything: `bun install`, `bun <file>`, `bun test`, `bun run build`.** Never
  reach for node/npm/vite/jest — the tsconfigs assume bundler mode (`moduleResolution: bundler`,
  `allowImportingTsExtensions`, explicit `.js`/`.ts` extensions in imports), and node tooling
  fights it. — seen in: tosijs-schema, tosijs-editor, kith-email, lukko, and the rest
- **Never add a `build` script to `package.json` in a Bun project.** `bun build` is a builtin
  (the bundler), so a `build` script makes `bun build` and `bun run build` do different things —
  a silent footgun. Name the full-build task something else (`make`). — seen in: tjs-lang
- **A lingering `package-lock.json` / `bun.lockb` is stale — prefer `bun.lock`.** Several repos
  carry two lockfiles; bun is canonical. The exception is a Firebase `functions/` subdir, which
  legitimately runs npm + Node. — seen in: tosijs, tosijs-3d, react-tosijs, loewald-dot-com
- **🚨 Never call `Bun.build()` inside a long-lived process — shell out to the `bun build` CLI.**
  Bun's bundler never returns its native arena. RSS grows monotonically per call with no plateau
  (40 sequential builds of one entry = **+367MB**, still climbing ~5MB/build at the end) while the
  JS heap stays flat — so `Bun.gc()` can't reclaim it and no heap profiler will show it. Anything
  that bundles more than once is exposed: dev servers, watch modes, SSG rebuild loops, test
  harnesses that bundle fixtures. This is not theoretical — **a ~2-day `tosijs-ui` watch session
  reached 136GB RSS and took the machine down.** Filed as
  [oven-sh/bun#34053](https://github.com/oven-sh/bun/issues/34053). A child process gives the
  memory back to the OS on exit: the same 15 bundles leave the parent **+0.5MB** instead of
  +192MB. The same reasoning applies to any native-heavy build step you run repeatedly (happy-dom,
  `@resvg/resvg-js`) — put it in a child. — seen in: tosijs-ui
- **⚠️ If you consume `tosijs-ui/site`, update to ≥ 1.6.22 as a priority.** Every dev server built
  on it called `Bun.build()` in-process once per rebuild, so it leaked until that release (fixed
  there: bundle + ePub moved to child processes, plus a memory watchdog that exits with the
  growth-per-rebuild rather than thrash the machine). Baseline RSS 503MB → 150MB, per-rebuild
  growth 26–59MB → ~2.7MB. — seen in: tosijs-ui, and every doc site built on it

## The dev loop

- `bun install` once, then the project's start script (commonly `bun start`).
- **Dev servers serve HTTPS on a fixed port and need locally-trusted TLS certs generated once**
  (`bun run tls` / `bun tls`, or `tosijs-dev-certs`). Generation is manual and needs sudo
  (`mkcert -install`) — the server won't auto-generate and exits telling you to run it. If the
  server won't start, check certs before anything else. — seen in: tosijs, tosijs-ui,
  loewald-dot-com, tosijs-editor
- **Ports are fixed and differ per project** (tosijs 8018, tosijs-ui 8787, tosijs-product 8788,
  react-tosijs 8016, tosijs-editor 8789, loewald 8020). To run two ecosystem dev servers at once,
  configure a distinct port — tosijs-product deliberately pins 8788 to dodge tosijs-ui's 8787.
  — seen in: tosijs-product, tosijs-ui
- **Restart the dev server after editing the server script itself** (`serve.ts`/`dev.ts`), even
  under `--hot` — the running process *is* the server, so hot reload can't fully re-establish it.
  — seen in: lukko
- **Finished a feature or fix the owner will judge? Hand it over as a test checklist on the
  dev site, not as a summary in chat**
  ([`testing.md`](testing.md#hand-features-and-fixes-to-a-person-as-a-test-checklist-then-wait-on-it)),
  and close the card on the answers. — owner
- Hot reload is expected. Some projects persist state to `localStorage` across reloads
  (tosijs `hot-reload.ts`) — a stale value surviving a reload is a feature, not a bug.
- **`bun start` may point at production, not a local backend.** In loewald-dot-com plain
  `bun start` connects to *production* Firebase; use `bun start-emulated` + `bun seed` for
  isolated local work. Know your target before you write data. — seen in: loewald-dot-com

## Docs, then examples, then code, then the examples become tests

Write how a feature is used before writing it. Then write the examples that show it, then the
code that makes them true. The examples then become its tests: test fences directly after
each example ([`testing.md`](testing.md#doc--live-example-tests)). The docs can't drift from
the code, because the same text is both. Writing the docs first is also the cheapest API
review there is: a feature that's awkward to explain is awkward to use, and it's cheaper to
change before the code exists.

It's the same habit as DRY seen from another angle (review lens 3): one source for what a
feature promises, with its tests generated from it.

**TJS builds this pattern into the language.** A parameter's type is an example value, and
it becomes a runtime check. Inline `test` blocks sit beside the code they test, and the build
runs them and produces the docs as well as the JS. So in a `.tjs` module the example, the
type, the test and the docs are one text. Use that, rather than writing them separately
([`testing.md`](testing.md#tjs-inline-tests), [`tjs-lang.md`](tjs-lang.md)).

— owner (an ingrained habit, written down) · seen in: tosijs-ui (live-example test fences),
tjs-lang (examples as types, inline tests run by the build)

## Laziness with the right sign — minimize everyone's work

Laziness is a legitimate engineering motivation, stated as policy by the owner: **DRY is, at
bottom, applied laziness.** But like blast radius, laziness has a *sign*. Doing less work is
good only when it saves work downstream too; a shortcut that offloads work onto consumers,
future agents, or readers has the wrong sign and is not laziness, it is debt transfer. Treat
**everyone** as someone whose work should be minimized: no one should have long build loops;
no one should put up with spam.

The corpus already contains sign-correct calls made on exactly this basis — use them as
calibration:

- tosijs 1.9.1 removed a deprecation warning entirely because it was "console spam in someone
  else's build for a stylistic preference" — a nudge cheap for the producer, paid by every
  consumer forever.
- The review tax (a gate expensive enough to avoid gets avoided) is the same failure at
  process level: work offloaded onto every release decision.
- Log output is signal, not narration (`review.md`) — breadcrumb logging offloads the filtering
  onto every reader.

**Friction you have stopped seeing is the dangerous kind.** It accumulates precisely where the
person able to fix it has habituated: the owner reports build bloat became *invisible to him*
by exposure; agents absorb a slow loop without complaint because each session only pays it
once, so nobody's annoyance ever crosses the threshold that triggers a fix. Countermeasures:

- **Print the numbers so drift is a diff, not a feeling** — build wall-clock, bundle gzip
  delta, suite duration, lines of output. Annoyance habituates; a printed number that grew
  does not.
- **Treat "I've gotten used to it" as a finding**, in yourself and in the repo. If you are
  routing around something (skipping a gate, pre-filtering output, alt-tabbing during builds),
  that routing is the measurement.
- **Agents: flag friction instead of politely absorbing it.** An agent that tolerates a slow
  loop or spammy output teaches it to stay — and the owner cannot see what only agents endure.
  Same speak-up norm as for stale docs (README §5).
- **Before you streamline a chore, ask whether the chore should exist.** Tooling that makes a
  chore cheap is an *instrument reading*: someone measured the chore accurately — and then
  aimed the laziness one level too low. The cautionary endpoint (external, owner-witnessed):
  Google's golden-test tooling showed you the mismatches and updated the goldens *with one
  click* — an institution recognizing its tests were a chore and then optimizing the chore
  instead of questioning the tests. The friction of a wrong-sign chore is often the *last
  remaining signal* that the underlying thing is broken; tooling the friction away makes the
  broken state permanent and comfortable. Streamline work only after checking its sign — a
  one-click "accept the new reality" button is the echo reflex (testing.md) given a UI.

— stated by the owner (decree, with corroborating incidents above); seen in: tosijs,
tosijs-ui, the 2026-09 review-economics audit

## Spawning background processes: capture the PID, tear them down

- **Never `pkill -f <pattern>` (or any broad-pattern kill) on a shared dev machine.** Multiple
  agent sessions run in sibling repos on the same box, and a pattern like `pkill -f haltija`
  matches *their* processes too — including scratchpad harnesses you can't see. Kill by PID from
  `pgrep -fl`, having read what you're about to kill. (Promoted from tosijs-3d's CLAUDE.md — the
  hazard is identical from any repo, and an agent in a sibling checkout won't have read that
  file.) — seen in: tosijs-3d

- **A backgrounded child (`&`) does not die with the shell that spawned it.** When the parent
  shell exits or is killed — a tool-call timeout, an interrupted task — the child is reparented
  to PID 1 and keeps running: a CPU-pegging or memory-holding orphan nobody is watching. macOS
  has no `PR_SET_PDEATHSIG`, so nothing reaps it for you.
- **`kill $(jobs -p)` silently no-ops in zsh** — the agent Bash tool's shell. `jobs -p` inside a
  command substitution runs in a subshell that can't see the parent's background jobs, so it
  prints nothing, `kill` gets no arguments, and a trailing `2>/dev/null` hides the "not enough
  arguments" error. It happens to work in bash, which is exactly how the bug hides.
- **Capture each PID at spawn instead:** `pids=""; for …; do cmd & pids="$pids $!"; done; …;
  kill $pids 2>/dev/null`. `$!` is reliable in both shells. For interruption-safety (no
  `trap … EXIT` survives a SIGKILL), spawn in a process group and `kill -- -$pgid`.
- This is the *authoring* side of [`review.md`](review.md) lens 9's "killing is a policy" rule:
  don't leak the processes you spawn, and make the cleanup survive an interrupted run.
- **When the child reparents, or is a GUI/daemon, launcher-side cleanup isn't enough — it must
  terminate *itself*.** Everything above assumes the launcher outlives the child and reaps it. Two
  cases break that: (1) a child that **reparents** (a macOS GUI app, or Electron, jumps to launchd
  shortly after startup — `process.ppid` becomes 1 and a descendant walk at teardown time misses
  it); (2) a **SIGKILL** of the launcher, which runs no trap. The fix is to make the child watch its
  spawner and quit on its own: pass the launcher's pid **in an env var** (not `process.ppid`, which
  the reparent invalidates) and poll it — when it's gone, exit. A GUI/daemon should quit *itself*
  (`app.quit()`), not be externally killed, so it reaps its **own** helper/child processes — an
  external tree-kill notoriously leaves those behind. Also: a per-app singleton lock (Electron's
  `requestSingleInstanceLock`) must be **skipped for isolated/ephemeral instances**, or one orphan
  blocks every future run. — seen in: haltija 1.5.5 (issue #7, `--private --app`: env-passed
  `HALTIJA_SPAWNER_PID` + poll + `app.quit()`; lock skipped for private runs)
— seen in: a pre-release-review load test spun up 8 `yes > /dev/null` CPU hogs, ran tests under
  contention, then leaked all 8 for over an hour because its `kill $(jobs -p)` no-oped under zsh
- **A headless browser you launch is yours to close, in a `finally`.** Close it before the task
  ends, whether the task passed, failed or timed out; use `browser.close()` or kill by the captured
  PID. A headless Chrome detaches like any `&` child, and a page left open keeps rendering after
  you've stopped looking. Software GL makes that very expensive: `--use-angle=swiftshader` turns a
  game page into ~11 cores of continuous CPU. Also:
  - **Don't hard-code the debugging port.** A fixed `--remote-debugging-port=9333` lets another
    session's script attach to *your* orphan and quietly depend on it. Use `--remote-debugging-port=0`
    and read the port from `DevToolsActivePort` in the profile dir, or pick a free port per run.
  - **Before launching, check for a leftover from your own previous run** (its scratchpad
    `--user-data-dir` in `pgrep -fl`) and close it, rather than stacking a second one.
  — seen in: stir-fried-beetles + tosijs-3d (a headless Chrome on :9333 with
  SwiftShader rendered two `/fights/` tabs for 22h at ~1100% CPU, load average ~20, after its
  session moved on; a hung tosijs-3d `xr-emulate.ts` had attached to it on the same port)

## Scripts that change a device pick it in one place: an emulator unless one is named

A script that installs, uninstalls or reconfigures a device (screenshots, in-app checks) takes the
device from one picker: the one named (`ANDROID_SERIAL`), else an emulator, else it refuses,
naming what is attached. Never "the only device attached": with just the owner's phone plugged in,
that is the phone, and a debug build that shares the store's id uninstalls the store app and its
data. Read what the script changes first (night mode, rotation, demo mode) and give it back on any
exit. A test holds every such script to the picker. In one app the rule existed once and was
written a second, unsafe way in the two scripts that uninstall. — seen in: a closed-source app's
review (2026-12-13, its range dbfc3aa..e8f7d33)

## Fan-out agent work: serialize understanding, pilot the harness, isolate the fleet

When a task is big enough to spread across many agents (a port, a migration, an
ecosystem-wide sweep):

- **Serialize understanding first.** Before any agent writes code, have one pass produce the
  shared analysis artifact — the pattern map, the ownership/lifetime table, the file
  inventory — and make every downstream agent read it. N agents re-deriving comprehension
  from source is the expensive, divergent path; one artifact read N times is the cheap one.
  (Same reason every product ships `llms.txt` — see below.)
- **Pilot the harness before the fleet.** Run the full unit-of-work loop — implementer +
  adversarial reviewers + fixer — on ~3 representative files first and tune the prompts and
  criteria there. A defect in the harness multiplies by the fleet size; the pilot is where
  it is cheap to find.
- **Isolate the fleet from itself.** Parallel agents in one checkout WILL collide on shared
  mutable state — concurrent `git stash` from two agents destroys work — so: one worktree
  per parallel workflow, and forbid mutations broader than the agent's own unit of work
  (git narrowed to atomic commits of its own files). Same class as the `pkill -f` hazard
  above.
- **Stage validation cheapest-first** — compile, then smoke, then the full suite — so fleet
  errors surface at the cheap gate, not the expensive one.

— source: bun's Zig→Rust port (external — bun.com/blog/bun-in-rust: 535k lines, 1,448 files,
64 concurrent agents, 11 days; `PORTING.md` + a whole-codebase lifetimes table before any
translation, a 3-file trial before scale-out). The harness pieces (adversarial review,
refute-default verification) match what `tools/pre-release-review` already practices.

Exercised in this ecosystem on a greenfield build: 13 agents (contracts, five build lanes, a fit
check, three engine lanes, integrate, a docs owner), about 2 hours wall clock. Territories held
(zero textual merge conflicts); what cost time was what git can't see:

- **Contracts before lanes, with a committed real sample.** Lanes started without written
  interfaces invent their own seams. Commit a real artifact (an exported file, a fixture) with
  the contracts, so the shared gate runs from the first lane commit instead of reporting NOT
  RUN until the producing lane lands. A contract that leaves a gap (an input owned by another
  lane's stub) gets a provisional twin invented to get unblocked.
- **One source of lane rules, generated into every brief.** A computed brief and a
  hand-written lanes doc disagreed about what shared files may take; four lanes hit it.
- **Run a named fit lane as early as there is anything to fit.** Every real mismatch was
  semantic (a builder ignoring a flag the licence lookup honoured; a UI offering choices the
  exporter refuses), and only real data run across the seams found them. Give the fit lane
  its own territory: who owned the cross-lane tests was unclear.
- **Builds never write tracked files.** A build that regenerated a tracked doc's toc dirtied
  every lane's tree and four lanes had to revert it (see [releasing](./releasing.md) "Build
  steps never write tracked source").
- **Worktrees outside the repo; one scratch directory per agent.** Worktrees inside the repo let
  the formatter walk into them; a shared scratchpad let agents overwrite each other's temp
  files.

— seen in: dramatis3d (reports/2026-11-02-swarm-run.md; review write-back for 14b948a..191c83d)

## A rot-prone claim gets a date AND a test

Any published number is a claim with a shelf life: bundle sizes, benchmark results, test
counts, dependency counts, "zero dependencies", supported-version matrices. Each was honest
when written and each drifts silently — *your own* feature work is what moves it.

The cost isn't the inaccuracy, it's the **credibility transfer**. A reader who disproves a
checkable claim in thirty seconds discounts your *unverifiable* ones too — and the
unverifiable ones (security properties, design guarantees) are usually the load-bearing
ones. A stale "66 KB gzipped" costs you the reader's trust in "capability-sandboxed",
which they can't check as easily.

So, for every claim that can rot:

1. **Qualify it** — "measured at v0.12.0". A dated claim ages honestly; an undated one is
   unfalsifiable-by-inspection, because a reader can't tell whether it's current.
2. **Make it self-updating, or track it with a test** — prefer the test. A guardrail that
   re-measures the artifact and fails when the doc drifts past a tolerance converts "someone
   should re-check this" into "it cannot be wrong by more than one release." Skip the test
   when its input is absent (an unbuilt `dist/`) so it doesn't red a fresh clone; it should
   bite in the pre-tag/publish flow, where it counts.
3. **State increments as increments, or don't** — a table row reading "+ Transpiler 5 KB"
   next to "VM 66 KB" gets read as "the transpiler is 5 KB" when it's 64 KB standalone.
   Prefer independent, directly-checkable rows over deltas that require the reader to
   reconstruct your arithmetic.

The same discipline applies to prose claims that overstate a real result: say what you
*have* proven, not the neighbouring stronger thing. "Termination is guaranteed by fuel
metering" is unassailable; "solves the halting problem" is the same work described in a way
that invites dismissal. — seen in: tjs-lang (`src/bundle-size.test.ts`, after a cold review
found every row of the bundle table stale)

## A "decided against" note is only as strong as its reconsider-if trigger

Numbers rot; so do *scope decisions*. A "we deliberately don't support X" note reads as settled,
but it rests on a premise about the world — usually "no consumer needs X" — that can quietly stop
being true. The load-bearing part of the note is therefore **not** the decision, it's the
**reconsider-if trigger**: the named condition that flips it. A note without one is an assertion
that hardens into dogma; the tell of a weak one is that its premise is an unvalidated "nobody needs
this," which is an *assumption*, not a finding, and has to be re-checked against real consumer
signal rather than trusted because you wrote it down once.

So when you record a "decided against":

1. **Name the trigger explicitly** — "reconsider if a consumer needs to validate schemas off the
   wire" — and make it a condition you'd actually notice firing (an issue, a downstream request),
   not a vibe.
2. **When it fires, reverse promptly and record the reversal** — don't defend the old note because
   it was written confidently. Strike it (don't delete: leave it as a worked example) and cite what
   tripped it.
3. **Treat a triggerless "we don't do X" as a smell** in review — it's the shape that calcifies.

— seen in: tosijs-schema's "no `oneOf` support" note (2026-08-19), which *worked* precisely because
it named its trigger ("if a consumer needs off-the-wire JSON Schema, which uses `oneOf`"); issue #8
tripped exactly that trigger four days later and v1.8.0 reversed it cleanly. The reversal was easy
because the note had already said what would change its mind — the failure mode to avoid is the
triggerless version that would have been argued *against* the consumer instead.

## Baseline artifacts: every product ships `llms.txt` and a `CHANGELOG.md`

Both are how a project talks to consumers it never meets — and agents are first-class
consumers here. Every product (anything a consumer installs, deploys, or reads docs for)
ships both and keeps them current:

- **`CHANGELOG.md`** (Keep a Changelog format). Release notes are the API's history, and the
  cross-project protocol depends on them — "close the issue naming the version" only helps a
  downstream agent if the version's changelog says what changed. [`releasing.md`](releasing.md)
  requires an entry per release; if the file is missing, **create it at the next release**
  (coarse backfill from git tags is fine).
- **`llms.txt`** — the LLM-readable index of what the project is and how to use it, served
  from the deployed site root where a site exists, at the repo root otherwise.
  - **Doc-site projects get it generated** — `buildSite` (tosijs-ui's doc-system,
    `make-llms-txt`) emits it; it's covered by the generated-files rule below. Don't
    hand-edit it.
  - **Everything else hand-authors it at the repo root** and updates it per "agent-facing
    docs travel with the code" (below) — when an entry point, command, or endpoint changes,
    `llms.txt` changes in the same commit. haltija regenerates it from `src/api-schema.ts`
    with CI drift-gating; that's the strongest form.

A missing `llms.txt` makes every downstream agent re-derive the project from source; a
missing changelog breaks version-naming in issue closes. Neither is optional because a repo
is private — private repos have agent consumers too. — raised by the repo owner 2026-07-21;
at that point 8 of 14 linked projects shipped both, and the sets were identical — the gap
list (tosijs-schema — fixed at 1.5.0, tosijs-editor, lukko, loewald-dot-com, kith-email, static-assets, ariosto)
is tracked by issues filed on each.

## Generated files are committed — build before you commit

- **Run `bun run build` before committing so tracked generated files match source.** `dist/`,
  `docs/`, `llms.txt`, `src/version.ts`, `src/icon-data.ts` are committed in most repos and
  shipped in the package — stale outputs ship broken behavior. Never hand-edit or revert their
  large diffs. — seen in: tosijs, tosijs-ui, tosijs-3d, haltija
- **`src/version.ts` is generated from `package.json`, never source.** The prebuild stamps it
  and `index.ts` re-exports it; bump the version in `package.json` only. Hand edits are
  overwritten. Same idea syncs `tauri.conf.json` in Tauri apps. — seen in: tosijs, tosijs-ui,
  react-tosijs, tosijs-editor, haltija, lukko
- **For generated-file merge/rebase conflicts, set the merge=ours driver once per clone:**
  ```bash
  git config merge.ours.driver true   # .gitattributes marks generated files merge=ours
  ```
  Then rebuild to regenerate canonically. The driver isn't stored in the repo, so without it
  every generated-file conflict stalls the rebase — and hand-resolving is pointless since the
  next build overwrites them. — seen in: tosijs-ui
- **Is the output committed or gitignored? Check per repo.** Most repos commit
  `dist/`+`docs/` (a release diff includes big regenerated bundles; don't be alarmed).
  `docs/` must be committed wherever Pages serves it. tosijs-editor gitignored both and
  served Pages from the `master` root until it adopted `tosijs-ui/site` (2026-09-06); it now
  commits `docs/` like everyone else and still gitignores `dist/` (unpublished package).
  Canonical detail in [deployment.md](deployment.md). — seen in: tosijs, tosijs-ui, tosijs-editor

## Publishing a library: externalize peers, emit types separately

- **Wire sibling ecosystem deps as `file:` links locally, but declare them as
  `peerDependencies`** (mirror in `devDependencies` for local dev). Peers stop consumers from
  shipping duplicate framework copies; `file:` links let you iterate against unreleased upstream
  locally. — seen in: tosijs-product, tosijs-editor, react-tosijs
- **Build the shipped lib with `Bun.build` marking peers external, and emit `.d.ts` separately**
  via `tsc --declaration --emitDeclarationOnly` (then flatten types out of `dist/src/` if tsc
  nested them). Ship dual format: ESM with peers external + a self-contained IIFE for
  `<script>`/CDN. Full release runbooks live in [releasing.md](./releasing.md). — seen in:
  react-tosijs, tosijs-editor, tosijs-product, tosijs-ui

## Ecosystem gotchas

- **Never call native `confirm()`/`alert()`/`prompt()` inside a Tauri/webview** (especially in
  async or menu callbacks) — they fail silently and the action no-ops. Use in-app UI
  (`TosiDialog.prompt/confirm/alert`). — seen in: kith-email, lukko
- **Agent-facing docs travel with the code.** When you change an entry point, CLI command,
  script, or endpoint, update the doc that agents read (`CLAUDE.md`, `llms.txt`, a plugin's
  `SKILL.md`) *in the same change* — they silently drift otherwise, and some repos gate this in
  CI (`git diff --exit-code` after re-running the generator). The generalized form — delete the
  second copy and generate it — is [documentation-surface.md](./documentation-surface.md)
  (proposal).

  **Running the generator is not the gate — diffing the result is.** tjs-lang's CI ran
  `bun run make` (which regenerates four committed paths) and never looked at the output, so
  it proved only that the build did not crash. `demo/docs.json` sat twelve documents stale
  underneath a green run, shipping claims the repo had already corrected — and, separately,
  6MB of a third party's changelogs that a scratch directory had leaked into it. This entry
  named tjs-lang as an example of the practice while tjs-lang was not yet doing it; it is
  now (0.13.0). — seen in: tjs-lang, haltija

## Content is code: fix assets at the source, never in the importer

When content (models, textures, audio) is **under your control**, it conforms to the
pipeline's conventions in the *source file* — never via compensating transforms at import
or load time. A code-side rotation that makes a mis-authored model "look right" is a
monkey-patch on every future consumer of that asset, and it composes catastrophically
with frame bugs you haven't found yet: compensating for a *mirrored* frame with a
*rotation* produces a craft that looks correct and flies chirally backwards (inverted
pitch, camera on the nose side) — a far harder bug than the one being papered over.

- **Keep a known-good reference asset in the scene while authoring** and match it
  visually. The ecosystem convention is **Blender defaults: -Y forward (the model's
  face shows in Front view / Numpad 1), +Z up, -X starboard** (the right-hand rule
  forces -X given the other two — stated so nobody has to derive it) — chosen deliberately so generic
  Blender tooling, tutorials, and the glTF exporter's front-faces-+Z mapping all agree
  with our content. The reasoning: Blender is central to the content workflow for the
  indefinite future — nobody else is going to build a bleeding-edge do-everything 3D
  suite with a decent UI again — so conventions bend toward Blender, never the reverse. ⚠️ Legacy caveat: assets exported before this decision (e.g.
  tosijs-3d's `test-2.glb` scout) are +Y-forward and fly correctly only via a
  double-negation in the old pipeline — they get re-exported, not imitated. The
  engine-side forward mapping is defined in ONE place (tosijs-3d's library
  canonical frame — see its issue tracker), never per-asset.
- **Apply all transforms** (Blender Ctrl+A) once oriented, so mesh data ≡ world frame —
  zero object rotation/scale. That property is what makes an asset immune to
  exporter/loader disagreements about when transforms get baked; imported legacy content
  (Cheetah 3D-era files) typically carries the convention in an object-level rotation
  and needs this normalization.
- If an asset renders 180°-flipped, **check the node hierarchy for a negative scale
  before touching content** — Babylon's glTF `__root__` carries `scaling [1,1,-1]`; a
  mirror is not a rotation, and "fixing" content against a mirror bakes in wrongness.
- Content you *don't* control (third-party formats) is the exception — normalize it once
  at ingestion into a conforming source file, then treat that as the source.

— seen in: manta-recon (the orientation saga: a content flip compensating for the
mirrored `__root__` control frame, then a Y-up Cheetah legacy frame — two days of
"flying backwards"), tosijs-3d (scout/test-2.glb as the reference frame)

## Code you write should read like the code around it

Match the surrounding file's naming, comment density, and idioms. Consistency beats
personal preference. The ecosystem's house style (see [code-quality.md](./code-quality.md)):
single quotes, no semicolons, 2-space indent, ES5 trailing commas.

## Editing conventions

- Small, surgical edits. Don't reformat files you're only touching one line of — several
  repos have `.prettierignore` entries for hand-curated files (e.g. tosijs `xin-types.ts`).
- Reference code as `file_path:line` in notes and reviews — it's clickable.

## Reports carry facts, not blame or credit

Owner norm for all communication — reports, commit messages, reviews, AARs, conversation.
The work is one collaborative system (the owner plus agents following the owner's
instructions), so assigning fault or merit inside it is beside the point; **the only thing
that matters is what changed and why.** A report has four parts:

1. **What happened.**
2. **Why it matters — or doesn't.**
3. **What should be done about it.**
4. If that's unclear: **what needs to be decided, and briefly, what's at stake.**

Skip the texture: no mea culpa ("that's on me", "all three were mine" — the same
self-flagellation the BLOCKER-is-a-status rule targets, in commit-message form) and no
credit assignment in the other direction either ("the owner's idea" as flattery). Both add
words without information and the blame kind distorts the next iteration.

**Keep provenance; drop ownership-of-fault.** `— seen in: project` and evidence grading
("owner decree", "incident-derived") are epistemic traceability — they exist so entries can
be trusted and retired, and they stay. "Whose fault" and "whose brilliance" serve nothing
and go.

## Committing: path-limit it, then verify what you actually committed

- **`git add <file> && git commit` does NOT commit only that file.** `git commit` commits the
  **whole index** — including anything already staged that *you* didn't stage. Path-limit it:
  ```bash
  git commit -m "..." -- path/to/file
  ```
- **Always verify:**
  ```bash
  git show --stat --name-only HEAD
  ```
- **Never assume a repo's index is clean**, especially one you didn't start the session in. Run
  `git status` *before* committing. This is a real incident, not a hypothetical: a one-file docs
  commit in `tosijs-product` swallowed a dozen pending `demo/`+`dev.ts` deletions that were
  already staged in that repo's index.
- **If it happens:** `git reset --soft HEAD~1` restores the index exactly as it was, then
  re-commit with the pathspec. Verify again.

## Stay in your repo; check what's been filed against it

- **You work in one repo.** If you hit a problem that belongs to another (tosijs, tosijs-ui,
  tjs-lang, tosijs-schema…), **file it there — don't go fix it**: a task on its board, or an
  issue on its GitHub if it isn't enrolled. Editing another repo
  bypasses its tests, conventions, and release gate, and strands changes nobody is watching.
  If it genuinely can't wait, **ask for signoff first**. Full protocol:
  [`cross-project.md`](cross-project.md).
- **When starting substantive work**, see what your consumers have told you: `virta brief`
  on the board, otherwise
  ```bash
  gh issue list -R tonioloewald/<this-repo> --state open
  ```
  Those asks are where your seams are missing. Also skim your own work (the board, or
  `TODO.md`) and what you're waiting on (`virta list "from:<this-repo>"`, or `UPSTREAM.md`).

## The self-improving habit

When you finish substantive work, ask whether you learned something that would have saved
time if it had been written down. Project-specific → the project's `CLAUDE.md`. Cross-project
→ contribute it here (`../CONTRIBUTING.md`).

## Project-specific practices

_(dev-loop quirks that haven't earned a cross-project rule yet)_

- **tosijs** — `bin/site.ts` is the *only* build entry; it wraps `tosijs-ui/site` and also owns
  library bundling via `Bun.build` into `dist/{index.js IIFE, module.js ESM, main.js CJS}` plus
  `module.debug.js`/`module.safe.js`. Don't add side-channel build scripts — they miss version
  stamping, doc generation, and the debug/safe variants.
- **tjs-lang** — the `bunfig.toml` alias (`tjs-lang` → `./src/index.ts`) + `.tjs` preload only
  apply *inside* the repo; scripts in `/tmp` resolve to `node_modules` instead. Use absolute
  `src/...` paths for experiments outside the tree.
- **lukko** — keep all Node/Bun APIs (`fs`, `path`, `os`, `Bun.spawn`) in `serve.ts` and its
  imports; the browser entry (`src/main.ts`) must be pure UI talking to the server over
  fetch/SSE, or `Bun.build`'s browser target breaks. Use explicit `.js` extensions in relative
  TS imports.
- **haltija** — respect build-step ordering in `scripts/build.ts`: the IIFE component bundle
  (`dist/component.js`) must be built *before* embed-assets, since the server bundle embeds the
  widget. Don't reorder.
- **loewald-dot-com** — emulators run *compiled* code from `functions/lib/`; `cd functions &&
  bun run build` and restart emulators after any functions change or you're testing stale code.
- **static-assets** — keep heavy/binary/paid-bundle assets OUT of git; commit only
  `metadata.json` + directory structure (the manifest) and repopulate `assets/**` before
  deploying. A fresh clone has the manifest, not the payload, by design.
- **tosijs-product** — when embedding raw HTML in README/markdown (rendered by `marked` with no
  sanitizer, then hydrated), keep the whole `<style>`+custom-element block free of blank lines
  (CommonMark ends a raw-HTML block at the first blank line) and scope its CSS under a wrapper
  class.
- **kith-email** — never build tosijs id-path values containing `[`, `]`, `/`, or spaces;
  sanitize with `str.replace(/[\[\]\/\s]/g, '_')` or you corrupt path parsing and bindings.
- **tosijs-editor** — `bun run format` references eslint/prettier that aren't declared as devDeps and
  have no config file; a fresh clone hits "command not found" — invoke via `bunx` or install
  first.
- **tosijs-schema** — generate user-facing docs from executable code (`bun examples.ts >
  examples.md` during `pack`) so docs can't drift from real behavior.

## A command line refuses what it doesn't understand

An unknown flag is an error: exit non-zero, name it, and suggest the nearest known flag.
Never ignore it. `tjs check src --max-warning 0` (one letter short) passed a zero-warning CI
gate on a tree full of warnings, and `weekly-maintenance.ts --dry-run` (it reads `--dry`)
wrote to every board for real.

- **Declare every flag once per command, in a table,** and derive the parser, the dispatch
  and `--help` from it. A test fails on a declared flag the command never reads.
  `process.argv.includes('--flag')` is the anti-pattern: it ignores every typo. The shared
  tools use [`tools/args.ts`](../tools/args.ts).
- **Help and version only as the sole argument, or before the command.** `-v` read anywhere
  made `tjs check … --max-warnings 0 -v` print the version and exit 0.
- **A runner's file path ends the tool's own arguments.** Everything after `tool run file`,
  or after `--`, belongs to the program being run.

— seen in: tjs-lang (0.14.2, #4619), tosijs-coding-practices (#4699)

## Never `pkill -f` a pattern the whole ecosystem shares

The dev server's identity is its **port**, not its command line. `bun bin/site.ts` is the
entry point in tosijs-editor, tosijs, tosijs-3d and tosijs-virta — every repo on this
machine that uses the `tosijs-ui/site` doc system — so

```sh
pkill -f "bin/site.ts"      # kills FOUR projects' dev servers
```

Measured on the shared dev machine: that pattern matched `tosijs-editor` on :8789 and
`tosijs-3d` on :8030 simultaneously, while a haltija session had live tabs against :8030.
An agent restarting its own dev server takes down whatever the owner was looking at in
another repo, and neither of them gets an error — the tab just stops responding.

Target the port, and **verify the process is yours before killing it**:

```sh
pid=$(lsof -ti:8789 -sTCP:LISTEN | head -1)
cwd=$(lsof -a -p "$pid" -d cwd -Fn | grep '^n' | sed 's/^n//')
[ "$cwd" = "$PWD" ] && kill "$pid" || echo "refusing: :8789 is served by $cwd"
```

The refusal matters as much as the kill: a port collision means someone else's server
already holds it, and killing it is the wrong repair. The same applies to any `pkill -f`
over a build tool, a watcher or a test runner — the pattern that identifies YOUR process
is almost never the one that identifies the program. — seen in: tosijs-editor (2026-09-27,
four times in one session before the owner noticed)
