---
name: grokkability
description: Measure whether readers get an API, a vocabulary or a set of docs right by asking fresh agents who have never seen it — cold-read (what does this name do?), reach (which name would you use?), guess (what would you call it?), write/apply (do it from the shipped docs) and repair (fix it from the real error) — then read the distribution of answers for names to rename, merge or remove and docs to fix. Produces a report, changes no source. Use when designing, renaming, simplifying or minimizing a public API, in a lean plan's phase 2, when a release adds or renames public names, or when asked whether docs, rules or one-pagers are clear. Part of the shared tosijs-coding-practices process (practices/grokkability.md).
---

# Grokkability

Ask agents who have never seen the surface, and read what they get wrong. The why, and the
rules for reading results, are in
[`practices/grokkability.md`](../practices/grokkability.md). Read it first.

**Change nothing in `src/` to produce it.** The output is a report and a list of proposals.

## 1. Pin down the surface

- **The basis:** the commit and version you're testing, or the proposal if it isn't built.
- **The names:** every public name a reader meets: exports, methods of returned objects,
  options, CLI commands, error codes. Take them from the built `.d.ts` or the entry points,
  not from memory.
- **The docs readers actually get:** `llms.txt`, the README, the one-pagers. These are what
  write probes show; nothing else.
- **The tasks:** 10–20 things people actually do with it, in the reader's words, not yours.
  Take them from the docs' examples, the consumers' code and the board, not from the names.
  A task phrased with your vocabulary answers itself.

## 2. Write the probes

For each probe, write down **before running anything**: what is shown, what is asked, the
right answer, the ideas a right answer must contain (for free-text answers), and the traps
you expect, each with what it would mean.

- **cold-read:** one probe per name worth testing (new, renamed, or suspected).
- **reach:** one per task, showing the bare list of names, no descriptions.
- **guess:** one per core task, showing only what the library is for. The recurring answer
  is the candidate name or shape.
- **write**, or **apply** for docs that teach a system rather than an API (game rules, a
  one-pager, a process): the task and the shipped docs. For an API, the answer is code you
  run against the real library. For rules, it's a ruling on a situation, judged against the
  designer's answer.
- **repair:** wrong code plus the error the library really gives, for its common mistakes.

**Positive control:** for every probe that is judged mechanically, check a known-good answer
scores green before asking anyone.

## 3. Run them on fresh agents

- **One probe per agent** for cold-read and guess: an agent that has seen the other names
  is no longer cold. Reach probes may share an agent up to five tasks, since each shows the
  whole list anyway.
- **Fresh means knowing only the prompt.** Use the Agent tool with a new general-purpose
  agent, never a fork. Start every prompt with: "Answer from this message alone. Don't read
  files, search, or run anything. Give your best answer even if unsure." Put everything the
  probe shows in the prompt, and nothing else: no repo name if the name gives the answer
  away.
- **Two readers:** the frontier model (the agents that will code against it) and `haiku`
  (a stricter reader). Pass `model` on the Agent call.
- **At least 5 answers per probe per model.** Before spawning, tell the owner how many agent
  calls the run is, and stop for a yes if it is over 100.
- **Ask for a short answer in a fixed shape** (the name, or one sentence, or a code block),
  so answers can be compared.

## 4. Read the results

For each probe, record the **distribution**: every distinct answer and its count, per model.
Then:

- Judge cold-read answers by their ideas, not their wording.
- Run every write and repair answer; for apply, compare the ruling with the designer's.
- Note **adoption**: did the answer use the library's idiom, or work around it?
- Treat a gap under 10 points at 5 samples as noise. Rerun with more before concluding.

## 5. The report

Write `reviews/grok-<yyyy-mm>.md` in the repo:

1. **In brief:** the findings that matter, each with the evidence that makes it one.
2. **How it was run:** basis, models, samples per probe, positive controls, what wasn't
   tested.
3. **Findings, by kind:**
   - **Rename:** a name read wrongly, or confused with another. Give the name readers chose
     and how many chose it.
   - **Merge:** two names readers can't tell apart, with the same job.
   - **Remove:** a name no reach probe picked, no guess invented, and that duplicates
     another (for the lean plan's phase 2, with the duplicate proven).
   - **Docs:** write or apply failures grouped by mode, each with the fix: a worked example
     or a rename, not more prose.
   - **Diagnostics:** errors that didn't lead to a repair, with the fix shown as code.
   - **Confirmed:** names and docs that read right. Say so; it stops the next person
     re-litigating them.
4. **The raw distributions**, per probe, so a reader can check a finding.

## Rules

- **Renames and removals are the owner's** where consumers can reach them, unless the repo
  is pre-1.0 and its CLAUDE.md says breaking changes are fine. Every proposal goes out with
  a recommendation.
- **File the proposals as cards** once the owner has read the report.
- **Re-run after a change** to confirm the new name or doc actually reads better; a rename
  that tests no better isn't worth its break.
- **Report the report's path and its "In brief" section.** Don't paste the report into chat.

— asked by: Tonio (owner) · method from: tjs-lang (`experiments/agent-legibility/`),
haltija (`src/naming-probe.ts`)
