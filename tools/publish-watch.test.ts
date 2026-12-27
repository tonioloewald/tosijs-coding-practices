import { describe, expect, test } from 'bun:test'
import { decide, npmState, UNCHECKED_WAIT_MS, type Run } from './publish-watch'

const step = (name: string, status = 'completed', conclusion: string | null = 'success') => ({ name, status, conclusion })
const run = (over: Partial<Run> & { stage?: ReturnType<typeof step>; verify?: string | null }): Run => ({
  status: over.status ?? 'in_progress',
  conclusion: over.conclusion ?? null,
  jobs: [
    { name: 'build', status: 'completed', conclusion: 'success' },
    { name: 'stage', status: 'completed', conclusion: 'success', steps: [step('Receive the tarball'), over.stage ?? step('Stage')] },
    ...(over.verify === undefined ? [] : [{ name: 'verify', status: over.verify ? 'completed' : 'in_progress', conclusion: over.verify }]),
  ],
})

// What `npm stage list tjs-lang --json` printed on 2026-12-27, six minutes apart.
const entry = (status: string) => JSON.stringify([{ id: 'aed09326-8b1a-44af-9d36-a25e3b1cb708', packageName: 'tjs-lang', version: '0.14.11', tag: 'latest', status }])

describe('publish-watch npmState', () => {
  test("npm's two states, a version it doesn't list, and no answer", () => {
    expect(npmState(entry('validating'), '0.14.11')).toBe('validating')
    expect(npmState(entry('staged'), '0.14.11')).toBe('staged')
    expect(npmState(entry('staged'), '0.14.12')).toBe('unlisted')
    expect(npmState('[]', '0.14.11')).toBe('unlisted')
    expect(npmState(null, '0.14.11')).toBe('unreadable') // not signed in: npm exits 1
    expect(npmState('{"error":{"code":"E401"}}', '0.14.11')).toBe('unreadable')
  })
})

describe('publish-watch decide', () => {
  test('files the one card when npm has finished validating, not when the workflow has staged', () => {
    expect(decide(run({ stage: step('Stage', 'in_progress', null) }), false, 'unlisted', 0)).toBe('wait')
    expect(decide(run({ verify: null }), false, 'validating', UNCHECKED_WAIT_MS * 2)).toBe('wait')
    expect(decide(run({ verify: null }), false, 'staged', 0)).toBe('file')
    expect(decide(run({ verify: null }), true, 'staged', 0)).toBe('wait') // filed; waiting for the approval
  })

  test("when npm can't be asked, waits the usual validation time and says nobody checked", () => {
    expect(decide(run({ verify: null }), false, 'unreadable', UNCHECKED_WAIT_MS - 1)).toBe('wait')
    expect(decide(run({ verify: null }), false, 'unreadable', UNCHECKED_WAIT_MS)).toBe('file-unchecked')
  })

  test('closes the card when the run verified the release', () => {
    expect(decide(run({ status: 'completed', conclusion: 'success', verify: 'success' }), true, 'staged', 0)).toBe('close')
  })

  test('a run that failed before staging asks nothing; one that gave up waiting reminds', () => {
    const early: Run = { status: 'completed', conclusion: 'failure', jobs: [{ name: 'build', status: 'completed', conclusion: 'failure' }] }
    expect(decide(early, false, 'unlisted', 0)).toBe('nothing-staged')
    expect(decide(run({ status: 'completed', conclusion: 'failure', verify: 'failure' }), true, 'staged', 0)).toBe('remind')
  })
})
