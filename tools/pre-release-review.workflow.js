export const meta = {
  name: 'pre-release-review',
  description:
    'Tiered adversarial pre-release review: `tier` picks the lens set (TIERS in this file)',
  phases: [
    { title: 'Review', detail: 'independent lens reviewers over the diff, per the selected tier' },
    { title: 'Verify', detail: 'adversarially verify decision-changing findings (blockers always; majors unless depth=fast)' },
    { title: 'Triage', detail: 'dedupe, rank, GO / BLOCK recommendation' },
  ],
}

// ---- inputs -----------------------------------------------------------------
// args: { baseRef?, bump?: 'patch'|'minor'|'major', scope?, depth?: 'fast'|'full', repoDir?, securitySurface?, cycle? }
// securitySurface: the text `tools/security-surface.ts --base <baseRef>` printed (Tier 0); the
// security lens may fast-exit only when it says none, and its `LENS <key>: skip` lines keep a lens
// that can't apply from starting.
// args may arrive as a JSON string depending on the caller — parse defensively
// (this silently degraded three real runs to base='main', an empty diff)
const opts = typeof args === 'string' ? JSON.parse(args) : args || {}
const base = opts.baseRef || 'main'
const bump = opts.bump || 'minor'
const diffCmd =
  opts.scope ||
  `git diff ${base}...HEAD` +
    ` # if this diff is empty, the base is wrong: fall back to \`git describe --tags --abbrev=0\` (or the last version-bump commit if no tags) and diff against that — and REPORT the empty-base as a finding`

// cycle: the text `tools/review-cycle.ts` printed. REFUSED means a fix led to a blocker and no
// class file or owner override clears it, so no lens runs (practices/review.md "The
// fix-led-to-a-blocker stop"). Code decides this, not a prompt: the printed STOP line it
// replaces fired on GO reports too.
const cycleText = typeof opts.cycle === 'string' ? opts.cycle.trim() : ''
const cycleField = (name) => (cycleText.match(new RegExp(`^${name}: (.+)$`, 'm')) || [])[1]
if (/^VERDICT: REFUSED/m.test(cycleText)) {
  return {
    base,
    bump,
    findingCount: 0,
    blockerCount: 0,
    recommendation: 'REFUSED',
    summary: 'Refused before any lens ran: a fix led to a blocker. Find the class first (the text below says what clears it).',
    reportMarkdown: `# Review refused\n\n\`\`\`\n${cycleText}\n\`\`\`\n`,
  }
}
const cycleClass = cycleField('class')
const cycleClassTest = cycleField('class-test')
const cycleOverride = cycleField('override')

// How deep to VERIFY. Verification is ~70% of this workflow's cost, and measurement across
// six real runs of this exact gate showed the money was being spent in the wrong place:
//   - refute rate is LOWEST on blockers (3%) and HIGHEST on minor/nit (11%);
//   - but a finding's truth only matters when it changes the release decision. A blocker's
//     truth gates the tag — a false blocker wastes a whole fix cycle, so verifying it is
//     cheap insurance on a rare, expensive error. A minor/nit is a follow-up either way, so
//     verifying it changes nothing and is pure waste.
// So we NEVER adversarially verify minor/nit — they ship reported-but-unverified — and we
// scale how much of the rest we verify:
//   full (default, pre-tag): verify blocker + major.   ~35% cheaper than verify-everything.
//   fast (iterating):        verify blocker only.       ~62% cheaper — run it every iteration.
// The lens set does NOT shrink in either mode: lenses are cheap (~0.3 MB each) and are where
// the value is (blast-radius alone found 8 blockers). Cutting lenses would cut value, not cost.
const depth = opts.depth || 'full'
// Tier structure (reviews/2026-09-practices-audit.md D2): which lenses run depends on tier, and
// TIERS below is the only place that says which. 'always-on' for every substantive change (pair
// with depth:'fast'); 'pre-minor' once per body of work, DRY/DX riding inside
// correctness/blast-radius; 'store' before a (re)submission; 'quarterly' never release-gating.
// Security is always-on (owner, 2026-10-27, after an ISO 27001 auditor at a consumer asked for a
// security lens): a patch that touched auth or input handling got no security pass. Its gate 1
// is a fast exit, so a diff with no security surface costs one line.
// Coverage is retired to the Tier-0 script (tools/release-doctor.ts). Docs was too, and came
// back into pre-minor (owner, 2026-10-08): five projects measured their docs in one morning and
// every one found drift no release review had looked at, because the docs lens ran only by name.
const tier = opts.tier || 'pre-minor'
const TIERS = {
  // idiom: always in, like security and store; it doesn't start when no changed file is UI code
  // (LENS_SKIPS below). It ran only by name, so app reviews never ran it, and rebuild-the-DOM bugs
  // (redraws on every state change, cosmetic and hard to reproduce) reached the owner (2026-12).
  'always-on': ['correctness', 'security', 'blast-radius', 'idiom'],
  // store: always in the pre-tag gate, like security; it doesn't start in a repo that ships no
  // store app (2026-12: one app's 1.0 was rejected one guideline per round,
  // six rounds, every one knowable before the first submission).
  'pre-minor': ['correctness', 'efficiency', 'security', 'docs', 'blast-radius', 'store', 'idiom'],
  // the store lens alone, before a submission or resubmission, over the build about to go.
  store: ['store'],
  quarterly: ['ecosystem', 'practices'],
  // THE CONSUMER-FACING TIER. `dx`, `docs`, `coverage` and `dryness` are in
  // the pool and in no tier, so they run only if someone asks for them by
  // name — and over tosijs 1.11.0 they went seven rounds without running
  // once, on a release that changed the emitted type surface, the published
  // docs and the tarball layout. Those are exactly the dimensions the other
  // tiers do not look at: pre-minor asks "is it correct and safe", this asks
  // "is it pleasant, honest and covered". Pair with a WHOLE-RELEASE baseRef,
  // not a remediation diff — the questions are release-level.
  dx: ['dx', 'docs', 'coverage', 'dryness'],
  // THE IDIOM TIER (owner, 2026-09-26): tosijs code judged as what it is. Agents
  // write React-shaped code by default and hand-roll what the library already does
  // (observe -> DOM instead of bind), then patch the edge cases one at a time. Run
  // on any repo with tosijs components or state, over the whole release or the
  // whole subsystem — reactisms accumulate across diffs.
  idiom: ['idiom'],
}
const VERIFY_SEVERITIES = depth === 'fast' ? ['blocker'] : ['blocker', 'major']
// Key on the severity you'd ACT on, not just the label the finder typed: a reviewer who is
// unsure a "minor" isn't really a blocker sets severityUncertain, and that uncertainty is
// itself a decision-changing question — so it triggers verification too (review.md).
const shouldVerify = (f) => VERIFY_SEVERITIES.includes(f.severity) || f.severityUncertain === true

