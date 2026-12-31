import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { templateVersions } from './template-copy'

// release-doctor runs on import, so it is driven as a process against scratch repos — never
// against a live sibling repo, whose committed build output it can rewrite.
// Each test starts the doctor several times; on a busy machine Bun's 5 seconds isn't enough.
setDefaultTimeout(60_000)
const DOCTOR = join(import.meta.dir, 'release-doctor.ts')
const made: string[] = []
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'release-doctor-'))
  made.push(dir)
  const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir })
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  git('add', '-A')
  git('commit', '-qm', 'init')
  return dir
}

const doctor = (dir: string) =>
  Bun.spawnSync(['bun', DOCTOR], { cwd: dir, stdout: 'pipe', stderr: 'pipe' }).stdout.toString()

const pkg = (version: string) => JSON.stringify({ name: 'x', version, license: 'Apache-2.0' })

describe('release-doctor', () => {
  test("the last release's CHANGELOG heading must survive the next release's edit (service-compris 0.8.2 B1)", () => {
    const tagged = (changelog: string) => {
      const dir = repo({ 'package.json': pkg('0.3.0'), 'CHANGELOG.md': '## [0.3.0]\n\n- First.\n' })
      const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir })
      git('tag', 'v0.3.0')
      writeFileSync(join(dir, 'package.json'), pkg('0.3.1'))
      writeFileSync(join(dir, 'CHANGELOG.md'), changelog)
      git('commit', '-qam', 'release: 0.3.1')
      return doctor(dir)
    }
    const replaced = tagged('## [0.3.1]\n\n- Second.\n\n- First.\n')
    expect(replaced).toContain('✅ changelog entry for 0.3.1')
    expect(replaced).toContain("❌ changelog keeps 0.3.0's entry")
    const added = tagged('## [0.3.1]\n\n- Second.\n\n## [0.3.0]\n\n- First.\n')
    expect(added).toContain("✅ changelog keeps 0.3.0's entry")
  })

  test("a CHANGELOG index with one page per version keeps the last release as its page (tosijs-3d)", () => {
    const dir = repo({
      'package.json': pkg('0.3.0'),
      'CHANGELOG.md': '## 0.3.0\n\nThe latest release. See [0.3.0](/v0.3.0/).\n',
      'changelog/v0.3.0.md': '# 0.3.0\n\n- First.\n',
    })
    const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir })
    git('tag', 'v0.3.0')
    writeFileSync(join(dir, 'package.json'), pkg('0.3.1'))
    writeFileSync(join(dir, 'CHANGELOG.md'), '## 0.3.1\n\nThe latest release. See [0.3.1](/v0.3.1/).\n')
    mkdirSync(join(dir, 'changelog'), { recursive: true })
    writeFileSync(join(dir, 'changelog/v0.3.1.md'), '# 0.3.1\n\n- Second.\n')
    git('add', '-A')
    git('commit', '-qm', 'release: 0.3.1')
    const out = doctor(dir)
    expect(out).toContain("✅ changelog keeps 0.3.0's entry")
    // Without the page it is still the replaced-heading mistake.
    rmSync(join(dir, 'changelog/v0.3.0.md'))
    expect(doctor(dir)).toContain("❌ changelog keeps 0.3.0's entry")
  })

  test('a patch whose entries say code now fails warns unless it is marked Breaking (#4635)', () => {
    const unmarked = doctor(repo({ 'package.json': pkg('0.3.1'), 'CHANGELOG.md': '## [0.3.1]\n\n- A dotted key is now refused.\n' }))
    expect(unmarked).toContain('✅ changelog entry for 0.3.1')
    expect(unmarked).toContain('breaking in a patch')

    const marked = doctor(repo({ 'package.json': pkg('0.3.1'), 'CHANGELOG.md': '## [0.3.1]\n\n- **BREAKING:** a dotted key is now refused. A patch: it never worked.\n' }))
    expect(marked).toContain('✅ changelog entry for 0.3.1')
    expect(marked).not.toContain('breaking in a patch')
    expect(marked).not.toContain('❌ changelog entry')

    const minor = doctor(repo({ 'package.json': pkg('0.4.0'), 'CHANGELOG.md': '## [0.4.0]\n\n- A dotted key is now refused.\n' }))
    expect(minor).not.toContain('breaking in a patch')
  })

  test("the size baseline is derived from the last tag's committed dist/, with no dist-sizes.json (tosijs)", () => {
    const dir = repo({ 'package.json': pkg('0.3.0'), 'CHANGELOG.md': '## [0.3.0]\n', 'dist/index.js': 'export const a = 1\n' })
    const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir })
    git('tag', 'v0.3.0')
    writeFileSync(join(dir, 'dist/index.js'), `export const a = 1\nexport const b = ${JSON.stringify('x'.repeat(40) + Math.random())}\n`)
    const out = doctor(dir)
    expect(out).toContain("✅ shipped-size baseline — derived from v0.3.0's committed dist/ (1 files)")
    expect(out).toMatch(/dist\/index\.js: \d+ → \d+ \(\+\d+\)/)
    expect(out).not.toContain('no dist-sizes.json')

    // A tag that does not hold dist/ still asks for a recorded baseline.
    const untracked = repo({ 'package.json': pkg('0.3.0'), 'CHANGELOG.md': '## [0.3.0]\n' })
    Bun.spawnSync(['git', 'tag', 'v0.3.0'], { cwd: untracked })
    mkdirSync(join(untracked, 'dist'))
    writeFileSync(join(untracked, 'dist/index.js'), 'export const a = 1\n')
    expect(doctor(untracked)).toContain('no dist-sizes.json')
  })

  test('review freshness reads docs/reviews/ as the verdict check does (#4645)', () => {
    const out = doctor(repo({ 'package.json': pkg('0.1.0'), 'CHANGELOG.md': '## [0.1.0]\n', 'docs/reviews/0.1.0.md': '# review\n' }))
    expect(out).toContain('✅ review freshness')
    expect(out).toContain('✅ review verdicts')
  })
})

