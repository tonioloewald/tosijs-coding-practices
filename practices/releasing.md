# Releasing

Libraries in this ecosystem build and test **locally**, and built artifacts are committed to git,
so they must be regenerated, never hand-edited. **Publishing** now goes through a CI workflow in
repos that have adopted [publishing-via-oidc.md](./publishing-via-oidc.md) (tosijs-ui first,
2026-09-26); the rest still publish by hand as described below.
— seen in: tosijs, tosijs-ui, tosijs-3d, tosijs-product, tjs-lang, tosijs-schema, haltija, tosijs-editor

For where the built site goes (GitHub Pages / Firebase / Cloudflare), see
[deployment](./deployment.md). This doc is about **packaging, versioning, tagging, and publishing**.

> **Repos with `.github/workflows/publish.yml`:** the agent tags, pushes and triggers the
> Publish workflow, and starts `tools/publish-watch.ts`, which asks the maintainer to approve only
> once npm can take the approval and closes the request when the run has verified the release;
> the maintainer approves with 2FA (npmjs.com → Staged Packages, works from a phone). Approval
> came after the run's ~5½-hour wait? Run it again with `verify_only`. The rest of this note applies to repos that have not adopted
> it. See [publishing-via-oidc.md](./publishing-via-oidc.md).
>
> **The maintainer publishes, not the agent — npm requires an interactive
> biometric 2FA confirmation** (observed on tosijs 1.10.0, 2026-09-04). There is
> no flag for it and no code to pass through; it is a hardware prompt on the
> maintainer's machine. So an agent's release work ends at _"pushed, gates
> green, ready to publish"_ — offer that state and stop. Do not narrate a
> publish you cannot perform, and do not treat "we can publish" as authority to
> try. **What the agent SHOULD do is everything on the far side of it:**
> step 8b (`npm view <pkg> dist-tags` — did `latest` move, and only that?),
> step 8c (install the published tarball into a scratch dir and exercise the
> headline feature), byte-compare the published bundles against the release
> commit, then tag and push the tag. Those are the steps that catch a bad
> publish, and they are all agent-runnable.
>
> **Publishing is otherwise plain `npm publish`. Do NOT tell the maintainer to pass `--otp`.**
> This note used to say an OTP was required. It has not been for weeks (as of 2026-09-04),
> and the stale line caused an agent to prescribe `--otp=<code>` twice in one session — the
> second time after being corrected. Release instructions get copied and run, not read
> critically, so a wrong flag here costs a failed publish and a round trip every time.
>
> The underlying situation does move — npm has been tightening tokens that bypass 2FA — so if
> publishing ever demands a one-time code again, **fix this note in the same commit** instead
> of working around it locally. The replacement, publishing from a tag via GitHub OIDC with
> npm staged publishing (no long-lived credential anywhere), is **adopted**: see
> [publishing-via-oidc.md](./publishing-via-oidc.md). Move a repo onto it rather than
> repairing the manual path.

## Generate the release-total size delta — don't remember it

**Per-commit deltas are what get written; release totals are what get read.** Each commit
that moves a bundle records its own increment in the budget file's comment ("+318 gz
here"), which is correct and useless to the person reading the CHANGELOG, who wants
"what did this release cost?"

Worse, the per-commit figures go stale _within the release_: a header written when a
bundle measured 44_246 is 126 B wrong by the time three more commits land. tosijs has now
hand-fixed that drift in two consecutive releases — and the second fix, written to correct
the first, introduced its own stale number. **Two rounds of hand-fixing the same class is
the signal to automate it.**

Have the size gate print a delta against the previous tag's committed `dist/`, next to the
absolute figures it already prints. Both artifacts are on disk (`dist/` is committed) and
both are measured by the same compressor, so it is a few lines and no new machinery:

```
gzip budgets: module.js 44_381/46_000 (+453 since v1.10.1)
```

Then the CHANGELOG quotes a generated number instead of a remembered one. And where a
budget's comment states a measurement, assert the stated figure against the actual
`budget` in the build — a comment that can drift silently from the value beneath it is a
comment nobody can trust to read.

### Emitted by the build is NOT written by the build

_(tosijs `v1.10.1..8d9a752`, 1.11.0 round 10 — the fourth consecutive review to find the
same table stale.)_

The advice above was taken, correctly, and **it did not work**. tosijs built the delta
emitter, printed `paste into the CHANGELOG`, and then shipped a release-totals table wrong
in **all seven rows** — because a human pastes, and across five builds nobody re-pasted.
The failure is not carelessness: the emitter runs at _build_ time and the paste is needed
at _tag_ time, and every commit in between silently invalidates it.

What made it worse than a wrong digit: the table said `+0` for the three bundles that do
not carry the agent surface, and the sentence beneath it promised **"a consumer who never
imports it pays nothing for this release."** They paid ~63 gz bytes. A stale number
becomes a false guarantee the moment prose reasons from it.

So the rule is sharper than "generate the numbers":

> **A number a human transcribes is a number that drifts, however good the thing that
> computed it.** Either the build _writes the file_, or a gate _compares the file to a
> live measurement_. Printing it for a human to copy is neither, and it looks exactly like
> a solved problem — the emitter's own preamble said "the numbers now come from the thing
> that measures them" directly above seven wrong ones.

Two corollaries, both paid for:

- **Pick the artifact so the fact cannot go stale.** tosijs moved the figures that keep
  drifting (absolute size, headroom) out of hand-written comments entirely, leaving only
  _decisions_ — "45_000 → 46_000, because X" — which do not rot. The build prints a budget
  ledger for anything you actually need the current number of.
- **A gate that only checks presence will pass over all of this.** The repo had a test
  asserting each budget comment "mentions the number it sits above"; it was green
  throughout, because the wrong figures were elsewhere in the same comment.

## Before cutting any tag: run the tiered review

