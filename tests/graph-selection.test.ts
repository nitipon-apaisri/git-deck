import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileCountsText, rangeHashes } from '../src/renderer/src/lib/graphSelection'
import { WIP_HASH } from '../src/renderer/src/lib/graphView'

const rows = [WIP_HASH, 'e', 'd', 'c', 'b', 'a'].map((hash) => ({ commit: { hash } }))

test('rangeHashes takes every row between the two ends, in graph order', () => {
  assert.deepEqual(rangeHashes(rows, 'd', 'b'), ['d', 'c', 'b'])
  assert.deepEqual(rangeHashes(rows, 'b', 'd'), ['d', 'c', 'b'])
  assert.deepEqual(rangeHashes(rows, 'c', 'c'), ['c'])
})

test('rangeHashes leaves out the WIP row and ends that are not loaded', () => {
  assert.deepEqual(rangeHashes(rows, WIP_HASH, 'd'), ['e', 'd'])
  assert.deepEqual(rangeHashes(rows, 'x', 'd'), [])
  assert.deepEqual(rangeHashes(rows, null, 'd'), [])
})

test('fileCountsText gives the total and only the kinds that occur', () => {
  assert.equal(
    fileCountsText({ added: 3, modified: 13, deleted: 0, renamed: 0 }),
    '16 files changed: 13 modified, 3 added'
  )
  assert.equal(
    fileCountsText({ added: 0, modified: 1, deleted: 0, renamed: 0 }),
    '1 file changed: 1 modified'
  )
  assert.equal(fileCountsText({ added: 0, modified: 0, deleted: 0, renamed: 0 }), 'No file changes')
})
