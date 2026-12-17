# Performance & monitoring

## Waste is not an optimization problem — it is a design problem

The stack's stated position, and it is deliberately the opposite of the usual
reading of "premature optimization is the root of all evil": **take care of the
bytes and the cycles, and most other things take care of themselves.**

The usual objection misfires because it answers a different question. Knuth was
warning against *local* micro-optimization at the cost of clarity, chosen before
measurement. This is about **not manufacturing waste in the first place**, which
is architectural — and architecture is precisely what you cannot retrofit. The
distinction that matters:

- **Optimizing** = making existing work faster. Often premature, often aimed at
  the wrong 3%.
- **Not being wasteful** = choosing designs that never generate the work. Never
  premature, because there is nothing to undo later.

A worked example, all from one project in one week: the world is *computed*
rather than shipped (procedural terrain and biome shaders instead of baked
assets), so a full game's cold payload is ~3 MB of code and two small mesh
libraries. Minifying cut 22.9 → 15.4 MB uncompressed, which is a third of the
**parse** time on a phone, for free. Serving from the box instead of a
developer's uplink was 346 KB/s → 3.5 MB/s. ETags turned every reload from 4 MB
into 0 bytes. Result: a 3D game cold-starts in under two seconds over the public
internet — faster than shipped native apps play their *loading animations*. None
of those were optimizations of working code; each was declining to ship
something that never needed shipping.

