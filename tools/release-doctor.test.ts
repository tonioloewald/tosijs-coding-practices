import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// release-doctor runs on import, so it is driven as a process against scratch repos — never
// against a live sibling repo, whose committed build output it can rewrite.
const DOCTOR = join(import.meta.dir, 'release-doctor.ts')
const made: string[] = []
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'release-doctor-'))
  made.push(dir)
  const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir })
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  git('add', '-A')
  git('commit', '-qm', 'init')
  return dir
}

const doctor = (dir: string) =>
  Bun.spawnSync(['bun', DOCTOR], { cwd: dir, stdout: 'pipe', stderr: 'pipe' }).stdout.toString()

const pkg = (version: string) => JSON.stringify({ name: 'x', version, license: 'Apache-2.0' })

describe('release-doctor', () => {
  test('a patch whose entries say code now fails warns unless it is marked Breaking (#4635)', () => {
    const unmarked = doctor(repo({ 'package.json': pkg('0.3.1'), 'CHANGELOG.md': '## [0.3.1]\n\n- A dotted key is now refused.\n' }))
    expect(unmarked).toContain('✅ changelog entry for 0.3.1')
    expect(unmarked).toContain('breaking in a patch')

    const marked = doctor(repo({ 'package.json': pkg('0.3.1'), 'CHANGELOG.md': '## [0.3.1]\n\n- **BREAKING:** a dotted key is now refused. A patch: it never worked.\n' }))
    expect(marked).toContain('✅ changelog entry for 0.3.1')
    expect(marked).not.toContain('breaking in a patch')
    expect(marked).not.toContain('❌ changelog entry')

    const minor = doctor(repo({ 'package.json': pkg('0.4.0'), 'CHANGELOG.md': '## [0.4.0]\n\n- A dotted key is now refused.\n' }))
    expect(minor).not.toContain('breaking in a patch')
  })

  test('review freshness reads docs/reviews/ as the verdict check does (#4645)', () => {
    const out = doctor(repo({ 'package.json': pkg('0.1.0'), 'CHANGELOG.md': '## [0.1.0]\n', 'docs/reviews/0.1.0.md': '# review\n' }))
    expect(out).toContain('✅ review freshness')
    expect(out).toContain('✅ review verdicts')
  })
})
