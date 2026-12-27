#!/usr/bin/env bun
/**
 * release-doctor — Tier 0 of the review structure (reviews/2026-09-practices-audit.md, D2).
 *
 * The mechanical release gate: every check here corresponds to a blocker class that a
 * model-driven review historically caught at model prices (~20% of all blockers ever found).
 * Run from a project root before tagging, and any time you want the truth:
 *
 *   bun /path/to/tosijs-coding-practices/tools/release-doctor.ts
 *
 * Honesty rules (dependencies.md §1): a check that cannot run reports SKIP with a reason —
 * never a pass it didn't earn, and never a FAIL it didn't earn either. The second half
 * matters as much as the first: a gate that cries wolf gets muted, and a muted gate is
 * worse than no gate. An UNMET PRECONDITION (a lane whose runtime is too old, a binary
 * that is not installed) is not a finding about the code — it is the check declining to
 * run, and it must say so. Exit 1 on any FAIL.
 */

import { $ } from 'bun'
import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { gzipSync } from 'zlib'
import { parseArgs } from './args.ts'
import { parseRecord } from './review-cycle.ts'
import { verifyAttestation } from './attest.ts'
import {
  addedLines,
  classifySurface,
  dependencyTrees,
  exemptionState,
  importClosure,
  parseAudit,
  primitiveHits,
  scanSecrets,
  surfaceTouched,
  workflowHygiene,
  type Exemption,
} from './security-surface.ts'
import { copyState, templateVersions } from './template-copy.ts'

// Before anything runs: it takes no arguments, and it used to ignore them, so a reviewer's
// `--help` ran every lane and the build over a live dev server (tosijs-3d, #5958).
parseArgs(process.argv.slice(2), {}, 'release-doctor.ts (no arguments; run it from a project root. It runs the tests and the build)')

// Where review reports live: the root reviews/ (the default), or docs/reviews/ where docs/ is
// source rather than a generated site (tjs-lang). Every check that reads reports uses this one
// list: freshness read only the first while verdicts read both (tjs-lang #4645).
const REVIEW_DIRS = ['reviews', join('docs', 'reviews')]

/** The body of the CHANGELOG section headed `## [version]` (or `## version`), if there is one. */
function changelogSection(cl: string, version: string): string | undefined {
  const start = cl.search(new RegExp(`^##\\s*\\[?${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]?(\\s|$)`, 'm'))
  if (start < 0) return undefined
  const rest = cl.slice(start + 3)
  const end = rest.search(/^##\s/m)
  return end >= 0 ? rest.slice(0, end) : rest
}

/**
 * A patch whose entries say code that used to pass now fails, with no Breaking marker
 * (releasing.md: the owner may choose a patch, and then the release says so and why).
 */
function unmarkedBreakInPatch(version: string, section: string): boolean {
  if (!/^\d+\.\d+\.[1-9]\d*$/.test(version)) return false
  const fails = /\b(now (fails|throws|refuses|rejects|errors)|(is|are) (now )?refused|no longer (accepted|allowed|passes|works))\b/i
  return fails.test(section) && !/breaking|\[break\]/i.test(section)
}

type Result = { name: string; status: 'PASS' | 'FAIL' | 'WARN' | 'SKIP' | 'INFO'; detail: string }
const results: Result[] = []
const add = (name: string, status: Result['status'], detail = '') =>
  results.push({ name, status, detail })

const pkgPath = join(process.cwd(), 'package.json')
if (!existsSync(pkgPath)) {
  console.error('release-doctor: no package.json here — run from a project root')
  process.exit(2)
}
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
const version: string = pkg.version ?? ''
const isPrivate = pkg.private === true
const scripts: Record<string, string> = pkg.scripts ?? {}

async function run(cmd: string[]): Promise<{ ok: boolean; out: string }> {
  const r = await runSplit(cmd)
  return { ok: r.ok, out: r.stdout + r.stderr }
}

/**
 * The gzipped size delta of the shipped scripts and styles since the last `v*` tag, read
 * from the build output that tag committed. `undefined` when there is no tag or the tag
 * holds no dist/ scripts, and then the caller falls back to a recorded dist-sizes.json.
 * Both sides go through the same zlib, so the delta is exact even where another gzip would
 * give different absolute sizes.
 */
async function sizeDeltaSinceLastTag(): Promise<string | undefined> {
  const tag = (await runSplit(['git', 'describe', '--tags', '--abbrev=0', '--match', 'v*'])).stdout.trim()
  if (tag === '') return undefined
  const listed = await runSplit(['git', 'ls-tree', '-r', '--name-only', tag, '--', 'dist'])
  if (!listed.ok) return undefined
  const files = listed.stdout
    .split('\n')
    .filter((f) => /\.(m?js|cjs|css)$/.test(f) && existsSync(join(process.cwd(), f)))
  if (files.length === 0) return undefined
  const signed = (n: number) => `${n >= 0 ? '+' : ''}${n}`
  let was = 0
  let now = 0
  const changed: string[] = []
  for (const file of files) {
    const before = Bun.spawnSync(['git', 'show', `${tag}:${file}`], { stdout: 'pipe', stderr: 'pipe' })
    if (before.exitCode !== 0) continue
    const a = gzipSync(before.stdout).length
    const b = gzipSync(readFileSync(join(process.cwd(), file))).length
    was += a
    now += b
    if (a !== b) changed.push(`${file}: ${a} → ${b} (${signed(b - a)})`)
  }
  return (
    `derived from ${tag}'s committed dist/ (${files.length} files): ${was} → ${now} bytes gz (${signed(now - was)})` +
    (changed.length > 0 ? `\n${changed.join('\n')}` : '')
  )
}

/**
 * stdout and stderr SEPARATELY — for any command whose stdout is machine-readable.
 *
 * `run()` concatenates the two, which is fine for grepping and wrong for parsing: a package
 * with a `prepare` script prints `> pkg@x prepare …` to STDERR during `npm pack`, which then
 * lands AFTER the JSON and makes `JSON.parse` throw. The packaged-exports block caught that
 * and reported SKIP — hiding four checks at once (exports resolve, relative specifiers
 * resolve, imports declared, bins packed) on every repo with a `prepare` script. Found on
 * tjs-lang 0.14.0-rc.0, 2026-09-24.
 */
/**
 * Every DIST-TAG's version, not just `latest`. `npm view <pkg> version` answers with `latest`
 * only, and a prerelease on `rc`/`next`/`beta` never becomes `latest` — so a check built on it is
 * blind to every prerelease. Found in tjs-lang at 0.14.0-rc.0: its own prepublish-check called a
 * published rc "unclaimed" and "previous release tagged" while the rc sat untagged. `null` means
 * the registry could not be read — unknown, never empty.
 */
async function distTags(name: string): Promise<Record<string, string> | null> {
  const r = await runSplit(['npm', 'view', '--prefer-online', name, 'dist-tags', '--json'])
  if (!r.ok) return null
  try {
    const t = JSON.parse(r.stdout)
    return t && typeof t === 'object' && Object.keys(t).length ? t : null
  } catch {
    return null
  }
}

async function runSplit(
  cmd: string[]
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' })
    const stdout = await new Response(proc.stdout).text()
    const stderr = await new Response(proc.stderr).text()
    const code = await proc.exited
    return { ok: code === 0, stdout, stderr }
  } catch (e) {
    return { ok: false, stdout: '', stderr: String(e) }
  }
}

/**
 * Did this lane FAIL, or was it unable to RUN?
 *
 * Reported by tosijs on release-doctor's first outing elsewhere: its
 * `test:browser` lane exited non-zero with "You are running Node.js 14.17.3.
 * Playwright requires Node.js 20 or higher." That is an unmet precondition, not
 * a defect in the project — and reporting it as FAIL is exactly the
 * cry-wolf that teaches people to skim past this output.
 *
 * Deliberately NARROW: these patterns are tools stating their own preconditions
 * in the imperative. Anything ambiguous stays a FAIL, because swallowing a real
 * failure is the worse error of the two.
 */
const CANNOT_RUN = [
  /requires Node\.js \d+(\.\d+)* or higher/i,
  /command not found/i,
  /is not recognized as an internal or external command/i,
  /Executable doesn't exist at .*(playwright|ms-playwright)/i,
  /Please (install|run) .*(playwright install|browsers)/i,
]
const cannotRun = (out: string): string | undefined => {
  for (const re of CANNOT_RUN) {
    const m = out.match(re)
    if (m) {
      const line = out.split('\n').find((l) => re.test(l))?.trim() ?? m[0]
      return line.slice(0, 160)
    }
  }
  return undefined
}

// 1. Working tree state (context, not a gate)
{
  const { out } = await run(['git', 'status', '--porcelain'])
  if (out.trim()) add('clean tree', 'WARN', `${out.trim().split('\n').length} uncommitted paths`)
  else add('clean tree', 'PASS')
}

/**
 * The failure detail for a test lane: the NAMES of the failing tests, then the summary tail.
 *
 * It used to be the last 8 lines only — the pass/fail counts — and bun prints `(fail) <name>`
 * lines far above that. So a lane could report FAIL with no way to tell WHICH test: tjs-lang's
 * 0.14.0 Tier 0 showed `test:dogfood — 1 fail` and the name was simply gone; the failure never
 * reproduced, and without the name it could not even be looked up. Keep up to 10 names.
 */
