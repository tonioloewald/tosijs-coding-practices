import { describe, expect, test } from 'bun:test'
import { checkArgs, nearest } from './args'

const spec = { flags: ['--dry', '--verify'], values: ['--base'], positionals: 1 }

describe('checkArgs', () => {
  test('known flags, values and positionals parse', () => {
    const r = checkArgs(['name', '--dry', '--base', 'v1.0.0'], spec)
    if ('error' in r) throw new Error(r.error)
    expect(r.args.has('--dry')).toBe(true)
    expect(r.args.has('--verify')).toBe(false)
    expect(r.args.value('--base')).toBe('v1.0.0')
    expect(r.args.positionals).toEqual(['name'])
  })

  test('--flag=value works', () => {
    const r = checkArgs(['--base=v2.0.0'], spec)
    expect('args' in r && r.args.value('--base')).toBe('v2.0.0')
  })

  test('a typo is refused, naming the flag meant, so a dry run never runs for real', () => {
    expect(checkArgs(['--dry-run'], spec)).toEqual({ error: 'unknown flag --dry-run (did you mean --dry?)' })
    expect(checkArgs(['--verfy'], spec)).toEqual({ error: 'unknown flag --verfy (did you mean --verify?)' })
  })

  test('an unknown flag with nothing close is still refused', () => {
    expect(checkArgs(['--everything-at-once'], spec)).toEqual({ error: 'unknown flag --everything-at-once' })
  })

  test('a value flag without its value, a value on a plain flag, and extra positionals are refused', () => {
    expect(checkArgs(['--base'], spec)).toEqual({ error: '--base needs a value' })
    expect(checkArgs(['--base', '--dry'], spec)).toEqual({ error: '--base needs a value' })
    expect(checkArgs(['--dry=yes'], spec)).toEqual({ error: '--dry takes no value' })
    expect(checkArgs(['a', 'b'], spec)).toEqual({ error: 'unexpected argument b' })
  })
})

test('nearest prefers a prefix match, then edit distance', () => {
  expect(nearest('--check-all', ['--check', '--base'])).toBe('--check')
  expect(nearest('--bsae', ['--check', '--base'])).toBe('--base')
})
