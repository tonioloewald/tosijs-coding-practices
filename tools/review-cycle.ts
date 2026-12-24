#!/usr/bin/env bun
/**
 * review-cycle — the re-review refusal (practices/review.md "The fix-led-to-a-blocker stop").
 *
 *   bun <practices>/tools/review-cycle.ts [--base <ref>] [--override "<the owner's words, card #n>"]
 *
 * Run before every review; pass its whole output to the workflow as `cycle`. It prints this
 * cycle's findings per round, then one of:
 *   VERDICT: PROCEED
 *   VERDICT: REFUSED — the workflow returns at once and no lens runs.
 *
 * It refuses when the latest review BLOCKED on a verified blocker that sits in the lines the
 * previous BLOCK's remediation changed: a fix led to a blocker. Patching again is how
 * longtime-listener ran five rounds in 3h22m and tjs-lang 0.14.0 ~90 reports. The next review
 * runs once `<that report>.class.md` is committed, naming the class and a test that enumerates
 * it, or when the owner overrides. The printed STOP line this replaces was an instruction to a
 * model, and it fired on GO reports too.
 *
 * It reads the record the workflow appends to each report (`<!-- review-record {...} -->`) in
 * reviews/ and docs/reviews/. A report without one (written before the record existed) is not
 * counted.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { parseArgs } from './args'

export const REVIEW_DIRS = ['reviews', join('docs', 'reviews')]
const SLACK = 3 // a blocker a few lines from a changed line (a deleted guard, a function's head) is in it

export interface Blocker {
  lens: string
  file: string
  line: number | null
  verified: boolean
}

export interface ReviewRecord {
  v: number
  head: string | null
  base: string
  tier: string
  recommendation: string
  blockers: Blocker[]
  majors: number
  minors: number
  override?: string
}

export interface Report {
  path: string
  record: ReviewRecord
  order: number
}

/** The record the workflow appended to a report, if it has one. */
export function parseRecord(text: string): ReviewRecord | undefined {
  const m = text.match(/<!-- review-record (\{.*?\}) -->/s)
  if (!m) return undefined
  try {
    return JSON.parse(m[1])
  } catch {
    return undefined
  }
}

/** New-side line ranges per file of a `git diff -U0`. */
export function changedRanges(diff: string): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>()
  let file = ''
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) file = l.replace(/^\+\+\+ (b\/)?/, '')
    else if (l.startsWith('@@') && file && file !== '/dev/null') {
      const m = l.match(/\+(\d+)(?:,(\d+))?/)
      if (!m) continue
      const start = Number(m[1])
      const count = m[2] === undefined ? 1 : Number(m[2])
      const range: [number, number] = [start, start + Math.max(count, 1) - 1]
      out.set(file, [...(out.get(file) ?? []), range])
    }
  }
  return out
}

/** `src/a.ts:12`, `src/a.ts:12-14` or `src/a.ts` (a lens's `file`), with its `line` if given. */
export function location(b: Blocker): { file: string; line: number | null } {
  const m = b.file.match(/^(.*?):(\d+)(?:-\d+)?$/)
  if (m) return { file: m[1], line: b.line ?? Number(m[2]) }
  return { file: b.file, line: b.line }
}

/** The verified blockers of `latest` that sit in what the remediation changed. */
export function blockersInRemediation(latest: ReviewRecord, ranges: Map<string, [number, number][]>): Blocker[] {
  return latest.blockers.filter((b) => {
    if (!b.verified) return false
    const { file, line } = location(b)
    const r = ranges.get(file)
    if (!r) return false
    if (line === null) return true
    return r.some(([s, e]) => line >= s - SLACK && line <= e + SLACK)
  })
}

export interface ClassFile {
  path: string
  cls?: string
  test?: string
  problems: string[]
}

