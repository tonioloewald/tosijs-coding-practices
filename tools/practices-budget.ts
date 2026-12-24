#!/usr/bin/env bun
/**
 * practices-budget — the practices corpus can only shrink (CONTRIBUTING.md "The corpus must be
 * able to shrink").
 *
 *   bun tools/practices-budget.ts           # report; exit 1 when practices/ is over budget
 *   bun tools/practices-budget.ts --lower   # also lower every budget the corpus is now under
 *
 * The rule had been prose for three months while the corpus went from 7,779 lines to 10,718
 * (+38%), and none of 116 commits to practices/ deleted more than it added (the 2026-12
 * recalibration). So it is a number now:
 *   - practices/ in total stays within `total`;
 *   - a file over `fileCap` lines stays within its own budget in `files`: adding to it means
 *     deleting from it in the same commit;
 *   - a file under the cap may grow up to it, within the total.
 *
 * The weekly sweep runs it with --lower and commits the budget with its report, so a budget
 * only moves down. It reports and never blocks a commit: a required check on main would end
 * committing straight to main. Raising a budget is an edit to the JSON with a `why`.
 */

import { readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { parseArgs } from './args'

export interface Budget {
  total: number
  fileCap: number
  files: Record<string, number>
  why?: string
}

export type Counts = Record<string, number>

/** Lines per practices file, as `wc -l` counts them. */
export function count(dir: string): Counts {
  const out: Counts = {}
  for (const name of readdirSync(dir).sort()) {
    if (name.endsWith('.md')) out[name] = readFileSync(join(dir, name), 'utf8').split('\n').length - 1
  }
  return out
}

const sum = (c: Counts) => Object.values(c).reduce((a, b) => a + b, 0)

/** What is over budget, one line each. */
export function over(counts: Counts, budget: Budget): string[] {
  const out: string[] = []
  const total = sum(counts)
  if (total > budget.total) out.push(`practices/ is ${total} lines, ${total - budget.total} over its budget of ${budget.total}`)
  for (const [name, lines] of Object.entries(counts)) {
    if (lines <= budget.fileCap) continue
    const own = budget.files[name] ?? budget.fileCap
    if (lines > own) out.push(`${name} is ${lines} lines, ${lines - own} over its budget of ${own}${budget.files[name] ? '' : ` (the cap for any file is ${budget.fileCap})`}`)
  }
  return out
}

/** The budget moved down to wherever the corpus now is under it; never up. */
export function lower(counts: Counts, budget: Budget): Budget {
  const files: Record<string, number> = {}
  for (const [name, own] of Object.entries(budget.files)) {
    const lines = counts[name]
    if (lines === undefined || lines <= budget.fileCap) continue // gone, or back under the cap
    files[name] = Math.min(own, lines)
  }
  return { ...budget, total: Math.min(budget.total, sum(counts)), files }
}

export function report(counts: Counts, budget: Budget): string[] {
  const total = sum(counts)
  const lines = [`practices/: ${total} lines; budget ${budget.total} (${budget.total - total >= 0 ? `${budget.total - total} to spare` : 'OVER'})`]
  for (const [name, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    if (n <= budget.fileCap && !budget.files[name]) continue
    lines.push(`  ${name}: ${n} lines; budget ${budget.files[name] ?? budget.fileCap}`)
  }
  lines.push(`  any other file may grow to ${budget.fileCap} lines within the total`)
  return lines
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2), { flags: ['--lower'] }, 'practices-budget.ts [--lower]')
  const root = join(import.meta.dir, '..')
  const budgetPath = join(import.meta.dir, 'practices-budget.json')
  const budget: Budget = JSON.parse(readFileSync(budgetPath, 'utf8'))
  const counts = count(join(root, 'practices'))
  for (const l of report(counts, budget)) console.log(l)
  const problems = over(counts, budget)
  for (const p of problems) console.log(`OVER: ${p}`)
  if (args.has('--lower')) {
    const next = lower(counts, budget)
    if (JSON.stringify(next) !== JSON.stringify(budget)) {
      writeFileSync(budgetPath, JSON.stringify(next, null, 2) + '\n')
      console.log(`lowered: total ${budget.total} -> ${next.total}`)
    }
  }
  if (problems.length) {
    console.log('Retire or merge as much as you added (redundancy first, then brevity, then vagueness: CONTRIBUTING.md), or raise the budget with a `why`.')
    process.exit(1)
  }
}