// ---- the lens pool; `tier` selects from it (criteria mirror practices/review.md) ----
// 1-6 look AT THE CHANGE, and 9 at what the change touches BEYOND THE REPO
// (global binaries, $HOME, other processes, ports — state with no test suite and
// no rollback). 7-8 look outward (the tools we depend on) and inward (our own
// practices) — the compounding ones.
const LENSES = [
  {
    key: 'correctness',
    title: 'Correctness',
    checks: `Behavior is right. Stack-specific: observant correctness (new state paths actually observed/bound — no manual re-render sneaking in; \`await updates()\` around post-mutation assertions; id-path surgical updates intact); boxed vs raw (no proxy-on-proxy nesting; \`===\` on a BoxedScalar and \`toDOM\` getting raw values are silent traps); component lifecycle (\`content()\` once vs \`render()\` structural-only; \`value\` never an initAttribute; boolean attrs default false; light-vs-shadow DOM — path bindings break inside shadow DOM; no \`on<Event>\` callback props); edge cases, async settling, form-association, error/failure paths. THE SAME RULE ELSEWHERE: for each predicate, parser, scanner, normaliser, URL/path composition or teardown the diff touches, grep the repo for other code answering the same question (by what it decides, not only by name) and diff the copies; a disagreement is a correctness finding even outside the diff, and the fix is the merge, not a third copy. ENVIRONMENT: if the change does case conversion, local dates, storage, locale-sensitive sorting or package subpath resolution, run it once under a Turkish locale, a time zone west of UTC, storage that throws, and Node's resolver. A DEFECT THAT IS ONE OF A FAMILY gets a class-wide guard test as its recommendation, not a fix per member. A CLAIM ABOUT WHAT SOMETHING LOOKS OR FEELS LIKE (layout, touch, a real device, a headset) is backed by a browser session you ran or by a person's answer to a test checklist (\`tosijs-checklist status\`), or it is reported UNVERIFIED with the checklist item that would settle it (collect those under \"For the release checklist\" in the report); never repeat the author's description as checked. A FIX THAT CLAIMS A CLASS ('no X on any route', 'every door') ships a test that enumerates the members by parsing the source, so a new member fails a test; a test of hand-listed rows covers only what was found, and is a finding (or the claim narrows to those rows).`,
  },
  {
    key: 'efficiency',
    title: 'Efficiency',
    checks: `Performance. Surgical updates not rebuilds; id-paths for in-place list mutation; bulk-mutate-raw-then-touch()-once for large updates. Bundle size: any new runtime dep in a core library is a red flag; peers must be external; never sideEffects:false on an element-registering lib. Hot paths: no revalidation in internals (validate at the edge, not per hop); high-frequency handlers throttled/debounced; heavy deps lazy-loaded; big work off the main thread.`,
  },
  {
    key: 'dryness',
    title: 'DRYness (reuse & simplification)',
    checks: `Duplicated non-trivial logic that should be one shared helper; reuse what the stack already provides (dom.ts, throttle/debounce, existing bindings, StyleSheet()/vars — never raw CSS strings) rather than reimplementing; copy-paste that has drifted. Over-abstraction / premature generalization is ALSO a smell — flag both.`,
  },
  {
    key: 'docs',
    title: 'Documentation accuracy & up-to-dateness',
    checks: `Regenerate generated docs and diff-check: run the build/doc generator then \`git diff --exit-code\` over docs/, llms.txt, version.ts, examples.md, API.md — a dirty tree means shipped docs are stale. Inline /*# */ doc-comments must match the changed public API; live-example fences valid (only html/css/js/test execute). CHANGELOG has an entry for this version. README / CLAUDE.md / AGENTS.md reflect the change; the agent entry doc (CLAUDE.md/AGENTS.md) names every package.json script and holds no scaffold-era status ("Nothing is built", "No code yet") once package.json exists, and a docs sweep that fixed README but not the entry doc is a finding (recommend a drift test). Deprecations warn once and name their replacement. CHECK WHAT IS PUBLISHED, NOT THE CHECKOUT: pack the tarball (\`npm pack --dry-run\` or the project's pack step) and confirm the README, llms.txt and every doc they link to are in it and their links resolve there; a link test that passes against the repo proves nothing about the tarball. EXAMPLES touched by this release must have been EXECUTED, not just parsed, with no error or warning; say which were not run by any lane. REMOVED OR RENAMED API: grep docs, examples and editor completions for the old spelling; a hit is a finding, and the recommendation is a guard that fails when the docs teach it again. SURFACES AGREE: README, llms.txt, package.json (homepage, repository, version) and the site name the same URLs and version. A PROSE CLAIM SOMEONE WILL ACT ON (security, data loss, "this is safe") needs a test that pins it; examples running green do not check prose. Each NEW INPUT (option, attribute, directive, flag): do the docs say what happens when it is misspelled or put in the wrong place? Accepted-and-ignored is a finding. Hand-written reference you could not check against types is reported as UNVERIFIED, never as checked. Cite the page, the sentence and the question a reader would have; where a finding is drift, recommend the check that would have caught it, not only the fix.`,
  },
  {
    key: 'coverage',
    title: 'Test coverage',
    checks: `RUN the suite first (\`bun test\`, and the doc/browser tiers if they exist) and read the output — reviewing coverage without running it is guessing. **Every failing or skipped test is IN SCOPE. Never dismiss a failure as "pre-existing", "flaky", or "not caused by this change".** A change easily slips out of context and causes a downstream failure that then gets waved away as someone else's; treat every red test as a finding (with the failing test name + suspected cause). Then: new behavior has tests; every bug fix ships a failing-first regression test. Right tier: pure logic extracted and unit-tested; DOM via Happy DOM with \`await updates()\`; integration/E2E actually starts its target; type-level tests (*.types.ts / *.typecheck.ts) under tsc, gated in prepublishOnly. Security-critical code (VM/runtime, capability registry, RBAC) held to its high coverage bar. No skip-guarded tests passing vacuously (green != ran); no Bun-only imports leaked into Playwright tests.`,
  },
  {
    key: 'dx',
    title: 'Developer experience',
    checks: `The DX we PROVIDE. API ergonomics: emitted types accurate (no required->optional .d.ts drift), good inference, no re-introduced footgun (on<Event>, value-as-attribute, boolean-defaulting-true). Error messages actionable; assignment-strictness / monadic errors used where apt. OUTPUT IS SIGNAL, NOT NARRATION — flag log/console spam in the diff: breadcrumb/happy-path logs (entering handler, processing item, reached here), leftover debug output, repeated/unaddressed deprecation or retry warnings. Test per line: does it change what a reader would DO? If not it's spam (keep receipts for destructive/rare actions). Raise it even though it reads cosmetic — spam is almost always a SYMPTOM (a debug log left from a bug hunt, a deprecation nobody fixed, retry noise from a flaky dep), so flagging it drives the underlying cause to be fixed; and noise trains the team to stop reading output, so the one real line scrolls past unseen. Conventions: handle<Event> callbacks; deprecations keep old names working + warn once. NEW OR RENAMED PUBLIC NAMES: is each consistent with the existing vocabulary, and does it read right to someone who has never seen it? That is measurable: recommend cold-read and reach probes on fresh agents (the grokkability skill, practices/grokkability.md) for any name you suspect, and report a suspected name as UNVERIFIED rather than as a confirmed naming defect when no probe was run. The "point an agent at it and it works" test: CLAUDE.md/AGENTS.md current, gotchas documented, and \`bun install\` -> \`bun start\`/\`bun test\`/\`bun run build\` succeed from a fresh clone (TLS certs, single lockfile).
**BREAKING CHANGES — check all four.** If this release removes or changes public API: (1) is the break JUSTIFIED (does it buy something a deprecation couldn't? an incidental break, made because the old API was in the way of a refactor, is the kind consumers resent); (2) does the VERSION reflect it; (3) is there a CHANGELOG ENTRY NAMING EXACTLY WHAT BROKE — a release that removes public API with no changelog entry is a trap, and an easy one to ship because the code still compiles; (4) are there MIGRATION NOTES (ecosystem convention: a \`Migration.md\` shipped in \`docPaths\`) telling a consumer precisely what to change, before -> after. Prefer the deprecation path; if you break, say why.`,
  },
  {
    key: 'ecosystem',
    title: 'Ecosystem & abstraction health (BOTH directions)',
    checks: `This lens runs in TWO DIRECTIONS AND BOTH HALVES ARE MANDATORY. Reviewers reliably do 7a and skip 7b — DO NOT. Run both and report both, as separate sections of your findings.

=== 7a. OUTGOING — are we paying for someone else's missing seam? ===
Look UP and OUT, not down. Lens 6 asks "is the DX we PROVIDE good?" — you ask "is the DX we CONSUME good, and is this code quietly paying for it being bad?" Hunt for:
- **Work happening in the wrong layer:** boilerplate or workarounds that exist here only because an upstream tool (tosijs, tosijs-ui, tjs-lang, tosijs-schema, the site builder, haltija) lacks a seam. If several consumers each hand-roll the same thing, that is ONE missing library affordance, not N local problems.
- **Nascent anti-patterns:** a clever workaround one copy-paste away from becoming convention; a pattern spreading because the right way is too hard; code fighting the observant model (reaching for a re-render because a binding was awkward to express).
- **Compensating complexity:** defensive unwrapping, sanitizing inputs the upstream should have handled, indirection routing around a limitation, a version pin that dodges a bug instead of fixing it.
- **Normalized friction:** loop steps we've stopped noticing (manual regeneration, port collisions, cert setup, two lockfiles, a script renamed to dodge a builtin). Familiarity is not the same as fine.
For each outgoing finding, name the UPSTREAM tool and the missing seam/affordance, and propose the upstream fix. The recommendation must be to **FILE IT WITH THE OWNING PROJECT** (the channel): a TASK ON ITS VIRTA BOARD if it is enrolled (\`virta new "…" --project <target> --tags from:<this repo>\`), otherwise an ISSUE ON ITS GITHUB (always for repos outside the ecosystem), with the body OPENING \`From: <this repo> @ <version>\` — everything posts from one account, so provenance lives in the body or nowhere. Index: \`virta list "from:<this repo>"\`, plus UPSTREAM.md for what went to GitHub. NEVER edit the upstream repo directly (agents stay in their own repo; that requires human signoff). Do not accept a silent workaround.

=== 7b. INCOMING — what have our consumers filed against US? ===
ENUMERATE, DO NOT GLANCE. This is not a footnote; it is half the lens. If the repo is on the board (\`virta brief\` prints it), incoming asks are there:
  virta list "project:<this-repo>"
Otherwise resolve the repo from \`git remote get-url origin\` and run:
  gh issue list -R tonioloewald/<this-repo> --state open
- GIVE EVERY OPEN ISSUE A DISPOSITION. For each, state which: FIXED BY THIS RELEASE (-> close it naming the version, AND put it in the release notes), STILL OPEN (-> say so), or STALE (-> close it). An issue this release silently closes can REFRAME WHAT THE RELEASE IS — e.g. a library migration that also happens to unblock a downstream port is not just a library migration, and the notes must say so.
- CROSS-CHECK EVERY WORKAROUND FROM 7a AGAINST THE ISSUE LIST. Is there already an issue for it? A TEST LOOSENED, OR COMPLEXITY ADDED, TO ROUTE AROUND A BUG WE FILED AGAINST OURSELVES is the signature failure of this half — 7a flags the SHAPE of it and will not connect it to the open issue unless you deliberately do.
- ON A BREAKING OR TIGHTENING CHANGE, MEASURE THE CONSUMER FOOTPRINT — do not assume it: \`curl -s https://api.npmjs.org/downloads/point/last-month/<pkg>\` + the repo's GitHub dependents. The numbers calibrate severity BOTH ways: a footprint that quietly grew makes a casual break a real finding, and a measured-zero consumer base makes a breakage/publish-state finding bookkeeping (minor), NOT a blocker. Grade against the base you measured, not the one you imagined. (Known-real as of writing: tosijs, tosijs-ui — dozens of users by download stats. The ecosystem has never received a breakage complaint.)
Report 7b findings even when they are not defects in the diff (e.g. "issue #N has been fixed since 1.6.11 and is still open — close it").`,
  },
  {
    key: 'practices',
    title: 'Practices & process self-review',
    checks: `The review reviews itself. Read the shared practices — the repo at https://github.com/tonioloewald/tosijs-coding-practices (or the sibling checkout ../tosijs-coding-practices — \`git -C\` pull it first, a stale checkout serves stale practices — or this project's CLAUDE.md/AGENTS.md pointer) — and ask:
- Did this release **contradict, outdate, or vindicate** a documented practice? A practice that didn't match reality is a BUG IN THE KNOWLEDGE BASE — say so and propose the correction (with attribution), don't route around it.
- Which mistake here was **already covered by a practice**? Prose didn't stop it, so more prose (a "recurred in", a sharper bullet) isn't the fix: name the check that would have caught it (release-doctor, a hook, a type, a test that enumerates) and the prose that check lets us cut. If no check can, say why.
- What did we learn that no practice covers and **would have saved time**? Propose the entry and which doc it belongs in, or the check if it can be one.
- Did the **process** hold — did a lens miss something that bit us, is a lens dead weight, did the gate work?
- If the repo carries a PRIOR lens-8 write-back claim (a checked TODO item, a docs/reviews report), verify it NAMES THE COMMIT RANGE it covered (\`<base>..<sha>\`) and that nothing landed after it. A claim with no range, or one that predates later commits while asserting completion, is a finding — staleness must be checkable, not merely noticeable.
- Are this project's own CLAUDE.md / AGENTS.md still accurate after the change?
- RUN THE READ DIRECTION TOO: did the practices move under THIS project? \`git -C <practices-checkout> log --oneline --since=<this project's last release date>\` and disposition each change that touches how this project works — adopted, already compliant, or deliberately diverging (the divergence goes to 00-stack.md "Known divergences"). A practices change nobody dispositioned is a silent fork.
Findings here are proposed CHANGES TO THE PRACTICES (or to this repo's agent docs), not to the shipping code. Severity is usually minor/major, rarely a blocker. Returning zero findings is suspicious — it usually means nobody looked.`,
  },
  {
    key: 'idiom',
    title: 'tosijs idiom: antipatterns and reactisms',
    // Ablation A1 (board #5843): no reading list (~20k tokens a run). Replayed lean vs full, 2 runs
    // each, on two trees of a closed-source app: lean found both target classes in 4 of 4. Full runs read
    // further past gate 0 and found two smaller defects lean didn't. Restore the list if an idiom-class
    // defect reaches a checklist or the owner from a diff the lean lens reviewed (decide by 2027-02-04).
    checks: `Judge this code as tosijs code. tosijs is OBSERVANT, not reactive: the DOM is built once and updated pin-point from observed state; there is no UI = f(state), no re-render, no diff. The failure you are hunting is code that imports mainstream habits, or hand-rolls what the library already provides. For each finding, name the idiomatic replacement (the library facility that already does it) and the edge cases the hand-rolled version will keep hitting. A finding here IS "this is React-shaped" — that is the defect, the inverse of the prior-art rule other lenses apply.`,
  },
  {
    key: 'store',
    title: 'Store review (App Store and Google Play)',
    checks: `Only for a repo that ships an app through the App Store or Google Play; otherwise gate 0 closes this lens in one line. A store reviewer judges the WHOLE app at the build submitted, not the diff: so review the store-facing whole at HEAD (what the app shows in every language it ships, its flows, the listing's metadata, the pages the listing links AS SERVED, the review notes), and use the diff only to decide where to look first. THE PURPOSE IS TO NAME EVERY GUIDELINE A REVIEWER COULD CITE AGAINST THIS BUILD AT ONCE. Measured (2026-12): one app's 1.0 took six review rounds in nine days, each rejection naming one new guideline (2.1 information needed, 5.2.3 third-party content, 3.1.2(c) subscription links, 4.5.1 Apple sites and services, China mainland permits for its category) while the app itself barely changed; every one was knowable before the first submission. A finding here is a reason a reviewer will reject (blocker for the submission) or a question a reviewer will have to ask because the notes don't pre-answer it (major).

Read first, where they exist: the repo's record of past review outcomes (rejections, replies, the notes as sent) and its store/launch docs. Every past rejection's CLASS is re-checked on this build, not just the instance fixed. Where the project has a store doctor (\`tosijs-native doctor --store\`, fastlane precheck), run it and report its output as facts. Read-only access to the store record (App Store Connect API key, Play API) may be used to compare what the store holds (notes, URLs, territories, category, the build chosen) with the repo; never write to it.

Guidelines this lens knows to check (Apple numbering; most are Play policy too, and what only Play asks is gate 8): 2.1 completeness (crashes, placeholder content, the reviewer can reach every feature: demo account or no-login path stated in the notes); 2.2/2.3 beta and accurate metadata (no TestFlight, beta, coming soon, placeholder, in the app, its listing, or any page the listing links); 2.3.10 no other mobile platform named (Android, Google Play in an iOS build; the reverse in an Android one is a copy defect, not a Play rule); 2.5.4 background modes used only for their purpose; 3.1.1 purchases only through the store, nothing sold or pointed to elsewhere; 3.1.2 subscriptions (title, length, price, renewal terms, Restore, functional Terms of Use/EULA and Privacy Policy links in the app AND the metadata); 4.2 minimum functionality (an app built on a web view must do what a website can't, such as background audio, offline use, lock-screen controls, widgets or purchases, and the notes must say what that is, or it reads as a repackaged website); 4.5.1 no scraping of Apple sites or rankings built from Apple data (approved RSS feeds and published APIs only); 4.8 Sign in with Apple wherever a third-party login is offered; 5.1.1(v) in-app account deletion wherever an account can be made; 5.1.2 App Privacy / Data safety answers match what the code sends, and the privacy manifest declares the required-reason APIs; 5.2.3 third-party catalogs and media: a statement of each source's authorisation ready as documentary evidence; regional law (China mainland: apps in news, religious, book or magazine categories need permits; games need a licence); ATS exceptions justified; iPad: a build that runs there works at every iPad size or declares full screen (ITMS-90474); the SDK minimum Apple has announced for the upload date.`,
  },
  {
    key: 'security',
    title: 'Security (subsystem-scoped)',
    checks: `Review security-critical subsystems the diff touches OR sits adjacent to — sandbox/VM, capability and tool boundaries, RBAC/auth, URL/SSRF guards, regex/ReDoS and other untrusted-input paths, secrets handling, network listeners, the release pipeline. Security holes are LATENT: they sit in already-shipped code outside the diff, so escalate any touched security subsystem to WHOLE-SUBSYSTEM depth regardless of diff size (a minor bump's review once found five VM blockers, four latent in the prior shipped release).

SCOPE IS A FACT, NOT A JUDGEMENT. Tier 0 computed it (the import closure of the project's declared security entry points, plus manifests, CI/publish workflows and host-integration docs):
${opts.securitySurface ? opts.securitySurface : `NOT PROVIDED. Run \`bun <practices checkout>/tools/security-surface.ts --base ${base}\` and use its output. If you cannot, you may NOT take the fast exit on any source change: diffs subject-lined as language work changed files the sandbox loads 17 times in 51 commits on tjs-lang, and one shipped a getter call inside the VM's own equality.`}
You may widen this scope; you may not narrow it.

Check: unauthenticated reachable surfaces (who can hit this endpoint/port/handler, from where, with what Origin); input validation at every trust boundary; fail-open vs fail-closed on every gate (a gate must never report a pass it didn't earn, and a documented divergence at a gate is still fail-open); what a compromised or malicious caller could make this code do; whether tests cover the hostile input class, not just the happy path. Then the classes security blockers actually took (tjs-lang 0.13–0.14, board #3529):
(a) CLOSED SET. Is each surface (regex doors, budget options, membrane crossings, guest key writes, guest-value reads, egress) an enumerated list a test parses, so a NEW member fails a test? When you find a SECOND instance of a class, the finding is "enumerate the doors and pin the list" — another patch does not close it; patching never converged, lists did. The test must FIND the doors by parsing the source and require a reason per door; hand-listed rows pin only the doors already found, and are the same finding.
(b) PRE-METER COST. What work runs before any budget, fuel or cap applies, and is it linear in attacker-controlled size? Parsers, scanners, memos, regex constants and nesting depth all count. This class blocked nine rounds of one release. A DECOMPRESSION OR SIZE CAP counts only if it applies BEFORE OR DURING the work: a cap checked in an output callback after a one-shot inflate (fflate \`push(bytes, true)\`) is post-meter, so check the input length first and feed the decoder in slices. Test it with a high-ratio bomb and assert the refusal is cheap (time or memory).
(c) COPY AT THE BOUNDARY. Does any value cross a boundary as anything other than a copy built from exactly what was read? structuredClone copies slots a check never saw; a Proxy can lie about length; a thrown value can skip the membrane; a request can be admitted as one string and forwarded as another. Is any getter, Proxy trap or toString reachable from a check?
(d) DEFAULTS. Did a security-relevant default change, and what does each population of callers (guest, embedder, CLI user) now get?
(e) EXECUTION OUTSIDE THE SANDBOX. Is caller-supplied source executed anywhere else: transpile, type-check, test blocks, docs, a CLI that "checks" a file? An API cleanup can re-enable new Function.
(f) DEPENDENCIES ON THE PATH. Does a dependency's behaviour on hostile input sit on the path (a schema library coercing a non-string pattern into a regex; a minor-range semantics change)? Read the dependency diff since the base.
(g) RETENTION. Does hostile or tenant data outlive the run: memos, caches, evaluators, flight recorders, error messages holding received values?
(h) THE FIX IS THE NEXT DOOR. Review every remediation in the diff for the SAME class as the finding it fixed, not only for that finding (one run went six rounds with each blocker in the previous round's fix).
(i) SHIPPED HOLES. If a fixed hole was in published versions: is the affected range named in the CHANGELOG, deprecated on the registry, and advised (GHSA) so \`npm audit\` reports it?
(j) THE PIPELINE. Publish workflows, release scripts and CI jobs holding id-token or secrets: credential isolation, pinned actions, no checkout of another repo at a moving ref.
(k) QUANTUM EXPOSURE. For data that must stay secret for years (mail, documents, credentials, stored user data): is it AES-256 (not AES-128), and does any key exchange or key wrapping we do or choose use a hybrid with ML-KEM (X25519MLKEM768 in TLS; mlkem768x25519 or sntrup761 in SSH), never RSA or elliptic-curve alone? A TLS stack that can't do TLS 1.3 (macOS Secure Transport, so Rust's native-tls there) can't offer the hybrid at all. Hashes and HMACs are fine; signatures may follow the platforms.
Findings whose subject is an isolation, capability, or auth guarantee get adversarially verified regardless of reported severity.

RECORD WHAT YOU TRIED. In \`tried\`, one entry per hostile-input class you exercised: the surface, the class, the concrete inputs (or the generator), the result, and the standing test that pins it (file › test name) or "none". This is the evidence an auditor asks for (ISO 27001 A.8.29); "reviewed, no findings" is not.`,
  },
  {
    key: 'blast-radius',
    title: 'Blast radius (what propagates outside the repo — cost or benefit)',
    checks: `Lenses 1-6 review the code. You review what this change PROPAGATES beyond the repo. Blast radius has a SIGN, and the amplitude multiplies whichever sign it has: a bug in a widely-used library is catastrophic for the same reason an improvement in it is enormously valuable. Run BOTH directions.

=== A. POSITIVE BLAST RADIUS — harm that propagates (the footprint) ===
Everything this change writes, spawns, binds, or kills that OUTLIVES THE PROCESS and is shared with software we do not own. That state has no test suite, no code review and no rollback. It is where a tool stops being wrong in its own repo and starts being wrong ON THE USER'S MACHINE.

MACHINE SCOPE IS NOT AUTOMATICALLY A SMELL, AND YOU ARE NOT HERE TO ELIMINATE IT. Some problems are intrinsically machine-scoped ("which version of this shared CLI does every shell on this box run?") and CANNOT be solved per-project; a tool that refuses to look outside its own directory just leaves them unsolved. Acting at machine scope is then a FEATURE, and scoping it down to look tidy is the actual bug. Do not file "this touches global state" as a finding on its own. Ask instead: IS IT DONE RIGHT? Done right =
  (1) SCOPED TO REAL HARM — act only on what is actually causing the problem, positively identified; never "everything that matches", never "everything older than me";
  (2) ASK, DON'T INFER — if the thing can be ASKED to stop, ask it; prefer a request over a signal, a version query over a byte-compare. Inferred values (a pid from a port, a version from file size) are where the bugs are;
  (3) SELF-TERMINATING — keyed on the condition that makes something harmful, so it stops firing once that condition is gone;
  (4) NEVER CLOBBERS A DELIBERATE CHOICE — a symlink, a pin, a hand-edited config;
  (5) REVERSIBLE, with an opt-out documented where the AFFECTED person will see it;
  (6) ACCOUNTABLE — the one everyone skips. An append-only receipt of every machine-scope action (timestamp, version, AND the cwd of the project that triggered it), announced on STDERR (harnesses swallow stdout). This matters most when the tool is a TRANSITIVE DEPENDENCY: someone runs ANOTHER project's test script, it spawns this tool, and it touches their machine — and they have never heard of it. There must always be an answer to "what did this do to my machine, and which project caused it?" UNACCOUNTABLE global action is what you forbid; global action is not.

=== B. NEGATIVE BLAST RADIUS — benefit that propagates (leverage) ===
This is what a library is FOR: do a thing well in one place, and every consumer gets it for free on the next update. Ask whether this change CAPTURED that leverage or LEAKED it:
  - A LOCAL fix to a GENERAL problem is a leak — the next consumer re-hits it. Was the fix made at the layer where everyone benefits, or patched where it happened to bite?
  - DUPLICATION is a leak, and worse than untidy: it SEVERS THE PROPAGATION PATH. When the same logic lives in two places a fix reaches only one — and if the TESTED copy is the one that doesn't ship, improvements propagate to NOBODY. (This is the real cost DRY guards; report it here, from the propagation angle, when a change adds or leaves such a copy on a path that matters.)
  - PROPAGATION COST: a benefit consumers get by merely updating is true negative blast radius; one that forces every consumer to change code (a breaking change, a migration) is leverage with friction — ask whether it could have shipped without the friction.
  - GENERATED, not just propagated: a build/dev/review tool encounters the rest of the stack every run, and each encounter can leave it BETTER. Two moves, and their absence is a finding: (i) SURFACE AND ROUTE, don't absorb — a defect this diff WORKS AROUND in something it doesn't own (a dependency, the machine, another process) should be FILED upstream with the workaround kept only until the fix ships; a silent local workaround buries the signal and guarantees the next consumer re-hits it; (ii) FEED THE LESSON BACK — when this change was prompted by a bug some earlier review/build caught, was the CLASS of it encoded where the tool re-applies it automatically (a lens prompt, a preflight check, a KB entry)? A one-off catch helps one release; a hardened guard helps every release after. A diff that hand-patches around an upstream bug with no issue filed, or fixes a bug-class without hardening the guard that missed it, has left negative blast radius on the table — report it.
Not every change has a B-half finding; a pure internal refactor may capture leverage cleanly. But a change that fixes a bug LOCALLY that other consumers will hit, or that hand-copies a shared policy, has leaked leverage — say so.

FAST EXIT (applies to the A-half): if the diff writes nothing outside the repo, spawns nothing, binds nothing and kills nothing, say so in one line and return no A-half findings. Do not manufacture footprint findings — on a pure library change the A-half is correctly quiet. (Still run the B-half.)

Otherwise ENUMERATE the footprint (grep the diff for: homedir(), os.homedir, '~/', /usr/local, .local/bin, XDG_, process.kill, spawn, execSync, lsof, Bun.serve, listen, writeFileSync to paths outside the repo) and interrogate each:

- **Global binaries & PATH** (~/.local/bin, /usr/local/bin, shell rc files): ONE binary, EVERY project. If N versions of the tool can each install it, ask WHICH ONE WINS — "last process to boot" is a race, not a policy. Never clobber a symlink (it is a deliberate install; overwriting reverts someone's tooling under them).
- **Home-dir / XDG state** (~/.config, ~/.cache, dotdirs, registries, lockfiles): does it survive uninstall? Can a stale entry outlive its writer, and what reads it afterwards?
- **Other processes** — anything spawned, signalled or killed. KILLING IS A POLICY, NOT A FIX: state the predicate, and state how you IDENTIFY the victim.
  * The predicate: "older than me" is almost always WRONG — it never terminates, and two peers on adjacent versions kill each other forever. Key it on what makes the other process HARMFUL (e.g. below the version that fixed the harm) so it self-terminates.
  * The identification: BE ADVERSARIAL ABOUT HOW THE PID IS RESOLVED. Port-to-pid lookups are a classic trap — \`lsof -i :PORT\` matches sockets whose LOCAL **OR REMOTE** port is PORT, so it returns CONNECTED CLIENTS as well as the listener, and a long-lived client (a browser) usually sorts FIRST by pid. Killing pids[0] then SIGTERMs the user's browser while the actual target survives and the log cheerfully reports success. Require \`-sTCP:LISTEN\`. Then IDENTITY IS THE COMMAND LINE, NEVER THE EXECUTABLE NAME: \`ps -o comm=\` matched against bun|node|deno names an ecosystem, not a process, and matches the consumer's Vite/Next/\`node server.js\` — match \`ps -p PID -o command=\` (full argv) against the entry points this package actually ships. And the thing that SIGNALS must refuse \`process.pid\` (an enumerator may honestly list the caller; the actor must not act on it). Over-matching kills somebody else's work; under-matching prints "choose another port" — the costs are not symmetric, so be strict. NEVER signal a pid you have not positively identified.
  * When it cannot act, it must COMPLAIN, not fail silently — an unfixed hazard the user does not know about is worse than a loud one.
- **Ports/sockets**: a well-known default port is shared state; squatting or reclaiming it affects whoever else wanted it.
- **THE TEST SUITE'S OWN FOOTPRINT — the sharpest edge on this lens.** Ask explicitly: DOES RUNNING THE TESTS DO ANY OF THE ABOVE? A SPAWNED process re-reads the real config path and the real \$HOME — an in-process \`dir\` option or DI seam does NOT contain it. Destructive startup behavior (killing, installing to ~/.local/bin) runs in EVERY test-spawned server unless a test explicitly disables it: grep for the opt-out env var and confirm the test spawns actually set it. This corrupts the developer's own environment, so it presents as "my tools got weird", never as a red test. CHECK THIS EVEN IF THE DIFF DOES NOT TOUCH TESTS.

Ask of each: WHO ELSE CAN THIS SURPRISE, AND CAN THEY UNDO IT? Prefer additive and reversible; where you cannot, be loud, and document the behavior and its opt-out somewhere the USER can see (README / --help / CHANGELOG — note that CLAUDE.md is usually NOT shipped to users).

Findings that touch the user's machine — a global binary, a kill policy, a test that writes to \$HOME — are BLOCKERS, not nits. A change that is correct in-repo and hostile on the machine has not passed review.`,
  },
]

/*
Cascades (2026-09, owner; practices/review.md "Lenses are cascades"): a criterion is a FACT
CHECK (one right answer, obtained by looking) or a JUDGEMENT CALL (gated — it must name the
fact that fires it and the fact that settles it). Each lens leads with its cascade: facts in
order, each "no" closes a branch, judgement only where triggered. Measured basis: over nine
consumer upgrades in the release-RFC threads, judgement ceremony caught nothing; every fact
check that existed paid.
*/
const CASCADES = {
  idiom: `1. Greppable reactisms (grep the changed files, .tjs included, then read each hit): A HAND-ROLLED RENDER — one function that writes every node of a block (textContent, style, hidden, replaceChildren) from state and is called on any change; its tells are a draw/update/refresh/paint function called from several listeners, and 'write only if changed' guards (dirty-checking the observer already does), which hide the flicker without removing the cause. Bind each node to its own state instead, and say roughly how many lines the hand-rolled version costs against the bindings that replace it. render() that builds or rebuilds DOM, or holds conditional/dynamic logic; conditional or data-dependent logic in content(); observe(...) callbacks that write to the DOM (use bind / bindings); innerHTML or string-built markup; on<Event> callback props (the element factory turns them into listeners — use handle<Event>); cond && child in element trees; document.createElement('style') or raw CSS strings (use StyleSheet / vars); setTimeout or requestAnimationFrame to wait for a render (use await updates()); === on a boxed value; value declared as an initAttribute; path bindings inside shadow DOM. Each hit is a finding unless the code states why it is the exception.
2. Hand-rolled library features: home-grown memoization, coalescing, dirty-checking or change-detection (the observer already coalesces); manual list rendering or index-keyed rebuilds instead of list bindings with id-paths; querySelector lookups for the component's own elements instead of parts; local component state that mirrors tosi state instead of binding to it. Each: name the facility that already does it.
3. Edge-case accretion: does the diff patch several edge cases around one hand-written mechanism (observer, list, lifecycle)? If yes, the finding is the mechanism, not the cases: replace it with the library facility (practices/review.md 'look for the guard at the earliest point').
4. Judgement, triggered only by gates 1-3 having found something: is there a legitimate reason to leave the platform idiom here (performance measured, a third-party integration)? If the code does not say so, it is a finding.`,
  correctness: `1. Did runtime behavior change (non-test, non-doc code in the diff)? NO -> only gates 5-6 can fire.
2. For each behavioral change: does a test exist that FAILS without it? (run it) NO -> finding.
3. Does the changed code run in >1 mode (flags, http/https, dev/prod, headless/desktop — and >1 CALLER: grep the changed function's name for internal re-entries, not just the exports)? YES -> state what it does in EACH mode. Hard rules: a default only one path sets = finding; a check reading input that is parsed later = finding; a refusal about the CALLER's argument on a path the implementation itself re-enters = finding.
4. Greppable hard rules, each hit = finding: manual re-render; on<Event> callback props; value as initAttribute; proxy-on-proxy; path bindings inside shadow DOM.
5. Diff touches measurement/inspection/remote-control code? YES -> can a result be right-looking-but-wrong? Then it must carry the caveat that makes it interpretable.
6. Did an instrument gain a signal it previously lacked? YES -> every prior green obtained with the old instrument is unverified; re-run those checks.`,
  efficiency: `1. Is the bundle-size delta printed? (if the build doesn't print it, THAT is the finding) Grew -> named in the CHANGELOG? Unexplained growth = finding; explained -> judgement: justified?
2. New runtime dependency (package.json diff)? In a core library = finding, hard rule.
3. Does the diff add work to a hot path (per-frame / per-keystroke / per-row / per-binding)? YES -> complexity before vs after; O(N) on a hot path = finding.
4. Did build or suite wall-clock grow? Print the numbers — friction habituates, a printed number that grew does not.
5. LIMITS AND GATES (practices/releasing.md 'Limits move on purpose'; owner: raise limits, but never by accident). (a) List every number the project CLAIMS (README, docs, CLAUDE.md, package description: sizes, timings, counts, 'no dependencies') and the gate that pins each; a claim with no gate = finding. (b) Did any limit change in the span (ceilings, budgets, floors, toBeLessThan/toBeGreaterThan on a measured value)? A RAISE must say why in its commit and the CHANGELOG, extend the limit's inline history, and update every claim citing the old number (grep it); missing any = finding. (c) Was a message, feature or check shortened or dropped in a change that also brought a measured value just under its limit? = finding: the decision the gate exists to force was dodged. (d) Headroom, measured vs limit, for each: slack well past noise (>5%) = follow-up to ratchet down; under ~1% = report it, so the next change meets a decision rather than a surprise.`,
  dryness: `1. Did the code get NET LARGER? (git diff --stat, source lines) YES -> judgement, triggered: what does the size buy? Could it be smaller without losing function?
2. Does new code duplicate an existing path? (search for the same shape: helper names, near-identical blocks, a second implementation of one behavior) YES -> unify, or record the keep-decision; a structural twin cannot be deferred without one.
3. New abstraction with fewer than two real consumers? (count call sites) YES -> premature generalization, flag.
4. Does an existing copy-pair show drift? (diff the twins) Drift = a correctness bug wearing two addresses; report both copies. Often NEITHER copy is right: list, per copy, the guards (edge cases) and optimisations (fast path, cache, early exit) it has that the others lack. The merge is the UNION: every guard, the better optimisation or both. An optimisation that depends on a guard elsewhere (a cache only safe because something invalidates it) moves with that guard or not at all.
5. Is a merge a router in disguise? (does the shared helper take a mode flag or the caller's identity and branch into per-caller bodies?) YES -> the copies are still there behind an if; finding. Branching on DATA is fine; on WHO IS CALLING is the smell. Never grade a dedupe by bytes saved (gzip hides nearby repeats).`,
  docs: `0. NAIVE READ FIRST. Before opening any source, running any example or reading the diff, read each changed doc as a newcomer who has only that document: does it say what the thing is and who it's for, in what order you'd need it, without undefined terms, missing steps, contradictions or references to things it never introduces? Report what a first-time reader trips on. ONLY IF it works as a standalone document do the deeper gates below; if it doesn't, that is the finding and deeper checking of a document nobody can follow is wasted. (A deep pass anchored in the details misses what a naive reading sees at once.)
1. Do generated docs regenerate clean? (build, then git diff --exit-code)
2. Did the public surface change (export/.d.ts diff)? Each new surface: named in a consumer-facing doc? REACHABLE from the error/warning a user hits when they have the problem it solves?
3. CHANGELOG entry for this version? (Tier 0 answers this — trust its output.)
4. Security-relevant fix? -> does the entry name the affected SHIPPED versions?
5. Anything deprecated? -> warns once and names its replacement?
6. Is what SHIPS intact? (pack the tarball; README, llms.txt and the docs they link are in it and their links resolve there)
7. Was every example this release touched EXECUTED without error or warning? (fact: name the lane, or say none runs it)
8. Anything removed or renamed? -> grep docs, examples and completions for the old spelling; is there a guard against it coming back?
9. Do README, llms.txt, package.json metadata and the site agree on URLs and version? Does every size, timing or count a doc states match today's measurement? (a stale number is a wrong claim) Is a breaking change named in the index a reader or agent sees first, not only on its page?
10. Any prose claim a reader will act on (security, data loss)? -> pinned by a test?
11. Any new option, attribute, directive or flag? -> is a misplaced or misspelled one reported, or silently ignored?`,
  coverage: `1. Was the suite RUN and the output READ?
2. Any failing or skipped test? Each is IN SCOPE — hard rule, no dismissals.
3. For each bug fix: does a failing-first regression test exist? (verify it fails pre-fix where feasible)
4. For each NEW test or check: has it been SEEN RED? A check nobody has seen fail is not a check.
5. Any skip-guard or early return that can never un-skip? Green != ran.`,
  dx: `1. Did public APIs change (exported surface / built .d.ts diff)? NO -> skip to gate 8.
2. For each changed symbol: additive or breaking? (fact, per symbol)
3. Every new API documented — and reachable, not just present?
4. Any API deprecated? -> warns once, names the replacement, migration explained AND reachable from the installed artifact?
5. Is the surface BIGGER (count exported symbols before/after)? YES -> judgement, triggered: justified? Could it be smaller without losing functionality?
6. Are new names consistent with the existing API's style and vocabulary? A word meaning two things across the surface = finding. (Scope: the new names only.)
7. Breaking? -> four facts, any missing one = finding: justified beyond what a deprecation could buy / version reflects it / CHANGELOG names exactly what broke / migration notes reachable from the artifact.
8. Any new log/console output? Each line: does it change what a reader would DO? NO -> spam, finding.`,
  ecosystem: `1. Does the diff contain a workaround, pin, defensive unwrap, or hand-rolled copy of something an upstream should provide? Each -> name the upstream + the missing seam; disposition = FILE AN ISSUE, never a silent workaround.
2. Enumerate open incoming asks (the board's project list if enrolled, else gh issue list). Does EVERY one have a disposition (fixed-by-this-release / still-open / stale)?
3. Cross-check every gate-1 workaround against the incoming list — is there already an issue for it?
4. Breaking or tightening? -> MEASURE the consumer footprint (downloads + dependents + owner knowledge); grade severity against the measured base, both directions.`,
  practices: `1. Did the practices move under this project? (git log --since last release on the practices checkout) Each change touching this project -> dispositioned: adopted / already compliant / deliberately diverging (recorded).
2. Does a prior lens-8 write-back exist? -> does it name its commit range, and has anything landed after it? Stale claim = finding.
3. Did this release contradict or vindicate a documented practice? (judgement, triggered by an OBSERVED divergence — name the practice and the observation.) A documented practice that was BROKEN here -> the finding is the missing check, and the prose it replaces.
4. Read reviews/AAR.md entries since the last pass — this lens is where their analysis happens. Deterministic triggers: a recorded blocker->fix->blocker cycle (-> ask WHY the review didn't frame the class the first time, and WHY the fix didn't close it); recurring friction lines (-> tooling opportunity); a lens returning zero findings twice running (dead weight, or nobody looked — say which); a check that fired but has never been seen red.`,
  security: `1. Does the Tier 0 security surface say NONE (or, without it, does the diff change no source, manifest, workflow or host-integration doc)? YES -> say so; done. Otherwise -> whole-subsystem depth over every surface it lists (holes are latent; diff size is irrelevant).
2. For each reachable surface: who can hit it, from where, unauthenticated? (fact)
3. Every gate: fail-open or fail-closed? (fact, per gate; fail-open = finding)
4. Is each surface a closed set pinned by a test that fails on a new member? (fact; a second instance of a class without one = finding)
5. What runs before any budget applies, and is it linear in attacker-controlled size? (fact)
6. Does every boundary crossing copy exactly what was read, with no getter, Proxy trap or toString reachable from a check? (fact)
7. Did a security-relevant default, a dependency on the path, or a retention (memo, cache, recorder) change? (fact, each)
8. Is caller-supplied source executed outside the sandbox anywhere the diff touches? (fact)
9. Does each remediation in the diff open the same class again? (fact)
10. Was a fixed hole in shipped versions? -> range named, deprecated, advised? (fact)
11. Did the diff touch CI/publish/release? -> credential isolation and pinning (fact)
12. Is the hostile-input class covered by a test, not just the happy path, and is each class you tried recorded in \`tried\`? (fact)`,
  store: `1. Past outcomes: is there a record of earlier review rounds (rejections, replies, notes as sent)? YES -> for each, is its CLASS (not just its instance) clean on this build? Each that isn't = finding.
2. Mechanical facts (run the store doctor if there is one; otherwise grep and fetch): (a) another platform named in the strings this build shows, in every language, or in the listing; (b) TestFlight, beta, coming soon or placeholder text in the strings, the listing, or the pages the listing links, fetched LIVE (a clean repo with a stale deploy still fails: the reviewer reads the live page); (c) each listing URL answers with what it names (not the web app's catch-all, not a 404); (d) the review notes in the store record are the repo's current notes; (e) every picture that gets uploaded (screenshots, purchase review shots) meets the store's asset rules: no alpha channel, a size its slot takes. Run the WHOLE test suite, not only the store tests. Each hit = finding. A difference between the store record and the repo that the submission procedure lists as a pending manual step is not a defect in itself: the finding is whether a check confirms the step before Resubmit (a pasted text was missed once while a reply claimed it).
3. Purchases: does the app sell anything? NO -> skip. YES -> in EVERY state (before purchase, price not yet loaded, product not served, after purchase, signed out, offline) and at iPad width: title, length, price, renewal terms, Restore, and working Terms of Use and Privacy Policy links; nothing sold or pointed to outside the store. Each gap = finding. The notes' claims must hold in the degraded states too, and every control a reviewer can reach on ONE device (no second device, no existing account) must either work alone or be explained in the notes.
4. Accounts: can the app make an account or sign in? YES -> deletion in the app; Sign in with Apple wherever another provider's login is offered; the notes say how a reviewer reaches every gated feature. Each gap = finding.
5. Others' content: does the app show directories, charts, catalogs, media or data it didn't make? YES -> each source named, each a published API or the publisher's own feed used as its terms allow, nothing scraped from a platform owner's site, no rankings derived from it; the notes name the sources; a statement of authorisation exists. Each gap = finding.
6. Territories: does the category or content need a permit in a territory offered (China mainland: news, religious, books, magazines; games)? YES and no permit -> finding: drop the territory.
7. Privacy and platform: App Privacy / Data safety answers vs every endpoint the code calls, judged against the store's OWN data-type definitions, quoted (Apple's Product Interaction includes listening data and saved places); the repo keeps ONE record of the answers as entered (two that disagree = finding), and since the API can't read them, confirming them is always a person's checklist item; the privacy manifest (PrivacyInfo.xcprivacy) lists every required-reason API the build and its SDKs use; a purpose string for every permission used, in every language; each background mode and entitlement used for what it declares; ATS exceptions explained in the notes; iPad sizes or full screen declared; the announced SDK minimum. Each mismatch = finding.
8. Google Play only. Does this build go to Google Play? NO -> one line. YES -> Play's numbers move every year, so read each rule on Google's own page today and quote it, never from memory (support.google.com/googleplay/android-developer, developer.android.com/google/play/requirements). Judge the MERGED manifest of the bundle to be uploaded: libraries add permissions and services the source manifest doesn't show. (a) Upload: target API level at or above today's minimum; every native library has a 64-bit build that supports 16 KB pages; versionCode above every one Play holds for this app on any track; release notes at most 500 characters in each language. (b) Accounts: where one can be made, deletion in the app AND a public web page for it, fetched live, that names the app or its developer (people who have uninstalled need it too). (c) A privacy policy linked in the listing and in the app, even if the app collects nothing; Data safety counts what every SDK sends. (d) Permissions: each one in the merged manifest is used, and each restricted one (precise or background location, SMS and call log, photos and videos, all files, all packages, exact alarms, full-screen intent, installing packages) is needed by a core feature; AD_ID is there only if the app or an SDK uses the advertising ID. (e) Foreground services: each type does what it declares, started by the user. (f) App links: assetlinks.json, fetched live, holds Play App Signing's SHA-256 (the upload key's is a different one) and no debug key's. (g) A build with tester unlocks or debug switches goes to the internal track only. (h) Nothing in the app or the listing leads to another way to pay, unless the app is enrolled in Google's program for that region. Each gap = finding. What only the Play Console shows is a not-done line each, naming the page the owner must check: the Data safety answers; App content (ads, how a reviewer gets into gated parts, target audience, content rating, whatever else it asks); each foreground service type's declaration, with its video; and, before a first production release from a personal account made after 13 November 2023, the closed test (12 testers opted in for 14 days in a row).
9. Judgement, triggered only by gates 1-8 firing or by a guideline that plainly applies: would a reviewer have to ask about it? If the notes don't already answer it, that is a finding (major): pre-answer it. Calibrate: weigh what App Review has already seen across earlier rounds without citing it, and check precedent (comparable approved apps, their ratings and categories) before raising a rating or content finding.`,
  'blast-radius': `1. Does the diff write, spawn, bind, kill, or delete ANYTHING outside the repo? (grep the diff: homedir, ~/, /usr/local, .local/bin, XDG_, process.kill, spawn, listen, out-of-repo writes, deletion paths) NO -> the harm half closes in ONE LINE; do not manufacture findings.
2. YES -> enumerate the footprint; each item through the six done-right criteria (mostly facts: predicate stated? self-terminating? receipt written? opt-out documented?).
3. Does the TEST SUITE touch any of it? Check even when the diff doesn't touch tests.
4. Benefit half, triggered: does the diff fix a bug, work around a dependency, or copy a policy? Each -> captured or leaked (fixed where every consumer benefits? workaround filed upstream? does the copy sever propagation?)`,
}
/*
Gate 0, the BIG PICTURE (owner, 2026-10-06): before any detailed gate, one cheap wide look that
can end the lens at once. A reviewer deep in the details stops seeing the whole — the deep docs
lens missed what a naive reading caught instantly (tjs-lang). If gate 0 fails, that IS the
finding: report it as a blocker and stop, because careful checking of something broken at this
level is wasted, and the fix will change what the detailed gates would have looked at.
*/
const BIG_PICTURE = {
  correctness: `Does the headline thing work at all? Build it and run or drive the main changed behavior once, the way a user would. If it doesn't build, doesn't start, or the headline behavior is plainly wrong, stop here.`,
  efficiency: `Look at the printed numbers first (bundle size, build time, suite time). Did any of them jump by a large factor? If so, stop here: that is the finding.`,
  dryness: `Is the size of the change out of proportion to what it does, or is there an obvious second implementation of something that already exists? If so, stop here.`,
  docs: `(Gate 0 for docs is the naive read, below.)`,
  coverage: `Run the suite. Is it red, or did it run zero tests (or far fewer than before)? If so, stop here: nothing about coverage can be judged until it runs green.`,
  dx: `Be a newcomer: from a fresh clone, do the install and start steps the README gives work, and can you tell from the CHANGELOG what changed and whether it breaks you? If not, stop here.`,
  ecosystem: `Is a consumer blocked RIGHT NOW by something filed against this repo (an open blocker, an unanswered question)? If so, that outranks everything else in this lens: report it first.`,
  practices: `Did the process leave its record (the review report filed, an after-action entry for the last release)? If the record is missing, say so first: there is nothing to review the process against.`,
  security: `Scan the whole diff once for the obvious: a secret or token, a new unauthenticated endpoint or listener, a permission widened, a check removed. If you find one, stop here.`,
  'blast-radius': `Is there an obviously destructive or machine-wide action without a guard (rm -rf, a kill, a global install, a write under the home directory)? If so, stop here.`,
  store: `Does this repo ship an app through the App Store or Google Play (a tosijs-native config with an iOS or Android target, an Xcode or Gradle project, a store listing or review record)? NO -> this lens closes in one line. YES -> say which store or stores this build goes to: a rule only the other store has closes in one line. Then launch the build about to be submitted as a reviewer would (fresh install, no account, an iPad as well as a phone where it runs on both) and follow the listing's description once: if it crashes, shows a placeholder, or doesn't do what the first screenshot says, stop here.`,
  idiom: `Does the diff touch UI code (components, screens, anything that creates or writes DOM, in .ts, .js or .tjs)? NO -> this lens closes in one line. YES -> stand back from the diff: is the UI built once and bound to state, or is it rebuilt or re-rendered wholesale when state changes? If it's the latter, stop here: the detailed gates would only list symptoms of that.`,
}
LENSES.forEach((l) => {
  if (BIG_PICTURE[l.key] && CASCADES[l.key])
    CASCADES[l.key] = `GATE 0 — BIG PICTURE, before anything else: ${BIG_PICTURE[l.key]}\n` + CASCADES[l.key]
})
LENSES.forEach((l) => {
  if (CASCADES[l.key])
    l.checks =
      `CASCADE — answer the facts IN ORDER; each "no" closes its branch; judgement fires only where its trigger fact fired. "No findings" must mean "the gates answered no", never "nothing occurred to me" — state which gates closed on fact.\n${CASCADES[l.key]}\n\nFULL CRITERIA (rationale and evidence for the gates):\n` +
      l.checks
})

// Fold the retired DRY/DX lenses into the survivors as framings (27% duplicate rate;
// DX never originated a blocker — 2026-09 audit). Structural-twin DRY lives in Tier 3.
const FOLDED = {
  correctness: `\n- DIFF-LEVEL DRY AS CORRECTNESS: a copy-paste that has already drifted is a correctness bug wearing two addresses — report the drift AND name both copies. New near-duplicate logic in the diff: flag it once, here.\n- DX AS CORRECTNESS: emitted types that lie (required->optional drift), error messages that misdirect, a footgun reintroduced — report as the defects they are.`,
  'blast-radius': `\n- STRUCTURAL DUPLICATION AS SEVERED PROPAGATION: if the diff adds or entrenches a parallel code path / structural twin (two implementations of one behavior), report it HERE with the propagation argument — and note it CANNOT be deferred without a recorded keep-decision (structural twins compound: every future fix must land twice).`,
}
LENSES.forEach((l) => { if (FOLDED[l.key]) l.checks += FOLDED[l.key] })
// Lenses the Tier 0 facts rule out: `LENS store: skip — <why>`. A lens asked for by name (tier
// 'store' or 'idiom') always runs, and without the facts every lens in the tier does.
const LENS_SKIPS = {}
for (const m of String(opts.securitySurface || '').matchAll(/^LENS (store|idiom): skip — (.+)$/gm))
  if (m[1] !== tier && (TIERS[tier] || TIERS['pre-minor']).includes(m[1])) LENS_SKIPS[m[1]] = m[2]
const activeLenses = LENSES.filter((l) => (TIERS[tier] || TIERS['pre-minor']).includes(l.key) && !LENS_SKIPS[l.key])

const SEVERITY = ['blocker', 'major', 'minor', 'nit']

const FINDINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lens', 'gates', 'findings'],
  properties: {
    lens: { type: 'string' },
    // Every gate in the lens's cascade gets a line. tosijs-3d 0.8.15: the docs lens was told
    // to pack the tarball, did not, and nothing in its output said so; two more gates left no
    // trace either way. A gate that was skipped must be visible, or "no findings" reads as "checked".
    gates: {
      type: 'array',
      description: 'one entry per numbered gate in your cascade, including gate 0, in order',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['gate', 'status'],
        properties: {
          gate: { type: 'string', description: 'the gate number and a few words naming it' },
          status: { type: 'string', enum: ['checked', 'not-applicable', 'not-done'] },
          note: { type: 'string', description: 'what you ran or read (checked), or why (not-applicable / not-done); one line' },
        },
      },
    },
    // The security lens's evidence: what was actually tried. Other lenses leave it out.
    tried: {
      type: 'array',
      description: 'security lens only: one entry per hostile-input class you exercised',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['surface', 'inputClass', 'inputs', 'result', 'pinnedBy'],
        properties: {
          surface: { type: 'string' },
          inputClass: { type: 'string' },
          inputs: { type: 'string', description: 'the concrete inputs, or the generator' },
          result: { type: 'string' },
          pinnedBy: { type: 'string', description: 'file › test name of the standing test, or "none"' },
        },
      },
    },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'title', 'file', 'failureScenario', 'recommendation'],
        properties: {
          severity: { type: 'string', enum: SEVERITY },
          title: { type: 'string', description: 'one-sentence statement of the issue' },
          file: { type: 'string', description: 'repo-relative path, or "(cross-cutting)"' },
          line: { type: ['integer', 'null'] },
          failureScenario: {
            type: 'string',
            description: 'concrete inputs/state -> wrong outcome; for non-correctness lenses, the concrete cost/risk',
          },
          recommendation: { type: 'string', description: 'what to do about it' },
          severityUncertain: {
            type: 'boolean',
            description: 'true if you are not confident the severity label is right (e.g. "this minor might really be a blocker") — uncertain findings get verified regardless of label',
          },
        },
      },
    },
  },
}

