# Weekly security & health sweep — 2027-01-01 (UTC)

Reconnaissance only. Prior weeks live in git history (this file is overwritten, never appended).
**Nothing was written to any repo except this one**: no issues, comments, pushes or PRs.

**Scanned:** 17 GitHub repos, **24 dependency trees** (7 nested trees audited separately),
**16 published tarballs**, open issues on all 17 repos.

| Scanned | Nested trees also audited |
| --- | --- |
| tosijs, tosijs-ui, tosijs-schema, tosijs-floorplan, tosijs-encrypt, tjs-lang, react-tosijs, ngx-tosijs, tosijs-3d, tosijs-product, tosijs-timezone-picker, haltija, wobbly, tosijs-editor, lukko, tosijs-platform (service-compris), kilpi | `tjs-lang/functions`, `tjs-lang/editors/vscode`, **`tjs-lang/core`** (new: the 0.15 rewrite, `private`, one dependency), `haltija/apps/desktop`, `haltija/apps/mcp`, `tosijs-platform/functions`, `tosijs-platform/create-script` |

**Skipped, with reason:**

- `kith-email`, `static-assets`, `ariosto`: marked *(private)*, out of scope.
- `tosijs-virta`: private repo, no GitHub link in its row.
- `tosijs-3d-ensemble`, `manta-recon`: no GitHub link in their rows.
- `lukko`: `private: true`, never published, so no tarball (16 tarballs for 17 repos).

**Tooling:** `bun install --frozen-lockfile --ignore-scripts` + `bun audit --json` (17 trees);
`npm ci --ignore-scripts` (2 lockfile trees) and `npm install --ignore-scripts` (5 trees with no
lockfile) + `npm audit --json`; `npm view … dist-tags / deprecated / time`; `git ls-remote --tags`;
`npm pack <pkg>@latest` + extract + grep; issues via `search/issues` (the per-repo issues and Actions
APIs are refused in this session; `lukko` needed `add_repo` to clone); `bun tools/scoreboard.ts
--check`. All 24 installs exited 0; every frozen-lockfile install succeeded without a retry.

**UNCHECKED:**

- **Whether the procedures installed in service-compris' production datastore use a guard of the
  shape tjs-lang 0.14.17 fixed** (§M1). Procedure source lives in the datastore, not the repo.
- **Why tosijs-ui v1.22.6 and tjs-lang v0.14.17 are unpublished** (§M2, §N1). Both publish by a
  manual `workflow_dispatch`; Actions runs are not readable from this session.
- **The Electron inside haltija's notarized desktop download**: GitHub releases unreachable (ninth week).
- **Task board (virta)** unreachable, so board-side status of these findings is unknown.
- **Dev-vs-shipped classification of the tosijs-platform root `@grpc/grpc-js` high**: carried from
  earlier sweeps (dev-only), not re-derived.

---

## MAJOR findings

### M1. service-compris (in production): deployed Cloud Functions still run a tjs-lang with open security fixes — improved, not closed

`tosijs-platform/functions/package.json` is what `firebase.json` deploys (`"source": "functions"`).

