import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clampListHeight,
  DEFAULT_LIST_HEIGHT,
  fileCountsText,
  fileTree,
  folderPaths,
  parseListHeight,
  rangeHashes,
  toggleHash
} from '../src/renderer/src/lib/graphSelection'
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

test('toggleHash adds and removes one commit, and keeps the anchor in the selection', () => {
  assert.deepEqual(toggleHash([], 'a'), { hashes: ['a'], anchor: 'a' })
  assert.deepEqual(toggleHash(['a'], 'c'), { hashes: ['a', 'c'], anchor: 'c' })
  assert.deepEqual(toggleHash(['a', 'c'], 'c'), { hashes: ['a'], anchor: 'a' })
  assert.deepEqual(toggleHash(['a'], 'a'), { hashes: [], anchor: null })
})

const files = [
  { path: 'README.md', kind: 'modified' as const },
  { path: 'src/main/ipc.ts', kind: 'modified' as const },
  { path: 'src/lib/split.ts', kind: 'added' as const },
  { path: 'docs/DECISIONS.md', kind: 'modified' as const }
]

test('fileCountsText gives the total and only the kinds that occur', () => {
  assert.equal(fileCountsText(files), '4 files changed: 3 modified, 1 added')
  assert.equal(fileCountsText(files.slice(0, 1)), '1 file changed: 1 modified')
  assert.equal(fileCountsText([]), 'No file changes')
})

test('fileTree groups files by folder with counts, folders sorted by name', () => {
  const root = fileTree(files)
  assert.deepEqual(
    root.folders.map((f) => f.path),
    ['docs', 'src']
  )
  assert.deepEqual(
    root.files.map((f) => f.path),
    ['README.md']
  )
  const src = root.folders[1]
  assert.deepEqual(src.counts, { added: 1, modified: 1, deleted: 0, renamed: 0 })
  assert.deepEqual(
    src.folders.map((f) => f.path),
    ['src/lib', 'src/main']
  )
  assert.deepEqual(folderPaths(root), ['docs', 'src', 'src/lib', 'src/main'])
})

test('clampListHeight keeps both lists at least 80px tall', () => {
  assert.equal(clampListHeight(10, 500), 80)
  assert.equal(clampListHeight(480, 500), 420)
  assert.equal(clampListHeight(200.4, 500), 200)
  assert.equal(clampListHeight(200, 120), 80)
})

test('parseListHeight falls back to 240 for a missing or broken value', () => {
  assert.equal(parseListHeight(null), DEFAULT_LIST_HEIGHT)
  assert.equal(parseListHeight(''), DEFAULT_LIST_HEIGHT)
  assert.equal(parseListHeight('abc'), DEFAULT_LIST_HEIGHT)
  assert.equal(parseListHeight('300'), 300)
  assert.equal(parseListHeight('5'), 80)
})
