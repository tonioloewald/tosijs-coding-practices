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