const VERDICT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'reasoning'],
  properties: {
    verdict: { type: 'string', enum: ['confirmed', 'plausible', 'refuted'] },
    reasoning: { type: 'string' },
    adjustedSeverity: {
      type: ['string', 'null'],
      enum: ['blocker', 'major', 'minor', 'nit', null],
      description: 'set only if the original severity was wrong',
    },
  },
}

const REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['recommendation', 'summary', 'reportMarkdown'],
  properties: {
    recommendation: { type: 'string', enum: ['GO', 'GO_WITH_FOLLOWUPS', 'BLOCK'] },
    summary: { type: 'string' },
    blockerCount: { type: 'integer' },
    reportMarkdown: { type: 'string', description: 'full formatted review report, ready to save/paste' },
  },
}

const GAPS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['gaps'],
  properties: {
    gaps: {
      type: 'array',
      items: { type: 'string', description: 'a subsystem, claim, or lens that was NOT adequately reviewed' },
    },
  },
}

const READONLY = `You are REVIEWING, read-only. Do NOT edit, write, or create any file, and do NOT run any mutating command (no git add/commit/push/checkout/stash, no formatter). Running the test suite (\`bun test\`) or a read-only build to OBSERVE results is fine — just don't commit or hand-edit anything.${
  opts.repoDir
    ? `\n\nIMPORTANT: the repository under review is \`${opts.repoDir}\` — NOT the session's default working directory. cd there first; run ALL commands (git, bun, file reads) against that directory.`
    : ''
}`

const reviewPrompt = (lens) =>
  `${READONLY}

