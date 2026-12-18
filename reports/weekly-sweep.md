# Weekly security & health sweep — 2026-12-18 (UTC)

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
lockfile) + `npm audit --json`; `npm view … version / dist-tags / deprecated / time`;
`git ls-remote --tags`; `npm pack <pkg>@latest` + extract + grep; issues via `search/issues`
(the per-repo issues API is refused in this session; `lukko` needed `add_repo` to clone);
`bun tools/scoreboard.ts`. All 23 installs exited 0.

**UNCHECKED:**

- **The Electron inside haltija's notarized desktop download**: not read from the binary;
  GitHub releases unreachable from this session (seventh week).
- **Task board (virta)** unreachable, so board-side status of the findings below is unknown.
- **Whether Nonono / Snowfox load tosijs-ui via the IIFE/CDN build** (§M1): private
  consumers, invisible from here.
- **Dev-vs-shipped classification of the tosijs-platform root `@grpc/grpc-js` high**: carried
  from earlier sweeps (dev-only), not re-derived.

---

## MAJOR findings

### M1. tosijs-ui (real consumers): the IIFE still bundles tosijs 1.10.13 — third week, seven releases

- `tosijs-ui@1.20.10` `dist/iife.js` (the CDN `<script>` build) embeds tosijs **1.10.13**
  (version string in the bundle). Cause unchanged: `devDependencies.tosijs` pinned `1.10.13`
  in `package.json` on `main`.
- Since tosijs 1.11.0 (12-05), tosijs-ui has published **1.20.4 → 1.20.10** (three more this
  week: 1.20.8, 1.20.9, 1.20.10) without moving the pin; tosijs is now at **1.11.1** (12-18).
- What a CDN consumer misses: 1.11.0's `### Security` fix (`describe()` no longer prints the
  typed value of a password field in a light-DOM component; the named example is tosijs-ui's
  own `<tosi-field type="password">`), plus 1.11.1's bug fixes. 1.11.1 has no Security
  section. Same caveat as last week: tosijs scopes the agent surface as "not a security
  layer"; if you accept that for the IIFE audience, this is bookkeeping. It stays MAJOR here
  because it is a password-copy fix for a tosijs-ui component, absent from the one build whose
  consumers can't upgrade tosijs themselves.
- ESM consumers resolve tosijs as a peer (`^1.10.9`) and get 1.11.1 normally.

**Recommended action:** bump the dev pin to `1.11.1`, publish a patch, and make the IIFE build
fail when its bundled tosijs is older than tosijs `latest`. A human remembering has now missed
seven releases in a row.

### ✅ Good this week: tosijs-ui 1.20.10 shipped its security fixes properly