function laneFailureDetail(out: string): string {
  const lines = out.split('\n')
  /*
   * bun's `(fail)` lines AND Playwright's. Without the second pattern a browser lane fell back
   * to the TAIL, and `run()` appends stderr after stdout — so the tail was the dev server's
   * stderr warnings, never the `✘` line or the `N failed` summary. tosijs-3d-ensemble's 0.4.0
   * Tier 0 reported `test:scene` FAIL with a WebServer warning as its whole explanation, and
   * three reruns passed, so the one failure could never be named.
   */
  const failed = lines
    .filter((l) => /^\(fail\)/.test(l.trim()) || /✘|^\s*\d+\) \[[\w-]+\] ›|^\s*\d+ (failed|flaky)\b/.test(l))
    .slice(0, 10)
  const tail = lines.slice(-8).join('\n')
  return failed.length ? `${failed.join('\n')}\n${tail}` : tail
}

// 2. Tests — name every lane you can find, run each (releasing.md step 3: the build does NOT run them)
{
  const lanes = Object.keys(scripts).filter((s) => s === 'test' || s.startsWith('test:'))
  if (lanes.length === 0) {
    const hasTests = existsSync(join(process.cwd(), 'src')) &&
      readdirSync(join(process.cwd(), 'src')).some((f) => f.includes('.test.'))
    if (hasTests) {
      const r = await run(['bun', 'test'])
      add('tests (bun test)', r.ok ? 'PASS' : 'FAIL', r.ok ? '' : laneFailureDetail(r.out))
    } else add('tests', 'SKIP', 'no test script and no *.test.* under src/ — if this project verifies by demo, that is the intended workflow (testing.md)')
  } else {
    /*
     * ADVISORY lanes, declared by the repo with a reason:
     *   package.json → "releaseDoctor": { "advisoryLanes": { "test:grok": "<why it never blocks>" } }
     * An advisory lane still RUNS and its result is still shown — a failure becomes WARN, not
     * FAIL. Some lanes measure something that is not the code: tjs-lang's `test:grok` samples a
     * small live model's success rate, a documented "never blocks a release" lane, and failing
     * Tier 0 on a model's bad day teaches people to stop reading Tier 0. A declaration without a
     * reason is itself a FAIL: an unexplained exemption is a silent hole.
     */
    const advisory: Record<string, unknown> = pkg.releaseDoctor?.advisoryLanes ?? {}
    /*
     * ATTESTED lanes (tools/attest.ts): suites CI cannot run, e.g. tjs-lang's live-LLM tests.
     *   package.json → "releaseDoctor": { "attestedLanes": ["test:llm"] }
     * A valid release-attestation.json for exactly this tree stands in for running them. Without
     * one, the lane RUNS as usual — so in CI an unattested heavy lane fails rather than passing
     * silently.
     */
    const attestedList: string[] = Array.isArray(pkg.releaseDoctor?.attestedLanes) ? pkg.releaseDoctor.attestedLanes : []
    const attestedOk = attestedList.length
      ? await verifyAttestation(process.cwd(), attestedList)
      : { error: 'none declared' }
    for (const lane of lanes) {
      if (attestedList.includes(lane) && !attestedOk.error) {
        add(`tests (${lane})`, 'PASS', 'attested — release-attestation.json verifies for this tree')
        continue
      }
      const isAdvisory = Object.prototype.hasOwnProperty.call(advisory, lane)
      const reason = isAdvisory ? String(advisory[lane] ?? '').trim() : ''
      if (isAdvisory && !reason) {
        add(`tests (${lane})`, 'FAIL', 'declared advisory with no reason — give one in releaseDoctor.advisoryLanes')
        continue
      }
      const r = await run(['bun', 'run', lane])
      const blocked = r.ok ? undefined : cannotRun(r.out)
      // An ATTESTED lane exists because CI can't run it. With no valid attestation, "could not
      // run" means it was never verified anywhere, so it FAILs instead of SKIPping: a SKIP exits
      // 0, and an unattested publish passed that way (practices #1751).
      if (blocked && attestedList.includes(lane)) {
        add(`tests (${lane})`, 'FAIL', `attested lane with no valid release-attestation.json (${attestedOk.error}), and it could not run here: ${blocked}`)
        continue
      }
      if (blocked) {
        add(`tests (${lane})`, 'SKIP', `could not run: ${blocked}`)
        continue
      }
      if (!r.ok && isAdvisory) {
        add(`tests (${lane})`, 'WARN', `ADVISORY lane failed (${reason}):\n${laneFailureDetail(r.out)}`)
        continue
      }
      add(`tests (${lane})`, r.ok ? 'PASS' : 'FAIL', r.ok ? (isAdvisory ? 'advisory' : '') : laneFailureDetail(r.out))
    }
  }
}

// 3. Typecheck
{
  if (scripts.typecheck) {
    const r = await run(['bun', 'run', 'typecheck'])
    add('typecheck', r.ok ? 'PASS' : 'FAIL', r.ok ? '' : r.out.split('\n').slice(-8).join('\n'))
  } else add('typecheck', 'SKIP', 'no typecheck script')
}

/**
 * The full build is not always called `build`.
 *
 * tjs-lang calls its `make`, deliberately: `bun build` is a Bun BUILTIN (the bundler), so a
 * `build` script means `bun build` silently runs the builtin while `bun run build` runs the
 * script, and the two drift. Ordered, so a repo with both still gets `build`.
 *
 * Defined ONCE, because it was defined twice: check 4 knew about `make` and the
 * artifact-freshness check below read `scripts.build` directly, so it reported
 * `no build script` forever in exactly the repo that had renamed it.
 *
 * That cost a security-vulnerable publish. tjs-lang 0.13.7 shipped a sandbox-escape fix in
 * `src/` and a `dist/` built 35 minutes earlier; Bun resolves that package to `src/` and Node
 * to `dist/`, so every Node consumer got the vulnerable build. Artifact freshness is the check
 * for precisely that, and it had never run there. A SKIP that can never become a PASS is worse
 * than a missing check — it reads as coverage, and this tool's own summary line ("skips are
 * NOT passes") is aimed at a reader who will believe it anyway.
 */
// A repo whose PACKAGE is not its main build declares it (`releaseDoctor.build`):
// tosijs-platform's `build` is a site bundle needing a gitignored config, and its package is
// `build:lib`. Declared wins; a declaration naming no script is a FAIL below, never a guess.
const declaredBuild: string | undefined = pkg.releaseDoctor?.build
const buildScript = declaredBuild
  ? declaredBuild
  : scripts.build
    ? 'build'
    : scripts.make
      ? 'make'
      : scripts['build:all']
        ? 'build:all'
        : null

// 4. Build (build or make — never assume it ran tests)
{
  if (declaredBuild && !scripts[declaredBuild]) {
    add(`build (${declaredBuild})`, 'FAIL', `releaseDoctor.build names "${declaredBuild}", which is not a script`)
  } else if (buildScript) {
    const r = await run(['bun', 'run', buildScript])
    add(`build (${buildScript})`, r.ok ? 'PASS' : 'FAIL', r.ok ? '' : r.out.split('\n').slice(-6).join('\n'))
  } else add('build', 'SKIP', 'no build/make script')
}