You are the **${lens.title}** reviewer in a pre-release review of THIS repository.

Scope: run \`${diffCmd}\` and \`git diff --stat ${base}...HEAD\` to see everything that changed since the last release (base = \`${base}\`). Read the changed files, and the tests/docs/config around them, as needed for real judgment. GENERATED OUTPUT IS NOT UNDER REVIEW: where \`dist/\`, \`docs/\` or similar are build output in this repo (check the build script; in some repos \`docs/\` is hand-written source and IS under review), read the source diff with them excluded, e.g. \`git diff --stat ${base}...HEAD -- . ':!docs' ':!dist'\`. The tree that ships is built at release time, so stale committed artifacts are a release-step concern, not a finding. Only the docs lens reads generated output, and only to check it regenerates clean and that the packed tarball is intact.${
    bump === 'major' ? ' This is a MAJOR release — also review the whole affected subsystems, not only the diff.' : ''
  }

FIRST run \`git rev-parse --short HEAD\` and make "reviewed at <sha>" your first gate line: the tree can move during a review (practices/review.md, "Record the commit each lens reviewed").${
    cycleClass
      ? `\n\nTHIS REMEDIATION CLAIMS A CLASS: "${cycleClass}", enumerated by ${cycleClassTest}. A fix led to a blocker last round, so check through your lens that the class is closed, not the instance: does the test find the members by parsing the source (a new member fails it), does a member it misses exist, and did the commit delete the single-case tests it replaces (a leftover is a minor finding)?`
      : ''
  }

Review ONLY through the ${lens.title} lens:
${lens.checks}

REVIEW THE CODE AS WHAT IT IS — not as a deficient version of the mainstream thing it resembles. tosijs is NOT a deficient React (observant, not reactive: static-by-default DOM, pin-point updates, no re-render, no diff); tjs is NOT a deficient TypeScript. The stack's divergences from mainstream convention are DELIBERATE — they are the product — and a finding whose remedy is "make it more like React / TypeScript / the usual convention" is presumptively an imported prior, not a defect. To report such a finding you must ground it in a CONCRETE FAILURE SCENARIO in this stack or a documented principle of this stack (practices/observant-model.md, practices/model-priors.md, the project's own docs) — "this differs from what <mainstream tool> does" is not a failure scenario. (A deliberate divergence is not self-justifying either: if it causes a MEASURED problem here, report that on the measurement.)

ACCOUNT FOR EVERY GATE. In \`gates\`, list each numbered gate of your cascade (gate 0 included) as checked, not-applicable or not-done, with one line saying what you ran or why not. "not-done" is an honest answer and costs nothing; a gate left off the list, or marked checked when you only reasoned about it, is the failure. "checked" means you ran the command or read the thing.

Report concrete, ranked findings. Each finding needs a real failure scenario (or, for non-correctness lenses, the concrete cost/risk) and an actionable recommendation. Prefer a few high-signal findings over an exhaustive dump; if the diff is clean on this lens, return an empty findings array. Severity: blocker (must fix before release) / major / minor / nit. BLOCKER IS A STATUS, NOT A SEVERITY: it means only "the release waits for this" — a typo'd name in docs can be a blocker without being poor work. Report blockers without moral weight; do not frame them as failures of whoever wrote the code. For each blocker, ALSO state its RE-REVIEW SCOPE: which lens(es) must re-examine what after the fix — default "correctness + blast-radius over the remediation diff only"; for mechanical fixes (typo, missing entry) say "Tier 0 only" so the cheap case stays cheap. If you are not confident in a severity label — especially "this minor might really be a blocker" — set severityUncertain: true so it gets adversarially verified regardless of the label.`

