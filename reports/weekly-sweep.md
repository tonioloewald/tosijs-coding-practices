# Weekly security & health sweep — 2026-12-11 (UTC)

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
(the per-repo public issues API is refused in this session; `lukko` needed `add_repo` to
clone); `bun tools/scoreboard.ts`. All 23 installs exited 0.

**UNCHECKED:**

- **The Electron inside haltija's notarized desktop download**: not read from the binary;
  GitHub releases unreachable from this session (sixth week).
- **Task board (virta)** unreachable, so board-side status of the findings below is unknown.
- **Whether Nonono / Snowfox load tosijs-ui via the IIFE/CDN build** (§M1): private
  consumers, invisible from here.
- **Dev-vs-shipped classification of the tosijs-platform root `@grpc/grpc-js` high**: carried
  from earlier sweeps (dev-only), not re-derived.

---

## MAJOR findings

### M1. tosijs-ui (real consumers): the IIFE still bundles tosijs 1.10.13 — four releases after tosijs 1.11.0 (second week)

- `tosijs-ui@1.20.7` `dist/iife.js` (the CDN `<script>` build) embeds tosijs **1.10.13**
  (version string in the bundle). Cause unchanged: `devDependencies.tosijs` is pinned `1.10.13`
  on `main`.
- tosijs **1.11.0** shipped 12-05 16:25 UTC; tosijs-ui then published **1.20.4, 1.20.5, 1.20.6
  and 1.20.7** (12-06 → 12-08) without moving the pin.
- What a CDN consumer misses, from tosijs's own `### Security` sections: 1.11.0 stops
  `describe()` printing the typed value of a password field nested in a light-DOM component —
  the named example is **tosijs-ui's own `<tosi-field type="password">`** (affected: 1.10.15 and
  earlier). tosijs calls it a precaution with no advisory, since the agent surface is now
  scoped as "a user interface, not a security layer". If you accept that framing for the
  IIFE audience, downgrade this to bookkeeping; it is listed as MAJOR because it is a
  password-copy fix for a tosijs-ui component, absent from the one tosijs-ui build whose
  consumers cannot upgrade tosijs themselves.
- ESM consumers resolve tosijs as a peer (`^1.10.9`), so they get 1.11.0 normally; the floor
  still admits 1.10.9–1.10.15.

**Recommended action:** bump the dev pin to `1.11.0` and publish a patch. Make the IIFE build
fail when its bundled tosijs is older than tosijs `latest`, so this stops depending on
someone remembering — it has now missed a release twice.

### ✅ Resolved since last week: tosijs (last week's M1)

- tosijs **1.10.15** and **1.11.0** published 12-05, both tagged. #32 / #52 were closed as out
  of scope (the agent surface is documented as not a security layer: `SECURITY.md` § Scope,
  `DECISIONS.md`); #41 closed too.
- Deprecations: `1.8.0`–`1.10.10` still say "Upgrade to 1.10.11"; `1.10.11`+ carry none. Under
  the new scope no advisory covers 1.10.11+, so no string now points at an advisory-affected
  version. If you want users moved off the pre-1.11 agent-surface semantics, a deprecation
  naming 1.11.0 is the lever; not required.

---

## Notable, non-major

### N1. tjs-lang: three advisories fixed and published; one deprecation gap

- 0.14.5 (12-07): GHSA-29ff-q2v6-qmvf (batteries-store cross-agent leak, high) +
  GHSA-fg58-f272-54w8 (VM budgets). 0.14.6 (12-09): GHSA-5rw7-g889-5jj4 (schema checks sampled
  long lists; **"Affected: every version before 0.14.6"**). All published, all tagged.
- ⚠️ **`0.14.5` is affected by GHSA-5rw7 and carries no deprecation.** `≤0.14.4`'s strings
  say "Upgrade to 0.14.5 or later". Per releasing.md, a deprecation that admits a vulnerable
  target is wrong at any audience size, and fixing it costs minutes: deprecate `0.14.5` and
  re-point the older strings at `0.14.6`.
- tosijs-ui's optional peer `tjs-lang ^0.13.1 || ^0.14.0-rc.5` admits every affected version;
  raise the floor at the next minor.

### N2. tosijs-platform / service-compris (in production)

