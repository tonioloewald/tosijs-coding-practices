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

// The readiness parser inside the stage job's "Ready for approval" step: npm's staged entry
// had no documented shape, so the parser is tested against the shapes it might take.
const readyStep = template.slice(template.indexOf('- name: Ready for approval'))
const readyJs = readyStep.match(/node -e '\n([\s\S]*?)\n\s*' "\$RUNNER_TEMP\/staged\.json"/)?.[1] ?? ''

function readiness(staged: unknown, version: string) {
  const dir = Bun.env.TMPDIR ?? '/tmp'
  const file = `${dir}/staged-${Math.random().toString(36).slice(2)}.json`
  require('fs').writeFileSync(file, typeof staged === 'string' ? staged : JSON.stringify(staged))
  const r = Bun.spawnSync(['node', '-e', readyJs, file, version])
  return r.stdout.toString().trim()
}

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

describe('templates/publish.yml readiness parser', () => {
  test('it is found in the template', () => {
    expect(readyJs).toContain('validating')
  })

  test('reads the state and id of the entry for this version, whatever the list is wrapped in', () => {
    expect(readiness([{ version: '1.2.3', status: 'validating', id: 'abc' }], '1.2.3')).toBe('validating abc')
    expect(readiness({ objects: [{ version: '1.2.3', status: 'pending_approval', id: 'abc' }] }, '1.2.3')).toBe('ready abc')
    expect(readiness({ items: [{ spec: 'x@1.2.3', state: 'READY', stageId: 's1' }] }, '1.2.3')).toBe('ready s1')
    expect(readiness([{ version: '1.2.3', validation: { status: 'failed' } }], '1.2.3')).toBe('failed -')
  })

  test("an entry for another version, no status, or unreadable JSON doesn't read as ready", () => {
    expect(readiness([{ version: '1.2.2', status: 'ready' }], '1.2.3')).toBe('notfound -')
    expect(readiness([{ version: '1.2.3' }], '1.2.3')).toBe('unknown -')
    expect(readiness('not json', '1.2.3')).toBe('unknown -')
    expect(readiness([{ version: '1.2.3', status: 'pending' }], '1.2.3')).toBe('validating -')
  })
})
