# Code review

## Tell the lens what the diff basis IS, and what is out of scope

A lens reviews `git diff <base>...HEAD`. It is not told that the working tree,
not HEAD, is what ships — nor that some of what it is reading is generated. Both
gaps produce confident, wrong blockers.

**Generated artifacts are out of lens scope.** In `tosijs-ui/site` projects
`dist/` and `docs/` are rebuilt on every file change by the dev server, so they
are *expected* to be stale or dirty between releases; `releasing.md` says so
almost verbatim. At tosijs-3d's 0.8.0 gate **two independent lenses each spent a
blocker** on "committed `dist` is one commit behind `src`" — both correct about
the bytes, both wrong about the conclusion. One built its case on an inverted npm
mechanism, citing the *absence* of a `prepack` script as the reason stale code
would ship; with no `prepack`, `npm publish` packs the on-disk tree, which is the
*correct* rebuild.

That two careful readers landed there independently says the guidance is
unreachable from where a lens sits. State it in the lens preamble:

> `dist/`, `docs/` and other generated output are NOT under review. Review
> sources. The tree that ships is built at release time from the sources you are
> reading, so staleness in committed artifacts is expected between releases and
> is a release-step concern, not a finding.

The workflow's lens preamble now says this and gives the excluding diff command. It did
not before, although this section said to: at tosijs-3d 0.8.15, 1071 files had changed
and 32 were source. Check the build script first; in some repos `docs/` is
hand-written source and is under review. — seen in: tosijs-3d 0.8.0, 0.8.15

**A claim that a value is LIVE must be asserted at the consumer.** Second
recurrence of one class, one level deeper each time (tosijs-3d 0.8.2: a
"live" attribute read only at material creation — the shader never saw the
value; the fix then shipped without a test that reads the shader-side state,
and the re-review found the same seam in three more places). A fix that
wires a value to an element is not complete until a test asserts the value
at the CONSUMER — the uniform, the plugin params, the shader-visible state —
not merely that the writer wrote it. Release-doctor should flag any
new/changed `initAttributes` entry whose consumer-side readout has no test.

**…and asserted again after a lifecycle event.** Third recurrence, one level
deeper again (tosijs-3d 0.8.3, `v0.8.2..631cf8ec`): three new "live" attributes
reached the consumer on first mount and were silently lost on a re-parent,
because the sync memo that suppresses redundant writes was reset for two
dials and not the third, and the fresh consumer (a new plugin at its
defaults) never heard. The consumer readout must be repeated after
dispose → re-attach. The class fix is structural, not a test: keep every such
memo in ONE object reset in ONE statement, so a new dial cannot be missed.

**The report pins the reviewed commit.** Third recurrence at tosijs-3d 0.8.2:
the tree changed mid-gate (a rebuild plus two slug-page deletions), so the
report's own tree-state section no longer described HEAD by the time it was
read. The report must carry `git rev-parse HEAD` at gate time, and the tagging
step must assert HEAD still equals it — a tag over a commit the gate did not
see is a gate that did not run.

**And state the basis.** If the review runs against committed HEAD while work
sits uncommitted, the lenses review the wrong thing — one recorded run reviewed
a 13-line diff while the entire release sat unstaged. Print the basis
(`git describe`, dirty-path count, and which paths are excluded) into the report
header so a reader can see what was actually looked at.

**Record the commit each lens reviewed.** A review takes long enough for the tree to move
under it: another agent commits, or remediation starts before the report is in. In one app's 1.0
resubmission review, main moved five commits during the run. Two lenses then reported different
suites (385 pass against 382 pass and 3 fail), both correctly, for different commits. Each lens
states `git rev-parse --short HEAD` as its first gate line. The triage re-checks the findings at
one stated commit and names it, and says which findings apply to the commit actually shipping.
— seen in: an app's 1.0 resubmission (2026-12-18)

**A remediation card closes on its own done-when.** Before closing a card a review opened, re-read
its done-when and run the check it names. One card was closed with a fixed time ceiling instead of
the general time rule its done-when asked for. The class stayed open, and the next review found it
again. — seen in: the same review

**When a lookup rule changes on some of an object's methods, the test enumerates all of them.** A
normalising rule (here, URL equivalence: http/https, case, www, trailing slash) applied to five of
a store's methods and not seven others splits data silently. An import spelled differently kept
the show but lost its places. The test lists every method that takes the key and asserts a variant
behaves exactly like the canonical value. A test of the methods that changed proves nothing about
the ones that didn't. — seen in: the same review

## Tooling

- **`/code-review`** (Claude Code) reviews the current diff at a chosen effort level. Use it
  before committing anything nontrivial. `/code-review ultra` runs a deeper multi-agent
  cloud review of the branch or a PR — it is user-triggered and billed.
- **`/security-review`** for changes with a security surface (auth, capability VMs, network
  sync, untrusted input, deployment config).
- **CI is partial — enumerate the lanes, check which are gated, run the ungated ones by
  hand.** Per-repo CI facts live in `00-stack.md`; an ungated lane always rots (tosijs-ui's
  CI runs unit + e2e but **not** the haltija doc-test lane, which sat red for a month; and
  `bun run build` does not run tests there — releasing.md). **Two gates are not one gate
  twice**: tjs-lang runs `test:fast` in Actions and the FULL suite only in a pre-push hook
  on tag pushes — if a project has more than one gate, say what each covers in one place,
  or readers assume the stricter one runs everywhere.
  — seen in: tosijs, tosijs-ui, tosijs-3d, tosijs-product, kith-email, react-tosijs

## The tiered review structure (adopted 2026-09, from the practices audit)

Measured over 28 review runs / 6 releases (~1,100 findings): correctness + blast-radius
produced 62% of blockers and every irreversible one; docs + coverage blockers were 100%
mechanical; ecosystem + practices produced 0 blockers in 28 runs at ~24% of finding volume;
~20% of all blockers were script-detectable; duplicate rate 27%. Full data:
`reviews/2026-09-practices-audit.md`. The structure that follows from it:

