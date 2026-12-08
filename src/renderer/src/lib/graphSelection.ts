import { WIP_HASH } from './graphView'

/**
 * The commits from `anchor` to `end`, in graph order (newest first). The WIP row is never
 * part of a range. Empty when either end is not loaded.
 */
export function rangeHashes(
  rows: readonly { commit: { hash: string } }[],
  anchor: string | null,
  end: string | null
): string[] {
  const a = rows.findIndex((r) => r.commit.hash === anchor)
  const b = rows.findIndex((r) => r.commit.hash === end)
  if (a < 0 || b < 0) return []
  return rows
    .slice(Math.min(a, b), Math.max(a, b) + 1)
    .map((r) => r.commit.hash)
    .filter((h) => h !== WIP_HASH)
}

/** "16 files changed: 13 modified, 3 added", naming only the kinds that occur. */
export function fileCountsText(c: {
  added: number
  modified: number
  deleted: number
  renamed: number
}): string {
  const parts = [
    [c.modified, 'modified'],
    [c.added, 'added'],
    [c.deleted, 'deleted'],
    [c.renamed, 'renamed']
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, label]) => `${n} ${label}`)
  const total = c.added + c.modified + c.deleted + c.renamed
  if (total === 0) return 'No file changes'
  return `${total} ${total === 1 ? 'file' : 'files'} changed: ${parts.join(', ')}`
}