// 5. CHANGELOG has an entry for the current version, and isn't badly stale
{
  const clPath = join(process.cwd(), 'CHANGELOG.md')
  if (!existsSync(clPath)) add('changelog', 'FAIL', 'no CHANGELOG.md — every product ships one (development.md)')
  else {
    const cl = readFileSync(clPath, 'utf8')
    /*
     * A HEADING, anchored at line start — not a substring of the whole file.
     *
     * `cl.includes(version)` is defeated by the changelog's own prose. Measured
     * in tosijs-styled-editor 0.7.0: the notes still sat under
     * `## [Unreleased]` while four lines of body text elsewhere said "0.7.0"
     * ("removed in 0.7.0", "0.7.0 finishes it"), so a bump that forgot the
     * rename would have passed this gate and published a release whose
     * changelog index showed its PREDECESSOR as the newest entry. Forward
     * references are normal in a changelog; they are not an entry.
     *
     * Keep-a-changelog's shape is `## [1.2.3] - 2026-01-01`, and the bare
     * `## 1.2.3` form is common enough to accept.
     */
    const heading = new RegExp(
      `^##\\s*\\[?${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]?(\\s|$)`,
      'm'
    )
    if (version && heading.test(cl)) add(`changelog entry for ${version}`, 'PASS')
    else
      add(
        `changelog entry for ${version}`,
        'FAIL',
        `no "## [${version}]" heading — a mention in prose is a forward reference, not an entry`
      )
    /*
     * …AND THE LAST RELEASE'S HEADING MUST SURVIVE.
     *
     * service-compris 0.8.2's first draft replaced `## 0.8.1` with `## Unreleased`
     * instead of adding a heading above it, then renamed that to `## 0.8.2`. Every
     * check here passed: 0.8.2's entry existed, and changelogSection('0.8.2') ran
     * on into 0.8.1's body, whose own "Breaking" note satisfied the patch check
     * below. The site published 0.8.1's changes as 0.8.2's (0.8.2 review B1). So
     * the newest stable tag older than this version must still have its heading.
     */
    if (version) {
      const { out: tagsOut } = await run(['git', 'tag', '--list', 'v*'])
      const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number)
      const older = (a: string, b: string) => {
        const [pa, pb] = [parts(a), parts(b)]
        for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] < pb[i]
        return false
      }
      const previous = tagsOut
        .trim()
        .split('\n')
        .map((t) => t.slice(1))
        .filter((v) => /^\d+\.\d+\.\d+$/.test(v) && older(v, version))
        .sort((a, b) => (older(a, b) ? 1 : -1))[0]
      if (previous) {
        const kept = new RegExp(`^##\\s*\\[?${previous.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]?(\\s|$)`, 'm')
        /*
         * A CHANGELOG that is an index, with one page per version
         * (`changelog/v<version>.md`, as tosijs-3d keeps it), names only the
         * latest release; there the last release's entry survives as its page.
         */
        const page = join(process.cwd(), 'changelog', `v${previous}.md`)
        if (kept.test(cl)) add(`changelog keeps ${previous}'s entry`, 'PASS')
        else if (existsSync(page)) add(`changelog keeps ${previous}'s entry`, 'PASS', `its own page, changelog/v${previous}.md`)
        else
          add(
            `changelog keeps ${previous}'s entry`,
            'FAIL',
            `no heading for ${previous}, the last release: an edit replaced it instead of adding a heading above it, so ${version}'s entry now runs on into ${previous}'s`
          )
      }
    }
    const section = version ? changelogSection(cl, version) : undefined
    if (section && unmarkedBreakInPatch(version, section))
      add('breaking in a patch', 'WARN', `${version}'s entries say code that passed now fails, with no Breaking marker: mark it, and say why it isn't a minor (releasing.md)`)
    /*
     * …AND THE CHECK ABOVE IS SATISFIABLE BY NOT BUMPING.
     *
     * With `version` still at the LAST published release, the entry for that
     * release is obviously present, so the gate passes against the previous
     * release's text. That is how a release with unbumped identity reached two
     * consecutive pre-release reviews at full green: package.json, version.ts,
     * the committed dist/ and the newest CHANGELOG heading all still named the
     * prior version while the bundles carried new code. Published as-is, the
     * artifact is byte-different from its predecessor but self-identifies as
     * it — agent.version, the debug-bundle banner and every consumer bug
     * report would name the wrong release.
     *
     * So: if the local version EQUALS what npm already publishes, this is not
     * a release, it is the previous one wearing today's code.
     */
    if (!isPrivate && version) {
      // --prefer-online on every registry read: npm view answers from cache and
      // has served a version minutes stale right after a publish, turning this
      // check into a confident wrong answer (releasing.md step 8b).
      // `published` is THIS version if any dist-tag names it (an rc on `rc` counts), else
      // `latest`. Asking for `version` alone saw only `latest`, so an already-published
      // prerelease read as "not yet published" — see distTags().
      const tagsNow = await distTags(pkg.name)
      const published = !tagsNow
        ? ''
        : Object.values(tagsNow).includes(version)
          ? version
          : (tagsNow.latest ?? '')
      if (published === '') {
        add('release identity', 'SKIP', 'could not reach the registry')
      } else if (published !== version) {
        add('release identity', 'PASS', `${version} (npm has ${published})`)
      } else {
        /*
         * Local version EQUALS the published one. That is the shape described
         * above — and it is ALSO the shape of a repo that just shipped and has
         * not been touched since, which is the healthiest state a project is
         * ever in. Failing both alike left every project red from the moment it
         * published until its next bump: tosijs-product went green-to-red purely
         * by a successful `npm publish` landing. A Tier 0 that is red in the good
         * state teaches people to stop reading it, which costs more than the bug
         * this guard catches.
         *
         * What separates the two is whether any work rides on top of the release.
         * With no commits since the tag, HEAD *is* the published artifact and
         * there is nothing yet to misidentify. The original failure had new code
         * under the old version — commits since the tag — so it still fails.
         */
        let tag = ''
        for (const candidate of [`v${version}`, version]) {
          const found = await run(['git', 'rev-parse', '--verify', '--quiet', `refs/tags/${candidate}`])
          if (found.ok) {
            tag = candidate
            break
          }
        }
        const counted = tag ? await run(['git', 'rev-list', '--count', `${tag}..HEAD`]) : null
        const ahead = counted?.ok ? parseInt(counted.out.trim() || '0', 10) : Number.NaN
        if (!tag || Number.isNaN(ahead)) {
          // Published under this version but no local tag names it: we cannot tell
          // shipped-and-idle from unbumped-new-code, so stay strict.
          add(
            'release identity',
            'FAIL',
            `package.json is ${version} and npm already publishes ${published}, and ` +
              'no local tag names it — bump before tagging, or the artifact ships ' +
              'self-identifying as its predecessor'
          )
        } else if (ahead === 0) {
          add(
            'release identity',
            'PASS',
            `${version} shipped and unchanged since ${tag} — the next change needs a bump`
          )
        } else {
          add(
            'release identity',
            'FAIL',
            `package.json is ${version}, npm already publishes ${published}, and ` +
              `${ahead} commit(s) landed since ${tag} — bump before tagging, or the ` +
              'artifact ships self-identifying as its predecessor'
          )
        }
      }
    }
    const { out: lastClCommit } = await run(['git', 'log', '-1', '--format=%H', '--', 'CHANGELOG.md'])
    if (lastClCommit.trim()) {
      const { out: since } = await run(['git', 'rev-list', '--count', `${lastClCommit.trim()}..HEAD`])
      const n = parseInt(since.trim() || '0', 10)
      if (n > 15) add('changelog freshness', 'WARN', `${n} commits since CHANGELOG last touched`)
      else add('changelog freshness', 'PASS', `${n} commits since last touch`)
    }
    // A re-review trigger stated in a report's prose does not fire (tosijs-virta
    // 0.5.0: "sooner if the adapter lands" — the adapter landed, 53 commits and
    // 14k lines went unreviewed). Count commits since the newest review instead.
    const { out: newestReview } = await run(['git', 'log', '-1', '--format=%H', '--', ...REVIEW_DIRS])
    if (newestReview.trim()) {
      const { out: sinceReview } = await run(['git', 'rev-list', '--count', `${newestReview.trim()}..HEAD`])
      const r = parseInt(sinceReview.trim() || '0', 10)
      if (r > 15) add('review freshness', 'WARN', `${r} commits since a review report was last touched — run the review`)
      else add('review freshness', 'PASS', `${r} commits since the newest review`)
    }
  }
}

/*
 * 5b. COMMITTED BUILD OUTPUT MUST MATCH THE SOURCE THAT WAS TESTED.
 *
 * Every project that commits `dist/` has the severed-propagation shape: the
 * suite exercises `src/`, the consumer executes `dist/`, and nothing
 * machine-checks that they agree. A tosijs release fixed a secret-redaction
 * leak in src, passed 918 tests, and had a committed dist/ that predated the
 * security commit entirely — the fix was correct and unshipped.
 *
 * Rebuild and diff. Cheap next to the failure it prevents.
 */
{
  const tracked = ['dist', 'docs'].filter((d) =>
    existsSync(join(process.cwd(), d))
  )
  const { out: trackedOut } = await run([
    'git',
    'ls-files',
    '--error-unmatch',
    ...tracked,
  ])
  if (tracked.length === 0 || trackedOut.trim() === '') {
    add('artifact freshness', 'SKIP', 'no committed build output to check')
  } else if (buildScript == null) {
    add('artifact freshness', 'SKIP', 'no build script')
  } else {
    const built = await run(['bun', 'run', buildScript])
    if (!built.ok) {
      add('artifact freshness', 'SKIP', 'build failed — see the build check')
    } else {
      const { ok: clean, out: drift } = await run([
        'git',
        'diff',
        '--stat',
        '--',
        ...tracked,
      ])
      void clean
      const changed = drift
        .trim()
        .split('\n')
        .filter((l) => l.trim() !== '')
      // some generators are nondeterministic (epub timestamps, build stamps);
      // report rather than fail on a handful, fail when the code itself moved
      const codeDrift = changed.filter((l) => /\.(js|mjs|cjs|d\.ts)\b/.test(l))
      if (codeDrift.length > 0) {
        add(
          'artifact freshness',
          'FAIL',
          `committed build output is stale — rebuilding changed ${codeDrift.length} ` +
            `code artifact(s). The tested source is not the shipped source:\n` +
            codeDrift.slice(0, 6).join('\n')
        )
      } else if (changed.length > 0) {
        add(
          'artifact freshness',
          'WARN',
          `${changed.length} non-code artifact(s) differ (timestamps/stamps)`
        )
      } else {
        add('artifact freshness', 'PASS', 'rebuild reproduces the committed output')
      }
    }
  }
}

// 6. License (skip for private packages)
{
  if (isPrivate) add('license', 'SKIP', 'private package')
  else {
    const hasField = !!pkg.license
    const hasFile = existsSync(join(process.cwd(), 'LICENSE')) || existsSync(join(process.cwd(), 'LICENSE.md'))
    if (hasField && hasFile) add('license', 'PASS')
    else add('license', 'FAIL', `${hasField ? '' : 'no license field; '}${hasFile ? '' : 'no LICENSE file'}`)
    // The defaults (practices/licensing.md): advisory, since a divergence may be the owner's call.
    const notes: string[] = []
    if (hasField && pkg.license !== 'Apache-2.0') notes.push(`code licence is ${pkg.license}, not the Apache-2.0 default: relicense at this release (practices/licensing.md; outside contributors keep their old notice)`)
    if (!existsSync(join(process.cwd(), 'LICENSE-CONTENT'))) notes.push('no LICENSE-CONTENT (content defaults to CC0)')
    else if (Array.isArray(pkg.files) && !pkg.files.includes('LICENSE-CONTENT')) notes.push("files doesn't list LICENSE-CONTENT, so npm drops it")
    add('licence defaults', notes.length ? 'WARN' : 'PASS', notes.join('; '))
  }
}