describe('release-doctor review verdicts', () => {
  const TABLE = '```\nreview cycle since v0.1.0:\n  round verdict           blockers  majors  minors  report\n  1     GO_WITH_FOLLOWUPS 0         1       14      reviews/a.md\nVERDICT: PROCEED\n```\n'
  const record = (recommendation: string) => `<!-- review-record ${JSON.stringify({ v: 1, recommendation, blockers: [] })} -->\n`
  const line = (report: string) =>
    doctor(repo({ 'package.json': pkg('0.1.0'), 'CHANGELOG.md': '## [0.1.0]\n', 'reviews/0.1.1.md': report })).split('\n').find((l) => l.includes('review verdicts'))

  test("a report's own findings table is not a BLOCK, with a record or without (#6000)", () => {
    expect(line(`# Report\n${TABLE}${record('GO_WITH_FOLLOWUPS')}`)).toBe('✅ review verdicts')
    expect(line(`# Report\n${TABLE}`)).toBe('✅ review verdicts')
  })

  test('a BLOCK still warns, from the record or, in an older report, from the text', () => {
    expect(line(`# Report\nNot ready.\n${record('BLOCK')}`)).toContain('⚠️  review verdicts')
    expect(line('# Report\n\n**Verdict: BLOCK**\n')).toContain('⚠️  review verdicts')
  })
})

describe('release-doctor instructions budget', () => {
  const withBudget = (budget?: number) =>
    JSON.stringify({ name: 'x', version: '0.1.0', license: 'Apache-2.0', ...(budget === undefined ? {} : { releaseDoctor: { instructionsBudget: budget } }) })
  const claude = 'x'.repeat(900) + '\nSee @docs/rules.md and ` @not/this.md`, and @types/node.\n```\n@not/this.md\n```\n'
  const files = (budget?: number) => ({
    'package.json': withBudget(budget),
    'CHANGELOG.md': '## [0.1.0]\n\n- First.\n',
    'CLAUDE.md': claude,
    'docs/rules.md': 'y'.repeat(500),
    'not/this.md': 'z'.repeat(5000),
  })
  const bytes = Buffer.byteLength(claude) + 500

  test('an imported file counts, a code-span mention does not, and no budget warns with today\'s size', () => {
    const out = doctor(repo(files()))
    expect(out).toContain(`⚠️  instructions budget — CLAUDE.md, docs/rules.md load into every session`)
    expect(out).toContain(`"instructionsBudget": ${bytes}`)
  })

  test('within budget passes; past it warns; past double fails', () => {
    expect(doctor(repo(files(bytes)))).toContain('✅ instructions budget')
    expect(doctor(repo(files(bytes - 10)))).toContain('⚠️  instructions budget — CLAUDE.md, docs/rules.md: 1.5 KB')
    expect(doctor(repo(files(Math.floor(bytes / 2) - 1)))).toContain('❌ instructions budget')
  })

  test('a repo with no instructions files has nothing to budget', () => {
    expect(doctor(repo({ 'package.json': withBudget(), 'CHANGELOG.md': '## [0.1.0]\n\n- First.\n' }))).not.toContain('instructions budget')
  })
})

describe('release-doctor arguments', () => {
  test('an unknown flag runs nothing (#5958)', () => {
    const dir = repo({ 'package.json': JSON.stringify({ name: 'x', version: '0.1.0', scripts: { build: 'touch built' } }) })
    const r = Bun.spawnSync(['bun', DOCTOR, '--help'], { cwd: dir, stdout: 'pipe', stderr: 'pipe' })
    expect(r.exitCode).toBe(2)
    expect(r.stderr.toString()).toContain('usage: release-doctor.ts')
    expect(existsSync(join(dir, 'built'))).toBe(false)
  })
})

describe('release-doctor publish template', () => {
  const versions = templateVersions(join(import.meta.dir, '..'), 'templates/publish.yml')
  const line = (publishYml?: string, env: Record<string, string> = {}) => {
    const dir = repo({ 'package.json': pkg('0.1.0'), 'CHANGELOG.md': '## [0.1.0]\n', ...(publishYml === undefined ? {} : { '.github/workflows/publish.yml': publishYml }) })
    const out = Bun.spawnSync(['bun', DOCTOR], { cwd: dir, env: { ...process.env, GITHUB_ACTIONS: '', ...env }, stdout: 'pipe', stderr: 'pipe' }).stdout.toString()
    return out.split('\n').find((l) => l.includes('publish.yml is the current template'))
  }

  test('says current, how far behind, or edited', () => {
    expect(line(versions[0].text)).toBe('✅ publish.yml is the current template')
    expect(line(versions[2].text)).toContain(`⚠️  publish.yml is the current template — 2 version(s) behind (it is ${versions[2].rev}'s)`)
    expect(line(versions[0].text + '# mine\n')).toContain('matches no version')
  })

  test('says nothing without a publish.yml, and skips in CI, where this checkout is pinned to an older commit', () => {
    expect(line()).toBeUndefined()
    expect(line(versions[2].text, { GITHUB_ACTIONS: 'true' })).toContain('⏭️  publish.yml is the current template — checked in a local run')
  })
})