const verifyPrompt = (f, lens) =>
  `${READONLY}

Adversarially verify ONE finding from the ${lens.title} pre-release reviewer. Default to skepticism: try to REFUTE it by inspecting the actual code (run \`${diffCmd}\`, read the file, check callers/tests).

Finding: "${f.title}"
File: ${f.file}${f.line ? ':' + f.line : ''}
Claimed failure/cost: ${f.failureScenario}
Claimed severity: ${f.severity}

Return: confirmed (real, reproducible as described), plausible (likely real but you couldn't fully confirm), or refuted (not a real issue, or already handled). Set adjustedSeverity only if the claimed severity is clearly wrong.

REFUTE any finding whose only support is conformance to mainstream prior art (React/TypeScript/convention) rather than a concrete failure in THIS stack — this stack's divergences are deliberate (practices/observant-model.md, practices/model-priors.md), and the review channel must not re-import the patterns the design rejects. A finding grounded in a measured problem stands regardless of whether the code is conventional.`

// ---- phase 1+2: review each lens, verify its findings as they land ----------
phase('Review')
const gateLog = {}
const triedLog = {}
const reviewed = await pipeline(
  activeLenses,
  (lens) =>
    agent(reviewPrompt(lens), {
      label: `review:${lens.key}`,
      phase: 'Review',
      schema: FINDINGS_SCHEMA,
      agentType: 'general-purpose',
    }),
  (result, lens) => {
    gateLog[lens.key] = (result && result.gates) || null
    if (result && result.tried) triedLog[lens.key] = result.tried
    return parallel(
      (result && result.findings ? result.findings : []).map((f) => () => {
        const tagged = { ...f, lens: lens.key }
        // Only spend an adversarial verification where the verdict can change the release
        // decision (see VERIFY_SEVERITIES above). Everything else ships reported-but-unverified.
        if (!shouldVerify(f)) return Promise.resolve({ ...tagged, verdict: null })
        return agent(verifyPrompt(f, lens), {
          label: `verify:${lens.key}`,
          phase: 'Verify',
          schema: VERDICT_SCHEMA,
          agentType: 'general-purpose',
        }).then((v) => ({ ...tagged, verdict: v }))
      })
    )
  }
)

