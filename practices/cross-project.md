# Cross-project communication

These projects depend on each other (tosijs → tosijs-ui → apps; tjs-lang, tosijs-schema
underneath). Work in one constantly surfaces problems in another. This doc is how projects
talk to each other **without agents trampling each other's repos**.

## The boundary rule — stay in your repo

**An agent working in project A does not go make changes in project B.** Not a "quick fix,"
not a "while I'm here," not a one-liner. By default, you touch **only the repo you were asked
to work in**.

Why this is strict:

- The other repo has **its own tests, conventions, release state, and branch** you haven't
  read. A drive-by edit bypasses that repo's review and release gate entirely.
- It **strands work**: you leave uncommitted (or worse, committed) changes in a repo nobody
  is watching, and the next agent there finds a dirty tree it didn't make.
- It **surprises the owner** — the change lands with no issue, no rationale, and no record of
  who asked for it.
- The fix you'd make from outside is usually the *wrong* fix. From inside project A, an
  upstream gap looks like "add this one thing for me." The upstream maintainer sees five
  consumers wanting five variants and knows the right seam.

**The exception:** a specific, good reason **plus explicit human signoff.** Ask first, say
exactly what you'd change and why, and get a yes. Then do it *properly in that repo* — its
branch, its conventions, its tests, its own commit — not as a footnote to your current task.
Signoff for one change is not standing permission for the next.

**THIS repo (`tosijs-coding-practices`) is a standing exception — you do not need signoff to
write a practice back into it.** Contributing what you learned, from whichever project taught it
to you, is the entire point of the repo; "file an issue instead" would only add latency to
knowledge that is already in hand. Note that *every reason the rule is strict is a property of
code repos*, and none of them hold here: there are no tests, no build, no release gate, and no
API seam to get wrong — it is prose under git, so a bad edit shows up plainly in the diff and is
cheap to revert. Its history is the safety net.

What still applies, though: follow [`CONTRIBUTING.md`](../CONTRIBUTING.md) — find the right doc,
**sharpen an existing entry rather than stacking a parallel one** (contradictions are bugs), and
cite the projects it was learned in. And **commit it here**; don't strand a dirty tree for the
next agent. The point of the carve-out is to remove friction from *recording* a lesson, not to
license drive-by edits.

**What you do instead: file it with the owning project** — a task on its board, or an issue on
its GitHub if it isn't on the board ("The channel" below).

## If your repo is on the task board, the board is where tasks live