/** Reads `Class:` and `Test:` from a class file's text. */
export function parseClassFile(text: string): { cls?: string; test?: string } {
  const cls = text.match(/^Class:\s*(.+)$/m)?.[1].trim()
  const test = text.match(/^Test:\s*`?([^`\s]+)`?\s*$/m)?.[1].trim()
  return { cls: cls || undefined, test: test || undefined }
}

const git = (root: string, ...args: string[]) => {
  const r = Bun.spawnSync(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
  return { ok: r.exitCode === 0, out: r.stdout.toString() }
}

const tracked = (root: string, path: string) => git(root, 'ls-files', '--error-unmatch', '--', path).ok
const clean = (root: string, path: string) => git(root, 'diff', '--quiet', 'HEAD', '--', path).ok

function checkClassFile(root: string, path: string): ClassFile {
  const problems: string[] = []
  if (!existsSync(join(root, path))) return { path, problems: ['missing'] }
  const { cls, test } = parseClassFile(readFileSync(join(root, path), 'utf8'))
  if (!tracked(root, path) || !clean(root, path)) problems.push('not committed')
  if (!cls) problems.push('no "Class:" line')
  if (!test) problems.push('no "Test:" line')
  else if (!existsSync(join(root, test)) || !tracked(root, test)) problems.push(`its test ${test} is not a committed file`)
  return { path, cls, test, problems }
}

/** Every report with a record, oldest first (by the commit that added it, else its mtime). */
export function readReports(root: string): Report[] {
  const out: Report[] = []
  for (const dir of REVIEW_DIRS) {
    const abs = join(root, dir)
    if (!existsSync(abs)) continue
    for (const name of readdirSync(abs)) {
      if (!name.endsWith('.md') || name.endsWith('.class.md')) continue
      const path = join(dir, name)
      const record = parseRecord(readFileSync(join(root, path), 'utf8'))
      if (!record) continue
      const added = git(root, 'log', '--diff-filter=A', '--format=%ct', '-1', '--', path).out.trim()
      const order = added ? Number(added) : Math.floor(statSync(join(root, path)).mtimeMs / 1000)
      out.push({ path, record, order })
    }
  }
  return out.sort((a, b) => a.order - b.order || a.path.localeCompare(b.path))
}

/** Reports in this cycle: those whose reviewed head is not already in `base`. */
export function inCycle(root: string, reports: Report[], base: string | undefined): Report[] {
  if (!base) return reports
  return reports.filter((r) => !r.record.head || !git(root, 'merge-base', '--is-ancestor', r.record.head, base).ok)
}

export interface Decision {
  verdict: 'PROCEED' | 'REFUSED'
  lines: string[]
}

export function decide(root: string, cycle: Report[], override?: string): Decision {
  const lines: string[] = []
  const latest = cycle.at(-1)
  const previous = cycle.at(-2)
  if (!latest || latest.record.recommendation !== 'BLOCK') return { verdict: 'PROCEED', lines }
  if (!previous || previous.record.recommendation !== 'BLOCK') return { verdict: 'PROCEED', lines }
  const [from, to] = [previous.record.head, latest.record.head]
  if (!from || !to) {
    lines.push(`Cannot tell whether a fix led to a blocker: ${!from ? previous.path : latest.path} records no reviewed commit.`)
    return { verdict: 'PROCEED', lines }
  }
  const diff = git(root, 'diff', '-U0', from, to)
  if (!diff.ok) {
    lines.push(`Cannot diff the remediation ${from}..${to} (a commit is missing from this clone).`)
    return { verdict: 'PROCEED', lines }
  }
  const hits = blockersInRemediation(latest.record, changedRanges(diff.out))
  if (!hits.length) return { verdict: 'PROCEED', lines }

  const where = hits.map((b) => `${b.lens} at ${location(b).file}${location(b).line ? `:${location(b).line}` : ''}`).join('; ')
  lines.push(
    `A fix led to a blocker: ${latest.path} blocked on ${where}, in lines the remediation of ${previous.path} changed (${from.slice(0, 8)}..${to.slice(0, 8)}).`,
  )
  const classPath = latest.path.replace(/\.md$/, '.class.md')
  const cf = checkClassFile(root, classPath)
  if (!cf.problems.length) {
    lines.push(`Class file ${classPath}: the class is "${cf.cls}"; the test that enumerates it is ${cf.test}.`)
    lines.push(`class: ${cf.cls}`, `class-test: ${cf.test}`)
    return { verdict: 'PROCEED', lines }
  }
  if (override) {
    lines.push(`override: ${override}`)
    lines.push('The owner overrode the refusal. The report says so in its first line, and the override is counted.')
    return { verdict: 'PROCEED', lines }
  }
  lines.push(
    `Find the class before patching again (practices/review.md "The fix-led-to-a-blocker stop"). The next review runs once ${classPath} is committed${cf.problems[0] === 'missing' ? '' : ` (now: ${cf.problems.join('; ')})`}, with:`,
    '  Class: <the one problem every blocker in this series is an instance of>',
    '  Test: <path of a committed test that enumerates the class by parsing the source>',
    'If the class cannot be stated now, file it with the plan and ship only what is sound. Only the owner can override: --override "<their words, card #n>".',
  )
  return { verdict: 'REFUSED', lines }
}

/** The findings-per-round table: flat yield by round three means find the class. */
export function curve(cycle: Report[]): string[] {
  if (!cycle.length) return ['no review records in this cycle yet']
  const rows = cycle.map((r, i) => {
    const rec = r.record
    return `${String(i + 1).padEnd(6)}${rec.recommendation.padEnd(18)}${String(rec.blockers.length).padEnd(10)}${String(rec.majors).padEnd(8)}${String(rec.minors).padEnd(8)}${r.path}${rec.override ? ' (override)' : ''}`
  })
  return [`${'round'.padEnd(6)}${'verdict'.padEnd(18)}${'blockers'.padEnd(10)}${'majors'.padEnd(8)}${'minors'.padEnd(8)}report`, ...rows]
}

if (import.meta.main) {
  const root = process.cwd()
  const args = parseArgs(
    process.argv.slice(2),
    { values: ['--base', '--override'] },
    'review-cycle.ts [--base <ref>] [--override "<the owner\'s words, card #n>"]',
  )
  let base = args.value('--base')
  if (!base) base = git(root, 'describe', '--tags', '--abbrev=0', '--match', 'v*').out.trim() || undefined
  const head = git(root, 'rev-parse', 'HEAD').out.trim()
  const cycle = inCycle(root, readReports(root), base)
  const d = decide(root, cycle, args.value('--override'))
  console.log(`review cycle since ${base ?? '(no v* tag: every recorded review)'}:`)
  for (const l of curve(cycle)) console.log(`  ${l}`)
  console.log(`head: ${head}`)
  for (const l of d.lines) console.log(l)
  console.log(`VERDICT: ${d.verdict}`)
  process.exit(d.verdict === 'REFUSED' ? 1 : 0)
}
