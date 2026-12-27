# tools/

Executable versions of the practices in this repo.

## `practices-budget.ts` — the corpus can only shrink

`bun tools/practices-budget.ts` reports practices/ against `practices-budget.json` and exits 1
when over: the total, and any file past `fileCap` against its own budget. `--lower` moves every
budget down to wherever the corpus now is under it. The weekly sweep runs `--lower` and commits
the result, so a budget only goes down. It never blocks a commit.

## `svg-to-lottie/` — animate an icon or logo as a Lottie

A folder skill: SKILL.md beside its Python scripts, references and the tosijs owl's assets,
all in one flat folder (virta stores a skill's files under plain names, so no subfolders).
Publish it like any other: `bun tools/publish-skill.ts svg-to-lottie --note "…"` ships every
file in the folder. The owl logos are CC BY 4.0 like every logo of ours
([`licensing.md`](../practices/licensing.md)); the animator's reference animation is already
public (tosijs.net serves it as `tosi.json`).

## `pre-release-review` — the tiered release-gate review

The runnable form of [`practices/review.md` → Comprehensive pre-release
review](../practices/review.md#the-lens-criteria-in-full). Two pieces:

- **`pre-release-review.workflow.js`** — a Claude Code `Workflow` harness. It fans out
  independent lens reviewers over `git diff <base>...HEAD`, adversarially verifies the
  findings that change the release decision, and triages the survivors into a `GO` /
  `GO_WITH_FOLLOWUPS` / `BLOCK` report. Reviewers are read-only. The `tier` argument picks
  the lenses; which lenses each tier runs is written only in `TIERS` at the top of the workflow.
  `always-on` for every substantive change; `pre-minor` once per coherent body of work, before
  its tag; `store` before an App Store or Google Play submission; `dx`, `idiom` and `quarterly`
  by name.
  Tier 0, `tools/release-doctor.ts`, is a mechanical script that runs before any of them.
  `tools/security-surface.ts` (shipped with the skill, no dependencies) computes which
  security surfaces a diff touches; the security lens may skip only when it says none.
  It also decides, from paths and file contents, whether the store and idiom reviewers start.
  `tools/review-cycle.ts` (shipped too) prints the findings per round and refuses the next
  review when the last one blocked inside the previous fix, until a class file is committed
  or the owner overrides; the workflow returns before any lens on its `REFUSED`, and appends
  to each report the record the next run reads.
- **`pre-release-review.SKILL.md`** — a `/pre-release-review` skill that wraps the harness:
  figures out the base and the tier, runs the workflow, presents the report, and applies the
  gate.

Older copies describe **nine lenses** (correctness, efficiency, DRYness, docs, coverage, DX,
ecosystem, practices, blast radius). That version had **no security lens**: security was a
framing inside correctness plus a separate `/security-review`. The dedicated lens arrived
with the tiers, and now runs on every substantive change. A copy that still says "nine lens" should be replaced with this one.

### Install (per developer, user-level so it works in every repo)

```bash
virta skill install pre-release-review
```

That writes a stub to `~/.claude/skills/pre-release-review/SKILL.md`. The stub runs
`virta skill run pre-release-review`, which prints the current published version and writes
the workflow file to a cache directory; the skill text's `{{skill-dir}}` is filled in with
that directory, so the `scriptPath` is always the published copy.

**There is one copy, and it lives here.** To change the tool, edit the files in this
directory, commit, and publish:

```bash
bun tools/publish-skill.ts pre-release-review --note "<what changed>"
```

It publishes every file the skill text names as `{{skill-dir}}/<file>`, so the list can't
fall out of step with the text (a hand-typed list dropped `security-surface.ts` from v8–v10).
`--dry` prints the command without running it.

Never edit the cached copy: the next run replaces it. An improvement found during a release
run is a commit here, not an edit in place.

**Copies of this tooling must not pin model IDs.** The workflow's `agent()` calls deliberately
omit `model` so every reviewer inherits the session's current model — a copy that pins one
(observed: an adopter pinned `sonnet-4.6`, plausibly around a Vertex AI availability
constraint) silently freezes review quality at that generation and keeps paying the
constraint after it's gone. If a platform limitation genuinely forces a pin, record the
reason and a revisit condition next to it — an unexplained pin is drift, not configuration.
— seen in: a nine-lens adopter's copy, 2026-08

**The install used to be a second copy, and it diverged.** Real release runs improved the
installed copy in place while repo edits landed here: once four improvements were stranded
in the install, and once a whole `dx` tier, found by a critique agent rather than by anyone
diffing. A paragraph asking people to diff both ways did not prevent the second. Serving the
skill from the board removed the second copy (board #115).

### Use

```
/pre-release-review              # diffs against the last tag, asks for the bump level
/pre-release-review v1.6.8 minor # explicit base + bump
```

Or run the workflow directly:

```
Workflow({ scriptPath: "<the dir `virta skill show pre-release-review` names>/pre-release-review.workflow.js",
           args: { baseRef: "v1.6.8", bump: "minor" } })
```

### Tuning

Edit `pre-release-review.workflow.js` to add/remove lenses, change the verify strategy
(e.g. multi-vote for blockers), or set per-lens models. Keep it in sync with
`practices/review.md` — if you change the criteria in one, grep the other.

## `lean-plan` — a two-phase plan for a leaner, easier library

[`lean-plan.SKILL.md`](lean-plan.SKILL.md) reads the whole repo and writes a plan to
`reviews/lean-plan-<yyyy-mm>.md`, changing no source. Defects found on the way are listed
first. Phase 1 removes no functionality; phase 2 removes redundant spellings by
deprecate → migrate → delete, and is the owner's call row by row. It is Tier 3 of
[`review.md`](../practices/review.md) aimed at the API. Install with
`virta skill install lean-plan`.

## `weekly-maintenance.ts`

Files the **Weekly maintenance** task on every enrolled board project; the checklist is
[`practices/cross-project.md`](../practices/cross-project.md) "Weekly maintenance". A project
whose last one is still open gets a comment instead. `--dry` prints what it would do.

It runs from a launchd agent on the owner's Mac, `~/Library/LaunchAgents/net.tosijs.weekly-maintenance.plist`
(Mondays 08:47 local; log in `~/Library/Logs/weekly-maintenance.log`). Remove it with
`launchctl bootout gui/$(id -u)/net.tosijs.weekly-maintenance`.
