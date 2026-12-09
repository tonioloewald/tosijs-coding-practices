import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'

// The maintenance dist-tag block runs in the build job and again in the stage job, from the
// tarball. Both copies must be the same code, and it must give an older line its own tag
// rather than moving latest backwards (practices #4833).
const template = readFileSync(join(import.meta.dir, '..', 'templates', 'publish.yml'), 'utf8')
const blocks = [...template.matchAll(/# >>> maintenance dist-tag[^\n]*\n([\s\S]*?)# <<< maintenance dist-tag/g)].map((m) =>
  m[1].replace(/^ {10}/gm, ''),
)

function distTag(version: string, latestBefore: string, start = 'latest') {
  const r = Bun.spawnSync(['bash', '-euo', 'pipefail', '-c', `${blocks[0]}\necho "$DIST_TAG"`], {
    env: { ...process.env, VERSION: version, LATEST_BEFORE: latestBefore, DIST_TAG: start },
  })
  return r.exitCode === 0 ? r.stdout.toString().trim() : `exit ${r.exitCode}: ${r.stderr.toString().trim()}`
}

describe('templates/publish.yml maintenance dist-tag', () => {
  test('the build and stage jobs run the same block', () => {
    expect(blocks.length).toBe(2)
    expect(blocks[1]).toBe(blocks[0])
  })

  test('a newer or equal stable version is latest', () => {
    expect(distTag('2.1.0', '2.0.1')).toBe('latest')
    expect(distTag('2.0.0', '2.0.0')).toBe('latest') // verify_only of the current latest
    expect(distTag('10.0.0', '9.9.9')).toBe('latest') // numeric, not string, order
  })

  test('an older major or minor line gets its own tag, never latest', () => {
    expect(distTag('1.1.1', '2.0.0')).toBe('latest-1')
    expect(distTag('2.0.1', '2.1.0')).toBe('latest-2.0')
  })

  test('below latest within the same minor line is refused as a downgrade', () => {
    expect(distTag('2.1.0', '2.1.3')).toStartWith('exit 1: ::error::2.1.0 is below latest 2.1.3')
  })

  test('no latest yet, and prerelease tags, pass through', () => {
    expect(distTag('1.0.0', '')).toBe('latest')
    expect(distTag('1.0.0', 'undefined')).toBe('latest')
    expect(distTag('1.0.0-beta.1', '2.0.0', 'beta')).toBe('beta')
  })
})
