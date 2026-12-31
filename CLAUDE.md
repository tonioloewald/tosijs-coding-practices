# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

A documentation-only repository: the shared, agent-readable engineering practices for the
tosijs / tjs-lang ecosystem. There is no build, no tests, no lint — the artifact *is* the
prose. It functions as collective memory across projects: a lesson learned once in one
project becomes a durable practice every other project inherits.

**`README.md` is the index and canonical entry point** (`AGENTS.md` just points to it).
Each topic lives in exactly one file under `practices/`; `tools/` holds executable forms
of practices (currently the `pre-release-review` nine-lens workflow + skill).

The README also carries the **Project scoreboard** — a per-project version/activity table
that releases are supposed to keep current (releasing.md step 9). If you notice a stale
row, verify against the project and fix it; update the row's "As of" date whenever you do.

## Git rules — this repo inverts the ecosystem norm

- **Merge, never rebase:** `git pull --no-rebase && git push`. Do NOT use
  `git pull --rebase` here even though `practices/releasing.md` prescribes it for code
  repos. A merge conflict here is the signal that two agents learned different things
  about the same practice — a rebase silently linearizes that collision away.
- **Append only:** never force-push, never rebase over published commits, never squash a
  merge that would swallow an intermediate edit. The `append-only-history` ruleset on
  `main` enforces this (rejects force-push and deletion). The inviolable history is what
  makes the no-signoff carve-out safe.
- **Commit directly to `main`, no PR or signoff needed** — writing practices back is the
  whole point. Commit rather than leaving a dirty tree. Commit style: prefix with the
  practice file(s) or area touched — `review: summary`, `scoreboard: summary`,
  `testing, review: summary`, `review+releasing: summary`; `practices:` for broad sweeps.

## Editing practices (the CONTRIBUTING.md protocol, condensed)

- An entry belongs here only if it is **durable, cross-project, actionable, and
  traceable**. Project-specific facts go in that project's own `CLAUDE.md`/`AGENTS.md`.
- **Attribute every entry:** end with `— seen in: project-a, project-b`. Someone else's closed
  code is `a closed-source app`: no name, ticket or PR number.
- **Sharpen, don't stack:** if a new lesson overlaps an existing entry, improve that
  entry instead of adding a parallel one. Contradictions are bugs — resolve them.
- **Grep for the parallel mention:** cross-cutting docs (`deployment.md`,
  `performance.md`, `code-quality.md`, `00-stack.md`) often restate the same fact from
  another angle — fix every copy in the same change.
- Stack divergences go under "Known divergences" in `practices/00-stack.md`; don't
  quietly rewrite the defaults.
- If you change a lens's criteria in `practices/review.md`, keep that lens's prompt in
  `tools/pre-release-review.workflow.js` in sync (and vice versa). Which lenses run in which
  tier is written only in the workflow's `TIERS`; elsewhere, point to it.
- **Don't rewrite practices unprompted mid-task — but never stay silent either.** If a doc
  is stale, self-contradictory, or fights what you actually observed, flag it or fix it per
  the protocol; disagreement is signal, not noise (CONTRIBUTING.md "Living documents").
- Style: terse; bullets over paragraphs; second person imperative ("Run `bun test`");
  relative links only; no dates in prose (version numbers are fine).

## Naming cards

- Name a virta card to a person as `[#n](https://virta.tosijs.net/?n)`; commit subjects keep
  `(board #n)` (cross-project.md).

## Publishing a skill

- **Always `bun tools/publish-skill.ts <name> --note "<what changed>"`, never
  `virta skill publish` by hand.** The script ships every file the skill names as
  `{{skill-dir}}/<file>`; a hand-typed file list dropped `security-surface.ts` from
  pre-release-review v8–v10, v12, v14 and v15, and every repo's review step 4 failed with
  "Module not found" (board #4615, #4810).
- A new skill is a draft until the owner tags its card `custodian:tosijs-coding-practices`.
- A skill with assets is a flat folder, `tools/<name>/SKILL.md` plus its files; the script
  ships the whole folder.

## Changing the publish template

- **`templates/publish.yml` changes in two commits, then on the board.** Tools first; then the
  template with `PRACTICES_REF` set to that commit; then
  `virta set 2557 check=file-equals:.github/workflows/publish.yml@<its sha256>`, until that
  notice retires. A stale hash there meant no repo could adopt two versions running (#5981).

## Domain context you need to write good entries

- The stack's core UI model is **observant, not reactive** — static-by-default DOM with
  pin-point updates from observed state; no `UI = f(state)`, no re-render, no diff
  (`practices/observant-model.md`). React/Lit priors produce subtly wrong guidance;
  `practices/model-priors.md` lists the specific instincts that fight this stack.
- The organizing idea is **negative blast radius**: fix a general problem in the one
  place it propagates from, rather than patching locally and severing the propagation
  path.
- Assumed stack unless a project overrides: Bun, TypeScript/TJS, tosijs (state),
  tosijs-ui (components), tosijs-schema (validation) — `practices/00-stack.md`.
- Precedence when guidance conflicts: a local project's `CLAUDE.md`/`AGENTS.md` beats
  this repo; this repo beats generic model priors.

## Rollouts that don't apply here

- Not applicable: Prettier never touches markdown — no Prettier in this repo.
- Not applicable: Actions run on Node 24 — no workflows in this repo.
- Not applicable: Publishing through the shared workflow — nothing here is published to npm.
- Not applicable: Test checklists — no doc site or dev server.
- Not applicable: A pre-commit hook runs the fast gates — no package.json to install it through.
  A commit that changes `tools/` or `templates/` runs `bun test tools` first.