**The review triggers on the work, not the version letter** (review.md "The tiered review
structure" — the nine-lens-on-every-minor rule is retired; it distorted version numbering).
Tier 0 (`bun tools/release-doctor.ts`) before any model review; `tier: "always-on"` for any
substantive diff during development; `tier: "pre-minor"` once per coherent body of work,
before the tag — whatever letter the release ends up wearing. Runnable:
[`/pre-release-review`](../tools/README.md).

Unresolved correctness/security findings **block** the release. Route the rest by lens
(review.md's routing table) — never silently drop one. Only start the flow below once the
review is clean or its open findings are consciously deferred.

**Settle your incoming asks.** Before releasing, check what consumers have filed against you
and act on it — a release is when that debt comes due. On the board: `virta list
"project:<this-repo>"` (after `virta project onboard`, which imports new GitHub issues). Not on
the board:

```bash
gh issue list -R tonioloewald/<this-repo> --state open
```

Fix what this release should fix, and **close each fixed one naming the version** — a
downstream agent is waiting on that signal to drop its workaround. See
[`cross-project.md`](cross-project.md).

**Hand the release to the owner as a test checklist** where the repo has a dev site
([`testing.md`](testing.md#hand-features-and-fixes-to-a-person-as-a-test-checklist-then-wait-on-it)).
Build it from the CHANGELOG's user-visible entries and the review's items that need a person,
post it, and tag once it comes back all 👍. A 👎 is a failing test, and it blocks the tag the
same way. This is the form for a repo's "a person drives every demo" step (tosijs-3d's 5a).

## Say what you are NOT fixing, in one place

A review produces findings. Some get fixed; the rest need a decision written down, or the
record cannot distinguish one from the other.

tjs-lang's `TODO.md` carried, verbatim:

> ### 14 majors from the re-review, not yet worked

That reads identically whether the majors were triaged and deliberately deferred, or
nobody got to them and the release went out anyway. A reader six months later — including
the author — cannot tell which, and neither can anyone deciding whether to trust the next
release's process.

> **A release whose review left confirmed findings unfixed must say so in ONE place, with
> three things: what they are, the decision, and the version they are deferred to.** An
> unannotated open-findings list is indistinguishable from an oversight, and will be read
> as one.

Three things make it practical rather than ceremonial:

1. **One place.** Split across `TODO.md`, a review report and a changelog, it is not a
   record — it is three partial records that will drift.
2. **The decision is the content.** "Deferred to 0.14.0; all in the TS converter, which no
   shipped consumer path touches" is a record. "Not yet worked" is an absence.
3. **Deferring is fine.** This does not say fix everything before shipping. It says the
   choice must be legible. The failure it prevents is not shipping with known majors; it is
   being unable to show afterwards that you _chose_ to. — seen in: tjs-lang (0.13.0)

## Which number moves: version by narrative, not by semver's letter

Semver's _letter_ says any backwards-compatible new functionality is a minor. Followed
literally, that inflates the version number: every small forward step becomes a release
milestone, and a library sprints through minors that mark nothing a human would call a release.
This stack versions by **narrative** instead — the number should tell a consumer _what happened_,
not _that the API grew by one function_.

- **Patch** — incremental additive work that breaks nothing: a new export, a small feature, a
  doc or dependency fix. **This is the default, even when it enlarges the public API.** You
  accrete patches while building _toward_ something.
- **Minor** — a **coherent body** of new functionality landing together (the "something" the
  patches were building toward), **and/or a breaking change**.
- **Major** — reserved per the project's own threshold (pre-1.0 libraries often carry breaks in
  minors; say so in the project's `CLAUDE.md`).

The failure mode is cutting a minor because a change is _technically_ additive. Don't. If you're
unsure, it's a patch — a minor is a claim that a chapter closed. — seen in: tosijs-product (six
helpers exported → 0.6.2 patch, not 0.7.0; the additive-so-minor reflex was the wrong call)

The opposite mistake is cheaper to make and costs consumers more: **a request for "a patch" is a
request for a release, not a ruling on its number.** When someone asks for "a patch for X", read
the `[Unreleased]` section before agreeing. If it opens with **⚠️ Breaking** (a raised peer floor,
a changed default, a value that now means something else), the release is a minor whatever it
was called, because on 0.x a caret range (`^0.4.0`) admits every 0.4.x, so a breaking 0.4.1
reaches every consumer silently. Say so and offer the two honest shapes: a real patch branched
from the last tag with only the non-breaking fixes, or the minor from main. — seen in:
tosijs-3d-ensemble 0.5.0 ("can we cut a patch for manta?" over 25 commits whose CHANGELOG opened
with Breaking; the owner chose the minor). Covers tosijs-3d-ensemble v0.4.0..b983433.

**If the owner chooses a patch anyway, the release says so.** Breaking toward correctness
(refusing code that was already wrong) can be the owner's call for a patch, so that consumers
on `^0.14.0` get the fixes without changing their ranges. Then every entry that makes code
that used to pass fail is marked **BREAKING**, and the section opens with why it's still a
patch. `release-doctor` warns about a patch section that says something "now fails" or "is
refused" with no Breaking marker. — seen in: tjs-lang (0.13.6 and 0.14.1, patches by the
owner's choice; 0.14.1's CHANGELOG is the model)

## Cutting a release (canonical flow)

1. **Bump `version`** in `package.json` (semver) — this is the single source of truth (below).
2. **Add a `CHANGELOG.md` entry** under the new version (Keep a Changelog format). Every
   product ships a changelog (see [`development.md`](development.md) "Baseline artifacts") —
   if this project doesn't have one yet, create it now and backfill coarsely from git tags.
   When an entry fixes a vulnerability present in **already-shipped** versions, **state which
   versions are affected** ("0.11.0 and earlier are affected") — a pinned downstream can't tell
   a security fix from a nice-to-have improvement otherwise, and won't know it must upgrade.
   Frame security fixes as fixes, not features.
   **Build the entry from the commits, not from memory:** every `feat` and `fix` subject since
   the last published version (`git log --format=%s v<last>..HEAD`) is in the entry, or is
   waived by name in the release commit. An entry kept up by hand across weeks of work loses
   whole features: tosijs-platform 0.4.0's was missing `serve:local`, rooms and about a dozen
   more until its review rebuilt it this way (M5, 5bd9c8e..b0576cc). A release-doctor check is
   filed (virta #4545).
3. **Run the tests. Explicitly. The build does not run them.**

   This step used to read _"run `bun run build` — it runs tests… exits non-zero, do not ship."_
   **That was false**, and it was the most dangerous sentence in this file. In tosijs-ui,
   `"build": "bun bin/dev.ts --build-only"` compiles and exits 0 without running a single test.
   An agent cutting a release by the book saw a green build and believed the suite had passed
   when it never ran — which is how the Playwright lane sat **red across 23 tags in ~4 weeks**.

   So: **name every lane and run every lane.** A project with three test lanes has three
   commands, and a green build is evidence about none of them. Check what `build` actually does
   before you trust it (`grep '"build"' package.json`), and if a lane is not in CI, it will rot
   silently — run it locally before every release, no exceptions.

   A second instance of the same trap: tjs-lang's fast lane (`test:fast`) sets
   `SKIP_LLM_TESTS=1 SKIP_BENCHMARKS=1`, so the benchmark and LLM tiers only run in the full
   `bun test`. A vector-search benchmark silently drifted to a **27× flake** — it asserted a 3×
   ratio on a single sub-millisecond measurement — because nothing ran that lane between
   releases. The fix was two-fold: repair the benchmark (time 50 iterations, not one), and stop
   trusting convention — make the full-suite run a **hard, enforced** pre-tag gate (see
   [Tagging](#tagging)). The lanes your fast loop skips are exactly the ones that rot, so the
   release gate must run the _whole_ suite, and enforcement beats discipline. — seen in:
   tosijs-ui, tjs-lang

4. **Build** — run the project's build (usually `bun run build`). It stamps `version.ts` and
   regenerates `dist/` (+ `docs/` for doc-site projects). — seen in: tosijs, tosijs-ui, tosijs-schema
5. **Commit everything**, including regenerated `dist/`/`docs/`, with a `vX.Y.Z: <summary>` message.
6. **Push commits** — `git push`. Not tags yet.
7. **Publish** the npm package: `npm publish` (the `files` field controls the tarball — usually
   just `dist/`, `LICENSE`, `README.md`).

   **In a repo with `publish.yml`, steps 7 and 8 swap:** tag and push the tag first, because the
   workflow checks out the tag. That is safe here: a run that fails before staging burns nothing,
   and a tag that was never published may be moved (it happened five times during the
   tosijs-ui 1.15.3 pilot). Then trigger the workflow, have the maintainer approve, and treat
   the green run as the success signal. See [publishing-via-oidc.md](./publishing-via-oidc.md).
8. **Tag only once the publish has LANDED**, then push the tag — **manual path only.** A repo on
   [`publish.yml`](publishing-via-oidc.md) tags FIRST, because the workflow publishes *from* the
   tag. The rule's purpose still holds there: the tag is ahead of npm only for the length of one
   run, the workflow refuses a tag whose version is already published, and a tag that never
   reaches npm stays unpublished and may be moved (it burns nothing until staged). Run the
   workflow's checks before tagging when you can, so the tag is not moved repeatedly.
   `git tag -a vX.Y.Z -m "…" && git push --tags` (see [Tagging](#tagging)).

   ⚠️ **This order used to be the other way round, and the checklist contradicted the rule it
   links to.** [Tagging](#tagging) already said _"a tag is part of publishing, not a step ahead
   of it"_ — while steps 6–8 here said tag, push tags, then publish. An agent following the
   numbered list literally did exactly that, the publish then failed on dead npm credentials,
   and the repo was left with a tag naming a version the registry had never heard of and a
   red `tag/publish reconciliation` gate. Nothing was lost — the tag was local and
   `git tag -d` fixed it — but the checklist was the thing that produced the state the rule
   exists to prevent.

   A numbered flow is what gets followed; a rule 480 lines below it is what gets quoted
   afterwards. When the two disagree, fix the flow. Owner: _"we shouldn't be tagging until
   after a publish lands but we can always move them if we have to."_ — seen in:
   tosijs-3d-ensemble 0.3.0 (2026-09-15), `8eb8461..630a24e`

8a-note. **In a repo on [`publish.yml`](publishing-via-oidc.md) none of this applies:** the agent
    triggers the workflow, npm's OIDC trusted publishing needs no token, and the maintainer approves
    the staged version with 2FA. What follows is the manual path.

    **An agent cannot publish, and OTP is no longer an option.** npm one-time-password
    publishing is no longer available, so a human running `npm publish` interactively and an
    agent shelling out to it are both blocked — publishing requires a configured granular
    access or automation token.

    Two consequences for the flow, both learned the expensive way:

    - **Hand the publish over explicitly, and ask for its output.** An agent that prepares a
      release and then says "run `npm publish`" has handed off the one step that produces the
      authoritative success signal. Ask for what npm printed; do not reconstruct it from the
      registry (see "Ask what the publish COMMAND said", above).
    - **Sequence dependent publishes deliberately.** When release A depends on release B at
      `^x`, B must reach the registry *and propagate* before A can even `install`. Say the
      order out loud in the handover rather than assuming it is obvious, and expect minutes
      between them, not seconds. — seen in: tosijs-editor 0.4.5 depending on
      tosijs-kilpi 1.0.0 (2026-09-18)

8b. **Confirm the publish actually landed**, the same way step 3b confirms the CI runs did:

```bash
npm view <pkg> dist-tags        # is the new version there, under the tag you meant?
npm view <pkg> version          # did `latest` move — and did you MEAN it to?
```

A tag in git is not a version on the registry. Measured cost: haltija had **ten of sixteen
tags since 1.5.2 never published** — `npm view` said `1.11.2` while the repo was tagged
`v1.11.3`. Nobody noticed because every local check (tests, build, tag, push) was green; the
only failing step was the one nobody looked at afterwards. Releases are cumulative, so the
user-visible damage was small — but "we shipped it" was false for a year of tags.

Check `latest` specifically when publishing a **prerelease**: the point of `--tag rc` is that
`latest` does not move, and the only way to know it didn't is to look.

**Registry reads lag publishes — ask with the cache off, and wait before concluding.**
When the maintainer says a version is published and your read disagrees, **the
overwhelmingly likely truth is lag, not error**: visibility can trail a successful publish
by minutes. Poll (direct fetch) for a few minutes before concluding anything, and never
lecture the human over a propagation delay — the recorded owner-side cost of that reflex
is real. (tosijs-ui#178's self-verifying publish workflow retires the ambiguity:
"published" becomes a machine-verified claim.) `npm view` answers from cache and
can serve a stale version minutes after a publish: one repo's `npm view` said 0.7.8 while a
direct registry fetch returned 0.8.0, producing a wasted "the publish failed" detour in one
project and a **wrong changelog entry** in another (it recorded that a version never reached
npm when it had). Any check that asks the registry a question uses `--prefer-online` or a
direct fetch (`curl https://registry.npmjs.org/<pkg>`), or it answers confidently and
wrongly. — seen in: tosijs-3d, tosijs-3d-ensemble

**A direct fetch is necessary and NOT sufficient — a negative needs a second look.** The
paragraph above is about `npm view`'s cache; this is the trap one layer down. An agent
fetched the packument directly, saw the new version absent AND a `modified` timestamp twelve
days old, and concluded from the timestamp that the publish had never been accepted — "this
is not lag." The publish landed 56 seconds later. The reasoning was structurally wrong: a
stale `modified` cannot distinguish _never written_ from _not written yet_, because both look
identical to a reader who is early.

So **"it is not there" is a provisional answer and "it never landed" is a claim**, and the
second needs a second observation a minute later, from more than one path — packument,
`/<pkg>/<version>` (404 vs 200), the abbreviated packument, an independent CDN like unpkg.
The owner's one-line correction was _"check again, npmjs is frequently lagged"_, and it was
the second time in the same project that a confident lag diagnosis had to be retracted.

**Ask what the publish COMMAND said before diagnosing from the registry.** Third retraction,
now in a third project. An agent that cannot run `npm publish` itself (OTP, see below) polled
the registry, saw the old version from both `npm view` AND a direct packument fetch, and
reported "the publish didn't land — this isn't cache staleness." It had landed. npm's own
output had said so:

```
note: Your package is being processed and may take a few minutes to become available.

+ tosijs-kilpi@1.0.0
```

That line is **more authoritative than any registry read** — it is the registry telling the
publisher it accepted the write and has not finished propagating it — and it costs one
question. When someone else runs the publish, the first move on an unexpected registry answer
is _"what did npm print?"_, not another fetch. Two independent paths agreeing means nothing
here: both read the same propagating state, so they agree with each other and disagree with
reality. — seen in: tosijs-editor / kilpi 1.0.0 (2026-09-18)
Telling a maintainer their publish failed when it is merely in flight costs them a trip back
to their desk. — seen in: tosijs-3d-ensemble 0.3.0 (2026-09-16)

**An INTERRUPTED `npm login` is indistinguishable from an expired token, and both are
silent.** Since npm 9, `npm login` defaults to the web flow: it opens a browser, and the
session is only established when that browser hands the token back. Close the window, the
tab, or the shell before it does — impatience, a completed-looking page — and the login never
finishes.

The residue is the problem. `~/.npmrc` still holds an `_authToken`, so nothing looks missing;
the registry answers **401** to it, so the next `npm publish` fails with an error that reads
like a registry problem rather than a login problem. An agent seeing token-present-plus-401
in this project diagnosed "expired or revoked", which was wrong and fit the evidence exactly
as well.

The discriminator is one line, and it belongs between login and publish:

```bash
npm whoami        # prints your username, or 401 → the login did not finish
```

Do not turn this into advice for the maintainer — it is a check the RELEASE FLOW should
carry, and 2FA mechanism makes no difference to it: a biometric/WebAuthn prompt happens after
npm has a valid session, so a dead session fails before the passkey is ever reached. — seen
in: tosijs-3d-ensemble 0.3.0 (2026-09-15); mechanism described by the owner

8c. **Install what you published, from the registry, and run it.** Not the local tarball —
`npm pack` proves the files you _have_; only a registry install proves what a consumer _gets_.

```bash
cd $(mktemp -d) && npm init -y >/dev/null && npm i <pkg>@<tag>
./node_modules/.bin/<cli> --version    # and one real command
```

For a library, import it the way the README tells people to. This is the cheapest possible
test and it covers the class of bug no unit suite can: wrong `files`, a missing `bin`, an
export map that resolves in-repo and not out of it, a `dist/` that was never rebuilt.
— seen in: haltija 1.12.0-rc, where installing the candidate and importing `haltija/test`
revealed that a module-scope singleton made a new warning fire on IMPORT — scolding callers
who had done the right thing. Reasoning about the manifest would never have shown it.

**Why dogfooding cannot substitute for this step: dogfood catches behaviour and is blind to
packaging, by construction.** The dev loop shares the library's environment — sibling
checkout on disk, Bun, a bundler — so packaging bugs are invisible _because of_ it, not
despite it: an unexported symbol resolves against the sibling checkout; extensionless
`dist/` imports resolve under any bundler; a duplicate-instance hazard is flattened by the
bundler, so even an explicit `instanceof` assertion passes vacuously in a bundled consumer
(measured). A scratch consumer's entire value is _not having your environment_ — it is not
"more dogfood," and it is not in tension with a dogfood-first practice.
— seen in: manta-recon (four of its five cross-repo integration failures were this class),
tosijs-3d-ensemble ("this project's own loop is Bun and a bundler, and so is the doc site,
and so was the first consumer")

9. **A project on the virta board: showcase what shipped; skip the scoreboard.** The board
   already tracks version, activity and status live, so a hand-run scoreboard refresh only
   duplicates it (owner, 2026-10-04). Instead, give each closed task worth showing off a
   showcase — `virta showcase #n "what it does" --media ./shot.png --link <docs>` — a
   picture, one line (≤200 chars, **bold** only) and a link, in the board's carousel. Pick
   work a reader can SEE; a fix with nothing to look at needs no showcase.

   **A project NOT on the board** still updates its row in the shared scoreboard — the
   "Project scoreboard" table in the practices repo's `README.md`. **The fact cells are
   machine-written**: run `bun tools/scoreboard.ts` (in that repo) to refresh Version and
   "As of" from the registry and GitHub; write the Activity cell yourself — **2–5 short
   highlights, newest first, REPLACING the old cell, not appending** (a dashboard, not a
   ledger; the story lives in your CHANGELOG, and git history keeps every superseded cell).
   This is the practices repo's no-signoff carve-out, so commit directly — but with
   **`git pull --no-rebase`** (that repo inverts the rebase rule; see its
   `CONTRIBUTING.md`). Do it even for a beta/patch: a stale scoreboard is worse than none.

10. **Post a short after-action report** — append a section to `reviews/AAR.md` in the
    project repo (newest first). **Five minutes, 3–6 bullets, facts not analysis:**

```markdown
## <version> — YYYY-MM-DD

- Went well: …
- Didn't: …
- Surprised: …
- Friction: … (what felt slow or annoying — the habituation check)
- Cycle: none | <blocker→fix→blocker, one line>
```

Do **not** analyze in the AAR — no root-causing, no proposals; that would lengthen the
release loop, which is the thing this replaces. The whys are asked _periodically_: the
Tier 3 quarterly audit reads accumulated AARs across projects for patterns and
opportunities (recurring friction → a tooling opportunity; recurring cycles → the two
why-questions in `review.md` "Lenses are cascades"; recurring "went well" → a candidate
practice). A pattern is visible across five AARs that is invisible inside any one release.

> **Stop the dev server before you build/commit.** `bun start` continuously rewrites
> `docs/iife.js` on every change and re-dirties the tree between `git add` and `git commit`,
> so a running watcher will strand a half-committed release. — seen in: tosijs-3d, tosijs

### Build steps never write tracked source

The rule behind the note above: a build or dev step writes only to its output directory. A
step that regenerates a tracked file (a bundled `docs/iife.js`, a toc block rewritten into a
source `.md`) re-dirties the tree between `git add` and `git commit`, and in parallel
worktrees dirties every lane that builds. Generate into the build output, or give the step a
check mode that fails instead of writing. — seen in: tosijs (`docs/iife.js`), tosijs-3d,
dramatis3d (tosijs-ui `buildSite` rewriting the toc in `site/docs/docs.md`; four swarm lanes
reverted it — reports/2026-11-02-swarm-run.md, review write-back for 14b948a..191c83d)

## Version is stamped, never hand-edited

- `package.json` `version` is the ONLY place you edit. A prebuild writes `src/version.ts`
  from it and re-exports it from `index.ts`; hand-edits to `version.ts` are overwritten.
  The trap is bumping the constant and forgetting `package.json`, or vice-versa.
  — seen in: tosijs, react-tosijs, tosijs-editor, haltija
- Desktop (Tauri) builds auto-sync `package.json` version into `src-tauri/tauri.conf.json`
  on every build for the same reason — one source of truth, no drift. — seen in: lukko, kith-email

## Versioning philosophy: break toward correctness, but know who you're breaking

When a project's consumers are **all in-ecosystem** (sibling repos you control, on lockfiles/CI),
**breaking toward correctness — announced and documented, in a minor — is the right default.**
The conservative machinery (opt-in flags, deprecation windows, a whole legacy mode) is real
standing complexity that only pays for itself against a large **unknown external** base. Don't
build it speculatively. But hold three distinctions, because they change the answer in specific
cases — worked out over tosijs-schema's three breaking-in-a-minor releases (1.5.0, 1.7.0, 1.8.0):

- **The break's CLASS decides whether a "legacy-loose" escape hatch is ever acceptable.**
  A **fail-open / security** fix (the old behavior was a _hole_ — `additionalProperties` not
  enforced, a prototype-key bypass) must **never** get a loose opt-in; that option is literally
  "keep the vulnerability," and these deserve the _most_ aggressive treatment (GHSA-adjacent). A
  **spec-conformance** tightening (accepted more than the spec but leaked nothing — `date-time`
  → RFC 3339) _may_ carry a loose opt-in if you want one. Scope any escape hatch to the
  conformance class only.
- **The trigger for "deprecate-then-major" is break FREQUENCY, not just external consumers.**
  Even in-ecosystem, a consumer would rather absorb one `2.0.0` migration than a trickle of
  surprise minor breaks. Rare breaks → minors are fine. If you notice you're shipping a breaking
  minor every few weeks, batch them into a major (loose defaults deprecated-but-working in
  between) to cut the drip — regardless of who consumes.
  - **But the batch trigger is subordinate to the CLASS distinction above: a fail-open fix
    cannot be batched.** Batching means "loose defaults deprecated-but-working in between" —
    which for a fail-open hole is exactly the forbidden opt-in ("keep the vulnerability" for
    the length of the deprecation window). So when the frequency trigger fires on a run of
    breaks that are _mixed_ class, batch the conformance-class ones and **ship the fail-open
    ones now anyway** — the disposition is "ship now, cannot batch," and it should be recorded,
    not left as a silent contradiction of the frequency rule. tosijs-schema tripped this at
    1.8.0: three breaking minors (1.5.0, 1.7.0, 1.8.0; the last two four days apart) crossed
    the frequency line, but 1.5.0 and 1.8.0 were fail-open closures that had to ship promptly,
    and only 1.7.0 (a `date-time` conformance tightening) was ever batchable. Frequency alone
    would have said "hold for a 2.0.0"; the class rule overrode it.
- **"No significant external consumers" is an assumption, so keep validating it.** The whole
  policy rests on it. The nine-lens review's lens 7b now glances at npm downloads + GitHub
  dependents on a breaking release ([`review.md`](review.md) §7b) so a footprint that quietly
  grew gets noticed _before_ a break bites someone.

— seen in: tosijs-schema (versioning policy in its README, breaking-in-a-minor 1.5.0 + 1.7.0 +
1.8.0; the 1.8.0 review recorded the "ship-now-cannot-batch" disposition when the frequency
trigger fired on mixed-class breaks).

## Responsibility scales with the MEASURED user base — don't cosplay Firebase

Code quality and correctness are unconditional — they are for the code and for us, and no
audience size changes them. **Release-process _worry_ is not unconditional**: anxiety about an
rc briefly exposed as `latest`, an unpublished tag, or a breaking minor is proportional to the
**measured** consumer base, not an imagined one.

- **Measure, don't imagine — and know each instrument's failure mode.** Raw npm downloads are
  the WEAKEST signal: every published package collects ~50–250/month of mirror/scanner noise
  (measured: a package with zero plausible consumers drew 245/month), and an ecosystem's own
  CI, cloud agent sessions, and transitive dependency edges generate thousands more — the
  weekly sweep alone installs every package. Instruments that actually distinguish, weakest to
  strongest: per-version download shape (scanners pull _every_ version — 58–111 distinct
  versions/week downloaded is a crawler signature; a top version three majors stale is
  machines, not humans); jsDelivr hits — but read the **per-file** breakdown
  (`data.jsdelivr.com/v1/stats/packages/npm/<pkg>@<ver>/files`), not the total: a crawler
  enumerates the whole file tree evenly (measured: 2,160 hits/month on one stale version,
  4–5 per file including `.d.ts` and icon-data files — a bot, and most of the package's
  apparent CDN traffic), while a real script-tag audience concentrates on the published
  bundle (`dist/iife.js`) at a current version; GitHub dependents graph (`/network/dependents`, subtract your own repos); GitHub
  code search for the package in external `package.json`s; and strongest, **humans** —
  non-owner issue/PR authors. ⚠️ **The npm search API silently does not support
  `dependencies:<pkg>`** — it free-texts the query and returns garbage: measured 187,439
  "dependents" for tosijs-ui and 0 for tosijs _in the same minute_. Both of the wild consumer
  estimates that prompted this measurement (zero / 100k+) trace to that one broken query.
- **Baseline, measured 2026-08-25:** on the _public_ instruments, the only identified external
  usage is **a friend of the owner who kicked AJS's tires early on** (two experimental repos
  consuming tosijs + tosijs-schema); **zero** external repos in any GitHub dependents graph;
  **zero** non-owner issue or PR authors ever, on any repo (dependabot aside). **But the public
  instruments missed real consumers:** per the owner, **Nonono** (his previous startup) and
  **Snowfox** use(d) **tosijs and tosijs-ui** in production, in private repos — invisible to
  every instrument above. So: tosijs and tosijs-ui carry real production responsibility (to
  _known, contactable_ organizations — a known counterparty can absorb a coordinated break in a
  way an anonymous base cannot); the rest of the ecosystem remains measured-zero. The
  methodological lesson: **the instruments only see public surface — for private/commercial
  usage, the owner's own knowledge is the instrument. Ask before concluding zero.** Download counts are fully explicable by self-generated traffic + noise.
  The _internal_ base is the real one: 21 in-ecosystem manifests (tosijs ×17, tosijs-ui ×16,
  tjs-lang ×8, tosijs-schema ×7, haltija ×4 as a dependency plus CLI use everywhere).
  Absence can't be proven (vendored copies, CDN script tags, and private repos are invisible)
  — so re-measure at each decision rather than caching this conclusion.
- **Severity scales with audience; SEQUENCING does not** (amended 2026-09 — the practices
  audit found the original wording pre-graded the ecosystem's most-recurring defect class as
  ignorable, self-fulfillingly: unlanded releases prevent the consumers that would raise the
  grade). On a zero-consumer package a publish-integrity slip is still not an _incident_ —
  but "Land the current release before starting the next" outranks this calibration: a
  tag/publish/tree divergence **always blocks further version work on that package** until
  reconciled. `tools/release-doctor.ts` makes the check mechanical. Don't grade it major,
  don't build ceremony against it — just land the plane before touching the throttle again. Reviews and
  sweeps should grade breakage/publish-state findings **against the measured base**: major on a
  package with real users, notable on one without.
- **The error is live in both directions, and the same instrument fixes both.** Assuming users
  you don't have is **process cosplay** — Firebase-scale caution without Firebase-scale users,
  a standard the Firebase team itself doesn't hold (they break things; see their changelogs).
  Assuming you still have none after the footprint quietly grows is how a break finally bites
  someone. Both errors are cured by checking the numbers, not by defaulting to fear or bravado.

— rule set by the owner; baseline measured 2026-08-25 (instruments above) and zero breakage
complaints ever received across the ecosystem

## Breaking changes: justify, document, migrate

Removing or changing public API imposes a cost on every consumer. Before you ship one, all four:

1. **Prefer deprecation over breakage.** Keep the old name working and warn once (see
   [code-quality.md](code-quality.md)). This stack removes APIs slowly _on purpose_.
2. **Justify it.** A break should buy something a deprecation can't. An **incidental** break —
   an API removed because it was in the way of a refactor — is the kind consumers resent.
3. **CHANGELOG entry naming exactly what broke.** A release that removes public API with **no
   CHANGELOG entry is a trap** — and it's an easy one to ship, because the code compiles fine.
4. **Migration notes, reachable from the artifact the consumer installed.** Tell them
   precisely what to change, before → after, in a table.

   The **destination is project-shaped, not universal**: a `Migration.md` in `docPaths` is
   the convention for the tosijs/tosijs-ui _sites_, because that is where their consumers
   read. A library whose consumers live in `node_modules` needs it in the published tarball;
   a CLI needs it where `--help` can point. What generalises is the test:

   > Can a consumer who has **only what they installed** — no repo checkout, no site visit —
   > find the migration table? If not, it doesn't exist for them.

   tjs-lang failed exactly this and it was invisible for releases: it shipped `llms.txt`, an
   agent-facing index, with **29 of its 43 links 404 in the tarball** — including the doc it
   names as the thing to read first, and the CHANGELOG. The guard test resolved links against
   the repo root, so it certified an artifact nobody installs. **Check relative links against
   the packed artifact** (`npm pack --dry-run --json` gives you npm's own file list); link
   anything that deliberately doesn't ship — roadmaps, backlogs, agent checklists — absolutely
   on the repo host instead.

   **And name the break in the INDEX, not only on the page.** In a `tosijs-ui/site` project,
   `llms.txt` lists every page by its metadata `description` — so a migration section the
   description doesn't mention is invisible to an agent reading the index. tosijs 1.10.0
   removed `Component`'s index signature with a full `Migration.md` section and CHANGELOG
   entry, but neither the Migration nor the Component description said so for five releases,
   and neither did the README. An agent read the `.d.ts`, saw the break, found no remedy in
   what it reads first, and reported it as "likely TS fallout". When a migration section
   lands, update the Migration page's description and the affected page's, and the README if
   the API is on it.
   — seen in: tosijs v1.10.4..eefdbee

**Deprecation aliases only protect the JS import surface.** Three break classes slip past a
warn-once alias entirely, because nothing resolves them by name at runtime — plan migration
notes around these specifically:

1. **Custom-element tag names.** Renaming `<xin-select>` → `<tosi-select>` leaves every CSS
   selector and `document.querySelector('xin-…')` silently matching nothing. In one consumer a
   stale `querySelector` made an editor handle permanently `null`, so "insert asset into editor"
   quietly degraded to "copy to clipboard" — no error, anywhere.
2. **CSS custom properties.** `--xin-tabs-*` → `--tosi-tabs-*` just stops applying. No warning
   exists for a variable nobody reads.
3. **A public property whose _type_ changes in place.** tosijs-ui 1.7 turned `codeEditor.editor`
   from an ACE `Editor` into a CodeMirror `EditorView` under the same name — a grep for removed
   names can't find it, and the alias mechanism has nothing to hang a warning on.

So: **type-only changes and name-identical changes need a CHANGELOG line and a `Migration.md`
table even more than removals do** — the removals are the ones consumers actually notice. Give
consumers a mechanical way to find call sites (e.g. "diff your `xin-*` tags against the tags we
register").

— seen in: tosijs (`Migration.md` in `docPaths`), tosijs-ui (1.7 dropped `<tosi-code>`'s
pre-1.7 ACE theme/options props; 1.7 `xin-*` → `tosi-*` rename), loewald-dot-com (consumer side)

## Build artifacts: ship multiple formats from one entry

Publish a bundler-friendly ESM build **and** a self-contained build, plus types:

- **ESM** (`dist/module.js`) with `tosijs`/`tosijs-ui`/`react` marked **external** — consumers
  using a bundler share one framework copy instead of shipping duplicates. Declare framework
  deps as `peerDependencies`, not `dependencies`. — seen in: tosijs, tosijs-product, tosijs-editor, react-tosijs, tosijs-schema
- **IIFE** (`dist/index.js`) with everything bundled — a plain `<script>` / CDN page gets a
  zero-build global (`globalThis.tosijs*`). — seen in: tosijs, tosijs-product, tosijs-editor
- **`.d.ts`** via `tsc --emitDeclarationOnly` (or `emitLibrary:true` in the site config, which
  runs tsc for you so there's no separate invocation to forget; `libraryBundle`, below, does
  the bundled ESM and the declarations in one option). — seen in: react-tosijs, tosijs-product, tosijs-editor, tosijs-3d, haltija
- Wire all of this in the `package.json` `exports` map with `import`/`require`/`browser`/`types`
  conditions so each consumer resolves the right file. — seen in: tosijs-schema, tosijs-editor, react-tosijs

> **Flatten the `.d.ts`.** `tsc` nests declarations under `dist/src/`, so `package.json`
> `"types"` won't resolve until you `mv` the entry types up to `dist/` root. — seen in: tosijs-product, tosijs-editor

For a browseable published library, ship **per-file, unminified** JS + sourcemaps with
`removeComments:false` (a `tsconfig.build.json` override; keep root `tsconfig` on `noEmit`) so
consumers and agents read real source with `/*# */` doc blocks intact. — seen in: tosijs-3d

### A per-file build must write `.js` in its import specifiers

If you ship **per-file** rather than bundled, every relative specifier in the source survives
verbatim into the published JS — so `from './thing'` reaches the consumer, and **Node's ESM
resolver rejects it** (`ERR_MODULE_NOT_FOUND`). Bundlers resolve extensionless specifiers;
Node does not. The same applies to deep package subpaths (`@babylonjs/core/Misc/observable`)
when the dependency publishes no `exports` map.

Write the extension in the source — `from './thing.js'`, the TypeScript convention. `tsc`
passes it through and bundlers resolve it fine, so it is correct everywhere and costs nothing.

**Why nobody catches it:** every loop in this stack is a bundler or Bun — dev server, doc site,
tests, games — so the one consumer that would notice is the one nobody runs. Bundling hides it
entirely, which is why `tosijs` has never hit it despite 293 extensionless imports in its
source. — seen in: tosijs-3d-ensemble (shipped it three times), tosijs-3d (394 in `dist`)

**In a project whose site is built by tosijs-ui, bundle the library with `libraryBundle`**
(`{ entries: ['src/index.ts', …] }`, tosijs-ui 1.15.4, tosijs-ui#169): bun bundles the entries
with splitting, tsc emits declarations only, and the build fails if `dist/` keeps an
extensionless relative import. `emitLibrary` / `libraryTsconfig` run a bare per-file `tsc` and
only warn; choose them only for a deliberately per-file build, and then the rules below apply.
— seen in: tosijs-virta 0.1.0 (a `libraryTsconfig` dist Node could not load; it wrote its own
`libraryBuild` before `libraryBundle` existed)

Two things make it stick:

- **Test the SOURCE, not the output** — assert no extensionless relative specifier exists, so it
  fails at authoring time instead of after a publish.
- **Shipped code is every packed file a runtime executes — including `bin` scripts in a
  source language.** A `#!/usr/bin/env bun` `.ts` bin that imports `../src/*` runs in the
  repo and dies from the tarball, and the doctor's specifier scan opened only `.js`; seen
  in: tosijs-virta 0.5.0 (B1, the second unloadable-artifact blocker in two cycles). Bundle
  bins into `dist/` (self-contained, shebang first) and point `bin` at the bundle; run each
  shipped `bin` from the extracted tarball in the pack smoke. **Closed-source builds must be
  possible** (owner, 2026-09-22): a tarball is `dist` plus the license, notice, changelog and
  `llms.txt` — never `src/`, never bin source — and the release automation is built to that.
- **A sourcemap with `sourcesContent` IS the source.** `--sourcemap=linked` (bun's default
  for many setups) writes `dist/*.map` carrying every `src/*.ts` verbatim, and a "no `src/`
  in the tarball" check stays green. Build the published artifact with no sourcemaps (or
  strip `sourcesContent`), exclude `*.map` from `files`, and have the pack gate fail on any
  `.map` in the tarball or any `sourceMappingURL=data:` / `"sourcesContent"` inside a shipped
  file. Seen in: tosijs-virta 0.5.0 re-review (M5: two maps, 440 KB, all twenty source
  files, gate green).
- **The pack gate runs every shipped command, from the build's own list, in a scratch HOME
  with a production install.** Iterate the list the build bundles from (one module both
  read), not `package.json#bin` (which may name one of them); run each with `HOME` /
  `XDG_CACHE_HOME` pointed at a scratch directory and no host env, so `--help` on the
  developer's machine can never read a token or open a live session; install with
  `--production` so an accidental devDependency import fails there; assert nothing was
  written to the scratch home. Seen in: tosijs-virta 0.5.0 re-review (M4).
- **Verify by installing the tarball into an empty directory and importing it under `node`.**
  Both projects found this only that way. Reading the build output does not surface it.
- **Importing `./dist` from inside the repo is NOT that gate.** It proves the bundle resolves
  its own chunks and nothing else: a typo in the `exports` map, a chunk emitted outside `dist`,
  or a peer that fails to resolve when installed as a dependency all pass an in-repo import.
  The tarball-in-an-empty-directory step is the one that exercises what a consumer resolves.
  Tier 0 (`tools/release-doctor.ts`, "shipped relative specifiers resolve") now catches the
  extensionless case mechanically by resolving every relative specifier in the packed JS
  against the packed file list; it does not replace the install step. — seen in: tosijs-virta
  (0d3e804..fad1acf: the review found a tsc-emitted `dist/core.js` Node could not load, and the
  first remediation was exactly the in-repo shortcut)

> **Resolving is not evaluating.** Once resolution is fixed, a browser library may still die on
> `HTMLElement is not defined` because importing the barrel registers custom elements. If pure
> modules were split out to be usable headlessly, they need **subpath exports** to actually be
> reachable — otherwise the only door is the barrel, and the split bought nothing.
> — seen in: tosijs-3d (`tosijs-3d/light-settings`)

## `npm pack` ships the WORKING TREE, not the commit

`files` is an allowlist of **paths**, so a directory entry like `"dist"` publishes whatever
happens to be sitting in that directory at publish time — including files nobody put there
on purpose. The tarball is therefore a function of one machine's working tree rather than of
the tag, and the difference is invisible to every other gate: tests, typecheck, build and
`git status` all pass, because build output is normally gitignored and **an ignored file is
not a change**.

Seen in tosijs-styled-editor 0.5.0: the pending tarball carried
`dist/.metadata_never_index`, a zero-byte macOS Spotlight artifact. Untracked, so absent
from a clean checkout, from CI, and from `git archive v0.5.0` — it would have shipped from
the maintainer's laptop and from nowhere else. Harmless in itself; the same hole ships a
`.DS_Store`, an editor swap file, a half-written build from an interrupted run, or a stray
`.env` someone dropped in an output directory.

**Do not check "is every packed file tracked?"** — that was the first attempt and it flags
the entire tarball, because `dist/` is gitignored in most projects. Dotfiles are the tight
version of the same question: essentially nothing means to publish a dotfile inside its own
build output, and the accidents are all dotfiles. The doctor now FAILs on any packed dotfile
other than `.npmrc`/`.npmignore`; the fix in the package is a negation beside the directory
entry:

```json
"files": ["dist", "!dist/*.tsbuildinfo", "!dist/.*", "README.md", "LICENSE"]
```

The general form, worth applying beyond dotfiles: **inspect the artifact, not the source.**
`npm pack --dry-run --json` is the only view of what a consumer actually receives, and it is
cheap enough to read before every publish. — seen in: tosijs-styled-editor

## Track bundle size on every release

Seen in: tosijs-virta 0.5.0 — the library grew ×3.8 (12.5 → 45 KB gz) across a release with
the build printing only absolute sizes, and the reviewer rebuilt the base by hand to learn it.
The fix was a committed `dist-sizes.json` the build prints a per-file delta against, and a
size line in the release's CHANGELOG entry; the doctor now WARNs when the baseline is missing.

**Derive the baseline from the last release; record one only where you can't.** The last
release's sizes already exist, so a second copy of them is the documentation problem again: kept
true by a promise, and every lesson below is that promise breaking. A repo that commits its build
output has them at the last tag (`git show v1.11.0:dist/module.js`), and tosijs's build has always
printed its release table from there (`bin/site.ts`, "EMIT THE DELTA, DO NOT RETYPE IT").
release-doctor does the same for any repo whose last `v*` tag holds `dist/`: it passes the
baseline as derived and prints the gzipped delta of each changed script and stylesheet, so
there is nothing to record or re-record. A committed `dist-sizes.json` is for a repo whose tags
don't hold the build output; the rest of this section is about keeping one honest. — seen in:
tosijs (owner, 2026-12-14: "I wouldn't duplicate")

The whole selling point of these libraries is being small, so make size regressions visible:
gzip the built entry and print the size as a build/pack step (`gzip -9 -k dist/index.js`, or
`zlib.gzipSync` in the build script), then delete the temp artifact. — seen in: tosijs-schema, tosijs-editor

**Re-record the baseline as part of cutting the tag, and record which version it came from.**
A baseline nobody refreshes silently changes what the printed delta MEANS: it stops being
release-over-release and becomes cumulative-since-whenever. Measured in tosijs-styled-editor at
0.6.0 — `dist-sizes.json` was last recorded at `v0.5.0`, two releases back, so the delta the
build printed for 0.6.0 covered v0.5.0→0.6.0. It happened to be nearly identical to the true
v0.5.2→HEAD figure (checked by building `v0.5.2` from `git archive`), which is luck, not a
property: once a release's growth is never re-baselined, the next release attributes it again,
and a genuine regression inside one release becomes indistinguishable from several releases of
drift. The doctor's WARN only catches a MISSING baseline, not a stale one — so put the version
in the JSON and print it in the delta line, which makes staleness visible instead of something
that has to be noticed. — seen in: tosijs-styled-editor (0.6.0 review, `v0.5.2..9f4c063`)

release-doctor now checks it: a `dist-sizes.json` that records a `version` older than both
the package's and the last `v*` tag WARNs as stale (a baseline with no `version` is only
checked for existence). — seen in: tosijs-3d-ensemble (`bin/sizes.ts`, 36b896bd..a9c2e215)

**A size in the CHANGELOG is a claim, so measure it at the cut, and measure a fresh dist.**
tosijs-3d-ensemble's `[Unreleased]` said the game bundle was 15.68 kB gz; by the cut three
later commits had made it 16.20, and only a review noticed. Write the size line AFTER the
release build, from the build's own output, and have the record step refuse a `dist/` older
than `src/` (otherwise it records the last build as the new baseline). A doctor check that
compares every `kB gz` figure in `[Unreleased]` with the measurement would catch the drift
mechanically. — seen in: tosijs-3d-ensemble `v0.9.0..4845fc3f` (0.10.0 review m1, m12)

## Limits move on purpose: raise with a reason, ratchet down when you can

Owner, 2026-10-26: _"I'm happy to raise limits but not by accident."_ A
limit (a bundle-size ceiling, a budget, a timing bound, a coverage or
conversion floor) exists so that crossing it is a DECISION. Three rules
follow, and the review checks all three (review.md, efficiency lens, gate 5):

1. **Every number the project claims has a gate.** A README saying "under
   N kB", a doc quoting a load time, a "zero dependencies" line: each is
   pinned by something that fails when it stops being true. A claim with no
   gate is drift waiting to happen.
2. **Going over is a decision, not a squeeze.** When a change crosses a
   limit, find out WHY (which change, how many bytes, what it buys), then
   either cut or raise. A raise lands in a commit that says what bought the
   bytes, extends the limit's inline history, is named in the CHANGELOG, and
   **updates every claim that cites the old number** (grep for it). What it
   must not be is trimming a message, an error text or a feature until the
   number squeaks under: that keeps the gate green and hides the decision it
   exists to force.
3. **Ratchet down.** When a release shrinks something, or the headroom has
   grown past noise, lower the limit to just above the measured value and
   record it. Better, make the gate say so itself: fail with "lower the limit
   to X" when the slack is large (the promote-check of testing.md "A ratchet
   measures a RATE"). A generous limit enforces nothing, and the next
   unexplained growth fills the slack unseen.

documentation-surface.md's budget for discovery surfaces is the strict case
(lowered, never raised): text read on every use, where growth is never the
point. Everywhere else a raise is legitimate when it is deliberate.

Seen in: tosijs-3d-ensemble (`91ec3669`). A game's bundle sat at 15.55 kB
gz against a 16 kB ceiling, 77 bytes of headroom. Two new registration
warnings tripped it twice, and the "fix" was shortening them, and leaving
out the remedy a review had asked a validation message to name, until the
bundle fitted. Nobody decided anything; the gate was green and the messages
worse. This section is the owner's answer.

## Regenerate generated files, then verify they're in sync

Built output (`dist/`, `docs/`, `version.ts`, `llms.txt`, generated docs) is committed and
shipped. Never hand-edit it and never revert its large diffs — rebuild instead. To catch stale
artifacts, rerun the generator and fail on a dirty tree: `bun run build && git diff --exit-code`
over the generated paths. — seen in: haltija, tosijs-ui, tosijs, tosijs-3d, tosijs-product

- If a project also generates docs from executable code (`bun examples.ts > examples.md`),
  that regeneration belongs in the same publish gate so docs can't drift from behavior.
  — seen in: tosijs-schema, haltija
- A generated file the gate doesn't cover WILL ship stale: tosijs-schema's `dist/context.md`
  (bundled agent-facing docs) sat outside `pack` and shipped stale in the published 1.4.0
  tarball; the v1.5.0 review caught it. Prefer the list-free gate: full build, then
  `git status --porcelain` must be empty before tagging. — seen in: tosijs-schema (v1.5.0 review)

- **A drift gate built on "regenerate + `git diff`" protects only GENERATED artifacts** — a
  hand-maintained field it _names_ is false assurance. tosijs-schema's `llms.txt` version header
  read `v1.5.0` through v1.5.1 and v1.6.0 while the release checklist listed "llms.txt version"
  as gate-covered: `pack` never regenerated the file, so a forgotten hand-edit produced no diff
  and the gate passed on a wrong value. Either GENERATE the field (stamp it from the single
  source of truth — tosijs-schema now stamps the header from `package.json` in `make-context.ts`)
  or drop it from the gate's claimed coverage. — seen in: tosijs-schema (v1.6.0 review)
- **Ship the escape hatch in the SAME release as the tightening**, not one later. When a release
  tightens a default that fails consumers on install, the sanctioned alternative must land
  atomically with it — otherwise the accidental old behavior is load-bearing with no replacement.
  tosijs-schema 1.5.0 enforced `additionalProperties` with no way to spell an intentionally-open
  object; the `.open` relief didn't arrive until 1.6.0 — one full release of consumer pain (see
  its issues #4/#5). Sharpens the "stricter = breaking" rule above. The clean positive
  counterpart: tosijs-schema 1.7.0 tightened `format: 'date-time'` to RFC 3339 AND shipped the
  `format: 'date'` remedy (+ `s.date` builder) in the same release — tighten-and-relief atomic,
  break announced with a migration table. — seen in: tosijs-schema (1.5.0→1.6.0 negative, 1.7.0 positive)
- For rebases/merges over committed generated files, mark them `merge=ours` in `.gitattributes`
  and run `git config merge.ours.driver true` once per clone, then rebuild — resolving those
  conflicts by hand is pointless since the next build overwrites them. — seen in: tosijs-ui

## One `[release] vX.Y.Z` commit per version

tosijs-3d's 0.8.0 accumulated **three** commits all titled `[release] v0.8.0`,
none tagged, because work kept arriving after the first one was written. The
cost is that the release has no readable provenance: nobody can say which tree
0.8.0 _is_, and any gate that ran, ran against one of three different trees.

It is not bookkeeping. That release's one BLOCKER was a direct consequence — a
⚠️ Breaking note written in the first "release" commit said four widget families
were _not_ migrated, and the commit that migrated them never revisited it. The
stale sentence survived because the release commit happened before the work it
described.

If more work lands, **amend or re-title**. A release commit is a claim that the
tree is the release; make it once, last.

## A write-up gate must terminate — the `[note]`-only last commit

If your project derives release notes from commit annotations (tosijs-ui ships
`tosijs-release-notes` for this: `[break]`/`[new]`/`[fix]`/`[change]` publish, `[note]` is
withheld), the gate that checks every annotation is written up has a **non-termination shape**
worth naming, because knowing about it is not enough to avoid it.

Writing up commit N's annotations is itself commit N+1, which has annotations of its own. So
the gate can be green when you start and red at `git tag`, and the commit that made it red is
the one whose body says it is green.

**Rule: the last commit before the tag carries only `[note]` bullets.** Fold the write-up into
the CHANGELOG, then land it with internal-only annotations — which is exactly what `[note]` is
for.

Two corollaries that cost real time:

- **Run the gate AFTER the release commit, not before.** The range is `<last tag>..HEAD`, so a
  bullet written *in* the release commit is not in the range you checked a moment earlier.
- **Tagging can turn the gate green without the bullet ever being written**, because the range
  is exclusive of the since-commit. The annotation escapes in both directions.
- **Match against the section being released, never the whole file.** A loose matcher (a
  distinctive run of words, so prose can paraphrase) is fine; a loose HAYSTACK is not. Matched
  against the entire CHANGELOG, a new bullet was "covered" by phrases in older sections
  ("rebuild your site", "code split chunks"), and tosijs-ui 1.16.0's #191 fix had no entry at all
  while the gate said "all accounted for": a false GREEN, the one failure a gate must not have.
  The fix scopes the check to `## <version>` and reports when that section is missing.
  — seen in: tosijs-ui 1.16.0 pre-release review B2, `v1.15.5..a45db9e32`
- **A dev-dependency bump can change what you ship.** If a bundled artifact inlines a package
  that is a devDependency (tosijs-ui's CDN `iife.js` inlines tosijs-schema to wire up
  validation), Dependabot's green CI says nothing about it: CI doesn't rebuild the committed
  bundle. Rebuild and diff shipped files after dependency PRs, and name the bundled version in
  the release notes. — seen in: tosijs-ui 1.16.0 (tosijs-schema 1.8.0 → 1.10.2 inside `iife.js`),
  `v1.15.5..a45db9e32`

Recorded because documenting it did not stop it: tosijs-ui hit this at v1.11.0, then at
v1.14.0, then again inside the 1.15.0 remediation commit — **three releases, one gate, same
red**, with CLAUDE.md already stating the rule throughout. That is the evidence that the
instruction needs a mechanical partner rather than more emphasis: have the checker detect the
specific case (unwritten annotations whose only source commit has a CHANGELOG-only diff) and
print the terminating instruction — *"amend these bullets to `[note]`"* — instead of the
generic message.

## If the release changes behaviour, sweep the docs and demos

A change is only done when the corpus that describes it is done too. That means
renames, and equally **any change of behaviour**: a new default, a removed mode, a
control that now works differently. A rename at least leaves a dead name to grep
for. A behaviour change leaves a comment that is still grammatical, still
plausible, and wrong, so nothing flags it, and it is the first thing a consumer
reads (in a per-file build it is the `.d.ts`).

Two incidents, one per kind:

- **Rename.** At tosijs-3d 0.8.0 the flagship `/ui/` page still taught the
  deprecated spelling on eight call sites. One of them, `iconGrid3d({onSelect})`,
  was **silently dead** rather than deprecated, because that widget had only ever
  had the new name. The file _had_ been edited that release (its table of
  contents gained a link); nobody checked its body.
- **Behaviour.** `select3d` became a select that opens a list at 0.8.1. Its
  JSDoc still said "a compact cycler, no disclosure, no dropdown" at 0.10.13,
  and an adopting agent nearly filed a feature request for the list picker that
  already existed (tosijs-3d#116). The review that followed checked every
  CHANGELOG entry against the shipped docs and found 33 more of the same kind:
  wrong defaults in attribute tables, a key map that put zoom on the wrong axis,
  a feature documented as never running in a headset that did.

**Before the tag, read the release's own CHANGELOG as a checklist.** For every
entry that says *no longer*, *now*, *removed*, *renamed*, *instead of*, *used to*,
or changes a default, grep the docs for the OLD behaviour and its old words:

```sh
# a rename: the old spelling
grep -rn 'onSelect:' src/docs/ demo/ src/*.ts
# a behaviour change: the words the old behaviour was described in
grep -rn 'cycler\|no dropdown\|‹ value ›' src/ README.md
```

Include `/*# */` doc comments and the examples in them: in a literate-programming
setup that is where the examples live, and they are not type-checked, so nothing
else will catch them. Check the code, not just the entry, because a later
release may have changed it again. Two smaller traps the same review found: a
`/** */` that sits above the wrong declaration documents the wrong thing (here a
private `const`, leaving the export undocumented), and two stacked `/** */` on
one field ship both, so a fix written above the old comment contradicts it in the
`.d.ts`. Fix by moving or deleting the old block, not by adding another.

If a past release skipped this, a one-off sweep of the whole CHANGELOG pays for
itself. Split it by version range across reviewers, and verify each finding
against the code before editing.

— seen in: tosijs-3d (0.8.0 renames; 0.10.13 behaviour sweep, #116)

## Every release check ships with a recorded red run

Adding checks is the standard response to a release incident, and it is right —
but a check added without watching it fail is as likely to encode the mistake as
to catch it. See [`testing.md`](testing.md) → _a check you have not watched fail
is not a check_, which tabulates six that shipped vacuous in one week, and the
three corollaries (assert on the artifact a consumer resolves; floor-assert any
scope query; `skipIf` over early `return`).

**Include the failing output in the commit that adds the gate.** Ninety seconds,
and it is the difference between a gate and a comment that looks like one.

**Extend the scratch-consumer lane from "install and import" to "install,
import, and `tsc --declaration`."** A producer cannot test what only a consumer
does. tosijs 1.10.0's smoke lane executed all seven published bundles and was
green; the release still shipped a `withAttributes()` return type that made
**downstream declaration emit impossible** — `tsc --noEmit` clean, `tsc
--declaration` failing on all 34 migrated files in the adopting library, which
would have shipped JS with no types. Found by the consumer, not by us. For any
library whose public API includes a mixin or generic factory, that is the check.
— seen in: tosijs (#38, reported by tosijs-ui)

## A 0.x caret peer range expires at every minor — check downstream BEFORE publishing one

`^0.13.1` admits `0.13.x` and nothing else, so a first-party library that peers on a 0.x package
**breaks at every minor of it**. And the break is hidden from its authors: an optional peer is
optional only when ABSENT, so a present-but-out-of-range one hard-fails every npm 7+ consumer with
`ERESOLVE`, while `bun install` resolves it cleanly — so neither repo's own workflow ever shows it.

It shipped twice between the same two repos (tosijs-ui#98 at tjs-lang 0.13.0, tosijs-ui#182 at
0.14.0), each filed after the fact. The rule:

- **The upstream gates its own publish on it.** Before a FINAL release, read each first-party
  downstream's published `peerDependencies` range for you and refuse if it excludes the version.
  Prereleases are exempt — semver skips them, and an rc is exactly how the downstream verifies.
  Reference implementation: tjs-lang `scripts/prepublish-check.ts` (`DOWNSTREAM_PEERS`).
- **Only PEER ranges belong in that list.** A downstream that pins you in `devDependencies`, or an
  app, merely lags until bumped — worth a nudge, never an install failure. Measure which is which
  across the sibling repos rather than assuming (in tjs-lang's case, one of eight).
- **The downstream widens first**, verifying against an rc: publish `X.Y.0-rc.N` on a
  non-`latest` tag, the downstream pins it EXACTLY (`^X.Y.0` does not admit the rc) and widens its
  range to `^old || ^X.Y.0` once it passes.

— seen in: tjs-lang / tosijs-ui (v0.13.13..fbe84aa)

## A paired surface is driven from ONE cases table — and a release note claims only what it asserts

When a feature exists twice — a library implementation and an emitted/inlined copy, a server
and a client validator, a JS VM and a native one — the two are exercised by **one shared table
of cases**, and a form added to the table must pass on both sides. The release note may claim
parity only for what that table asserts.

Three violations in one release (tjs-lang v0.13.13..fd2ea35): runtime types became callable in the library while the
emitted stubs for three of five forms stayed plain objects; the library gained `toJSON` while
the emitted copy silently serialised to `undefined`; and the guard written to prevent the first
drove a shared table that listed only the two forms that already worked. **A shared table that
omits the cases in question is a separate table with extra steps.** Widening it to all five
found a fourth divergence (emitted names) on the first run. The CHANGELOG had asserted parity
for all of it.

## Checkpoint tags — a tree worth returning to, that is not a release

Sometimes a body of work is worth being able to come back to, and the person who
would cut the version is not available, or the gates have not run, or it simply
is not a release yet. The choices used to be "tag it a version and lie" or "do
not tag it and lose the point in history". Neither is good, and the first is
worse: a `v*` tag is a **claim that a released artifact exists**, and the record
of what that claim being false costs is directly above this section.

So: a checkpoint tag.

```sh
git tag -a checkpoint/2026-09-05-0.8.1-candidate -m "…"
git push origin checkpoint/2026-09-05-0.8.1-candidate
```

**Format: `checkpoint/<YYYY-MM-DD>[-<slug>]`.** The slug may name the version it
would become — that is informative, not a claim, because the namespace already
says it is not one.

**The message is the point.** A checkpoint that says only "checkpoint" is a
commit hash with extra steps. Write down:

- what is in it, in terms of what changed for a consumer
- **what has NOT been done** — bump, gates, review, publish. This is the part
  that stops it being mistaken for a release later.
- how to promote it: tag the same commit `vX.Y.Z` after taking the release
  steps. The checkpoint stays as the record of what was true before the gates
  ran.

### ⚠️ It must not poison release-base detection

Any tag outside `v*` breaks a bare `git describe --tags --abbrev=0`, which is
how several tools find "the last release". With a checkpoint in history that
returns the checkpoint, so the next review diffs the **wrong span** — and
reviews the wrong span silently, which is the failure this whole document exists
to prevent.

**Every place that derives the last release must pass `--match 'v*'`:**

```sh
git describe --tags --abbrev=0 --match 'v*'
```

Verified when the convention was introduced: `release-doctor` and tosijs-3d's
`RELEASING.md` already glob `v*` and were fine; the `pre-release-review` skill
used a bare `describe` and was not. Check your own repo's before adopting this —
the trap is silent and one-time.

## Tagging

**Land the current release before starting the next.** If the current version's tag is not
pushed and its publish not confirmed on the registry, do **not** bump the version, create the
next tag, or move any tag — reconcile first. Stacking a new version on an unlanded release
forks the record three ways (working tree, tags, registry), and every observed
publish-integrity failure in the ecosystem grew from that state: releases tagged but never
published (tosijs-ui 1.10.1/1.10.2), a release published from a tree whose commits and tag
were never pushed (tosijs-timezone-picker 0.6.0), and a dist-tag left pointing at a
superseded pre-release (tosijs-3d `next`). "Confirm the publish landed" (below) is the check;
this rule is the ordering that keeps the check meaningful. — seen in:
tosijs-timezone-picker, tosijs-ui, tosijs-3d (weekly sweep findings); rule set by the owner

**On `publish.yml` repos the tag comes first by design** (the workflow publishes from it); the
workflow is what keeps the gap to one run. The rule below governs the manual path.

**A tag is part of publishing, not a step ahead of it — and never fix an unpublished tag with
a new version number.** The rule above says land the current release before starting the next;
this is its other half, for when the "release" never left the machine. tosijs tagged `v1.10.0`,
found two defects before publishing, and cut `v1.10.1` for them — then a subsequent additive
change made `1.11.0`. Three version numbers, npm still on `1.9.2`, nothing shipped. Each bump
was individually defensible (semver says a fix is a patch, an addition is a minor) and the
aggregate was pure inflation, because **semver describes what CONSUMERS observe between
releases, and consumers had observed none of it.** An unpublished tag has no audience to
protect compatibility for.

So: if the version is not on the registry, **amend it** — fold the fixes into the pending
number, delete the redundant tags (`git tag -d` plus `git push origin :refs/tags/vX.Y.Z`),
and let the single published version carry the whole story. Check before deleting anything:
`npm view <pkg> versions --json`. Deleting a tag someone could have installed is a different
and much worse act than deleting one that names nothing. — seen in: tosijs 1.10.0/1.10.1/1.11.0
(2026-09-04); rule set by the owner

Tag `vX.Y.Z` at the release commit and push tags. **Contradiction in the ecosystem:** some
repos use **lightweight** tags (tosijs, tosijs-ui), others use **annotated** tags (tosijs-3d,
haltija). Rule of thumb: prefer **annotated** (`git tag -a` — it carries a message and date);
otherwise follow the existing tag style in that repo, don't mix.

For npm **pre-releases**, `npm publish --tag beta` is mandatory — without the dist-tag npm marks
the beta as `latest` and a bare `npm install <pkg>` pulls it. Pair it with
`gh release create --prerelease`. — seen in: haltija

**In a repo with `publish.yml` this is automatic:** the workflow derives the dist-tag from the
version (`beta`/`rc`/`alpha`, else `latest`), refuses any other prerelease id, gives a release on
an older line `latest-<line>` instead of `latest`, and verifies after publishing that `latest`
didn't move unless it should have. The `prepublishOnly` guard below is for repos that
still publish by hand.

**Enforce it, because this paragraph did not.** The rule above was here, correct and
unambiguous, when tosijs published `1.8.0-rc.2` without the flag — `latest` moved to a release
candidate and every `npm i tosijs` served it until someone looked. A rule you have to remember at
exactly one moment, months apart, under the mild adrenaline of shipping, is a rule that will be
forgotten. Same argument as the pre-push gate below: discipline rots, enforcement doesn't.

The guard is ~20 lines in `prepublishOnly`, and npm hands you the signal:

```js
// npm sets npm_config_tag for a NON-DEFAULT --tag. `latest` is the default, so
// `--tag latest` is indistinguishable from no flag — the override needs an env var.
// bun does not set it at all (see below).
const isPrerelease = pkg.version.includes("-");
const tag = process.env.npm_config_tag;
const bun = (process.env.npm_config_user_agent ?? "").includes("bun");

if (isPrerelease && process.env.ALLOW_PRERELEASE_ON_LATEST !== "1") {
  if (tag == null && bun) {
    /* warn: cannot be checked under bun, verify after */
  } else if (tag == null || tag === "latest") {
    /* explain, exit 1 */
  }
}
```

**It must not block a correct `bun publish --tag rc`.** bun does not set `npm_config_tag`,
so a guard that only reads that variable refuses every correct bun publish and tells the user
to run the command they just ran. Every sibling repo here publishes with bun. Hard-block only
where the signal is trustworthy; degrade to a loud warning where it is not, and lean on the
post-publish `dist-tags` check as the backstop.

Verify that against `npm publish --dry-run` **both ways** before trusting it, rather than taking
it from the docs — the whole guard rests on that one environment variable.

Three scoping decisions worth copying:

- **Give the override a channel that is actually observable — NOT `--tag latest`.**
  ⚠️ This document previously said "allow `--tag latest` explicitly", and the snippet above
  cannot implement it: **npm exports `npm_config_*` only for NON-DEFAULT values, and `tag`'s
  default is `latest`**, so `npm publish --tag latest` leaves `npm_config_tag` unset —
  indistinguishable from omitting the flag, and refused by the same branch that told the user
  to run it. The only escapes were `--ignore-scripts` or deleting the hook, both of which
  disable every publish gate permanently. Verified against npm 11.18.0.
  Use an env var, which survives into the script env: `ALLOW_PRERELEASE_ON_LATEST=1 npm publish`.
  The principle stands — the guard stops the accident, not the decision — but "say it out loud"
  needs a channel the hook can hear.
- **A stable release with no `--tag` must pass untouched.** That is the ordinary path and it has
  to stay frictionless, or the guard becomes something people work around.
- **`prepublishOnly`, not `prepack`** — it fires for `npm publish` and not for `npm pack`,
  `bun pm pack`, or an install. Narrowest hook that covers the mistake.

Put the recovery commands in the failure message. The moment you most need
`npm dist-tag add <pkg>@<version> <tag>` is the moment you have just discovered you need it, and
it is fixable without unpublishing:

```
npm dist-tag add <pkg>@<prerelease> rc
npm dist-tag add <pkg>@<last-stable> latest
```

— seen in: tosijs 1.8.0-rc.2 (`bin/check-publish-tag.ts`)

### Enforcing the full-suite gate at the tag (pre-push hook)

Discipline ("run every lane before you tag") rots; enforcement doesn't. But **git has no
`git tag` hook** — there is no client-side hook that fires when a tag is created. The tag's
push is the enforceable moment, and it's the right one: publishing happens from the pushed tag,
so gating the tag's _arrival at the remote_ gates the release. You can create a local tag
freely; you just can't ship one with a red suite.

A `.githooks/pre-push` (wired via `git config core.hooksPath .githooks` in the `prepare` script)
does it. `pre-push` receives one line per pushed ref on **stdin** — `<local-ref> <local-sha>
<remote-ref> <remote-sha>` — so the hook: (1) reads stdin; (2) runs the full suite only if a
line's local ref matches `refs/tags/*` **and** its local sha isn't all-zero (all-zero = a tag
_delete_, skip it); (3) exits 0 immediately for branch/`main` pushes, leaving normal development
untouched. If the suite needs an external service (tjs-lang's needs a local LLM server), the hook
**preflights reachability** and refuses early with a clear message rather than dumping a wall of
failures. Escape hatch: `git push --no-verify`, and **only** for a tag whose suite you've already
run green another way — never to dodge a real failure. — seen in: tjs-lang (`.githooks/pre-push`)

## Who pushes and publishes — check before you act

**Contradiction:** the default "landing the plane" rule treats `git push` as the definition of
done (below), but some repos make `npm publish` and `git push` **human-only** — the agent runs
bump → build → verify → commit → tag and then **stops** with a standing "never publish or push
without an explicit go-ahead." — seen in: tosijs-3d, tosijs-schema

Rule of thumb: check the project's `RELEASING.md`/`AGENTS.md`/`CLAUDE.md` first. If it names a
human-only gate, stop after tagging. If it doesn't, finish the push per "landing the plane."
Never bypass a pre-push hook with `--no-verify` — fix the underlying failure. — seen in: tjs-lang

**A generated file that is committed must be added to the drift gate in the same commit that
creates it.** The gate _is_ the list, so a file missing from the list is ungated no matter how
obviously generated it looks — and a written argument for why staleness is impossible is not a
substitute for a check that costs one line. Better still, don't keep a list: assert the build leaves
the tree clean (`git status --porcelain` empty after `bun run build`), which cannot omit the next
generated file. haltija shipped six committed compiled twins — the ones npm actually ships — that no
gate could see, because the drift workflow named five files all derived from one schema. — seen in:
haltija

## "Landing the plane" — session completion

A work session is **not** done until `git push` succeeds (subject to the human-only gate above).
Every session, in order:

1. **File remaining work** — what you started and didn't finish, and any deferred major, goes
   on the project's board, or its `TODO.md` if it isn't enrolled (not its own GitHub Issues).
   A review's minors stay in its report (review.md). — seen in: tosijs, tjs-lang, haltija
2. **Run quality gates** (if code changed) — tests, linters, build.
3. **Push** — mandatory unless the repo gates it to a human:

   ```bash
   git pull --rebase
   git push
   git status   # MUST show "up to date with origin"
   ```

   > **Exception — the `tosijs-coding-practices` repo: `git pull --no-rebase` (merge), never
   > `--rebase`.** Its history must be append-only, because a rebase linearizes away a concurrent
   > edit — and there, a collision between two agents _is the signal_ worth preserving. See its
   > `CONTRIBUTING.md`.
   > 3b. **Confirm the runs the push triggered are green** — `gh run list -L 3`, or `gh run watch`.
   > A push that goes red is not landed: in an agent-run repo nobody else is watching the
   > notification. Measured cost: haltija's Playwright gate sat red on `main` for three commits and
   > was found only by a nine-lens review a week later. (`grep "gh run"` across this repo returned
   > nothing before this entry existed.) — seen in: haltija

   **Enumerate the LANES, not the last N runs, and never substitute a local run for either.**
   `gh run list -L 3` returns the three most recent runs, which on a busy push are often three
   attempts at _one_ workflow — so a second, older, red lane is simply not in the output. Loop over
   the workflows by name. And "I ran the tests" is a claim about the suite you chose to run: a
   green unit suite says nothing about the e2e lane, which is precisely where a change to rendering
   or DOM behaviour shows up. — seen in: haltija 1.12.0, where a local `bun run test` was reported
   green while `e2e.yml` was red on `main` from the same commit, for the second time in one release
   cycle. The regression was real (hidden `display:none` text leaking into the affordance map), and
   the fix took four minutes; finding it took a release-readiness check that happened to enumerate
   all four lanes.

4. **Clean up** — clear stashes, prune stale remote branches.
5. **Verify** — everything committed AND pushed.
6. **Hand off** — leave context for the next session.

Do not stop before pushing (that strands work locally) and do not say "ready to push when you
are" — complete the push, or stop cleanly at the tag if the repo is human-only-publish.

Branching: commit/push only when asked; if on the default branch, branch first. Commit messages
and PR bodies follow the harness's co-author/attribution footer conventions.

## Publish-state and source-visibility are independent axes

A repo's openness and its package's published-ness are **two axes, four quadrants** —
and the tooling must key each check on the right one (owner, 2026-09-22; prompted by a
closed-source project that may still publish a consumer library):

- **Key on `package.json` (`private:`, `files:`), never on repo visibility.** A private
  repo can publish a public package; a public repo can publish nothing. release-doctor and
  the publish workflow (tosijs-ui#178) must work unchanged from private repos (OIDC does;
  Actions minutes are the only cost and it is small).
- **A tarball from a closed repo must be SELF-CONTAINED**: README, LICENSE, types, and
  migration docs *in the tarball*, and no links that require repo access — the
  dead-links-in-tarball class generalizes: for a closed source repo, every repo link a
  consumer can't follow is dead by construction.
- **The leak dimension**: a closed repo's tarball check gains a direction — nothing ships
  that wasn't meant to (tight `files:` allowlist; no sourcemaps carrying sources unless
  intended; the sweep's token scan applies to every published tarball already). The
  packaged-exports check answers "is everything promised present"; this asks "is anything
  present that wasn't promised."
- Unpublished-by-design projects already SKIP publish checks via `private: true` — that
  stays the signal; don't invent a second one. **And in that quadrant, deploys are the
  distribution** (owner, 2026-09-23): registry-facing rules (tag-at-publish, land-the-plane
  reconciliation) are dormant — tags are local markers — and activate the day the repo
  opens or a consumer library ships. Don't run registry ceremony against a registry that
  isn't the channel.

## Bypassing the publish loop: where local tarballs live

When a tagged release can't be published yet, the stopgap is `npm pack` + a `file:` dep.
**Put the tarball in the agreed shared sibling directory (`~/local-packages/`, named in
both projects' `CLAUDE.md`) with a `PROVENANCE.md` beside it** (tag, commit, clean-tree?,
timestamp, sha256 — the provenance note _is_ the supply chain for a dep with no registry),
version-suffix every file (never overwrite in place — `file:` deps cache by path), and
delete the directory the moment the version reaches npm. Never a session scratchpad: the
consumer is a _different_ agent in a _different_ repo, and a path only the producer knows
produces silent duplicate artifacts claiming one version.
_(Collapsed from six rules in the 2026-09 retirement — one observation's worth of
apparatus; the traps below are the incident-derived part.)_

### Traps

- **An un-suffixed version number is not "the final release."** `pkg-0.7.0.tgz` sitting
  beside `pkg-0.7.0-beta.1.tgz` may well be _older_ — an early build stamped before the beta
  sequence started. Check mtimes and the packed `package.json`, not the filename.
  — seen in: tosijs-3d (`/private/tmp/tosijs-3d-0.7.0.tgz` predates beta.1 by 15 minutes)
- **macOS `find` is BSD and silently ignores GNU predicates.** `-newermt` matches _nothing_
  rather than erroring, so `find ~ -name '*.tgz' -newermt '-2 days'` returns clean and reads
  as "there is no tarball" when there are four. Drop the time filter before concluding a file
  does not exist, and prefer `ls -lt` for recency.
- **Absence from npm proves nothing about existence.** Beta tarballs are cut _outside_ the
  registry by definition, so `npm view` and `gh release list` both come back empty for
  artifacts that exist. Check the agreed directory first, the registry second.

## Traps

- **Two lockfiles.** Several repos carry both `bun.lock`(`b`) and a stale `package-lock.json`.
  Bun is canonical — use `bun`, ignore the npm lockfile. — seen in: tosijs, react-tosijs, tosijs-3d, loewald-dot-com
- **`docs/` may be gitignored, not committed.** Most repos commit `docs/`, but a few gitignore
  both `docs/` and `dist/`, so the Pages publish is an out-of-band `gh-pages` step and committing
  to `main` does NOT update the live site. Confirm per repo. — seen in: tosijs-editor (contrast: tosijs, tosijs-3d, tosijs-product)
- **Backward-compat on API renames.** Keep old names working and emit a single `console.warn`
  per deprecated feature (tracked in a `Set` so it never spams). Renaming without an alias breaks
  consumers silently at their next install. — seen in: tosijs

- **A CHANGELOG entry built from several commits can contradict itself.** A
  later commit reverses an earlier one, and both bullets stay. tosijs-3d-ensemble
  0.7.0 shipped-to-review with a "Changed" bullet saying the selected piece is
  marked `▸ id`, two bullets above one saying the marker was replaced by a
  row highlight. Re-read the WHOLE release section before tagging, not just
  the bullet you are adding. (Seen in tosijs-3d-ensemble `v0.6.0..8055228f`.)
- **A rising `checkExamples SKIPPED` count is a regression, not a note.** A
  skipped live example is an example nothing checks; the count went from 2 to
  4 in one release there, and one of the new ones could not run at all.
  Treat an increase as a build failure, or make the checker able to see it.
  (Same range.)

## Project-specific practices

### tosijs-schema

- Gate publish behind one `pack` script wired to `prepublishOnly`, chaining the whole quality
  run so nothing ships stale: `bun test && tsc --noEmit && bun bench.ts && regenerate docs &&
build cjs && build minified esm && emit .d.ts && show-size`. Ship only `./dist` (`files: ["dist"]`).

### kith-email (Tauri desktop DMG)

- Release via `bun run release` (`./scripts/build-release.sh`): Tauri notarizes/staples the
  `.app` but **not** the `.dmg` wrapper, so the script additionally submits the DMG to
  `notarytool` and `stapler`-staples it. Verify with
  `spctl -a -t open --context context:primary-signature <dmg>` — expect `Notarized Developer ID`.
  An un-stapled DMG is Gatekeeper-rejected even when the inner app is fine.

### haltija (npm + Electron DMG)

> **These per-project sections are DELTAS from the canonical flow above, never replacements for
> it.** Run the canonical steps; the section below only says where this project differs. A restated
> sequence silently overrides the canonical one, and the step it drops is always the last one —
> haltija's row sat fifteen tags stale because both places an agent reads when releasing it
> (`AGENTS.md` and this section) restated the flow as self-contained and ended at `npm publish`,
> so step 9 was never reached. `grep -ri scoreboard` in the haltija repo returned zero hits.

- Bump BOTH `package.json` and `apps/desktop/package.json` (the build stamps `src/version.ts`
  from the root one), then the fixed sequence: build → `bun test src/` 100% green → commit →
  annotated tag → push commits AND tag → `gh release create` → `npm publish`.
- **A schema change must be committed with its rebuild.** `bun run build` regenerates `API.md`,
  `DOCS.md`, `llms.txt`, `bin/hints.json`, and `apps/mcp/src/endpoints.json` from
  `src/api-schema.ts`; the `docs-drift` CI workflow re-runs the build and fails if any of them
  differ. Same idea as [Regenerate generated files, then verify they're in
  sync](#regenerate-generated-files-then-verify-theyre-in-sync), enforced in CI.
- **A prerelease channel NEVER MOVES BACKWARDS IN SEMVER.** Before cutting one, check that
  the new version sorts **above** whatever the channel's dist-tag currently points at:

  ```sh
  npm view <pkg> dist-tags        # what next/beta/rc points at today
  npx semver -r "^<new-version>" <that-version> <new-version>   # the new one must win
  ```

  Measured failure: `0.7.0-rc.1` was published, work continued, and `0.7.0-beta.1…6` were
  published after it. Semver sorts `beta` **below** `rc`, so `bun add pkg@next` wrote
  `^0.7.0-beta.6` and then resolved **backwards** to rc.1 — three-days-older code than the
  adopter installed — and `bun update` reported the downgrade as an **upgrade**.
  `maxSatisfying([…], '^0.7.0-beta.6')` returns `0.7.0-rc.1`; reproduce it before disbelieving
  it. The successor to `-rc.N` is `-rc.N+1`, **never** a beta.

  The existing `npm view dist-tags` check cannot catch this: the dist-tag was _correct_, and
  RANGE RESOLUTION was what went wrong. So assert the stronger property — the version you are
  about to publish is the semver-max of everything already published on that channel. Only a
  stable release un-inverts a channel this has happened to, since it sorts above every
  prerelease.

- **Betas take the same sequence with two deltas**: `gh release create --prerelease` and
  `npm publish --tag beta` (see [Tagging](#tagging) — the dist-tag is not optional). The flags
  cut both ways: pass them on a _stable_ release and the version lands under the `beta`
  dist-tag, so `npm install haltija` keeps serving the previous release and nobody gets the fix.
  Decide stable-vs-beta before you type either command.
- DMG notarization is on-demand, not part of either loop; set `APPLE_API_KEY_ID` before
  overwriting `APPLE_API_KEY` or notarization fails with a JSON parse error.

## `npm deprecate` is for "you cannot get the fix by updating"

Distinct from API deprecation above (keeping an old _name_ working). This is about marking a
published VERSION, and the bar is a question about **escape**, not severity:

- **Can a consumer reach the fix by updating?** Then the CHANGELOG's upgrade note is the
  proportionate channel — `latest` moving IS the fix reaching them.
- **If they cannot, deprecate.** The qualifying shape: a break in `0.12.0` where the
  consumer's range is `^0.12.0`, which under 0.x semver cannot float past `0.13.0`. They are
  stuck permanently and `npm deprecate` is the only thing that reaches them.
- **A renamed package qualifies too.** No update of the old name reaches the new one, so
  deprecate every version of the old name with "Renamed: install <new>" and its npm URL.
  Then update `repository.url`, the scoreboard row, and the checkout folder, or tooling
  that discovers repos by folder name will miss the new one. — seen in: xinjs → tosijs,
  xinjs-ui → tosijs-ui, react-xinjs → react-tosijs

**"This version had a bug" is not the bar.** Every project has bugs; the ones that fix them
quickly end up with several superseded versions in a row, and deprecating each one produces
a package whose version list is mostly warnings. That reads as a project in trouble rather
than one that responds fast — and since every deprecation prints on install, spending the
signal on marginal versions teaches people to ignore it, including for the one that matters.

Three failure modes, all observed in a single release sequence (tjs-lang 0.13.x, four
deprecations across six versions, of which **one** met the bar):

1. **Momentum.** Having deprecated the previous two, the third gets recommended without
   re-examining whether it qualifies. Size the affected population _before_ recommending —
   in the case that prompted this it took two minutes and reversed the answer (the defect
   needed an opt-in feature that was one release old, and the version was `latest` for 21
   hours).
2. **A range sweeping up more than you meant.** `<0.12.1` also catches every prerelease
   below it. A beta is opt-in and superseded normally; it does not need a warning. Check
   what the RANGE matches, not just the version you had in mind.
3. **Not reading the state back.** Two deprecations in that sequence silently did not
   take — one was owed at a publish and skipped, one did not run. Always
   `npm view <pkg>@<version> deprecated` afterwards. A deprecation you did not verify is one
   you did not do.

— seen in: tjs-lang

### The security case inverts the bar — and needs a channel `npm deprecate` cannot reach

Everything above is about **not** over-deprecating. A security fix is the other direction, and
the same restraint applied there produces a package that quietly points users at vulnerable
versions. Four failures, all found in one review of tjs-lang 0.13.10 and all still live at the
time (`v0.13.9..c967ec2`):

1. **Deprecate the RANGE, not the version you happened to be looking at.** One version was
   deprecated; four others carrying the same execution path were not. If the defect predates
   the fix, the affected set is `<=<last vulnerable>`, and you must establish the lower bound by
   inspection (`git grep` the vulnerable construct at old tags), not by assuming it arrived when
   you noticed it.
2. **Audit the EXISTING strings — a deprecation can aim at a vulnerable target.** Five strings
   said "Upgrade to X" where X was itself vulnerable, because each was written when X was
   current and none was revisited. A stale pointer is worse than no pointer: it is a
   machine-readable instruction to install something broken. After any security release, re-read
   every existing deprecation message on the package.
3. **`npm deprecate` does not reach `npm audit` or Dependabot — only an advisory does.** With no
   GHSA, a consumer pinned to a vulnerable version gets **zero** findings from every automated
   channel, and a deprecation notice only prints on install, which a lockfile'd CI never does.
   File the advisory; it is the only path into the tooling people actually rely on.
   **When a later release closes a gap the advisory names, move its machine-readable range**
   (vulnerable `< X+1`, patched `X+1`), not only the prose. Tooling reads the range, so a
   description-only edit leaves `npm audit` and Dependabot reporting X as clean once the
   advisory is in the global database. Change every "upgrade to X" and re-read the
   deprecation strings. It happens after publish, so put it on the checklist of the release
   that closes the gap. — seen in: tjs-lang (GHSA-q4jm-6mqc-w3g2)
4. **"No known consumers" is a measurement, not an assumption — and so is its refutation.**
   That sentence justified skipping all of the above, and it shipped inside the published
   tarball, which is reason enough to fix it. But the review "refuted" it with 6,658
   downloads/month, and **that was the same error pointed the other way** — an unvalidated
   number used as evidence.

   Checked properly, the download count was almost entirely the maintainer's own CI. The
   diagnostic that settles it takes two minutes and is worth doing before ever citing a
   download total:

   - **`https://api.npmjs.org/versions/<pkg>/last-week`** — per-version. Real adopters cluster
     on `latest` and on a few recent ranges. Here `latest` had **zero** downloads while
     traffic spread across nine ancient versions, each of which matched a lockfile in one of
     the maintainer's own repos — a shared UI component pulled the package into every one of
     their projects' CI.
   - **`https://api.npmjs.org/downloads/range/last-month/<pkg>`** — per-day. Correlate spikes
     with your own commit dates. A **zero-download day** is near-proof that no distributed
     population exists; the largest spike here landed exactly on the day a sibling repo gained
     a new pin.

   A public package also has a nonzero floor from registry mirrors and security scanners, so
   "downloads > 0" never means "someone depends on this."

   **The consequence is that remediation should be sized to the real population, not the
   headline number** — and that cuts in the helpful direction. A named consumer you can
   message directly (this project had one, in its own docs) is better evidence _and_ a better
   channel than a GHSA. Where the affected population is your own repos, updating them IS the
   fix. Reserve the full advisory machinery for a population you have actually shown exists —
   see "Responsibility scales with the MEASURED user base" above, which this file already
   said and which the review and I both walked past.

   What survives regardless of audience size: **deprecation strings that point at vulnerable
   versions are simply wrong**, and correcting them costs minutes. Do that part always.

The recurrence is the point: this was filed as a blocker in one review, left unticked, and
found again as a blocker in the next. A distribution step that lives only in a review report is
not a process step, which is why it is here.

— seen in: tjs-lang (`v0.13.9..c967ec2`)
