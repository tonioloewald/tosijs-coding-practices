# Code quality

## Formatting & linting

- **Run `bun run format` before committing.** Across the stack this is `eslint --fix`
  then `prettier --write` (some projects scope eslint to `src demo`). One command, in that
  order. — seen in: tosijs, tosijs-ui, tosijs-product, tjs-lang, tosijs-editor
- **Prettier house style:** single quotes, **no semicolons**, 2-space indent, ES5 trailing
  commas, ~80 col. Prettier is deliberately **pinned to v2** in most repos — don't "upgrade"
  it; v3 reflows the whole tree. — seen in: tosijs, tosijs-ui, tosijs-3d, tosijs-product,
  tjs-lang, loewald-dot-com
- **Prefix intentionally-unused args/vars with `_`** (matches every config's
  `argsIgnorePattern: '^_'`); otherwise lint fails. — seen in: tosijs, tosijs-ui,
  tosijs-product, tjs-lang, tosijs-3d
- **Match the file, not a global rule.** Some repos have **no committed eslint/prettier
  config** (react-tosijs is 2-space, *double*-quoted, *with* semicolons). If there's no config
  file, copy the surrounding code's style — don't impose the single-quote/no-semi default.
  A `format` script is not evidence a formatter is installed: tosijs-editor's referenced
  eslint and prettier when neither was a devDependency, so it failed on a clean install
  (fixed 2026-09-07 — Prettier v2 + house style, and no eslint: `lint` is
  `tsc --noEmit --noUnusedLocals --noUnusedParameters`, which covers what eslint would catch
  in a small TS library without the plugin surface). Check the devDependencies before
  trusting the script. — seen in: react-tosijs, tosijs-editor
- Pre-existing lint errors in unrelated files are expected — don't let them block your
  commit, and don't fix-and-reformat files you aren't otherwise touching.
- Respect `.prettierignore`. Some files are hand-laid-out on purpose (e.g. tosijs
  `xin-types.ts`) — reformatting them is a regression. — seen in: tosijs
- **Prettier never formats markdown: `*.md` goes in `.prettierignore`.** Markdown is
  authored prose and, across the stack, the product (doc sites, `llms.txt`, ePub). With
  `proseWrap: preserve`, all prettier does to a `.md` file is escape literal characters
  (`a * b` → `a \* b`), pad table cells, and rewrite bullets and emphasis (`*n*` → `_n_`).
  Those are edits to content, not layout. It also fights the doc system's toc writer
  (tosijs-ui#165). Agreed at the tosijs-ui level, but it did not propagate: tosijs-3d's
  `bun format` rewrote every `.md` until 2026-09-25, and tosijs-3d-ensemble and tjs-lang
  still format markdown. Also never pass `.md` files to `prettier --write` by hand (an
  agent doing so is how the tosijs-3d gap was noticed). **Put it in the Prettier config**, where every entry point reads it (editors'
  format-on-save, lint-staged, a bare `prettier --write`), not just one script:
  `"overrides": [{ "files": ["*.md", "*.markdown", "*.mdx"], "options": { "requirePragma": true } }]`.
  Verified on Prettier 2.8.8, including the `--stdin-filepath` path editors use. (This doc and
  tosijs-ui 1.16's first cut claimed a v2 config couldn't exclude markdown; `requirePragma` does.)
  `tosijs-format` (tosijs-ui 1.16+) is an optional convenience on top: `eslint --fix` then
  prettier with markdown excluded, `--check` for CI. Repos BELOW tosijs-ui in the stack (tosijs,
  tosijs-schema) should use the config alone rather than depend on tosijs-ui to format.
  — seen in: tosijs, tosijs-ui, tosijs-3d
- **In markdown prose, never let a wrapped line begin with `+`, `-`, `*`, or `1.`.** Per
  CommonMark that starts a list, so the marker is swallowed and vanishes from the rendered
  output: `JSON-Schema\n  + $predicate` renders as a nested bullet reading "`$predicate`
  as..." — the `+` is simply gone. Keep the operator off column one (rewrap, or put the
  clause on one line). Prettier used to surface this by rewriting such a `+` bullet to `-`;
  with Prettier off markdown (owner decision, above) that signal is gone, so read diffs of
  prose for it, and a doc-build warning for it is planned in tosijs-ui. — seen in: tjs-lang
  (CHANGELOG.md, TODO.md — it recurs)
- **Superseded: the `embeddedLanguageFormatting: 'off'` override for `*.md`.** It stopped
  Prettier reformatting executable fenced code inside markdown (turning two lines `'5' == 5`
  and `[1] == 1` into `;('5' == (5)[1]) == 1`). With Prettier not touching markdown at all,
  it is unnecessary. The earlier argument here, that Prettier should keep formatting markdown
  prose because it reveals the swallowed-list-marker bug, was overruled: the prose edits cost
  more than that one signal. Prettier never touches comment contents, so `/*# … */` doc blocks
  were always safe. — seen in: tosijs-editor, tjs-lang

- **Never silence format/lint in a verification pipeline, and always chain with `&&`.** A
  `bun format 2>/dev/null` (or an unchained `format; test`) lets a lint failure ride to green:
  the failure prints nothing, the pipeline continues, and the broken state ships. Seen twice in
  one tosijs-3d session — one silenced failure reached a push (commit 81328438), and a later
  `bun format` non-zero exit surfaced only because it was chained. Related trap: when a dev
  server's start script runs `format && serve`, "the server won't start" can MEAN "lint failed"
  — check the format output before debugging the server. — seen in: tosijs-3d

