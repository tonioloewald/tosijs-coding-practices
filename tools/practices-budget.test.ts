import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'fs'
import { join } from 'path'
import { count, lower, over, type Budget } from './practices-budget'

const budget: Budget = { total: 100, fileCap: 40, files: { 'big.md': 50 } }

describe('practices-budget', () => {
  test('within budget: nothing over', () => {
    expect(over({ 'big.md': 50, 'a.md': 30, 'b.md': 20 }, budget)).toEqual([])
  })

  test('the total is over', () => {
    expect(over({ 'big.md': 50, 'a.md': 40, 'b.md': 20 }, budget)).toEqual(['practices/ is 110 lines, 10 over its budget of 100'])
  })

  test('a file over the cap may not grow, even with the total under', () => {
    expect(over({ 'big.md': 51, 'a.md': 1 }, budget)).toEqual(['big.md is 51 lines, 1 over its budget of 50'])
  })

  test('a file under the cap may grow to it, but a new file past the cap is over', () => {
    expect(over({ 'big.md': 10, 'a.md': 40 }, budget)).toEqual([])
    expect(over({ 'a.md': 41 }, budget)).toEqual(['a.md is 41 lines, 1 over its budget of 40 (the cap for any file is 40)'])
  })

  test('lowering only moves down, and a file back under the cap loses its own budget', () => {
    expect(lower({ 'big.md': 45, 'a.md': 30 }, budget)).toEqual({ total: 75, fileCap: 40, files: { 'big.md': 45 } })
    expect(lower({ 'big.md': 60, 'a.md': 60 }, budget)).toEqual({ total: 100, fileCap: 40, files: { 'big.md': 50 } })
    expect(lower({ 'big.md': 39 }, budget).files).toEqual({})
  })

  test('counts lines as wc -l does, and the shipped budget parses', () => {
    const counts = count(join(import.meta.dir, '..', 'practices'))
    expect(counts['review.md']).toBeGreaterThan(1000)
    const shipped: Budget = JSON.parse(readFileSync(join(import.meta.dir, 'practices-budget.json'), 'utf8'))
    expect(shipped.total).toBeGreaterThan(0)
  })
})
