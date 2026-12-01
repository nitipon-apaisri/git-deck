// What a scope showed when it was left, so coming back restores it. Pure, no DOM.
import { defaultSplit, parseSplit, serializeSplit, type SplitState } from './splitState'

export interface ScopeView {
  split: SplitState
  overviewOn: boolean
  homeOn: boolean
}

/** Oldest entries go first, so deleted projects do not pile up. */
const MAX_VIEWS = 50

function readMap(raw: string | null): Record<string, unknown> {
  try {
    const value: unknown = raw === null ? null : JSON.parse(raw)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** The stored map with `view` set for `scopeId`, as a string to store. */
export function saveView(raw: string | null, scopeId: string, view: ScopeView): string {
  const map = readMap(raw)
  delete map[scopeId] // re-insert last, so it counts as the newest
  map[scopeId] = {
    split: serializeSplit(view.split),
    overviewOn: view.overviewOn,
    homeOn: view.homeOn
  }
  const ids = Object.keys(map)
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_VIEWS))) delete map[old]
  return JSON.stringify(map)
}

/**
 * The saved view for `scopeId`, or `null` when there is none. A pane whose repository is
 * not in `repoKeys` is emptied (`null` keeps every repository, for "All repositories").
 */
export function loadView(
  raw: string | null,
  scopeId: string,
  repoKeys: readonly string[] | null
): ScopeView | null {
  const entry = readMap(raw)[scopeId]
  if (typeof entry !== 'object' || entry === null) return null
  const { split, overviewOn, homeOn } = entry as Record<string, unknown>
  if (typeof split !== 'string') return null
  const state = parseSplit(split)
  const allowed = repoKeys === null ? null : new Set(repoKeys)
  const clean = structuredClone(state)
  for (const pane of clean.panes) {
    if (allowed && pane.repoKey !== null && !allowed.has(pane.repoKey)) {
      pane.repoKey = null
      pane.tab = defaultSplit().panes[0].tab
    }
  }
  return { split: clean, overviewOn: overviewOn === true, homeOn: homeOn === true }
}