- 1.20.10 (12-17) closes four dev-server/tooling holes (#5396 editable sources, #5397 haltija
  bridge same-origin on loopback, #5399 tunnel link, #5401 Caddy dry run) and one that reaches
  apps: `isSafeCssValue` theme-data escapes (#5405). Published, tagged; `### Security` names
  the affected range. No advisory or deprecation was filed, which the changelog says is
  deliberate. Apps that apply theme data they didn't write should upgrade.

---

## Notable, non-major

### N1. tjs-lang 0.14.7: security release published; deprecations now behind by two versions

- 0.14.7 (12-18 17:29 UTC): one class of fixes (guest-chosen text sent to engine search,
  `normalize`, `localeCompare` or URL parsing ran past fuel and timeout). Changelog:
  **"Affected: every version before 0.14.7."** Published and tagged. No GHSA id appears in
  the changelog.
- ⚠️ **`0.14.5` and `0.14.6` carry no deprecation**, and `≤0.14.4`'s strings still say
  "Upgrade to 0.14.5 or later", which points at affected versions. Last week's gap (0.14.5)
  is still open, and 0.14.6 has joined it. The release is hours old, so the deprecation pass
  may simply not have run yet. Per releasing.md, a deprecation that admits a vulnerable target
  is wrong at any audience size: deprecate 0.14.5–0.14.6 and point every older string at
  `0.14.7`.
- tosijs-ui's optional peer `tjs-lang ^0.13.1 || ^0.14.0-rc.5` still admits every affected
  version.

### N2. tosijs-platform / service-compris (in production): unchanged, no commits since 12-11

- `storage.rules` `/users/{userId}/**` still `allow read: if true`;
  [#3](https://github.com/tonioloewald/tosijs-platform/issues/3) open **117 days**. The rule
  is unchanged since `dc1aee0` (10-17). Its comment says the production bucket has no `users/`
  folder and nothing can write there. If that's true, nothing is exposed today, and the right
  move is to delete the rule and close #3 rather than leave a world-readable path with no
  writer.
- #44 (12-06: a bearer that fails verification is served as anonymous, 404 not 401) still
  open. It fails closed.
- `functions/` still has no tracked lockfile; a fresh resolve gives **36 moderate**, 0 high
  (unchanged). `firebase-admin ^12.7.0` (#2). Root tree: 1 high `@grpc/grpc-js`
  GHSA-m9gg-hp2v-232j, 1 low (unchanged).
- Tracked `functions/.env.*` files hold config names only (`HOST_*`, `PLATFORM_CONFIGS_FROM_REGISTRY`,
  `SITE_HOST`, `EMAIL_SENDER`); nothing secret-shaped.

### N3. lukko: 3 critical / 22 high, sixteenth consecutive week

- Unchanged from last week. All advisories come via `tjs-lang ^0.3.0` (protobufjs, undici,
  websocket-driver, @grpc/grpc-js). HEAD `94d25be` (2026-03-04), `private: true`. Fix:
  `bun add tjs-lang@^0.14.7` (#2).

### N4. Publish integrity

| Repo | package.json | remote tag | npm | State |
| --- | --- | --- | --- | --- |
| `tosijs` | 1.11.1 | v1.11.1 | 1.11.1 | ✅ |
| `tosijs-ui` | 1.20.10 | v1.20.10 | 1.20.10 | ✅ (bundle: §M1) |
| `tjs-lang` | 0.14.7 | v0.14.7 | 0.14.7 | ✅ (deprecations: §N1) |
| `tosijs-3d` / `tosijs-encrypt` / `tosijs-platform` (`service-compris`) | 0.14.2 / 2.1.0 / 0.8.2 | match | match | ✅ |
| `tosijs-schema` / `tosijs-floorplan` / `react-tosijs` / `ngx-tosijs` | 1.14.0 / 0.7.0 / 1.2.1 / 0.9.1 | match | match | ✅ |
| `tosijs-product` / `tosijs-styled-editor` / `tosijs-kilpi` / `haltija` | 0.8.0 / 0.7.0 / 1.0.1 / 1.13.2 | match | match | ✅ |
| `tosijs-timezone-picker` | 0.6.0 | **none** | 0.6.0 | ⚠️ zero tags on remote (bookkeeping) |
| `wobbly` (`wobbly-js`) | 0.6.0 | v0.6.0 | **0.1.0** | ⚠️ 0.2.0–0.6.0 tagged, never published (bookkeeping) |

- Reverse direction: every version published since 12-10 (tosijs 1.11.1, tosijs-ui
  1.20.8/1.20.9/1.20.10, tjs-lang 0.14.7, tosijs-3d 0.14.2) has its tag on the remote.
- Stale dist-tags, unchanged: `tosijs` `beta` 1.7.0-beta.2 / `rc` 1.8.0-rc.3; `haltija` `rc`
  1.12.0-rc.5 / `beta` 1.13.0-beta.5; `service-compris` `beta` 0.2.0-beta.2; `tosijs-ui` `beta`
  1.17.0-beta.5; `tjs-lang` `rc` 0.14.0-rc.10.
- Measured-zero packages bundling old tosijs: `tosijs-product@0.8.0` and
  `tosijs-styled-editor@0.7.0` `dist/` still inline tosijs **1.10.1**.

### N5. Dependency advisories — all in dev/test trees

- **New this week:** `semver` GHSA-rfgr-cjwv-66j6 (moderate, ReDoS in range parsing) appears in
  tosijs, tosijs-ui, tjs-lang, tosijs-product and `tjs-lang/functions`. It always comes
  transitively through `@typescript-eslint` or `firebase-admin` dev tooling, never a shipped
  dependency. This one advisory is what moved **tosijs-ui** off audit-0. Also new:
  `happy-dom` GHSA-5fpq-26gf-qwcr (moderate, test-only) in kilpi, ngx-tosijs,
  tosijs-timezone-picker, react-tosijs.
- Unchanged: `cross-spawn` GHSA-ghv9-86vm-4v8m (critical) + 2 high in haltija (dev MCP SDK),
  tosijs-product, react-tosijs. `ws` GHSA-37g9-w4hg-h9qr + happy-dom GHSA-834v-8h66-3h79 /
  GHSA-c8p4-j97h-3vg8 (high, test-only) in kilpi, ngx-tosijs, tosijs-timezone-picker,
  react-tosijs (ws also in tosijs-product). `react-tosijs`: 1 critical / 18 high / 7 moderate
  (eslint-8 tree, #4). `tosijs-schema`: `zod` GHSA-mrhx-c7xc-m3w5 (high, bench-only).
  `ngx-tosijs`: 3 Angular moderates. `tjs-lang` root: fast-xml-parser, glob, minimatch
  (moderate/low). `tjs-lang/functions`: protobufjs (moderate). tosijs: `minimatch`
  GHSA-3924-r96c-gp9w (low, dev).
- **Audit 0:** tosijs-3d, tosijs-editor, tosijs-encrypt, tosijs-floorplan, wobbly,
  `haltija/apps/{desktop,mcp}`, `tjs-lang/editors/vscode`, `tosijs-platform/create-script`.
- One lockfile refresh per repo clears most of this (`semver` 7.8.6+, `ws` 8.23.x,
  `cross-spawn` 7.1.1+).

### N6. Secrets: clean

- Grepped every tracked file in 17 repos and all 16 tarballs for `AIza`, `sk-`, `ghp_`,
  `github_pat_`, `AKIA`, `xox*`, `pk.eyJ` / `sk.eyJ`, `-----BEGIN … PRIVATE KEY`, and the base64
  forms `cGsuZXlK` / `c2suZXlK`.
- **No `sk.` Mapbox secret, cloud key, PAT or Slack token anywhere.** Every full-length Mapbox
  `pk.` token, plain or base64-decoded, hashes to the one accepted tosijs-ui demo token. The
  only other `pk.` match is the known 26-char truncated mention in a tosijs-product review.
- Known false positives: `sk-` in sourcemap anchors, tjs-lang prose and a tosijs review label;
  `-----BEGIN` as prose in a tosijs-3d review; the Firebase web `apiKey` in
  `tjs-lang/demo/src/` (public-class, demo-only). `tosijs/.env.example` holds placeholders.
- No tarball ships `reviews/`, `journal/`, `proposals/`, `.env*`, `.npmrc` or key files.

### N7. Issues: 162 open across the 17 repos (161 last week)

- tosijs-ui 72 (+1), tosijs-platform 30, tosijs-3d 15, tosijs 15, haltija 9, tjs-lang 7,
  react-tosijs 3; 2 each for tosijs-schema, ngx-tosijs, tosijs-timezone-picker, kilpi, lukko;
  wobbly 1; tosijs-floorplan, tosijs-encrypt, tosijs-product, tosijs-editor 0.
- **Opened in the last 14 days:** tosijs-ui #278 (12-13, dev-server caching); tosijs-platform
  #44 (§N2); ngx-tosijs #2 and tosijs-timezone-picker #3 (relicense). Nothing closed on the
  main repos since 12-11.
- **Non-owner:** still only tosijs-schema #13 (`trackoor`, 11-16, no replies). The
  measured-zero calibration stands.
- Security-relevant, still open: tosijs [#55](https://github.com/tonioloewald/tosijs/issues/55)
  (props-bag → innerHTML, 46 days) and [#43](https://github.com/tonioloewald/tosijs/issues/43)
  (unknown prop assigned as property, 97 days), both on a package with real consumers;
  kilpi #2 (custom elements pass the denylist, 87 days, load-bearing for `<tosi-md sanitize>`);
  tosijs-platform #3; lukko #2.

### N8. Scoreboard refreshed with this report

`bun tools/scoreboard.ts` rewrote 3 fact cells (tosijs 1.11.1, tosijs-ui 1.20.10, tjs-lang
0.14.7) and advanced "As of" on the rows it verified. Hand edit: the tjs-lang Activity cell now
leads with 0.14.7 and the deprecation gap. Task board, `kith-email` and `tosijs-virta` were
unreachable and left alone.
