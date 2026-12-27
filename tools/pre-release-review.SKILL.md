---
name: pre-release-review
description: Run the tiered pre-release review over a substantive diff — Tier 0 is the mechanical `release-doctor` script, then independent adversarially-verified lens passes chosen by `tier` (always-on for any substantive change; pre-minor once per body of work before its tag; store before an App Store or Google Play submission; dx, idiom and quarterly by name) ending in a GO / GO-with-followups / BLOCK recommendation. Trigger on the WORK, not the version letter: run it for any substantive change, and before cutting any tag. Use when preparing a release, cutting a version, after remediating a BLOCK, or when the user asks for a release review / pre-release check. Part of the shared tosijs-coding-practices process (practices/review.md).
---

# Pre-release review

A structured, multi-lens release-gate review. It runs independent lens reviews over a diff,
**adversarially verifies** the decision-changing findings, and returns a triaged report with a
**GO / GO_WITH_FOLLOWUPS / BLOCK** recommendation.

**The lens set is chosen by `tier`, not by the version letter** (see step 5). Measured over 28
runs / ~1,100 findings: correctness + blast-radius produced 62% of blockers and every
irreversible one; ecosystem + practices produced **0** blockers in 28 runs at ~24% of finding
volume; the duplicate rate across lenses was 27%. So the cheap always-on tier carries the lenses
that block, and the compounding-but-never-blocking lenses moved to a standing quarterly job.
Which lenses each tier runs is written only in `TIERS` at the top of the workflow. Full data: `reviews/2026-09-practices-audit.md`.

Canonical process doc: `tosijs-coding-practices/practices/review.md` → "The tiered review
structure". This skill is the executable version of it.

## When to use

**Trigger on the work, not the version letter.** Two recorded gate-dodges came from choosing the
letter first and inheriting a weaker gate; the version number follows the narrative
independently (`releasing.md`).

- **Weight the review by what the change can do, not by habit** (owner, 2026-10-07:
  adoption finds deeper issues faster than more review). Three cases:
  - **Additive patch** (nothing public removed or changed, no security subsystem touched,
    no data migration): Tier 0 + `tier: "always-on"`, `depth: "fast"`. One pass, then
    ship. Consumers adopting it are the next reviewer.
  - **A coherent body of work** before its tag: `tier: "pre-minor"`, `depth: "full"`, once.
  - **Security subsystems, irreversible changes, breaking API** (sandbox/VM, auth, RBAC,
    install, data deletion or migration): always the full gate. Adoption finds what
    doesn't work; it doesn't find exploits or undo data loss.
  Tier 0 runs in every case: 0.6.5 was a patch that shipped a broken tarball.
- **An app's release is its upload, not a tag** (owner, 2026-12). Store apps ship build
  numbers several times a day and have no npm version to key a review on, so key it on the
  upload. Before a tester upload (TestFlight, Play internal testing) of a tree no review has
  covered: `tier: "always-on"`, `depth: "fast"`, over the diff since the last reviewed
  upload. Before a submission for store review: `tier: "pre-minor"` (which includes the
  store lens) over the build being uploaded. A tree already reviewed uploads as it is.
- **After remediating a BLOCK** — first answer out loud: **"did you solve the blocker
  problem writ large, or just fix what failed?"** Apply the class fix, or record the
  deferral explicitly (releasing.md "Say what you are NOT fixing"). Then **clear it the
  cheap way: the default is NOT another model review.** A blocker is cleared when the
  check its report named passes (a test that fails with the fix reverted, a driven
  scenario) plus Tier 0. Run a model re-review only when the blocker was in a security
  subsystem or its report asked for one, and then over the remediation diff only. **A
  re-review may block only on a functional defect in the remediation**; a missing test,
  a docs line or anything carried from before is a follow-up in the report, not a block. Its
  report is the delta, a screen at most. (Why:
  `reviews/2026-09-06-review-cost-measurement.md`.)
- **If a blocker fix led to another blocker, the next review is refused** until you commit
  the class file step 4 names (practices/review.md "The fix-led-to-a-blocker stop"). Only
  the owner can override.
- Whenever the user asks to "review before release", "do the release review", "pre-release
  check", etc.

**Before any model review, run Tier 0** — `bun tools/release-doctor.ts` from the project root.
It is free and mechanical, and ~20% of all blockers were script-detectable.

