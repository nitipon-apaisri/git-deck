// Pure: words for the Tags and Remotes dialogs and the history operations.
import type { LocalRemote, TagEntry } from '../../../shared/types'

/** `annotated` or `lightweight`, for the small label on a tag row. */
export function tagKind(tag: Pick<TagEntry, 'annotated'>): string {
  return tag.annotated ? 'annotated' : 'lightweight'
}

/** Under a tag's name: its kind, the commit it points at, and the message of an annotated tag. */
export function tagDetail(tag: Pick<TagEntry, 'annotated' | 'hash' | 'message'>): string {
  const parts = [tagKind(tag), tag.hash.slice(0, 7)]
  if (tag.message) parts.push(tag.message)
  return parts.join(' · ')
}

/** Where a new tag points, in words for the dialog description. */
export function tagStartLabel(hash: string | null): string {
  return hash ? hash.slice(0, 7) : 'the current commit'
}

/** The words for a reset in the graph menu and in messages. */
export function resetModeHint(mode: 'soft' | 'mixed' | 'hard'): string {
  switch (mode) {
    case 'soft':
      return 'Moves the branch. Your changes stay staged.'
    case 'mixed':
      return 'Moves the branch. Your changes stay in the files, unstaged.'
    case 'hard':
      return 'Moves the branch and discards every change to tracked files.'
  }
}

/**
 * A quick check before the round trip, so an obvious slip shows beside the field. Git and main
 * have the last word: they reject anything this lets through.
 */
export function remoteFormProblem(name: string, url: string): string | null {
  const n = name.trim()
  const u = url.trim()
  if (!n) return 'Give the remote a name, for example origin.'
  if (/\s/.test(n)) return 'A remote name cannot contain spaces.'
  if (!u) return 'Enter the remote URL.'
  if (/^https?:\/\/[^/]*@/i.test(u)) {
    return 'Leave the username and token out of the URL. Sign in with an account instead.'
  }
  return null
}

/** A URL reduced to host and path, so https, ssh and scp forms of one repository compare equal. */
function remoteKey(url: string): string {
  let u = url.trim()
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i
  const scp = !scheme.test(u)
  u = u.replace(scheme, '').replace(/^[^@/]*@/, '')
  if (scp) u = u.replace(':', '/')
  u = u.replace(/\/+$/, '').replace(/\.git$/i, '')
  const slash = u.indexOf('/')
  return slash < 0 ? u.toLowerCase() : u.slice(0, slash).toLowerCase() + u.slice(slash)
}

/** The first remote whose URL points where `url` does, or `null`. Git allows it, so this only warns. */
export function sameUrlRemote(url: string, remotes: readonly LocalRemote[]): string | null {
  if (!url.trim()) return null
  const key = remoteKey(url)
  return remotes.find((r) => remoteKey(r.url) === key)?.name ?? null
}

/** The remote an upstream like `origin/main` lives on. The longest name wins, as names may hold `/`. */
export function upstreamRemote(upstream: string | null, names: readonly string[]): string | null {
  if (!upstream) return null
  return names
    .filter((n) => upstream.startsWith(`${n}/`))
    .reduce<string | null>((best, n) => (best && best.length >= n.length ? best : n), null)
}

/** Where a tag lives: only here, pushed, on the remote at another commit, or only on the remote. */
export type TagSync = 'local' | 'pushed' | 'differs' | 'remote'

export interface TagRow {
  name: string
  hash: string
  /** `null` while the remote is unknown (not read yet, failed, or no remote). */
  sync: TagSync | null
  /** The local tag; `null` for a tag only on the remote. */
  tag: TagEntry | null
}

export type TagTab = 'all' | 'local' | 'remote'

/** Local tags in their order, then tags only on the remote, newest version first. */
export function tagRows(local: TagEntry[], remote: Record<string, string> | null): TagRow[] {
  const rows: TagRow[] = local.map((tag) => {
    const there = remote ? remote[tag.name] : undefined
    const sync: TagSync | null = !remote
      ? null
      : there === undefined
        ? 'local'
        : there === tag.hash
          ? 'pushed'
          : 'differs'
    return { name: tag.name, hash: tag.hash, sync, tag }
  })
  if (!remote) return rows
  const mine = new Set(local.map((t) => t.name))
  const only = Object.keys(remote)
    .filter((name) => !mine.has(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  return [
    ...rows,
    ...only.map((name) => ({ name, hash: remote[name], sync: 'remote' as const, tag: null }))
  ]
}

/** A tag at another commit on the remote is in both tabs: its local copy is not pushed. */
export function inTagTab(row: TagRow, tab: TagTab): boolean {
  if (tab === 'all') return true
  if (tab === 'local') return row.sync === 'local' || row.sync === 'differs'
  return row.sync === 'pushed' || row.sync === 'differs' || row.sync === 'remote'
}