- `storage.rules` `/users/{userId}/**` still `allow read: if true`;
  [#3](https://github.com/tonioloewald/tosijs-platform/issues/3) open **110 days**, unchanged.
- **New #44** (12-06): a bearer that fails verification is served as anonymous (404, not 401).
  It fails closed — nothing becomes readable — but one consumer replicated stale data for 8
  days unnoticed. Correctness/operability, not exposure.
- `functions/` still has no tracked lockfile; a fresh resolve now gives **36 moderate** (was
  28), 0 high. Root tree: 1 high `@grpc/grpc-js` GHSA-m9gg-hp2v-232j, 1 low (unchanged).
- New tracked `functions/.env.shared-test`: `HOST_*` placement config only. Nothing
  secret-shaped (nor in `.env.sandbox` / `.env.liquid-force-425209-g2`).
- 0.5.0 → 0.8.2 published this week (7 releases), every one tagged.

### N3. lukko: 3 critical / 22 high, fifteenth consecutive week

- Up from 3 / 20: new `undici` / `websocket-driver` advisories against the **same** subtree,
  all via `tjs-lang ^0.3.0`. HEAD `94d25be` (2026-03-04), `private: true`. Fix:
  `bun add tjs-lang@^0.14.6` (#2).

### N4. Publish integrity

| Repo | package.json | remote tag | npm | State |
| --- | --- | --- | --- | --- |
| `tosijs` | 1.11.0 | v1.11.0 | 1.11.0 | ✅ newly consistent |
| `tosijs-ui` | 1.20.7 | v1.20.7 | 1.20.7 | ✅ (bundle: §M1) |
| `tjs-lang` / `tosijs-3d` / `tosijs-encrypt` | 0.14.6 / 0.14.2 / 2.1.0 | match | match | ✅ |
| `tosijs-platform` (`service-compris`) | 0.8.2 | v0.8.2 | 0.8.2 | ✅ |
| `tosijs-schema` / `tosijs-floorplan` / `react-tosijs` / `ngx-tosijs` | 1.14.0 / 0.7.0 / 1.2.1 / 0.9.1 | match | match | ✅ |
| `tosijs-product` / `tosijs-editor` / `kilpi` / `haltija` | 0.8.0 / 0.7.0 / 1.0.1 / 1.13.2 | match | match | ✅ |
| `tosijs-timezone-picker` | 0.6.0 | **none** | 0.6.0 | ⚠️ zero tags on remote (bookkeeping) |
| `wobbly` (`wobbly-js`) | 0.6.0 | v0.6.0 | **0.1.0** | ⚠️ 0.2.0–0.6.0 tagged, never published (bookkeeping) |

- Reverse direction: every version published since 11-27 (tosijs ×4, tosijs-ui ×8, tjs-lang
  ×6, tosijs-3d ×5, tosijs-encrypt ×3, service-compris ×7) has its tag on the remote.
- Stale dist-tags, unchanged: `tosijs` `beta` 1.7.0-beta.2 / `rc` 1.8.0-rc.3; `haltija` `rc`
  1.12.0-rc.5 / `beta` 1.13.0-beta.5; `service-compris` `beta` 0.2.0-beta.2; `tosijs-ui` `beta`
  1.17.0-beta.5; `tjs-lang` `rc` 0.14.0-rc.10.
- Measured-zero packages bundling old tosijs: `tosijs-product@0.8.0` and
  `tosijs-styled-editor@0.7.0` `dist/` still inline tosijs **1.10.1**.

### N5. Dependency advisories — all in dev/test trees, essentially unchanged

- `cross-spawn` GHSA-ghv9-86vm-4v8m (critical) + 2 high: haltija (dev MCP SDK; published
  `haltija` doesn't ship it), tosijs-product, react-tosijs (eslint tooling).
- `ws` GHSA-37g9-w4hg-h9qr (high) + happy-dom GHSA-834v-8h66-3h79 / GHSA-c8p4-j97h-3vg8 (high):
  test-only in kilpi, ngx-tosijs, tosijs-timezone-picker, react-tosijs (ws also tosijs-product).
- `react-tosijs`: 1 critical / 18 high / 7 moderate (eslint-8 tree, #4). `tosijs-schema`:
  `zod` GHSA-mrhx-c7xc-m3w5 (high, bench-only). `ngx-tosijs`: 4 Angular moderates.
- New, low/moderate: tosijs `minimatch` GHSA-3924-r96c-gp9w (low, dev); `tjs-lang/functions`
  `protobufjs` GHSA-vr58-973w-rrxh / GHSA-85hq-9rm8-3w8q (moderate, transitive; was clean).
  `tjs-lang` root: minimatch, glob, fast-xml-parser (moderate/low, unchanged).
- **Audit 0:** tosijs-ui, tosijs-3d, tosijs-editor, tosijs-encrypt, tosijs-floorplan, wobbly,
  `haltija/apps/{desktop,mcp}`, `tjs-lang/editors/vscode`, `tosijs-platform/create-script`.
- One lockfile refresh per repo clears most of this (`ws` 8.23.x, `cross-spawn` 7.1.1+).

### N6. Secrets: clean

- Grepped every tracked file in 17 repos and all 16 tarballs for `AIza`, `sk-`, `ghp_`,
  `github_pat_`, `AKIA`, `xox*`, `pk.eyJ` / `sk.eyJ`, `-----BEGIN … PRIVATE KEY`, and base64
  `cGsuZXlK` / `c2suZXlK`.
- **No `sk.` Mapbox secret, cloud key, PAT or Slack token anywhere.** Every full Mapbox `pk.`
  token (plain and base64-decoded) hashes to the single accepted tosijs-ui demo token; the
  only other `pk.` match is a 26-char truncated mention in a tosijs-product review, not a
  token. tosijs-product's `src/tosi-scroll-map.ts` hit is inside a doc-demo block
  (`class="doc-demo"`), so the class is unchanged.
- Known false positives: `sk-` in sourcemap anchors / tjs-lang prose / a tosijs review label;
  `-----BEGIN` as prose in a tosijs-3d review; Firebase web `apiKey` in `tjs-lang/demo/src/`
  (public-class, demo-only). `tosijs/.env.example` holds host/URL/port placeholders only.
- No tarball ships `reviews/`, `journal/`, `proposals/`, `.env*`, `.npmrc` or keys.

### N7. Issues: 161 open across the 17 repos (162 last week)

- tosijs-ui 71, tosijs-platform 30, tosijs-3d 15, tosijs 15 (was 18), haltija 9, tjs-lang 7,
  react-tosijs 3; 2 each for tosijs-schema, ngx-tosijs, tosijs-timezone-picker, kilpi, lukko;
  wobbly 1; **tosijs-encrypt 0** (was 1).
- ✅ **Closed since last sweep:** tosijs #32, #52 (out of scope), #41; tosijs-encrypt #1.
- **Opened in the last 14 days:** tosijs-platform #44 (§N2) and #39–#43 (roadmap);
  ngx-tosijs #2 + tosijs-timezone-picker #3 (relicense to Apache-2.0); tosijs-ui #271.
- **Non-owner:** tosijs-schema #13 (`trackoor`, 11-16), 0 comments after 25 days — looks like
  an automated sweep; measured-zero calibration stands.
- Security-relevant, still open: tosijs [#55](https://github.com/tonioloewald/tosijs/issues/55)
  (props-bag → innerHTML, 39 days) and [#43](https://github.com/tonioloewald/tosijs/issues/43)
  (unknown prop assigned as property, 90 days) — both on the package with real consumers;
  kilpi #2 (custom elements pass the denylist, 80 days, load-bearing for
  `<tosi-md sanitize>`); tosijs-platform #3; lukko #2.

### N8. Scoreboard refreshed with this report

`bun tools/scoreboard.ts` rewrote 6 fact cells: tosijs 1.11.0, tosijs-ui 1.20.7, tosijs-encrypt
2.1.0, tjs-lang 0.14.6, tosijs-3d 0.14.2, service-compris 0.8.2, and advanced "As of" on rows it
verified. Hand edits: the tjs-lang Activity cell now leads with the 0.14.5/0.14.6 advisories
and the 0.14.5 deprecation gap; lukko's cell now reads 3 critical / 22 high. Task board,
`kith-email` and `tosijs-virta` unreachable and left alone.
