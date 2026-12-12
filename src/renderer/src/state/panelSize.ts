import { useSyncExternalStore } from 'react'
import { clampPanelSize, PANEL_SIZES, parsePanelSize, type PanelKind } from '../lib/panelSize'
import { readStored, writeStored } from './storage'

// Shared, so a drag in one Split View pane moves the other one too.
const sizes = new Map<PanelKind, number>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function read(kind: PanelKind): number {
  let size = sizes.get(kind)
  if (size === undefined) {
    size = parsePanelSize(kind, readStored(PANEL_SIZES[kind].key))
    sizes.set(kind, size)
  }
  return size
}

function save(kind: PanelKind, value: number): void {
  const size = clampPanelSize(kind, value)
  sizes.set(kind, size)
  writeStored(PANEL_SIZES[kind].key, String(size))
  listeners.forEach((listener) => listener())
}

/** The saved size of a panel and how to change it. */
export function usePanelSize(kind: PanelKind): [number, (value: number) => void] {
  const size = useSyncExternalStore(subscribe, () => read(kind))
  return [size, (value) => save(kind, value)]
}
