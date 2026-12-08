# Grokkability: measure whether a reader gets your API right

An API is grokkable when a competent reader who has never seen it reaches for the right
name, guesses what a name does, and writes working code from the docs you ship. Our readers
are mostly agents, so this can be measured instead of argued: show fresh agents the surface,
ask them questions, and read what they get wrong.

The executable form is the [`grokkability`](../tools/grokkability.SKILL.md) skill. This file
is the why and the rules for reading the results.

## Why measure it

- **Intuition about your own vocabulary is close to worthless.** In haltija's first naming
  run, three of four predicted naming bugs were disproven (agents worked them out from
  context), and the one real case was unanimous and worse than predicted.
- **Our beliefs about docs were wrong too.** tjs-lang measured them
  (`ASSUMPTIONS.md`, "Agent legibility"):
  - Shipped error messages repaired a small model's code **0%** of the time, the same as
    saying nothing. Worked examples in the message: 80%.
  - A 0.6k cheat sheet beat the 7.6k guide **2×**. Adding the missing rule as prose changed
    nothing.
  - Prose rules didn't teach, three separate times. Examples did.
  - The paradigm decided comprehension, not the syntax: explicit state-threading scored 80%
    and mutation 20%, whatever the surface.
- **A recurring wrong answer is a mandate.** If most agents reach for `select` to choose an
  option, the word already means that to a competent reader, and our meaning is the odd one
  out. Rename, rather than writing a paragraph to correct the reader.

## The probes

| Probe | Shown | Asked | Measures |
| --- | --- | --- | --- |
| **cold-read** | one name (and its signature) | what does it do? | does the name carry the meaning |
| **reach** | a task and the bare list of names | which would you use? | collisions: two names that read alike |
| **guess** | a task and what the library is for, no names | write the call you'd expect | the names and shapes readers invent: what to rename to |
| **write** | a task and the docs you ship (`llms.txt`, README) | write the code | do the docs work; run the code to judge it |
| **apply** | a situation and the docs that teach a system (game rules, a one-pager, a process) | what happens? | do the rules read the way the designer meant; judge against the designer's ruling |
| **repair** | wrong code and the library's real error | fix it | do the error messages work |

Show **names only** for cold-read and reach. Showing descriptions measures your prose, which
the write probe already covers; the question is whether the word is clear.

**Comprehension probes work on designs that don't exist yet.** A cold-read or reach probe
needs no implementation, so test a proposed rename or a new surface before building it.

**It isn't only for APIs.** Rules, one-pagers and how docs are organised are surfaces too:
an apply probe asks readers to rule on a situation from the text alone, and a reach probe
over the table of contents asks where they'd look for something.

## Reading the results

- **Read the distribution, not the score.** List every distinct answer and how often it
  came. The wrong answers that recur are the findings; a percentage averages them away.
- **Score the idea, not the phrasing.** A cold-read answer is a sentence. Judge it by the
  ideas it must contain (keywords), or correct answers in other words score as failures:
  haltija's first run did exactly that three times.
- **Run a positive control first.** A known-good answer must score green before any agent
  is asked. tjs-lang's first run scored 0/8 because the judge couldn't parse correct code;
  a 0 is more likely your harness than their reading.
- **Calibrate difficulty.** Aim for 40–70% success. At 0% or 100% a probe can't tell two
  designs apart.
- **Measure adoption separately from correctness.** A reader can succeed by ignoring your
  library: hand-writing a regex instead of using tosijs-pattern, or writing plain
  JavaScript in a TJS file. Record whether the answer used the library's idiom, and read
  correctness within that.
- **Use enough samples.** At least 5 answers per probe. With 5, treat a gap under 10 points
  between two variants as noise.
- **Record the model and the date.** A result is about that model. Run the frontier model
  (the agents that will code against the library) and a small one (a stricter reader; names
  that survive it survive anyone).

## What to do with a finding

- **A name read wrongly, or two names confused:** rename to what readers chose, by the
  deprecating-alias path ([`documentation-surface.md`](documentation-surface.md), move 3).
- **A name nobody reaches for, that duplicates another:** a removal candidate (the
  [`lean-plan`](../tools/lean-plan.SKILL.md) skill's phase 2).
- **A write probe failing:** fix the docs with a worked example, or rename, not with more
  prose. Group failures by mode ("40% are an unknown name") to find the weak section.
- **A repair probe failing:** put the fix in the error message as code, not as a sentence.

## Where it runs

- **Never in CI.** It costs model calls and isn't deterministic; a flaky gate gets switched
  off within a week. It's an instrument you run and read: when designing or changing a
  public surface, in a lean plan, and in review when a release adds or renames public names
  (review lens 6).
- **A standing lane is fine if it's advisory.** tjs-lang's `test:grok` measures whether a
  pinned small model can write AJS, never blocks, and is declared advisory to release-doctor.

— asked by: Tonio (owner) · seen in: tjs-lang (`experiments/agent-legibility/`,
`ASSUMPTIONS.md`, `test:grok`), haltija (`src/naming-probe.ts`, `docs/DECISIONS.md` "Naming:
measured, not argued")
