#!/usr/bin/env bun
// Publishes a skill from tools/ with every file its text names. The file list is read from
// the skill's own `{{skill-dir}}/<file>` references, not typed by hand: a hand list dropped
// security-surface.ts from pre-release-review v8–v10 (board #4615). The local files those
// scripts import ship too, or a script runs in the repo and fails in the skill cache.
//
//   bun tools/publish-skill.ts <name> --note "<what changed>" [--dry]

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { parseArgs } from './args'

const TOOLS = import.meta.dir

export function skillFiles(text: string): string[] {
  const names = [...text.matchAll(/\{\{skill-dir\}\}\/([\w.-]+)/g)].map((m) => m[1])
  return [...new Set(names)].sort()
}

/** The named files plus every `./x` module they import, transitively, from dir. */
export function withLocalImports(dir: string, files: string[]): string[] {
  const all = new Set<string>()
  const visit = (f: string) => {
    if (all.has(f)) return
    all.add(f)
    if (!/\.(ts|js|mjs)$/.test(f) || !existsSync(join(dir, f))) return
    const src = readFileSync(join(dir, f), 'utf8')
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([\w.-]+)['"]/g)) {
      const name = /\.(ts|js|mjs)$/.test(m[1]) ? m[1] : `${m[1]}.ts`
      if (!/\.test\.ts$/.test(name)) visit(name)
    }
  }
  files.forEach(visit)
  return [...all].sort()
}

if (import.meta.main) {
  const usage = 'bun tools/publish-skill.ts <name> --note "<what changed>" [--dry]'
  const args = parseArgs(process.argv.slice(2), { flags: ['--dry'], values: ['--note'], positionals: 1 }, usage)
  const name = args.positionals[0]
  const note = args.value('--note')
  if (!name || !note) {
    console.error(`usage: ${usage}`)
    process.exit(2)
  }
  const skill = join(TOOLS, `${name}.SKILL.md`)
  if (!existsSync(skill)) {
    console.error(`no ${skill}`)
    process.exit(2)
  }
  const files = withLocalImports(TOOLS, skillFiles(readFileSync(skill, 'utf8'))).map((f) => join(TOOLS, f))
  const missing = files.filter((f) => !existsSync(f))
  if (missing.length) {
    console.error(`the skill names files that don't exist: ${missing.join(', ')}`)
    process.exit(1)
  }
  const cmd = ['virta', 'skill', 'publish', name, skill, ...files, '--note', note]
  console.log(cmd.slice(0, -2).join(' '))
  if (args.has('--dry')) process.exit(0)
  const r = Bun.spawnSync(cmd, { stdout: 'inherit', stderr: 'inherit' })
  process.exit(r.exitCode ?? 1)
}
