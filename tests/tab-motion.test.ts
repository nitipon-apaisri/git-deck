import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tabDirection } from '../src/renderer/src/lib/tabMotion'

test('tabDirection follows the dock order', () => {
  assert.equal(tabDirection('overview', 'graph'), 1)
  assert.equal(tabDirection('info', 'graph'), -1)
  assert.equal(tabDirection('graph', 'graph'), 0)
  assert.equal(tabDirection('graph', 'file'), 1)
  assert.equal(tabDirection('file', 'info'), -1)
})