## TypeScript conventions

- **Strict mode, full type coverage.** The working strict baseline is Bun bundler-mode:
  `moduleResolution: 'bundler'`, `allowImportingTsExtensions`, `verbatimModuleSyntax`,
  `noEmit`, plus `noUncheckedIndexedAccess` / `noImplicitOverride` /
  `noFallthroughCasesInSwitch`. Array/record access is possibly-`undefined` by design; use
  explicit `.js` extensions in relative imports where the config demands it. — seen in:
  kith-email, tosijs-schema, lukko
- **`tsc` is the type gate, not `bun build`.** `bun build` does **not** type-check or emit
  `.d.ts`. Wire `tsc -p tsconfig.build.json --emitDeclarationOnly` (or `tsc --noEmit`) into
  the build and run it directly while developing; a type error must fail the build. — seen
  in: haltija, tosijs-editor, react-tosijs, tosijs-schema
- **`any` is permitted where it earns its place** (the shared ESLint config sets
  `no-explicit-any: 0`) — but it's a smell, not a default. — seen in: tosijs, tosijs-ui,
  tosijs-product, tjs-lang
- **Uppercase wrapper types** (`String`, `Number`, `Boolean`, `Function`) are intentionally
  allowed via a tosijs `ban-types` override — do not "helpfully" convert them to lowercase;
  they're load-bearing for boxed-scalar/proxy machinery (boxed scalars literally proxy over
  `Number`/`String`/`Boolean` wrapper objects). — seen in: tosijs
- **Exported classes must be named** — `tsc --declaration` fails (TS4094) on exported
  anonymous classes with private/protected members. Never `export default class {}`. — seen
  in: tosijs

## Never hand-edit generated files

- `dist/`, `docs/`, `version.ts`, `llms.txt`, `icon-data.ts`, `embedded-assets.ts`,
  generated `*.md`/`*.json` — all are **build output**, often committed to git and shipped in
  the package. Never hand-edit them or revert their (large) diffs. Bump the version in
  `package.json` only; the prebuild stamps `version.ts`. Run `bun run build` before
  committing so committed generated files match source. — seen in: tosijs, tosijs-ui,
  tosijs-3d, react-tosijs, tosijs-editor, haltija
- **Enforce it with a "docs-drift" check:** rerun the generator in CI (or locally) and fail
  via `git diff --exit-code` on the generated set. Cheap way to guarantee committed
  artifacts stay in sync with their source/schema. — seen in: haltija
- For repos that commit regenerable artifacts, set the `merge=ours` driver once per clone
  (`git config merge.ours.driver true`; `.gitattributes` marks the files) so rebases don't
  stop on pointless generated-file conflicts — then rebuild to regenerate canonically. — seen
  in: tosijs-ui

## CSS is code

- **Never write CSS as raw strings, `var()` strings, or `document.createElement('style')`.**
  Style through tosijs facilities: `StyleSheet(id, spec)` / `XinStyleSheet`, static
  `lightStyleSpec`/`shadowStyleSpec` on components, and `vars.*` / `varDefault.*` /
  `initVars` for theming. No magic numbers — use the scaled variants (`vars.spacing50`).
- The built-ins are deduped, typed, bindable, and drive dark-mode/theming by recomputing
  from a few brand colors; hand-rolled style injection bypasses all of it. `static styleSpec`
  is deprecated — pick light vs shadow explicitly. — seen in: tosijs-ui, tosijs-3d

## TJS type-safety

Where a module is TJS, lean on runtime validation at boundaries rather than trusting types
alone. See [tjs-lang.md](tjs-lang.md) for `safety inputs` / `safety none` and monadic errors.
Note the TJS gotcha: a colon value like `function foo(x: 'default')` is an **example** (a
required param whose type widens to `string`), *not* a string-literal type. — seen in:
tjs-lang

## Recursive structural ops must be cycle- and shared-ref-safe

Deep-equal, deep-clone, format/serialize, and any hand-rolled tree walk must handle **shared
references (DAGs), not just true cycles.**

- **`JSON.stringify` guards cycles but not DAGs.** A graph that shares one child twice per level
  (`{a: n, b: n}`, N deep) has O(N) nodes but a 2^N *unfolded* tree; `JSON.stringify` re-expands
  every shared reference and blows up exponentially — it throws only on a genuine cycle. Under
  bun/JSC there's no max-string cap to save you: it allocates into the gigabytes and OOMs the
  machine. A naive `deepEqual` has the same shape in *time*.
- **Fix: memoize, and bound the output.** For equality, memoize visited pairs
  (`WeakMap<object, WeakSet<object>>`) and return `true` on a repeat — coinductive, collapses
  O(2^depth) → O(nodes), and terminates on real cycles too. For formatting, thread a `WeakSet`
  and emit `[shared]`/`[Circular]` on re-visit, plus a hard output-length cap so even a huge
  non-shared object truncates instead of allocating unboundedly (what `util.inspect` does).
- Allocate the memo lazily on the first *nested-object* descent, so flat-object compares — the
  common case — pay nothing.
— seen in: tjs-lang#21 — its own `expect`/`deepEqual`/`format` and the user-facing `Is` all blew
  up on DAGs; same class as bun's assertion-formatter OOM (oven-sh/bun#34178)

