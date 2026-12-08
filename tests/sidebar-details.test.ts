import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clampRatio, DEFAULT_RATIO, parseRatio } from '../src/renderer/src/lib/detailsSplit'

test('clampRatio keeps the repo list between 30% and 85%', () => {
  assert.equal(clampRatio(10), 30)
  assert.equal(clampRatio(99), 85)
  assert.equal(clampRatio(62.6), 63)
})

test('parseRatio falls back to 70 for a missing or broken value', () => {
  assert.equal(parseRatio(null), DEFAULT_RATIO)
  assert.equal(parseRatio(''), DEFAULT_RATIO)
  assert.equal(parseRatio('abc'), DEFAULT_RATIO)
  assert.equal(parseRatio('55'), 55)
  assert.equal(parseRatio('5'), 30)
})
