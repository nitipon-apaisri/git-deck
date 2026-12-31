import type { TouchedFile } from '../../../shared/types'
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

/** A click on a row: alone, with Cmd or Ctrl (`toggle`), or with Shift (`range`). */
export type SelectHow = 'one' | 'toggle' | 'range'

/** Adds or removes one commit. `anchor` is always one of `hashes`, `null` when none is left. */
export function toggleHash(
  current: readonly string[],
  hash: string
): { hashes: string[]; anchor: string | null } {
  if (!current.includes(hash)) return { hashes: [...current, hash], anchor: hash }
  const hashes = current.filter((h) => h !== hash)
  return { hashes, anchor: hashes.at(-1) ?? null }
}

type Kind = TouchedFile['kind']
const KINDS: readonly Kind[] = ['modified', 'added', 'deleted', 'renamed']

/** How many files of each kind. */
export function kindCounts(files: readonly TouchedFile[]): Record<Kind, number> {
  const counts = { added: 0, modified: 0, deleted: 0, renamed: 0 }
  for (const f of files) counts[f.kind]++
  return counts
}

/** "16 files changed: 13 modified, 3 added", naming only the kinds that occur. */
export function fileCountsText(files: readonly TouchedFile[]): string {
  if (files.length === 0) return 'No file changes'
  const counts = kindCounts(files)
  const parts = KINDS.filter((k) => counts[k] > 0).map((k) => `${counts[k]} ${k}`)
  return `${files.length} ${files.length === 1 ? 'file' : 'files'} changed: ${parts.join(', ')}`
}

export interface FileFolder {
  name: string
  /** `src/main`, without a trailing slash; `''` for the root. */
  path: string
  folders: FileFolder[]
  files: TouchedFile[]
  /** Every file under it, at any depth. */
  counts: Record<Kind, number>
}

/** Files grouped by folder, folders first, each level sorted by name. */
export function fileTree(files: readonly TouchedFile[]): FileFolder {
  const root: FileFolder = { name: '', path: '', folders: [], files: [], counts: kindCounts([]) }
  for (const file of files) {
    let at = root
    at.counts[file.kind]++
    const dirs = file.path.split('/').slice(0, -1)
    for (const name of dirs) {
      let next = at.folders.find((f) => f.name === name)
      if (!next) {
        next = {
          name,
          path: at.path ? `${at.path}/${name}` : name,
          folders: [],
          files: [],
          counts: kindCounts([])
        }
        at.folders.push(next)
      }
      next.counts[file.kind]++
      at = next
    }
    at.files.push(file)
  }
  const sort = (folder: FileFolder): void => {
    folder.folders.sort((x, y) => (x.name < y.name ? -1 : 1))
    folder.files.sort((x, y) => (x.path < y.path ? -1 : 1))
    folder.folders.forEach(sort)
  }
  sort(root)
  return root
}

/** Every folder path in the tree, for Expand all. */
export function folderPaths(folder: FileFolder): string[] {
  return folder.folders.flatMap((f) => [f.path, ...folderPaths(f)])
}

/** Where the multi-commit panel keeps the commit list's height, in px. */
export const LIST_HEIGHT_KEY = 'gitdeck.multiCommitListHeight'
export const DEFAULT_LIST_HEIGHT = 240
/** Neither the commit list nor the file list goes below about two rows. */
export const MIN_PART = 80

/** A list height that leaves `room` px (list plus files) room for the file list too. */
export function clampListHeight(value: number, room: number): number {
  return Math.round(Math.max(MIN_PART, Math.min(value, room - MIN_PART)))
}

/** A stored height, or the default when it is missing or not a number. */
export function parseListHeight(raw: string | null): number {
  const value = raw === null || raw === '' ? NaN : Number(raw)
  return Number.isFinite(value) ? Math.max(MIN_PART, Math.round(value)) : DEFAULT_LIST_HEIGHT
}