**Check the diff basis before any lens runs.** A dirty working tree means the lenses will review
the wrong thing: one recorded run reviewed a 13-line committed diff while the entire release sat
uncommitted, so nothing that shipped was reviewed. And reproduce any red suite from a **fresh
install** before treating it as a code defect — a stale `node_modules` has faked one twice.

## How to run it

1. **Confirm you're in the target git repo** and the working tree is committed (the review
   diffs against a release tag; uncommitted work should be committed or stashed first so the
   diff is meaningful). **Then freshen the inputs**: pull the practices checkout (a stale
   copy reviews with last week's rules and last week's release-doctor) and
   the incoming asks: this repo's board (`virta list "project:<this repo>"`, after `virta
   project onboard` imports new GitHub issues), or `gh issue list --state open` if the repo
   isn't on the board (incoming asks are review input — connect, don't re-derive).
   Why: development.md "returning-from-a-gap".

2. **Determine the base ref** (what to diff against — the last release):
   ```bash
   git describe --tags --abbrev=0 --match 'v*' 2>/dev/null || echo main
   ```
   Use that tag as `baseRef`. If the user named a base, use theirs.

   **`--match 'v*'` is load-bearing, and its absence is silent.** A bare
   `describe` returns the most recent tag of ANY kind, so a `checkpoint/*` tag
   (`practices/releasing.md` recommends cutting them before risky migrations)
   makes this resolve to the checkpoint and the review then diffs the wrong
   span. Measured in tosijs at 1.11.0: unguarded returned
   `checkpoint/1.11.0-pre-floorplan-0.5.0` — 3 commits — against a real release
   span of 54, so the review would have skipped the entire `describe()` security
   fix, the packaging change and the floorplan migration, and reported GO.
   Nothing fails; the report simply describes a change nobody is shipping.
   `bin/site.ts`'s own gz-delta emitter already guards this way.

3. **Determine the bump level** — `patch`, `minor`, or `major`. Infer from the intended
   version if known, otherwise ask the user. `major` adds a completeness-critic pass and
   widens review beyond the diff to affected subsystems.

4. **Sanity-check there's something to review:**
   ```bash
   git diff --stat <baseRef>...HEAD
   ```
   If empty, tell the user there's nothing to review and stop.

   **Then compute the security surface** (a fact, not a judgement):
   ```bash
   bun {{skill-dir}}/security-surface.ts --base <baseRef>
   ```
   Pass its whole output as `securitySurface` below. The security lens may skip its review
   only when this says `VERDICT: none`. Its `LENS store: skip` and `LENS idiom: skip` lines keep
   those reviewers from starting where they can't apply; the report names each one not run. If it warns that no `releaseDoctor.securityEntries`
   are declared, tell the user: the project should list its sandbox, auth and other boundary
   entry points in `package.json` (try them first with `--entries a.ts,b.ts`).

   **Then check the review cycle:**
   ```bash
   bun {{skill-dir}}/review-cycle.ts --base <baseRef>
   ```
   Pass its whole output as `cycle` below, whatever it says. It prints this cycle's findings
   per round. `VERDICT: REFUSED` means the last review blocked inside the previous fix: the
   workflow will return without running a lens. Find the class, commit the class file the
   output names (`Class:` and `Test:`, a committed test that enumerates the class by parsing
   the source), and run it again. If the class can't be stated now, file it with the plan
   and ship only what is sound. Add `--override "<their words, card #n>"` only when the owner
   has said so; the report then says it in its first line.

5. **Run the harness** — invoke the **Workflow** tool with the bundled script:
   ```
   Workflow({
     scriptPath: "{{skill-dir}}/pre-release-review.workflow.js",
     args: { baseRef: "<tag>", bump: "<patch|minor|major>", depth: "full",
             securitySurface: "<security-surface output>", cycle: "<review-cycle output>" }
   })
   ```
   The report ends with a **Security record** (scope and how it was derived, the hostile
   inputs tried and the tests that pin them, dispositions, what was not tested). Commit it
   with the review report: it is the audit evidence that security testing happened.
   It fans out the selected tier's lens reviewers in parallel, verifies the decision-changing
   findings adversarially, then triages. Runs in the background; notifies you when done.

   **`depth` controls cost, and it's the knob to reach for when iterating.** Verification is
   ~70% of the run, so within a tier it scales by how much it verifies, not by cutting
   lenses:
   - `depth: "fast"` — verify **blockers only**; majors and below ship reported-but-unverified.
     ~60% cheaper. This is the **every-iteration** check: "am I about to embarrass myself?"
   - `depth: "full"` (default) — verify **blocker + major**. The **pre-tag** gate. ~35% cheaper
     than the old verify-everything behavior; minor/nit are never adversarially verified.

   **`tier` selects the lens set** (reviews/2026-09-practices-audit.md D2); the set per tier
   is `TIERS` in the workflow, and this list says when to run each. Run
   `bun tools/release-doctor.ts` (Tier 0, free, mechanical) before ANY model review:
   - `tier: "always-on"` + `depth: "fast"` — for any substantive change; never keyed to the version letter. Security exits in one
     line when the diff touches no security surface; idiom doesn't start when no changed file is UI code.
   - `tier: "pre-minor"` (default) + `depth: "full"` — the once-per-coherent-body-of-work gate. Re-reviews after remediation scope to the
     remediation diff only, per each blocker's stated re-review scope. The store lens doesn't
     start in a repo that ships no App Store or Google Play app.
   - `tier: "store"` — the **store** lens alone: before any submission or resubmission to
     the App Store or Google Play, over the build about to go. It reviews the store-facing
     whole (the strings in every language, the flows, the listing, the pages it links as
     served, the review notes), not the diff, and names every guideline a reviewer could cite
     at once. One app's 1.0 was rejected one guideline per round, six rounds in nine days,
     each knowable before the first submission (2026-12).
   - `tier: "dx"` — the consumer-facing set (dx, docs, coverage, dryness).
     These four sat in the pool and in NO tier, so they ran only if asked for by
     name: over tosijs 1.11.0 they went seven rounds without running once, on a
     release that changed the emitted type surface, the published docs and the
     tarball layout. The first run found a BLOCKER the seven security-focused
     rounds had all walked past — the CHANGELOG's security entry cited a version
     that was never released and never named the affected range, so a consumer
     could not tell whether their version had leaked. Pair with a WHOLE-RELEASE
     `baseRef`, not a remediation diff; these are release-level questions.
   - `tier: "idiom"` — **tosijs antipatterns and reactisms** alone: code judged as tosijs,
     not as React (a hand-rolled render writing every node on each change, render()
     rebuilding DOM, observe writing to the DOM instead of bind, hand-rolled
     memo/lists/lookups the library already provides). The lens is in always-on and
     pre-minor too; run this tier alone over a whole release or subsystem.
   - `tier: "quarterly"` — ecosystem + practices dispositions; a standing job with a
     deadline, never a release gate. The structural audit (redundant code paths, examples
     audit, style conformance, render-creep) runs at this cadence too, as does the **AAR
     pattern review** — reading the short after-action reports each release appends to
     `reviews/AAR.md` (releasing.md step 10) for patterns and opportunities. Per-release
     reviews record facts; this pass does the analysis, in one bounded batch — process
     changes originate here only, and each batch names what it retires.

   A run you're going to repeat several times during a release should be `fast`; the one right
   before you cut the tag should be `full`. If cost is making you skip the review entirely, use
   `fast` — a cheap review that runs beats a thorough one that doesn't.

6. **When it completes, present `reportMarkdown`** to the user verbatim (it's the deliverable),
   then state the `recommendation` plainly.

## Acting on the result

- **File the report FIRST, before acting on any finding**: copy `reportMarkdown` to
  **`reviews/<version>-<slug>.md` at the repo ROOT** and commit it, whole: its last line is
  the record the next run's `review-cycle.ts` reads. A report at a
  session-scratch path is one cleanup away from gone, and it is the only artifact recording
  what was found and *not* fixed.

  ⚠️ **NOT `docs/reviews/`.** In every `tosijs-ui/site` project `docs/` is the generated
  site root: it is wiped on each build and served publicly. That path destroyed a 0.7.0
  report about ninety seconds after it was written, and the alternative outcome was worse —
  publishing a "Verdict: BLOCK" report naming an adopter to the open web. Excluding it from
  the npm tarball does not address that; publication is the exposure, not packaging.

  The one exception is a repo whose own `CLAUDE.md` says `docs/` is source, not a generated
  or served site (tjs-lang). There, `docs/reviews/` is fine, and `release-doctor` reads both
  folders.

  Before committing, confirm the chosen path is outside both `files` (npm) **and**
  `docPaths`/the site's output dir (the web).
- **BLOCK** → do not cut the release. Walk the blockers; fix them (or get the user to), then
  re-run.
- **REFUSED** → no lens ran; nothing to file. Step 4 says what clears it.
- **GO_WITH_FOLLOWUPS** → **fix every verified major before the tag** (no re-review: clear
  each by a named check plus Tier 0), or state by name why one is deferred (needs a device,
  an upstream change, a design decision). Verify or fix an unverified major. Then file each deferred major, unfixed security
  finding and ask for another project before moving on. **Minors and nits stay in the
  report** as unchecked lines, not cards, and the remediation doesn't fix them (practices/review.md).
  The owner reads only the exceptions: lead your summary with any blocker, deferred
  major or gate not done; with none of those, say so in one line and go on. Never let a deferred finding evaporate — "reviewed and fine" and "reviewed, deferred,
  tracked" are different outcomes and the user must see which.
- **GO** → proceed to the release flow (`practices/releasing.md`).

**Route follow-ups by lens — they do not all go to the same place:**

| Lens | Destination |
| --- | --- |
| correctness, security, efficiency, DRYness, docs, coverage, DX, idiom | blockers and verified majors: fix now; a deferred major or unfixed security finding: this repo's board (`TODO.md` if it isn't on the board); minors and nits: the report only |
| **ecosystem & abstraction health** | file it with the owning project: a **task on its board** if it is enrolled (`virta new "…" --project <target> --tags from:<this repo> --body "From: <this repo> @ <version> …"`, after `virta similar` for an existing one), otherwise an **issue on its GitHub** (`gh issue create -R tonioloewald/<target>`), body opening `From: <this repo> @ <version>`. Everything posts from one account, so provenance lives in the body or nowhere. Ecosystem repos are on the board unless `virta brief` in their checkout says otherwise; repos outside the ecosystem (Bun, typescript-eslint, …) always get a GitHub issue. Index: `virta list "from:<this repo>"`, plus `UPSTREAM.md` for what went to GitHub. **Never edit the other repo** — file, don't fix. Also close any incoming ask this release fixes, naming the version. |
| **practices & process self-review** | a **direct edit** to the shared **`tosijs-coding-practices`** repo (it is the standing exception to file-don't-fix — filing an issue there is a deferral, not a write-back; grep its cross-cutting docs for parallel mentions), and/or this repo's `CLAUDE.md`/`AGENTS.md` for an instruction; a ruling or history goes in `DECISIONS.md`, read when relevant (release-doctor holds the always-loaded files to a size budget). The write-back must **name the commit range it covers** (`<base>..<sha>`, `<sha>` = the reviewed repo's HEAD at write time) — without the range, staleness has to be noticed instead of checked, and it is not noticed |

Lenses 7–8 rarely block a release — they **compound**. If they returned no findings, be
suspicious: it usually means nobody looked. Surfacing "we are working around a missing seam in
tosijs-ui" is often the most valuable output of the whole review.

## Non-negotiable: failing tests are never dismissed

Every red or skipped test the review surfaces is **in scope**, even if it looks unrelated to
the change. A change easily slips out of context and causes a downstream failure that then
gets waved away as "pre-existing" or "not mine." Treat every failing test as a finding:

- **Fix it if it's easy** — do it now.
- **If it's not easy, flag it explicitly** (failing test + suspected cause) **and still
  schedule the fix** on the board (or in `TODO.md`). Lower priority is fine; dropping it is not.

## Notes

- The reviewers are read-only (they run tests/builds only to observe; they never edit or
  commit). All fixing happens after the review, deliberately.
- **Stay in this repo.** Ecosystem findings are **filed with the owning project** (its board, or its GitHub if it isn't on the board), never
  fixed by editing it. Wandering into another repo needs a specific reason and human signoff.
- **`bump` does not select the gate — `tier` does.** `bump` is passed through for the report's
  framing only. The completeness critic (which names what was *not* reviewed, starting with
  whether the diff basis is even the change about to ship) runs on `tier: "pre-minor"` — the
  pre-tag gate, whatever letter the release ends up wearing. It used to be gated on
  `bump === "major"`, which put the strongest pass behind a decision the release had already
  made about itself.
- To tune cost/depth, edit the bundled `pre-release-review.workflow.js` (lens list, verify
  strategy, models).
