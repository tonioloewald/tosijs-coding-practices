import { expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'

// The review's workflow script is published to the board as is: a syntax error there stops
// every repo's review. dfc6458 pushed one (unescaped backticks inside a lens's template string),
// so it is parsed here, as the Workflow tool runs it: a script body with `args` in scope and a
// top-level return allowed. Parsed only, never run.
test('the pre-release-review workflow script parses', () => {
  const source = readFileSync(join(import.meta.dir, 'pre-release-review.workflow.js'), 'utf8')
  const body = source.replace(/^export const meta/m, 'const meta')
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
  expect(() => new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', body)).not.toThrow()
})

// Run the script with stub agents: the refusal and the record are code, so they are tested as code.
async function runWorkflow(args: Record<string, unknown>) {
  const source = readFileSync(join(import.meta.dir, 'pre-release-review.workflow.js'), 'utf8')
  const body = source.replace(/^export const meta/m, 'const meta')
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
  const prompts: string[] = []
  const agent = async (prompt: string, opts: { label?: string }) => {
    prompts.push(prompt)
    const label = opts.label ?? ''
    if (label === 'review:correctness')
      return { lens: 'correctness', gates: [], findings: [{ severity: 'blocker', title: 't', file: 'src/a.ts', line: 12, failureScenario: 'x', recommendation: 'y' }] }
    if (label.startsWith('review:')) return { lens: label.slice(7), gates: [], findings: [] }
    if (label.startsWith('verify:')) return { verdict: 'confirmed', reasoning: 'r' }
    if (label === 'completeness-critic') return { gaps: [] }
    return { recommendation: 'BLOCK', summary: 's', reportMarkdown: '# Report' }
  }
  const parallel = (thunks: (() => Promise<unknown>)[]) => Promise.all(thunks.map((t) => t()))
  const pipeline = (items: unknown[], ...stages: ((prev: unknown, item: unknown, i: number) => unknown)[]) =>
    Promise.all(
      items.map(async (item, i) => {
        let r: unknown = item
        for (const stage of stages) r = await stage(r, item, i)
        return r
      }),
    )
  const result = await new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'phase', 'log', body)(
    args, agent, parallel, pipeline, () => {}, () => {},
  )
  return { result, prompts }
}

test('a REFUSED cycle returns before any lens runs', async () => {
  const { result, prompts } = await runWorkflow({ baseRef: 'v1.0.0', tier: 'always-on', cycle: 'head: abc1234\nA fix led to a blocker.\nVERDICT: REFUSED' })
  expect(result.recommendation).toBe('REFUSED')
  expect(prompts).toHaveLength(0)
  expect(result.reportMarkdown).toContain('A fix led to a blocker.')
})

test('the report ends with the record review-cycle.ts reads, written by code', async () => {
  const cycle = 'head: abc1234\nclass: every budget option\nclass-test: tests/budget.test.ts\nVERDICT: PROCEED'
  const { result, prompts } = await runWorkflow({ baseRef: 'v1.0.0', tier: 'always-on', cycle })
  expect(prompts.filter((p) => p.includes('THIS REMEDIATION CLAIMS A CLASS: "every budget option"')).length).toBeGreaterThan(0)
  const m = result.reportMarkdown.match(/<!-- review-record (\{.*\}) -->/)
  expect(m).not.toBeNull()
  const record = JSON.parse(m[1])
  expect(record).toMatchObject({ head: 'abc1234', recommendation: 'BLOCK', tier: 'always-on' })
  expect(record.blockers).toEqual([{ lens: 'correctness', file: 'src/a.ts', line: 12, verified: true }])
  expect(result.reportMarkdown).toContain('## Review cycle')
})

test('an owner override leads the report and is recorded', async () => {
  const { result } = await runWorkflow({ baseRef: 'v1.0.0', tier: 'always-on', cycle: 'head: abc1234\noverride: ship the auth fix today, card #12\nVERDICT: PROCEED' })
  expect(result.reportMarkdown.startsWith('**Re-review refusal overridden by the owner:** ship the auth fix today, card #12')).toBe(true)
  expect(result.reportMarkdown).toContain('"override":"ship the auth fix today, card #12"')
})