- **Fixed since last week:** `tjs-lang` 0.14.2 → **0.14.11**, `tosijs-schema` 1.14.0 → **1.16.2**
  (clears GHSA-29ff, -fg58, -5rw7, -m4x5, -6r2w and 0.14.7's class), and an `overrides` entry now
  lifts linkedom's `domutils` to 4.2.0. The 6 linkedom/`htmlparser2`/`domutils` DoS highs are gone:
  this tree now audits **0 high / 31 moderate / 1 low** (was 3 high / 28 moderate).
- **Still open:** 0.14.11 predates three tjs-lang security releases:
  - **0.14.15** (on npm): `flat` on a self-containing list hung the process past fuel and timeout;
    the fetch guard missed several private-address forms; `httpFetch` accepted a `NaN`
    `requestDepth`, which turned the agent-recursion limit off.
  - **0.14.16** (on npm, `latest`): heap accounting undercounted, so a program could hold many times
    `maxHeapBytes`; `replace`/`match` held every match; size refusals cost no fuel.
  - **0.14.17** (tagged, **not on npm**, see §N1): **a `return` of a value that is `undefined` did
    not return.** The program went on to its next statement, so a guard such as
    `if (!user.admin) { return user.denied }` let the request through. This one matters even for
    admin-written procedures: it breaks *trusted* guard logic on outside input (App Store
    notifications, feed items). Affects every version up to 0.14.16. 0.14.17 is a VM replacement
    and its changelog marks it breaking.
- `npm audit` sees none of the tjs-lang items: they are repo advisories and changelog entries, not
  registry advisories.
- `functions/` still has no tracked lockfile (#2), so the deployed tree is not the audited one.

**Recommended action:** move `functions/` to `tjs-lang 0.14.16` now (non-breaking, clears 0.14.15–16).
Before taking 0.14.17, grep the installed procedures for `return <expr>` inside a guard where
`<expr>` can be `undefined`. Rewrite any you find to `return null` or an explicit value, which
returned correctly in every version. Commit a lockfile for `functions/`.

### M2. tosijs-ui (real consumers): the CDN bundle still ships tosijs 1.11.1, missing 1.12.0's hardening; v1.22.6 is tagged but unpublished

- **`tosijs-ui@1.22.5` `dist/iife.js` embeds tosijs `1.11.1`** (version constant in the bundle; the
  sourcemap's only tosijs source is `node_modules/tosijs/dist/module.js`). `devDependencies.tosijs`
  is pinned at `1.11.1`. **tosijs 1.12.0** (12-30, published and tagged) follows an outside audit and
  includes two security-class fixes, though its changelog has no `### Security` heading:
  - a path through `constructor`/`prototype` reached `Object.prototype`, "for an app to change by
    mistake or for someone else's key" (**1.6.0–1.11.1**, #4271, #4383);
  - `agent.write()` to a parent path skipped the inline contracts below it, so
    `write('app.form', {level:'seven'})` passed where `write('app.form.level','seven')` was refused
    (**1.8.0–1.11.1**, #4288).
  npm consumers can take tosijs 1.12.0 themselves (peer `^1.10.9`). Script-tag/CDN consumers of
  tosijs-ui can't. This is the same lag that was M1 for three weeks until 12-25.
- **`v1.22.6` tag and `package.json` 1.22.6 are on `main`** (commit `8224b48`, 20:43 UTC), but npm
  `latest` is **1.22.5**. That was 1 h 25 min before the sweep, and publishing here is a manual
  `workflow_dispatch`, so a release is probably still in progress. The 1.22.6 content is doc-site
  features (`llms.txt` sections, link checking), nothing security-related. It is listed under major
  only because tosijs-ui has real consumers.

**Recommended action:** bump tosijs-ui's bundled `tosijs` to `1.12.0` in the next release, and note
the two fixes under `### Security` in tosijs' changelog so the CDN lag is visible. Finish or dispatch
the 1.22.6 publish.

---

## Notable, non-major

### N1. tjs-lang: security release 0.14.17 tagged, not published; deprecations admit affected versions again

- `v0.14.17` is on the remote and in `package.json` (HEAD `34209f3` "attest: v0.14.17", 20:58 UTC).
  npm `latest` is **0.14.16**. Its fixes (§M1) are on no registry. Zero measured consumers, so this
  is bookkeeping, but service-compris (§M1) needs it. Also new: `rc` → `0.15.0-rc.1` (published and
  tagged), which replaces last week's stale `0.14.0-rc.10`.
- ✅ Deprecations moved: every version ≤0.14.9 is now deprecated, with "Upgrade to 0.14.10 or later,
  with tosijs-schema 1.15.0 or later". ⚠️ **That target now admits 0.14.10–0.14.15**, which 0.14.15
  and 0.14.16 call affected. None of 0.14.10–0.14.15 carries a deprecation. Same pattern as the last
  three weeks. Per releasing.md, a deprecation that points at a vulnerable version is wrong at any
  audience size: point every string at `0.14.16`, or at `0.14.17` once it is published.
- ⚠️ Every 0.14.10–0.14.16 still declares `tosijs-schema ^1.12.0`, which admits the versions
  0.14.8's advisory calls affected. This is the second week.

### N2. service-compris: other open items

- `storage.rules` `/users/{userId}/**` is still `allow read: if true`.
  [#3](https://github.com/tonioloewald/tosijs-platform/issues/3) has been open **131 days** with no
  comments. The rule's comment says the production bucket has no `users/` folder; if so, deleting
  the rule closes #3.
- #44 (a bearer that fails verification is served as anonymous, 404 not 401) is still open. It fails
  closed.
- Root tree unchanged: 1 high `@grpc/grpc-js` GHSA-m9gg-hp2v-232j, 1 low (dev-only per earlier sweeps).
- The GitHub repo now answers as **`service-compris`** in search results. The scoreboard link
  `tosijs-platform` still resolves (redirect). A separate `loewald-dot-com` repo with 2 old open items
  also exists.
- The tracked `functions/.env.*` files hold config names only.

### N3. lukko: 3 critical / 22 high, eighteenth consecutive week

- Unchanged. HEAD `94d25be` (2026-03-04), `private: true`. All advisories come via `tjs-lang ^0.3.0`
  (protobufjs, undici, websocket-driver, @grpc/grpc-js). Fix: `bun add tjs-lang@^0.14.16` (#2).

### N4. Publish integrity

| Repo | package.json | remote tag | npm `latest` | State |
| --- | --- | --- | --- | --- |
| `tosijs` | 1.12.0 | v1.12.0 | 1.12.0 | ✅ |
| `tosijs-ui` | **1.22.6** | v1.22.6 | 1.22.5 | ⚠️ §M2 (likely in flight) |
| `tjs-lang` | **0.14.17** | v0.14.17 | 0.14.16 | ⚠️ §N1 (bookkeeping; security content) |
| `tosijs-schema` / `tosijs-encrypt` / `tosijs-3d` / `tosijs-product` | 1.17.0 / 2.2.0 / 0.15.0 / 0.9.0 | match | match | ✅ (last two were ⚠️ last week) |
| `service-compris` / `tosijs-floorplan` / `react-tosijs` / `ngx-tosijs` / `tosijs-styled-editor` / `tosijs-kilpi` | 0.8.2 / 0.7.0 / 1.2.1 / 0.9.1 / 0.7.0 / 1.0.1 | match | match | ✅ |
| `haltija` | 1.14.0-beta.1 | v1.14.0-beta.1 | 1.13.4 (`beta` 1.14.0-beta.1) | ✅ beta line |
| `tosijs-timezone-picker` | 0.6.0 | **none** | 0.6.0 | ⚠️ zero tags on the remote (bookkeeping) |
| `wobbly` (`wobbly-js`) | 0.6.0 | v0.6.0 | **0.1.0** | ⚠️ 0.2.0–0.6.0 tagged, never published (bookkeeping) |

- Reverse direction: every version published this week (tosijs 1.12.0; tosijs-ui 1.22.1–1.22.5;
  tjs-lang 0.14.15, 0.14.16, 0.15.0-rc.1; tosijs-encrypt 2.2.0; tosijs-3d 0.15.0; tosijs-product
  0.9.0; tosijs-schema 1.17.0) has its tag on the remote.
- Stale dist-tags, unchanged: `tosijs` `beta` 1.7.0-beta.2 / `rc` 1.8.0-rc.3; `haltija` `rc`
  1.12.0-rc.5; `service-compris` `beta` 0.2.0-beta.2; `tosijs-ui` `beta` 1.17.0-beta.5.

### N5. Dependency advisories: all in dev/test trees, apart from §M1

- **Improved:** `tosijs`, `tjs-lang` root and `tjs-lang/functions` are at audit 0. `tosijs-product`
  is down to 1 moderate (`semver`); its `cross-spawn` critical and `ws` highs are gone.
- **New this week (dev/test only):**
  - `tosijs-editor`: 4 high `ws` (GHSA-25qv-j4h4-x525, -w7p6-25gg-jppr, -rx28-c24h-x234,
    -8862-65x6-997w), via dev `happy-dom`. The only runtime dependency is `tosijs-kilpi`.
  - `tosijs-3d` and `tosijs-ui`: 3 moderate + 2 low `minimatch` 11.0.10 advisories
    (GHSA-x3pc-7mcg-p4r2, -p9q2-3w37-w9wr, -69rp-mmxg-f33g), via dev eslint 10.
- Unchanged: `ws` + `happy-dom` highs (test-only) in kilpi, ngx-tosijs and tosijs-timezone-picker
  (7 high / 1 moderate each). `react-tosijs`: 1 critical / 23 high / 6 moderate (eslint-8 tree and
  test deps, #4; last week 18 high). `ngx-tosijs`: 3 Angular moderates. `semver`
  GHSA-rfgr-cjwv-66j6 (moderate) in tosijs-ui and tosijs-product.
- **Audit 0:** tosijs, tjs-lang, tosijs-schema, tosijs-encrypt, tosijs-floorplan, wobbly, haltija,
  `haltija/apps/{desktop,mcp}`, `tjs-lang/{functions,editors/vscode,core}`,
  `tosijs-platform/create-script`.

### N6. Secrets: clean

- Grepped every tracked file in 17 repos and all 16 tarballs for `AIza`, `sk-`, `ghp_`,
  `github_pat_`, `AKIA`, `xox*`, `pk.eyJ` / `sk.eyJ`, `-----BEGIN … PRIVATE KEY`, and the base64
  forms `cGsuZXlK` / `c2suZXlK`.
- **No `sk.` Mapbox secret, cloud key, PAT or Slack token anywhere.** All 51 full-length Mapbox `pk.`
  tokens, plain or base64-decoded, hash to the one accepted tosijs-ui demo token. One is a new
  location: `tosijs-product/src/tosi-scroll-map.ts`. It sits inside the file's doc-comment demo
  markup (`<tosi-map token=…>` in the doc-system example), not runtime code, and it is not in the
  published `dist/`. It stays in the accepted class.
- Known false positives: `sk-` in sourcemap URL anchors, tjs-lang prose and a tosijs review label;
  `-----BEGIN` as prose in a tosijs-3d review; the Firebase web `apiKey` in `tjs-lang/demo/src/`
  (public-class, demo-only). `tosijs/.env.example` holds placeholders.
- No tarball ships `reviews/`, `journal/`, `proposals/`, `.env*`, `.npmrc` or key files.

### N7. Issues: 161 open across the 17 repos (158 last week)

- tosijs-ui 70, service-compris 30, tosijs-3d 16, tosijs 15, haltija 10, tjs-lang 7, react-tosijs 3;
  2 each for ngx-tosijs, tosijs-timezone-picker, kilpi, lukko; tosijs-schema 1, wobbly 1;
  tosijs-floorplan, tosijs-encrypt, tosijs-product, tosijs-editor 0.
- **Opened in the last 14 days:** haltija #56 (12-29, `hj hover`), tosijs-ui PR #286 (12-30,
  dependabot dev bump). Neither is security-related.
- **Non-owner:** tosijs-ui PR #277 (`laotoutou`, 12-12) is still the only open human non-owner item.
  It doesn't change the calibration, because tosijs-ui is already graded as having consumers.
- Security-relevant, still open with no comments: tosijs
  [#55](https://github.com/tonioloewald/tosijs/issues/55) (props-bag → innerHTML, 60 days) and
  [#43](https://github.com/tonioloewald/tosijs/issues/43) (unknown prop assigned as property,
  111 days). tosijs 1.12.0 did not close either, and both are on a package with real consumers.
  Also kilpi #2 (custom elements pass the denylist, 101 days, load-bearing for `<tosi-md sanitize>`),
  service-compris #3 and #44, and lukko #2.

### N8. Scoreboard: 5 fact cells stale. Not edited, because this run may only commit the report

`bun tools/scoreboard.ts --check` reports:

- tosijs-ui → ⚠️ npm 1.22.5 · pkg/tag 1.22.6
- tosijs-encrypt → 2.2.0
- tjs-lang → ⚠️ npm 0.14.16 · pkg/tag 0.14.17
- tosijs-product → 0.9.0, all agree
- tosijs-3d-ensemble → ⚠️ `package.json` 0.11.0 vs npm/tag 0.10.0

Run `bun tools/scoreboard.ts` to write them. The tjs-lang Activity cell still leads with 0.14.7;
it should lead with 0.14.15–0.14.17 and §N1. Task board, `kith-email` and `tosijs-virta` were
unreachable.

---

## Practices budget

```
practices/: 10298 lines; budget 10301 (3 to spare)
  review.md: 2195 lines; budget 2195
  releasing.md: 1476 lines; budget 1476
  testing.md: 1422 lines; budget 1422
  any other file may grow to 1000 lines within the total
lowered: total 10301 -> 10298
```

No OVER lines. `--lower` lowered the total budget to 10298.
`tools/practices-budget.json` is committed with this report.
