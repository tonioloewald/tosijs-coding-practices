import { describe, expect, test } from 'bun:test'
import { decide, type Run } from './publish-watch'

const step = (name: string, status = 'completed', conclusion: string | null = 'success') => ({ name, status, conclusion })
const run = (over: Partial<Run> & { readyStep?: ReturnType<typeof step> | null; verify?: string | null }): Run => ({
  status: over.status ?? 'in_progress',
  conclusion: over.conclusion ?? null,
  jobs: [
    { name: 'build', status: 'completed', conclusion: 'success' },
    { name: 'stage', status: 'completed', conclusion: 'success', steps: over.readyStep === null ? [step('Stage')] : [step('Stage'), over.readyStep ?? step('Ready for approval')] },
    ...(over.verify === undefined ? [] : [{ name: 'verify', status: over.verify ? 'completed' : 'in_progress', conclusion: over.verify }]),
  ],
})

describe('publish-watch decide', () => {
  test('waits until npm can take the approval, then files the one card', () => {
    expect(decide(run({ readyStep: null }), false)).toBe('wait')
    expect(decide(run({ readyStep: step('Ready for approval', 'in_progress', null) }), false)).toBe('wait')
    expect(decide(run({}), false)).toBe('file')
    expect(decide(run({ verify: null }), true)).toBe('wait') // filed; verify waiting for the approval
  })

  test('closes the card when the run verified the release', () => {
    expect(decide(run({ status: 'completed', conclusion: 'success', verify: 'success' }), true)).toBe('close')
  })

  test('a run that failed before staging asks nothing; one that gave up waiting reminds', () => {
    const early: Run = { status: 'completed', conclusion: 'failure', jobs: [{ name: 'build', status: 'completed', conclusion: 'failure' }] }
    expect(decide(early, false)).toBe('nothing-staged')
    expect(decide(run({ status: 'completed', conclusion: 'failure', verify: 'failure' }), true)).toBe('remind')
  })
})
