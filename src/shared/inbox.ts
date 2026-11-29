// Pure notification-inbox logic: no electron, no I/O. Entries hold text only, never a token or diff.
import type { NotifyEvent } from './types'

export const INBOX_CAP = 100

export interface InboxItem {
  id: string
  title: string
  body: string
  repoKey: string
  projectId: string
  /** ms since epoch */
  at: number
  read: boolean
  /** What happened, for the row icon. Items saved before this existed have none. */
  kind?: NotifyEvent | 'stopped'
}

/** Newest first, oldest dropped past the cap. */
export function appendItem(list: readonly InboxItem[], item: InboxItem): InboxItem[] {
  return [item, ...list].slice(0, INBOX_CAP)
}

export function markItemRead(list: readonly InboxItem[], id: string): InboxItem[] {
  return list.map((i) => (i.id === id ? { ...i, read: true } : i))
}

export function markAllItemsRead(list: readonly InboxItem[]): InboxItem[] {
  return list.map((i) => (i.read ? i : { ...i, read: true }))
}

/** Puts cleared items back among the current ones: newest first, capped. */
export function restoreItems(
  current: readonly InboxItem[],
  cleared: readonly InboxItem[]
): InboxItem[] {
  return [...current, ...cleared].sort((a, b) => b.at - a.at).slice(0, INBOX_CAP)
}
