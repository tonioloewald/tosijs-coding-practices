# Weekly security & health sweep — 2026-12-25 (UTC)

Reconnaissance only. Prior weeks live in git history (this file is overwritten, never appended).
**Nothing was written to any repo except this one**: no issues, comments, pushes or PRs.

**Scanned:** 17 GitHub repos, **23 dependency trees** (6 nested workspaces audited separately),
**16 published tarballs**, open issues on all 17 repos.

| Scanned | Nested trees also audited |
| --- | --- |
| tosijs, tosijs-ui, tosijs-schema, tosijs-floorplan, tosijs-encrypt, tjs-lang, react-tosijs, ngx-tosijs, tosijs-3d, tosijs-product, tosijs-timezone-picker, haltija, wobbly, tosijs-editor, lukko, tosijs-platform, kilpi | `tjs-lang/functions`, `tjs-lang/editors/vscode`, `haltija/apps/desktop`, `haltija/apps/mcp`, `tosijs-platform/functions`, `tosijs-platform/create-script` |

**Skipped, with reason:**

- `kith-email`, `static-assets`, `ariosto`: marked *(private)*, out of scope.
- `tosijs-virta`: private repo, no GitHub link in its row; not scanned.
- `tosijs-3d-ensemble`, `manta-recon`: local-only, no GitHub remote.
- `lukko`: `private: true`, never published, so no tarball (16 tarballs for 17 repos).

**Tooling:** `bun install --frozen-lockfile --ignore-scripts` + `bun audit --json` (17 trees);
`npm ci --ignore-scripts` (2 lockfile trees) and `npm install --ignore-scripts` (4 trees with no
lockfile) + `npm audit --json`; `npm view … version / dist-tags / deprecated / time`;
`git ls-remote --tags`; `npm pack <pkg>@latest` + extract + grep; issue counts via `search/issues`
(the per-repo issues API returns 403 in this session; `lukko` needed `add_repo` to clone);
`bun tools/scoreboard.ts --check`. All 23 installs exited 0.

**UNCHECKED:**

- **The Electron inside haltija's notarized desktop download**: not read from the binary;
  GitHub releases unreachable from this session (eighth week).
- **Task board (virta)** unreachable, so board-side status of the findings below is unknown.
- **Whether the tjs-lang advisories in §M1 can actually be reached** through service-compris'
  installed procedures: judged from `functions/src/procedures/vm.ts` alone, without a running
  deploy.
- **Dev-vs-shipped classification of the tosijs-platform root `@grpc/grpc-js` high**: carried
  from earlier sweeps (dev-only), not re-derived.

---

## MAJOR findings

### M1. service-compris (in production): deployed Cloud Functions tree has high advisories — first reported this week

Two separate problems in `tosijs-platform/functions/package.json`, which is what
`firebase.json` deploys (`"source": "functions"`):

- **`tjs-lang` is pinned exactly at `0.14.2`, and `tosijs-schema` at `1.14.0`.** tjs-lang's
  own changelog and advisories mark 0.14.2 affected by GHSA-29ff-q2v6-qmvf (cross-agent
  batteries-store leak, high), GHSA-fg58-f272-54w8 (VM budgets missed CPU/memory work),
  GHSA-5rw7-g889-5jj4 (schema checks sampled long lists), 0.14.7's class (guest-chosen text
  ran string search / `normalize` / URL parsing past fuel and timeout), and
  GHSA-m4x5-j4c8-g8p7 (0.14.8, below). `npm audit` reports none of these: they are
  repo-level advisories, not in the registry's advisory feed, so earlier sweeps saw a clean
  tree there.
  - What softens it: `src/procedures/vm.ts` runs only admin-installed procedure source on
    `tjs-lang/vm-ast`, under a `PURE_CORE_ATOMS` allowlist that refuses the store atoms behind
    GHSA-29ff. What doesn't: procedures do compute on outside data (App Store notifications,
    feed items) with `split`, `regexMatch`, `jsonParse` and similar, which is the DoS class
    0.14.7 and GHSA-fg58 fixed.
