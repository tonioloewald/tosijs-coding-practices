import { describe, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// The maintenance dist-tag block runs in the build job and again in the stage job, from the
// tarball. Both copies must be the same code, and it must give an older line its own tag
// rather than moving latest backwards (practices #4833).
const template = readFileSync(join(import.meta.dir, '..', 'templates', 'publish.yml'), 'utf8')
const blocks = [...template.matchAll(/# >>> maintenance dist-tag[^\n]*\n([\s\S]*?)# <<< maintenance dist-tag/g)].map((m) =>
  m[1].replace(/^ {10}/gm, ''),
)

// The build job's read of the registry, run with a curl that answers what the case needs.
const registryState = (template.match(/# >>> registry state[^\n]*\n([\s\S]*?)# <<< registry state/)?.[1] ?? '').replace(/^ {10}/gm, '')

function latestBefore(http: string, packument: string, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-template-'))
  writeFileSync(join(dir, 'body'), packument)
  writeFileSync(join(dir, 'curl'), `#!/bin/sh\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && cp "${dir}/body" "$2"; shift; done\nprintf ${http}\n`)
  chmodSync(join(dir, 'curl'), 0o755)
  const r = Bun.spawnSync(['bash', '-euo', 'pipefail', '-c', `${registryState}\necho "latest=$LATEST_BEFORE"`], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, NAME: 'pkg', VERSION: '1.0.0', DRY_RUN: 'false', VERIFY_ONLY: 'false', ...env },
  })
  rmSync(dir, { recursive: true, force: true })
  return { ok: r.exitCode === 0, out: r.stdout.toString() + r.stderr.toString() }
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

describe('templates/publish.yml registry state', () => {
  const published = JSON.stringify({ versions: { '0.9.0': {} }, 'dist-tags': { latest: '0.9.0' } })

  test('reads latest from the registry; a published version is refused', () => {
    expect(latestBefore('200', published)).toEqual({ ok: true, out: 'latest=0.9.0\n' })
    expect(latestBefore('200', published, { VERSION: '0.9.0' }).out).toContain('already published')
    expect(latestBefore('200', published, { VERSION: '0.9.0', VERIFY_ONLY: 'true' })).toEqual({ ok: true, out: 'latest=0.9.0\n' })
  })

  test('a name npm has never seen: a dry run goes on, a real run says how the first version ships (#3735)', () => {
    const dry = latestBefore('404', '{"error":"Not found"}', { DRY_RUN: 'true' })
    expect(dry.ok).toBe(true)
    expect(dry.out).toContain('latest=\n')
    const real = latestBefore('404', '{"error":"Not found"}')
    expect(real.ok).toBe(false)
    expect(real.out).toContain('published by hand')
  })

  test("a registry that didn't answer is not read as an unpublished name", () => {
    const down = latestBefore('503', '', { DRY_RUN: 'true' })
    expect(down.ok).toBe(false)
    expect(down.out).toContain('answered 503')
  })
})
