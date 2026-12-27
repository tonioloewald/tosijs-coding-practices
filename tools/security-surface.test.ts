import { describe, expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  addedLines,
  classifySurface,
  dependencyTrees,
  exemptionState,
  importClosure,
  parseAudit,
  primitiveHits,
  scanSecrets,
  storeApp,
  surfaceTouched,
  uiFile,
  workflowHygiene,
} from './security-surface.ts'

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'security-surface-'))
  mkdirSync(join(root, 'src/vm'), { recursive: true })
  mkdirSync(join(root, 'src/lang'), { recursive: true })
  mkdirSync(join(root, 'functions'), { recursive: true })
  writeFileSync(join(root, 'src/vm/index.ts'), `import { parse } from '../lang/parser'\nexport const run = async () => (await import('./lazy.ts')).x`)
  writeFileSync(join(root, 'src/vm/lazy.ts'), `export const x = 1`)
  writeFileSync(join(root, 'src/lang/parser.ts'), `import './util.js'\nexport const parse = 1`)
  writeFileSync(join(root, 'src/lang/util.js'), `export {}`)
  writeFileSync(join(root, 'src/unrelated.ts'), `export {}`)
  writeFileSync(join(root, 'package.json'), '{}')
  writeFileSync(join(root, 'bun.lock'), '')
  writeFileSync(join(root, 'functions/package.json'), '{}')
  writeFileSync(join(root, 'functions/package-lock.json'), '{}')
  return root
}

describe('importClosure', () => {
  test('follows static, dynamic and re-exported imports across directories, and only those', () => {
    const c = importClosure(['src/vm/index.ts'], fixture())
    expect([...c].sort()).toEqual(['src/lang/parser.ts', 'src/lang/util.js', 'src/vm/index.ts', 'src/vm/lazy.ts'])
  })
  test('a missing entry contributes nothing rather than throwing', () => {
    expect(importClosure(['nope.ts'], fixture()).size).toBe(0)
  })
})

describe('classifySurface', () => {
  const closure = new Set(['src/lang/parser.ts'])
  test('a "language" change to a file the sandbox loads is a security surface', () => {
    const s = classifySurface(['src/lang/parser.ts', 'README.md'], closure)
    expect(s.closure).toEqual(['src/lang/parser.ts'])
    expect(surfaceTouched(s)).toBe(true)
  })
  test('manifests and lockfiles in any tree, workflows, release scripts and declared docs count', () => {
    const s = classifySurface(
      ['functions/package-lock.json', 'bun.lock', '.github/workflows/publish.yml', 'scripts/release.ts', 'docs/host-fetch.md'],
      closure,
      ['docs/host-*.md'],
    )
    expect(s.manifests).toEqual(['functions/package-lock.json', 'bun.lock'])
    expect(s.pipeline).toEqual(['.github/workflows/publish.yml', 'scripts/release.ts'])
    expect(s.docs).toEqual(['docs/host-fetch.md'])
  })
  test('a change outside every surface is none', () => {
    expect(surfaceTouched(classifySurface(['src/unrelated.ts', 'CHANGELOG.md'], closure))).toBe(false)
  })
})

const diff = `diff --git a/src/a.ts b/src/a.ts
+++ b/src/a.ts
@@ -1,0 +10,3 @@
+const f = new Function('return 1')
+const k = "AKIA${'ABCDEFGHIJKLMNOP'}"
+const t = "pk.eyJ${'x'.repeat(30)}"
+++ b/src/b.ts
@@ -5 +5 @@
+obj.eval(1); fetch(url)
`

describe('addedLines / scanSecrets / primitiveHits', () => {
  const lines = addedLines(diff)
  test('added lines carry their file and new line number', () => {
    expect(lines.map((l) => `${l.file}:${l.line}`)).toEqual(['src/a.ts:10', 'src/a.ts:11', 'src/a.ts:12', 'src/b.ts:5'])
  })
  test('secrets are classed, and the report never carries the value', () => {
    const hits = scanSecrets(lines)
    expect(hits).toEqual([
      { file: 'src/a.ts', line: 11, kind: 'AWS access key', secret: true },
      { file: 'src/a.ts', line: 12, kind: 'Mapbox public token', secret: false },
    ])
    expect(JSON.stringify(hits)).not.toContain('AKIA')
  })
  test('primitives are reported only inside the closure, and a method named eval is not eval', () => {
    expect(primitiveHits(lines, new Set(['src/a.ts']))).toEqual([{ file: 'src/a.ts', line: 10, primitive: 'new Function' }])
    expect(primitiveHits(lines, new Set(['src/b.ts'])).map((h) => h.primitive)).toEqual(['fetch'])
  })
  test('RegExp#exec is not a process spawn; a destructured exec and Bun.spawn are', () => {
    const l = addedLines(`+++ b/src/c.ts\n@@ -1 +1,3 @@\n+/^a$/.exec(s)\n+exec('ls')\n+Bun.spawn(['ls'])\n`)
    expect(primitiveHits(l, new Set(['src/c.ts'])).map((h) => h.line)).toEqual([2, 3])
  })
})