// 7. Land the plane: tag/publish/tree divergence (D4: this blocks version work regardless of audience)
{
  if (isPrivate) add('tag/publish reconciliation', 'SKIP', 'private package')
  else {
    const name = pkg.name
    const allTags = await distTags(name)
    if (!allTags?.latest) add('tag/publish reconciliation', 'SKIP', 'could not read dist-tags — could not check; do not read this as clean')
    else {
      const npmVersion = allTags.latest
      const { out: tags } = await run(['git', 'tag', '--list', 'v*'])
      const tagList = tags.trim().split('\n').filter(Boolean)
      // Every OTHER channel too: a published prerelease with no git tag is the same "published
      // release not identifiable in the repo" as an untagged `latest`, and was invisible here.
      const untaggedChannels = Object.entries(allTags)
        .filter(([ch, v]) => ch !== 'latest' && !tagList.includes(`v${v}`))
        .map(([ch, v]) => `${v} (\`${ch}\`)`)
      if (untaggedChannels.length)
        add('prerelease tags', 'WARN', `published but never tagged: ${untaggedChannels.join(', ')} — tag the commit it was published FROM, not HEAD`)
      const tagForNpm = tagList.includes(`v${npmVersion}`)
      /*
      A publish workflow runs this at the tag it is about to publish, which is by definition ahead
      of npm — so the check could never pass there. RELEASE_DOCTOR_PUBLISHING=v<version> exempts
      exactly that tag, and only when it is THIS tree's own version, so it cannot excuse some
      other unpublished tag (seen in tosijs-ui's first staged-publish run, #178).
      */
      const publishing = process.env.RELEASE_DOCTOR_PUBLISHING
      const landing = publishing === `v${pkg.version}` ? publishing : undefined
      if (publishing && !landing)
        add('tag/publish reconciliation', 'FAIL',
          `RELEASE_DOCTOR_PUBLISHING=${publishing} does not match this tree's version v${pkg.version}`)
      const unpublishedTags = tagList.filter((t) => {
        const v = t.slice(1)
        return t !== landing && v.localeCompare(npmVersion, undefined, { numeric: true }) > 0 && !v.includes('-')
      })
      if (unpublishedTags.length > 0)
        add('tag/publish reconciliation', 'FAIL',
          `tags ahead of npm (${npmVersion}): ${unpublishedTags.join(', ')} — land the plane before any new version work (releasing.md)`)
      else if (!tagForNpm && tagList.length > 0)
        add('tag/publish reconciliation', 'WARN', `npm has ${npmVersion} but no v${npmVersion} tag exists — published release not identifiable in the repo`)
      else if (tagList.length === 0)
        add('tag/publish reconciliation', npmVersion ? 'WARN' : 'PASS', npmVersion ? `published ${npmVersion} but repo has zero tags` : '')
      else add('tag/publish reconciliation', 'PASS', `npm ${npmVersion}, tags consistent`)
    }
  }
}

// 8. Unresolved BLOCK verdicts in review reports
{
  const dirs = REVIEW_DIRS.map((d) => join(process.cwd(), d)).filter(existsSync)
  const blocked: string[] = []
  for (const dir of dirs)
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.md')))
      {
        const body = readFileSync(join(dir, f), 'utf8')
        // The record review-cycle.ts reads says it exactly; the text is for reports older than it.
        // (That report's own table is headed "verdict  blockers", which the text match read as BLOCK: #6000.)
        const record = parseRecord(body)
        if (record ? record.recommendation !== 'BLOCK' : !/verdict[:*\s]+block\b/i.test(body)) continue
        /*
        A RESOLVED report is not a finding.

        Every gate a project ever failed stays on disk, so grepping for the
        verdict alone means this warning grows monotonically and names the same
        historical reports forever — and a check that fires on its most common
        input teaches you to skim past it, which is exactly when it will be
        right. A report that records its own resolution is answered: that IS the
        confirmation this check asks for.
        */
        if (/\*\*STATUS:[^*\n]*\b(CLEARED|SUPERSEDED|RESOLVED)\b/i.test(body))
          continue
        blocked.push(join(dir, f))
      }
  if (blocked.length > 0)
    add('review verdicts', 'WARN', `reports with an UNRESOLVED Verdict: BLOCK — resolve each, or record the outcome as \`**STATUS: CLEARED**\` (or SUPERSEDED): ${blocked.join(', ')}`)
  else if (dirs.length > 0) add('review verdicts', 'PASS')
  else add('review verdicts', 'SKIP', 'no reviews/ directory')
}

