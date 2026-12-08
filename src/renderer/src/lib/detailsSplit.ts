/** Where the sidebar keeps the repo list's share of the height, in percent. */
export const DETAILS_RATIO_KEY = 'gitdeck.sidebarDetailsRatio'
export const DEFAULT_RATIO = 70
const MIN_RATIO = 30
const MAX_RATIO = 85

/** The repo list keeps 30% to 85%, so neither half can vanish. */
export function clampRatio(value: number): number {
  return Math.round(Math.min(MAX_RATIO, Math.max(MIN_RATIO, value)))
}

/** A stored ratio, or the default when it is missing or not a number. */
export function parseRatio(raw: string | null): number {
  const value = raw === null ? NaN : Number(raw)
  return Number.isFinite(value) && raw !== '' ? clampRatio(value) : DEFAULT_RATIO
}
