# Publishing via GitHub OIDC + npm staged publishing

**Adopted practice.** Piloted on tosijs-ui 1.15.3 (2026-09-26,
[tosijs-ui#178](https://github.com/tonioloewald/tosijs-ui/issues/178)). Repos that have not
adopted it yet keep the manual path in [releasing.md](./releasing.md).

## The model

- **The workflow can only _stage_.** OIDC trusted publishing gives `publish.yml` a short-lived
  credential, and the Trusted Publisher entry has direct `npm publish` **unchecked**, so the only
  thing CI can do is `npm stage publish`. No stored token exists anywhere.
- **Only one job can mint that credential, and it runs no code from the repo or from here.**
  Three jobs (#1083): `build` (read-only) builds, tests, packs and runs every check, then hands
  over the tarball as an artifact; `stage` (the only job with `id-token: write`) has no checkout,
  re-derives name, version, dist-tag and integrity **from the tarball's own bytes**, checks them
  against the tag, and stages; `verify` (read-only) checks what the registry serves against the
  integrity `stage` computed. A compromised build step can still change what gets staged (the
  2FA approval is the gate on that), but it can no longer reach the credential. Third-party
  actions are pinned to commit SHAs.
- **The maintainer's 2FA approval is the human GO.** npmjs.com → the package → **Staged
  Packages** → Approve. It works from a phone, hours later. This replaces the old argument for a
  manual trigger as the gate; `workflow_dispatch` is still the trigger, but the approval is what
  publishes.
- **A green run is the canonical "published and verified" statement.** Agents read the run;
  they do not re-derive publication by polling npm.

## The flow

0. Agent, **before tagging**: run the workflow with `dry_run` on the branch
   (`gh workflow run publish.yml -f tag=main -f dry_run=true`). Every check up to staging, no
   tag, so a failure never means moving a tag. (The pilot moved its tag five times.)
1. Agent: release commit, tag, push the tag (as before).
2. Agent or maintainer: **Actions → Publish → Run workflow** with the tag, or
   `gh workflow run publish.yml -f tag=vX.Y.Z`. **Then don't tell the owner yet.** Start
   `bun <practices>/tools/publish-watch.ts --tag vX.Y.Z --project <board project>` in the
   background: it files the owner's one card ("Approve <pkg>@<version> on npm") when npm can
   take the approval, and closes it when the run has verified the release. A request sent at
   dispatch arrives while the checks and npm's validation are still running, and gets
   forgotten (owner, 2026-12-23). When it prints `asked the owner: #N`, poke the owner as well:
   a push notification (PushNotification in Claude Code; watch the output with Monitor) naming
   the package, the version and `https://www.npmjs.com/package/<pkg>`. The card is the record;
   the push is what gets it seen (tosijs-native, #5844).
3. The run checks: tag == `package.json` version, builds and requires every tracked file **that
   ships** to be unchanged (so a committed build must reproduce), packs, smoke-tests
   that tarball, runs `release-doctor` (including its rebuild-reproduces check), then stages.
   **Nothing touches the registry before every check passes**: a staged version burns its
   number exactly as a publish does.
4. Maintainer approves with 2FA. **npm validates a staged package before it can be approved**, and
   the Staged Packages page says so while it runs. That, not the workflow, is where the
   stage-to-publish lag comes from. haltija 1.13.0-beta.1 went from staged to served in 17
   minutes, validation and approval included. The stage job's **Ready for approval** step polls
   `npm stage list` until validation passes and prints npm's entry in the summary; that step
   passing is the signal `publish-watch.ts` files the card on. Then the stage job ends: its
   credential lives minutes. The wait for the approval is in the verify job, which holds none.
5. The run verifies: published `integrity` equals the staged tarball's, dist-tags are right, a
   prerelease is never `latest`, and the consumer smoke test runs on the **registry's** copy.

**Approve any time in the next ~5½ hours** and the run verifies itself; nobody has to come back.
**Not approved in that window?** The run ends red ("Not approved in time"), never green: a green
run means published and verified (#4763, which a green "verification owed" broke three times on
tjs-lang). The owner's card stays open with the command; after approving, the repo's agent runs
the workflow again with `verify_only` ticked. A re-run of
the failed job starts over and stops at "already published". Verify-only re-packs the tag, which
works because `npm pack` is deterministic: re-packing v1.15.3 reproduced the published shasum
`eb3c854c…` exactly. Its build runs the tosijs-ui/site dependency audit in `warn` mode: an
advisory announced after the release cannot change what shipped, and when it could still fail
the run, tosijs v1.10.5 was unverifiable the day after it published (#2469).

## Owner setup, once per package

npmjs.com → package → **Settings → Trusted Publisher → GitHub Actions**:

| Field | Value |
| --- | --- |
| Organization or user | `tonioloewald` |
| Repository | the repo name |
| Workflow filename | `publish.yml` (filename only) |
| Environment | blank |
| Allow `npm publish` | **unchecked** (npm itself labels it "not recommended"; staging is always allowed) |

After the first verified publish, optionally set **Publishing access → "Require two-factor
authentication and disallow tokens"** — redundant if the *account* already disallows tokens,
which this one does, so read it as already satisfied rather than as outstanding work.

## Requirements, each learned the hard way

- **npm ≥ 11.15.0** for `npm stage` and **Node ≥ 22.14**. The runner's bundled npm is older;
  the workflow upgrades it.
- **`permissions: id-token: write`**, or no OIDC token is minted.
- **Private repos work, without provenance.** Trusted publishing works from a private repo
  publishing a public package, but npm generates provenance only for public repos. Key checks on
  `package.json` (`private`, `files`), never on repo visibility (see [releasing.md](./releasing.md)).
- **`package.json` `repository.url` must name the actual repo.** Provenance rejected tosijs-ui
  with E422 because it still named the pre-rename `xinjs-ui`; GitHub's redirect hid that
  everywhere else.
- **Commit `bun.lock`; install with `--frozen-lockfile`.** Without it, a fresh clone of
  tosijs-ui bundled newer CodeMirror and `marked` 18: not the build that was tested.
- **Pin Bun in `.bun-version` in any repo that commits build output.** Bun 1.4.0 and 1.4.2
  built different `dist/iife.js` from one lockfile. Make the local build refuse a mismatch, so
  it fails at your desk rather than at publish time.
- **Sourcemaps must not encode absolute paths.** tosijs-ui's doc-site maps named
  `/Users/<name>/…` because the bundle was built in the OS temp dir; that leaks the builder's
  layout and makes output differ between machines.
- **The dist-tag is fixed at staging and immutable**, so it is derived from the version:
  `-beta.N` → `beta`, `-rc.N` → `rc`, `-alpha.N` → `alpha`, otherwise `latest`. Any other
  prerelease id refuses rather than guessing. **A stable version below the current `latest`
  is a release on an older line** and gets `latest-<major>` (1.1.1 after 2.0.0) or
  `latest-<major>.<minor>` (2.0.1 after 2.1.0), never `latest`, which would move every new
  install backwards. Below `latest` in the same minor line is refused as a downgrade. The
  stage job derives the tag again from the registry and refuses if it changed since the
  build. — seen in: tosijs-encrypt (1.1.1 after 2.0.0, #4833)
- **One `publish.yml` per repo; shared logic in scripts.** npm validates the *calling*
  workflow's filename and recommends against reusable workflows (`workflow_call`).
- **`RELEASE_DOCTOR_PUBLISHING=<tag>`** exempts the tag being published from `release-doctor`'s
  tag/publish reconciliation, which could otherwise never pass while publishing. It exempts
  only the tree's own version.

## The template and shared scripts

- [`templates/publish.yml`](../templates/publish.yml): copy it as `.github/workflows/publish.yml`.
- [`tools/publish-smoke.ts`](../tools/publish-smoke.ts): a generic consumer smoke test for repos
  without their own. A repo's own `test-consumer` script takes precedence.
- [`tools/attest.ts`](../tools/attest.ts): **local test attestation** for suites that should
  not run in CI (tjs-lang's are LLM-backed and heavy). After the release commit and the build,
  run it on a clean tree. It runs the repo's declared lanes, then writes
  `release-attestation.json` recording three things: the tree hash, the lane results, and
  the **sha256 of every file the package ships**. Commit **only** that file and tag it. CI
  checks that the tagged commit changes only that file and that its parent's tree equals the
  attested tree, then skips those lanes. It rebuilds, packs, and the **tarball it is about to
  stage must contain exactly the attested files** (`--verify-shipped <tgz>`), so what npm
  ships is byte-for-byte what the local suite vouched for. Both sides are real `npm pack`
  tarballs' entries, hashed per file rather than per tarball, because tar metadata (file
  modes) differs between macOS and Linux while contents do not. A stale attestation (a
  version or tree it does not cover) is reported as stale, and only warns in a `dry_run`.
  This depends on a deterministic build; tjs-lang's was measured byte-identical across
  rebuilds, and the first real `dry_run` is what proves it across OSes.
  **Honest limit:** it is a record, not a proof. Anyone who can push could write a false one,
  but they could already change the code; the 2FA approval stays the gate.
- **An attestation doesn't overrule red CI.** The build job reads the push-triggered CI runs
  on the commit being published, and refuses if the latest run of any workflow failed. If CI
  is still running, or never ran on that commit, it warns and goes on. tjs-lang 91877dc2 was
  red in CI, green locally only because of a bunfig preload, and a local attestation could
  have covered it. If the gate refuses, fix CI and tag a new version. — seen in: tjs-lang
  (0.14.1 review)

## Adopting it in a repo

This is standing rollout 2 in [`rollouts.md`](rollouts.md): agents adopt it without being asked.


1. Fix `repository.url` to the real repo.
2. Commit `bun.lock`; use `--frozen-lockfile` in CI. **If `.github/dependabot.yml` says
   `package-ecosystem: npm`, change it to `bun`**: the npm updater cannot run against a committed
   `bun.lock` and fails every run ("could not run Bun … configuration error", tosijs-ui 2026-09-26).
   The `bun` ecosystem does version updates but not security-fix PRs; Dependabot alerts still fire.
   Two things seen on its first run (tosijs-ui): group only `update-types: [minor, patch]`, so each
   major is its own PR (a group mixing majors with patches fails on the first major and blocks the
   rest); and its lockfile edit can leave **nested duplicates** of a package it raised (old
   `@codemirror/view` copies under each CodeMirror package). CI's typecheck caught it;
   `bun update <pkg>` collapses them. Matters for any single-instance dependency.
3. If build output is committed: add `.bun-version`, rebuild with that Bun, commit.
4. Copy `templates/publish.yml` to `.github/workflows/publish.yml`.
   - **If the package is not your main build**, declare it: `"releaseDoctor": { "build":
     "build:lib" }`. The template and release-doctor both use it ahead of
     `build`/`make`/`build:all`. tosijs-platform's `build` is a site bundle that needs a
     gitignored config, so its dry run failed until it could say so.
   - **If a second package tree needs installing** (an npm-managed `functions/`), name the
     script: `"releaseDoctor": { "install": "install:ci" }`. It runs **after Pack**, so the
     tarball is sealed before it, but still inside the job holding `id-token: write`: make it
     `--ignore-scripts`, and treat it as publish-adjacent code.
   - Add `/.practices/` to `.gitignore`: the workflow checks the practices repo out there.
5. Owner adds the Trusted Publisher entry (table above).
6. Nothing non-reproducible may SHIP: no `tsconfig.tsbuildinfo` in `dist/` (tosijs-ui's
   `emitLibrary` shipped one; incremental builds into a wiped `dist/` also emit NOTHING the
   second time — measured, 883 files gone), no absolute paths in sourcemaps.
7. If some test lanes cannot run in CI: declare them in `releaseDoctor.attestedLanes` and use
   `tools/attest.ts` at release time. It runs from a **sibling checkout** of this repo
   (`bun ../tosijs-coding-practices/tools/attest.ts`, which is how tjs-lang's `release:ready`
   calls it), so the release machine needs that checkout, pulled. CI fetches its own copy.
   A release script that assumes the sibling should say so when it's missing.
8. Before the first real release: `dry_run` on the branch, and read it through to the stop
   before staging.

## Known gaps (raised by reviews, not yet decided)

- **The practices checkout in `publish.yml` is unpinned.** It checks out this repo's default
  branch, so on release day `release-doctor`, `attest --verify-shipped` and `publish-smoke` are
  whatever HEAD holds here, while the attestation was made by the releaser's local checkout.
  Pinning trades that for missing fixes. The other option is recording the practices SHA in
  `release-attestation.json` and comparing it. Raised by tosijs-3d-ensemble's 0.4.0 review.
- **A missing attestation is skipped silently.** "Tarball matches the attested build" is
  `if: hashFiles('release-attestation.json') != ''`. For a repo that declares
  `attestedLanes`, a missing file should FAIL. `release-doctor` does run the lanes in that case,
  so it is not a hole, but on a runner that cannot render the error reads as a browser failure,
  not as "you forgot to attest".

## History

- **2026-09-26, tosijs-ui 1.15.3 (pilot).** The first run found four defects before anything
  reached npm: Bun version drift, the reconciliation check, the sourcemap path leak, and the
  stale `repository.url`. None of the four local lanes could have found any of them. Approval
  came from a phone about four hours after staging, which is how `verify_only` came to exist.
- **2026-09-26, haltija 1.13.0-beta.1.** The first release to use `tools/attest.ts`
  (four Playwright/live-server lanes). The first publish run refused to stage: the locally attested
  tarball held a `dist/` file whose source had been deleted weeks earlier, and CI's clean build did
  not. The build did not clear `dist/`; it does now. The consumer smoke test, in the dry run,
  found `.d.ts` output that would not compile without `@types/bun`. Staged to served: 17 minutes.