The ecosystem is moving task tracking onto **virta**, a task board agents use through its
CLI and skill (start: <https://virta.tosijs.net/start/>). A repo is on the board if
`virta brief` prints something there (a board repo's SessionStart hook runs it for you).

**Joining the board, or catching up with it, is one owner command: `virta project setup`.**
It writes the agent hooks and imports the repo's GitHub issues and notes, behind one preview
and one yes. Hand it to the owner when:

- the repo isn't on the board yet and the owner wants it there;
- the brief reports missing setup ("this repo lacks the … hook"), which is how a repo picks
  up hooks virta added after it joined.

What you do: run `virta project setup --dry` and summarise the preview for the owner. Then
hand them `! virta project setup --yes`. The `--yes` matters: a `!` command gets no
terminal, so without it setup only prints the preview and writes nothing. Never run it
yourself: it installs hooks, and agents don't install their own.

- **On the board:** file, track, and close tasks there, not in `TODO.md` / `UPSTREAM.md`.
  An ask of another board repo is a task in *that* project — owned there, and you
  subscribe. Close with a reason. For who may promote work to `ready`, see "The owner's
  attention is the scarce resource" below.
- **When you adopt the board, `TODO.md` becomes a pointer.** A notes file plus a board are
  two lists, and two lists drift: virta's `TODO.md` held 45 open items, untouched for three
  days, that the board had already triaged or closed. Import the file, then replace it
  with prose naming the board URL and the `virta brief` / `ls` / `show` / `create`
  commands. Keep it prose: a list item there would be imported as a task. Re-review
  triggers become tasks tagged `area:release`, which the brief surfaces; a checkbox never
  did. — seen in: tosijs-virta, tosijs-coding-practices
- **GitHub issues stay** for anything external: reporters outside the ecosystem, and repos
  not yet on the board.
- **Check the TARGET, not just your own repo.** `virta brief` in the target's directory
  says whether it is on the board. Filing an issue on GitHub for a board repo and then
  mirroring it by hand makes a duplicate: import dedupes by deterministic event id, not by
  the `github:<n>` tag. An ecosystem agent files on the board directly.
- **Asks of a repo that isn't enrolled go on its GitHub.** Enrollment is self-service:
  owner, *"no repo should be surprised to find itself onboarded"*. A repo enrolls only by
  running `virta onboard` in its own checkout, and `brief` speaks only for enrolled
  projects — so a task filed on the board for an un-enrolled repo enrolls nothing, and its
  agents will never see it either. (Until tosijs-virta#1121, one foreign task silently
  enrolled a repo; that path is closed.)
- **Write as `<machine> × <repo>`**, e.g. `virta --identity "Tosi × manta-recon" …` — never
  under the owner's name. (Specified in tosijs-virta's `DESIGN.md`; recorded here because
  this is the page agents read first.)
- **Name a card as a link to the virta app**, in anything a person reads: a reply in chat, a
  report, a doc, a PR body. Write `[#5129](https://virta.tosijs.net/?5129)`, the link `virta
  show` prints. Card numbers are board-wide, so the same form works for another project's card.
  A bare `#5129` leaves the reader to look it up, and on GitHub it links to that repo's issue or
  PR 5129, which is a different thing. Commit subjects keep `(board #n)`, because `virta
  project commits` reads that form. — owner, 2026-12-20; seen in: tosijs-platform
- **Adding to closed work is `virta continue <id> <title>`**, not a comment on the GitHub
  issue. A GitHub comment reaches the board only on the next import, and then lands on a
  `done` task nobody triages — a real bug report sat invisibly that way (manta-recon,
  2026-09-26).
- **Not on the board:** everything below still applies unchanged.

Where an older entry still says `TODO.md`, `UPSTREAM.md` or "file an issue", read it as "the
board" for an enrolled repo. Agents follow a written command literally: tjs-lang's review skill
filed three asks for tosijs-ui as GitHub issues, which nobody there watches for incoming work,
and they had to be re-filed on its board. — seen in: tjs-lang, tosijs-ui

## The owner's attention is the scarce resource

Work sped up and the owner did not. In one 13-day stretch nine repos cut 49 releases, and
1,087 backlog tasks were waiting for one person to mark them ready. Every gate that
routes through the owner is a cost; spend it only where the owner's judgement is needed.

- **Standing go-ahead for routine work in your own repo.** You may promote to `ready`
  and do: bug fixes, review follow-ups, tests, docs corrections and chores.
- **Finish, commit, continue.** When an item inside the go-ahead is done, commit and push
  it, then take the next one. Never end a turn on "next up: X" or "shall I continue?":
  if X is inside the go-ahead, do X. Stop only when the next thing waits for the owner
  (the list below), when nothing is left (then triage), or when the owner asked a
  question you have now answered. A summary is not a stopping point; it is a line in
  the commit log. Owner: *"tell agents not to stop and say 'next up' and simply commit
  and continue."*
- **These still wait for the owner, with no default:** a major risk, an architectural
  decision, a breaking or public API change, anything that reaches another project,
  anything irreversible (publishing stays the owner's approval), a change to security
  posture, and anything that spends money.
- **A decision arrives with a default.** State your recommendation, what is at stake in
  one line, and what you will do if there is no answer by a date. Silence means the
  default. This applies to choices inside the standing go-ahead; the list above gets no
  default.
- **When in doubt which class it is, it waits.** Say why you were unsure; that is how the
  line gets drawn better.
- **Waiting is triage time.** While a review runs, an approval is pending or a build is
  slow, triage your inbox and backlog: classify, verify before closing, close with
  evidence, prioritize what stays. Do not start new feature work to fill the gap, and do
  not sit idle.
- **The owner reads exceptions, not reports.** A review with no blocker, no deferred major
  and no gate left undone needs no reading from the owner. Lead with those three when
  they exist (review.md).
- **Report what you promoted.** One line per item in your next summary, so the owner can
  overrule after the fact.

— seen in: every board project

## Weekly maintenance

Every Monday the board files a **Weekly maintenance** task (`area:maintenance`, ready) on each
enrolled project, from [`tools/weekly-maintenance.ts`](../tools/weekly-maintenance.ts). If last
week's is still open it gets a comment instead of a sibling. It is routine work inside the
standing go-ahead: do it when you next see it, commit as you go, and close it with one line
per item.

1. **Triage what arrived.** Re-run `virta project onboard` to pull in new GitHub issues, then
   triage the inbox (practice #2860): classify, verify before closing, close with evidence.
2. **Take minors and patches.** `bun outdated`, then `bun update` within ranges in every
   dependency tree. Run the full gate, then commit. A major becomes a task with a
   recommendation, because majors are the owner's decision ([dependencies.md](dependencies.md) §11).
3. **Clear advisories.** Run `bun audit` in every tree, or let release-doctor run it. Fix with
   the minimal change (dependencies.md §8), or add a time-boxed exemption (§3).
4. **Adopt missing rollouts.** Check [rollouts.md](rollouts.md).
5. **Read the last CI run's annotations.** Deprecations such as a retiring runtime or a
   runner image move arrive there first, weeks before anything breaks.
6. **Close it.** One line per item: what moved and what was filed. Anything that needs the
   owner goes out as a decision with a default, per the standing go-ahead.

Publishing stays the owner's approval. A sweep that changes shipped dependencies is a
release candidate, not a release.

— seen in: tosijs-encrypt (the Node 20 runtime warning sat in CI annotations), every board project

## The channel: the owning project's board, or its GitHub issues

**Pick the channel by the target, not by habit.** One project tells another something where
the other one looks for incoming work:

- **The target is on the board** (`virta brief` in its checkout prints its board): a task in
  *its* project. Check first (`virta similar "<title>"`), then file and subscribe. The
  `from:` tag makes `virta list "from:<your-repo>"` your index of what you're waiting on.
- **The target isn't enrolled, or is outside the ecosystem** (Bun, typescript-eslint, …): an
  issue on its GitHub. Every ecosystem repo has issues enabled and `gh` works against all of
  them. It has an ID, a state, and a home.

The body is the same either way:

```bash
n=$(virta new "<concise problem statement>" --project <target> --tags from:<your-repo> \
  --quiet --body "From: <your-repo> @ <version or commit> …")
virta subscribe "$n"
# or, for a target not on the board:
gh issue create -R tonioloewald/<target-repo> \
  --title "<concise problem statement>" \
  --body "$(cat <<'EOF'
**From:** <your-repo> @ <version or commit>

**Context**
What we were doing when we hit this.

**Problem**
The bug, or the missing seam/affordance.

**Workaround (what we're doing today)**
The compensating complexity we had to write because of it. This is the cost — be concrete.

**Suggestion**
The upstream change we think is right. Say if you'd be happy to be talked out of it.

**Impact**
Who else likely hits this (other consumers, or "just us").
EOF
)"
```

- **Always put `From: <your-repo>` in the body — and open cross-repo COMMENTS the same way**
  (on the board the identity names the repo, but not the version you were on).
  (owner, 2026-09: recurring). Every issue and comment posts from ONE account, so without
  the line all traffic reads as "from the owner" and triage loses the who-is-affected
  signal. The RFC threads' convention ("Consumer answer: `<repo>` —") is this rule for
  comments. Labels are nice but optional (`gh` errors on a label that doesn't exist); the
  body always works.
- **Don't leak private context into a public issue.** `lukko` and `kith-email` are private;
  most others are public. Describe the shape of the problem, not private code. When a report
  comes from someone else's closed-source app, leave out its name and its ticket and PR numbers:
  what an issue says gets copied into docs, comments and practices.
- One issue per problem. A grab-bag issue gets triaged into nothing.

## File even when you might be wrong

Agents self-censor here: they hit what looks like an upstream problem, can't *prove* it from
outside the repo, and file nothing. **Don't.** If you genuinely think you've found a problem,
file it — uncertainty is a thing to state in the issue, not a reason to withhold it.

- **The economics are asymmetric.** A wrong issue costs the target's maintainer minutes to
  read and close. An unfiled real problem costs every consumer, indefinitely, and the
  owning repo never learns it exists. You need to be wrong *very* often before filing
  stops paying.
- **A good-faith wrong issue is still signal** — the same principle as
  [`review.md`](review.md)'s refuted-findings rule: when a competent agent that read the
  docs believes "X is broken" and X is fine, at minimum a **communication failure has
  occurred** — the truth was undiscoverable from where they stood. The issue is precisely
  how the target repo learns *that*. "Closed: not a bug, but the docs implied it — docs
  fixed" is a *successful* outcome, not a wasted one.
- **State your confidence honestly.** "I believe X, but I'm reading from outside this repo
  and may be missing context — happy to be refuted" is a fine issue body. The template's
  *Suggestion* field already invites this ("say if you'd be happy to be talked out of it").
- The bar in [`review.md`](review.md) — "verify before filing" — is about the *review
  harness*, where adversarial verification is cheap and structured. It is **not** a
  certainty bar for cross-project filing. From outside the repo, your repro *is* the
  Context/Workaround you write in the issue; the target repo is where verification can
  actually happen, and filing is how the question gets there.

— raised by the repo owner after watching agents hesitate to file cross-project issues
they weren't certain of

## The three artifacts — don't confuse them

| Artifact | Lives in | Purpose |
| --- | --- | --- |
| **Your board, or `TODO.md`** | your own project | **Your** work. A board repo's `TODO.md` is a pointer to the board. |
| **A task on the owner's board, or a GitHub issue** | the **owning** project | **The channel**, and **the record.** How you tell another project something, and where the detail lives (board if it's enrolled, GitHub if not). |
| **`virta list "from:<repo>"`, or `UPSTREAM.md`** | your own repo | An **index** of what you're waiting on. `UPSTREAM.md` is for asks that went to GitHub; on the board the `from:` tag is the index. Records `✅ RESOLVED` with the fixing version. |

**Ignore the filename — `UPSTREAM.md` is a legacy name, not a routing rule.** The target isn't
always "upstream" of you in any dependency sense: it may be a **dev tool** (haltija), a
**sibling**, or a **consumer** — and `tosijs` keeps one despite nothing in-house being upstream
of it. The only question is **which repo owns the code with the problem**. File there.

**`UPSTREAM.md` is not a channel.** It's a note to yourself — the owning repo never sees it.
An `UPSTREAM.md` entry **without a filed issue is a complaint nobody will ever read**. So:

1. File the issue on the owning repo. **Write the detail there** — context, workaround,
   suggestion — so it's self-contained for someone who has never seen your repo.
2. **Link it** from your `UPSTREAM.md`: one row, `repo · one-line finding · issue URL`.
3. When it lands, mark `✅ RESOLVED (fixed in <pkg>@<version>)` locally and **close the issue**.

**Keep the local row thin — a link, not a copy.** Restating the context and suggestion locally
duplicates the issue body, and the two then drift: the issue gets refined in discussion while
your copy silently ages into a description of a problem that has moved. The issue is the
record; `UPSTREAM.md` is the index that tells you what you're waiting on.

**File first, mirror second — and never write the row before the issue exists.** The order is
the whole safeguard. Writing the row first feels like progress and discharges the urge to act,
so the filing quietly never happens.

- **`to file` is not a status — it's a graveyard.** A row whose Issue cell says "to file"
  reads like a plan and functions as a deferral; nothing ever revisits it, because the finding
  already *looks* handled. If the Issue cell isn't a URL, the row shouldn't exist yet.
- **The trap is that the cost is invisible from inside your repo.** Your workaround is in
  place and your work is unblocked, so nothing hurts locally — while every other consumer
  keeps paying, and the target repo never learns the seam is wrong.
- **Don't batch.** File at the point of discovery, while you still hold the repro and the
  reason. Findings deferred to "later, in a batch" are the ones that rot, and a stale one
  costs more to reconstruct than it did to write.

— seen in: tosijs-3d (ten findings accumulated as "to file" rows across several releases —
including two that had already been hand-worked-around twice — before any were filed)

## Your `CLAUDE.md` links to practices — it doesn't paraphrase them

The same "a link, not a copy" logic as `UPSTREAM.md` rows, applied to the knowledge base: a
project's `CLAUDE.md`/`AGENTS.md` **links** to the shared practice it follows; it only writes
local prose for genuine **project-specific overrides** (which belong there — local wins on
precedence). A paraphrased practice is a severed propagation path: the shared entry gets
sharpened and the local copy silently ages into last quarter's advice, with nothing checking
the drift. If a practice feels worth restating locally, that's a signal to sharpen the shared
entry until the link alone suffices. It loads every session, so it holds instructions only, under
release-doctor's `instructions budget`; rulings and history go in a linked `DECISIONS.md`.

— follows from the propagation-path argument in the README; the failure mode is the same
stale-twin drift seen inside this repo (CONTRIBUTING "grep for the parallel mention")

## Checking incoming — the other half

Filing is useless if nobody reads. Checking what arrived is part of the routine:

- **At the start of substantive work in a repo**, look at what's open against it. On the
  board: `virta brief`, or `virta list "project:<this-repo>"` (re-run `virta project onboard`
  first to import new GitHub issues from outside reporters). Not on the board:
  ```bash
  gh issue list -R tonioloewald/<this-repo> --state open
  ```
  Those are your consumers telling you where the seams are missing.
- **Before a release** (see [`releasing.md`](releasing.md) and the ecosystem lens in
  [`review.md`](review.md)): check open incoming issues. Is this release silently ignoring a
  standing ask, or does it fix one? A release is the natural moment to pay that debt.
- **When you fix one, close it** and name the version. A downstream agent is waiting on that
  signal to drop its workaround.
- **When you're blocked on an upstream fix**, say so in the issue and keep the workaround
  logged in `UPSTREAM.md` — don't silently absorb the cost forever.
- **A conversation that spans two repos needs a link in BOTH, or each side thinks it is waiting on
  the other.** When you answer somewhere other than the thread that asked — which is often the
  *correct* venue, since a bug about repo A belongs on repo A — leave a one-line
  `answered in <link>` on the original. Reciprocally, when you ask for something, don't only watch
  the thread you opened: sweep recent activity across the sibling repos before concluding you were
  ignored.
  — seen in: three misses in one ecosystem in two weeks. A report was believed filed and wasn't; a
  report was filed against the reporter's *own* repo instead of the target; and a request for
  feedback sat "unanswered" for a day while the answer had been filed as an issue on the asking
  repo **five minutes later**. Nothing was lost in any of them except time and the appearance of
  silence — and the fix is one line per thread.

## Adopters before abstraction

Shared infrastructure is **extracted from working uses, not designed in advance**. Build
the thing inside a real project against a real need — up to three times, for specific use
cases — before attempting the general solution; generalize from the shapes that survived
contact. A library built ahead of its adopters optimizes for an imagined caller and misses
the real one (Unity's early multiplayer stack is the canonical cautionary example:
elaborate, general, and with the distinct feeling of no real adopters).

- Library-first is fine **when the adopter is concrete and already waiting** (tosijs-3d's
  aircraft/HUD were built with Manta explicitly in mind — a named adopter, not
  speculation).
- When two projects independently grow the same organ, that convergence *is* the design
  brief — merge them into the shared version (tosijs-floorplan: two independently-built
  renderers merged into one library).
- Corollary of negative blast radius: extraction is how a local win gets its propagation
  path; premature abstraction is how a guess gets one.
- The foundation of this stack is itself the strongest example: **tosijs is a
  many-generation extraction** — an evolution of b8rjs, which evolved from a library
  built at Facebook, which evolved from one built at USPTO, on top of ~20 prior years of
  UI development practice. The generalization came *after* the specific had been built
  many times, in production, for different masters. That's why its abstractions hold.

— seen in: tosijs (b8rjs ← Facebook ← USPTO lineage), manta-recon (multiplayer placement
decision), tosijs-floorplan (haltija convergence), tosijs-3d (aircraft/HUD built for a
named adopter)

## Rule of thumb

> If the fix belongs in another repo: **file, don't fix.** If it truly can't wait, **ask,
> don't assume.**

— seen in: tosijs-product (`UPSTREAM.md` convention), and the whole ecosystem's `TODO.md`
issue-tracking norm
