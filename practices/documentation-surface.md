# Documentation as an artifact, not a promise

> **STATUS: PROPOSAL — for comment and iteration.** Drafted from haltija's experience, where
> keeping documentation in step with code has been the single most persistent source of defects.
> Nothing here is settled. Argue with it.

Documentation drift is not a discipline problem. It is a **duplication** problem wearing a
discipline costume: the same fact written in two places, with a human promise to keep them equal.
The promise is always kept for a while and never kept forever.

The fix that works has one shape — **make the second copy a build artifact** — and the fix that
never works is resolving to be more careful.

## The five moves

### 1. Generate documentation from ONE source of truth, and put that source in (or beside) the code

Not "keep the docs updated". *Delete the second copy.* Where a doc contains an enumeration — legal
values, commands, flags, environment variables, error codes — that list should be **generated**
from the definition, into a marked block, by the build.

**Put the prose at the definition**, not in a doc that refers back to it:

```ts
export const TEST_ACTIONS = {
  drag: {
    core: false,
    summary: "Drag from the element's centre by a pixel delta — sliders, resize handles.",
    fields: '`selector`/`ref`, `deltaX`, `deltaY`, `duration`',
    example: '{"action": "drag", "selector": ".slider-thumb", "deltaX": 50}',
  },
  // …
} as const satisfies Record<string, ActionDoc>
```

Two properties matter more than the mechanism:

- **You cannot forget it, because it is the thing you are looking at.** Adding an entry means
  writing its prose in the same edit.
- **The type makes it mandatory.** A `Record<string, Doc>` where `summary` and `example` are
  required means an undocumented addition does not compile. A convention would be ignored; a type
  cannot be.

Then a marker block in each hand-written doc, filled by the build:

```md
<!-- GENERATED:step-actions -->
<!-- END:step-actions -->
```

and a CI gate asserting a build leaves the tree clean, so staleness is a red build rather than a
discovery six months later.

**This applies to your OWN measured numbers, not just enumerations.** Bundle size, test/assertion
counts, a `--coverage` table — perishable facts you *can* measure at build time — belong to move 1,
not move 5's stamp (that's for facts outside your build). Hand-maintaining them looks harmless
because each edit is a one-liner, so it never gets automated — and it drifts every release. seen in:
tosijs-schema hand-carried its gzipped bundle size and test counts across README + CONTEXT + a
COVERAGE doc through five releases; the counts and even the coverage percentage were quietly wrong
by the time a review caught them (`98.53%` vs a measured `98.59%`, `7.8` vs `7.9 kB` — pure
hand-rounding error). The fix was a `make-coverage.ts` that regenerates marker blocks from
`bun test --coverage` + a real gzip, wired into the release build so the existing drift gate covers
it. **One caveat when the generated value is a moving number: stamp the release VERSION, not a
wall-clock date** — a date makes the drift gate go dirty the day *after* release with no code change,
re-breaking the very gate you built (see move 5 for the outside-your-build case that *does* want a
date).