- **`linkedom 0.18.15` (direct) → `htmlparser2 10.1.0` → `domutils 3.2.2`: 6 new high
  advisories**, all DoS on deeply nested or wide documents (GHSA-42h4-gpjh-8xhf,
  GHSA-qx47-vpjg-465w, GHSA-f3vc-4w2g-4762, GHSA-5pwf-qwq7-cwxj, GHSA-pvqx-4ghw-x6gp,
  GHSA-67qx-9g9r-35qr). `src/render/markdown.ts` parses every post body with linkedom for
  the no-JS page. Post bodies are author-written, which limits who can trigger it. **No
  upstream fix:** the fixes are in `domutils ≥4.1`/`htmlparser2 12`, and linkedom's latest
  (0.18.15) still requires `htmlparser2 ^10.1.0`.
- Audit totals for this tree: **3 high / 28 moderate** (last week 0 high / 36 moderate).

**Recommended action:** move `functions/` to `tjs-lang 0.14.8` and `tosijs-schema ≥1.15.0`
together (0.14.8's fix needs both), and commit a lockfile so the deployed tree is the audited one
(#2). For linkedom: an npm `overrides` entry for `htmlparser2@^12`/`domutils@^4.1` if linkedom
still passes its tests with it, otherwise cap post-body nesting depth before parsing.

### ✅ Resolved: tosijs-ui's IIFE now bundles tosijs 1.11.1 (was M1 for three weeks)

- `tosijs-ui@1.21.0` `dist/iife.js` embeds tosijs **1.11.1**; `devDependencies.tosijs` is now
  pinned at `1.11.1`. CDN consumers now get tosijs 1.11.0's password-field `describe()` fix.
- 1.21.0 (12-24) is also a security release for apps: an `isSafeCssValue` escape through
  quotes in an unquoted `url(…)`, **affected 1.18.0–1.20.11**, plus a dev-only Bun-macro hole
  under `editableSources`. Published and tagged, with `### Security` naming the affected ranges;
  no advisory or deprecation, which the changelog says is deliberate. Apps that apply themes
  they didn't write should upgrade.

---

## Notable, non-major

### N1. tjs-lang 0.14.8 security release: deprecations now behind by three versions, and the schema floor is too low

- 0.14.8 (12-25 13:55 UTC): GHSA-m4x5-j4c8-g8p7, a predicate that gave no answer inside a
  `oneOf` let a value validate. **Affected: 0.9.0–0.14.7 with any tosijs-schema ≥1.8.0, and
  0.14.8 with tosijs-schema <1.15.0.** Published and tagged.
- ⚠️ **The published 0.14.8 declares `tosijs-schema ^1.12.0`**, which admits the 1.12–1.14
  versions its own changelog calls still affected. The fix relies on users running
  `bun update tosijs-schema` themselves (importing `tjs-lang/schema` warns them). Raising the
  dependency floor to `^1.15.0` would make the fix arrive on its own.
- ⚠️ **`0.14.5`, `0.14.6` and `0.14.7` carry no deprecation**, and every `≤0.14.4` string
  still says "Upgrade to 0.14.5 or later", which now points at three affected versions. This
  is the third week running. The release is hours old, so the deprecation pass may not have
  run yet. Per releasing.md, a deprecation that admits a vulnerable target is wrong at any
  audience size: point every string at `0.14.8`.
- tosijs-ui's optional peer `tjs-lang ^0.13.1 || ^0.14.0-rc.5` still admits every affected
  version.

### N2. tosijs-platform / service-compris: other open items

- `storage.rules` `/users/{userId}/**` still `allow read: if true`;
  [#3](https://github.com/tonioloewald/tosijs-platform/issues/3) open **124 days**, no
  comments. The rule's comment says the production bucket has no `users/` folder and no client
  writes there. If so, nothing is exposed today, and deleting the rule closes #3.
- #44 (12-06: a bearer that fails verification is served as anonymous, 404 not 401) still
  open. It fails closed.
- `functions/` still has no tracked lockfile; `firebase-admin ^12.7.0` (#2). Root tree:
  1 high `@grpc/grpc-js` GHSA-m9gg-hp2v-232j, 1 low (unchanged; root `tjs-lang` locks 0.14.3,
  dev-only).
- Tracked `functions/.env.*` files hold config names only; nothing secret-shaped.

### N3. lukko: 3 critical / 22 high, seventeenth consecutive week

- Unchanged. All advisories come via `tjs-lang ^0.3.0` (protobufjs, undici, websocket-driver,
  @grpc/grpc-js). HEAD `94d25be` (2026-03-04), `private: true`. Fix:
  `bun add tjs-lang@^0.14.8` (#2).

### N4. Publish integrity

| Repo | package.json | remote tag | npm | State |
| --- | --- | --- | --- | --- |
| `tosijs` | 1.11.1 | v1.11.1 | 1.11.1 | ✅ |
| `tosijs-ui` | 1.21.0 | v1.21.0 | 1.21.0 | ✅ |
| `tosijs-schema` | 1.16.2 | v1.16.2 | 1.16.2 | ✅ |
| `tjs-lang` | 0.14.8 | v0.14.8 | 0.14.8 | ✅ (deprecations: §N1) |
| `haltija` | 1.13.3 | v1.13.3 | 1.13.3 | ✅ |
| `tosijs-encrypt` / `service-compris` / `tosijs-floorplan` / `react-tosijs` / `ngx-tosijs` | 2.1.0 / 0.8.2 / 0.7.0 / 1.2.1 / 0.9.1 | match | match | ✅ |
| `tosijs-product` / `tosijs-styled-editor` / `tosijs-kilpi` | 0.8.0 / 0.7.0 / 1.0.1 | match | match | ✅ |
| `tosijs-3d` | **0.15.0** | v0.14.2 | 0.14.2 | ⚠️ bumped on `main` 12-25 12:47 UTC, untagged and unpublished. Probably a release in progress (bookkeeping) |
| `tosijs-timezone-picker` | 0.6.0 | **none** | 0.6.0 | ⚠️ zero tags on the remote (bookkeeping) |
| `wobbly` (`wobbly-js`) | 0.6.0 | v0.6.0 | **0.1.0** | ⚠️ 0.2.0–0.6.0 tagged, never published (bookkeeping) |

- Reverse direction: every version published since 12-17 (tosijs-ui 1.20.11, 1.21.0;
  tosijs-schema 1.15.0, 1.16.0, 1.16.1, 1.16.2; tjs-lang 0.14.8; haltija 1.13.3) has its tag
  on the remote.
- Stale dist-tags, unchanged: `tosijs` `beta` 1.7.0-beta.2 / `rc` 1.8.0-rc.3; `haltija` `rc`
  1.12.0-rc.5 / `beta` 1.13.0-beta.5; `service-compris` `beta` 0.2.0-beta.2; `tosijs-ui` `beta`
  1.17.0-beta.5; `tjs-lang` `rc` 0.14.0-rc.10.

### N5. Dependency advisories: all in dev/test trees, apart from §M1

- **Improved this week:** `haltija` is at audit 0 (the `cross-spawn` critical is gone), and so
  is `tosijs-schema` (the bench-only `zod` high is gone). `tjs-lang/functions` is down to 2
  moderate (protobufjs GHSA-vr58-973w-rrxh / GHSA-85hq-9rm8-3w8q, semver).
- Unchanged: `semver` GHSA-rfgr-cjwv-66j6 (moderate, dev tooling) in tosijs, tosijs-ui,
  tjs-lang and tosijs-product. tosijs-ui's only advisory is this one. `cross-spawn`
  GHSA-ghv9-86vm-4v8m (critical) in tosijs-product and react-tosijs. `ws` + `happy-dom` highs
  (test-only) in kilpi, ngx-tosijs, tosijs-timezone-picker and react-tosijs (`ws` also in
  tosijs-product). `react-tosijs`: 1 critical / 18 high / 6 moderate (eslint-8 tree, #4).
  `ngx-tosijs`: 3 Angular moderates. `tjs-lang` root: fast-xml-parser, glob, minimatch,
  semver (moderate/low). tosijs: `minimatch` GHSA-3924-r96c-gp9w (low, dev).
- **Audit 0:** haltija, tosijs-schema, tosijs-3d, tosijs-editor, tosijs-encrypt,
  tosijs-floorplan, wobbly, `haltija/apps/{desktop,mcp}`, `tjs-lang/editors/vscode`,
  `tosijs-platform/create-script`.

### N6. Secrets: clean

- Grepped every tracked file in 17 repos and all 16 tarballs for `AIza`, `sk-`, `ghp_`,
  `github_pat_`, `AKIA`, `xox*`, `pk.eyJ` / `sk.eyJ`, `-----BEGIN … PRIVATE KEY`, and the base64
  forms `cGsuZXlK` / `c2suZXlK`.
- **No `sk.` Mapbox secret, cloud key, PAT or Slack token anywhere.** Every full-length Mapbox
  `pk.` token, plain or base64-decoded (95 occurrences), hashes to the one accepted tosijs-ui demo
  token. That includes tosijs-product's `<tosi-scroll-map>` doc demo and README, which are demo
  markup, not runtime code. The only other `pk.` match is the known 26-char truncated mention in
  a tosijs-product review.
- Known false positives: `sk-` in sourcemap anchors, tjs-lang prose and a tosijs review label;
  `-----BEGIN` as prose in a tosijs-3d review; the Firebase web `apiKey` in
  `tjs-lang/demo/src/` (public-class, demo-only). `tosijs/.env.example` holds placeholders.
- No tarball ships `reviews/`, `journal/`, `proposals/`, `.env*`, `.npmrc` or key files.

### N7. Issues: 158 open across the 17 repos (162 last week)

- tosijs-ui 69 (−3), tosijs-platform 30, tosijs-3d 15, tosijs 15, haltija 9, tjs-lang 7,
  react-tosijs 3; 2 each for ngx-tosijs, tosijs-timezone-picker, kilpi, lukko; tosijs-schema 1
  (−1), wobbly 1; tosijs-floorplan, tosijs-encrypt, tosijs-product, tosijs-editor 0.
- **Opened in the last 14 days:** only tosijs-ui #278 (12-13, dev-server caching). **Closed
  since 12-18:** tosijs-ui #207, #250, #260; tosijs-schema #13.
- **Non-owner activity:** tosijs-schema #13 (`trackoor`, the only non-owner issue) was closed
  12-23. The ecosystem's only open non-owner item is tosijs-ui **PR #277** (`laotoutou`,
  12-12, "inline editing and optional pop-out in embedded examples"), which last week's sweep
  missed. It is a human signal on a package already graded as having consumers, so the
  calibration doesn't change.
- Security-relevant, still open with no comments: tosijs
  [#55](https://github.com/tonioloewald/tosijs/issues/55) (props-bag → innerHTML, 53 days) and
  [#43](https://github.com/tonioloewald/tosijs/issues/43) (unknown prop assigned as property,
  104 days), both on a package with real consumers; kilpi #2 (custom elements pass the
  denylist, 94 days, load-bearing for `<tosi-md sanitize>`); tosijs-platform #3, #44; lukko #2.

### N8. Scoreboard: 4 fact cells stale. Not edited, because this run may only commit the report

`bun tools/scoreboard.ts --check`: tosijs-ui 1.20.11→**1.21.0**, tosijs-schema
1.16.0→**1.16.2**, tjs-lang 0.14.7→**0.14.8**, tosijs-3d → ⚠️ `package.json` 0.15.0 vs npm/tag
0.14.2. Run `bun tools/scoreboard.ts` to write them. The tjs-lang Activity cell should then lead
with 0.14.8 and the §N1 gaps. Task board, `kith-email` and `tosijs-virta` were unreachable.

---

## Practices budget

```
practices/: 10301 lines; budget 10305 (4 to spare)
  review.md: 2195 lines; budget 2195
  releasing.md: 1476 lines; budget 1476
  testing.md: 1422 lines; budget 1430
  any other file may grow to 1000 lines within the total
lowered: total 10305 -> 10301
```

No OVER lines. `--lower` lowered the total budget to 10301, and `tools/practices-budget.json`
is committed with this report.
