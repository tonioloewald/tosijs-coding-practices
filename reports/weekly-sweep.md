# Weekly security & health sweep — 2026-12-04 (UTC)

Reconnaissance only. Prior weeks live in git history (this file is overwritten, never appended).
**Nothing was written to any repo except this one**: no issues, comments, pushes or PRs.

**Scanned:** 17 GitHub repos, **23 dependency trees** (6 nested workspaces audited separately),
**16 published tarballs**, open issues on all 17 repos.

| Scanned | Nested trees also audited |
| --- | --- |
| tosijs, tosijs-ui, tosijs-schema, tosijs-floorplan, tosijs-encrypt, tjs-lang, react-tosijs, ngx-tosijs, tosijs-3d, tosijs-product, tosijs-timezone-picker, haltija, wobbly, tosijs-editor, lukko, tosijs-platform, kilpi | `tjs-lang/functions`, `tjs-lang/editors/vscode`, `haltija/apps/desktop`, `haltija/apps/mcp`, `tosijs-platform/functions`, `tosijs-platform/create-script` |

**Skipped, with reason:**

- `kith-email`, `static-assets`, `ariosto`: marked *(private)*, out of scope.
- `tosijs-virta`: private repo, not scanned.
- `tosijs-3d-ensemble`, `manta-recon`: local-only, no GitHub remote.
- `lukko`: `private: true`, never published, so no tarball (16 tarballs for 17 repos).

**Tooling:** `bun install --frozen-lockfile --ignore-scripts` + `bun audit --json` (17 trees);
`npm ci --ignore-scripts` (2 lockfile trees) and `npm install --ignore-scripts` (4 trees with no
lockfile) + `npm audit --json`; `npm view … dist-tags / deprecated / time`;
`git ls-remote --tags`; `npm pack <pkg>@latest` + extract + grep; issues via `search/issues`
(`lukko` needed `add_repo` to clone); `bun tools/scoreboard.ts`. All 23 installs exited 0.

**UNCHECKED:**

- **The Electron inside haltija's notarized desktop download**: not read from the binary;
  GitHub releases unreachable from this session (fifth week).
- **Task board (virta)** unreachable, so board-side status of the findings below is unknown.
- **Whether Nonono / Snowfox load tosijs-ui via the IIFE/CDN build** (§M2): private
  consumers, invisible from here.
- **Dev-vs-shipped classification of the tosijs-platform root `@grpc/grpc-js` high**: carried
  from earlier sweeps (dev-only), not re-derived.

---

## MAJOR findings

### M1. tosijs (real consumers): every published version is affected by an open security defect; the fix is blocked in review; deprecations still name a vulnerable version

- **tosijs#32 / #52 (board #4312):** the agent surface's gates compared the path *as spelled*,
  so another spelling of the same place (`rows[0]` vs `rows[id=r1]`, `app[=login]`) got past
  secret redaction, declared actions and contracts in `read()` / `describe()` / `changes()` /
  `when()` / `write()`. CHANGELOG `## [1.10.15]`: **"Affected: 1.8.0 to 1.10.14"**, so
  npm `latest` (1.10.14, published 12-04 17:11 UTC) is affected.
- 1.10.14 shipped without the fix on purpose (its candidate was reverted before the tag, and the
  entry says so). The fix is on `main` as 1.10.15 (`package.json` 1.10.15, untagged,
  unpublished). The newest commit, `23a1fea` (12-04 19:11 UTC), records the 1.10.15 re-review as
  **BLOCK** ("selector refusal is a second predicate"). Holding the release is correct. The
  finding is the exposure window: a known defect, published in the changelog, with real
  consumers on affected versions.
- **Deprecations, second week unchanged:** `1.8.0`–`1.10.10` say "Upgrade to 1.10.11";
  `1.10.11`–`1.10.14` carry no deprecation, though all four are affected by fixes released
  since (1.10.13, 1.10.14) or pending (1.10.15).