const all = reviewed
  .flat()
  .filter(Boolean)
  .map((f) => ({
    ...f,
    severity: (f.verdict && f.verdict.adjustedSeverity) || f.severity,
    verified: !!f.verdict,
    refuted: !!(f.verdict && f.verdict.verdict === 'refuted'),
  }))

// Findings that stand: everything not refuted. Unverified findings (minor/nit, and majors in
// fast mode) are kept and marked, so nothing silently vanishes.
const survived = all.filter((f) => !f.refuted)

// Refuted findings are NOT discarded. A finding a competent reviewer raised in good faith is
// valuable even when it's literally wrong: the usual reason a careful reader believed a false
// thing is that the truth is undiscoverable — a docs, naming, or surfacing gap. That
// second-order finding is real, and throwing it away because the first-order claim was
// "strictly speaking wrong" is the exact waste this step exists to avoid. Triage mines them.
const refuted = all.filter((f) => f.refuted)

const blockerCount = survived.filter((f) => f.severity === 'blocker').length
const verifiedCount = survived.filter((f) => f.verified).length
log(`${survived.length} findings (${blockerCount} blockers; ${verifiedCount} adversarially verified, ${survived.length - verifiedCount} reported-but-unverified — depth=${depth})`)

// ---- phase 3: completeness critic (major only) + triage/report ---------------
phase('Triage')
let gaps = null
/*
Keyed to the TIER, not to `bump`. Gating this on `bump === 'major'` was the
version-letter trigger the 2026-09 audit retired: it made the strongest pass
available only to whoever had already decided to call the release major, and two
recorded gate-dodges came from choosing the letter first. `pre-minor` is the
pre-tag gate whatever letter the release ends up wearing, so the critic runs there.

It is also told which lenses ACTUALLY ran. The old prompt hardcoded all nine, so
under a narrower tier it asserted that docs, coverage, DX, ecosystem and practices
had been covered — suppressing the very gaps it exists to find.
*/
if (tier === 'pre-minor') {
  const ranNames = activeLenses.map((l) => l.key).join(', ')
  const poolNames = LENSES.map((l) => l.key).join(', ')
  gaps = await agent(
    `${READONLY}\n\nYou are the completeness critic for a pre-tag release review. EXACTLY these lenses ran over \`${diffCmd}\`: ${ranNames}. These did NOT run this time: ${poolNames.split(', ').filter((k) => !ranNames.includes(k)).join(', ') || '(none)'} — their concerns are covered by the Tier-0 script or deferred to the quarterly audit, so do not simply re-report them wholesale, but DO name anything they would have caught that actually matters here.\n\nFirst check the DIFF BASIS itself: is \`${diffCmd}\` the change that is about to ship? A dirty working tree or a wrong base ref means the lenses reviewed the wrong thing, and that is the single most important gap you can report.\n\nThen inspect the diff and repo and name what was NOT adequately reviewed — an untouched-but-affected subsystem, an unverified claim, a public-API surface or migration path nobody checked. Be specific and short.`,
    { label: 'completeness-critic', phase: 'Triage', schema: GAPS_SCHEMA, agentType: 'general-purpose' }
  )
}

