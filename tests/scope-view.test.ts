// Per-scope view memory: saveView and loadView are pure.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadView, saveView } from '../src/renderer/src/lib/scopeView'
import { defaultSplit, splitReducer } from '../src/renderer/src/lib/splitState'

const split = splitReducer(defaultSplit(), { type: 'open', repoKey: 'a:1', tab: 'changes' })
const view = { split, overviewOn: false, homeOn: false }

test('a saved view comes back with its repo and tab', () => {
  const raw = saveView(null, 'p1', view)
  const back = loadView(raw, 'p1', ['a:1'])
  assert.equal(back?.split.panes[0].repoKey, 'a:1')
  assert.equal(back?.split.panes[0].tab, 'changes')
})

test('a scope never saved has no view, and garbage is ignored', () => {
  assert.equal(loadView(null, 'p1', null), null)
  assert.equal(loadView('not json', 'p1', null), null)
  assert.equal(loadView(saveView('{{', 'p2', view), 'p1', null), null)
})

test('a repo that left the project is emptied, all-scope keeps every repo', () => {
  const raw = saveView(null, 'p1', view)
  assert.equal(loadView(raw, 'p1', ['a:2'])?.split.panes[0].repoKey, null)
  assert.equal(loadView(raw, 'p1', null)?.split.panes[0].repoKey, 'a:1')
})

test('the overview flag is kept and old scopes are capped', () => {
  let raw = saveView(null, 's0', { ...view, overviewOn: true })
  assert.equal(loadView(raw, 's0', null)?.overviewOn, true)
  for (let i = 1; i <= 50; i++) raw = saveView(raw, `s${i}`, view)
  assert.equal(loadView(raw, 's0', null), null)
  assert.notEqual(loadView(raw, 's50', null), null)
})
