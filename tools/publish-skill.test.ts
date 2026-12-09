import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { folderFiles, skillFiles, withLocalImports } from './publish-skill'

describe('publish-skill', () => {
  test('reads each {{skill-dir}} file once', () => {
    const text = 'run {{skill-dir}}/b.ts, then {{skill-dir}}/a.workflow.js and {{skill-dir}}/b.ts again'
    expect(skillFiles(text)).toEqual(['a.workflow.js', 'b.ts'])
  })

  test('every file a skill in tools/ names exists beside it', () => {
    for (const f of readdirSync(import.meta.dir).filter((f) => f.endsWith('.SKILL.md')))
      for (const named of skillFiles(readFileSync(join(import.meta.dir, f), 'utf8')))
        expect(`${f} → ${named}: ${existsSync(join(import.meta.dir, named))}`).toBe(`${f} → ${named}: true`)
  })

  test('a folder skill is flat, and every file its text names is in the folder', () => {
    for (const d of readdirSync(import.meta.dir).filter((d) => existsSync(join(import.meta.dir, d, 'SKILL.md')))) {
      const dir = join(import.meta.dir, d)
      const files = folderFiles(dir)
      for (const named of skillFiles(readFileSync(join(dir, 'SKILL.md'), 'utf8')))
        expect(`${d} → ${named}: ${files.includes(named)}`).toBe(`${d} → ${named}: true`)
    }
  })

  test('a shipped script brings the local modules it imports, and not their tests', () => {
    expect(withLocalImports(import.meta.dir, ['security-surface.ts'])).toContain('args.ts')
    expect(withLocalImports(import.meta.dir, ['security-surface.ts']).some((f) => f.endsWith('.test.ts'))).toBe(false)
  })

  test('pre-release-review ships security-surface.ts (board #4615)', () => {
    const text = readFileSync(join(import.meta.dir, 'pre-release-review.SKILL.md'), 'utf8')
    expect(skillFiles(text)).toContain('security-surface.ts')
  })
})
