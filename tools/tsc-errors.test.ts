import { describe, expect, it } from 'bun:test'
import { isOurs, packageOfPath, plainError, repoName, sortTscErrors } from './tsc-errors'

// Lines as tosijs-3d-ensemble's dry run printed them (run 52198057725, 2026-12-28).
const BABYLON = [
  "node_modules/@babylonjs/core/Engines/IDrawContext.d.ts(22,26): error TS2304: Cannot find name 'GPUBuffer'.",
  "node_modules/@babylonjs/core/Engines/WebGPU/webgpuBufferManager.d.ts(12,47): error TS2304: Cannot find name 'GPUDevice'.",
]
const TOSIJS_3D = [
  "node_modules/tosijs-3d/dist/tosi-b3d.d.ts(3,22): error TS2307: Cannot find module '@babylonjs/gui' or its corresponding type declarations.",
]

describe('whose error is it', () => {
  it('names the package after the last node_modules/, scoped names whole', () => {
    expect(packageOfPath('node_modules/@babylonjs/core/Engines/engine.d.ts')).toBe('@babylonjs/core')
    expect(packageOfPath('node_modules/tosijs-3d/dist/b3d-water.d.ts')).toBe('tosijs-3d')
    expect(packageOfPath('node_modules/a/node_modules/b/index.d.ts')).toBe('b')
    expect(packageOfPath('smoke.ts')).toBeNull()
    expect(packageOfPath('node_modules/@scope')).toBeNull()
  })

  it("only other packages' errors: reported, nothing of the package's own", () => {
    const { own, others } = sortTscErrors([...BABYLON, ...TOSIJS_3D].join('\n'), 'tosijs-3d-ensemble')
    expect(own).toEqual([])
    expect([...others.keys()].sort()).toEqual(['@babylonjs/core', 'tosijs-3d'])
    expect(others.get('@babylonjs/core')).toHaveLength(2)
  })

  it("an error in the package's own .d.ts fails, beside other packages' errors", () => {
    const mine = "node_modules/tosijs-3d-ensemble/dist/index.d.ts(4,10): error TS2305: Module 'x' has no exported member 'y'."
    const { own, others } = sortTscErrors([...BABYLON, mine].join('\n'), 'tosijs-3d-ensemble')
    expect(own).toEqual([mine])
    expect(others.size).toBe(1)
  })

  it('an error in the smoke file (an entry that cannot be imported) is the package\'s own', () => {
    const line = "smoke.ts(1,25): error TS2307: Cannot find module 'tosijs-3d-ensemble/editor' or its corresponding type declarations."
    expect(sortTscErrors(line, 'tosijs-3d-ensemble').own).toEqual([line])
  })

  it('continuation lines stay with their error', () => {
    const out = [TOSIJS_3D[0], '  The file is in the program because:', BABYLON[0]].join('\n')
    const { own, others } = sortTscErrors(out, 'tosijs-3d-ensemble')
    expect(own).toEqual([])
    expect(others.get('tosijs-3d')).toEqual([TOSIJS_3D[0], '  The file is in the program because:'])
  })

  it('fails safe: output with no parseable error is the package\'s own', () => {
    const { own, others } = sortTscErrors('error TS5023: Unknown compiler option \'--bogus\'.', 'x')
    expect(own).toHaveLength(1)
    expect(others.size).toBe(0)
  })
})

describe('a warning that quotes an error does not read as one', () => {
  // setup-node's tsc problem matcher (its .github/tsc.json): any log line it matches becomes an
  // ERROR annotation on the run, which made dry run 53027272047's warnings show as errors.
  const TSC_MATCHER = /^([^\s].*)[\(:](\d+)[,:](\d+)(?:\):\s+|\s+-\s+)(error|warning|info)\s+TS(\d+)\s*:\s*(.*)$/

  it("tsc's own line matches the matcher, the reworded one does not", () => {
    expect(TSC_MATCHER.test(TOSIJS_3D[0]!)).toBe(true)
    const plain = plainError(TOSIJS_3D[0]!)
    expect(plain).toBe(
      "node_modules/tosijs-3d/dist/tosi-b3d.d.ts line 3: TS2307 Cannot find module '@babylonjs/gui' or its corresponding type declarations"
    )
    expect(TSC_MATCHER.test(plain)).toBe(false)
    expect(TSC_MATCHER.test(`⚠️ tosijs-3d@0.15.0's own types …, e.g. ${plain}.`)).toBe(false)
  })

  it('a line it cannot parse loses its "error TS" shape anyway', () => {
    expect(plainError('weird error TS1234: thing')).toBe('weird TS1234: thing')
  })
})

describe('is it one of ours', () => {
  it('reads every spelling of a repository field', () => {
    expect(isOurs({ type: 'git', url: 'git+https://github.com/tonioloewald/tosijs-3d.git' })).toBe(true)
    expect(isOurs('github:tonioloewald/tosijs')).toBe(true)
    expect(isOurs('https://github.com/tonioloewald/haltija')).toBe(true)
    expect(isOurs('git@github.com:tonioloewald/tjs-lang.git')).toBe(true)
    expect(isOurs({ type: 'git', url: 'https://github.com/BabylonJS/Babylon.js.git' })).toBe(false)
    expect(isOurs(undefined)).toBe(false)
  })

  it('names the repo for the report', () => {
    expect(repoName({ url: 'git+https://github.com/tonioloewald/tosijs-3d.git' })).toBe('tonioloewald/tosijs-3d')
    expect(repoName({ url: 'https://github.com/BabylonJS/Babylon.js.git' })).toBe('BabylonJS/Babylon.js')
    expect(repoName('github:tonioloewald/tosijs')).toBe('tonioloewald/tosijs')
    expect(repoName(undefined)).toBe('no repository field')
  })
})
