import type { ProfileInfo } from '../../../shared/types'

// Bump the version when `ProfileInfo` changes shape, so old entries are ignored.
export const profileCacheKey = (accountId: string): string => `profile:v1:${accountId}`

/** A stored profile, or `null` when it is missing or not a profile. No DOM: runs under tsx. */
export function parseCachedProfile(raw: string | null): ProfileInfo | null {
  if (!raw) return null
  try {
    const v: unknown = JSON.parse(raw)
    // shortcut: checks only the fields Home reads first, upgrade by bumping the key version.
    if (v && typeof v === 'object' && 'username' in v && Array.isArray((v as ProfileInfo).repos))
      return v as ProfileInfo
  } catch {
    // Unreadable: treat as no cache.
  }
  return null
}