The compounding is the real argument. Small payloads mean fast loads, which mean
you test more often, which tightens the loop that actually produces quality.
Spare cycles become design freedom rather than banked virtue —
[`AI-DESIGN.md`](https://github.com/tonioloewald/tosijs-3d) makes this explicit:
spend the headroom on **agents and reactions, not vertices**, because a stick
figure that notices the wall is worth more than another million triangles.

### The counterweight: cycles are BOUGHT, not saved

This is not asceticism, and the tell is that the same stack deliberately **pays**
a runtime cost for type checking (`tjs-lang`) — squarely against "optimization".
That is not an exception to the rule, it is the rule stated properly:

> Every cycle should be **bought**. Waste is unpriced consumption; a runtime
> check is a priced purchase with a known return in correctness and developer
> time.

What makes the trade almost free is *where* it is paid. The places that want
checking — boundaries, configuration, state plumbing, deserialization — are
**cold paths**: they run once at setup, not per frame. The hot paths (integrators,
particle updates, terrain sampling) stay unchecked. That is exactly the
`safety none` interior / validate-at-the-edge shape described under Hot paths
below; the two are the same policy seen from opposite ends.

A live example of the dividend, from the same week as the numbers above: a
settings toggle silently did nothing because a state-library proxy leaf is an
*object* and therefore always truthy — it reads like a boolean, prints like a
boolean, and is permanently `true` in a conditional. No error, no symptom except
a control that does nothing, and it cost a full round-trip with a remote tester
to find. A checked boundary would have rejected it at configuration time, for a
cost measured in nanoseconds *once*. The bytes-and-cycles discipline and the
pay-for-safety discipline point the same way: **spend where it buys something,
refuse where it buys nothing.**

Two honest boundaries, so this doesn't become dogma:

- **Automatic quality-shedding machinery can cost more than the waste it
  prevents.** An ambient-particle budget that judged the frame rate *during
  scene loading* permanently disabled every effect on a machine that then held
  120fps. Mechanisms that trade quality for speed on inference need the same
  scrutiny as the waste they police, and should be recoverable rather than
  latching. — seen in: tosijs-3d#11
- **Guessing at thresholds is still guessing.** A "taking too long" watchdog set
  at 20s fired on a perfectly healthy cold load and reported failure. Measure the
  thing before you set a limit on it.

— seen in: manta-recon (sub-2s cold start for a 3D game over a tunnel and then a
CDN-less VPS), tosijs-3d (computed worlds), tosijs (observant updates below)

## The core philosophy: observant, surgical updates

The stack's performance model is *not* re-render-and-diff — it is
[observant](observant-model.md): the DOM is built once and observers update only the specific
bound nodes that changed. Performance here is a *consequence* of the model (cost is
proportional to what actually changed, not to what a render re-describes), so most of this
doc is about not defeating it. Observers update the specific bound DOM nodes that changed and
nothing else:

- **id-paths give surgical array updates.** A list binding with `idPath: 'id'` lets a
  mutation inside an item synthesize a targeted touch (`list[id=123].color`) so only that
  one element updates — no diffing, no reconciliation. Prefer id-paths for lists that
  mutate in place. — seen in: tosijs
- **Bindings, not renders.** Don't rebuild subtrees to reflect a value change; bind the
  node once and let the observer update it. Rebuilding is the slow path. — seen in: tosijs,
  tosijs-ui, kith-email
- **`touch()` is batched.** Updates coalesce on a tick. For synchronous needs during direct
  manipulation (drag), read/write the raw proxy and call `render()` yourself. — seen in: tosijs
- **Bulk-mutate raw, then `touch()` once.** Writing thousands of items through the proxy
  fires an observer per write (O(N)). For large updates, mutate the data directly
  (bypassing the proxy) and call `touch(path)` a single time — this is the sanctioned perf
  path, not a hack. — seen in: kith-email, tosijs

## Keep heavy work off the main thread

- **Push big computations out of JS / off the main thread.** Grouping thousands of items
  (e.g. emails into conversations) on the main thread stalls the UI. Move it to native
  (Rust) or a worker. — seen in: kith-email
- **Phase your startup.** Show cached/last-known state first, merge an initial working set
  (~thousands), then background-load the rest; sync in tiers (hot fast-priority + slower
  full). Don't block first paint on the full dataset. — seen in: kith-email
- **Make perf defaults device-aware, not hard-coded.** A single hard-wired number is always
  wrong for something (too heavy for a phone/Quest, too timid for a workstation). Declare
  the `initAttributes` default as a sentinel `0` (=auto) and resolve at use via a
  device-capability probe (`resolveBudget(attr, 'key')`); explicit author values (`>0`)
  always win. Cache setup-time budgets once. — seen in: tosijs-3d
- **Animations that must keep moving while the page works: CSS on an HTML element.** A
  spinner exists for the moments the main thread is busy, so it has to run without it. The
  browser can hand an animation to the compositor (its own thread) when it changes only
  `transform` or `opacity` on an HTML element. WebKit won't do that for an SVG element, so
  rotating the `<svg>` itself freezes on Safari and iOS whenever a script runs, whatever
  starts the animation. Put the static SVG inside an HTML box and turn the box with a CSS
  `@keyframes` rule. Prefer CSS to `el.animate` because it needs no script to start: the
  box animates from its first render, before any code that would call `animate` has run.
  Short Web Animations moves on HTML boxes (a FLIP slide, a fade) are fine; this is for
  anything long-running, such as loaders and progress. Check on a real WebKit device:
  desktop Chrome may not show the freeze. This holds for SVG that stays in the DOM. SVG that
  is rasterised (tosijs-3d's `SvgTexture` turns it into an in-scene texture in its own
  document) has no stylesheet and no animation clock, so CSS does not run at all there:
  animate the geometry from a timer instead, as tosijs-3d's spinner does. The main thread
  draws that scene anyway, so the compositor has nothing to offer. — seen in: tosijs-virta
  (board #3507), tosijs-ui (`spinN`, board #3508), tosijs-3d (`widgets3d.ts`, tosijs-3d#60)
- **Honor `prefers-reduced-motion: reduce`.** Skip child/decorative animations (fire only
  the essential callback). Build accessibility into the engine, don't bolt it on. — seen in:
  tosijs-product

## Bundle size

Treat bundle size as a budget: adding a dependency to a core library must be justified.
Core libraries target small gzip footprints and **zero runtime dependencies**.

### First, the right question: size *relative to what it replaces*

A framework's own kilobytes are the least interesting number in the system.
Tonio spent years holding tosijs under 10 KB gzipped — and in hindsight, why?
**Almost anything added to a framework subtracts far more code from a typical
consumer project than it adds to the framework.** A binding system, a list
renderer, a contract harness, a scaffolded component: each one deletes
hand-rolled equivalents from every app downstream, and the framework pays for
it once. A 2 KB feature that removes 10 KB of bespoke glue from each of five
apps is a 48 KB win, not a 2 KB loss.

So the budget isn't a hard ceiling on the total. What it actually governs:

- **Watch for size *regressions*, not size.** The number to defend is the
  delta on an unchanged feature set — that's a refactoring signal or an
  accident (a mis-bundled dep, an inlined dynamic import). Print gzip on
  every build so a regression can't hide; a *deliberate* increase that buys
  a feature is a purchase, not a defect.
- **Treat the size number as a refactoring prompt.** When it jumps, look for
  the duplication or the wrong-layer code it's pointing at. Sometimes the
  best "size fix" is extracting a package (which can then serve several
  consumers) or deleting a subsystem the platform has since absorbed.
- **Raise on purchase; slim on a schedule.** When a fix or feature crosses a
  headroom floor, raise the budget (owner-approved, with the reason in the
  budget comment) rather than hunting for an unrelated quick win to offset it.
  A trim found under that pressure is the smallest thing nearby, not the best
  thing to cut, and it hides the cost of the change that caused it. Instead,
  run an **explicit slimming pass** now and then: a whole-library look for
  dead code, duplicated logic, wrong-layer code and prose that could be
  shorter, judged on its own merits and recorded as its own budget
  decrease. The two together keep the history honest: each raise names what
  it bought, each decrease names what was removed. — seen in: tosijs
  (owner, 2026-11-11)

  **Before the raise, a lean-and-dry pass over what grew**, so the raise can
  be defended. Attribute the growth to files (revert one file at a time and
  rebuild), line the new code up against what the codebase already has (a
  copy of an existing helper or decision, code bigger than its job), and
  merge or simplify. What remains is the purchase, and the budget comment
  names it per file. This is not the hunt for an unrelated trim above: it
  only looks at the growth. The first such pass, on a commit of thirteen
  fixes, found two copies of existing code and a case one of the fixes had
  missed, none of which a test caught. — seen in: tosijs (owner, 2026-12-17:
  "so we know exactly WHY the budget needs increasing and can defend it")
- **Guard the API surface instead.** The scarce resource is not bytes, it's
  concepts a user must hold and a maintainer must keep true forever. A small
  API that deletes a lot of consumer code is the goal; a large API that
  saves bytes is a bad trade. This is also what keeps *this* work cheap: with
  a tight surface, a missed refactor is a scheduling question — you can
  always go and fix it. With a drifted one, the same cleanup is a breaking
  change. See
  [code-quality.md → A small API surface is what makes future refactoring cheap](code-quality.md#a-small-api-surface-is-what-makes-future-refactoring-cheap).
- **Offer smaller doors rather than shrinking the house.** Where a subset is
  genuinely separable, ship it as an entry point (tosijs 1.8.0:
  `tosijs/core`, `tosijs/state`) so minimalists opt in without the default
  losing capability — and without silent breakage for people who didn't opt
  in. — seen in: tosijs 1.8.0
  - **But an entry point must not become a second SINGLETON.** tosijs tried to
    ship the agent surface as a separately-bundled `tosijs/agent`, and the
    separate bundle carried **its own copy of the state registry** — so the
    surface faithfully described an empty app. It now resolves to the same
    file with narrower types, and the slimming happens in the entry that
    genuinely can't tree-shake (the IIFE) instead. Before splitting an entry,
    ask what module-level state the subset touches: anything singleton-shaped
    (a registry, a cache, a listener table, a `customElements` registration)
    must be **shared, not duplicated**, or the split silently forks it.
    See also [`dependencies.md`](dependencies.md). — seen in: tosijs 1.8.0

- **Print gzipped size on every build/pack — it's the size-regression gate.** No CI means
  the printed kb is the only signal. Use the throwaway `show-size` pattern:
  ```bash
  gzip -9 -k dist/index.js && ls -lh dist/index.js.gz && rm dist/index.js.gz
  ```
  Wire it into the build (`zlib.gzipSync`) or the `prepublishOnly`/`pack` chain so numbers
  print unprompted. — seen in: tosijs-schema, tosijs-styled-editor, lukko, loewald-dot-com

  **This entry cited `tosijs-styled-editor` as an exemplar while that repo printed nothing**
  — both its `bun build` calls ended in `.quiet()`. It became true at 0.5.0, when a review
  caught the citation. Worth knowing for its own sake: an exemplar list is a claim about
  another repo, and it goes stale silently, because the repo that changed has no reason to
  look here. Three separate committed size claims in that repo had drifted by the time
  anyone measured. **A number nobody sees is a number that goes stale** — which is the
  actual argument for printing it unprompted, stronger than "it's the regression gate".
- **Mark framework/peer deps `external` in `Bun.build`; never bundle a second copy.** Ship
  ESM with `tosijs`/`tosijs-ui`/`react` external so consumers don't get duplicate framework
  copies. Provide a self-contained IIFE (deps inlined) only for zero-build `<script>` /
  CDN use. — seen in: tosijs-product, react-tosijs, tosijs-styled-editor, lukko
- **Consuming a lib with an optional peer it `import()`s: install it and turn on
  `--splitting`.** Bun resolves dynamic-import specifiers at *build* time, so a library's
  `try { await import('optional-peer') } catch {}` graceful-degradation pattern becomes a hard
  build failure (`Could not resolve`) — the runtime guard never runs. Two fixes, and the choice
  is about whether you want the feature: `--external optional-peer` (leaves the specifier, the
  catch fires, falls back to the lib's CDN path) or install the peer. **If you install it, add
  `--splitting`** — without it Bun inlines the dynamic import into the entry bundle, defeating
  the lazy-loading the library deliberately designed. Splitting a tosijs-ui consumer moved
  tjs-lang, CodeMirror and the TS compiler into lazy chunks and cut the entry bundle from
  2.36 MB to 1.14 MB. Splitting emits ESM, so the entry must be loaded
  `<script type="module">` and any CSP needs `'self'` for the chunks. — seen in: loewald-dot-com
- **Never set `sideEffects:false` in a component library that registers custom elements at
  import.** `elementCreator()` registers elements as an import side effect; `sideEffects:false`
  tree-shakes those registrations to zero. Keep per-component subpath entry points, and
  never point a `browser` export condition at the IIFE (it inlines the whole framework). —
  seen in: tosijs-ui
- **⚠️ A `sideEffects` ARRAY is not the safe middle ground — and it fails SILENTLY at
  build time.** tosijs 1.8.0 added an *accurate* array (listing exactly the modules that
  register elements or attach listeners) and bun emitted a bundle that **exported names
  whose definitions had been shaken away**: `import` threw `ReferenceError: "H6" is not
  declared in this file`. Unit tests, `tsc`, and lint were all green — the only artifact
  that knew was the artifact. **So: smoke-import every published bundle in the build**
  (load it, assert no export is `undefined`) and fail the build otherwise. Any packaging
  change — `sideEffects`, export maps, format changes, a new entry — must be gated on
  executing the thing you're about to publish. — seen in: tosijs 1.8.0
- **A `sideEffects` array must be DERIVED, not reviewed by eye.** Everything it omits is
  asserted pure, so adding a module-scope side effect without re-deriving the list is a
  silent packaging change. Keep a test that scans every module for module-scope call
  statements — over a literal-MASKED view, or code held in template strings reads as effects
  — and requires each to be listed (plus its built bundle, when it is an entry), or exempt
  with a written reason; flag stale entries and stale exemptions both ways. In tjs-lang
  (tjs-lang v0.13.13..fd2ea35) a review found three modules missing from a one-entry list; deriving it found a
  **fourth** the review missed — a plugin entry whose documented usage is a bare
  `import 'pkg/plugin'`, the exact import an allowlist lets a bundler drop. — seen in: tjs-lang
- **Lazy-load heavy deps and defer global injection to first use.** Dynamic-import bulky
  editors/engines (e.g. CodeMirror) rather than eagerly bundling them; inject shared
  styles/listeners on first use (`ensureMenu`/`ensureTooltipStyles`/`ensureFloatListeners`),
  not at import. — seen in: tosijs-ui
- **⚠️ A dynamic import is only lazy in a format that can CODE-SPLIT. `--format iife` cannot.**
  This entry used to cite tosijs-ui's CodeMirror import as the exemplar of the rule above — and
  tosijs-ui 1.7 is the counter-example. `import('./code-editor-cm')` is a real lazy chunk for ESM
  consumers (3.4KB) and is **flattened straight into the bundle** for the IIFE, which tripled:
  **121KB → 388KB gzip**, essentially all CodeMirror. The IIFE is the *most-loaded* artifact
  (every generated doc page, the CDN `<script>` path), so the regression landed on exactly the
  consumers the lazy import was supposed to protect.

  **So: measure the artifact your users actually load, not the one where the optimisation
  works.** An agent who checks the ESM entry sees a flat number and ships a 3.2x regression.
  Print the gzip delta for *every* emitted artifact, and treat a dynamic import inside an IIFE
  as eager until you have measured otherwise. — seen in: tosijs-ui 1.7
- Bun is the bundler. Ship ESM as the primary artifact; provide IIFE/CJS only where a
  consumer needs them.

## Measuring

- **A published timing without the machine attached is not reproducible — but a BUDGET must
  not carry one** (owner, 2026-09). Two different kinds of number get written the same way:
  - A **measurement** ("startup 23s → 3.6s", "brotli q5 19ms vs q11 1169ms") is a claim about
    what the software costs, and it is hardware-relative whether or not you say so. Name the
    machine, or a reader cannot tell a reproduction from a regression. Where you can, publish
    the **ratio** as the finding — 60× survives the hardware changing; "19ms" is what makes it
    sound free, and on a third of the speed that is a different conversation.
  - A **budget** ("~5s dev loop", "≤20 lines of build output") comes from human attention, so
    it is hardware-*invariant* by construction. Attaching a machine to it implies a fast
    enough box earns the right to be slower, which is the opposite of the point.

  The trap runs the other way from the obvious one: a fast machine does not tempt you into lax
  budgets, it lets you **hit a good budget without fixing the cost** — the instrument goes
  green and the waste stays. Same failure as a guard that reports `ok` for 13GB of orphans.
  — seen in: tosijs-ui (every timing in its CHANGELOG was unattributed; the one entry that
  named its hardware did so only because the hardware was the story).

- **A microbenchmark measures the JIT unless you prove otherwise. Three specific ways it
  lies, all paid for in tjs-lang 0.13.x within three days of each other:**
  1. **A folded-away baseline.** A pure function called with a constant argument can be
     hoisted out of the timing loop entirely. Symptom: an implausible rate — `sum += i*i`
     measured at 3.3 **G**ops/s is not a speed, it is an absence. Compute the per-operation
     rate and sanity-check it against what the hardware can do before believing any ratio.
     Adding a sink for the result does **not** always fix it: if the value is still
     foldable, the compiler folds it anyway (verified).
  2. **Dead code elimination on the thing under test.** If the result is discarded, the work
     may not happen. Accumulate into an observed sink — and then check (1), because a sink
     defeats DCE and not constant-folding.
  3. **Process history.** The same code measured in-process inside a long-lived test run
     varied **54×** depending on what the JIT had done earlier: 2.18× running the file
     alone, 5.05× under a directory run, 116.75× in the full suite. A number produced inside
     a shared test process characterises that process, not the code.

  **Consequences worth adopting:**
  - **Calibrate to a time floor.** Scale iterations until a lane runs long enough to measure
    (~50ms), rather than fixing an iteration count that is meaningless on some machines.
  - **Report best-of-N, not the mean.** The minimum is the closest thing to an uncontended
    sample; a mean folds in whatever else the machine was doing.
  - **Assert on RATIOS, never wall-clock**, when a test must gate on performance. A ratio
    scales with the machine and does not flake; a threshold in milliseconds fails on a slow
    CI box and passes on a fast broken one.
  - **Never run benchmarks alongside anything else.** Doing so during a review produced
    phantom test failures that then cost a cycle to chase.
  - **If a test prints a ratio it cannot defend, delete the ratio.** A wrong quotable number
    is worse than no number: `guides/benchmarks.md` published a 17–28× validation-overhead
    claim for seven months (real figure: under 2×) sourced from exactly this shape, and it
    is the kind of number that gets copied into docs and pitches. Print the raw observations
    and point at the real harness.
  — seen in: tjs-lang


- `settings.perf` / `settings.debug` flags exist in tosijs to surface performance/debug
  info — use them rather than adding ad-hoc logging. — seen in: tosijs
- **Benchmark against real competitors on every pack.** For a library whose selling point
  is speed/size, keep a `bench.ts` that runs the same workloads through you and the
  baselines (e.g. Zod, TypeBox) so regressions vs. the field surface immediately. — seen in:
  tosijs-schema
- **Benchmarking a footgun-pave: three tiers, and correct baselines must be PROVEN
  equivalent before you time anything.** When a feature replaces a hand-rolled pattern,
  a single "vs the old way" number is meaningless because "the old way" is really two
  ways. Report the full cost story:
  1. **The status quo** — the fast-but-wrong idioms the feature exists to kill (e.g.
     shallow spread that drops nested defaults; `Object.assign(defaults, …)` that
     corrupts the shared default object). Time them, but **label them incorrect and
     demonstrate the wrongness by test** in the same file — their speed is what "just
     accepting the footgun" buys, and the demonstrated breakage is what it costs.
  2. **The clean, correct hand-roll** — what a careful developer writes (fresh-output
     per-shape merge, corruption-proof overlay). This is the real bar: the feature's
     premium over THIS number is the honest price of paving.
  3. **The feature itself.**
  Before timing, assert tiers 2 and 3 produce **identical results on every workload** —
  a baseline only counts if it does the same job, and the agreement check itself finds
  bugs (in tjs-lang it exposed payload keys named after `Object.prototype` members
  dodging validation via `in`). The deliverable is one honest sentence: "costs X ns vs
  the footgun's Y and the careful hand-roll's Z — and buys validation + incorruptible
  defaults." — seen in: tjs-lang (dictionary-defaults Spike B)
- For web-page performance (Core Web Vitals, LCP/INP/CLS, render-blocking, layout shift),
  measure before optimizing. Don't guess at hotspots.
- **Hunting a leak in a build/CLI process: watch RSS, not the JS heap.** Native memory (Bun's
  bundler, happy-dom, `@resvg/resvg-js`, any FFI) is invisible to `heapUsed` and to every JS heap
  profiler, so a heap snapshot will tell you everything is fine while the process eats the
  machine. Loop the suspect step N times, call `Bun.gc(true)` each iteration (so anything left is
  genuinely retained), and print `process.memoryUsage().rss` — a leak shows as monotonic RSS
  growth with a flat heap. Then bisect by running the suspect step in a child process: if the
  parent goes flat, you've found it. That is exactly how the `Bun.build()` leak
  ([oven-sh/bun#34053](https://github.com/oven-sh/bun/issues/34053)) was located after it took a
  machine down at 136GB RSS. — seen in: tosijs-ui
- **Long-lived processes need a memory ceiling.** A per-iteration leak that is harmless in a
  one-shot CLI is fatal in a watch/dev server that runs for days. Sample RSS at each iteration and
  exit with the growth-per-iteration when it crosses a ceiling — a dev server is one keystroke to
  restart; a swap-thrashed laptop is not. Distinguish *growth* (a leak worth reporting) from a
  baseline that simply exceeds the ceiling (raise the ceiling) — the advice is opposite, and
  guessing wrong sends the next person the wrong way. — seen in: tosijs-ui (`memoryLimitMb`)

## Throttle & debounce

Rate-limit high-frequency handlers (scroll, resize, input) with the stack's `throttle()`/
`debounce()`. Remember throttled handlers are unreliable to *test* — see [testing.md](./testing.md).
— seen in: tosijs

## Project-specific practices

### tosijs-schema
- **Allocation-free, O(1) validation via "prime-jump" sampling.** Arrays/dicts over 97
  items are checked at prime-stride intervals unless `{ strict: true }` (`fullScan` is the
  deprecated alias — verified against `schema.ts:602`, `strict` takes precedence). The
  sampling is a deliberate hot-path tradeoff; don't add per-item scanning to the fast path.
  ⚠️ Note an unresolved tension flagged by the 2026-09 practices audit: `maxProperties` is
  documented but not enforced at runtime, and this entry used to say "don't fix it" — but
  `review.md`'s fail-open doctrine holds that a documented divergence at a *gate* is still
  fail-open. Where validation is used as a gate, treat the divergence as an open question
  (enforce, refuse at construction, or make `strict` enforce it), not a settled instruction.

### tosijs-3d
- **WebXR suspends `window.requestAnimationFrame`, freezing tosijs's rAF-batched binding
  flush.** `<tosi-b3d>` shims `window.rAF` via `_installXrRafPump`; you must `await updates()`
  before `enterXRAsync` or a stranded per-element render flag freezes bindings for the whole
  session.
- Load heavy engine deps (jolt-physics) at runtime via an importmap rather than bundling —
  they have Node-only branches / `import.meta.url` that Bun's browser target won't parse.

### kith-email
- Never build id-path values containing `[ ] /` or spaces; sanitize with
  `str.replace(/[\[\]\/\s]/g, '_')` — those chars break path parsing and corrupt bindings.
- Merge large collections through a persistent index (`Map`) helper, not
  `app.x.value = [...]`, to preserve the O(new) merge invariant.

### lukko
- Set `idleTimeout: 255` on `Bun.serve` (the default 10s kills long-lived SSE/agent
  streams) and flush any remaining SSE buffer when `reader.read()` returns `done:true` or
  you drop the final turn.

### static-assets
- Cache expensive derivation (e.g. Blender conversions) keyed by an input signature
  (`size + mtime +` the spec) into `.cache/`, and hardlink included files into `public/`
  instead of copying so re-runs are near-instant and cost no extra disk.

### tosijs-product
- Encode mosaic-grid metadata in asset filenames (`name_COLSxROWS_TOTAL.webp`) so the
  component auto-parses layout with zero config and asset/config can't drift apart.
