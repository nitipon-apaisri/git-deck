import assert from 'node:assert/strict'
import { test } from 'node:test'
import { highlightLines, languageOf, MAX_HIGHLIGHT_CHARS } from '../src/renderer/src/lib/highlight'
import {
  checksOf,
  mergeLayout,
  outputStart,
  sideState,
  toggleSide,
  toggleSideAll
} from '../src/renderer/src/lib/mergeView'
import { resolvedLines, parseConflicts } from '../src/shared/conflict'
import type { ConflictChoice, ConflictFile } from '../src/shared/types'

const text = [
  'top',
  '<<<<<<< HEAD',
  'mine',
  '=======',
  'yours',
  'more yours',
  '>>>>>>> feature',
  'mid',
  '<<<<<<< HEAD',
  '=======',
  '>>>>>>> feature',
  'end',
  ''
].join('\n')

function fileOf(source = text): ConflictFile {
  const parsed = parseConflicts(source)
  return {
    path: 'f.ts',
    kind: 'both-modified',
    unsupported: null,
    detail: null,
    eol: parsed.eol,
    finalNewline: parsed.finalNewline,
    segments: parsed.segments,
    fingerprint: 'a'.repeat(40),
    actions: ['ours', 'theirs', 'mark-resolved'],
    operation: 'merge',
    labels: { ours: 'main', theirs: 'feature' }
  }
}

test('mergeLayout lines A and B up row for row, padding the shorter side', () => {
  const { a, b, rows, starts } = mergeLayout(fileOf())
  assert.deepEqual(a, ['top', 'mine', 'mid', 'end'])
  assert.deepEqual(b, ['top', 'yours', 'more yours', 'mid', 'end'])
  assert.deepEqual(starts, [1, 4])
  assert.deepEqual(
    rows.map((r) => [r.a?.line ?? '-', r.b?.line ?? '-', r.region ?? '.', r.first ? 'F' : '']),
    [
      [0, 0, '.', ''],
      [1, 1, 0, 'F'],
      ['-', 2, 0, ''],
      [2, 3, '.', ''],
      // A conflict empty on both sides still gets a row, for its boxes.
      ['-', '-', 1, 'F'],
      [3, 4, '.', '']
    ]
  )
})

test('mergeLayout drops the carriage return of CRLF lines', () => {
  const { a } = mergeLayout(fileOf(text.replaceAll('\n', '\r\n')))
  assert.deepEqual(a, ['top', 'mine', 'mid', 'end'])
})

test('the boxes follow the truth table, and both is A then B', () => {
  assert.equal(toggleSide(null, 'ours'), 'ours')
  assert.equal(toggleSide(null, 'theirs'), 'theirs')
  assert.equal(toggleSide('ours', 'theirs'), 'both')
  assert.equal(toggleSide('both', 'ours'), 'theirs')
  assert.equal(toggleSide('ours', 'ours'), null)
  // The ancestor or edited text ticks neither box; a tick replaces it.
  assert.deepEqual(checksOf('base'), { ours: false, theirs: false })
  assert.equal(toggleSide({ text: 'x' }, 'theirs'), 'theirs')
})

test('the header box takes a side everywhere, or drops it when all have it', () => {
  const some: ConflictChoice[] = ['ours', null, 'theirs']
  assert.equal(sideState(some, 'ours'), 'mixed')
  assert.deepEqual(toggleSideAll(some, 'ours'), ['ours', 'ours', 'both'])
  const all: ConflictChoice[] = ['ours', 'both']
  assert.equal(sideState(all, 'ours'), true)
  assert.deepEqual(toggleSideAll(all, 'ours'), [null, 'theirs'])
  assert.equal(sideState([null], 'theirs'), false)
})

test('outputStart finds where a conflict lands in Output', () => {
  const parsed = parseConflicts(text)
  const lines = resolvedLines(parsed, ['theirs', null])
  assert.equal(outputStart(lines, 0), 1)
  assert.equal(lines[outputStart(lines, 1)].text, '<<<<<<< HEAD')
  // The first conflict resolved to nothing: point at what comes next.
  const emptied = resolvedLines(parsed, [{ text: '' }, 'ours'])
  assert.equal(outputStart(emptied, 0), emptied.length - 1)
})

test('languageOf picks a language by extension', () => {
  assert.equal(languageOf('src/app.tsx'), 'typescript')
  assert.equal(languageOf('a/b/README.MD'), 'markdown')
  assert.equal(languageOf('notes.txt'), null)
  assert.equal(languageOf('.gitignore'), null)
})

test('highlightLines escapes text and keeps one entry per line', () => {
  assert.deepEqual(highlightLines(['<script>&'], null), ['&lt;script&gt;&amp;'])
  const html = highlightLines(['const a = "<b>"'], 'typescript')
  assert.equal(html.length, 1)
  assert.ok(!html[0].includes('<b>'))
  assert.ok(html[0].includes('hljs-keyword'))
})

test('a block comment over several lines is coloured on each line', () => {
  const html = highlightLines(['/* one', 'two */', 'x'], 'javascript')
  assert.equal(html.length, 3)
  assert.match(html[0], /^<span class="hljs-comment">.*<\/span>$/)
  assert.match(html[1], /^<span class="hljs-comment">two \*\/<\/span>$/)
  assert.equal(html[2], 'x')
})

test('text past the limit stays plain', () => {
  const big = ['x'.repeat(MAX_HIGHLIGHT_CHARS + 1)]
  assert.deepEqual(highlightLines(big, 'javascript'), big)
})
