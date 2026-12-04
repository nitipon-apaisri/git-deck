import assert from 'node:assert/strict'
import { test } from 'node:test'
import { topLanguages, wrappedStats, yearDays } from '../src/shared/wrapped'

const at = (iso: string): Date => new Date(`${iso}T12:00:00Z`)

test('yearDays runs from 1 January to today, leap years included', () => {
  assert.deepEqual(yearDays(at('2026-01-01'), new Map([['2026-01-01', 2]])), [
    { date: '2026-01-01', count: 2 }
  ])
  assert.equal(yearDays(at('2028-03-01'), new Map()).length, 61)
})

test('wrappedStats: streaks cross months, a single day counts as 1', () => {
  const days = yearDays(
    at('2026-02-10'),
    new Map([
      ['2026-01-30', 1],
      ['2026-01-31', 1],
      ['2026-02-01', 1],
      ['2026-02-05', 9]
    ])
  )
  assert.deepEqual(wrappedStats(days), {
    longest: 3,
    average: 2,
    busiestDay: 'Thursday',
    busiestMonth: 'February'
  })
})

test('wrappedStats with no commits', () => {
  assert.deepEqual(wrappedStats(yearDays(at('2026-01-03'), new Map())), {
    longest: 0,
    average: 0,
    busiestDay: null,
    busiestMonth: null
  })
})

test('topLanguages weights shares by commits and reads only the 5 busiest repos', () => {
  const repos: Parameters<typeof topLanguages>[0] = [
    { commits: 100, languages: { TypeScript: 900, CSS: 100 } },
    { commits: 50, languages: { Go: 10 } },
    ...Array.from({ length: 3 }, () => ({ commits: 20, languages: { Shell: 1 } })),
    { commits: 1, languages: { Rust: 1 } }
  ]
  assert.deepEqual(topLanguages(repos), ['TypeScript', 'Shell', 'Go'])
  assert.deepEqual(topLanguages([{ commits: 3, languages: {} }]), [])
})