const report = await agent(
  `${READONLY}

You are the release manager triaging a pre-release review of THIS repo (base \`${base}\`, ${bump} bump, verify depth=${depth}).

Findings (JSON). Each has a \`verified\` flag: true = adversarially verified (a skeptic tried to refute it and failed); false = reported by the lens but NOT independently verified. By design we only spend verification where it changes the release decision — every blocker is verified; ${depth === 'fast' ? 'majors and below are not' : 'majors are too; minor/nit are not'}. An unverified finding is a lead, not a confirmed defect: never let one drive the verdict, and MARK IT as unverified in the report (e.g. "(unverified)") so the reader knows to sanity-check it before acting.
${JSON.stringify(survived, null, 2)}
${refuted.length ? `
Findings a skeptic REFUTED (the first-order claim is false — do NOT report these as defects):
${JSON.stringify(refuted.map((f) => ({ title: f.title, lens: f.lens, why_refuted: f.verdict && f.verdict.reasoning })), null, 2)}
Mine these briefly: a competent reviewer believing a false thing often means the truth is undiscoverable — surface that as a docs/naming follow-up (minor); if the refutation reveals no gap, drop it silently. Not a quota.` : ''}

Gates each lens accounted for (null = the lens returned no account, which is itself a gap):
${JSON.stringify(gateLog, null, 2)}
In the report, under a heading "Gates not done", list every gate marked not-done and every lens with no account, each with its reason. Do not describe a lens as clean if any of its gates is not-done: say what was and was not checked. A not-done gate does not block by itself; it is named so the owner can decide.
${activeLenses.some((l) => l.key === 'security') ? `
SECURITY RECORD. End the report with a section "Security record", written for an auditor (ISO 27001 A.8.29). It contains: the range reviewed (${base}...HEAD) and how scope was derived (${opts.securitySurface ? 'the Tier 0 surface below' : 'no Tier 0 surface was provided — say so'}); per surface, the hostile-input classes tried, with inputs, result and the standing test that pins each (from the log below); findings with severity, how each was verified, and disposition (fix commit, or card plus the reason for deferral and a residual-risk sentence); what was NOT tested and why (not-done security gates); and provenance (this skill, the reviewing model, the date). Say plainly that a model review is one non-repeatable pass with a known false-negative rate, and that the standing security tests and the release attestation are the stronger evidence.
${opts.securitySurface ? `Tier 0 surface:\n${opts.securitySurface}\n` : ''}What the security lens tried:
${JSON.stringify(triedLog.security || null, null, 2)}` : ''}
${gaps ? `\nCompleteness gaps (major release):\n${JSON.stringify(gaps.gaps, null, 2)}` : ''}

Produce a triaged report:
- Dedupe near-identical findings across lenses; keep the sharpest wording.
- Group by severity; within a group, correctness/security first.
- Recommendation: BLOCK only for a confirmed finding that is (a) rated blocker by its lens, or (b) a functional defect in a security subsystem (auth, RBAC, sandbox/VM, install) or an irreversible action (data loss, a published promise broken). Do NOT promote majors to a block, and never block on a missing test, a docs line, or a follow-up carried from an earlier review: those are GO_WITH_FOLLOWUPS items that stay in the report. If this run is a RE-REVIEW of a remediation, block only on a functional defect IN the remediation, and keep the report to the delta (what changed since the last report), a screen at most. GO_WITH_FOLLOWUPS if only non-blocking findings remain; GO if clean. MAJORS ARE FIXED, NOT DEFERRED: under GO_WITH_FOLLOWUPS, put every verified major under a heading "Fix before the tag", each with the check that clears it (a test that fails with the fix reverted, a driven scenario, or, where only a person can judge it, a test checklist item for the owner); these need no re-review. A verified major may go under "Deferred majors" only with the concrete reason it cannot be fixed now (needs a device, an upstream change, an owner decision). An unverified major is listed as "verify or fix", never simply filed. MINORS AND NITS STAY IN THE REPORT: list them as unchecked lines marked unverified under "Report only"; they are not filed as cards, and the remediation fixes the blockers and verified majors only. START the report with an "Owner needs to read" line: either "nothing: no blocker, no deferred major, no gate left undone" or the list of exactly those items. Shipping and letting consumers adopt it finds the remaining issues faster than another round here.
- Never silently drop a finding — deferred ones must appear as explicit follow-ups.
- **A failing test is never dismissed as "pre-existing" or "not caused by this change."** Any red/skipped test in the coverage findings must appear in the report — fixed if easy, otherwise flagged as a follow-up that is still scheduled, never waved away.
- **ROUTE BY LENS — findings do not all belong in the same place.** Put each follow-up under the right destination heading:
  - lenses correctness/efficiency/dryness/docs/coverage/dx/idiom/security -> blockers and verified majors are fixed now; a deferred major or an unfixed security finding is filed to this repo's board (\`TODO.md\` if it isn't on the board); minors and nits stay in the report.
  - lens **ecosystem** -> **filed with the OWNING project** (name the tool and the missing seam): a task on its board if enrolled, otherwise an issue on its GitHub; GitHub-filed ones mirrored in this repo's \`UPSTREAM.md\`. NEVER a direct edit to another repo — agents stay in their own repo unless the human signs off. Also list any incoming open issues this release should have addressed or should now close.
  - lens **practices** -> a change to the shared \`tosijs-coding-practices\` repo (name the doc), and/or this repo's CLAUDE.md/AGENTS.md for an instruction; a ruling or history goes in this repo's DECISIONS.md, read when relevant (CLAUDE.md has a size budget: release-doctor's instructions budget).
- **ecosystem and practices findings rarely BLOCK** — they compound. Do not let them drag the verdict to BLOCK unless something is actively broken; but never drop them either.

reportMarkdown must be a complete, ready-to-read report: a one-line verdict, a per-lens summary, the blockers, then follow-ups as checkbox lines **grouped by destination** (this repo's board or \`TODO.md\` / the owning project's board or GitHub / shared practices / report only), then any completeness gaps.`,
  { label: 'triage', phase: 'Triage', schema: REPORT_SCHEMA, agentType: 'general-purpose' }
)

