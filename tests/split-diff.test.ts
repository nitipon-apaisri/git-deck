// Side-by-side diff: pairLines is pure.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pairLines } from '../src/renderer/src/lib/splitDiff'
import type { DiffLine } from '../src/shared/types'

const l = (type: DiffLine['type'], text: string): DiffLine => ({
  type,
  text,
  oldNo: null,
  newNo: null
})

test('a replace pairs row by row and pads the shorter side', () => {
  const rows = pairLines([
    l('del', 'a'),
    l('del', 'b'),
    l('add', 'x'),
    l('add', 'y'),
    l('add', 'z')
  ])
  assert.deepEqual(
    rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null]),
    [
      ['a', 'x'],
      ['b', 'y'],
      [null, 'z']
    ]
  )
})

test('pure adds, pure deletes and context', () => {
  const rows = pairLines([l('context', 'c'), l('add', 'n'), l('context', 'd'), l('del', 'o')])
  assert.deepEqual(
    rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null]),
    [
      ['c', 'c'],
      [null, 'n'],
      ['d', 'd'],
      ['o', null]
    ]
  )
})

test('a note spans both sides', () => {
  const [row] = pairLines([l('note', 'No newline at end of file')])
  assert.equal(row.left, row.right)
})