## The style guide — what good code looks like here

This file *is* the general style guide; this entry makes that role explicit and gives it a
shape (owner-requested, 2026-09-01). Three levels:

1. **General** (this file): the house style (single quotes, no semicolons, 2-space indent,
   ES5 trailing commas), match-the-surrounding-file, DRY-when-downhill, small surfaces,
   comments only for what code can't say, errors as curriculum.
2. **Per-project deltas** live in that project's `CLAUDE.md` — as *deltas that link here*,
   never paraphrases (cross-project.md). A project with no deltas section inherits this file
   wholesale, and that's the common, correct case.
3. **Exemplars over rules**: each project's examples and doc-site samples are the style
   guide's executable form — which is why the examples audit (testing.md, Tier 3) checks
   that they exemplify current practice. When a rule here and a shipped example disagree,
   one of them is a bug; fix whichever is wrong, in the same change.

Tier 3's style-conformance check measures drift between this guide and the code actually
being written — including render-creep in component leaves (see review.md Tier 3), where
philosophy says static-by-default and the measurement says whether reality agrees.

## Naming & idioms

**The house prefix conventions, stated explicitly** (owner, 2026-09-15 — tacit conventions
are exactly what an agent back-fills with mainstream defaults, per model-priors.md "The
missing prior"; write them down or inherit React's):

| Pattern | Means | Notes |
| --- | --- | --- |
| `isFoo` / `hasFoo` | boolean property | typically computed or read-only — don't write to one without checking |
| `handleFoo` | handles an event of type `foo` | the house callback convention |
| `on<Event>` | **forbidden as a callback prop** | the element factory intercepts any `on*` prop as an `addEventListener` target; the field stays null, the callback silently never fires |
| `initFoo` (`initAttributes`, `initVars`) | initialization-time declaration | consumed once at setup, not a live property |
| `bind<Thing>` | binding factory | wires state↔DOM; not an imperative setter |
| `static preferredTagName` | the component's tag | survives minification; never derive tags from class names |

Extend this table **the moment you catch yourself (or an agent) assuming a convention** —
an unwritten convention reads as "no convention" to every fresh context, and the blank gets
filled with the mainstream prior.

- Match the file you're in. See [web-components.md](web-components.md) for the component
  conventions in depth. — seen in: tosijs, tosijs-3d, tosijs-product
- `static preferredTagName` over derived tag names (survives minification). See
  [web-components.md](web-components.md).
- **Open the main module file with a `/*# ... */` markdown doc-comment block** (usage,
  how-it-works, commands). It feeds generated docs — keep it in sync when the public API
  changes. Only fenced blocks tagged `js`/`html`/`css`/`test` become live examples; use bare
  ``` for non-runnable snippets. — seen in: tosijs-editor, tosijs, tosijs-ui, tosijs-3d
- **Don't ship a package name that near-collides with a sibling — and if one slips out,
  rename before the first external consumer, because that window never reopens.**
  `tosijs-schematic` vs `tosijs-schema` read as related-but-distinct to their author and
  as the same thing to everyone else; the confusion was observed in practice within two
  days of publishing. A README "not to be confused with…" callout documents the debt, it
  does not pay it down. The rename window is measured in **consumers, not time**: with
  zero external dependents the whole cost was five files, an npm deprecation, and a
  GitHub redirect (which preserves issue URLs); one shipped dependent later it becomes a
  permanent alias. Two corollaries: (a) test a candidate name by what a reader skimming
  an issue list would assume it means — `floorplan` beat `wireframe` because it names a
  *document of a live structure*, not a sketch of a proposed one; (b) scope the rename
  honestly — exported API names that are a multi-producer contract mid-adoption stay put
  (renaming `SchematicRecord` would have broken two producers to disambiguate nothing).
  — seen in: tosijs-floorplan (née tosijs-schematic) vs tosijs-schema, 2026-08-09

## Change the funnel, not the consumer — and check the scope of the seam you picked

Before patching a pipeline, ask **what scope does this intervention point have**, and
compare it with the scope you intended. The two diverge silently, and the wrong seam
usually *works* — for the case you tested.

The trap is that discoverability and scope are frequently **inverted**: the narrow,
per-consumer seam tends to sit on the object you already hold, while the funnel that
governs everything is reached through some less obvious owner. So the reach that feels
natural is the one that quietly scopes your change to a single path.

- Symptom of having picked wrong: **two clients of the same setting disagree** — one
  device, one entity, one caller behaves and another doesn't. That is a scope error
  wearing a bug's clothes; adding a second patch to fix the second client entrenches it.
- The question that routes it correctly is usually about *meaning* vs *routing*: whatever
  decides what something MEANS belongs at the funnel, whatever merely delivers it can be
  per-consumer. (Input: sources produce axes, the **mapping** decides what axes mean,
  providers route them to consumers — so "which way is up" is mapping-level, always.)
- Patch the **installer** rather than the installed value when the funnel is re-created
  during normal operation (per-entity remaps, respawns, reconnects). Otherwise the fix
  survives only until the next swap.
- If a library made you pick, that is worth an upstream issue about **affordance**, not
  just a local fix — the next adopter will reach for the same wrong thing.

— seen in: manta-recon (a global invert-pitch setting patched onto the aircraft's own
input provider worked for the keyboard and left the touch gamepad inverted; moving it to
the mapping made the divergence unrepresentable — tosijs-3d#10)

## A small API surface is what makes future refactoring cheap

Everything a consumer can name you must keep true forever; everything else you are free to
rewrite (tosijs extracted and re-vendored its entire schematic renderer with zero consumer
impact — what shipped was `schematicSVG(map)`, not its internals). Every
incidentally-public helper is a load-bearing wall you didn't mean to build: the refactor
gets harder because the *promises* multiplied, not the code. So **be reluctant at the
export, generous inside** — one function with options over five near-duplicates; helpers
module-private until a second real consumer appears; provisional surface marked
EXPERIMENTAL where consumers see it. Corollary: a size regression behind a tight API is a
*scheduling* question, not a design one — see [performance.md](performance.md#bundle-size).

## Deprecations

The stack removes APIs slowly: a deprecated name keeps working and emits a **single**
`console.warn` per feature (tracked in a `Set`). When you deprecate something, follow that
pattern — warn once, keep it working, document the replacement. When you *use* the stack,
prefer `.tosi.value` (symbol-keyed, cannot be masked by a data property named `value`) over
bare `.value`, and either over the deprecated `xin*` spellings. Note `tosiValue()` itself is
**not** deprecated — see [state-and-schema.md](state-and-schema.md). — seen in: tosijs, haltija,
loewald-dot-com

### When a deprecation alias is the WRONG answer

The warn-once-and-keep-working pattern assumes the old name still _means_ something. It
doesn't when the old name was a **knob whose setting became unconditional** — then keeping
it working is worse than removing it, because a knob that no longer controls anything is a
lie with a compatibility guarantee attached.

tjs-lang 0.13.0 abolished nine mode directives (`TjsEquals`, `TjsStandard`, …). Aliasing them
to no-ops would have meant `TjsEquals` silently doing nothing in a file that already had
honest `==`, and — far worse — `TjsCompat`-style "off" spellings silently doing nothing in a
file that expected JS semantics. So they became **errors that name the replacement**.

The test: **does the old spelling still describe a real choice?** If yes, alias it. If it
named a choice that no longer exists, make it an error and say what replaced it.
— seen in: tjs-lang (nine mode directives abolished in 0.13.0)

**Deprecation is a claim about a REPLACEMENT, so test the replacement — with the caller's
actual value.** Two failure modes, both shipped, both in the same API.
— seen in: tosijs 1.9.0 (`v1.8.2..5dea259`)

> **Don't deprecate the primitive your own recommended sugar emits.** tosijs deprecated
> the `bindList` element prop while `.tosi.listBinding()` — the recommended API — emitted
> exactly that prop. The recommended path warned its own callers from inside itself, and
> the message could not even be *written*: the replacement is a spread, not a `{ key:
> value }` prop, so the advice string read `Use { .tosi.listBinding(): … }`. Routing
> around the unwritable message, rather than questioning the deprecation, produced a
> silent list-destroying key collision at two call sites and a breaking change to a
> public return shape.
>
> **A deprecation can be right for one VALUE and wrong for another under the same key.**
> `bindText: proxy` has an exact plain-prop replacement (`textContent: proxy`).
> `bindText: 'some.path'` has none — `textContent: 'some.path'` sets the literal text and
> silently does not bind, and the `disabled` equivalents assign an always-truthy string
> that permanently disables the control. So the warning told a caller to write something
> strictly worse than what they had, and `@deprecated` on the whole prop struck through
> correct code in every editor. The rule that survived: **deprecated iff a plain
> replacement expresses it exactly — evaluated per value, not per key.**
>
> The tell in both cases: *you cannot write the replacement as a concrete line of code the
> caller could paste.* If the advice string won't compile, the deprecation is wrong, not
> the wording. (A downstream consumer reached the second conclusion independently while
> the upstream `.d.ts` had already conceded it in prose — read your own docs as evidence.)

## Fail loudly; degrade honestly

Silent failure is the dominant defect class in this ecosystem, measured: **14 of 56 issues
(25%) on one repo's entire backlog** were "it did nothing and said nothing" — a component
rendering empty on a resolution failure, an orchestrator swallowing `tsc` errors, a dev server
serving stale artifacts after a failed rebuild, a destructive `rm -rf` with no guard. Adopt as
a design rule and a review lens, not as one-at-a-time fixes:

- **No empty render on failure.** A component that can't resolve its input renders an error
  state, not nothing. Blank-forever is the failure mode that most punishes a consumer who
  can't file an issue and get a same-day fix.
- **No swallowed exceptions** in orchestrators, dev servers, or build pipelines. Exit nonzero
  or surface the error; "kept going" is not resilience.
- **No destructive filesystem op without a guard** (`rm -rf` of a directory that could contain
  source is the recorded worst case — silent data loss).
- **Degrading is fine; lying about it is not.** A fallback (screenshot → schematic, rich →
  plain) must say it's the fallback. A low-fidelity result presented as the real thing is a
  *third* failure mode, distinct from failing and from succeeding — a failed screenshot is at
  least honest about having failed.
- **A partial failure is worse than a total one.** A total mismatch is a hypothesis you can
  test in one step; a partial one leaves the surrounding machinery working, which actively
  *supports* the wrong hypothesis (the bug must be in the code you just wrote). Recorded
  twice: a partially-deduped duplicate dependency where state worked and the view silently
  didn't; a scanner corrupting four fixture suites of which only one turned red — the other
  three converted cleanly and lied at runtime. The rule it yields: **a defect is visible in
  proportion to how badly it breaks things, which is exactly backwards from how much it
  costs** — so weight review attention toward the failures that would present quietly.

— seen in: tosijs-ui (#61), tosijs, tjs-lang, tosijs-platform, manta-recon

## A warning is not a boundary

The sharper companion to *fail loudly*: once you know a call can do harm, **warning about it is
not a mitigation** — it is documentation with a `console` prefix. If the harm is real, refuse;
if it is not, say nothing. The middle option is the one that gets walked through.

Measured, in haltija, twice in one week:

- `haltija/test` resolved an unset target to the shared default port and **warned on stderr** that
  it was about to drive a browser nobody chose. The code carried a long comment describing the
  exact hazard. Its own integration suite then adopted another project's live server and called
  `navigate` and `click` against six of that developer's tabs. The warning fired. Nobody read it,
  because nothing was watching stderr — nothing ever is, in a green test run.
- The machine-control surface (shell execution, filesystem read/write) was reachable by any caller
  on the port. The mitigation shipped for months was a *documented* threat model. What actually
  closed it was refusing the whole route prefix.

**The test for whether you have a boundary:** can the wrong thing still happen? If yes, you have a
label. This is why "we should warn about X" is rarely the end of a design discussion — it is
usually the point at which the real question (refuse, or allow?) gets deferred.

Corollary, and the more expensive half:

> **A hazard fixed in your own lane but left in your published library is not fixed.**

haltija fixed its *own* test suite to refuse the shared default, then shipped the next release with
the library's default unchanged — so every adopter's CI inherited the original hazard, on machines
where the damage lands least expectedly and where nobody has commit rights to file the bug fast.
Fixing the local instance is the natural stopping point because it makes your symptom go away; that
is precisely why it needs to be a stated rule rather than a habit.

Ask, on every fix to something you ship: *did I fix the instance, or the thing consumers get?*

— seen in: haltija (#40, #42), tosijs-ui (#61)

### The tool author's half: warnings under a zero-warning gate

The ecosystem runs `--max-warnings 0` lanes, so a consumer treats every warning a linter or
compiler emits as a hard failure. If you ship such a tool, its warnings are boundaries for
everyone who uses it, so hold them to that standard:

- **A counted warning names a real hazard.** Advice and style are notes: printed, never
  counted against `--max-warnings`.
- **A new warning is a breaking change** for every zero-warning consumer. Say so in the
  CHANGELOG, or ship it as a note first and promote it later.
- **A warning is acknowledged per construct, with a reason** (TJS's `unsafe`), never by
  turning the check off for a file.

Without these, consumers route around the scanner, which is a label instead of a boundary,
seen from the other side. tjs-lang 0.14.0 warned on `Date.now()` while saying it was safe,
and added 38 warnings to tosijs-native with no source change. With no way to acknowledge
one, tosijs-native hid the call from the scanner (`const wallClock = globalThis.Date;
wallClock.now()`). — seen in: tjs-lang (#4233, #4237), tosijs-native

## An allowlist of sources says nothing about sinks

When untrusted input chooses both **where to read** and **where to write**, checking only the
read side is not a policy. It is half of one. The common shape: markup binds a state path to a
named target (`data-bind-attr-<name>="path"`), and the review checks that the PATH is readable.
The NAME is the dangerous half, and nobody looked at it.

Measured, in snowfox's declarative-binding prototype (SNOW-8655, the basis of tosijs#54). A
path-only allowlist accepted all of these:

- `attr-onclick`, which plants a running handler;
- `attr-href` bound to a `javascript:` value;
- `prop-inner-h-t-m-l`, which kebab-to-camel turns into `innerHTML`.

Each kind (attribute, property, two-way property, localized attribute) had grown its own partial
check, and the gaps sat between them.

**The first fix was a denylist of sink names, and it failed review twice more.** It refused
`on*`, `innerHTML`, `style` and `href`. Then:

- `<a>.protocol` turned an allowed `mailto:` into `javascript:` without touching `href`;
- a component's `content` setter assigned `innerHTML` one level down;
- a binding that wrote `data-tosi-localized` handed a different library an attribute map, and
  that library wrote the refused handler itself;
- "any registered custom element" admitted one that runs the code in a child `<pre>`.

Review yield was flat (1, 2, 2), which is the sign that the class had not been found. **Any setter
can be a sink, so a list of bad names can never be finished.**

The rule:

- **Sinks are an allowlist: a reviewed table of which element, and which data properties on it.**
  Closed by default. Adding an entry means reading what the setter does with the value.
- **Keep a built-in floor under the policy that no policy can lift:** no `on*`, no native element
  member (`prop in HTMLElement.prototype`), and no attribute that is itself a directive to some
  other interpreter.
- **Check URL-valued sinks on every write, not once at bind time.** The value is data and it
  changes. Strip whitespace and control characters first, because browsers ignore them
  (`java\tscript:` runs).
- **Test the transform, not the spelling.** If names are normalised (camelCase, lower-casing),
  test the dangerous name in its pre-transform form.
- **Allowlisting the property is not allowlisting the value.** Once the names were closed, the next
  two review rounds found sinks inside listed properties: an open-ended chart config handed to a
  third-party library, and schema keys reaching a path setter that walked `__proto__`. Then an
  audit found the deepest one. tosijs treats a plain object passed as a child as a props bag, so
  any text field that receives `{"innerHTML": …}` becomes HTML. Untrusted data needs a closed
  value shape per property (string leaves where text is rendered), or it is trusted content and
  should be documented that way. snowfox chose the second for now and filed the first (SNOW-8794).
- **Prove each sink is real with a mutation:** disable the guard and assert the payload actually
  lands (an injected `<img>`, a rewritten href). A refusal message only proves the message.

— seen in: snowfox-app (#1512), tosijs (#54)

## A gate that compares paths as strings needs one spelling, and there may not be one

**First ask whether the gate is meant to be a boundary at all** (tosijs 1.10.15, owner,
2026-12-05). Everything below was learned trying to make tosijs's agent surface hold against
every spelling, and the owner then dropped that goal: the surface is a user interface, its
manifest curates what an agent may depend on rather than isolating data, and security means
keeping sensitive data out of what is exposed, not making a deliberately flexible addressing
language behave like access control. Three review BLOCKs in a row on one gate were the signal
that the goal, not the fix, was wrong.

- **An allow-list compared by exact spelling fails closed for free.** A scope that admits a
  path only as its roots were spelled refuses every other spelling of the same place. That is
  a feature ("a bad path does not work"), not a bug.
- **A deny-list compared by spelling fails open**, so it cannot be a boundary in a flexible
  language. Keep such checks (withholding, declared-action guards, inline validation) as
  conveniences that match the path as it was bound, and document them as such.
- **Reviews follow the framing they are given.** A security lens handed an interface with no
  stated threat model treats it as adversarial and finds another spelling every round. Write
  the scope down (what is a boundary, what is a convenience) before the review, and let the
  lens judge against it.

Use the rules below only for a gate that really is a boundary.

When a gate decides by comparing identifiers as strings (a path against a list of secrets, a
write against declared actions), every valid spelling of the same place has to meet the same
answer. tosijs's agent surface compared the caller's spelling for four releases, and each review
found another spelling past a gate: `app[=login]` for `app.login`, `rows.0` for `rows[0]`,
`rows[label=work]` for `rows[id=a1]`.

**The obvious fix is to resolve every spelling to one canonical string before the gates. It
failed review, and the two reasons are general** (tosijs 1.10.14, reverted before the tag):

- **A canonical form that depends on live state cannot be filed.** Which spelling is canonical
  for a row depended on row order, id values and which lists had registered an idPath. Secrets
  and declared actions were filed under the form worked out once, queries were resolved against
  the state of the moment, and a sort moved them apart: the redaction 1.10.13 applied stopped
  applying.
- **A resolver that writes the engine's syntax back out must invert the parser exactly, or it
  launders.** A key holding `]` was written back as `[=key]`, which the engine re-parses as two
  segments. A path the engine refused became a valid path one level deeper, past a declared
  action and two kinds of contract. The check is idempotence over a generated alphabet:
  `canonical(canonical(p)) === canonical(p)`, and the resolver never turns a refused input into an
  accepted one.

The rule:

- **Compare places, not strings, and do it at the moment of the check.** Resolve the query, and
  each protected entry in the spelling it was given, to what it reaches now (for a path: the
  parent object and the key, by the engine's own walk), and compare by identity. Nothing filed
  goes stale, and nothing new parses or re-emits syntax.
- **Generate the inputs as well as the spellings, and add time.** tosijs's generated table
  (224 probes, every valid spelling of twelve places) was green over both regressions, for
  two different reasons: nothing changed state between learning a secret and asking (the
  stale filing), and no generated key held a `]` (the laundering). Sort, insert, register
  late and edit an id between the two, and generate paths over an alphabet that includes the
  syntax characters, so inputs the engine refuses are exercised too.
- **Refuse what is malformed, resolve what is valid.** Refusing every non-canonical spelling
  would have hidden the bug by removing documented spellings. A spelling that names nothing
  (`rows[0x2]`, which `parseInt` read as row 0) is refused where it is resolved.

Covers tosijs `v1.10.13..a17e3d33`: `reviews/1.10.14-pre-release.md`, the revert `2357cc8c`, the
plan on tosijs board #4312.

**Then make the check and the operation one code path.** The place-based fix (tosijs 1.10.15)
was blocked again, and every finding had the same shape as the two above: a check and the
operation it guards, written separately and supposed to agree. A refusal written into two of
five verbs' bodies; the gate's walk and the write's walk reading one segment differently on an
object with `length: 0`; a raw call that skipped the proxy's notification; a cache kept across
app code. What held:

- **One admission.** Every verb gets the thing it acts on from one function that applies every
  check. A verb cannot skip a check it never sees, because the admission is the only way to get
  something to act on.
- **Act on what was judged.** The operation uses the place the gate resolved, or the gate and
  the sink are held to each other by a **differential test**: generate inputs, record what the
  gate judged, perform the real operation, require that it landed there. The test went red with
  the shortcut that split them restored.
- **A per-operation cache ends before app code runs.** An action, a validator's `check()`, a
  `toJSON`: anything the app supplies can change the state the cache describes, or re-enter the
  surface and read the stale copy. End the operation, run the app code, and re-check before
  acting on anything decided earlier.

Covers tosijs `v1.10.14..d19b4276`: `reviews/1.10.15-pre-release.md` and the structural fix
`dbb5327e`.

**Outcome.** Both fixes were reverted (tosijs `e9970774`) and tosijs#32 and #52 closed as out of
scope. What survived is in the engine, where it is correctness, not a gate: the read and write
walks became one function (`walk()`), because they had drifted on exactly the shape the review
found (a `length: 0` shortcut only the read walk had), and a spelling that names nothing is still
refused where it is resolved. One more general lesson from the same review: **count distinct
generated inputs before quoting a number.** A test claiming 20,000 generated paths drew from an
LCG taken `% n` and produced 347. Covers tosijs `v1.10.14..940a6ff3`:
`reviews/1.10.15-rereview.md` (SUPERSEDED), `reviews/1.10.15-release.md`.

— seen in: tosijs (1.10.10 to 1.10.14; tosijs#32, #52)

## Errors as curriculum

Every diagnostic is a teaching opportunity, and the measured difference between a good one
and a bad one is much larger than intuition suggests. An A/B over diagnostic text in tjs-lang
(`experiments/agent-legibility/`) measured the **repair rate each message actually produces**:

| Message                            | Repair rate |
| ---------------------------------- | ----------- |
| A worked example, shown as code     | **80%**     |
| The same remedy as prose            | 50%         |
| An accurate bare diagnostic         | **0%**      |
| Saying nothing at all               | 0%          |

`Unsupported statement type: ForStatement` scored the same as silence. On the `for`-loop case
specifically, prose advice scored 0/5 while the identical remedy shown as code scored 5/5.

> **Show the fix as code.** A diagnostic that names a problem without showing a repair is
> worth approximately nothing over saying nothing.

Two corollaries that cost real time to learn:

- **Never recommend a remedy you haven't run.** tjs-lang's `new Date()` error told people to
  use `Timestamp.now()` while its own `Timestamp` type _rejected_ that function's return
  value. A remedy that doesn't work is worse than no remedy — it spends the reader's trust
  and their afternoon.
- **Never teach a restriction that doesn't exist.** A draft diagnostic claimed `for...of` was
  unsupported; it isn't. A guard test now checks that every remedy corresponds to a construct
  the compiler actually rejects. A false limit is a permanent tax on everyone who believes it.

— seen in: tjs-lang (`experiments/agent-legibility/`, `src/lang/diagnostic-remedy.test.ts`)

### Tombstones

When you remove something that used to be recommended, removing it from the code is half the
job. **The other half is that nothing keeps recommending it** — and the docs, examples,
editor completions and generated bundles all count.

The failure is embarrassing and cheap to prevent: after tjs-lang abolished nine directives,
its own `PLAN.md` still carried a section headed "Death to Semicolons (`TjsStandard`)", served
from the live playground, teaching a construct that had become a hard error.

> Add a **guard test** that fails if the removed name appears outside documents whose job is
> to record history (changelog, archive, decision ledger) — and have it name the replacement
> for each, so the failure is also the fix.

The allowlist is the design: it forces the question "is this document teaching or recording?"
every time, which is exactly the distinction that goes wrong. — seen in: tjs-lang

## What a failure tells the caller: what it can act on, and nothing about the rules

**The owner's rule (2026-12-09):** "the key principle is not to expose our security rules to
someone who is violating them." An answer that explains a refusal teaches the caller the rules
it is breaking. A message written for one privileged case tells anyone who reads the shipped
strings that such accounts exist.

- **An unsigned caller's failed request gets one answer, whatever went wrong.** Malformed or
  hostile input, a refusal by the rules, a crash and a missing thing all look the same: a
  generic error or not-found. The owner: an untrusted caller "shouldn't be able to tell if they
  crashed something or were violating access rules or the thing doesn't exist."
- **A legitimate request gets its legitimate answer.** If the public may list songs, a query
  for a song that isn't there says so. A string that looks like SQL injection gets the generic
  answer, never "that is illegal SQL injection" (the owner's example).
- **A signed-in caller gets what it can act on, and nothing more.** That means an expired code,
  a limit it can meet, or a field to fix in its own data. A signed-in caller isn't untrusted,
  but a server's own words (an exception, a stack, a fetch error) are not something it can act
  on. Keep those as the error's detail, for code only.
- **Never, to anyone:**
  - a role or privilege, or which account holds one;
  - which rule refused;
  - whether an address has an account;
  - the host's configuration (a setting's or secret's name);
  - an internal error's text.
- **No special message for a privileged case, even a generic one.** Fold it into the
  endpoint's ordinary refusal, with the same status, code and text. A distinct answer tells a
  client holding a stolen session that the account is privileged.
- **An app's strings are public.** The bundle and its translation table ship to every device
  and the website, so a string is disclosed even if only the owner would ever see it on screen.
- **The detail goes to the server's log,** and the owner's own tools.
- **Relaxing this is explicit.** A public form may show an anonymous visitor its validation
  problems because its configuration says so, never by default, and never for the never-list
  above.

**Enforce it with a test that enumerates, not with care.** The platform first patched it one
site at a time, and its review found a sibling site 25 lines below a fixed one, still passing
`e.message` through. The guard is a test that parses every answer site (`fail(`, `.json(`,
`.send(`) and fails on an interpolated error message, a role name in a literal, a setting-shaped
token or a held-role list. Sanctioned sites go on an allowlist with reasons, and the test has a
self-test. See "A fix applied at one site is not applied" below, and the review's security lens
("Closed set").

— seen in: service-compris v0.8.1..7cfb1c6 (D35, #5061; the answer-doors test is #5070); the
podcast app (generic refusals, role words removed from its string table); tosijs-coding-practices
#5062.

## Project-specific practices

### kith-email
- Keep the strict flag set explicit in `tsconfig`: `noUncheckedIndexedAccess`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch` — array/record access is treated as
  possibly-undefined on purpose.

### tosijs-schema
- Keep **type-level tests in a separate `*.types.ts` file** verified only by `tsc --noEmit`
  (they hold intentional `@ts-expect-error` lines + `assertType<T>()` no-ops). Running that
  file under `bun test` is a category error — it asserts compile-time failures, not runtime
  behavior. `*.typecheck.ts` is equally good: what matters is that `bun test` skips the
  suffix, a `typecheck` script runs it (`tsc --noEmit -p tsconfig.typecheck.json`), and
  `prepublishOnly` runs that script. — seen in: tosijs-schema, react-tosijs 1.2.0

### tjs-lang
- **Don't name the full-build script `build`.** `bun build` is a Bun builtin; a `build`
  script means `bun build` silently runs the builtin while `bun run build` runs your script.
  Name the clean-build task `make` instead.

### loewald-dot-com
- Before touching `access.ts` or the write/validate path, read the "Design invariants"
  section of `ROADMAP.md` and treat those decisions as settled — relitigating them
  reintroduces designed-out bug classes (keep `Invalid` "fix payload" and `Denied` "don't
  retry" distinct).

## A fix applied at one site is not applied

**The single most expensive defect class in tjs-lang 0.13.x.** It produced a blocker in
**four consecutive** review rounds, each time in the fixes for the previous round, and it got
past nine-lens reviews repeatedly. Instances, all shipped:

- a symlink guard moved into one of three directory walks; the other two kept the old
  behaviour and were the two that WRITE files
- a `#!` line re-attached at the file-write path and not the stdout path — where the stdout
  form is the first example in `--help`
- a write boundary adopted by one of five call sites in the same file
- a symlink guard that checked the LEAF but not the directories above it
- a CHANGELOG claiming a fix for a whole file when one test in it had changed
- (service-compris 0.8.2) a fix that stopped one catch in a handler passing `e.message` to the
  caller, while the catch 25 lines below in the same handler still passed its own through. A
  fix for a disclosure class sweeps every answer site in the handler, then the file.

**Why review does not reliably catch it.** The diff is *correct*. Nothing in the changed
lines is wrong; the defect is in the lines that were not changed, often in a file the diff
does not touch. A reviewer reading the change sees a good change.

**The rule:** when a fix touches a value or a decision that crosses a boundary, enumerate
every consumer of that boundary before calling it done — mechanically, with a `grep`, not
from memory. In tjs-lang `result.code` had twelve consumer sites and four were tested; the
other eight happened to be fine, which is luck, not method.

**The durable fix is a test that enumerates, not a lens that reminds.** "Where else?" was
already written down as a project review lens and still did not fire. What worked was a test
that walks the command directory and fails on any raw `writeFileSync`, naming the reason. A
lens can be forgotten; an enumeration cannot.

**And prefer removing the generator.** Two near-identical functions (`emitDirectory` /
`convertDirectory`) meant every defect had to be fixed twice, and three times running only
one copy got fixed. Deduplicating them is more valuable than fixing another instance.

### The same-diff variant: one commit fixes a bug twice, and gets it wrong once

The instances above are a fix landing at one site and not the others. The cheaper-to-catch
variant is both sites landing **in the same commit**, written differently, one of them wrong —
and it is cheaper to catch precisely because the diff contains its own counter-example.

Seen in `tosijs-product` v0.6.5..9b98544: one commit set out to fix `Number(attr) || default`
swallowing an explicit `0`. In `tosi-b3d-scroll.ts` it added a correct helper —
`attr !== null && attr !== "" && Number.isFinite(n) ? n : fallback`. In `tosi-product.ts`, for
the identical bug, it open-coded `Number.isFinite(Number(attr)) ? … : fallback`, which is
**worse than the bug it replaced**: `getAttribute` returns `null` when absent, `Number(null)`
is `0`, `0` is finite, so the fallback became unreachable and every default collapsed to zero.
The suite stayed green (no test covered the default), `tsc` was clean, and the CHANGELOG
confidently described the intended behaviour. A pre-release review caught it; nothing mechanical
would have.

**The rule:** when a diff fixes the same class of bug in more than one file, the copies must be
*the same function*, not two spellings of one idea. If a diff introduces a helper and also
open-codes that helper's logic somewhere else, that is the finding — no further argument
needed. It is greppable at review time: for each new helper in a diff, search the diff for its
body's distinguishing tokens.

**And the general form:** the "obvious repair" for a swallowed-falsy bug is usually wrong,
because the fix and the bug fail on *different* inputs. `|| fallback` loses `0`;
`Number.isFinite(Number(x))` loses `null` and `""`. Enumerate the absent cases explicitly, in
one place, with a test per case asserting both directions — fixing one direction by breaking
the other is what actually happens.

— seen in: tjs-lang, tosijs-product