// The record tools/review-cycle.ts reads on the next run, and the findings-per-round table, are
// written here by code: a model asked to copy them would drift.
const record = {
  v: 1,
  head: cycleField('head') || null,
  base,
  tier,
  recommendation: report.recommendation,
  blockers: survived
    .filter((f) => f.severity === 'blocker')
    .map((f) => ({ lens: f.lens, file: f.file, line: f.line || null, verified: f.verified })),
  majors: survived.filter((f) => f.severity === 'major').length,
  minors: survived.filter((f) => f.severity === 'minor' || f.severity === 'nit').length,
  ...(Object.keys(LENS_SKIPS).length ? { skipped: Object.keys(LENS_SKIPS) } : {}),
  ...(cycleOverride ? { override: cycleOverride } : {}),
}
const cycleSection = cycleText
  ? `## Review cycle\n\n\`\`\`\n${cycleText}\n\`\`\``
  : '## Review cycle\n\nNot checked: no `cycle` was passed, so whether a fix led to a blocker went unchecked. Run `tools/review-cycle.ts` before the next review.'
const skipSection = Object.entries(LENS_SKIPS).map(([key, why]) => `Lens not run: ${key} (${why}).\n`).join('')
const reportMarkdown = `${cycleOverride ? `**Re-review refusal overridden by the owner:** ${cycleOverride}\n\n` : ''}${report.reportMarkdown}\n\n${skipSection ? `${skipSection}\n` : ''}${cycleSection}\n\n<!-- review-record ${JSON.stringify(record)} -->\n`

return {
  base,
  bump,
  findingCount: survived.length,
  blockerCount,
  recommendation: report.recommendation,
  summary: report.summary,
  reportMarkdown,
}