**Version stamps are the same kind of fact.** A README banner, `llms.txt`'s status line and an API
doc's stability heading each restate `package.json`'s version, and each one edited by hand drifts.
Generate them, or pin them with a test that reads `package.json`. seen in: tosijs-platform reached
its 0.4.0 review with all three still saying 0.3.x (M7), now pinned by
`scripts/version-stamps.test.ts` (5bd9c8e..b0576cc). A release-doctor check is filed (virta #4545).

**Prose keeps what humans are good at** — judgement, rationale, when-not-to. Lists are not that.

**A public page that names a way through the UI is tested against the UI's labels.** "Open
**Settings › Cloud › Delete your Cloud account**" is a claim a reader acts on: a test reads every
bold `A › B` path in the site's pages and holds each step to the strings table (a trailing … off),
listing other apps' menus apart. It checks each step is a label, not that the steps follow one
another, so a moved screen still needs a read. In one app a store-listed deletion page and a
switching guide both drifted within a day of a UI move. — seen in: a closed-source app's review
(2026-12-13, its range dbfc3aa..e8f7d33)

### 2. Mark what belongs on the CORE discovery surface, in the same place

Every project has surfaces that are read *always* (an agent skill/prompt, `llms.txt`, a README's
first screen) and surfaces read *on demand* (full API reference). Which tier an item belongs to is a
real decision, and it should be recorded **next to the item**, not implied by where someone happened
to paste it:

```ts
core: boolean   // no default — see below
```

**Make it mandatory with no default.** A default is always taken, and everything drifts into "core"
one individually-reasonable addition at a time. Forcing the author to type `core: false` is the
entire mechanism.

Then generate the core surface from the core items and the reference from all of them. Being
non-core must mean *documented elsewhere*, never *undocumented* — that is a separate assertion worth
writing, because "not core" quietly becoming "not written down" is a worse failure than a long page.

### 3. TEST your names on agents, then move toward guessability by deprecation

If a name needs a paragraph before anyone can use it correctly, **the paragraph is a symptom**. The
durable fix is to rename, not to write more prose.

That is measurable rather than arguable. The full method, with more probe kinds and the rules
for reading results, is [`grokkability.md`](grokkability.md); in short, show a fresh agent the
vocabulary with **no descriptions** and ask two kinds of question:

- **cold-read** — given only this name, what do you think it does?
- **reach** — given this task and the bare list of names, which would you use?

The second catches collisions. **Read the distribution, not the score**: an answer that recurs is a
design finding, because the word already means that to a competent reader and yours is the odd
meaning out.

Then move by **deprecating alias**, never by breaking:

1. rename to the honest name; keep the old spelling working, with a warning that names the replacement
2. generate docs from the new name; make recorders/generators emit the new name
3. assert as a hard invariant that **an alias may never shadow a live name** — otherwise a word
   means two things depending on vintage, which is worse than the original confusion
4. drop the alias later, which frees the good name for the meaning everyone expected

**Expect to be wrong about which names are bad.** In haltija's first run, three of four predicted
naming bugs were disproven — agents disambiguated them from context — and the one confirmed case was
unanimous and worse than predicted. Intuition about one's own vocabulary is close to worthless;
that is precisely why the harness is worth building.

Keep it **out of CI**. It costs real model calls, it is non-deterministic, and a flaky naming test
is disabled within a week. It is an instrument you *run and read* when changing a vocabulary.

### 4. Size-gate the core discovery surfaces

Prompts and READMEs do not decay on their own. Each addition is individually reasonable, nobody is
ever assigned "delete something", and five years later it is a manual that competes with the user's
actual task for attention and context.

A byte ceiling converts that slow ratchet into an explicit decision:

- the budget may be **lowered, never raised** — record the history inline so the direction is visible
  (the strict case of releasing.md "Limits move on purpose", where a deliberate raise is
  allowed: a discovery surface is read every time, so its growth is never the point)
- the failure message must say **CUT**, and name the moves (mark something non-core, move an
  enumeration into a generated block, delete a redundant example)
- assert the **headroom stays tight**, or a generous ceiling enforces nothing

Haltija's agent prompt was ~31KB (~7.8k tokens) when first measured, against an original ambition of
a "pithy one-pager". One section was 52% of it, and its largest blocks were caveats that each
carried *the rule, the reasoning, and the incident that caused it*. Only the rule earns space on a
surface read every time; the incident already lives in the changelog and the code comments.

### 5. When the fact is OUTSIDE your build, stamp it "as of DATE" instead of promising to maintain it

Moves 1–4 all have the same shape: delete the second copy, generate it from the first. That works
because both copies are inside the repo. **Some facts have no first copy you control** — a browser
version, whether a competitor has shipped, the state of a spec, who else is doing this. You cannot
generate them, and there is no build step that can fail when they go stale.

The instinct is to promise to keep them current. Don't. That promise is the same one move 1 exists
to abolish, just aimed at the outside world, where you have *less* ability to keep it. What you get
is a page that is confidently wrong at an unknown moment — worse than an obviously old page,
because nothing signals which.

**Give the stamp ONE machine-readable spelling, so it can be found later.** A stamp nobody can
locate is a stamp nobody re-surveys — you are back to relying on someone remembering which pages
contain perishable claims, which is the memory-based promise this whole document exists to replace.
The convention is an HTML comment (invisible when rendered, greppable, valid anywhere Markdown is):

```
<!-- as-of: 2026-08-21 | what this covers, briefly -->
```

with a tiny script that lists them by age and can fail on a limit:

```
bun run stamps                  # what have we asserted, and how old is it?
bun run stamps --max-age 60     # exits non-zero if anything is older
```

**Make the age check a RELEASE step, not a build gate.** A stale doc is not a broken build, and
failing `build` over the age of a survey trains everyone to bypass it — the same reflex that makes
a flaky test worthless. At release, though, it is exactly the right question, because that is when
a perishable claim becomes load-bearing. (tosijs: `bin/stamps.ts`, step 5 of Releasing.)

**So date the claim and let it age honestly:**

```
## Prior art & the window — all facts below are as of 2026-08-21

> This section is a snapshot, not a maintained page. Everything in it is
> external state we do not control and cannot generate, so it is stamped
> rather than promised. Do not read it as current; read it as dated. If the
> date is old and the answer matters, re-survey and re-stamp.
```

A reader can then do the one thing they could never do with an undated page: **decide whether to
trust it.** "As of six weeks ago" is a usable input. An unmarked assertion about Chrome versions is
not.

Practical notes, learned the hard way:

- **Stamp the section, not every sentence.** A per-claim date turns the page into noise. One header
  stamp covers a block of facts gathered in one sitting, which is how surveys actually happen.
- **Do not write the re-survey as a diff.** Marking "⚠️ this changed since last time" documents
  *your edit*, not the subject, and it is a maintenance burden that pays once and costs forever.
  Rewrite the section as a fresh statement of what is true, and let git hold the history. The
  exception is a claim you got *wrong* rather than merely stale — that belongs in the text, because
  the correction is information the reader needs (see `review.md` on findings that changed a
  decision).
- **Perishability is a property of the CLAIM, not the document.** The same page can hold "HATEOAS is
  the philosophical ancestor of this" (indefinite) and "Chrome 149 is running the origin trial"
  (weeks). Separate them, and stamp only what rots.
- **Prefer the claim that rots slower.** "Every integration hand-registers tools" was falsified by
  two platform launches inside a month. "Platform packs know their domain, not your app" survives
  them and says something more precise. If a competitive claim is a headcount of who hasn't done X
  yet, it has a short shelf life by construction — re-aim it at the *mechanism*, which changes far
  more slowly than the roster.
- **The stamp is not a licence to skip the check before you ship.** Date-stamping removes the
  obligation to *continuously* maintain; it does not remove the obligation to re-survey when the
  claim is load-bearing for a release, a blog post, or a strategy call.
- **Stamp only what you cannot generate.** Perishability and generatability are different axes,
  and the interesting case is a fact that is perishable *and yours*: your own bundle sizes,
  benchmark numbers, test counts. Those drift every release — but they are measurable by your own
  build, so they belong to **move 1** (generate them), not here. Reach for a stamp only when the
  fact is genuinely ungeneratable: someone else's version numbers, someone else's roadmap. And
  where a number must be quoted somewhere the build cannot reach — a blog post, a conference
  talk, a README on another site — stamp it *with the version it was measured against*, because
  "6.7 kB" ages invisibly while "6.7 kB, measured against 1.8.0" cannot.

— seen in: tosijs 1.8.0 (`plan-and-prior-art.md`), where a three-and-a-half-week-old survey had one
of its five central claims falsified by two platform launches, and a "no such API exists" note had
been written down as fact and queued as an upstream issue.

## The ideal pipeline, and why you probably will not start there

```
spec → commands → implementation → docs → discovery surface
```

Each stage derived from the one before, so there is nothing to keep in sync.

Three honest caveats:

- **Not everyone has that luxury.** Plenty of work starts at a code module with docs and tests and
  grows outward. That is fine — the moves above are applicable at any entry point, and the value
  is in the derivation, not in having started from a spec.
- **Perfection is the enemy of better.** One generated enumeration beats a plan for a full
  pipeline. Convert the worst duplication first and let the rest wait.
- **Projects drift from this, including ours.** Haltija drifted a long way: three hand-maintained
  copies of one list, an environment-variable table missing three variables the code read (one of
  them the *highest-priority* configuration override), and prose that existed only on the prompt
  and nowhere else. The drift is normal. The response — convert a copy into an artifact each time
  you get burned — is the practice.

## Where this should end up: an affordance, not a per-project reimplementation

Every project doing this separately is the duplication problem one level up.

**Proposal: `tosijs-ui`'s doc/build system should afford this directly** — marker blocks, the core
tier, the size gate, generation from a typed definition — so a project gets it by adopting the
system rather than by hand-rolling a bespoke one. Projects that have already hand-rolled it (haltija
has, in part) should migrate to the shared implementation once it exists and delete their own.

That is [negative blast radius](../README.md#the-organizing-idea-negative-blast-radius) applied to
knowledge: solve it once, well, and let every downstream project inherit the improvement for free —
rather than each of them inheriting only the *advice* and paying to implement it again.

## Open questions

- What is the right marker syntax, and should it be tool-agnostic (HTML comments work in Markdown
  and are invisible when rendered)?
- Does the `core` tier want to be boolean, or a small ordered set (`core` / `reference` / `internal`)?
- Can the size gate be expressed in tokens rather than bytes without pulling a tokenizer into every
  project's test suite? Bytes/4 is a serviceable proxy; is it good enough?
- Is the naming harness worth sharing as a package, or is it inherently per-vocabulary?
- What is the cheapest useful version of all this for a small project — the 20% that gets the 80%?
