import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  inTagTab,
  remoteFormProblem,
  sameUrlRemote,
  upstreamRemote,
  resetModeHint,
  tagDetail,
  tagKind,
  tagRows,
  tagStartLabel
} from '../src/renderer/src/lib/historyView'

test('tags are described by kind, commit and message', () => {
  assert.equal(tagKind({ annotated: true }), 'annotated')
  assert.equal(tagKind({ annotated: false }), 'lightweight')
  assert.equal(
    tagDetail({ annotated: true, hash: 'abcdef0123456', message: 'Release one' }),
    'annotated · abcdef0 · Release one'
  )
  assert.equal(
    tagDetail({ annotated: false, hash: 'abcdef0123456', message: null }),
    'lightweight · abcdef0'
  )
})

test('a new tag says where it points', () => {
  assert.equal(tagStartLabel('abcdef0123456'), 'abcdef0')
  assert.equal(tagStartLabel(null), 'the current commit')
})

test('each reset mode says what happens to the changes', () => {
  assert.match(resetModeHint('soft'), /staged/)
  assert.match(resetModeHint('mixed'), /unstaged/)
  assert.match(resetModeHint('hard'), /discards/)
})

test('the remote form catches an empty field, a space and a token in the URL', () => {
  assert.match(remoteFormProblem('', 'https://example.com/x.git') ?? '', /name/)
  assert.match(remoteFormProblem('a b', 'https://example.com/x.git') ?? '', /spaces/)
  assert.match(remoteFormProblem('origin', '') ?? '', /URL/)
  assert.match(remoteFormProblem('origin', 'https://tok@example.com/x.git') ?? '', /token/)
  assert.equal(remoteFormProblem('origin', 'https://example.com/x.git'), null)
  assert.equal(remoteFormProblem(' origin ', ' git@example.com:me/x.git '), null)
})

test('a new remote URL is matched against existing ones across https, ssh and scp forms', () => {
  const remotes = [{ name: 'origin', url: 'https://github.com/Me/deck.git' }]
  assert.equal(sameUrlRemote('git@github.com:Me/deck', remotes), 'origin')
  assert.equal(sameUrlRemote('ssh://git@GitHub.com/Me/deck.git/', remotes), 'origin')
  assert.equal(sameUrlRemote(' https://github.com/Me/deck ', remotes), 'origin')
  assert.equal(sameUrlRemote('https://github.com/me/deck.git', remotes), null)
  assert.equal(sameUrlRemote('https://github.com/Me/other.git', remotes), null)
  assert.equal(sameUrlRemote('', remotes), null)
})

test('the remote in use is the one the upstream lives on, longest name first', () => {
  assert.equal(upstreamRemote('origin/main', ['origin', 'upstream']), 'origin')
  assert.equal(upstreamRemote('team/a/main', ['team', 'team/a']), 'team/a')
  assert.equal(upstreamRemote('originx/main', ['origin']), null)
  assert.equal(upstreamRemote(null, ['origin']), null)
})

test('tag rows mark where each tag lives and list remote-only tags last', () => {
  const tag = (name: string, hash: string) => ({
    name,
    hash,
    annotated: false,
    message: null,
    createdAt: 0
  })
  const local = [tag('v3', 'c'), tag('v2', 'b'), tag('wip', 'w')]
  assert.deepEqual(
    tagRows(local, null).map((r) => r.sync),
    [null, null, null]
  )
  const rows = tagRows(local, { v3: 'c', v2: 'x', 'v1.9': 'a', 'v1.10': 'd' })
  assert.deepEqual(
    rows.map((r) => [r.name, r.sync]),
    [
      ['v3', 'pushed'],
      ['v2', 'differs'],
      ['wip', 'local'],
      ['v1.10', 'remote'],
      ['v1.9', 'remote']
    ]
  )
  assert.equal(rows[3].tag, null)
  const names = (tab: 'all' | 'local' | 'remote') =>
    rows.filter((r) => inTagTab(r, tab)).map((r) => r.name)
  assert.deepEqual(names('local'), ['v2', 'wip'])
  assert.deepEqual(names('remote'), ['v3', 'v2', 'v1.10', 'v1.9'])
  assert.equal(names('all').length, 5)
})
