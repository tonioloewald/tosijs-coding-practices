import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { changedRanges, location, parseClassFile } from './review-cycle'

const TOOL = join(import.meta.dir, 'review-cycle.ts')
const made: string[] = []
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'review-cycle-'))
  made.push(dir)
  const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir }).stdout.toString().trim()
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const commit = (msg: string) => {
    git('add', '-A')
    git('commit', '-qm', msg)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  const lines = (n: number, changed: number[] = []) =>
    Array.from({ length: n }, (_, i) => (changed.includes(i + 1) ? `changed ${i + 1}` : `line ${i + 1}`)).join('\n') + '\n'
  write('src/a.ts', lines(40))
  commit('init')
  git('tag', 'v1.0.0')
  return { dir, git, write, commit, lines }
}

const report = (rec: object) => `# Review\n\nbody\n\n<!-- review-record ${JSON.stringify({ v: 1, base: 'v1.0.0', tier: 'always-on', majors: 0, minors: 0, ...rec })} -->\n`
const run = (dir: string, ...args: string[]) => {
  const r = Bun.spawnSync(['bun', TOOL, ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe' })
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() }
}

/** A BLOCK, a remediation that changes line 30, then a re-review that blocks at `line`. */
function series(line: number | null, opts: { verified?: boolean; first?: string } = {}) {
  const s = scratch()
  s.write('src/a.ts', s.lines(40, [5]))
  const head1 = s.commit('feature')
  s.write('reviews/1.1.0-always-on.md', report({ head: head1, recommendation: opts.first ?? 'BLOCK', blockers: [{ lens: 'correctness', file: 'src/a.ts', line: 5, verified: true }] }))
  s.commit('review 1')
  s.write('src/a.ts', s.lines(40, [5, 30]))
  const head2 = s.commit('fix')
  s.write('reviews/1.1.0-rereview-1.md', report({ head: head2, recommendation: 'BLOCK', blockers: [{ lens: 'security', file: 'src/a.ts', line, verified: opts.verified ?? true }] }))
  s.commit('review 2')
  return s
}

describe('review-cycle', () => {
  test('refuses when a verified blocker sits in the lines the remediation changed', () => {
    const { dir } = series(31)
    const r = run(dir)
    expect(r.code).toBe(1)
    expect(r.out).toContain('VERDICT: REFUSED')
    expect(r.out).toContain('reviews/1.1.0-rereview-1.class.md')
    expect(r.out).toMatch(/round\s+verdict/)
  })

  test('a blocker named by file alone counts when the remediation touched that file', () => {
    expect(run(series(null).dir).out).toContain('VERDICT: REFUSED')
  })

  test('proceeds when the blocker is outside the remediation', () => {
    const r = run(series(12).dir)
    expect(r.code).toBe(0)
    expect(r.out).toContain('VERDICT: PROCEED')
  })

  test('proceeds when the blocker was not verified', () => {
    expect(run(series(30, { verified: false }).dir).out).toContain('VERDICT: PROCEED')
  })

  test('proceeds when the round before was not a BLOCK (no remediation to blame)', () => {
    expect(run(series(30, { first: 'GO_WITH_FOLLOWUPS' }).dir).out).toContain('VERDICT: PROCEED')
  })

  test('a committed class file naming a committed test clears it, and its class reaches the workflow', () => {
    const s = series(30)
    s.write('tests/budget.test.ts', '// enumerates\n')
    s.write('reviews/1.1.0-rereview-1.class.md', 'Class: every budget option read unvalidated\nTest: `tests/budget.test.ts`\n')
    s.commit('class')
    const r = run(s.dir)
    expect(r.out).toContain('VERDICT: PROCEED')
    expect(r.out).toContain('class: every budget option read unvalidated')
    expect(r.out).toContain('class-test: tests/budget.test.ts')
  })

  test('an uncommitted class file, or one whose test is missing, does not', () => {
    const s = series(30)
    s.write('reviews/1.1.0-rereview-1.class.md', 'Class: x\nTest: tests/missing.test.ts\n')
    const r = run(s.dir)
    expect(r.out).toContain('VERDICT: REFUSED')
    expect(r.out).toContain('not committed')
    expect(r.out).toContain('tests/missing.test.ts is not a committed file')
  })

  test('the owner can override, and the override is printed for the record', () => {
    const r = run(series(30).dir, '--override', 'ship the auth fix today, card #12')
    expect(r.code).toBe(0)
    expect(r.out).toContain('override: ship the auth fix today, card #12')
    expect(r.out).toContain('VERDICT: PROCEED')
  })

  test('reports from before the base are not this cycle', () => {
    const s = series(30)
    s.git('tag', 'v1.1.0')
    const r = run(s.dir)
    expect(r.out).toContain('VERDICT: PROCEED')
    expect(r.out).toContain('no review records in this cycle yet')
  })

  test('a repo with no records proceeds', () => {
    const r = run(scratch().dir)
    expect(r.code).toBe(0)
    expect(r.out).toContain('VERDICT: PROCEED')
  })

  test('an unknown flag exits 2', () => {
    expect(run(scratch().dir, '--overide', 'x').code).toBe(2)
  })
})

describe('review-cycle parsing', () => {
  test('hunk ranges, including a pure deletion', () => {
    const diff = '+++ b/src/a.ts\n@@ -5 +5 @@\n-a\n+b\n@@ -20,2 +20,0 @@\n-c\n-d\n+++ b/src/b.ts\n@@ -1,0 +2,3 @@\n+x\n'
    expect(changedRanges(diff)).toEqual(new Map([['src/a.ts', [[5, 5], [20, 20]]], ['src/b.ts', [[2, 4]]]]))
  })

  test('a lens may put the line in `file`', () => {
    expect(location({ lens: 'x', file: 'src/a.ts:12-14', line: null, verified: true })).toEqual({ file: 'src/a.ts', line: 12 })
    expect(location({ lens: 'x', file: 'src/a.ts', line: 7, verified: true })).toEqual({ file: 'src/a.ts', line: 7 })
  })

  test('class file fields', () => {
    expect(parseClassFile('# t\nClass: one thing\nTest: tests/x.test.ts\n')).toEqual({ cls: 'one thing', test: 'tests/x.test.ts' })
    expect(parseClassFile('nothing')).toEqual({ cls: undefined, test: undefined })
  })
})