/*
The always-loaded instructions have a budget that only goes down.

CLAUDE.md, AGENTS.md and every file they @-import load into every session in the repo and every
review agent. tosijs-3d's session started at ~60k tokens against a median of 8.5k, so one
always-on review cost ~374k tokens before any code was read; tosijs-ui's CLAUDE.md was 85 KB,
mostly rulings and incident history, and it asked for this check (board #5429). Only tracked files
count: MEMORY.md is machine-local and invisible here. WARN past the budget, FAIL at double
(documentation-surface.md "Size-gate the core discovery surfaces").
*/
{
  const root = process.cwd()
  const tracked = new Set((await run(['git', 'ls-files'])).out.split('\n').filter(Boolean))
  const seen = new Map<string, number>()
  const visit = (rel: string, depth: number) => {
    if (seen.has(rel) || depth > 5 || !tracked.has(rel)) return
    const text = readFileSync(join(root, rel), 'utf8')
    seen.set(rel, Buffer.byteLength(text))
    // `@path` imports, outside fenced code and inline code; an `@scope/pkg` that isn't a file is ignored.
    const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
    for (const m of prose.matchAll(/(?:^|\s)@((?:\.{1,2}\/)?[\w.-]+(?:\/[\w.-]+)*)/g)) {
      const target = join(rel, '..', m[1]).replace(/^\.\//, '')
      if (tracked.has(target)) visit(target, depth + 1)
    }
  }
  for (const f of ['CLAUDE.md', 'AGENTS.md', join('.claude', 'CLAUDE.md')]) visit(f, 0)
  const bytes = [...seen.values()].reduce((a, b) => a + b, 0)
  const size = (n: number) => `${(n / 1000).toFixed(1)} KB (≈${Math.round(n / 4000)}k tokens)`
  const files = [...seen.keys()].join(', ')
  const budget = pkg.releaseDoctor?.instructionsBudget
  const cut = 'CUT: move rulings, history and indexes to a file read when relevant (DECISIONS.md), and keep instructions'
  if (!seen.size) {
    // Nothing always-loaded: nothing to budget.
  } else if (typeof budget !== 'number') {
    add('instructions budget', 'WARN', `${files} load into every session: ${size(bytes)}, with no budget. Set package.json "releaseDoctor": { "instructionsBudget": ${bytes} } (bytes, today's size; lower it as you cut, never raise it)`)
  } else if (bytes > 2 * budget) {
    add('instructions budget', 'FAIL', `${files}: ${size(bytes)}, over double the budget of ${size(budget)}. ${cut}`)
  } else if (bytes > budget) {
    add('instructions budget', 'WARN', `${files}: ${size(bytes)}, ${bytes - budget} bytes over the budget of ${size(budget)}. ${cut}`)
  } else {
    add('instructions budget', 'PASS', `${size(bytes)} of ${size(budget)}${budget - bytes > budget / 10 ? `; lower releaseDoctor.instructionsBudget to ${bytes}` : ''}`)
  }
}

/*
Dependency declarations as a release gate — tosijs-ui#61 §2.

Eight issues on that repo are one missing script: peers whose range excludes the
version anyone would install, peers the repo does not itself install (so the
combination shipped is not the combination tested), runtime imports that were
never declared, and bins without a shebang — that last one filed TWICE.

Each check FAILS only where the answer is unambiguous and WARNs where a
maintainer could reasonably have meant it. A gate that cries wolf gets muted,
and a muted gate is worse than no gate.
*/
{
  const peers: Record<string, string> = pkg.peerDependencies ?? {}
  const peerMeta: Record<string, { optional?: boolean }> = pkg.peerDependenciesMeta ?? {}
  const deps: Record<string, string> = pkg.dependencies ?? {}
  const devDeps: Record<string, string> = pkg.devDependencies ?? {}

  // --- peers vs what is actually installed here -----------------------------
  // Read node_modules, not devDependencies: the installed tree is what the test
  // suite and the build actually ran against. A range that agrees with the
  // manifest but not with the tree is the interesting failure.
  const untested: string[] = []
  for (const [name, range] of Object.entries(peers)) {
    const mp = join(process.cwd(), 'node_modules', name, 'package.json')
    if (!existsSync(mp)) {
      if (!peerMeta[name]?.optional) untested.push(`${name} (declared ^peer but not installed here)`)
      continue
    }
    try {
      const installed = JSON.parse(readFileSync(mp, 'utf8')).version
      if (!Bun.semver.satisfies(installed, range))
        untested.push(`${name}: declares "${range}", tests against ${installed}`)
    } catch {}
  }
  if (Object.keys(peers).length === 0) add('peer/dev agreement', 'SKIP', 'no peerDependencies')
  else if (untested.length)
    add('peer/dev agreement', 'FAIL',
      `a declared peer is not what this repo builds and tests against — the shipped combination is untested:\n${untested.join('\n')}`)
  else add('peer/dev agreement', 'PASS')

  // --- shipped-size baseline (releasing.md "track bundle size") ----------------
  // A release must show its size delta. tosijs-virta 0.5.0 grew ×3.8 with
  // nothing printed and no line in the CHANGELOG — the reviewer rebuilt the
  // base by hand to find out. The baseline is the LAST RELEASE, and where the
  // last tag holds the build output it is already recorded, so derive it there
  // and print the delta here: a derived baseline cannot go stale or be
  // re-recorded wrong, which is every failure a committed dist-sizes.json has
  // had (tosijs, 2026-12-14). Only a repo whose tag lacks dist/ records one.
  const derivedDelta = await sizeDeltaSinceLastTag()
  if (derivedDelta !== undefined) {
    // a PASS prints one line, so the per-file rows (what a CHANGELOG size line is
    // copied from) go in an INFO, which prints all of them
    const [summary, ...byFile] = derivedDelta.split('\n')
    add('shipped-size baseline', 'PASS', summary)
    if (byFile.length > 0)
      add('shipped-size delta by file', 'INFO', `${byFile.length} changed\n${byFile.join('\n')}`)
  } else if (existsSync(join(process.cwd(), 'dist')) || existsSync(join(process.cwd(), 'docs'))) {
    const baselineFile = join(process.cwd(), 'dist-sizes.json')
    if (!existsSync(baselineFile))
      add('shipped-size baseline', 'WARN', 'no dist-sizes.json: the build cannot print a size delta; record one at release')
    else {
      /*
        STALE is the quieter failure (releasing.md: a baseline two releases old
        turns the delta cumulative). A baseline that names its version can be
        checked: it should be the last release (read the delta, then re-record)
        or this one (re-recorded). Anything older is stale. A baseline without
        a version can only be checked for existence.
      */
      let recorded: string | undefined
      try {
        recorded = JSON.parse(readFileSync(baselineFile, 'utf8')).version
      } catch {}
      const { out: lastTag } = await run(['git', 'describe', '--tags', '--abbrev=0', '--match', 'v*'])
      const last = lastTag.trim().replace(/^v/, '')
      if (typeof recorded !== 'string')
        add('shipped-size baseline', 'PASS', 'present (no version recorded, so staleness is unchecked)')
      else if (recorded === pkg.version || recorded === last)
        add('shipped-size baseline', 'PASS', `recorded at ${recorded}`)
      else
        add('shipped-size baseline', 'WARN',
          `dist-sizes.json was recorded at ${recorded}, but the last release is ${last || '(none)'}: the delta the build prints is cumulative since then; re-record it at the tag`)
    }
  }

  // --- bin shebangs (tosijs-ui#35 and #36 — the same bug, filed twice) -------
  const bins: Record<string, string> =
    typeof pkg.bin === 'string' ? { [pkg.name]: pkg.bin } : (pkg.bin ?? {})
  const noShebang: string[] = []
  for (const [binName, rel] of Object.entries(bins)) {
    const f = join(process.cwd(), rel)
    if (!existsSync(f)) { noShebang.push(`${binName} → ${rel} (missing)`); continue }
    if (!readFileSync(f, 'utf8').startsWith('#!')) noShebang.push(`${binName} → ${rel}`)
  }
  if (Object.keys(bins).length === 0) add('bin shebangs', 'SKIP', 'no bin entries')
  else if (noShebang.length)
    add('bin shebangs', 'FAIL', `a bin without a shebang is not executable when npm links it:\n${noShebang.join('\n')}`)
  else add('bin shebangs', 'PASS')

  // --- every exports target must actually be IN the tarball -----------------
  /*
  `files` is an allowlist and `exports` is a promise; nothing checks that the
  promise is covered by the allowlist. Caught for real in tosijs-product:
  `dist/index.d.ts` re-exported seven modules while `files` shipped two of them,
  so five declaration files were missing from the published package and every
  TypeScript consumer importing anything but the theme API got an unresolved
  module. Present for two releases; invisible to tests, typecheck and build,
  because all three run against the repo and not the tarball.
  */
  if (isPrivate) add('packaged exports', 'SKIP', 'private package')
  else {
    const packedRaw = await runSplit(['npm', 'pack', '--dry-run', '--json'])
    // Parse STDOUT only — see runSplit. `out` stays combined for any message that quotes it.
    const packed = { ok: packedRaw.ok, out: packedRaw.stdout }
    if (!packed.ok) add('packaged exports', 'SKIP', 'npm pack --dry-run failed')
    else {
      try {
        const jsonStart = packed.out.indexOf('[')
        const files: string[] = JSON.parse(packed.out.slice(jsonStart))[0].files.map((f: any) => f.path)
        const targets = new Set<string>()
        const collect = (v: unknown) => {
          if (typeof v === 'string') { if (v.startsWith('./') || v.startsWith('dist/')) targets.add(v.replace(/^\.\//, '')) }
          else if (v && typeof v === 'object') Object.values(v).forEach(collect)
        }
        for (const k of ['main', 'module', 'types', 'typings', 'browser']) collect(pkg[k])
        collect(pkg.exports)
        /*
        Follow relative re-exports one level out of every packed declaration file.
        The entry points being present is NOT the bug: tosijs-product shipped a
        `dist/index.d.ts` that re-exported seven siblings while `files` packed two
        of them, so `exports` was satisfied and five modules were still missing.
        The promise a .d.ts makes is the whole graph it names, not its own path.
        */
        const declTargets = new Set<string>()
        /*
        Unreadable packed declarations are REPORTED, not skipped. `continue` here
        was a silent skip: the check would examine fewer files and still say PASS,
        which is the vacuous-guard failure this whole gate exists to catch — in the
        guard itself. See tosijs-ui#61 (tosijs: "a check you have not seen fail is
        not a check"; haltija: "a guard must be seen to fail").
        */
        const unreadable: string[] = []
        for (const f of files.filter((x) => x.endsWith('.d.ts'))) {
          const abs = join(process.cwd(), f)
          if (!existsSync(abs)) { unreadable.push(f); continue }
          const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''
          /*
          Comments stripped first: a doc comment QUOTING an import (`export * from './model'`)
          is not a re-export, and it survives into the emitted .d.ts — it failed tosijs-ui
          1.15.4's dry run with a phantom dist/.../model.d.ts. Not Bun's parser here: it drops
          type-only imports, and in a .d.ts those are exactly the re-exports to follow.
          */
          const declSource = readFileSync(abs, 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/^[ \t]*\/\/.*$/gm, '')
          for (const m of declSource.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
            const rel = m[1].replace(/^\.\//, '')
            const base = (dir ? dir + '/' : '') + rel
            /*
            A declaration written for ESM says `from './x.js'` — the emitted
            neighbour is `x.d.ts`, NOT `x.js.d.ts`. Getting this wrong made the
            check report four phantom files on tosijs-ui, which is precisely the
            cry-wolf this file warns about elsewhere. Candidates, in order; the
            target counts as present if ANY of them is packed.
            */
            const norm = (x: string) => {
              const out: string[] = []
              for (const seg of x.split('/')) {
                if (seg === '.' || seg === '') continue
                if (seg === '..') out.pop()
                else out.push(seg)
              }
              return out.join('/')
            }
            const cands = base.endsWith('.d.ts')
              ? [base]
              : [base.replace(/\.(js|mjs|cjs)$/, '') + '.d.ts', base + '.d.ts', base + '/index.d.ts']
            declTargets.add(cands.map(norm).join('|'))
          }
        }
        const missing = [...targets].filter((t) => !t.includes('*') && !files.includes(t))
        // Alternatives are '|'-joined: satisfied if any candidate is in the tarball.
        for (const alts of declTargets)
          if (!alts.split('|').some((c) => files.includes(c))) missing.push(alts.split('|')[0])
        const examined = targets.size + declTargets.size
        if (missing.length)
          add('packaged exports', 'FAIL',
            `package.json points at files the tarball does not contain — consumers get an unresolved module:\n${missing.join('\n')}`)
        else if (unreadable.length)
          add('packaged exports', 'FAIL',
            `packed declaration(s) could not be read, so their re-exports went unchecked — this check cannot vouch for the tarball:\n${unreadable.join('\n')}`)
        // A PASS over an empty set is not a pass. Say so rather than bank it.
        else if (examined === 0)
          add('packaged exports', 'SKIP', 'nothing to check — no exports targets and no packed declarations')
        else add('packaged exports', 'PASS', `${examined} target(s) (${targets.size} declared, ${declTargets.size} re-exported) present in ${files.length} packed files`)

        /*
        --- every bare import in SHIPPED code must be declared -----------------
        Check the files against the manifest, never the manifest against itself
        — a manifest is always self-consistent. tjs-lang shipped
        editors/codemirror importing five @codemirror/* packages with no
        peerDependencies block at all, resolving purely by hoisting luck: green
        tests, green build, green typecheck, hard failure in any consumer with
        an isolated install. Nominated for this script independently from two
        threads (tosijs-ui#131, tosijs-ui#61 — ensemble's undeclared runtime
        import is the same class). Scans only what `npm pack` would ship.
        Dynamic import() of an undeclared package WARNs instead of failing:
        `try { await import('optional-peer') } catch {}` is a recorded
        deliberate pattern (performance.md).
        */
        try {
          const { builtinModules } = await import('node:module')
          // Shipped code is every packed file a runtime executes — including a
          // bin script in a source language (`#!/usr/bin/env bun` + .ts). This
          // scan opened only .js/.mjs/.cjs, so it printed PASS over a tarball
          // whose bin could not load (tosijs-virta 0.5.0, B1).
          const transpilers = {
            js: new Bun.Transpiler({ loader: 'js' }),
            ts: new Bun.Transpiler({ loader: 'ts' }),
          }
          const transpilerFor = (file: string) =>
            /\.(ts|mts|cts)$/.test(file) ? transpilers.ts : transpilers.js
          const builtin = new Set(builtinModules)
          const declared = new Set([
            ...Object.keys(pkg.dependencies ?? {}),
            ...Object.keys(pkg.peerDependencies ?? {}),
            ...Object.keys(pkg.optionalDependencies ?? {}),
            pkg.name,
          ])
          const pkgOf = (spec: string) =>
            spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
          /*
          RUNTIME-PROVIDED modules, declared by the repo with a reason:
            package.json → "releaseDoctor": { "runtimeModules": { "electron": "<why>" } }
          `require('electron')` inside an Electron process resolves to the RUNTIME's built-in
          module, never node_modules: the same standing as `node:fs`, but from a runtime this
          scan cannot know about. No manifest entry declares it honestly. A dependency installs a
          100 MB binary nobody's code loads, and an optional peer claims a resolution path that
          never happens, so a repo shipping an Electron app's main/preload scripts could only go
          green by lying in package.json. Same shape as advisoryLanes: a declaration without a
          reason does not exempt, because an unexplained exemption is a silent hole.
          — seen in: haltija
          */
          const runtimeModules: Record<string, unknown> = pkg.releaseDoctor?.runtimeModules ?? {}
          for (const [name, why] of Object.entries(runtimeModules))
            if (String(why ?? '').trim()) builtin.add(name)
          const undeclared = new Map<string, string[]>()
          const dynOnly = new Map<string, string[]>()
          /*
          --- every RELATIVE specifier in shipped code must name a packed file --
          A per-file (tsc) emit passes `from './model'` through verbatim, and
          Node's ESM resolver rejects it (ERR_MODULE_NOT_FOUND) while every
          loop in this stack — bundlers, Bun, the doc site — resolves it, so
          the one consumer that notices is the one nobody runs. releasing.md
          "A per-file build must write `.js`" records three shipments of it
          (tosijs-3d-ensemble ×3, tosijs-3d) and each repo grew its own guard
          in a different shape; tosijs-virta was the fourth (found by review,
          not by any build step). Resolution is checked the way Node does it:
          the specifier, joined to the importing file's directory, must be a
          packed path — so a missing `.js`, a directory import, and a typo all
          fail the same way. — seen in: tosijs-virta (0d3e804..fad1acf)
          */
          const packedSet = new Set(files)
          const unresolvable = new Map<string, string[]>()
          const posix = await import('node:path/posix')
          const seen = (spec: string, file: string, dynamic: boolean) => {
            /*
             * A TEMPLATE PLACEHOLDER IS NOT AN IMPORT. A static import
             * specifier is a plain string literal and can never contain
             * `${`, so anything that does is a specifier-shaped string
             * INSIDE a template literal — most often a code generator
             * emitting source for a project it is scaffolding.
             *
             * False-positived on tosijs `dist/cli.mjs`, which writes
             * `import x from './components/${'$'}{tag}'` into the app it
             * generates. That file is correct, the generated import is
             * correct, and `cli.mjs` never imports it — but the gate
             * reported a shipped unresolvable specifier and failed a
             * release. A gate that fails on correct code is the failure
             * mode testing.md calls "a gate that cannot go green": whoever
             * meets it disables it.
             */
            if (spec.includes('${')) return
            if (spec.startsWith('.')) {
              const target = posix.normalize(posix.join(posix.dirname(file), spec))
              /*
              A shipped `.ts` SOURCE is resolved by TypeScript's and Bun's rules, not Node's:
              extensionless and directory specifiers are the TS convention, and that is how a
              package's `bun` export condition (or a `#!/usr/bin/env bun` bin) loads it. The
              Node rule stays for `.js`/`.mjs`/`.cjs` — the per-file-emit defect this check
              exists for. Measured on tjs-lang 0.14.0-rc.1, which ships `src/` for its `bun`
              condition: 84 findings, every one resolving under TS rules, zero reaching Node.
              CAVEAT, not checked here: Node's own type stripping (22.6+) DOES require explicit
              extensions, so a `.ts` file exported under a NON-bun condition is still at risk.
              */
              const tsResolves =
                /\.(ts|mts|cts)$/.test(file) &&
                ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '/index.ts', '/index.js'].some(
                  (ext) => packedSet.has(target + ext)
                )
              if (!packedSet.has(target) && !tsResolves) {
                const list = unresolvable.get(target) ?? []
                if (!list.includes(file)) list.push(file)
                unresolvable.set(target, list)
              }
              return
            }
            // relative, absolute, builtin — and URL specifiers, which are
            // valid ESM in a browser and are never a package to declare. A
            // scaffolder that EMITS example code containing
            // `import … from "https://cdn.jsdelivr.net/npm/…"` was reported as
            // depending on a package called `https:`.
            if (
              spec.startsWith('.') ||
              spec.startsWith('/') ||
              spec.startsWith('node:') ||
              spec.startsWith('bun') ||
              /^[a-z][a-z0-9+.-]*:/i.test(spec)
            )
              return
            const p = pkgOf(spec)
            if (builtin.has(p) || declared.has(p)) return
            const map = dynamic ? dynOnly : undeclared
            const list = map.get(p) ?? []
            if (!list.includes(file)) list.push(file)
            map.set(p, list)
          }
          // .d.ts declarations resolve by TypeScript's rules (extensionless is correct there)
          for (const f of files.filter((x) => /\.(js|mjs|cjs|ts|mts|cts)$/.test(x) && !x.endsWith('.d.ts'))) {
            const abs = join(process.cwd(), f)
            if (!existsSync(abs)) continue
            /*
            PARSE, don't regex. The previous implementation matched the keyword
            `import` inside string literals, and the two recorded false positives
            are two faces of the same impossibility its own comment admitted —
            "a regex cannot distinguish code from string contents":

              1. `if(i==="@import")return`@import url('${r}');`` in a CSS-in-JS
                 bundle, reported as a package called `)return`@import url(`.
                 Patched by requiring the preceding char not be a quote or `@`.
              2. A multi-line TEMPLATE LITERAL carrying example code —

                     var help = `
                       import { validate } from 'tosijs-schema' // ^1.8.0
                     `

                 where the character before `import` is a newline, so the patch
                 above passes it straight through. Reported against
                 tosijs-product, whose IIFE cannot contain a live import at all.

            `Bun.Transpiler.scanImports` is the actual parser, so string contents
            are invisible to it by construction and it returns the static /
            dynamic / require distinction this check already wanted. Falls back to
            the old regexes only if a shipped file will not parse as JS, so a
            weird artifact degrades to the previous behaviour instead of going
            unchecked.

            NOTE for anyone mutation-testing this: you cannot do it end-to-end
            through the script, because the `build` check above regenerates
            `dist/` and wipes the mutation before this check reads it — which
            makes both artifact-scanning checks LOOK vacuous. Exercise the
            classify logic directly instead.
            */
            const src = readFileSync(abs, 'utf8')
            let scanned = false
            try {
              // A leading `#!` line makes `scanImports` THROW ("Unexpected #!/usr/bin/env bun"),
              // which dropped every shebang bin to the regex fallback below — and that reads
              // import-shaped TEXT inside template literals as imports (tjs-lang's
              // create-app.ts, which writes a starter project, failed the gate on the file it
              // generates). Blank the line, keeping offsets, and parse.
              const parseable = src.startsWith('#!') ? src.replace(/^#![^\n]*/, (l) => ' '.repeat(l.length)) : src
              for (const imp of transpilerFor(f).scanImports(parseable)) {
                seen(imp.path, f, imp.kind === 'dynamic-import')
              }
              scanned = true
            } catch {
              /* unparseable — fall through to the regex approximation below */
            }
            if (!scanned) {
              const stripped = src
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^[ \t]*\/\/.*$/gm, '')
              for (const m of stripped.matchAll(/(?:^|[^\w$.'"`@])(?:import|export)\s*(?:[\w${},*\s]+from\s*)?['"]([^'"\n]+)['"]/g))
                seen(m[1], f, false)
              for (const m of stripped.matchAll(/(?:^|[^\w$.'"`@])require\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g))
                seen(m[1], f, false)
              for (const m of stripped.matchAll(/(?:^|[^\w$.'"`@])import\s*\(\s*['"]([^'"\n]+)['"]/g))
                seen(m[1], f, true)
            }
          }
          for (const k of dynOnly.keys()) if (undeclared.has(k)) dynOnly.delete(k)
          const fmt = (m: Map<string, string[]>) =>
            [...m.entries()]
              .map(([p, fs]) => `${p} (${fs.slice(0, 3).join(', ')}${fs.length > 3 ? ', …' : ''})`)
              .join('\n')
          if (unresolvable.size)
            add('shipped relative specifiers resolve', 'FAIL',
              `shipped code imports a relative path that is not a packed file — Node rejects this (ERR_MODULE_NOT_FOUND); a bundler or Bun hides it. Write the extension in the source, or ship a bundle:\n${fmt(unresolvable)}`)
          else add('shipped relative specifiers resolve', 'PASS')
          if (undeclared.size)
            add('shipped imports declared', 'FAIL',
              `shipped code imports packages the manifest never declares — resolves only by hoisting luck:\n${fmt(undeclared)}`)
          else if (dynOnly.size)
            add('shipped imports declared', 'WARN',
              `dynamic import() of undeclared package(s) — deliberate optional-peer pattern, or a missing declaration?\n${fmt(dynOnly)}`)
          else add('shipped imports declared', 'PASS')
          // every `bin` target must itself be in the tarball: a bin that
          // points at a file `files` does not ship is a command nobody can run
          const missingBins = Object.entries(bins)
            .map(([name, target]) => [name, target.replace(/^\.\//, '')] as const)
            .filter(([, target]) => !files.includes(target))
          if (missingBins.length)
            add('shipped bins packed', 'FAIL',
              missingBins.map(([n, t]) => `${n} → ${t} is not in the tarball`).join('\n'))
          else if (Object.keys(bins).length) add('shipped bins packed', 'PASS')
        } catch (e) {
          add('shipped imports declared', 'SKIP', `scan failed: ${String(e).slice(0, 120)}`)
        }
      } catch { add('packaged exports', 'SKIP', 'could not parse npm pack output') }
    }
  }

  // --- npm packs the WORKING TREE, not the commit ----------------------------
  /*
  `files` is an allowlist of PATHS, so a directory entry like "dist" ships
  whatever is sitting in that directory — including files nobody put there on
  purpose. The tarball becomes a function of one machine's working tree rather
  than of the tag, and the difference is invisible to every other gate: tests,
  typecheck, build and `git status` all pass, because build output is usually
  gitignored and an ignored file is not a change.

  Checking "is it tracked?" does NOT work — build output is gitignored in most
  projects, so that flags the entire tarball. Dotfiles are the tight version of
  the same question: essentially no package means to publish one inside its
  build output, and the accidents are all dotfiles — `.DS_Store`,
  `.metadata_never_index`, editor swap files, a stray `.env` dropped in an
  output directory.

  Caught in tosijs-styled-editor 0.5.0: the pending tarball carried
  `dist/.metadata_never_index`, a zero-byte macOS Spotlight artifact that would
  have shipped from the maintainer's laptop and from nowhere else. Harmless
  itself; the hole is not.
  */
  const DELIBERATE_DOTFILES = new Set(['.npmrc', '.npmignore'])
  if (!isPrivate) {
    // STDOUT only — see runSplit. This block had the same merged-stderr bug as the packaged-
    // exports block after that one was fixed, and it hid a real FAIL: tjs-lang's
    // 0.14.0-rc.0 tarball carried the very `.metadata_never_index` this check exists for.
    const packedRaw = await runSplit(['npm', 'pack', '--dry-run', '--json'])
    const packed = { ok: packedRaw.ok, out: packedRaw.stdout }
    if (packed.ok) {
      try {
        const entries: string[] = (JSON.parse(packed.out)[0]?.files ?? []).map(
          (f: { path: string }) => f.path
        )
        const dotfiles = entries.filter((f) => {
          const base = f.split('/').pop() ?? ''
          return base.startsWith('.') && !DELIBERATE_DOTFILES.has(base)
        })
        /*
        The GENERAL rule, of which stray dotfiles are one case: the tarball must be the
        committed tree plus declared build output. npm packs the WORKING tree, so any gitignored
        file that happens to sit on the publishing machine ships from that machine only.
        tjs-lang's 0.14.0-rc.0 carried six — one dotfile (which the check below caught) and five
        it could not see: stale examples/modules/dist/* and a stray src/lang/keywords.d.ts.
        Build-output dirs come from package.json `releaseDoctor.buildOutputs` (default ["dist"]).
        Reference implementation: tjs-lang scripts/prepublish-check.ts.
        */
        const outputs: string[] = pkg.releaseDoctor?.buildOutputs ?? ['dist']
        const { out: lsOut, ok: lsOk } = await run(['git', 'ls-files'])
        if (!lsOk) add('tarball = committed tree + build output', 'SKIP', 'git ls-files failed — could not check; do not read this as clean')
        else {
          const tracked = new Set(lsOut.split('\n'))
          const untracked = entries.filter(
            (f) => !tracked.has(f) && f !== 'package.json' && !outputs.some((d) => f === d || f.startsWith(`${d.replace(/\/$/, '')}/`))
          )
          if (untracked.length)
            add('tarball = committed tree + build output', 'FAIL',
              `npm would ship ${untracked.length} file(s) no commit contains — they exist only on this machine:\n${untracked.join('\n')}\nDelete them, or exclude them in package.json "files". Build-output dirs: ${outputs.join(', ')} (releaseDoctor.buildOutputs).`)
          else add('tarball = committed tree + build output', 'PASS')
        }
        if (dotfiles.length)
          add(
            'no stray dotfiles in the tarball',
            'FAIL',
            `npm packs the working tree, so these ship from whichever machine publishes:\n${dotfiles.join('\n')}\nExclude them in package.json "files" (e.g. "!dist/.*").`
          )
        else add('no stray dotfiles in the tarball', 'PASS')
      } catch {
        add('no stray dotfiles in the tarball', 'SKIP', 'could not parse npm pack output')
      }
    } else add('no stray dotfiles in the tarball', 'SKIP', 'npm pack unavailable')
  } else add('no stray dotfiles in the tarball', 'SKIP', 'private package')

  // --- declared peers vs what a consumer would actually install --------------
  // Network-dependent, so it SKIPs offline rather than failing. A newer MAJOR
  // outside the range is a legitimate "not supported yet" and only WARNs; a
  // latest that is the SAME major and still out of range is a stale floor or
  // ceiling with no such excuse.
  const stale: string[] = []
  const behindMajor: string[] = []
  /*
  CONCURRENT, and only over peers + runtime deps. Serially this walked every
  dependency at one `npm view` apiece and blew a two-minute budget on a repo with
  a normal-sized manifest — and a gate slow enough to interrupt you is a gate
  people stop running, which costs more than the check is worth.
  */
  const rangeTargets = Object.entries({ ...peers, ...deps }).filter(
    ([, r]) => !r.startsWith('file:') && !r.startsWith('workspace:')
  )
  await Promise.all(
    rangeTargets.map(async ([name, range]) => {
      const res = await run(['npm', 'view', '--prefer-online', name, 'version'])
      if (!res.ok) return
      const latest = res.out.trim().split('\n').pop() ?? ''
      if (!/^\d+\.\d+\.\d+/.test(latest)) return
      if (Bun.semver.satisfies(latest, range)) return
      const latestMajor = latest.split('.')[0]
      const rangeMajor = (range.match(/(\d+)\./) ?? [])[1]
      if (rangeMajor && latestMajor !== rangeMajor) behindMajor.push(`${name}: "${range}" vs latest ${latest}`)
      else stale.push(`${name}: "${range}" excludes latest ${latest} (same major)`)
    })
  )
  if (stale.length)
    add('dependency ranges', 'FAIL', `a range excludes the version a consumer installs today:\n${stale.join('\n')}`)
  else if (behindMajor.length)
    add('dependency ranges', 'WARN', `a newer MAJOR exists outside the declared range — deliberate, or stale?\n${behindMajor.join('\n')}`)
  else add('dependency ranges', 'PASS')
}

// --- security (tjs-lang board #3529) ------------------------------------------------------------
/*
  The mechanical half of the security lens. INFO lines are inputs for the lens, not findings.
  The base is the last v* tag, or RELEASE_DOCTOR_BASE.
*/
{
  const root = process.cwd()
  const rd = pkg.releaseDoctor ?? {}
  const base =
    process.env.RELEASE_DOCTOR_BASE ||
    (await run(['git', 'describe', '--tags', '--abbrev=0', '--match', 'v*'])).out.trim()
  if (!base) add('security surface', 'SKIP', 'no v* tag and no RELEASE_DOCTOR_BASE: nothing to diff against')
  else {
    const changed = (await run(['git', 'diff', '--name-only', `${base}...HEAD`])).out.split('\n').filter(Boolean)
    const entries: string[] = rd.securityEntries ?? []
    const closure = importClosure(entries, root)
    const surface = classifySurface(changed, closure, rd.securityDocs ?? [])
    const parts = [
      surface.closure.length && `sandbox/boundary closure: ${surface.closure.join(', ')}`,
      surface.manifests.length && `manifests: ${surface.manifests.join(', ')}`,
      surface.pipeline.length && `CI/publish: ${surface.pipeline.join(', ')}`,
      surface.docs.length && `host-integration docs: ${surface.docs.join(', ')}`,
    ].filter(Boolean)
    if (!entries.length)
      add('security surface', 'WARN',
        `no releaseDoctor.securityEntries declared, so the sandbox/boundary closure is unknown and the security lens cannot fast-exit on a source change. Declare the entry points (try them with tools/security-surface.ts --entries)${parts.length ? `\n${parts.join('\n')}` : ''}`)
    else
      add('security surface', 'INFO',
        surfaceTouched(surface)
          ? `TOUCHED since ${base} — the security lens runs its cascade:\n${parts.join('\n')}`
          : `none since ${base} (closure of ${entries.length} entries, ${closure.size} files) — the security lens may fast-exit`)

    const lines = addedLines((await run(['git', 'diff', '-U0', `${base}...HEAD`])).out)
    const prims = primitiveHits(lines, new Set(surface.closure))
    if (prims.length)
      add('execution/egress primitives in the closure diff', 'INFO',
        `the security lens addresses each by name:\n${prims.map((h) => `${h.primitive} at ${h.file}:${h.line}`).join('\n')}`)

    const secrets = scanSecrets(lines)
    const secretClass = secrets.filter((h) => h.secret)
    if (secretClass.length)
      add('secrets in the diff', 'FAIL',
        `secret-class pattern added (value not printed):\n${secretClass.map((h) => `${h.kind} at ${h.file}:${h.line}`).join('\n')}`)
    else if (secrets.length)
      add('secrets in the diff', 'WARN',
        `public-class token added (identifies, does not authorize):\n${secrets.map((h) => `${h.kind} at ${h.file}:${h.line}`).join('\n')}`)
    else add('secrets in the diff', 'PASS')
  }

  // Workflow hygiene over every workflow, not only changed ones: a moving ref is a standing risk.
  const wfDir = join(root, '.github/workflows')
  if (!existsSync(wfDir)) add('workflow hygiene', 'SKIP', 'no .github/workflows')
  else {
    const issues = readdirSync(wfDir)
      .filter((f) => /\.ya?ml$/.test(f))
      .flatMap((f) => workflowHygiene(f, readFileSync(join(wfDir, f), 'utf8')))
    const worst = issues.some((i) => i.severity === 'FAIL') ? 'FAIL' : issues.length ? 'WARN' : 'PASS'
    add('workflow hygiene', worst, issues.map((i) => `${i.file} › ${i.job}: ${i.detail}`).join('\n'))
  }

  // publish.yml is a verbatim copy of the practices template. WARN, never FAIL: a template fix
  // that landed today must not hold a release. In CI this checkout is pinned to PRACTICES_REF,
  // which always predates the copy that names it, so only a local run can tell.
  const publishYml = join(wfDir, 'publish.yml')
  if (existsSync(publishYml)) {
    const versions = process.env.GITHUB_ACTIONS ? [] : templateVersions(join(import.meta.dir, '..'), 'templates/publish.yml')
    const s = copyState(readFileSync(publishYml, 'utf8'), versions)
    if (!versions.length)
      add('publish.yml is the current template', 'SKIP', process.env.GITHUB_ACTIONS ? 'checked in a local run' : 'no template history beside this script')
    else if (s.state === 'current') add('publish.yml is the current template', 'PASS')
    else if (s.state === 'behind')
      add('publish.yml is the current template', 'WARN',
        `${s.by} version(s) behind (it is ${s.rev}'s): copy tosijs-coding-practices/templates/publish.yml over it, then try it with dry_run`)
    else
      add('publish.yml is the current template', 'WARN',
        'it matches no version of tosijs-coding-practices/templates/publish.yml: copy the current one over it, and take a local change to the template')
  }

  /*
    Advisories in EVERY dependency tree. A root-only audit is not a gate: tjs-lang's deployed
    functions/ tree carried three criticals while the gate was green, and Dependabot reported 0
    for a bun.lock-only tree that bun audit reported 9 for. High and critical fail unless
    exempted per dependencies.md §3:
      package.json → "releaseDoctor": { "auditExemptions": { "GHSA-…": { "reason": "…", "expires": "YYYY-MM-DD" } } }
  */
  const exemptions: Record<string, Exemption> = rd.auditExemptions ?? {}
  const advisories: ReturnType<typeof parseAudit> = []
  const skipped: string[] = []
  const trees = dependencyTrees(root)
  if (!trees.length) skipped.push('no package.json with its own lockfile')
  for (const tree of trees) {
    const dir = join(root, tree)
    const cmd = existsSync(join(dir, 'package-lock.json')) ? ['npm', 'audit', '--json'] : ['bun', 'audit', '--json']
    const r = await $`${cmd}`.cwd(dir).nothrow().quiet()
    try {
      advisories.push(...parseAudit(tree || '.', r.stdout.toString()))
    } catch {
      skipped.push(`${tree || '.'} (${cmd.slice(0, 2).join(' ')} gave no JSON: ${r.stderr.toString().trim().split('\n')[0] || `exit ${r.exitCode}`})`)
    }
  }
  const serious = advisories.filter((a) => a.severity === 'high' || a.severity === 'critical')
  const blocking = serious.filter((a) => exemptionState(exemptions[a.id]) !== 'valid')
  const notes: string[] = []
  for (const [id, e] of Object.entries(exemptions)) {
    const st = exemptionState(e)
    if (st === 'invalid') notes.push(`exemption ${id} is invalid (needs a reason and an expiry) and does not suppress`)
    if (st === 'expired') notes.push(`exemption ${id} expired ${e.expires} (was: ${e.reason})`)
    if (!advisories.some((a) => a.id === id)) notes.push(`exemption ${id} matches no current advisory: delete it`)
  }
  const fmt = (a: (typeof advisories)[number]) => `${a.severity} ${a.id} in ${a.pkg} (${a.tree}): ${a.title}`
  if (blocking.length)
    add('dependency advisories (every tree)', 'FAIL', [...blocking.map(fmt), ...notes, ...skipped.map((s) => `unaudited: ${s}`)].join('\n'))
  else if (skipped.length)
    add('dependency advisories (every tree)', 'SKIP', [...skipped.map((s) => `unaudited: ${s}`), ...notes].join('\n'))
  else
    add('dependency advisories (every tree)', notes.length ? 'WARN' : 'PASS',
      [`${advisories.length} advisories, ${serious.length - blocking.length} high/critical exempted`, ...notes].join('\n'))

  /*
    Declared security guards exist, ran, and did not skip. CI once skipped three dist-gated
    guards on a fresh clone and reported green.
      package.json → "releaseDoctor": { "securityGuards": ["src/vm/regex-doors.test.ts", …] }
  */
  const guards: string[] = rd.securityGuards ?? []
  if (!guards.length) add('security guards', 'SKIP', 'none declared (releaseDoctor.securityGuards)')
  else {
    const missing = guards.filter((g) => !existsSync(join(root, g)))
    const r = await $`bun test ${guards.filter((g) => !missing.includes(g)).map((g) => `./${g}`)}`.cwd(root).nothrow().quiet()
    const out = r.stdout.toString() + r.stderr.toString()
    const count = (k: string) => Number(out.match(new RegExp(`(\\d+) ${k}\\b`))?.[1] ?? 0)
    const [pass, skip, fail] = [count('pass'), count('skip') + count('todo'), count('fail')]
    const problems = [
      ...missing.map((g) => `missing: ${g}`),
      fail && `${fail} failed`,
      skip && `${skip} skipped or todo — a skipped guard is not a guard`,
      !pass && 'no test passed',
    ].filter(Boolean)
    add('security guards', problems.length ? 'FAIL' : 'PASS',
      problems.length ? problems.join('\n') : `${guards.length} guards, ${pass} tests, none skipped`)
  }

  // A Security entry for this version must name what it affects, or consumers cannot tell
  // whether to move (tjs-lang 0.13.8 B-2, 0.13.10 B-1).
  const clPath = join(root, 'CHANGELOG.md')
  if (version && existsSync(clPath)) {
    const cl = readFileSync(clPath, 'utf8')
    const section = changelogSection(cl, version)
    if (section) {
      if (/^#{3,}\s*Security/im.test(section))
        add('changelog security entry', /affect/i.test(section) && /GHSA-|advisory|deprecat/i.test(section) ? 'PASS' : 'WARN',
          'a Security entry must name the affected version range, and the advisory or deprecation that reaches users on it')
    }
  }
}

/*
 * PROPOSAL (open — review.md's "remediation record" lesson; virta AAR cycle 6):
 * a gate over remediation-record claims. Every claim in the remediation
 * commit message / CHANGELOG that names a test or a behaviour must point at
 * a test that is RED on the base and GREEN on HEAD, and a discriminating one
 * at that — "the test exists" does not catch "the test passes for the wrong
 * reason" (a `settled()` that never waited, a cleanup whose exit hook never
 * ran under the test runner: both claimed fixed, both green without the
 * fix). Mechanics: parse the claims (a `Test: <name>` / `[x] … (test:
 * …)` convention in the remediation message), checkout the base commit in a
 * scratch worktree, run each named test there (expect red), run it at HEAD
 * (expect green). The base must be the IMMEDIATELY PRECEDING source commit
 * (the state just before the fix) — a base that predates the feature
 * proves nothing (virta AAR cycle 8: "red two commits back" passed only
 * because the tested branches were absent there). The check is mechanical,
 * not a claim: the named base must equal `git rev-parse <commit>^` (cycle
 * 9's record named a hash that was not the parent), the record's
 * count of tests must match the diff, and the red must be BY ASSERTION —
 * a test file that fails to import on the base proves nothing (cycle 10:
 * two headline rows were red only because their modules were absent).
 * A practices write-back must NAME ITS COMMIT RANGE and postdate the last
 * blocker-remediation wave it claims to cover (cycle 11's write-back
 * landed minutes before that wave and named no range). A claim that
 * cannot name
 * such a test is reported UNVERIFIED, not PASS. Do not root-cause the
 * cycles here — that is the periodic AAR review's job.
 */

// Report
const icons = { PASS: '✅', FAIL: '❌', WARN: '⚠️ ', SKIP: '⏭️ ', INFO: 'ℹ️ ' } as const
console.log(`\nrelease-doctor — ${pkg.name}@${version}\n`)
for (const r of results) {
  console.log(`${icons[r.status]} ${r.name}${r.detail ? ` — ${r.detail.split('\n')[0]}` : ''}`)
  if (r.status !== 'PASS' && r.detail.includes('\n'))
    console.log(r.detail.split('\n').slice(1).map((l) => `     ${l}`).join('\n'))
}
const fails = results.filter((r) => r.status === 'FAIL').length
const warns = results.filter((r) => r.status === 'WARN').length
const skips = results.filter((r) => r.status === 'SKIP').length
console.log(`\n${fails} failed, ${warns} warnings, ${skips} skipped (skips are NOT passes)`)
process.exit(fails > 0 ? 1 : 0)
