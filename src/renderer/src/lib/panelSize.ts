/** The panels the user can resize. Widths are in px, the height below the graph in percent. */
export const PANEL_SIZES = {
  sidebar: { key: 'gitdeck.sidebarWidth', min: 240, max: 480, initial: 300 },
  detailWidth: { key: 'gitdeck.detailWidth', min: 280, max: 640, initial: 360 },
  // The 160px floor is in the grid template: a percent cannot express it.
  detailHeight: { key: 'gitdeck.detailHeight', min: 1, max: 70, initial: 40 }
} as const

/** What the graph keeps beside a panel. */
export const GRAPH_MIN_WIDTH = 360

export type PanelKind = keyof typeof PANEL_SIZES

export function clampPanelSize(kind: PanelKind, value: number): number {
  const { min, max } = PANEL_SIZES[kind]
  return Math.round(Math.min(max, Math.max(min, value)))
}

/** A stored size, or the default when it is missing or not a number. */
export function parsePanelSize(kind: PanelKind, raw: string | null): number {
  const value = raw === null || raw === '' ? NaN : Number(raw)
  return Number.isFinite(value) ? clampPanelSize(kind, value) : PANEL_SIZES[kind].initial
}