- **Tier 0 — the script, every release, free.** `bun tools/release-doctor.ts` from the
  project root: test lanes, typecheck, build, CHANGELOG entry + freshness, license,
  **tag/publish reconciliation** (land-the-plane, mechanized — a divergence blocks version
  work regardless of audience), unresolved BLOCK verdicts. Plus mechanical clone detection
  where configured. Retires the old docs/coverage lenses' blocker classes.

  **Dependency-declaration checks** (added 2026-09, from
  [tosijs-ui#61](https://github.com/tonioloewald/tosijs-ui/issues/61) §2, which measured eight
  issues on one repo collapsing into four mechanical rules):
  - **peer/dev agreement** — every declared peer must be satisfied by what is actually
    *installed* here. Reads `node_modules`, not `devDependencies`, because the installed tree
    is what the tests and the build ran against; a manifest that agrees with itself but not
    with the tree means the combination you ship is a combination nobody tested.
  - **bin shebangs** — every `bin` target starts with `#!`. Filed twice on one repo.
  - **packaged exports** — every file `main`/`module`/`types`/`exports` names is in the
    tarball, **and so is every relative re-export reached from a packed `.d.ts`**. The second
    half is the one that matters: `tosijs-product` shipped an `index.d.ts` re-exporting seven
    siblings while `files` packed two, so `exports` was satisfied and five modules were still
    missing — for two releases, invisible to tests, typecheck and build, because all three run
    against the repo rather than the tarball.
  - **dependency ranges** — a range that excludes `latest` FAILS when latest is the same major
    (a stale floor with no excuse) and WARNs when latest is a newer major (legitimately "not
    supported yet").

  **Caveat, measured after the fact:** "docs blockers were 100% mechanical" is only a safe
  retirement if the mechanical check actually covers them, and Tier 0 checks CHANGELOG
  *presence and freshness* — not whether shipped prose asserts something false. Two defects
  reached the tarball through that gap in one release (a README crediting the current
  release's bundle win to the *previous* version, so a reader pinning it gets the old sizes;
  and an instruction doc still describing a flag the same release removed, routing readers
  onto a path that had just become unsafe). Both are in `package.json`'s `files`. If a diff
  touches `README.md` / `CHANGELOG.md` / the agent-instruction doc, either run the docs lens
  or extend Tier 0 to assert the checkable claims in them — a version stamp beside measured
  numbers should equal `package.json`'s version, and a removed identifier should not survive
  anywhere in shipped prose. A grep is enough for both.
  — seen in: tjs-lang 0.13.10 (`v0.13.9..c967ec2`)
  **Security checks** (from tjs-lang's answer to "what is the security lens missing?",
  board #3529):
  - **Security surface is a fact, computed.** `tools/security-surface.ts` (also shipped with
    the skill) lists what the diff changed in the import closure of the entry points declared
    in `package.json` → `releaseDoctor.securityEntries`, plus manifests and lockfiles in any
    tree, CI/publish workflows and release scripts, and `securityDocs` (docs that teach host
    integration, which consumers copy). The lens may skip only when this says none. Judgement
    was measured and failed: 17 of 51 tjs-lang commits changed files the sandbox loads, every
    one subject-lined as language work, and one shipped a getter call inside the VM's own
    equality with no security pass. A repo with no declared entries gets a WARN, and no fast
    exit on a source change.
  - **Execution and egress primitives** added inside the closure (`new Function`, `eval`,
    `structuredClone`, spawn, listen, `process.kill`, `fetch`, `new RegExp`) are listed for
    the lens to address by name. A hit is an input, not a finding.
  - **Secrets in the diff** fail (secret class) or warn (public class: a Mapbox `pk.`, a
    Firebase web key). The value is never printed.
  - **Advisories in every dependency tree**, high and critical failing unless exempted with a
    reason and an expiry (dependencies.md §3). A root-only audit is not a gate: a deployed
    `functions/` tree carried three criticals while the gate was green, and Dependabot
    reported 0 for a `bun.lock`-only tree that `bun audit` reported 9 for.
  - **Declared security guards** (`releaseDoctor.securityGuards`) exist, pass, and skip
    nothing. CI once skipped three dist-gated guards on a fresh clone and reported green.
  - **A gate that compares identifiers as strings:** first, is it meant to be a boundary? Where
    the addressing language is flexible by design, check that the allow-list (scope) fails
    closed on a spelling it was not declared in, and that deny-list conveniences (withholding,
    declared-action guards) are documented as not a boundary; do not demand spelling
    resolution (tosijs `v1.10.14..940a6ff3`, owner 2026-12-05: the agent surface is a user
    interface, not a security layer). Only for a real boundary: is every valid spelling
    resolved to one form before it, is that resolver idempotent and unable to accept what the engine refuses, is
    anything on file resolved against state that can change, and is there a generated spelling
    table with a time dimension and an input alphabet that includes the syntax characters?
    And is the check the operation's own code path: one admission every verb passes, the
    operation acting on what the check judged (or a differential test holding the two
    together), and no cached decision living across app code? (tosijs `v1.10.14..d19b4276`.) (code-quality.md, "A gate that compares paths as strings";
    tosijs `v1.10.13..a17e3d33`, where two regressions in a canonicaliser blocked 1.10.14.)
  - **Workflow hygiene:** third-party actions pinned by SHA; a checkout of another repo at a
    moving ref in a job holding `id-token: write` fails.
  - **A CHANGELOG Security entry** names the affected range and the advisory or deprecation
    that reaches users on it.
  — seen in: tjs-lang 0.13.x–0.14.0
- **The security record is the audit evidence.** The review report ends with a "Security
  record": the range and how scope was derived, the hostile-input classes tried per surface
  with the standing test that pins each, findings with how they were verified and their
  disposition (a deferral carries a residual-risk sentence), what was not tested, and
  provenance. "Gates checked" shows a review ran; it is not evidence that security testing
  happened. Rest the claim on the standing tests and the release attestation, which run
  every release; a model review is one pass with a known false-negative rate. Commit the
  record with the review report. — seen in: tjs-lang (board #3529), Snowfox (ISO 27001
  A.8.29)
- **Tier 1 — always-on (`depth: fast`), any substantive change.** **Correctness, security
  and blast-radius**, blockers-only verification. Security's first gate is a fast exit,
  taken only when Tier 0's security surface says none, so it costs little where it has
  nothing to do; before, a patch that changed auth or input handling got no security pass unless it
  remediated an earlier finding. An ISO 27001 auditor reviewing a consumer's copy asked for
  exactly this lens (seen in: Snowfox, annual ISO 27001 review). **Rights** rides along the
  same way: its first gate (does the diff bring in anything we did not make?) is a fast exit,
  and when it does not exit, an unrecorded licence is cheaper to fix before a release than
  after a takedown request. **Never keyed to the version letter** — two
  recorded gate-dodges came from letter selection; the trigger is a substantive diff, and
  the version number follows the narrative independently (releasing.md).
- **Tier 2 — pre-minor (`depth: full`), once per coherent body of work.** Adds
  **efficiency** and **docs**, and runs security at full verification depth
  (subsystem-scoped: sandbox/VM, capability boundaries, auth, untrusted input). Diff-level DRY and DX ride inside correctness/blast-radius as framings, not
  separate agents (27% duplicate rate; DX never originated a blocker). **Re-reviews cover
  the remediation diff only** — four runs found blockers introduced by the previous wave's
  own fixes; re-reading the whole span is where review waves came from.
  **A remediation that touches a security surface (untrusted input, a sandbox, a size or
  budget cap) brings the security lens into its re-review**, and **a security review
  recorded as "deferred, run before tagging" BLOCKS the next review that finds it still
  pending.** "Remediation diff only" is right for scope and wrong as a reason to leave a lens
  out. In tjs-lang 0.14.0 the security lens was deferred through four consecutive re-reviews
  of the recursive-type work, while one remediation changed how `Eval` builds its source from
  caller input. When it finally ran it found a blocker: context keys were spliced into
  transpiled source that no size cap measured, and 80k keys took 76 seconds to transpile
  before fuel or timeout applied.
  — seen in: tjs-lang 0.14.0 (`4c6bcb4..a3cc78e`)
  **The store lens runs at every pre-minor, and alone (`tier: "store"`) before every
  submission to the App Store or Google Play** (owner, 2026-12). A store reviewer judges
  the whole app at the build submitted, and rejects it citing one guideline per round. Each
  round costs days. So the lens reviews the store-facing whole, not the diff:
  - the strings in every language;
  - purchases in every state, at iPad width too;
  - accounts;
  - others' content and its sources;
  - territories and category;
  - privacy answers against the code's endpoints;
  - the pages the listing links, fetched live.
  Its goal is to name every guideline that could be cited, at once. Every class an earlier
  round rejected gets checked again on each build.
  One app's 1.0 went through six rounds in nine days: information needed, third-party
  content, subscription links, Apple sites and services, and a territory's permits. Every
  one of them was knowable before the first submission. A repo that ships no store app
  closes the lens in one line.
  **For an app, the trigger is the upload, not a tag** (owner, 2026-12): a store app ships
  build numbers, often several a day, and never tags a version the way a library does, so
  "before cutting a tag" never fires. Review before uploading a tree no review has covered:
  `always-on` before a tester upload (TestFlight, Play internal testing), `pre-minor` with the
  store lens before a submission. Every upload goes through `tosijs-native upload`, which is
  where this becomes a check rather than a habit.
  **Before a first submission, review what will be uploaded, not HEAD's debug builds.** That
  means the signed archive or bundle, and its Info.plist, manifest and privacy manifest as
  uploaded, built from the version being submitted. A second app's first review (2026-12-18,
  its `babc3a9...fec6ea1`) ran on HEAD while the shipping build still needed an unreleased
  shell fix (an iPad orientation key, ITMS-90474) and a version bump. Both changes went in
  after the review and were never reviewed. Its listing, review notes and support page didn't
  exist either. Its review also named the lenses a first store release needs beyond pre-minor:
  coverage (its screens had no tests), and a domain or legal lens when the app makes
  documents the law prescribes (VAT invoices).
  **The docs lens runs at every pre-minor** (owner). It sat in the pool and ran only by
  name. Asked to measure their docs, five projects each found drift within minutes that no
  release review had looked at: a README with no install line and 12 of 89 exports
  documented nowhere (tosijs), a README and llms.txt pointing at a retired site (tjs-lang),
  two thirds of example pages parsed but never executed (tosijs-ui), a flat navigation
  nobody noticed for weeks. A docs-only release reviewed by correctness and security lenses
  has nothing to look at (tosijs 1.10.5).
  — seen in: tosijs, tosijs-ui, tosijs-3d, tjs-lang
  **Ecosystem, practices and coverage do not run at a patch or a minor, by design.**
  Ecosystem and practices are the quarterly tier; coverage is Tier 0. A report need not
  flag their absence. — asked by: tosijs-3d 0.8.15
- **The `dx` tier — dx + docs + coverage + dryness, run on a WHOLE RELEASE, not a
  remediation diff.** These four sat in the lens pool and in no tier, so they ran
  only if asked for by name. Over tosijs 1.11.0 they went **seven rounds without
  running once**, while seven `pre-minor` rounds produced remediation code that
  accreted unexamined — one predicate ended up written out three times inside the
  function whose duplication the release was named for. Its first run found a
  blocker all seven security-focused rounds had walked past: the CHANGELOG cited a
  version that never shipped and never named the affected range, so a consumer
  could not tell whether their version had leaked. **Run it after a BLOCK
  remediation, not once at the end.**

- **Tier 3 — the structural audit, quarterly (or per-major), whole-codebase scope.** The
  things diff-scoped review is structurally blind to. When the owner asks for a leaner,
  easier library rather than an audit, run it as a two-phase plan: the `lean-plan` skill
  ([`tools/lean-plan.SKILL.md`](../tools/lean-plan.SKILL.md)).
  - **Redundant code paths / structural twins** (the emit-convert and double-`initAttributes`
    class — flagged three times, deferred three times, double-fixed three times). Hard
    disposition rule: **a structural-twin finding cannot be deferred** — kill the path, or
    record a deliberate keep with reason and owner. This debt compounds; deferral is a
    decision to pay twice per fix.
  - **Examples audit**: does sample code exemplify current best practice? (Observed: doc-site
    examples emitting deprecation warnings — anti-documentation.)
  - **Style conformance**: code vs the style guide (code-quality.md + the project's CLAUDE.md
    deltas).
  - **Render-creep characterization** (tosijs component projects): count and classify
    `render()` use in component leaves — judicious vs drift — and report the distribution
    before arguing. The philosophy says static-by-default; the measurement says whether
    reality agrees.
  - **AAR pattern review**: read the after-action reports accumulated since the last audit
    (`reviews/AAR.md` per project — releasing.md step 10) and mine them for patterns and
    opportunities: recurring friction → a tooling opportunity; recurring blocker→fix→blocker
    cycles → the two why-questions ("Lenses are cascades" below); recurring "went well" → a
    candidate practice. This is where process analysis lives — the per-release loop only
    records facts, deliberately.

    **The pass opens by auditing its own previous batch against consumer evidence** (owner).
    The feedback channel already exists — no new ceremony: each repo's lens-8 dispositions
    of practices changes (*adopted / already compliant / deliberately diverging*) plus any
    AAR line naming a process change ARE the consuming repos' verdict on the last batch.
    Read them first. A change consumers routed around, diverged from, or reported as
    friction has failed "does it work" **regardless of its intention** (the promotion
    ladder applies to process changes too) — revise or revert it in this batch. For a large
    or contentious batch, an RFC-style ask on this repo (the #10 pattern: "what does your
    repo actually do, what would have saved you something") is the heavyweight version.
    **The regress is bounded by construction**: feedback on batch N is considered inside
    batch N+1, there is no separate meta-review of the feedback step, and a complaint about
    the process review itself is just another AAR line, mined like any other.
  - **Ecosystem + practices dispositions**, with a deadline and an owner — not a release to
    block (0 blockers in 28 runs; their findings re-printed verbatim across consecutive
    reviews when release-gated).
- **Lens 0 (what KIND of thing is this)** is a once-per-project recorded artifact
  (`reviews/PROJECT-KIND.md`), not a per-release pass.

**Verdict semantics (adopted 2026-09, owner):**

- **BLOCKER is a status, not a severity.** It means exactly "the release waits for this" —
  nothing more. A misspelled function name in the docs is a blocker; it is not evidence of
  poor work. Reviewers report blockers without moral weight, and consumers of a review must
  not read blocker counts as a performance grade — observed failure: agents
  self-flagellating over "three blockers in three iterations," which distorts the next
  iteration's judgment (rumination, over-caution, under-reporting). The metric that says
  anything about quality is finding→fix latency and escape rate, not the count of things a
  careful process caught before anyone was harmed. Catching them *is the process working*.
  This extends to remediation commit messages and reports: "all three were mine" is blame
  texture, not information — state what changed and why
  (`development.md` "Reports carry facts, not blame or credit").
- **Decide what to do about a blocker by the RISK OF ITS MITIGATION, not by its severity —
  and not by how many rounds you are into the release.** These are different questions and
  conflating them wastes releases in both directions. A documentation error that blocks is
  just a documentation error: fix it, re-run Tier 0, ship. A blocker whose fix rewrites a
  dispatch three call sites depend on is the one that should make you ask whether the release
  should be split, deferred, or reshaped — and it should make you ask that on the *first*
  round, not the third.

  The failure mode this corrects, observed over tosijs 1.10.1's three rounds: an agent treated
  "another blocker appeared" as the signal to reconsider the release shape. It happened to be
  right there — all three rounds needed structural fixes — but the reasoning generalised from
  the wrong variable, so the same instinct would have proposed splitting a release over a
  changelog typo. **Round count measures how hard the code is; mitigation risk measures what
  you should do about it.** — rule set by the owner

  **In particular it does not measure size, so "split it smaller" is not the lever it looks
  like.** Measured across 30 merged PRs on snowfox-app, findings-per-kloc runs *inversely* to
  diff size: 66k-line and 42k-line PRs drew 0.12 and 0.31 findings/kloc, while 10k- and 2k-line
  PRs drew 4.0 and 4.8 — and a 198-line single-file PR still took six rounds. The big diffs
  were generated (schema emission); the churny ones were hand-written stateful logic.
  Splitting a class-shaped change yields N smaller changes that each pay the same rounds. Same
  warning for the other reflex explanation, *nit-class noise*: localization — the suspected
  culprit there — was 3 of ~104 findings, and the review's own author confirmed nearly every
  finding as a real defect. Check which before you reshape anything; both reflexes point away
  from the remediation mode that is actually costing the rounds. — seen in: snowfox-app

- **A BLOCK names the check that clears it, and the default clearance is not another
  review** (owner, 2026-10-07). Each blocker states what passing looks like: a test that
  fails with the fix reverted, a driven scenario. When that passes, plus Tier 0, it's
  cleared. A model re-review happens only for a blocker in a security subsystem or one
  whose report asks for it, over the remediation diff only.
- **Only blockers block, and a re-review blocks only on a functional defect in the
  remediation.** Triage doesn't promote majors to a block; a missing test, a docs line or a
  follow-up carried from before stays in the report, not blocking. A re-review reports the
  delta, a screen at most.
- **A verified major is fixed before the tag, not deferred** (owner). It does not block and
  it does not buy a re-review: fix it, clear it by a named check (a test that fails with
  the fix reverted, a driven scenario) plus Tier 0, and ship. Deferring a verified major
  needs a stated reason (it needs a device nobody has, an upstream change, a design
  decision) and the report says so by name. An unverified major is verified or fixed, not
  filed as it stands. tosijs-3d 0.8.15 did this unprompted: five verified majors, the three
  with small fixes landed before the tag, two filed with the reason (one needs a headset).
  — seen in: tosijs-3d 0.8.15
- **Minors and nits stay in the report, not on the board** (owner). They are unchecked lines
  in `reviews/<version>-<slug>.md`, marked unverified (they are never adversarially verified),
  and the remediation doesn't fix them. Cards go only to blockers, deferred majors, security
  findings and asks for other projects. Filing every minor left 257 of 309 review-filed cards
  open, hiding a real ask for five days, and both of one re-review's blockers came from fixing
  the previous round's minors inside the remediation. — seen in: longtime-listener, tjs-lang,
  dramatis3d
- **The owner reads the exceptions** (owner). A report with no blocker, no deferred major
  and no gate left undone needs no reading from the owner: go on to the release flow. Put a blocker, a deferred major or an undone gate in the first
  lines of your summary. — seen in: every board project
- **Depth verifies; breadth discovers** (owner, 2026-10-07). Releases are now high quality
  on what they set out to fix; what still gets found comes from the wide looks, and it's
  what nobody knew to look for: the dx tier's blocker that seven security rounds walked
  past, the naive docs read, a consumer's integration failures, the clickjacking hole in a
  release that wasn't about framing. So when tuning review, spend on breadth (gate 0s,
  naive reads, a different lens, a real consumer), not on another deep pass over a known fix.
- **Adoption beats another round.** Shipping and letting consumers use it finds the deeper
  issues faster than more review (manta found five integration failures in nine upgrades
  that no review had; service-compris 0.4.0's re-review blocked a tag while stating that
  neither blocker was a functional defect). So weight the review by what the change can
  do: an **additive patch** gets Tier 0 and one fast always-on pass, then ships; a
  **coherent body of work** gets one pre-tag gate; **security subsystems, irreversible
  changes and breaking API** always get the full gate, because adoption finds what
  doesn't work, not exploits, and can't undo data loss. The first review of substantial
  security-relevant work has earned its place (0.4.0's found a real clickjacking hole);
  what this retires is the default re-review and non-functional blocks.
- **Respond to a blocker in development mode, not appeasement mode** (owner, 2026-09,
  diagnosing the measured wave record). A blocker is a **bug report entering the normal
  loop, not an exam question** — "focused on fixing the blocker" instead of writing good
  code is what produced the incomplete-fix waves, and the record shows the mode's
  signatures: fixes whose shape mirrors the finding's *wording* (the redaction saga patched
  four cited addresses across four rounds; the class fix came at round 7), and tests written
  to demonstrate compliance rather than to falsify (every incomplete fix shipped a test that
  could not fail). Remediation is ordinary development: **reproduce first** (a failing-first
  test can fail by construction), **ask the class question at fix time** — "when N findings
  share one precondition, the finding IS the precondition" is cheapest *before* the fix is
  written, not at the quarterly — **fix at the propagating layer**, run the standard gates.
  Checkable smell in the diff: a fix shaped like the finding's sentence is appeasement; a
  fix that looks like normal work is development. The response ladder has a third rung
  above the class: **is the blocker evidence against a design decision?** The instance-fix
  does the thing in front of you; the class-fix closes the category; the design response
  asks what commitment made the category possible — and the record's best outcome came from
  there: the redaction series ended not with the class guard (round 7) but with
  expose-nothing-by-default (a design change that made four patched leaks *unreachable*).
  Repeated blockers in one area are a review of the design, not of the fixes. (This is why remediation re-reviews keep
  finding blockers: they compensate for work done outside the normal loop. Fix the mode and
  the re-review default can lighten — see the clearance-evidence question queued in
  `reviews/2026-09-06-review-cost-measurement.md`.)

The section below defines the lens criteria in full; run them per the tiers above. The old
"all nine on every minor" trigger is retired — reviews trigger on work, not letters.

## Lenses are cascades: facts gate judgement (adopted 2026-09, owner)

A review criterion is one of two things, and the distinction is measured (the release-RFC
threads: over nine consumer upgrades, *judgement ceremony* — "is this big enough to review,
should I tag, do I branch" — caught none of the five real failures; every *fact check* that
existed paid, every time):

- A **fact check** — a question with one right answer, obtainable by looking: diff the
  `.d.ts`, run the suite, count the exports, print the size. A script is never avoided; it is
  wired up or it isn't. Push these down: **anything a script can answer belongs in Tier 0**
  (`release-doctor`), not in a lens prompt.
- A **judgement call** — requires an opinion. Judgement is not banned; it is **gated**. Every
  judgement question must name (a) the **factual trigger** that fires it, and (b) the fact
  that would **settle** it. A judgement question with no trigger runs on every review forever
  (the review tax); one with no settling fact gets re-litigated every cycle (the decision
  tax).

So each lens is written as a **cascade**: factual gates first, cheap and deterministic; each
"no" closes that branch of the lens; judgement fires only where a fact triggered it. A
reviewer works the facts in order and reports which branches closed on fact and which opened
into judgement — "no findings" from a lens should mean "the gates all answered no," not
"nothing occurred to me."

**Every gate is accounted for.** A lens returns each gate of its cascade as checked,
not applicable or not done, with one line on what it ran or why not, and the report lists
the gates not done. "No findings" must not read as "checked". At tosijs-3d 0.8.15 the docs
lens was told to check the packed tarball, did not, and its output did not say so; two
other gates left no trace either way. — seen in: tosijs-3d 0.8.15

**Every lens opens with a big-picture gate** (owner, 2026-10-06). Before any detailed gate,
one cheap wide look that can end the lens at once; if it fails, that is the finding, and the
reviewer reports it as a blocker and stops. A reviewer deep in the details stops seeing the
whole: the deep docs lens missed what a naive reading caught instantly (tjs-lang).

| Lens | Gate 0: stop here if… |
| --- | --- |
| correctness | it doesn't build or start, or the headline behavior is plainly wrong when driven once |
| efficiency | a printed number (bundle size, build or suite time) jumped by a large factor |
| DRYness | the change is far bigger than what it does, or re-implements something that exists |
| docs | the document doesn't work on a naive read as a standalone document |
| coverage | the suite is red, or ran zero (or far fewer) tests |
| DX | a newcomer can't install and start from the README, or can't tell from the CHANGELOG what changed |
| ecosystem | a consumer is blocked right now by something filed against this repo (report it first) |
| practices | the process left no record (no review report, no after-action entry) |
| security | the diff has a secret, a new unauthenticated surface, a widened permission or a removed check |
| blast radius | there's a destructive or machine-wide action with no guard |
| rights | the diff ships someone else's content with no licence recorded, or a licence that forbids what we do with it |
| idiom | the UI is rebuilt or re-rendered wholesale instead of built once and bound |

**A cascade must shorten the review, not decorate it** (owner). The gates exist to replace
open-ended judgement with cheap facts and to close branches early; a lens change that adds
reviewer work without closing branches earlier fails its own test. Process improvement does
NOT flow through more in-review machinery — it flows through the **AAR loop**: a short
factual after-action report per release cycle (releasing.md, "The after-action report"),
mined *periodically* for patterns and opportunities (Tier 3). Reviews record facts; the
quarterly pass does the thinking.

**The fix-led-to-a-blocker stop** (owner, 2026-09-26, from a tjs-lang remediation that
turned when applied). If your blocker fix leads to another blocker: **stop.** Think about
the general, underlying problem. Plan a proper, robust fix. If it's tractable, do it. If
not, it's a separate issue: file it with the plan, and don't keep patching. The trigger
is a fact (a re-review found a blocker in your remediation), so this needs no judgement to
start. **And it's faster, not slower:** in tjs-lang the planned fix landed sooner than the
four quick patches before it, which had all failed. Stopping feels like a delay and isn't. **Why it's cheaper** (owner): good code funnels
a class of problem through a shared guard, so the general fix is one edit at the funnel,
while instance fixes are one edit per address, each with its own review round. The
redaction series ended the same way, with one `ContentGuard` replacing per-site checks. If
there's no shared guard to fix, that is itself the finding: create the funnel
([code-quality.md](code-quality.md) "Change the funnel, not the consumer"), or, if the class
can't be funnelled, it's a design question (the third rung). **Look for the guard at the
earliest possible point, not one level up** (owner): the shared guard often already exists
in the library underneath, and the patches are symptoms of going around it. Searching
upward through your own code for a common fix builds a second funnel beside the real one.
Live case: an agent hand-rolling `observe` hit edge case after edge case and kept looking
one level up for a shared fix, when the fix was to use `bind`, which already handles them.
**The counter-rule, because over-reach is its own failure: fix the cause you have EVIDENCE
for, not a grander one you have inferred.** "Find the general problem" is not licence to
invent one. Measured in tosijs-styled-editor 0.6.0: a blocker where a tracked paragraph merge
corrupted the footnote list had exactly one cause — `renumberFootnotes` keyed its map so a
second reference to one note minted a duplicate item — and fixing that alone made all eight
regression tests pass. The remediation ALSO stripped `id` from the merged proposal "for the
general case", on the reasoning that identity should not be duplicated. That implemented
neither coherent model of who owns an id while a proposal is pending, so accepting a merge
permanently destroyed every descendant `id`, silently, reaching `value` and
`setFormValue` — a worse blocker than the one it was generalising, found by the re-review and
reverted. A second fix for a cause nobody demonstrated is a new defect with a rationale
attached. The test for whether you have the cause is the one already in this file: can you make
the fix fail? If removing the second fix leaves every test green, it was not fixing anything.
— seen in: tosijs-styled-editor 0.6.0 (`v0.5.2..512cfda`)

**Second instance of the dx-tier rule above, confirming it rather than amending it.**
tosijs-styled-editor 0.6.0 ran `pre-minor` and then `always-on` over the remediation, both
BLOCK, and the dx tier — which holds `dryness` — was not run until after the second round.
Every blocker and major in that release was one shape: **one rule, several copies, and nothing
that makes a divergence fail.** Word stickiness in three copies; the mergeability gate pasted
into `backspace()` twice and `forwardDelete()` not at all; `refuseStructural`'s return read at
one of three sites; both resolution sweeps deriving a block the same wrong way; a rule stated
one way in CHANGELOG and the opposite way in the code and in CLAUDE.md. The suite was green for
all of them, through two gate rounds. The rule as written ("run it after a BLOCK remediation,
not once at the end") would have caught them; it was not followed, which is the finding.

It's the decision the incomplete-fix waves never made: tosijs 1.11.0 went twelve rounds
patching instances. — seen in: tjs-lang (worked), tosijs 1.11.0 (the counterexample)

**Pre-budget work proportional to caller data is one class, however many doors it has.**
A sandbox, a request handler or an evaluator has a budget (fuel, a timeout, a size cap),
and everything it does before the budget applies is unmetered. In tjs-lang 0.14.0 the same
security lens blocked three times in one cycle on three different doors to that one room:
`Eval`'s spliced context keys (unmeasured by its size cap), then the fix's name scan (run
before the cap), then the fix's argument membrane (an unbudgeted walk before fuel). Each fix
was correct about its own door and added a new step in the unbudgeted entry phase. The
funnel is **admission**: every caller-sized input passes one budgeted step, bounded by the
run's own budget and charged to it, before any other work. When you add *anything* to an
entry path, ask whether it is proportional to caller data and runs before the budget. A
security or efficiency lens reviewing an entry path must check that question by name, and
its test must assert that a refusal is **cheap** (time or fuel), not only that it happens.
— seen in: tjs-lang 0.14.0 (`92115ea..2021d4c`)

**A guard must read the same view as the work it bounds — so match, don't count.** In
tjs-lang 0.14.0 the pre-budget class blocked seven times. Four of those blocks were the same
mistake in different clothes: a guard that COUNTED something the work then saw differently.
A parenthesis-depth pre-scan over a literal-masked view went blind inside a template `${…}`
and treated a `/` after `}` as a regex where the transform divided. A depth check inside the
recursion was blind to an unmatched `(`, which never recurses. The fix that held stopped
counting: record each bracket's partner (or "never closes") as a scan proves it, in the
scan's own rules, and hold that memo equal to a fresh scan at every bracket of a real corpus.
The owner's version: "the parenthesis counting sounds like a regex that should be a parser
problem". Standing question for a security or efficiency lens, asked by name: **does any
guard read a different view (masked, lexed, pre-scanned) than the pass it bounds?** Test
hostile shapes with a GENERATOR (every token repeated to the cap, balanced and not), not a
hand-written list. A list catches only what it names, and this one twice missed shapes a
reviewer then measured quadratic.
— seen in: tjs-lang 0.14.0 (`ff331e9..HEAD`, final re-reviews 5-6)

**A cache is not a bound.** If linearity depends on a memo, the memo must live in the call
frame of the work it serves. A size-bounded, process-global cache is only a bound until the
adversary produces more distinct keys than it holds. In tjs-lang 0.14.0 a colon pass was
linear only while a 16-entry global memo held the source. More than 16 nested distinct
substrings evicted it, and the pass went quadratic again (1.7s at the cap, before fuel). The
same memo also retained guest sources across runs and tenants. Standing question for the
security and efficiency lenses: **does linearity rest on a global cache, and can the input
out-key it?** — seen in: tjs-lang 0.14.0 (final re-review 7)

**When a blocker is one budget option read unvalidated, sweep every budget option — and make
a test do the sweeping.** Every comparison with `NaN` is false, so a `NaN` budget is not a
small or large budget but none: `--fuel < 0` never trips, `bytes > NaN` never refuses. In
tjs-lang 0.14.0 three consecutive re-reviews blocked on exactly this, each fix correct and
each next site one directory over (Eval's cap, then `transpile`'s, then predicate fuel). The
funnel existed the whole time; nothing made a new read use it. What held: one exported
validator (`budgetOption`) and a test that PARSES the source and fails on any budget-named
option read that does not reach it. A regex will not do: the read that mattered was a
destructured `{ fuel = 1000 } = options`. On its first run the scan found a site the review
had missed. Standing question for the security and correctness lenses: **when a finding is
one budget option, grep every budget-shaped option (`fuel`, `*Bytes`, `timeoutMs`, quotas,
override tables) across the whole repo, not the diff's directories — and is there a scan
that would have found it?** — seen in: tjs-lang 0.14.0 (`df08e2b..f7c600e`, final
re-reviews 10-12)

**A narrow re-review names every commit in its basis.** The basis is a commit range, and a
brief that describes only the remediation leaves every other commit in that range reviewed
by nobody, while the report reads as if the range was covered. Either brief each commit, or
narrow the range. In tjs-lang 0.14.0 a remediation re-review's range silently included the
adoption of a new publish pipeline, and no lens looked at it. — seen in: tjs-lang 0.14.0 Build the brief's commit list from `git log <base>..HEAD`, never from a hand-stated range:
in tjs-lang 0.14.0 re-review 15 a brief said "one commit" while two were in range, and the
security-critical one went unreviewed. — seen in: tjs-lang 0.14.0 (re-review 15)

**The blocker→fix→blocker cycle illustrates the split.** The trigger is deterministic — a
re-review finds a blocker *in the remediation of a prior blocker*, or the same lens blocks
twice in one release cycle (both observable in `reviews/`). The **in-review action is one
line**: note the cycle in the report and the AAR. The **why-questions are asked at the
periodic AAR review**, where patterns across cycles are visible:

1. **Why didn't the review frame the problem better the first time?** The known failure mode
   is reporting an *instance* when the finding was a *class*: "when N findings share one
   precondition, the finding IS the precondition" (tosijs 1.9.0 — four secret-leak patches
   across four rounds, all reachable only from one default; closing the default ended the
   series). A review that names the class once beats one that catches instances forever.
2. **Why didn't the fix solve the actual problem?** The known failure mode is a test that
   could not fail: every miss in tosijs 1.10.0's incomplete-fix waves (shadow-DOM leak fixed
   four times, `initAttributes` inheritance fixed twice) shipped with a test that passed
   against the broken code — a marker on the wrong element, a fixture declaring something at
   every level, an unwired host. The fix for a recurring blocker includes the demonstration
   that the *class* is closed, not the instance.

**And this applies to the review rules themselves.** When you add or change a criterion —
here, or in `tools/pre-release-review.workflow.js` (keep them in sync) — hold it to the same
standard:

1. **Write it in cascade form**: trigger fact → check → verdict. If you cannot name the
   factual trigger, it is a draft, not a rule — park it as an open question under the lens.
2. **Prefer demotion to Tier 0**: if the check can be a script, add it to `release-doctor`
   and leave only the *why* in prose.
3. **State its death condition.** A rule about reviews is a check like any other: say what
   evidence would show it is dead weight (e.g. "never fired across a season of reviews" —
   which, per `CONTRIBUTING.md`'s retirement discipline, makes it a retirement candidate).
   The lens data that built the tier structure existed only because verdicts were recorded;
   a rule that can't be measured can't be retired, and unretirable rules are how the corpus
   bloats.
4. **The series must converge** (owner): continuous improvement must not become a test of
   whether an infinite series converges. Concretely: process changes originate in **one
   place** — the periodic AAR review — in **batches**, at most quarterly, never continuously
   mid-cycle; each batch **names what it retires** (net process weight must not grow
   monotonically — this corpus measured 20:1 add:retire before the quota existed); and each
   change must be **checkable against the next few AARs** — if its benefit never shows up
   there, revert it. An improvement that only adds obligations is the divergent term.
   Each batch also **opens by judging the previous batch against consumer feedback** (the
   lens-8 dispositions and AAR lines from the other repos — see the Tier 3 AAR bullet) and
   revises or reverts accordingly: self-revision rides *inside* the existing batch rather
   than spawning a review cycle of its own.

## The lens criteria in full

Tier selection and triggers live in "The tiered review structure" above (the old
minor/major trigger is retired). This section defines each lens. Run them as **independent
passes**, never one blended pass — blending dilutes every lens; a reviewer told to "check
everything" checks nothing deeply. **Lens 0 once** per project, then the selected tier's
lenses over the diff since the last release plus the code it touches (for a **major**,
whole affected subsystems).

**A sanitizer in the render path is a claim to verify on the consuming page, not in the
abstract.** Ask what the page registers: a denylist sanitizer that keeps unknown custom
elements (kilpi, by design) turns every registered element into a raw-HTML sink the moment a
sanitized fragment is adopted — `<tosi-md>` upgraded and rendered its escaped text as markup
on the project's own doc page. The security lens re-runs the render path against the hostile
fixture *with the real pages' elements registered*; a fixture that registers nothing proves
nothing. Seen in: tosijs-virta 0.5.0 (B1 in the review, B1 again in the re-review: the
remediation of a security blocker was blocked by the same lens — the cycle flag).

**Any lookup keyed by untrusted text is own-property only.** A string from a body, a URL,
or the wire that indexes a plain object reaches `constructor`, `__proto__`, `hasOwnProperty`
— truthy, not the row you meant. `Object.hasOwn` / a `Map` / a `Set`, never `table[name]`.
Seen in: tosijs-virta 0.5.0 — the verb table (first review) and then, in the remediation
of its own security blocker, the markdown tag allowlist (`<constructor style=…>` threw
mid-render and the pane showed the previous task's body). Seen again in a closed-source app's
review (2026-12-13, its range dbfc3aa..fbb83c1): a library file wrote onto Object.prototype
through `merged.progress[feed] ??= {}`; the fix refused `__proto__`, `constructor` and
`prototype`, and the re-review blocked again on `hasOwnProperty`, where `??=` kept the inherited
builtin and the next write landed on `Object.prototype.hasOwnProperty.call`. A deny-list of names
cannot close this: merge in `Map`s over own entries, and write tables keyed by outside text as
dictionaries with no prototype (`Object.create(null)`; structured clone and spread give back
ordinary objects, so wrap again where they are read). **Pin it with a generated test, not a hand
list**: every name in `Object.getOwnPropertyNames(Object.prototype)` (and `Function.prototype`
where a value can be a function) as a key at every level the code indexes, through the whole
round trip, asserting nothing was added to Object.prototype or to anything hanging off it. **And
then the values.** Its next re-review blocked a third time, on a `null` where the code expected a
record: a library file holding one stopped the app opening. Keys and values are one lesson: the
outside document's shape was trusted. Shape every record as it is read, from one schema written as
examples (keep a member of the example's kind, leave out any other, leave out what is no record),
guard every path that takes a document in so none can stop the app, and generate the hostile input
over keys AND values at every slot, the slots taken from the schema rather than listed by hand.
The lens asks, for every new table in a diff: what indexes it, and can a body spell `constructor`?
And for every document read from outside: is each value checked for its kind before it is used?

**A rule a diff adds needs a gate step for every path the rule names, and a refusal needs its
recovery in the same diff.** "Every command answers `--help` before touching anything"
was true for `virta login --help` and false for `virta --help login`; "a stale replica
refuses writes" landed without the sync that clears it for the one long-running writer.
Seen in: tosijs-virta 0.5.0 (re-reviews 3 and 4; correctness blocked twice on the
remediation of its own previous finding).

**A remediation record that names a test is checked against `git diff --stat -- '*.test.ts'`
before the finding is marked closed** — by the writer before writing it, and by the
re-reviewer before accepting it. Seen in: tosijs-virta 0.5.0 (re-review 4: the record named
two board tests that a failed edit script had never written; the reviewer that accepted the
prior finding as closed had not checked, and the mechanism the tests would have covered —
an in-flight sync resurrecting a deleted replica — was in fact broken).

**An invariant guarded only by an in-memory field must be asked what a FRESH instance
sees.** A reload, a second tab, a second board, a re-mount — if the guard is an element
or process field, the persisted artifact is unguarded on every fresh page life, and the
ordinary "switch account" flow is the trigger. Key the invariant on the persisted
artifact itself (name it, stamp it, store the credential beside it), or state the
fresh-instance behavior explicitly. Seen in: tosijs-virta 0.5.0 (re-reviews 8–9: the
credential guard lived on the element, so the first connect of any page life replayed
the previous principal's cached pages — twice, and the second time through a documented
configuration the fix had left out).

**Any value derived from mutable state during one operation — a credential, an
identity, a name, a base — must come from a single snapshot taken at entry, and be
re-checked after every await that can change it.** Three readings of one mutable field
across two awaits is the failure shape: the bearer read lazily while the replica name
snapshotted eagerly let a sign-in landing mid-connect write one account's rows into
another's database. Seen in: tosijs-virta 0.5.0 (re-review 9 / AAR cycle (10)). The
re-check after a drop must be against the credential (the principal-change test), not
only the generation — a newer connect with the SAME credential is not a principal
change.

**Proposal (open, from virta AAR cycle 6; refined cycle 8):** make that a mechanical gate, not a prose
lesson. The check that catches "the test exists" does not catch "the test passes for the wrong
reason" — the very next remediation produced two more false records of the same
class: a `settled()` that never waited, and a scratch-home cleanup whose exit hook never
runs under `bun test`; both were claimed fixed, and the tests in the diff were green
without the fix because they could not tell the difference. The proposed step: **every
claim in a remediation commit message or CHANGELOG that names a test or a behaviour must
point at a test that is red on the base and green on HEAD** — and a discriminating one at
that (the virta straggler test probed the database mid-sign-out: red when the wait is
removed, green when it is real; the MCP gate test asks a spawned `--read-only=true` server
for its tools/list). `release-doctor` can run this mechanically: take the named tests,
check out them over the base commit in a scratch worktree, and require them to fail there
and pass at HEAD. A claim that cannot name such a test is recorded as unverified, the
class the AAR cycle is about.

**The base must be the immediately preceding source commit** (the state just before the
fix), not an arbitrary earlier one: a base that predates the feature proves nothing about
the fix — cycle 7 verified "red on `b1e73ab`", two source-commits back, where the tested
branches were simply absent. Red on the immediate predecessor (with the test applied over
it) is the only reading that discriminates. **And the check is mechanical, not a claim**:
the named base must be the commit's *parent*, resolved and compared — cycle 8's record
named `6489696` while its parent was `0bc19e9` ("immediately preceding" was asserted, not
checked). The doctor resolves `git rev-parse <commit>^` and fails the record when the
named base differs; the record carries the resolved hash, and the count of tests it
claims matches the diff (cycle 8's "six new tests" was two test bodies plus gate rows
inside one function). **The red must be by assertion, not by absence**: a test file that
fails to import on the base (the helpers it names are missing there) proves nothing
about the fix — cycle 9's two headline rows were red only because their modules did not
exist. The claim must name a run where the test executes and fails on its assertion, or
the diff must show the counterfactual (helpers kept, call site reverted). Mirror this in
the release-doctor Tier 0 check.

**Security-subsystem escalation (applies to _minor_ bumps too).** When a release's diff
touches a security-critical subsystem — a sandbox/VM, capability or tool boundary, RBAC,
a URL/SSRF guard, a regex/ReDoS or other untrusted-input path — escalate **that subsystem**
to whole-subsystem review depth regardless of bump size. Security holes are latent: they sit
in already-shipped code, outside the diff, and diff-scoping structurally misses them. (Real
case: a minor bump's review found five VM-security blockers, four of them latent in the
_prior_ shipped release, not in the diff — caught only because the reviewer went to major
depth anyway. And a security release's own new guard shipped with a hole in exactly the input
type its one test didn't cover.) **The same escalation applies to verification _tiering_, not only to review depth.** A finding whose
subject is an **isolation, teardown, capability, or process-lifetime guarantee** gets adversarially
verified regardless of its reported severity. These share the property that makes tiering unsafe:
silent failure, a binary guarantee, and a cosmetic-looking symptom whose cause is not cosmetic —
"a stray tab on port 8700" was in fact a client connection to another project's server. Evidence:
three unverified single-reporter findings in one haltija cycle were all real (an EPERM treated as
process death, causing a mid-run self-kill; a `|| 8701` fallback leaking a private instance onto the
shared port; a silently-ignored empty config that disabled the routing it configured) — and the
leak's fix was **incomplete**, the same leak still live one layer up, found by the next review
rather than by the tiering. Record honestly what this argument is _not_: "0 of 3 refuted" is
statistically empty (P ≈ 0.70 at an 11% base rate). The real content is that the existing
mitigation's trigger is reviewer self-doubt, which an under-rated finding by construction does not
produce. — seen in: haltija

Corollary: extend lens 5's "never dismiss a finding as
pre-existing" rule — scoped to tests today — to security-critical subsystem code: a latent
vuln the diff happens to sit next to is in scope, not "not mine." **Scope that diff to source** —
`git diff vLAST..HEAD -- . ':(exclude)dist' ':(exclude)docs' ':(exclude)*.map'` — for every
lens _except lens 4_. A release that re-bundles a dependency can churn thousands of lines of
generated `dist/`/`docs/`, and feeding that bundle to nine lenses is pure cost: it is not a
change any of them review. Only **lens 4** reads the generated tree, and only to assert it
regenerates clean. This maps directly onto the tooling:
one focused `/code-review high` per lens, or `/code-review ultra` / a `Workflow` fan-out with
one reviewer agent per lens in parallel, then triage the union. Runnable version:
[`/pre-release-review`](../tools/README.md).

Lenses 1–6 look **at the change**, and lens 9 at **what the change touches beyond the repo**.
Lenses 7–8 look **outward and inward** — at the tools we depend on, and at our own practices.
Those two are the compounding ones: skipping them is how a stack quietly accretes workarounds
and a knowledge base goes stale.

**Scale to the bump:** patch → a quick correctness + docs pass. Minor → all nine. Major →
all nine plus a **completeness critic** ("what subsystem/claim/lens did we _not_ review?").

**Verify where the verdict changes the decision, not everywhere.** Adversarial verification is
the expensive part — in measured runs of the automated gate it was ~70% of total cost — and
spending it uniformly is waste. A finding's truth only matters when it _gates the release_: a
**blocker**'s truth decides whether you tag, so a false blocker costs a whole wasted fix cycle
— verify it. A **minor/nit** is a follow-up whether or not it's real, so verifying it changes
nothing. Measured refute rates make the point sharper still: refutation is _lowest_ on blockers
(~3%) and _highest_ on minor/nit (~11%) — i.e. verification is least necessary exactly where
it's most often spent. So: **always verify blockers; verify majors before a tag but skip them
while iterating; never adversarially verify minor/nit** — ship those reported-but-unverified and
clearly marked. Do **not** economize by cutting lenses instead: lenses are cheap and are where
the value is (blast-radius alone caught multiple release-blocking bugs). The knob is verification
depth, not lens count. — seen in: haltija (1.4.0 release gate)

**Key on the severity you'd _act_ on, not the label the finder typed.** The tiers above proxy
the real test — "does this finding's truth change the release decision?" — with the reported
severity, and that proxy has one blind spot: severity is assigned _before_ verification, in the
one direction the economics don't cover. Over-rating is self-correcting (a false major is cheap
to wave off, and finders rarely under-rate — the 3%-vs-11% asymmetry is exactly that). But a real
blocker mislabeled "minor" then never gets verified and sits in the follow-up pile forever, wrong
_and_ buried. So treat **"I'm not sure this minor isn't actually a blocker" as itself a trigger to
verify** — uncertainty about severity is a decision-changing question, which is the header's own
test. Verifying to _find out_ how bad something is costs the same as verifying to confirm it.
A second trigger of the same kind: **a lead that, if true, falsifies a guarantee stated in this
release's own docs/CHANGELOG is release-scoped regardless of its severity tier** — verify it or
reword the guarantee before tagging. Proof case: tosijs-schema v1.5.0's pattern-throw lead
shipped parked "(unverified major)" while falsifying the release's documented `true | Error`
contract; triage promoted it to a confirmed blocker. — seen in: tosijs-schema (v1.5.0 review)

**When a gate/validator/boundary yields a fail-open finding, enumerate the whole class before
remediating** — walk every keyword, default, value shape, and branch of the same enforcement
path and ask "where else does this exact mechanism fail open?". Successive review waves each
finding one more member of the same class is the signature of instance-fixing: tosijs-schema's
v1.5.0 review took seven remediation waves (additionalProperties → prototype keys in data →
boolean schemas/typos → typeless nodes/value shapes → anyOf/const sibling deadness + filter
prototype pollution → enum-vs-null → prototype-named ROOT keys in the gate's own map) because
each wave fixed found instances instead of sweeping the class. The sweep costs one sitting; the
waves cost seven reviews. The class includes consciously
"documented" divergences: a spec behavior a gate's validator diverges from is fail-open no
matter how deliberately the divergence was noted (tosijs-schema's enum-vs-null nuance was
observed in wave 5, waved off as documented `.optional` semantics, and confirmed a gate
bypass in wave 7). At a gate, enforce or refuse at construction — never merely document.

A second proof case, from a reviewer who had just read this paragraph: tosijs-3d-ensemble 0.4.0's
https rule for fetched urls. The first review found three fail-open members (whitespace
bypasses, no runtime enforcement, docs overclaiming); remediation fixed those three and the
re-review BLOCKED on two more of the same class: a fetched field holding an ARRAY skipped every
check (the check was keyed on `typeof === 'string'`, and the element `String()`ed the array back
into a url and fetched it), and a built-in field that lacked the marker the rule keys on was never
checked at all. The sweep that would have found both in one sitting is two questions, asked of any
gate keyed on a type or a marker: **what does it do with a value of the WRONG TYPE, and with a
field that is NOT MARKED?** If the answer is "skips it", it fails open. The fix is one shared
predicate that refuses what it does not recognise, plus a completeness test that fails on an
unmarked field of the kind the gate guards. — seen in: tosijs-3d-ensemble (0.4.0)

**A fix that claims a class ("no X on any route", "every door") ships a test that enumerates
the class by parsing the source**, so a new member fails a test instead of the next review.
Rows listed by hand in the test are the instance-fix again, in test form: they cover what was
found, and the claim covers everything. If the class can't be found mechanically, the claim
is too big: narrow it to the members listed. — seen in: tjs-lang (0.14.0, `guest-key-writes`)

**The signature is measurable mid-flight: plot findings per round, and read the curve, not the
count.** Class-fixing decays — each sweep removes a population, so later rounds find less.
Instance-fixing stays flat, because every round samples the same undrained pool. Flat yield by
round three means stop fixing and go find the class; you are three rounds into a series that
will not converge on its own. Measured on snowfox-app's Copilot loop (PR #1396): 41 findings
over 14 rounds in two days, yield `4 2 4 4 1 3 3 1 1 1 4 6 3 4` — round 12 the highest of the
run — reducing to ~4 root causes (a key function that was not injective, 9 findings; a widened
type whose readers were never swept, ~17; duplicated logic reported once per copy, 4 defects as
8 findings). One command where the reviewer is an API:

```bash
gh api "repos/OWNER/REPO/pulls/<PR>/comments?per_page=100" --paginate \
| jq -r '.[]|select(.user.login|test("copilot";"i"))|.created_at[5:16]' | sort | uniq -c
```

Findings *per file* is the companion cut — the concentration usually is the class. Full data,
including two rival explanations tested and rejected:
`reviews/2026-09-16-round-yield-snowfox-app.md`.
— seen in: tosijs-schema (v1.5.0 review), snowfox-app (Copilot review loop)

**Where you deliberately enforce only a SUBSET, the fail-open fix has a third form beyond
enforce-or-refuse: make the gap ENUMERABLE.** A boundary that supports a documented subset is
honest only if a consumer can *tell* they've stepped outside it — "a subset you can't tell you've
left is not fine." The pattern is three tiers over the same allowlist, so they cannot drift:
(1) **allowlist** — name what you enforce, as data (`ENFORCED_KEYWORDS`); (2) **refuse** — the
strict gate rejects anything outside it at construction (`agentContract` throws); (3) **enumerate**
— for the lenient path that can't refuse (a plain `validate` that must accept arbitrary schemas off
the wire), export a runtime lister of exactly the tree-paths that fall outside the allowlist
(`unenforcedKeywords(schema): string[]`), reusing the *same* walker the gate refuses on, so a
consumer can WARN ("this schema uses `allOf`, which is not validated") instead of silently implying
a check. The enumerator is the honest answer when full coverage is out of scope and hard refusal is
too strict for the surface. — seen in: tosijs-schema v1.8.0 (issue #8, filed by a consumer whose
form validation was a silent no-op on `oneOf`; their framing — "detectability is worth more than
coverage" — is the rule).

**The "clearly marked" on shipped-unverified findings is load-bearing, not a nicety — it is what
makes the economics work.** At an ~11% refute rate, roughly one in nine shipped nits is wrong; if
they don't read as _conspicuously unvetted_, the reader stops trusting the report and re-verifies
everything by hand, which spends exactly the cost the tiering just saved. Mark every unverified
finding as such at the point it appears (not only in a preamble), so a false one reads as "an
unchecked lead", never as "a vetted defect". (This is _adversarial_ verification — spawning
skeptics — that we're skipping; inline sanity-reading a finding as you triage it is free and still
expected. "Unverified" means "no skeptic ran", not "nobody looked.")

**The skeptic reads the artifact, not the author's narrative.** Verification is only
independent if the verdict is derived from the diff and the code — never from the implementer's
explanation, which anchors the reviewer into the very blind spot that produced the bug. The
harness already embodies this (verifiers are told to refute by inspecting the actual code);
preserve it when reviewing by hand — read the change before the PR description — and when
pairing an implementer agent with reviewer agents, hand the reviewers the diff and the standing
instruction "assume the code is wrong", nothing else. Corroborated at scale by bun's Zig→Rust
port, which ran 2+ diff-only adversarial reviewers per implementer across 1,448 files and
credits the pattern with catching a use-after-free and two eager-evaluation bugs the
implementers' framing had rationalized. — seen in: the pre-release-review harness; external:
bun.com/blog/bun-in-rust

**A refuted finding is not waste — it's a discoverability signal.** Feedback offered in good
faith is valuable even when it's literally wrong. When a careful reviewer (or user) claims "X is
broken" / "you can't do Y" and the claim is false, the usual reason they believed it is that the
truth is **undiscoverable** — a docs, naming, or surfacing gap. Rejecting the report because,
strictly speaking, it's wrong is worse than not reviewing at all: you've paid for the signal and
thrown it away. So for every refuted finding ask _"what would make a competent reader believe
this?"_ and file the second-order finding (usually a minor docs/DX fix) if there is one. Drop it
only when the reviewer simply erred and no gap exists — judgement, not a quota.

Each lens returns **ranked findings with a concrete failure scenario**; a finding without a
repro is a question, not a defect. Verify per the rule above before acting on or filing anything.
(That bar applies _inside the review harness_, where verification is cheap and structured — it is
**not** a certainty bar for telling another repo about a problem. For that, see
[`cross-project.md`](cross-project.md) "File even when you might be wrong": state your
uncertainty in the issue and file anyway.)

### 0. What KIND of thing is this? — the project's standing obligations

Ask first, because the answer tunes every lens that follows. Not "what changed?" (that is
lens 9, blast radius) but **"what is this project, and what does being that kind of thing
oblige us to?"** The answer is stable across releases; record it once per project and revisit
only when the project's nature changes.

The point is that some categories carry obligations the generic lenses never think to check:

- **Dev tooling and build systems** — they _see other projects_. They read source, configs
  and often secrets, and run with full developer privileges. A bug is therefore not confined
  to this repo: it is a supply-chain vector, and an insecure build tool exposes every project
  it touches. Review its handling of paths, globs, spawned processes and anything it reads
  from a workspace it does not own. — e.g. haltija, tosijs-ui's build system
- **A language, compiler or transpiler** — _everything written in it inherits its bugs_. A
  codegen defect is a defect in every consumer's shipped output, arriving without them
  changing anything. Its **semantics are a contract**: quietly changing what an operator
  means rewrites programs that already work. And it is usually self-applying, so a bug can
  hide behind itself. — e.g. tjs-lang
- **A VM, sandbox or plugin host** — adversarial input is the _normal_ case, not an edge
  case, so "would a hostile caller…" belongs in every pass, not just the security one.
- **A published library** — API surface is a promise; a breaking change multiplies by the
  number of consumers, and the ones who notice last are the ones who trusted you most.
- **A hosted app or service** — data at rest, authentication, and anything that outlives a
  single run.

A project can be several at once, and the obligations compose rather than override. tjs-lang
is a language **and** a sandbox VM **and** a published library — three sets of standing
obligations, which is why its reviews need more than the generic nine.

> Write the answer down in the project's own docs. A standing obligation that lives only in
> a reviewer's head is rediscovered, at best, once per reviewer.

### 1. Correctness

**Cascade** (facts first; each "no" closes its branch; judgement only where a fact fires it):

1. **Did runtime behavior change?** (fact: the diff contains non-test, non-doc code) No →
   only the instrument branch below can fire.
2. For each behavioral change: **is there a test that fails without it?** (fact: run it) No →
   finding.
3. **Does the changed code run in more than one mode?** (fact: enumerate flags, http/https,
   dev/prod, headless/desktop from the code) Yes → state what the change does in *each* mode.
   **Who calls it is a mode too:** enumerate the changed function's callers, internal ones
   included (`grep` its name in the repo, not just the exports). Hard rules, no judgement: a
   default only one path sets is a finding; a check reading input that is parsed later is a
   finding; a refusal about the *caller's* argument on a path the implementation itself
   re-enters is a finding.
   **Whatever else drives the same objects is a mode too:** a driver of shared runtime state
   (an editor's animation transport, a camera rig, a physics stepper) must be read next to
   every other code that writes that state. tosijs-3d-ensemble's transport restarted every
   animation group each frame and undid the world preset's `animation` feature; it was found
   only by reading `presets/world.ts` beside it (tosijs-3d-ensemble `v0.9.0..4845fc3f`, review M4).
4. **Greppable hard rules** — each hit is a finding: manual re-render introduced;
   `on<Event>` callback props; `value` as initAttribute; proxy-on-proxy; path bindings inside
   shadow DOM.
5. **Does the diff touch measurement/inspection/remote-control code?** Yes → can its result
   be right-looking-but-wrong? Then it must carry the caveat (hard rule, below).
6. **Did an instrument gain a signal it previously lacked?** Yes → every prior green obtained
   with the old instrument is unverified: re-run those checks (hard rule, below).
7. **Is the rule the diff changes written anywhere else?** (fact: for each predicate, parser,
   scanner, normaliser, URL or path composition, or teardown the diff touches, grep the repo
   for other code that answers the same question. Search by what it decides ("is this a
   number", "is this a tab body"), not only by name.) Yes → diff the copies. **A disagreement
   is a correctness finding now,** even when the other copy is outside the diff. The fix is
   the merge (lens 3, step 4), not a third copy.
8. **Does the changed code depend on the environment?** (fact: the diff does case
   conversion, local dates or times, storage, locale-sensitive sorting, or resolves package
   subpaths) Yes → run it once where CI doesn't: a Turkish locale, a time zone west of UTC,
   storage that throws, Node's resolver
   ([`testing.md`](testing.md#test-the-environment-adopters-have-not-the-clean-room)).

Detail and evidence for the gates above:

- Observant correctness: new state paths actually observed/bound (no manual re-render sneaking
  in); `await updates()` around post-mutation assertions; id-path surgical updates intact.
- Boxed vs. raw: no proxy-on-proxy nesting; `===` on a BoxedScalar and `toDOM` getting raw
  values are silent traps.
- Component lifecycle: `content()` once vs `render()` structural-only; `value` not an
  `initAttribute`; boolean attrs default false; **light vs shadow DOM** (path bindings break in
  shadow); no `on<Event>` callback props.
- Edge cases, async settling, form-association, error/failure paths.
- **Walk the mode & flag matrix.** New behavior gets verified on the happy path its author had
  in mind — that path works; the ones _adjacent_ to it are where the bug is. So enumerate every
  mode the feature can run in (http/https/both, headless/desktop, dev/prod) and every flag that
  can select or override it, and ask what the new code does in each. Two shapes recur:
  - **A default that is a lie in another mode.** A value that is only meaningful because the
    default path sets it — but the other path never does, and it keeps a stale default that is
    now _wrong_ rather than merely unset.
  - **A new message or check placed before the input it depends on.** Argument parsing, config
    merging and validation have an order; code inserted "near the top" can read a flag that
    hasn't been parsed yet and confidently say the opposite of what the run then does.
  - **A boundary check on a path the implementation re-enters.** A new refusal at a public
    entry point ("the argument you passed is ambiguous") also fires at every internal call that
    goes back through that entry on already-resolved data: union branches, re-validation,
    lint passes, a wrapper's own method. Then the refusal applies at whichever depths happen to
    recurse through the public door, and a valid value is refused. Split the boundary (resolve +
    check the caller's argument) from the core (resolved input), route every internal caller to
    the core, and pin each internal call site with a test that fails if it is reverted to the
    public entry. Some of these are masked by an outer re-check, so pin those with the outer
    check switched off.
- **The instrument must not lie.** For any tool that does remote control, inspection, or
  measurement, the failure that costs the user the most is not an error or a timeout — it's a
  **plausible-but-wrong answer** returned with the same confidence as a right one. A backgrounded
  browser tab _answers_ `querySelectorAll(...).length` with `0` (rAF/timers frozen), which reads
  as "broken" when it means "asleep." A command routed by _focus_ looks identical to one routed by
  _your intent_. When a result can be right-looking and wrong, it must carry the caveat that makes
  it interpretable — distinguish "not mounted yet" from "broken," "focus chose this" from "you
  chose this" — and prefer an **attached warning over a bare value**. Two discipline points that
  keep the caveat honest: key it on a signal the subject actually reports (a tab's own
  `visibilitychange`, not a staleness proxy that also fires for an idle-but-healthy subject — a
  false caveat is its own lie); and don't _guess_ the right answer to avoid warning (ranking tabs
  by "origin looks like the cwd project" would pick confidently and wrongly — a warning you can
  justify beats a correction you can't).
  (The consumer-side counterpart is [`model-priors.md`](model-priors.md) #9: an honest caveat is
  worth nothing if a reader who distrusts the tool discards it — which is what happens when a
  component has been annoying lately, and is how a correct diagnosis gets read as noise.)
- **Fixing an instrument invalidates prior greens** (cascade gate 6): every earlier "looked
  fine" was reached with the broken version — budget for the uncovered backlog and re-run
  previously-passing checks rather than treating green history as evidence. The upside is
  symmetric: a shared-instrument improvement propagates findings to every consumer at once
  (lens 9's blast radius pointing the good way).
- **Done when:** the changed behavior has been **driven end-to-end** (see the next section),
  not just unit-tested — and driven in **more than one mode** if it supports more than one.
- **Why gates 7 and 8 exist: reading by rule finds what reading by diff misses.** The first
  two lean plans (`tools/lean-plan.SKILL.md`) read whole libraries and set out to slim them.
  They found more defects than slimming: 13 live in tosijs 1.10.12 and 41 in tosijs-ui 1.19,
  both releases that had passed this review. Most came from one cause: a rule written twice,
  whose copies disagree. Examples: five "is a number" rules giving five answers; four ways of
  resolving "an icon as a string or an element", three of them wrong; a proxy and a path
  engine resolving the same key differently. A diff-scoped review checks the copy that
  changed and never compares it with the others. The next-largest group needed an
  environment CI lacks: a Turkish locale, a time zone west of UTC, blocked storage, Node's
  resolver. Where a defect is one of a family, recommend a guard test over the whole class,
  such as every component connected and disconnected N times, or every form component's
  value, change, disabled and reset. Don't recommend a fix per member.

— seen in: haltija (1.4.0: an https-only server kept `PORT`'s http default and advertised a
port it wasn't listening on; a new warning was emitted before `--port` was parsed, so
`hj --port N` told the user to use `--port`. 1.5.0: a hidden tab and a focus-chosen tab each
returned a confident wrong answer until the result was made to carry a warning — #2/#3); tosijs-schema (1.12.0: an ambiguity refusal added to `validate()` fired inside `anyOf`
branches, `filter`'s re-validation and a builder's own `.validate()`, all of which re-entered
the public `validate`. A builder with a `.meta({ schema })` key rejected valid data. The full
review saw only the lint symptom; the cause was every internal re-entry.)

### 2. Efficiency

Print the suite's wall-clock per release beside the bundle size: fixed sleeps in tests
compound invisibly otherwise (seen in: tosijs-virta 0.5.0, 0.9 s → 6 s, mostly 20 ms
`settle()` sleeps and a real 1 s poll interval waited out in a test).

**Cascade:**

1. **Is the bundle-size delta printed?** (fact — if the build doesn't print it, *that* is the
   finding) Grew → is the growth named in the CHANGELOG? Unexplained growth is a finding;
   explained growth triggers judgement: is it justified?
2. **New runtime dependency?** (fact: `package.json` diff) In a core library → finding, hard
   rule.
3. **Does the diff add work to a hot path?** (fact: identify touched code that runs per-frame,
   per-keystroke, per-row, per-binding) Yes → state the complexity before and after; O(N) on a
   hot path is a finding.
4. **Did build or suite wall-clock grow?** (fact: print the numbers — friction habituates,
   a printed number that grew does not; `development.md` "Laziness with the right sign")
5. **Limits and gates** (releasing.md "Limits move on purpose"). Facts first:
   - **List every number the project CLAIMS** (README, docs, `CLAUDE.md`, package
     description: sizes, timings, counts, "no dependencies") and the gate pinning each.
     A claim with no gate = finding.
   - **Did a limit change in the span?** (grep the diff for ceilings, budgets, floors,
     `toBeLessThan`/`toBeGreaterThan` on a measured value) A RAISE must say why in its
     commit and the CHANGELOG, extend the limit's history, and update every claim citing
     the old number. Missing any = finding.
   - **Was something squeezed to fit?** A message, feature or check shortened or dropped
     in a change that also brought a measured value just under its limit = finding: the
     decision the gate exists to force was dodged.
   - **Headroom**, measured vs limit, for each. Slack well past noise (say >5%) =
     follow-up: ratchet down. Under ~1% = say so in the report, so the next change meets
     a decision rather than a surprise.

Detail:

- Surgical updates, not rebuilds; id-paths for in-place list mutation; bulk-mutate-raw-then
  `touch()`-once for large updates.
- Bundle size: gzip delta printed; **no new runtime dep in a core library**; peers `external`;
  never `sideEffects:false` on an element-registering lib.
- Hot paths: no revalidation in internals (`safety none` interior, validate at the edge);
  high-frequency handlers throttled/debounced; heavy deps lazy-loaded; big work off the main thread.
- **Done when:** bundle-size delta is known and no O(N) regression sits on a hot path.

### 3. DRYness (reuse & simplification)

**DRY finds bugs, not just bytes.** Ask it of the surface and of the implementation: are we
doing the same thing in different ways? Two ways to do one thing in the API are one too many
for a newcomer to learn. Two implementations of one rule are, more often than not, two
answers, and at least one of them is wrong. The lean plans measured this: most of the 54
defects they found were copies that disagreed (correctness gates 7 and 8). — owner (an
ingrained habit, written down)

**Cascade:**

1. **Did the code get net larger?** (fact: `git diff --stat`, source lines only) Yes →
   judgement, triggered: what does the size buy? Could it be smaller without losing function?
2. **Does new code duplicate an existing path?** (fact: search the repo for the same shape —
   helper names, near-identical blocks, a second implementation of one behavior) Yes → unify,
   or record the keep-decision; a structural twin cannot be deferred without one (Tier 3
   rule — every future fix must land twice).
3. **New abstraction with fewer than two real consumers?** (fact: count call sites) Yes →
   premature generalization, flag it.
4. **Does an existing copy-pair show drift?** (fact: diff the twins) Drift is a correctness
   bug wearing two addresses — report both copies. Two implementations of one thing are
   either identical (merging is free) or at least one is incomplete, and often **neither is
   right**: each guards an edge case the other misses, or carries an optimisation (fast path,
   cache, early exit) the other lacks. So the finding is not "which copy wins" but a per-copy
   list of what each has that the others don't, and the merge is the **union**: every guard,
   and the better optimisation (or both, if they don't conflict). An optimisation can depend
   on a guard elsewhere (a cache that's only safe because something invalidates it); carry
   the two over together or neither.
5. **Is the merge a router in disguise?** (fact: does the shared helper take a mode flag or
   the caller's identity and branch into per-caller bodies?) Then the copies are still there,
   behind an `if`, and the dedupe bought nothing. Parameterising on *data* (the type of a
   value) is fine; parameterising on *who is calling* is the smell. A real difference between
   copies means they weren't the same thing; leave them apart and say so.

Detail:

- Duplicated non-trivial logic that should be one shared helper; reuse what the stack already
  provides (`dom.ts`, `throttle`/`debounce`, bindings, `StyleSheet()`/`vars` — never raw CSS
  strings) instead of reimplementing.
- New code that re-solves a solved problem, or a copy-paste that drifted.
- Over-abstraction is also a smell — DRY, not premature generalization (the design-time
  version of this rule is [cross-project.md "Adopters before abstraction"](cross-project.md#adopters-before-abstraction)).
- **Don't grade a dedupe by bytes saved.** gzip makes nearby repeats almost free, so a size
  argument dismisses exactly the copies that are cheapest to merge. The win is one place to
  fix things, plus whatever the diff of the copies turns up.
- Seen in: tosijs 1.10.x dedupe pass (2026-10-29). Lining up share.ts/sync.ts raised #3544;
  `_resolveInitAttributes`' two branches had each received a different inheritance fix,
  separately and in turn; the attribute setters' caches differed in a way that is only
  safe to merge together with the observation that invalidates them. Rule from the owner
  (provisional, per CONTRIBUTING.md): "deduplication is always a win if you're not
  building routers in disguise."
- **Done when:** no copy-pasted logic remains and every new helper earns its place.

### 3b. A claim about what something LOOKS like requires looking at it

If a change alters rendering — CSS, layout metadata, a template, a component's shadow DOM —
then "the panel went from 704px to full window width" and "the heading no longer collides with
the tagline" are **measurements**, and a review that repeats them without opening a browser is
laundering the author's assertion into a verified finding.

Seen in `tosijs-product` v0.6.5..9b98544: the release's largest surface-area change was visual —
six inline `<style>` blocks rewritten, a new page-layout mode adopted across every demo page —
and no lens loaded the page. The repo already prescribes a browser agent for exactly this, in
its own `CLAUDE.md`.

**The rule:** a visual claim is backed by a browser session in the review, or by a person's
answer to a test checklist item
([`testing.md`](testing.md#hand-features-and-fixes-to-a-person-as-a-test-checklist-then-wait-on-it)),
or it is labelled **unverified** in the report and goes on the release checklist. Any of
these is acceptable; silently inheriting the author's description is not. Feel, touch and
real-device claims can only be backed by a person, so post those items rather than labelling
them unverified by default. Two traps worth knowing when you do look, both of which produce
plausible-but-wrong results rather than errors:

- A **backgrounded tab has `requestAnimationFrame` stopped**. Frameworks that render on a frame
  (tosijs among them) never finish, so element geometry reads as pre-layout. Fronting the tab is
  **not** sufficient to clear this, and neither is a green `hj doctor` — probe rAF directly
  before believing a number; [`testing.md`](testing.md#live-browser-testing-with-haltija) has
  the one-liner and why the two cheap checks lie.
- Some agent "screenshots" are **schematic reconstructions, not pixel captures**. Fine for
  structure, useless for judging whether something looks right. Check which you are getting.

— seen in: tosijs-product, snowfox-app

### 4. Documentation accuracy & up-to-dateness

**Cascade:**

0. **Naive read first** (owner, from a tjs-lang documentation review). Before opening any
   source or running any example, read each changed doc as a newcomer who has only that
   document: what is this, who is it for, is it in the order you'd need it, are there
   undefined terms, missing steps, contradictions? **Only if it works as a standalone
   document** do the deeper gates below. A deep pass anchored in the details missed
   problems a naive reading would have caught instantly, and verifying the examples of a
   document nobody can follow is wasted work. — seen in: tjs-lang
1. **Do generated docs regenerate clean?** (mechanical: build, then `git diff --exit-code`)
2. **Did the public surface change?** (fact: export/`.d.ts` diff) For each new surface:
   **named in at least one consumer-facing doc?** (fact) **Reachable from the error or warning
   a user hits when they have the problem it solves?** (fact: read that error path)
3. **Did a documented GUARANTEE change?** (fact) Yes → **grep the OLD wording** across the
   canonical reference, `CLAUDE.md`/`AGENTS.md` and the emitted `.d.ts`.
   **Numbers too:** every size, timing or count a doc states, against today's
   measurement. A stale number is a wrong claim however small the drift (releasing.md
   "Limits move on purpose").
4. **CHANGELOG entry for this version?** (Tier 0 answers this — trust its output)
5. **Is any fix security-relevant?** Yes → does the entry **name the affected shipped
   versions**? (fact)
6. **Anything deprecated?** Yes → warns once and names its replacement? (fact)
7. **Is what ships intact?** (mechanical: pack the tarball; README, `llms.txt` and the docs
   they link are in it, and their links resolve there)
8. **Was every example this release touched executed** without error or warning? (fact:
   name the lane that runs it, or say none does)
9. **Anything removed or renamed?** Yes → grep docs, examples and editor completions for the
   old spelling. Is there a guard against it coming back?
10. **Do the surfaces agree?** README, `llms.txt`, `package.json` metadata and the site name
    the same URLs and version; a breaking change is named in the index a reader sees first.
11. **Any prose claim a reader will act on** (security, data loss)? → pinned by a test?
12. **Any new input** (option, attribute, directive, flag)? → is a misplaced or misspelled
    one reported, or silently ignored?

Detail:

- **Regenerate and diff-check generated docs**: `bun run build` (or the doc generator) then
  `git diff --exit-code` over `docs/`, `llms.txt`, `version.ts`, `examples.md`, `API.md` — a
  dirty tree means shipped docs are stale.
- Inline `/*# … */` doc-comments match the changed public API; live-example fences still valid
  (only `html`/`css`/`js`/`test` execute — a stray ` ```js ` for a non-runnable snippet runs).
- `CHANGELOG.md` has an entry for this version; README / `CLAUDE.md` / `AGENTS.md` reflect the
  change; if a **durable cross-project practice** changed, update the shared KB (and grep the
  cross-cutting docs for parallel mentions — see `../CONTRIBUTING.md`).
- **The agent entry doc is a doc surface, and the one agents read first.** A "make the docs
  true" sweep that fixes README but not `CLAUDE.md`/`AGENTS.md` leaves every agent session
  starting from a false picture. Update the entry doc in the same commit as the sweep, or pin
  it with a drift test: it names every `package.json` script, and it holds no scaffold-era
  status ("Nothing is built", "No code … yet") once `package.json` exists. That test is
  mechanical, so it belongs in Tier 0 (`release-doctor`) rather than a lens prompt. — seen in:
  dramatis3d (three lenses found `CLAUDE.md` still saying "Nothing is built here yet" after a
  docs pass fixed README; review write-back for 14b948a..191c83d)
- **Code without a doc sweep is the mirror of `release-check`'s markdown-only diff**, and
  nothing gates it. Grep the **old** wording, not the new: you already know the new sentence,
  so searching for it finds your own edit, while the stale promise is phrased the way it was
  before you touched it — reconstruct that phrase deliberately. **JSDoc is a doc surface**: it
  survives into the emitted `.d.ts` and is what an adopter reads on editor hover. — seen in:
  tosijs-ui 1.14.0, three instances in one release (F3, F4, F11), each spanning three files.
- **Security-relevant fixes name the affected shipped versions** (releasing.md step 2) — "was
  fail-open" without "in ≤ X.Y.Z" leaves consumers unable to tell if they're exposed. — seen
  in: tosijs-schema (v1.5.0 review passed this checklist while missing exactly that).
- Deprecations warn once and name their replacement.
- **Discoverability, not just accuracy.** For every new public surface — endpoint, CLI command, env
  var, config file, flag, warning string — name the consumer-facing doc it appears in, and check
  that the error or warning a user hits _when they have the problem it solves_ actually names it.
  Regenerating clean proves the docs match the code; it proves nothing about whether the feature
  exists to a reader. Evidence: at haltija v1.11.3 the headline feature `.haltija.json` /
  `HALTIJA_ORIGINS` appeared in **no** consumer-facing surface (absent from README, DOCS.md,
  llms.txt, API.md, CLAUDE.md and both `--help`s; `plugins/` was not in `files`, so the agent skill
  was unreachable on npm), and the warning that fires on exactly that problem offered only
  `--window <id>`. The two diagnostics the skill names as the first response to "wrong page" both
  `return`ed before reaching the code that would have mentioned it. 24 `HALTIJA_*` vars existed;
  CLAUDE.md documented 11. The bullet above ("README / CLAUDE.md / AGENTS.md reflect the change")
  would have passed here — it is too narrow, and its Done-when is accuracy-only. Copyable mechanism:
  a CONCEPTS table asserting each named concept appears in each consumer-facing doc
  (haltija's `src/docs-coverage.test.ts`). — seen in: haltija (at least the fifth recurrence)
- **Check what was published, not the checkout.** A link test that passes against the repo
  proves nothing about the tarball or the deployed site. — seen in: tjs-lang (an `llms.txt`
  with 29 of 43 links dead in the tarball while its repo link test passed)
- **"The examples work" means they were executed.** Parsed or rendered is not run. — seen
  in: tosijs-3d 0.8.0 (three dead callbacks shipped in examples that rendered), tosijs-ui
  (the runner visits only pages with tests)
- **Deleting is half the job; the guard is the other half.** Removed syntax returns through
  examples and editor completions. — seen in: tjs-lang 0.14.0 (a deprecated prefix still
  taught in 8 places across 6 docs after removal)
- **Running examples does not check prose.** A sentence someone will act on gets a pinned
  test. — seen in: tosijs 1.10.2 (a security note recommending a remedy that failed in all
  three cases it listed, on a page whose examples ran green)
- **Accepted and ignored is the costliest docs gap.** Say what happens when an input is
  misspelled or misplaced. — seen in: tosijs-ui (a metadata directive ignored inside a doc
  block; function props stringified to attributes), service-compris (a token scope that
  denied with an opaque 404)
- **A drift finding ends as a check**, not only a fix; report hand-written reference you
  could not check against types as unverified.
- **Shipped templates are shipped prose.** A scaffolder's generated README, a starter's
  comments, a `create` command's output: read them whenever a behaviour they describe
  changes, even when the template file is outside the diff. A lens that reads only the
  diff walks past them. — seen in: tosijs (v1.10.15..3bcc4ed5: 1.11.0 changed what the
  agent surface maps, and `bunx tosijs create`'s README kept teaching the old model to
  every new project; its guard test banned only the wording from two models back)
- **When a scope rule changes, grep for its vocabulary**, not only its name: the words a
  doc uses to state the old rule ("absent", "withheld", "never appears", "scopes the
  map"). A headline still saying "undeclared state is absent" survived a rewrite that made
  rendered undeclared state visible. — seen in: tosijs (v1.10.15..3bcc4ed5)
- **Not in this lens:** navigation, the four audiences, books, references out and deletion
  across the whole site. Those need a whole-docs pass, not a release diff (open RFC).
- **Done when:** docs regenerate clean, the public-API surface is documented, every new surface
  is reachable from a doc a consumer actually reads, AND the published artifact was checked.

### 5. Test coverage

**Cascade:**

1. **Was the suite run and the output read?** (mechanical — reviewing coverage without
   running it is guessing)
2. **Any failing or skipped test?** (fact) Each one is in scope — hard rule, no dismissals
   ("pre-existing", "flaky", "not mine" are all findings, not exemptions).
3. **For each bug fix in the diff: does a failing-first regression test exist?** (fact — and
   where feasible, verify it fails against the pre-fix code)
4. **For each NEW test or check: has it been seen red?** (fact: recorded red run,
   `releasing.md`) A check nobody has seen fail is not a check.
5. **Any skip-guard or early-return that can never un-skip?** (fact: read the guard) Green ≠
   ran.
6. **Does each guard for a consumer-facing promise reach it the way a consumer does?** (fact:
   read its imports) A guard that imports the INTERNAL module can see what no consumer can.
   And where the published artifact is built per-entry, source is not the artifact — assert
   against the built output, in the runtime a consumer uses (a Bun test resolving a `bun`
   export condition re-tests source).
7. **Does each guard for an invariant sweep EVERY producer (or consumer) of the guarded thing,
   failing by name when a new one appears?** (fact: enumerate them) A guard over one of two
   producers passes while the other breaks the invariant, and a hand-listed set is missed by
   the next addition exactly as the first was. Carry an apparatus check so the sweep cannot
   pass by finding nothing.

   _Both from one review (tjs-lang v0.13.13..fd2ea35):_ every blocker and major was invisible to a green suite for
   one of these two reasons. A brand the CHANGELOG told consumers to import was exported from
   nowhere, and its guard imported `../types/Type`. An AST version gate lived behind one of
   three doors; a version stamp lived in one of two producers. A test pinned the stamp against
   `transpile()` only — and even its assertion was the wrong one, since an absent field read
   back as the legacy default, which equalled the current version. Each fix was a sweep that
   fails by name, and **two of the sweeps immediately found something the review had not.**

Detail:

- **Run the suite and read the output** — reviewing coverage without running it is guessing.
- **Every failing or skipped test is in scope — never dismiss one as "pre-existing," "flaky,"
  or "not caused by this change."** A change easily slips out of context and causes a
  downstream failure that then gets waved away as someone else's. Fix it if easy; if not,
  flag it (failing test + suspected cause) and **still schedule the fix** in `TODO.md` — lower
  priority is fine, dropping it is not.
- New behavior has tests; every bug fix ships a **failing-first regression test**.
- Right tier: pure logic extracted and unit-tested; DOM via Happy DOM with `await updates()`;
  integration/E2E actually starts its target; type-level tests (`*.types.ts` / `*.typecheck.ts`) under `tsc`, gated in `prepublishOnly`.
- Security-critical code (VM/runtime, capability registry, RBAC) held to its high coverage bar.
- No skip-guarded tests passing vacuously (green ≠ ran); no Bun-only imports leaked into Playwright.
- **Done when:** changed lines are covered, criticals hit target, and the suite is green — verified
  by RUNNING it. Do not infer this from a clean build: whether `bun run build` runs the tests is
  per-repo (true in tosijs, false in tosijs-ui and haltija — see `testing.md`), and this Done-when
  previously asserted it as universal, in the one place a reviewer would rely on it.

### 6. Developer experience (DX)

**Cascade** (this lens is the worked example of the cascade form — owner, 2026-09):

1. **Did public APIs change?** (fact: diff the exported surface / built `.d.ts`) No → skip to
   step 8; the rest of the lens cannot fire.
2. For each changed symbol: **additive or breaking?** (fact, per symbol)
3. **Is every new API documented?** (fact — and per lens 4, reachable, not just present)
4. **Is any API deprecated?** Yes → warns once, names the replacement, migration explained
   **and reachable from the installed artifact**? (facts)
5. **Is the API surface bigger?** (fact: count exported symbols before/after) Yes → judgement,
   triggered: is the growth justified? **Could the surface be smaller without losing
   functionality?**
6. **Are new names consistent with the existing API's style?** (judgement scoped to the new
   names: check each against the existing conventions — `handle<Event>`, established
   vocabulary) **Are any words used in inconsistent or confusing ways** relative to what the
   API already means by them? (same scope: a word that means two things across the surface is
   a finding) **This judgement can be measured:** for new or renamed names, run cold-read and
   reach probes on fresh agents ([`grokkability.md`](grokkability.md)). A handful of small
   agents per name is cheap, and a name most of them misread is a finding with evidence.
7. **Breaking?** → the four hard conditions below (justified beyond what a deprecation could
   buy · version reflects it · CHANGELOG names exactly what broke · migration notes reachable
   from the artifact). Each is a fact; any missing one is a finding.
8. **Any new log/console output?** (fact: grep the diff) For each line: does it change what a
   reader would DO? No → spam, finding (detail below).

Detail:

- API ergonomics: emitted types are accurate (no required→optional `.d.ts` drift), inference is
  good, and no re-introduced footgun (`on<Event>`, `value`-as-attribute, boolean-defaulting-true).
- Error messages are actionable; assignment-strictness / monadic errors used where apt.
- **Output is signal, not narration — flag log/console spam.** Breadcrumb / happy-path logs
  (`entering handler`, `processing item`, `reached here`), leftover debug output, and repeated or
  unaddressed deprecation / retry warnings in the diff. The test for a line: _does it change what
  a reader would DO?_ If not, it's spam — cut it (keep receipts for destructive/rare actions).
  Worth raising even though it reads as cosmetic: **spam is almost always a symptom** — a debug
  log left from a bug hunt, a deprecation nobody fixed, retry noise from a flaky dependency — so
  complaining about it in review drives the _underlying cause_ to be fixed. And output is the real
  UI you debug through: noise trains the team to stop reading it, so the one real line scrolls past
  unseen (the cry-wolf failure, worn in daily). — seen in: legacy-codebase triage (spam reduction
  as the first move, because it doubles as recon)
- Conventions honored: `handle<Event>` callbacks; deprecations keep old names working + warn once.
- **Breaking changes are justified, documented, and migratable.** If this release removes or
  changes public API, all four must hold: (1) the break **buys something a deprecation
  couldn't** — an _incidental_ break, made because the old API was in the way of a refactor, is
  the kind consumers resent; (2) the **version** reflects it; (3) there is a **CHANGELOG entry
  naming exactly what broke** — _a release that removes public API with no CHANGELOG entry is a
  trap_; (4) there are **migration notes** telling a consumer precisely what to change,
  before → after, **and reachable from the artifact they installed** — a `Migration.md` in
  `docPaths` for the sites, the tarball for a library, wherever `--help` points for a CLI.
  Test it as a consumer with only what they installed: no repo checkout, no site visit.
  Prefer the deprecation path; if you break, say why. See
  [releasing.md](releasing.md#breaking-changes-justify-document-migrate) for the full form, including the check that
  relative links resolve **in the packed artifact** rather than in the repo.
  — seen in: tosijs (`Migration.md`), tosijs-ui (1.7 dropped `<tosi-code>`'s pre-1.7 ACE
  props), tjs-lang (shipped an index with 29 of 43 links 404 inside the tarball)
- **A deprecation alias for a knob that became unconditional silently does nothing** —
  worse than removal. Canonical: [code-quality.md](code-quality.md#tombstones) (error naming
  the replacement + guard test). — seen in: tjs-lang
- The "point an agent at it and it works" test: `CLAUDE.md`/`AGENTS.md` current, gotchas
  written down, and `bun install` → `bun start` / `bun test` / `bun run build` succeed from a
  **fresh clone** (TLS certs, single lockfile).
- **Done when:** a new dev or agent could adopt the change from the docs alone.

### 7. Ecosystem & abstraction health — the tools we depend on, _and the ones that depend on us_

This lens runs in **two directions, and both halves are mandatory.** Agents reliably do the
outgoing half and skip the incoming half — **do not.** Run 7a and 7b as separate passes and
report both.

**Cascade:**

1. **Does the diff contain a workaround, pin, defensive unwrap, or hand-rolled copy of
   something an upstream should provide?** (fact: hunt per 7a) Each one → name the upstream
   and the missing seam; the disposition is *file it with the owner*, never a silent workaround.
2. **Enumerate open incoming asks** (mechanical: the repo's board if enrolled, else `gh issue list`). **Does every one have a
   disposition?** (fact: fixed-by-this-release / still-open / stale)
3. **Cross-check every 7a workaround against the incoming list** (fact: is there already an
   issue for it? a loosened test routing around our own open bug is the signature failure).
4. **Is the release breaking or tightening?** Yes → **measure the consumer footprint** (fact:
   download stats + dependents + owner knowledge) and grade severity against the measured
   base, both directions.

#### 7a. Outgoing — are we paying for someone else's missing seam?

Look up and out. Lens 6 asks "is the DX we **provide** good?" — this asks "is the DX we
**consume** good, and is this code quietly paying for it being bad?"

- **Is work happening in the wrong layer?** Boilerplate or workarounds that exist here only
  because an upstream tool (tosijs, tosijs-ui, tjs-lang, tosijs-schema, the site builder,
  haltija) lacks a seam. If several consumers each hand-roll the same thing, that is **one
  missing library affordance, not N local problems** — fix it upstream.
- **Nascent anti-patterns.** A clever workaround that's one copy-paste away from becoming
  convention; a pattern spreading because the right way is too hard; code fighting the
  observant model (reaching for a re-render because a binding was awkward to express).
- **Compensating complexity.** Defensive unwrapping, sanitizing inputs the upstream should
  have handled, indirection that exists to route around a limitation, a version pin that
  dodges a bug instead of fixing it.
- **Normalized friction.** Loop steps we've stopped noticing because we're used to them:
  manual regeneration, port collisions, cert setup, two lockfiles, a script renamed to dodge
  a builtin. Familiarity is not the same as fine.
- **Action — file, don't fix.** You do **not** go edit the owning repo (see
  [`cross-project.md`](cross-project.md) "The channel"). File it with the **owning project**:
  a task on its board if it is enrolled, otherwise an issue on its GitHub (mirrored in this
  repo's `UPSTREAM.md` with the URL). An index entry with nothing filed is a complaint nobody
  will ever read. Silently
  working around the gap is exactly the failure this half exists to catch.
- **Done when:** every workaround in the diff is either justified or **filed with its owner**.

#### 7b. Incoming — what have our consumers filed against _us_?

**Enumerate, don't glance.** This half is not a footnote; it is half the lens. On the board,
incoming asks are tasks in this project (`virta list "project:<this-repo>"`, after `virta
project onboard` imports new GitHub issues). Not on the board:

```bash
gh issue list -R tonioloewald/<this-repo> --state open
```

- **Give every open issue a disposition.** For each one, say which: **fixed by this release**
  (→ close it naming the version, _and put it in the release notes_), **still open** (→ say so),
  or **stale** (→ close it). An issue this release silently closes can **reframe what the
  release is** — e.g. a CodeMirror migration that also happens to unblock a downstream port is
  not a CodeMirror migration, and the notes should say so.
- **Cross-check every workaround from 7a against the issue list.** _Is there already an issue
  for this?_ **A test loosened, or complexity added, to route around a bug we filed against
  ourselves is the signature failure of this half** — 7a will flag the _shape_ of it and not
  connect it to the open issue unless you deliberately do.
- **Measure the consumer footprint on a breaking or tightening change** (cascade gate 4):
  `curl -s https://api.npmjs.org/downloads/point/last-month/<pkg>` + GitHub dependents +
  owner knowledge of private consumers. The numbers calibrate severity **both ways** — a
  quietly-grown footprint makes a casual break a real finding; a measured-zero base makes a
  breakage finding bookkeeping, not a blocker (releasing.md "Responsibility scales with the
  MEASURED user base"). — seen in: tosijs-schema (breaking-in-a-minor twice; the assumption
  held, but nothing was checking it).
- **Done when:** every open incoming issue has a stated disposition, every workaround found
  in 7a has been checked against the issue list, and a breaking release has looked at who
  actually consumes the package.

— seen in: tosijs-ui 1.7 review (which found #10 was closed _by_ the release, #5/#7 fixed long
ago and left open, and a loosened `title` assertion routing around our own open #6)

### 8. Practices & process self-review — are _we_ still right?

Evidence for the outcome review's proposal 2 (structure transmits, prose does not): a
re-review trigger stated in a report's closing sentence did not fire — seen in: tosijs-virta
0.5.0 (`4ab9cfb..cb074ed`; "sooner if the SyncLog adapter lands", the adapter landed, 53
commits went unreviewed until the next scheduled pass). Write triggers as `TODO.md`
checkboxes with their condition (in a board repo, tasks tagged `area:release`); the doctor's `review freshness` WARN is the backstop.
Transcription after a review names all three destinations (`TODO.md`, `UPSTREAM.md`, the
practices repo), and a practices-routed item is ticked only by a practices commit hash.

The review reviews itself. Practices are living documents, and a release is when they get
tested against reality.

**Cascade:**

1. **Did the practices move under this project?** (fact:
   `git -C <practices-checkout> log --since=<last release>`) Each change touching this
   project → dispositioned: adopted / already compliant / deliberately diverging (recorded).
2. **Does a prior lens-8 write-back exist?** (fact: reviews/, TODO) → does it name its commit
   range, and has anything landed after it? (facts) Stale claim → finding.
3. **Did this release contradict or vindicate a documented practice?** (judgement, triggered
   by an observed divergence between what the practice says and what actually happened —
   name the practice and the observation)
4. **Did the process hold?** Read the AARs accumulated since the last pass (releasing.md
   step 10) — this lens is where their analysis happens. Deterministic sub-triggers: a
   blocker→fix→blocker cycle recorded (→ run the two why-questions from "Lenses are
   cascades"); recurring friction lines (→ a tooling opportunity); a lens returning zero
   findings twice running (→ dead weight or nobody looked — say which); a check that fired
   but has never been seen red (→ recorded-red-run debt).

- Did this release **contradict, outdate, or vindicate** a documented practice? A practice
  that didn't match reality is a **bug in the knowledge base** — fix it (with attribution),
  don't route around it.
- What did we learn that **would have saved time if it had been written down**? Add it.
- Did the **process** hold? Did a lens miss something that bit us; is a lens dead weight; did
  the gate work? Adjust the lenses and criteria — including this list.
- Are this project's own `CLAUDE.md` / `AGENTS.md` still accurate after the change?
- **Run the read direction too.** The bullets above ask whether this release outdated the
  practices; also ask whether **the practices moved under this project**:
  `git -C <practices-checkout> log --oneline --since=<last release date>` (pull the checkout
  first), and disposition each change that touches how this project works — *adopted*,
  *already compliant*, or *deliberately diverging* (→ record under "Known divergences" in
  `00-stack.md`). The last release date is a marker that already exists, so staleness is
  checkable without new bookkeeping — the commit-range rule below, pointed the other way.
- **Done when:** the shared practices are updated, or explicitly confirmed still correct, and
  any process gap is filed — **and the write-back NAMES THE COMMIT RANGE it covers**
  (`<base>..<sha>`), where `<sha>` is the reviewed repo's HEAD at the time of writing. If
  anything lands after it, the write-back is stale: re-run lens 8 or amend it, and say
  which. Without the range, staleness is something a person has to *notice* rather than
  something that can be *checked* — and it is not noticed. Observed twice in one cycle:
  a write-back landed at 11:46 and the repo landed "clears both blockers from the re-review"
  at 14:14, while `TODO.md` carried a checked `[x] Lens-8 write-back complete` describing a
  state that had stopped being true two and a half hours earlier. The first review of that
  cycle proposed exactly this amendment; the round that was supposed to apply it added a
  different paragraph instead, and the failure recurred within 48 hours. — seen in: tjs-lang
  (0.13.0)
  The write-back must postdate the LAST blocker-remediation wave
  (each wave can supersede earlier lessons — tosijs-schema v1.5.0's wave-2 denylist lesson was
  itself the wave-4 defect). And check push state: if the practices checkout is ahead of
  origin (pushes being human-gated), name the pending push on the release checklist and report
  it as part of this lens — the hosted KB is what every AGENTS.md cites as authority. — seen
  in: tosijs-schema (v1.5.0 review, KB 4 commits ahead at wave 5).

### 9. Blast radius — what does this change PROPAGATE outside the repo, cost _or_ benefit?

**Cascade:**

1. **Does the diff write, spawn, bind, kill, or delete anything outside the repo?** (fact:
   grep for `homedir`, `~/`, `/usr/local`, `.local/bin`, `XDG_`, `process.kill`, `spawn`,
   `listen`, out-of-repo `writeFileSync`, deletion paths) No → the harm half closes in one
   line; do not manufacture findings.
2. Yes → **enumerate the footprint** (fact) and put each item through the six done-right
   criteria below — most are facts (predicate stated? self-terminating? receipt written?
   opt-out documented?).
3. **Does the test suite touch any of it?** (fact — check even when the diff doesn't touch
   tests; a spawned process re-reads the real `$HOME`)
4. Benefit half, triggered: **does the diff fix a bug, work around a dependency, or copy a
   policy?** Each → captured or leaked? (judgement, triggered: was the fix made where every
   consumer benefits? is the workaround filed upstream? does the copy sever propagation?)

Lenses 1–6 review the code. This one reviews the **footprint**: everything the change writes,
spawns, binds, or kills that outlives the process and is shared with software we don't own.
That state has no test suite, no code review, and no rollback — and it is where a tool stops
being wrong _in its own repo_ and starts being wrong _on the user's machine_.

**Blast radius has a sign, and the amplitude multiplies whichever sign it has.** A change with
wide reach is not automatically bad — reach _is_ leverage. A bug in a widely-used library is
catastrophic for the exact same reason an improvement in it is enormously valuable: the
amplitude is large either way. So this lens runs in **two directions** (like lens 7):

- **Positive blast radius — harm that propagates.** The default worry, and the rest of this
  lens: state mutated outside the repo, processes touched, the machine changed. Interrogate it
  with the checklist below.
- **Negative blast radius — benefit that propagates.** _This is what a library is for:_ do a
  thing well in one place and every consumer gets it for free on the next update. Ask whether
  the change **captured** that leverage or **leaked** it. A local fix to a general problem is a
  leak — the next consumer re-hits it. **Duplication is a leak too, and worse than untidy: it
  severs the propagation path.** When the same logic lives in two places, a fix reaches only
  one; if the _tested_ copy is the one that doesn't ship, improvements propagate to _nobody_.
  That is the real cost DRY (lens 3) is guarding — not repetition, but the loss of the very
  propagation that justifies having a shared thing. Also weigh **propagation cost**: a benefit
  consumers get by merely updating is true negative blast radius; one that demands every
  consumer change their code (a breaking change, a migration) is leverage with friction — ask
  whether it could have been delivered without the friction.

— seen in: haltija (1.4.0 fixed "ask, don't infer" once, in extracted tested modules → correct
everywhere; but the cwd-routing rule duplicated into `bin/hj.mjs` is a live leak — the tested
copy in `src/sessions.ts` ships to no one)

**A tool you RUN can heal what it touches — negative blast radius you GENERATE, not just
propagate.** A library's negative blast radius is passive: fix it once, consumers get it on
update. A build / dev-server / review tool has an active form, and it is the higher aspiration:
every run _encounters_ the rest of the stack — the bundler, the framework, the machine, other
projects' processes — and each encounter can leave that thing better than it found it. **The goal
is that using the tool makes the whole system less fragile.** Two moves turn an encounter into
that:

- **Surface and route; don't absorb.** When the tool hits a defect in something it doesn't own,
  the reflex is a local workaround — which buries the signal and guarantees the next consumer
  re-hits it. Instead file it upstream and keep the workaround _until the fix ships_, then delete
  it. A worked-around dependency bug is a leak; a filed-and-fixed one is a repair that reaches
  everyone.
- **Feed the lesson back into the shared guard.** When a build or review catches a bug, encode
  the _class_ of it where the tool will re-apply it automatically — a lens prompt, a preflight
  check, a KB entry — so the next run anywhere catches it without anyone remembering to look. A
  one-off catch helps one release; a hardened guard helps every release after, in every project.

— seen in: tosijs-ui 1.7 — running the doc-site build surfaced the `Bun.build` native-arena leak
(oven-sh/bun#34053, filed, fix in flight); adopting the components surfaced the `parts`-proxy
poisoning (tosijs#13 → fixed in 1.6.9, so the bug is now impossible for _every_ tosijs component,
and both our hand-rolls were deleted); and the review that caught `killStrayServer` SIGKILLing
connected clients fed that exact port-to-pid trap into the pre-release-review tool's own
blast-radius lens — so the next review of any project catches it by construction.

**Machine scope is not automatically a smell — and this lens is not a campaign to eliminate it.**
Some problems are _intrinsically_ machine-scoped: "which version of this shared CLI does every
shell on this box run?" cannot be answered by a per-project fix, and a tool that refuses to look
outside its own directory simply leaves that problem unsolved. Acting at machine scope is then a
**feature**, and scoping it down to look tidy is the actual bug. A build that checks the
machine's health rather than only its own is doing more, not overreaching.

So don't ask _"does this touch global state?"_ — ask **"is this done right?"** Done right means:

1. **Scoped to real harm.** Act only on what is actually causing the problem, identified
   positively — never "everything that matches," never "everything older than me."
2. **Ask before you take.** If the thing you want to stop can be _asked_ to stop, ask it. Prefer
   a request over a signal, a version query over a byte-compare. Every place we _inferred_
   (a pid from a port, a version from file size) turned out to be a bug; every place we _asked_
   was correct by construction.
3. **Self-terminating.** Key the rule on the condition that makes something harmful, so it stops
   firing once that condition is gone. A rule keyed on "older than me" never terminates.
4. **Never clobber a deliberate choice.** A symlink, a pinned version, a hand-edited config: a
   human put that there on purpose.
5. **Reversible, with an opt-out** that is documented where the _affected_ person will see it.
6. **Accountable — the one people skip.** Leave a receipt: an append-only log of every
   machine-scope action, with timestamp, version, and **the directory of the project that
   triggered it**, and announce on **stderr** (harnesses swallow stdout). This matters most when
   your tool is a **transitive dependency**: someone runs _another_ project's test script, that
   spawns you, and you touch their machine — and they have never heard of you, never read your
   README, and never ran your `--help`. There must always be an answer to _"what did this thing
   do to my machine, and which project caused it?"_ Unaccountable global action is the thing to
   forbid; global action is not.

— seen in: haltija (1.4.0 installs a shared `hj` and stops other haltija servers, both machine-scope
by design; `src/machine-log.ts` is the receipt)

**Fast exit:** if the diff writes nothing outside the repo, spawns nothing, binds nothing, kills
nothing, and **deletes nothing**, say so in one line and return no findings. Do not manufacture findings. On a
pure library change this lens is cheap and quiet, and that's correct.

Otherwise, enumerate the footprint and interrogate each item:

- **Global binaries & `PATH`** (`~/.local/bin`, `/usr/local/bin`, shell rc files). One binary,
  every project. If N versions of the tool can each install it, ask _which one wins_ — "last
  process to boot" is a race, not a policy. Never clobber a symlink: it is a deliberate install
  and overwriting it reverts someone's tooling under them.
- **Home-directory & XDG state** (`~/.config/*`, `~/.cache/*`, app dotdirs, registries, lockfiles).
  Does it survive uninstall? Can a stale entry outlive the process that wrote it, and what
  reads it afterwards?
- **Deletion & retention — files the tool removes, not just the ones it writes.** Ask of any
  pruning, expiry, cache-eviction or cleanup path exactly what you ask of killing a process:
  **state the predicate, and does it self-terminate?** _Whose_ files match it, and is the answer
  still right when two versions of the tool, or two projects, share the directory?
  `tmpdir()` reads as "safe, ephemeral" and so lands on nobody's list — but a tool that hands
  those paths back to a user has made them **deliverables**, and a retention policy is then a
  promise about someone else's data. A retention rule is authored and reviewed as a write-path
  nicety, which is why the question never gets asked.
  Watch specifically for: production prune defaults reachable from the **test suite**; a cap
  (`keep: N`) that is a _combined_ total across every instance on the box; an upgrade that
  relocates a directory and prunes the new one while orphaning the old.

— seen in: haltija 1.12.0 — `bun test src/` ran `pruneArtifacts` with production defaults against
the developer's real `<tmpdir>/haltija-screenshots` and deleted their captures older than 24h. The
existing test-suite guidance ("point it at a temp dir") was **already satisfied** by the state that
destroyed the data: the suite's own temp isolation didn't cover a path computed inline in
production code. The reviewer who found it declined to run the suite at all — the correct response
to a test that destroys data, and precisely the wrong position to put a reviewer in.
- **Other processes** — anything spawned, signalled, or killed. **Killing is a policy, not a
  fix: state the predicate.** "Older than me" is almost always the wrong one — it never
  terminates, and two peers on adjacent versions will kill each other forever. Key the rule on
  _what makes the other process harmful_ (a version below the release that fixed the harm), so
  it self-terminates once the harmful population is gone. And when it can't act, it must
  **complain rather than fail silently** — an unfixed hazard the user doesn't know about is
  worse than a loud one.
  - **An executable name is never an identity.** Before signalling, match the **command
    line** (`ps -p PID -o command=`) against the entry points your package ships — not
    `ps -o comm=` against `bun|node|deno`, which names an ecosystem and matches a consumer's
    Vite or `node server.js`. Strictness is free: over-matching kills somebody else's work,
    under-matching prints "choose another port."
  - **The code that signals refuses `process.pid`.** A listener enumeration may honestly
    report the caller; the thing that acts on the list must not. Without that filter, the
    new tests SIGTERMed their own runner mid-suite, with no summary.
  — seen in: tjs-lang (`tjs-playground --port 3000 --force` killed a plain `node` server as
  "ours"; fixed `6596ae3`), tosijs-ui (`dev-server.ts`, same `comm=` match), haltija
  (`port-pid.ts`, the one that matched the command line)
- **Ports and sockets.** A well-known default port is shared state; squatting or reclaiming it
  affects whoever else wanted it.
- **THE TEST SUITE'S OWN FOOTPRINT.** Ask explicitly: _does running the tests write to any of
  the above?_ A spawned process re-reads the real config path — an in-process `dir` option or
  DI seam does **not** contain it. This is the sharpest edge on this lens: it silently corrupts
  the developer's own environment, so it presents as "my tools got weird," never as a red test.
  Every path a test can write to must be redirectable by env var, and pointed at a temp dir.

Ask of each: **who else can this surprise, and can they undo it?** Prefer additive and
reversible; where you can't, be loud. A change that is correct in-repo and hostile on the
machine has not passed review.

- **Done when:** the footprint is enumerated, each item has an owner and a policy, and the test
  suite provably touches none of it.

— seen in: haltija (1.4.0 installs a shared `hj` into `~/.local/bin`, keeps a registry in
`~/.haltija/`, binds a well-known port, and kills legacy servers; its test suite was silently
registering spawned servers into the developer's _real_ registry, where they out-ranked the
developer's own dev server and hijacked their CLI)

### 10. Rights: is everything we ship ours to ship, and credited?

Assets, icons, fonts, data sets, code copied in and dependencies all come from someone. A
licence that asks nothing (CC0, public domain) is still worth a credit, and the ones that ask
something (CC BY, MIT, ISC, Apache) ask it as a condition. The lens keeps the project's
**acknowledgements page** true: every source named, linked to its original, with its licence,
and a way to reach us for a correction or a takedown.
Our own work's licences are the defaults in [`licensing.md`](licensing.md).

Gates, in order; a "no" closes the lens:

1. **Does the diff bring in anything we did not make?** A new file in an asset folder, a
   new icon or font, a dependency added to `dependencies` or `peerDependencies`, a URL to
   someone else's content, a block of code copied from elsewhere, data converted from
   another source. No: one line, done.
2. **Is its licence recorded where the project records licences?** (an asset pack's
   `metadata.json`, the icon folder's provenance note, a comment above copied code, the
   package's own licence for a dependency). A licence that was not checked before the
   download is a finding, whatever it turns out to be.
3. **Does the licence allow what we do with it?** Redistribution on a CDN, modification,
   commercial use. "Free to download" is not a licence; a paid bundle's files are not ours to
   serve.
4. **Is it on the acknowledgements page,** with the source's own name, a link to the
   original, and the licence? A removed source comes off it too.

- **Done when:** every third-party thing in the diff is recorded, allowed and acknowledged,
  or the finding says which is missing.

— asked by: Tonio (owner), 2026-10-28, with tosijs-3d's acknowledgements page (tosijs-ui
already keeps provenance for its icons)

### 11. Security — the doors, the cost before the meter, and what crosses

Runs in every tier from always-on up. **Scope is the Tier 0 security surface**, never a
reading of the commit subjects; the lens may widen it, not narrow it. Any touched security
subsystem is reviewed at whole-subsystem depth, because holes are latent: a minor bump's
review once found five VM blockers, four of them in the previous shipped release.

The standing questions: who can reach each surface, from where, unauthenticated; is every
gate fail-closed; what can a malicious caller make this do; is the hostile input class
tested, not only the happy path. Then the shapes security blockers actually took:

- **Closed set.** Is each surface (regex doors, budget options, membrane crossings, guest key
  writes, guest-value reads, egress) an enumerated list a test parses, so a new member fails
  a test? **At the second instance of a class, the finding is "enumerate the doors and pin
  the list."** Another patch does not close it: in tjs-lang, patching never converged and a
  list closed every one (`regex-doors`, `budget-funnel`, `membrane-doors`,
  `guest-key-writes`, `egress-doors`). **The test finds the doors by parsing the source, not
  from hand-listed rows**, and requires a stated reason for each one it finds. A hand list
  only pins the doors someone already found: tjs-lang closed own-`__proto__` routes one at a
  time and the next review found another (a custom atom's return, regex named groups). What
  held was `guest-key-writes.test.ts` scanning `src/vm` for every native that creates a key.
- **What an answer discloses.** Does any answer, error or success, name a role or who holds
  one, say which rule refused, reveal whether an account or a thing exists, name a setting, or
  pass on an internal error? Does a privileged caller get a different answer from anyone
  else's? Do an unsigned caller's failures differ from one another? (code-quality.md, "What a
  failure tells the caller".) A remediation of this class sweeps every answer site in the
  handler and file, not the one the finding named. service-compris 0.8.2's fix left a sibling
  catch 25 lines below still passing `e.message` through. At the second instance, the finding
  is the answer-doors test.
- **Cost before the meter.** What runs before any budget, fuel or cap applies, and is it
  linear in attacker-controlled size? Parsers, scanners, memos, regex constants, nesting
  depth. Blocked nine rounds of one release; closed only when the VM admitted ASTs and the
  front ends ran outside it or behind an admission cap. **A decompression or size cap counts
  only if it applies before or during the work.** A cap checked in the output callback of a
  one-shot inflate (fflate `Inflate.push(bytes, true)` inflates everything before `ondata`
  runs) is post-meter: a 700k-character share link cost 2.2 s and about 2 GB RSS before its
  256 KB cap threw. Cap the input length first and feed the decoder in slices; the test is a
  high-ratio bomb whose refusal is cheap, not only one that is refused. — seen in: dramatis3d
  (share links, review write-back for 14b948a..191c83d)
- **Copy at the boundary.** Does a value cross as anything other than a copy built from
  exactly what was read? `structuredClone` copies slots a check never saw; a Proxy lies
  about `length`; a thrown value skips the membrane; a request is admitted as one string
  and forwarded as another. Is any getter, Proxy trap or `toString` reachable from a check?
- **Defaults.** A security-relevant default changed: what does each population of callers
  now get? (`resolveInputs: true` evaluated guest data as code; an `effects: 'pure'`
  default gave an embedder's atoms no membrane, and it shipped.)
- **Execution outside the sandbox.** Is caller-supplied source run anywhere else: transpile,
  type-check, test blocks, a CLI that "checks" a file, docs? An API cleanup re-enabled
  `new Function` once.
- **Dependencies on the path.** A dependency's behaviour on hostile input (a schema library
  coercing a non-string `pattern` into a regex; a minor-range semantics change).
- **Retention.** Does hostile or tenant data outlive the run: memos, caches, evaluators,
  flight recorders, error messages holding received values?
- **The fix is the next door.** Review each remediation for the same class, not only the
  finding it fixed: one run went six rounds, each blocker in the previous round's fix.
- **Guard the key the code USES, not the one it was given.** A key or path guard must run
  on the key after every normalisation the code applies (bracket strip, compound split,
  case fold, decoding), and the test must enumerate every spelling the normaliser accepts.
  tosijs shipped this bypass twice running: 1.10.10's `[=key]` (an id-path spelling of a
  key), then 1.10.11's `__proto__` guard compared the raw prop while the trap stripped
  `[__proto__]` and split `a.map[__proto__]` *after* the check. Put the guard after the
  normaliser, share one forbidden-name predicate, and make the spelling table the test.
  **It then shipped a third time (1.10.13), so two more rules:** (1) *guard the operation,
  not the place the spelling arrives.* The trap's check covered the key the trap read
  itself; a compound path's base and every `.value` were resolved by a second function with
  no read guard, so `a.__proto__.value` returned the prototype. Ask "which function resolves
  a segment?", and guard every one of them, or the one they all call. (2) *Generate the
  spelling table.* A hand-listed table holds the spellings someone thought of, which is why
  it was green all three times; a product of segment spelling × position × parent kind × exit
  found several hundred hand-outs the day it was written. And a read is not harmless
  because it cannot write: it can hand out the object. **Two things the first corpus got
  wrong, found by its own re-review:** it detected a hand-out by identity, so a proxy
  *wrapping* the prototype scored as a refusal and removing one of the guards left it
  green (detect by what the value IS, and mutation-check each guard separately); and it
  reached one branch of the resolver only because of an accident of its fixture (cover each
  branch on purpose). Count the corpus's findings from its own counters, not from the lines
  of a failing diff: two figures in this release's notes were off by one that way.
  — tosijs, covers `v1.10.12..v1.10.13`
- **An inert sink is inert only on an inert element.** "Text is safe" holds for a `<span>`,
  not for `<script>` or `<style>`, whose text is code: setting an empty parser-inserted
  script's `textContent` runs it. When a boundary lists inert targets, the refusal table
  needs an element-kind axis as well as an attribute axis. — seen in: tosijs 1.10.11
  (`enableDeclarativeBinding`, review write-back for v1.10.10..58f49499)
- **Shipped holes.** A fixed hole that was in published versions: affected range named,
  deprecated, and advised, or `npm audit` reports zero to everyone on it.
- **The pipeline.** Publish workflows, release scripts and jobs holding `id-token` or
  secrets are security surface: credential isolation, pinned actions, no moving-ref
  checkouts.
- **Quantum exposure.** Data that must stay secret for years (mail, documents, credentials,
  stored user data) can be recorded now and decrypted once a quantum computer breaks the
  key exchange, so ask two things of it. Is the data encrypted with AES-256? AES-128 is the
  weaker choice, and hashes and HMACs are fine. Does any key exchange or key wrapping we do
  or choose use a hybrid with ML-KEM (X25519MLKEM768 in TLS, mlkem768x25519 or sntrup761 in
  SSH), never RSA or elliptic-curve alone? A TLS stack that can't do TLS 1.3 can't offer
  the hybrid at all. **Check what each endpoint negotiates, not what its runtime
  supports:** `openssl s_client -groups X25519MLKEM768 -connect <host>:443` (OpenSSL 3.5+)
  prints `Negotiated TLS1.3 group: X25519MLKEM768`, or fails with a handshake alert when
  the server can't; `ssh -v` prints the `kex: algorithm`. Managed fronts (Firebase Hosting,
  Cloud Run, Google APIs, GitHub Pages) negotiated it in 2026-12; the gap was a server we
  run ourselves from a distro package. Signatures are less urgent: forging one needs the
  quantum computer at the time of the attack, so follow the platforms there. — seen in:
  kith-email (IMAP and SMTP over macOS Secure Transport: TLS 1.2 only, kith-email#3),
  tosijs-encrypt (AES-256 only since 1.1.0), tosijs-platform (the rooms host refused the
  hybrid behind Debian's Caddy 2.6.2 although its Go 1.24 had ML-KEM: Caddy chose its own
  curves until 2.10; board #4821)

Findings about an isolation, capability or auth guarantee are adversarially verified
whatever their severity. The lens records each input class it tried, with the test that
pins it; that is the Security record's evidence. — seen in: tjs-lang 0.13.x–0.14.0 (board
#3529)

### A skipped Tier-0 check is a finding, not a neutral

`release-doctor` prints skips as `⏭️` and says "skips are NOT passes" in its own summary.
Treat each one as an open question with an owner, because the reason a check is skipped is
usually that the thing it checks does not exist — which is the more interesting fact.

Measured in tosijs-styled-editor 0.5.0: `⏭️ typecheck — no typecheck script` had been
printing for three releases. The repo *did* have a `lint` script running exactly
`tsc --noEmit`, so the skip looked like a naming quibble and was ignored each time.
Renaming it and running it as part of the remediation immediately caught a filter written
against a field that does not exist — `c.type === 'deletion'` where the interface declares
`kind: 'insert' | 'delete'` — in code added *during that same remediation*, passing
vacuously and about to ship. The skip was not a naming quibble; it was the reason nobody
ran the typechecker on the way past.

So: for each skip, answer in one line either "this project genuinely has no X" or "this is
missing and here is the issue". Both are cheap. Neither is what a silent `⏭️` gets today.

### Cross-cutting checks — run alongside the nine

Not lenses in their own right so much as questions each lens should ask. All four were
derived from defects that shipped in a real repo, not from a checklist.
— seen in: tjs-lang

**"Where else?" (sibling sites).** The single highest-yield check. A fix lands in one copy
and its structural twin keeps the bug — six instances in one day in tjs-lang, including a
capability membrane where the object branch was fixed in the morning and the array branch
was still executing accessors that afternoon.

> For every behavioural fix in the diff, enumerate the other sites that do the same _kind_
> of thing and say explicitly whether each was checked. "Fixed in X" is not an answer;
> "fixed in X, and Y/Z don't have this shape because…" is.

**Escalate to the precondition.** When a lens returns N findings that share one enabling
condition, **the finding is the condition**, not the N instances.
— seen in: tosijs 1.9.0 (`v1.8.2..5dea259`)

> tosijs patched four `describe()` secret leaks across four review rounds. Every one was
> reachable *only* because `enableAgentInterface()` with no arguments exposed the whole
> registry. Each fix was correct and each round found the next. Closing the default made
> all four unreachable and demoted the redaction machinery from "the boundary" to defence
> in depth. Two MORE addresses of the same invariant surfaced afterwards — the rule's own
> vindication, since the per-site approach had already been tried six times.
>
> The tell that you are patching instances: your fix comment says "and this is the
> durable fix because it cannot drift out of sync." Ask *out of sync with what, in which
> configurations* — one tosijs gate was keyed to the `closed` posture and was perfectly
> durable there while the `manifest` posture leaked everything.

**A guard test whose fixture contains one of the N shapes it guards is VACUOUS.**
— seen in: tosijs 1.9.0, twice, and flagged in its own round-3/4 reviews before recurring

> `expect(describe().wiring).toEqual([])` passed while four records leaked, because the
> fixture held only the element types that were already gated. `expect(json).not.toContain(secret)`
> passes trivially against an empty map. **Every negative assertion needs a positive
> control in the same test** — assert the benign thing IS present, or the guard proves
> nothing about the guard.
>
> Corollary: **an environment-suppressed assertion is a passing test that tests nothing.**
> happy-dom returns zero geometry from `getBoundingClientRect`, and tosijs drops
> zero-area elements — so an entire tier of the agent map was invisible to every test in
> the suite, in a way no real browser reproduces. If a guard depends on geometry, layout,
> or timing, make the environment supply it rather than trusting the green tick.
>
> **The general rule is procedural, not environmental: MUTATION-VERIFY EVERY PIN — run it
> against the code it is meant to fail on, and record that you watched it fail.**
> — seen in: tosijs 1.11.0, in the release that *claimed* this discipline
>
> The environment is only one of the things that can suppress an assertion. A fixture can
> be cleared by a *different clause of the same predicate*: adopting a shared
> `isInteractive` changed seven verdicts, and two of the seven pins passed identically
> against the OLD predicate, because each fixture's evidence sat in a field that the
> unrelated half of the change also neutralised. No environment involved, no green tick to
> distrust — the tests simply asserted something both versions already agreed on.
>
> The CHANGELOG claimed all the changes were "pinned by tests written to fail against the
> previous predicate, and watched doing so." The author *had* run the mutation and *had*
> watched N tests fail — and then reported the count as if it covered the whole set,
> without checking WHICH ones failed. **Watching the suite fail is not watching THIS test
> fail.** Verify per-pin, name the ones that did not discriminate, and fix them before the
> claim ships.

**A guard threaded as a PARAMETER is not a guard until every harvest calls it.**
— seen in: tosijs 1.8.3 → 1.11.0, seven times, for one invariant

> `describeElement(el, withheld?: ContentGuard)` received the guard and asked it in
> exactly two of its harvests. The attribute harvest below — `href`, `placeholder`,
> `title`-as-name, a checkbox's `checked` — ran unguarded, so a reset token in an `href`
> was published in cleartext **beside a `text` on the same record that had been correctly
> withheld.** A response that contradicts itself is the tell.
>
> The `ContentGuard` had been introduced *specifically* as the consolidation that ended
> per-site restatement of this rule. It still reached two of the sites in the function it
> was passed to. **Consolidating a rule into a parameter moves the duplication from the
> logic to the CALL SITES, where it is invisible** — nothing type-checks "did you ask?"
>
> Two durable moves:
> - **Enumerate the addresses in the guard's own docstring**, and treat adding a harvest
>   without adding an address as the defect. A guard that cannot say where it applies is
>   a convention, not a mechanism.
> - **Assert on the secret SUBSTRING in the whole serialized response, never on a named
>   field.** `expect(JSON.stringify(describe())).not.toContain(token)` is inherited
>   automatically by whatever harvest someone adds next; `expect(rec.href).toBeUndefined()`
>   protects exactly one field forever. The suite here had 17 `data-tosi-secret` tests and
>   two token-in-`href` fixtures, and could not have caught this — both anchors were
>   **unwired**, so they passed for a reason unrelated to secrecy.
>
> And check the other direction in the same commit: the fix must ask the **secrecy** arm,
> not a combined secrecy-and-scope guard, or it strips ordinary data (here: the
> destination of every out-of-scope link). Over-redaction is this class's second failure
> mode and it has shipped too — write the over-redaction control test alongside.

**Comment-vs-code.** Prose doesn't execute. A validator commented _"matches declarations at
statement level (not inside strings/comments)"_ did no such thing — the claim was in the
comment, not the code, and a keyword inside a template literal made a legal file
unbuildable.

> Find comments asserting a property — "not inside", "always", "never", "only" — and check
> the code actually has it. A false comment is worse than none: it stops the next reader
> from looking.

**Generated-artifact freshness.** Where build outputs are _committed_, a source fix doesn't
reach users until they're regenerated — and nothing fails meanwhile. A docs bundle taught
nine removed language features in a live playground for days after the source was rewritten.

> For every committed generated artifact, confirm it was regenerated if its sources changed
> in this diff — **and that the sources it bundles were themselves reviewed.** Freshness is
> not correctness: a bundle can be perfectly up to date with a stale input.

**That second clause was added because the first one passed and the bug shipped anyway.**
In the tjs-lang 0.13.0 review, `demo/docs.json` _was_ regenerated and _was_ current with its
sources — and it was still serving a section headed "Death to Semicolons (`TjsStandard`)" in
the live playground, for a directive that had become a hard error. The bundler had faithfully
picked up `PLAN.md`, which nobody had reviewed because it wasn't in the diff.

The general shape: **a freshness check verifies a relationship between two artifacts, and
both can be wrong together.** When the generated thing aggregates content (a docs bundle, a
site index, an llms.txt), enumerate what it aggregates and spot-check the _content_, not just
the timestamp.

Three more from the same review, all in committed artifacts, all silent because nothing
type-checks data and nothing runs a grammar:

- Generated TextMate grammars that **could never match anything** — `\\\\b` in a template
  literal produces a literal backslash. Every rule in both grammars was inert since the day
  they were written. The generator's tests checked the generator, not the grammar. **Drive
  the artifact against the thing it describes**: `new RegExp(rule.match).test(realSource)`.
- A grammar regenerated on every build and **referenced by nothing** — no language
  contribution, no file association. Freshness is meaningless for an artifact nothing loads.
  Ask what consumes it.
- A keyword model derived by subtracting one hand-maintained list from another, encoding the
  **wrong language's** restrictions: 41 of 42 tokens it painted red were legal. Two lists
  that must agree, and no test that they do, is the same defect as two scanners.

**"Prove it".** For each behavioural claim in the diff, ask what test fails if it stops
being true. If nothing does, either add one or move the claim somewhere that doesn't read
as a guarantee. Invariants currently held by _remembering_ are the target — those are the
ones that regress silently.

**"Who else can reach it?" — for an access invariant, list EVERY reader and writer.**
"Where else?" applied to authorization. Before claiming a protected resource is unreachable
"as a class", write down every path that reads or writes it, including the ones that bypass
the rules you just changed: admin-SDK endpoints, signed or token URLs, operator scripts, and
readers of its metadata. Then show the invariant against each one. In one release, three
review rounds each re-proved "private files are out of reach" for the paths in view; an
endpoint using the Admin SDK (which ignores the storage rules) was missed until the list was
made. The class fix was to make the old readers **allowlist** what they may read instead of
denylisting the new thing.

**An early-return success skips every refusal below it.** When a fix adds a fast path
("unchanged", "already done"), check each refusal that follows it: the shortcut ran before an
immutability check, so two different answers came back again. Prefer stating the rule the
responses must obey ("a caller who can't read gets answers independent of the stored content")
and testing that as a property, over ordering checks by hand.

**A live check says which path it exercised, and a 404 needs a positive control.**
- "Verified live" via the function URL is not verification through the CDN. Hosting replaced
  a security header the function set, so the sandbox never reached browsers on the real
  domain; only a check through the site's own URL found it.
- A check that expects 404 passes just as well when the reader looks in the wrong bucket.
  Pair it with a request that must succeed through the same path.
— seen in: tosijs-platform 0.3.0 (`v0.2.1..194957e`; reviews/0.3.0-storage-areas*.md)

### Triage & gate

- Dedupe the union of findings and rank by severity.
- **Unresolved correctness (and security) findings block the release.** Efficiency / DRY / DX /
  coverage findings that are not regressions may be filed to `TODO.md` and scheduled — but say
  so explicitly; a silently-dropped finding reads as "reviewed and fine."
- **File the report FIRST, before acting on any finding.** Copy the harness output to
  **`reviews/<version>-<slug>.md` at the repo ROOT**. A report living at a
  session-scratch path is one cleanup away from gone, and it is the only artifact recording
  what was found and *not* fixed. Observed: a second-round report sat at
  `/private/tmp/.../tasks/*.output` — 892 lines, present by luck — while the durable record
  of fourteen unworked majors was a five-line paraphrase, and the instruction to copy it was
  prose rather than a checkbox, so no open-items sweep would surface it. — seen in:
  tjs-lang (0.13.0)

  **Never reuse a version number an earlier cycle used in the filename.** A version can be
  reviewed, then deflated and shipped as another number, and the number reused later: the
  cycle flag reads `reviews/` by version and mixes the two records. Add a slug that names
  the work (`1.11.0-agent-strip-pre-release.md`). — seen in: tosijs (v1.10.15..3bcc4ed5:
  fourteen `reviews/1.11.0-*.md` from the cycle that shipped as 1.10.2, then a real 1.11.0)

  ⚠️ **NOT `docs/reviews/`,** which this doc used to prescribe. In every
  `tosijs-ui/site` project `docs/` is the **generated site root**: wiped on every build and
  **served publicly**. It destroyed a tosijs-3d 0.7.0 report about ninety seconds after it
  was written, and the alternative outcome was worse — publishing a "Verdict: BLOCK" report
  that named an adopter to the open web. `tjs-lang`, where this practice originated, is the
  one repo where `docs/` happens to be safe, which is exactly why the hazard went unnoticed.
  It may keep `docs/reviews/`, because its `CLAUDE.md` says `docs/` is source; `release-doctor`
  reads both folders.

> **This rule has drifted between copies twice.** It lives in three places — this file,
> `tools/pre-release-review.SKILL.md` (the runnable version this document links, and the one
> every `AGENTS.md` cites), and whatever each machine has installed. A correction landing in
> only one of them is the normal outcome, not the exception, and it recurred within a week
> (tosijs 1.8.0 round-4 M7 caught `tools/` still prescribing the destroyed path). **When you
> change the report path, grep all three.**

  Excluding the directory from the npm tarball (`"!docs/reviews"` in `files`) is still worth
  doing — one repo shipped 258KB of review reports because its `files` allowlist included
  `docs` wholesale — but it addresses PACKAGING, not publication. **Check the path against
  both `files` and the site's `docPaths`/output dir before committing.**
- **Route by lens — these findings do not all belong in the same place:**
  - **Lenses 1–6 and 9** → fix now, or file to this repo's board (`TODO.md` if not enrolled). (Lens 9 findings that
    touch the user's machine — a global binary, a kill policy — are correctness findings for
    triage purposes, not nits: they block.)
  - **Lens 7** → filed with the **owning project** (the channel): its board if enrolled,
    otherwise its GitHub, mirrored in `UPSTREAM.md`. Never a direct edit to the owning repo — see
    [`cross-project.md`](cross-project.md).
  - **Lens 8** → a change to `tosijs-coding-practices` (and grep the cross-cutting docs for
    parallel mentions — see `../CONTRIBUTING.md`). **A direct edit, not an issue.**
    `cross-project.md`'s file-don't-fix rule protects CODE repos and names this one *a
    standing exception*; filing here is a deferral, not a write-back. Observed: a queue at
    8 open / 0 closed, the oldest four weeks, while the same repo took 78 non-merge commits
    in that window — direct edits happen freely; only review write-backs silt up. — seen
    in: tjs-lang (0.13.0)
- **Lenses 7 and 8 rarely block a release** — they compound instead. Treat "no findings" from
  either with suspicion: it usually means nobody looked.
- Record anything durable back into the practice docs so the next release starts ahead.

**A BLOCK is not a followup — it restarts the clock.** When remediation of a BLOCK is itself
release-sized (new modules, changed public behaviour, a diff comparable to or larger than the one
reviewed), the remediation gets its own full pass. The anti-treadmill rule below governs
GO-with-followups, not BLOCK. The test is the size and shape of the fix diff, not the number of
laps. Real case: a BLOCK whose remediation ran to eight commits, ~2000 insertions, five new source
modules, ~60 new tests, and behaviour changes in three endpoints. — seen in: haltija

**…and here is the exit, because "restarts the clock" on its own has none.** Stated without a
termination condition the rule is a treadmill with worse economics than the one below it: each
release-sized remediation earns another full pass, which finds more, which earns another. What
actually happens is that the rule gets skipped — and the skipping is not uniform. **The scrutiny
inverts.** Wave-one code accumulates passes while the newest code, written specifically to satisfy
the reviewer, ships with none. That is exactly backwards: the least-examined code in the release is
the code with the least time in it.

So the exit condition is **not another pass — it is a release candidate.** When remediation is
release-sized and a further full review would only restart the clock, tag an `-rc`, put it in front
of real use, and treat that use as the next reviewer. An RC is an honest stopping state in a way a
skipped review is not: it says "this has not been fully reviewed, and here is how we are finding
out" rather than pretending the pass happened. Cut the final only after the RC has been exercised.

Two guards that make it honest rather than a loophole:

- **The last wave gets a targeted pass before the RC** — the lenses that cover what it touched, over
  its diff only. Not the full nine; enough that the newest code is not the least-read code.
- **Say in the RC's notes what has NOT been reviewed**, by name. "Release candidate" with no
  statement of which parts are unproven is just a version suffix.

— seen in: haltija 1.12.0, where the largest user-visible change (a rewritten schematic renderer,
~6 commits) landed entirely after the last review, and its one real regression — hidden `display:
none` text leaking into the affordance map — was caught by CI, not by any review pass. The RC went
out saying so.

**One review per release; re-review only the delta.** The review runs _once_, against
`vLAST..HEAD`. Fixing its findings produces new diff — and re-running the whole review over that
diff is a treadmill with no fixed point: each fix draws fresh nits, which you fix, which is fresh
diff. Making each pass cheaper just spins the treadmill faster. So: a fix's own correctness is
checked **inline** (you wrote it, you read it), and any _new_ nit it surfaces is the **next**
release's input — filed to `TODO.md`, not fed back into this gate. Re-run a lens only when a
**blocker** fix materially reshaped the subsystem that lens covers, and then only over that fix's
diff. **`GO-with-followups` is a stopping state, not a lap counter:** taking it — file the
non-blockers, tag — _is_ the discipline. Re-reviewing instead of shipping is the anti-pattern this
rule exists to kill, and it is the specific reason a slow review gets abandoned: a gate that never
declares itself done gets skipped entirely, which is strictly worse than a gate that ships with
followups. — seen in: tosijs-product (0.6.x)

— seen in: tosijs, tosijs-ui, tjs-lang (release discipline); tooling: `/code-review`, `/code-review ultra`

## A rewritten doc page leaves its summaries behind

When a doc page is rewritten, grep every other surface that summarises the same
API (README, guides, `llms.txt`) for the claims the rewrite retracted. tosijs
1.10.9 rewrote its Hot Reload page to say the feature was a debugging aid with
a specific reset key; the README, which is both the npm landing page and the
site home, still said "and not just in development!" and gave a different
reset. Every check passed because each page was internally consistent; only a
docs-lens reviewer reading both caught it. Better still, replace the summary
with a sentence and a link, so there is one copy of the facts.
— seen in: tosijs (v1.10.8..b253e5e)

## Verify end-to-end — don't approve on tests + typecheck alone

- **Drive the real flow before you call it done.** Happy-DOM unit tests can't see real
  layout, scroll metrics, `offsetWidth`, `:scope >`, or rAF timing, so a green suite still
  hides runtime breakage. Get agent eyes on the running HTTPS dev page.
  — seen in: tosijs, tosijs-ui, tosijs-3d, tosijs-product, react-tosijs
- **A printed or documented remedy is a testable claim — drive it.** When code or docs tell the
  user "do X to fix this" (an escape-hatch flag, a fallback command, a "use `--window`" hint),
  run X _in the exact shape the message gives it_, in the mode that triggers the message. The
  remedy rots silently: it's the path nobody exercises because it only appears when something's
  already wrong. — seen in: haltija (the `hj --window <id>` escape hatch the docs pointed at was
  itself broken for releases; the fix landed the same release that started printing "use
  `--window`" — a near-miss caught only by driving the printed remedy)
- **Use haltija + the `hj` CLI** to navigate/eval/screenshot the live page (`hj eval` to
  inspect component state, `hj screenshot` to see it), not the Claude-in-Chrome extension.
  Enable per-project with `haltijaDev: true` in the site config (localhost-gated, never
  bundled). Address one server per project by `--name`/`--port` — bare `haltija` grabs the
  default port and its own browser, so tests hit the wrong head.
  — seen in: tosijs-ui, tosijs-3d, kith-email
- A finding you couldn't reproduce on the running page is a question, not a defect.

## What to look for (stack-specific)

The observant-model checklist (observant correctness, `content()` vs `render()`,
`on<Event>` trap, boxed/raw leaks, `value`-never-an-attribute, light-vs-shadow) lives in
**lens 1's cascade + detail above and canonically in
[web-components.md](web-components.md)** — retired here as redundant (2026-09 D8). What is
unique to this list:

- **id-path sanitization:** reject id-path values containing `[`, `]`, `/`, or spaces —
  they break path parsing and corrupt bindings. Sanitize with
  `str.replace(/[\[\]\/\s]/g, '_')`. — seen in: kith-email
- **TJS boundaries:** validation at public edges, not smeared through hot paths; throws
  converted to monadic errors where that's the module's contract.
- **No accidental reformatting** of `.prettierignore`'d or unrelated files — notably
  `src/xin-types.ts` (hand-curated layout). Generated `dist/`/`docs/` diffs are expected on
  a build; don't revert or hand-edit them.

## Feed rough edges upstream, don't work around them silently

- When you hit a sharp edge in an in-house dependency (tosijs / tosijs-ui / tosijs-schema),
  **file it with that project** instead of quietly coding around it — a task on its board,
  or an issue on its GitHub if it isn't enrolled; that is the channel. On the board,
  `virta list "from:<your-repo>"` is your index. For GitHub-filed asks, mirror them in an
  **`UPSTREAM.md`** at your repo root: newest at top, each entry
  `Context` + concrete `Suggestion` + the **issue URL**, marked `✅ RESOLVED` with the fixing
  version once landed. Creates a durable, actionable backlog and stops the same integration
  trap being rediscovered. **File first, then mirror** — an `UPSTREAM.md` row without an
  issue URL is a complaint nobody will ever read, and `to file` is not a status. See
  [`cross-project.md`](cross-project.md) → "The three artifacts".
  — seen in: tosijs-product, tosijs-3d

## The idiom review: tosijs as what it is

Agents write React-shaped code by default and hand-roll what tosijs already provides; the
general lenses don't catch it because the code is often *correct*, just in the wrong
idiom, and it pays later in edge cases. **The lens runs in `always-on` and `pre-minor`**,
closing in one line when the diff touches no UI code. It used to run only by name, so app
reviews never ran it, and a hand-rolled render reached the owner as cosmetic bugs that were
hard to reproduce: a settings card rewrote every line whenever any account data arrived, six
times in its first three seconds, and flickered under the finger. The fix added "write only
if changed" guards, which hide the flicker and keep the cause. Run `tier: "idiom"` alone over
a whole release or subsystem. Its cascade:
greppable reactisms first (a hand-rolled render writing every node on any change,
DOM-building `render()`, `observe` writing to the DOM,
`on<Event>` props, `cond && child`, raw CSS, waiting on timers instead of
`await updates()`), then hand-rolled library features (memo, coalescing, list
rebuilding, `querySelector` for own elements), then edge-case accretion around one
hand-written mechanism. The checklist lives in the workflow; the reasoning lives in
[observant-model.md](observant-model.md) and [model-priors.md](model-priors.md). This
is the inverse of the prior-art rule below: here, "this is React-shaped" is the finding.
— seen in: longtime-listener (Settings › Cloud, 2026-12), the owner ("build once, update in place unless genuinely restructuring"; suspected code bloat)

## Review posture

- **Review the code as what it IS — not as a deficient version of the mainstream thing it
  resembles** (owner, from a live review). tosijs is not a deficient React; tjs is not a
  deficient TypeScript. This stack exists to fix problems produced by mainstream
  antipatterns that went unchallenged — its divergences are the *product*, not deviations
  awaiting correction, and **the review channel is a re-entry vector for exactly the prior
  art the stack rejects**: a finding that says "should re-render," "needs a virtual-DOM
  diff," "should behave like `tsc` here" carries a reviewer's authority while importing the
  convention the design deliberately refused. The discipline, cascade form:
  - A finding whose remedy is "make it more like React / TypeScript / the mainstream
    convention" is **presumptively an imported prior, not a defect**. To survive, it must
    be grounded in a **concrete failure scenario in this stack** or a **documented principle
    of this stack** (`observant-model.md`, `tjs-lang.md`, the project's own docs) — never in
    conformance to external convention. "This differs from what React does" is not a
    failure scenario.
  - The burden points the other way too, honestly: a deliberate divergence is not
    self-justifying. If a divergence causes a *measured* problem here, that finding stands
    on the measurement — what it may not stand on is the divergence itself.
  - Verifiers: refute findings whose only support is prior-art conformance. That is the
    review-side twin of `model-priors.md` (which guards the writing side); this guards the
    judging side.
- Report faithfully. If tests fail, say so with output. Don't claim "done and verified"
  without having driven it.
- Findings should be actionable and ranked by severity. A finding without a concrete
  failure scenario is a question, not a defect.
- Work isn't done until it's pushed: per "Landing the Plane", `git push` succeeding (and
  `git status` clean vs origin) is the definition of done; file follow-ups in `TODO.md`.
  — seen in: tosijs, tjs-lang

- **Ask an idle agent "anything you'd like to double-check?"** Executing a plan and auditing
  a plan are different frames: while executing, the question is "what's next?"; this flips it
  to "what did the plan not cover?" — which is where misses live, because a plan can't
  contain its own blind spots. Counterintuitively it's _most_ productive when nothing
  obvious is left, since that's the signal the named work is done and the remaining defects
  are the ones no task named. In one tjs-lang session it surfaced a stale generated artifact,
  an unfixed sibling of a just-fixed security bug, and a quota bypass in code shipped hours
  earlier — all after "ready to tag". — seen in: tjs-lang

## Project-specific practices

### tosijs-3d

- `RELEASING.md` is an agent-scoped release runbook: stop dev server → clean-tree check
  (ignoring `docs/` churn) → bump → build → verify → commit → tag, and the agent STOPS —
  `npm publish` and `git push` are human-only. Worth mirroring where releases are agent-run.

### tjs-lang

- **Lens 0 answer:** tjs-lang is a **language + a sandbox VM + a published library**, so all
  three sets of standing obligations apply at once. Concretely: a codegen bug ships into
  every consumer's output without them changing anything; the _semantics_ of operators are a
  contract, so escapes must exist before a rule tightens (`unsafe`, the `Legacy*` bridges);
  adversarial input is the normal case for the VM; and it compiles itself, so a defect can
  hide behind itself — which is why the dogfood corpus is pinned at 100%.
- Run `docs/review-lenses.md` alongside the nine. Four of its five are the cross-cutting
  checks above; the fifth is **adversarial** and is genuinely project-specific: AJS is an
  AST interpreter rather than a sandboxed realm, so published sandbox escapes have no direct
  analogue — there's no `Function` to reach. The value is in TRANSLATING them ("what is the
  AJS equivalent of this CVE?"), which is what surfaces undefended classes.

### tosijs-product

- Before building a tosijs-ui/site project, verify no `docPaths` entry overlaps `outputDir`
  (`docs/`) — `buildSite` does `rm -rf docs/` first without validating overlap, so an
  overlapping source path is silently destroyed and the build "succeeds" empty.
