import type { Contributor } from '../../../shared/types'

/** `12345+login@users.noreply.github.com` (or the old `login@…`): the avatar GitHub serves for it. */
export function noreplyAvatar(email: string): string | undefined {
  const m = /^(?:(\d+)\+)?([A-Za-z0-9-]+)@users\.noreply\.github\.com$/i.exec(email.trim())
  if (!m) return undefined
  return m[1]
    ? `https://avatars.githubusercontent.com/u/${m[1]}?s=48`
    : `https://github.com/${m[2]}.png?size=48`
}

/**
 * Contributor avatars by lower-cased email. Hosts that give no email (GitHub) add nothing, so
 * `self` (the repo's own `user.email` with the connected account's photo) covers the user's commits.
 */
export function avatarMap(
  contributors: readonly Contributor[] | undefined,
  self?: { email?: string; avatarUrl?: string }
): Map<string, string> {
  const map = new Map<string, string>()
  if (self?.email && self.avatarUrl) map.set(self.email.trim().toLowerCase(), self.avatarUrl)
  for (const c of contributors ?? []) {
    if (c.email && c.avatarUrl && !map.has(c.email.trim().toLowerCase()))
      map.set(c.email.trim().toLowerCase(), c.avatarUrl)
  }
  return map
}

/** The host's picture for a commit author, or undefined: exact email only, never a guess by name. */
export function avatarFor(email: string, map: ReadonlyMap<string, string>): string | undefined {
  const key = email.trim().toLowerCase()
  return key ? (noreplyAvatar(key) ?? map.get(key)) : undefined
}

/** A 5x5 mirrored pattern, 25 flags row by row, the same for the same seed. */
export function identiconCells(seed: string): boolean[] {
  let h = 2166136261
  for (const ch of seed.trim().toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0
  const cells: boolean[] = []
  for (let row = 0; row < 5; row++) {
    const left = [0, 1, 2].map((col) => ((h >>> (row * 3 + col)) & 1) === 1)
    cells.push(left[0], left[1], left[2], left[1], left[0])
  }
  return cells
}
