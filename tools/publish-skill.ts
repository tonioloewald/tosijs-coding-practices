#!/usr/bin/env bun
// Publishes a skill from tools/ with every file its text names. The file list is read from
// the skill's own `{{skill-dir}}/<file>` references, not typed by hand: a hand list dropped
// security-surface.ts from pre-release-review v8–v10 (board #4615).
//
//   bun tools/publish-skill.ts <name> --note "<what changed>" [--dry]

import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

const TOOLS = import.meta.dir

export function skillFiles(text: string): string[] {
  const names = [...text.matchAll(/\{\{skill-dir\}\}\/([\w.-]+)/g)].map((m) => m[1])
  return [...new Set(names)].sort()
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const name = args[0]
  const noteAt = args.indexOf('--note')
  const note = noteAt >= 0 ? args[noteAt + 1] : undefined
  if (!name || name.startsWith('-') || !note) {
    console.error('usage: bun tools/publish-skill.ts <name> --note "<what changed>" [--dry]')
    process.exit(2)
  }
  const skill = join(TOOLS, `${name}.SKILL.md`)
  if (!existsSync(skill)) {
    console.error(`no ${skill}`)
    process.exit(2)
  }
  const files = skillFiles(readFileSync(skill, 'utf8')).map((f) => join(TOOLS, f))
  const missing = files.filter((f) => !existsSync(f))
  if (missing.length) {
    console.error(`the skill names files that don't exist: ${missing.join(', ')}`)
    process.exit(1)
  }
  const cmd = ['virta', 'skill', 'publish', name, skill, ...files, '--note', note]
  console.log(cmd.slice(0, -2).join(' '))
  if (args.includes('--dry')) process.exit(0)
  const r = Bun.spawnSync(cmd, { stdout: 'inherit', stderr: 'inherit' })
  process.exit(r.exitCode ?? 1)
}
