import { afterAll, describe, expect, test } from 'bun:test'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// templates/pre-commit, installed as a repo would install it, against scratch repos.
const TEMPLATE = join(import.meta.dir, '..', 'templates', 'pre-commit')
const made: string[] = []
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

const passing = "import { test, expect } from 'bun:test'\ntest('ok', () => expect(1).toBe(1))\n"
const failing = "import { test, expect } from 'bun:test'\ntest('red', () => expect(1).toBe(2))\n"

function scratch(scripts: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'pre-commit-'))
  made.push(dir)
  const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe' })
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  write('package.json', JSON.stringify({ name: 'x', scripts: { prepare: 'git config core.hooksPath .githooks', ...scripts } }))
  write('a.test.ts', passing)
  mkdirSync(join(dir, '.githooks'))
  copyFileSync(TEMPLATE, join(dir, '.githooks', 'pre-commit'))
  chmodSync(join(dir, '.githooks', 'pre-commit'), 0o755)
  git('config', 'core.hooksPath', '.githooks')
  const commit = (msg: string, paths: string[] = ['-A']) => {
    git('add', ...paths)
    const r = git('commit', '-qm', msg)
    return { ok: r.exitCode === 0, err: r.stderr.toString() }
  }
  return { write, commit }
}

describe('templates/pre-commit', () => {
  test('green gates commit; a script package.json lacks is skipped', () => {
    const s = scratch({ check: 'exit 0' }) // no typecheck script
    expect(s.commit('init').ok).toBe(true)
  })

  test('a red suite refuses the commit and names the failing test', () => {
    const s = scratch({ check: 'exit 0' })
    s.commit('init')
    s.write('b.test.ts', failing)
    const r = s.commit('red')
    expect(r.ok).toBe(false)
    expect(r.err).toContain('(fail) red')
    expect(r.err).toContain('pre-commit: bun test failed; nothing committed')
  })

  test('a red check refuses the commit', () => {
    const s = scratch({ check: 'echo "error: type mismatch" && exit 1' })
    const r = s.commit('init')
    expect(r.ok).toBe(false)
    expect(r.err).toContain('pre-commit: bun run check failed')
  })

  test('a commit of records only skips the gates, even with the suite red', () => {
    const s = scratch({ check: 'exit 0' })
    s.commit('init')
    s.write('b.test.ts', failing)
    s.write('reviews/1.0.0-always-on.md', '# Review\n')
    expect(s.commit('review', ['reviews']).ok).toBe(true)
    expect(s.commit('code').ok).toBe(false)
  })
})
