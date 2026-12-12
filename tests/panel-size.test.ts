import assert from 'node:assert/strict'
import { test } from 'node:test'
import { clampPanelSize, parsePanelSize } from '../src/renderer/src/lib/panelSize'

test('clampPanelSize keeps each panel inside its limits', () => {
  assert.equal(clampPanelSize('sidebar', 10), 240)
  assert.equal(clampPanelSize('sidebar', 9999), 480)
  assert.equal(clampPanelSize('detailWidth', 100), 280)
  assert.equal(clampPanelSize('detailWidth', 700), 640)
  assert.equal(clampPanelSize('detailHeight', 95), 70)
  assert.equal(clampPanelSize('sidebar', 312.6), 313)
})

test('parsePanelSize falls back to the default for a missing or broken value', () => {
  assert.equal(parsePanelSize('sidebar', null), 300)
  assert.equal(parsePanelSize('detailWidth', ''), 360)
  assert.equal(parsePanelSize('detailHeight', 'abc'), 40)
  assert.equal(parsePanelSize('sidebar', '350'), 350)
  assert.equal(parsePanelSize('sidebar', '5000'), 480)
})