describe('workflowHygiene', () => {
  test('flags an unpinned third-party action, and a moving-ref checkout of another repo in a job that mints tokens', () => {
    const wf = `
permissions:
  contents: read
jobs:
  publish:
    permissions:
      id-token: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/checkout@v4
        with:
          repository: someone/practices
      - uses: oven-sh/setup-bun@v2
      - uses: oven-sh/setup-bun@${'a'.repeat(40)}
  test:
    steps:
      - uses: actions/checkout@v4
        with:
          repository: someone/practices
`
    expect(workflowHygiene('publish.yml', wf).map((i) => `${i.severity} ${i.job}: ${i.detail}`)).toEqual([
      'FAIL publish: checks out someone/practices at a moving ref in a job holding id-token: write',
      'WARN publish: third-party action not pinned by SHA: oven-sh/setup-bun@v2',
    ])
  })
})

describe('dependency trees and advisories', () => {
  test('every package.json with its own lockfile is a tree, nested ones included', () => {
    expect(dependencyTrees(fixture()).sort()).toEqual(['', 'functions'])
  })
  test('bun and npm audit output normalize to one shape', () => {
    const bun = `{"re2js":[{"url":"https://github.com/advisories/GHSA-gg6h-894w-4m9c","title":"ReDoS","severity":"high"}]}`
    const npm = `{"vulnerabilities":{"x":{"severity":"critical","via":[{"url":"https://github.com/advisories/GHSA-aaaa","title":"t","severity":"critical"},"y"]}}}`
    expect(parseAudit('', bun)).toEqual([{ tree: '', pkg: 're2js', id: 'GHSA-gg6h-894w-4m9c', severity: 'high', title: 'ReDoS' }])
    expect(parseAudit('functions', npm)).toEqual([{ tree: 'functions', pkg: 'x', id: 'GHSA-aaaa', severity: 'critical', title: 't' }])
  })
  test('an exemption suppresses only with a reason and a future expiry', () => {
    const today = new Date('2026-10-29')
    expect(exemptionState(undefined, today)).toBe('none')
    expect(exemptionState({ reason: 'no fix upstream', expires: '2026-12-01' }, today)).toBe('valid')
    expect(exemptionState({ expires: '2026-12-01' }, today)).toBe('invalid')
    expect(exemptionState({ reason: 'r', expires: 'soon' }, today)).toBe('invalid')
    expect(exemptionState({ reason: 'r', expires: '2026-10-01' }, today)).toBe('expired')
  })
})

describe('which lenses can apply', () => {
  test('a store app is known by its tracked files', () => {
    expect(storeApp(['src/a.ts', 'package.json'])).toBeUndefined()
    expect(storeApp(['STORES.md'])).toBe('STORES.md')
    expect(storeApp(['app/tosijs-native.config.ts'])).toBe('app/tosijs-native.config.ts')
    expect(storeApp(['ios/App.xcodeproj/project.pbxproj'])).toBe('ios/App.xcodeproj/project.pbxproj')
  })

  const ui = (path: string, text = '') => uiFile([path], () => text) === path
  test('UI code is what creates, writes or binds DOM', () => {
    for (const text of [
      "const { div, span } = elements",
      "import { bind, tosi } from 'tosijs'\nbind(line, app.name, text)",
      "row.replaceChildren(...rows)",
      "title.textContent = show.title",
      "class Panel extends Component {}",
      "span({ bindText: app.name })",
      "document.querySelector('main')",
    ]) expect({ text, ui: ui('src/app.tjs', text) }).toEqual({ text, ui: true })
    expect(ui('src/theme.css')).toBe(true)
    expect(ui('index.html')).toBe(true)
  })

  test("compiler, schema and server code isn't, nor are tests, scripts, built output and comments", () => {
    for (const text of [
      'return node.elements.map((el) => evaluate(el, ctx))', // tjs-lang's VM
      "else if (p.type === 'AssignmentPattern') bind(p.left)", // its emitter
      'const ids = elements.map((e) => e.id)',
      '/* e.g. title.textContent = x */ export const a = 1',
    ]) expect({ text, ui: ui('src/vm/runtime.ts', text) }).toEqual({ text, ui: false })
    const dom = "title.textContent = 'x'"
    for (const path of ['src/app.test.ts', 'bin/deploy.ts', 'functions/index.js', 'dist/index.js', 'docs/index.html', 'README.md'])
      expect({ path, ui: ui(path, dom) }).toEqual({ path, ui: false })
  })
})

test('run without --base, it diffs against the last v* tag and says which lenses can apply', () => {
  const dir = mkdtempSync(join(tmpdir(), 'security-surface-cli-'))
  const git = (...args: string[]) => Bun.spawnSync(['git', '-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd: dir })
  git('init', '-q')
  writeFileSync(join(dir, 'package.json'), '{"name":"x"}')
  git('add', '-A')
  git('commit', '-qm', 'one')
  git('tag', 'v1.0.0')
  writeFileSync(join(dir, 'a.ts'), 'export const a = 1\n')
  git('add', '-A')
  git('commit', '-qm', 'two')
  const out = Bun.spawnSync(['bun', join(import.meta.dir, 'security-surface.ts')], { cwd: dir }).stdout.toString()
  expect(out).toContain('security surface since v1.0.0 (1 files changed)')
  expect(out).toMatch(/^LENS store: skip — /m)
  expect(out).toMatch(/^LENS idiom: skip — /m)
})