- Still open: [#55](https://github.com/tonioloewald/tosijs/issues/55) (props-bag → innerHTML,
  32 days), [#43](https://github.com/tonioloewald/tosijs/issues/43) (83 days),
  [#41](https://github.com/tonioloewald/tosijs/issues/41) (password field not learned as
  secret), [#32](https://github.com/tonioloewald/tosijs/issues/32) (closed by 1.10.15 when it
  ships).

**Recommended action:** clear the 1.10.15 block and publish. Then re-deprecate `1.8.0`–`1.10.14`
with a string naming 1.10.15. If the block will take days, deprecate `1.10.11`–`1.10.13` now
with a string naming 1.10.14, so no deprecation points at a version older than the newest fix.

### M2. tosijs-ui (real consumers): the 1.20.3 IIFE bundles tosijs 1.10.13, one security fix behind

- `tosijs-ui@1.20.3` `dist/iife.js` (the CDN `<script>` build) embeds tosijs **1.10.13**: the
  version string sits in the bundle. Cause: `devDependencies.tosijs` is pinned `1.10.13`.
- It was published **12-04 21:47 UTC, 4.5 h after tosijs 1.10.14**, so it misses 1.10.14's
  malformed-array-index redaction fix (and §M1's pending fix). A CDN consumer cannot upgrade
  tosijs separately.
- Better than last week (it bundled 1.10.10). The ESM build takes tosijs as a peer
  (`^1.10.9`), so npm consumers resolve a current tosijs, but that floor still admits the
  affected versions.

**Recommended action:** once 1.10.15 is out, bump the dev pin to it and republish a patch. Raise
the peer floor at the next minor. Better still, make the IIFE build fail when its bundled tosijs
is older than tosijs `latest`, so this stops depending on someone remembering.

---

## Notable, non-major

### N1. New advisories this week, all in dev/test trees

- **`cross-spawn` GHSA-ghv9-86vm-4v8m (critical)** + GHSA-m6qr-m48x-3xhh,
  GHSA-w3gc-668g-rf8f (high): Windows command/argument injection, `<7.1.0` / `<7.1.1`; the
  lockfiles have 7.0.6.
  - `haltija`: via `@modelcontextprotocol/sdk` in a dev workspace. Published `haltija` depends
    only on `tosijs-schema`, so it doesn't reach consumers; `apps/mcp` and `apps/desktop`
    audit clean.
  - `tosijs-product` (eslint 10) and `react-tosijs` (eslint 8): lint tooling.
- **`ws` GHSA-37g9-w4hg-h9qr (high)**: memory-exhaustion DoS, `<8.23.0`, via `happy-dom`
  (test-only) in kilpi, ngx-tosijs, tosijs-timezone-picker, react-tosijs, tosijs-product.
- Fix for all of these: a lockfile refresh (`ws` latest 8.23.1).

### N2. tosijs-platform (in production)

- `storage.rules` `/users/{userId}/**` still `allow read: if true`;
  [#3](https://github.com/tonioloewald/tosijs-platform/issues/3) has been open **103 days**. The
  comment in the rules says the production bucket has no `users/` folder. If that's true,
  delete the block and close #3.
- `functions/` still has no tracked lockfile; a fresh resolve gives 0 high, 28 moderate
  (`firebase-admin ^12.7.0`, `@google-cloud/*`, jest), unchanged.
- Root tree: 1 high `@grpc/grpc-js` GHSA-m9gg-hp2v-232j, 1 low (unchanged).
- ✅ **Resolved:** `service-compris` 0.4.0 is now published and tagged (`v0.4.0`).
- Tracked `functions/.env.sandbox` / `.env.liquid-force-425209-g2` hold feature flags and
  `SITE_HOST` only. Nothing secret-shaped.

### N3. lukko: 3 critical / 20 high, fourteenth consecutive week

- Up from 2 / 15, because new advisories landed against the **same** subtree: everything comes
  in through `tjs-lang ^0.3.0` (`protobufjs`, `websocket-driver`, `undici`, `@grpc/grpc-js`).
  HEAD `94d25be` (2026-03-04), `private: true`. Fix: `bun add tjs-lang@^0.14.3` (#2).

### N4. Publish integrity

| Repo | package.json | remote tag | npm | State |
| --- | --- | --- | --- | --- |
| `tosijs` | **1.10.15** | v1.10.14 | 1.10.14 | ⏳ release in flight, blocked in review (§M1) |
| `tosijs-ui` | 1.20.3 | v1.20.3 | 1.20.3 | ✅ (bundle: §M2) |
| `tosijs-schema` / `tosijs-floorplan` / `tosijs-encrypt` | 1.14.0 / 0.7.0 / 1.1.0 | match | match | ✅ |
| `tjs-lang` | 0.14.3 | v0.14.3 | 0.14.3 | ✅ |
| `react-tosijs` / `ngx-tosijs` / `tosijs-3d` | 1.2.1 / 0.9.1 / 0.13.4 | match | match | ✅ |
| `tosijs-product` / `tosijs-editor` / `kilpi` / `haltija` | 0.8.0 / 0.7.0 / 1.0.1 / 1.13.2 | match | match | ✅ |
| `tosijs-platform` (`service-compris`) | 0.4.0 | v0.4.0 | 0.4.0 | ✅ newly consistent |
| `tosijs-timezone-picker` | 0.6.0 | **none** | 0.6.0 | ⚠️ zero tags on remote (bookkeeping) |
| `wobbly` (`wobbly-js`) | 0.6.0 | v0.6.0 | **0.1.0** | ⚠️ 0.2.0–0.6.0 tagged, never published (bookkeeping) |

- Stale dist-tags, unchanged: `tosijs` `beta` 1.7.0-beta.2 / `rc` 1.8.0-rc.3; `haltija` `rc`
  1.12.0-rc.5 / `beta` 1.13.0-beta.5; `service-compris` `beta` 0.2.0-beta.2; `tosijs-ui` `beta`
  1.17.0-beta.5; `tjs-lang` `rc` 0.14.0-rc.10 (behind `latest`).
- Measured-zero packages bundling old tosijs: `tosijs-product@0.8.0` and
  `tosijs-styled-editor@0.7.0` `dist/` still inline tosijs **1.10.1**.

### N5. Dev-tree advisories that reach no consumer

- happy-dom GHSA-834v-8h66-3h79, GHSA-c8p4-j97h-3vg8 (high) + GHSA-5fpq-26gf-qwcr (moderate):
  kilpi (its publish gate runs hostile HTML through this DOM), ngx-tosijs,
  tosijs-timezone-picker, react-tosijs.
- `react-tosijs`: 1 critical / 18 high / 6 moderate overall (eslint-8 tooling: brace-expansion,
  minimatch, js-yaml, flatted, cross-spawn; plus happy-dom and ws).
- `ngx-tosijs`: Angular moderates. `tosijs-schema`: `zod` GHSA-mrhx-c7xc-m3w5 (high,
  bench-only). `tjs-lang`: minimatch, glob, fast-xml-parser (moderate/low).
  `tosijs-product`: minimatch (moderate).
- **Audit 0:** tosijs, tosijs-ui, tosijs-3d (both newly clean: last week's minimatch is gone),
  tosijs-editor, tosijs-encrypt, tosijs-floorplan, wobbly, `haltija/apps/{desktop,mcp}`,
  `tjs-lang/functions` (newly clean), `tjs-lang/editors/vscode`,
  `tosijs-platform/create-script`.

### N6. Secrets: clean

- Grepped every tracked file in 17 repos and all 16 tarballs for `AIza`, `sk-`, `ghp_`,
  `github_pat_`, `AKIA`, `xox*`, `pk.eyJ` / `sk.eyJ`, `-----BEGIN … PRIVATE KEY`, and base64
  `cGsuZXlK` / `c2suZXlK`.
- **No `sk.` Mapbox secret, cloud key, PAT or Slack token anywhere.** Every full Mapbox `pk.`
  token (plain and base64-decoded, including tosijs-product's `<tosi-map>` doc example and
  README) hashes to the single accepted tosijs-ui demo token. Class unchanged.
- The `sk-` hits are the known false positives: sourcemap anchors, tjs-lang prose and a tosijs
  review label. `-----BEGIN` appears only as prose in a tosijs-3d review. The Firebase web
  `apiKey` in `tjs-lang/demo/src/` (3 files) is public-class and demo-only.
- No tarball ships `reviews/`, `journal/`, `proposals/`, `.env*`, `.npmrc` or keys.

### N7. Issues: 162 open across the 17 repos (185 last week)

- tosijs-ui 71, tosijs-platform 29, tosijs 18, tosijs-3d 15, haltija 9, **tjs-lang 7 (was 28)**,
  react-tosijs 3, tosijs-schema 2, kilpi 2, lukko 2; 1 each for encrypt, ngx, wobbly,
  timezone-picker.
- ✅ **Closed since last sweep:** tjs-lang [#55](https://github.com/tonioloewald/tjs-lang/issues/55)
  (0.14.3's tarball now loads a pinned `esm.sh/typescript@5.8.2`), tosijs-ui #254 (tunnel
  could forward the wrong dev server).
- **Opened in the last 14 days, still open:** tosijs-platform #39–#43 (11-30, feature
  roadmap: webhooks, restore, version contract, large uploads, row visibility); tosijs-3d #129
  (11-23); tosijs-ui #271 (11-27). None is security-relevant.
- **Non-owner issues:** tosijs-schema #13 and tosijs-encrypt #1 (`trackoor`, 11-16), still with
  0 comments after 18 days. They look like an automated sweep, so the measured-zero calibration
  stands.
- Security-relevant, still open: tosijs #55/#43/#41/#32 (§M1), kilpi #2 (custom elements pass
  the denylist; open 73 days, load-bearing for `<tosi-md sanitize>`), tosijs-platform #3,
  lukko #2.

### N8. Scoreboard refreshed with this report

`bun tools/scoreboard.ts` rewrote 6 fact cells: tosijs (→ 1.10.15 in flight), tosijs-ui 1.20.3,
tjs-lang 0.14.3, tosijs-3d 0.13.4, tosijs-3d-ensemble 0.10.0, service-compris 0.4.0. It advanced
"As of" on the rows it verified. The tjs-lang Activity cell was stale ("0.14.0 in flight", #55
open), so it now records 0.14.3 and the #55 fix. The task board, `kith-email` and `tosijs-virta`
were unreachable and left alone.
