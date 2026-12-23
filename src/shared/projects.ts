// Pure helpers: no electron, no I/O. Callers persist the returned values.
import { isNotifyEvent } from './notify'
import type { NotifyEvent, Project, ProjectSummary, RepoSummary } from './types'

export const PROJECT_COLORS = [
  'blue',
  'teal',
  'violet',
  'amber',
  'rose',
  'green',
  'pink',
  'gray'
] as const

// Feather-style line icons drawn for GitDeck (renderer maps each id to a glyph).
export const PROJECT_ICONS = [
  'folder',
  'rocket',
  'server',
  'layers',
  'box',
  'package',
  'code',
  'terminal',
  'database',
  'cloud',
  'globe',
  'cpu',
  'shield',
  'lock',
  'key',
  'zap',
  'star',
  'heart',
  'flag',
  'bookmark',
  'book',
  'briefcase',
  'home',
  'users',
  'tool',
  'settings',
  'activity',
  'bar-chart',
  'smartphone',
  'monitor'
] as const

export const DEFAULT_ICON = 'folder'
export const DEFAULT_COLOR = PROJECT_COLORS[0]
export const MAX_NAME_LENGTH = 60
const MAX_TOP_CONTRIBUTORS = 25

export interface ProjectInput {
  name: string
  icon?: string
  color?: string
  repoKeys?: string[]
}

export interface ProjectPatch {
  name?: string
  icon?: string
  color?: string
  notify?: NotifyEvent[]
}

export interface Clock {
  now(): number
  newId(): string
}

const systemClock: Clock = { now: () => Date.now(), newId: () => crypto.randomUUID() }

const unique = (keys: readonly string[]): string[] => [...new Set(keys)]

function isSingleEmoji(value: string): boolean {
  if (!/\p{Extended_Pictographic}/u.test(value)) return false
  const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)]
  return segments.length === 1
}

const IMAGE_PREFIX = 'data:image/png;base64,'
// base64 of the 8-byte PNG signature, without its padding.
const PNG_SIGNATURE_B64 = 'iVBORw0KGgo'
/** Largest stored image icon, decoded. The renderer draws it at 96px, so this is generous. */
export const MAX_ICON_IMAGE_BYTES = 64 * 1024

/** An uploaded or fetched image, stored as a small PNG data URL. SVG never gets here. */
export function isImageIcon(icon: string): boolean {
  if (!icon.startsWith(IMAGE_PREFIX)) return false
  const body = icon.slice(IMAGE_PREFIX.length)
  if (body.length % 4 !== 0 || !body.startsWith(PNG_SIGNATURE_B64)) return false
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return false
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0
  return (body.length / 4) * 3 - padding <= MAX_ICON_IMAGE_BYTES
}

export function isValidIcon(icon: string): boolean {
  return (
    (PROJECT_ICONS as readonly string[]).includes(icon) || isSingleEmoji(icon) || isImageIcon(icon)
  )
}

export function isValidColor(color: string): boolean {
  return (PROJECT_COLORS as readonly string[]).includes(color)
}

export function validateName(name: string, others: readonly Project[], selfId?: string): string {
  const trimmed = name.trim()
  if (trimmed.length < 1) throw new Error('Project name is required')
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new Error(`Project name must be at most ${MAX_NAME_LENGTH} characters`)
  }
  const lower = trimmed.toLowerCase()
  if (others.some((p) => p.id !== selfId && p.name.toLowerCase() === lower)) {
    throw new Error('A project with this name already exists')
  }
  return trimmed
}

export function createProject(
  existing: readonly Project[],
  input: ProjectInput,
  clock: Clock = systemClock
): Project {
  const name = validateName(input.name, existing)
  const icon = input.icon ?? DEFAULT_ICON
  const color = input.color ?? DEFAULT_COLOR
  if (!isValidIcon(icon)) throw new Error('Unknown project icon')
  if (!isValidColor(color)) throw new Error('Unknown project color')
  const now = clock.now()
  return {
    id: clock.newId(),
    name,
    icon,
    color,
    repoKeys: unique(input.repoKeys ?? []),
    createdAt: now,
    updatedAt: now
  }
}

export function updateProject(
  existing: readonly Project[],
  id: string,
  patch: ProjectPatch,
  clock: Clock = systemClock
): Project {
  const current = existing.find((p) => p.id === id)
  if (!current) throw new Error('Project not found')
  const name = patch.name === undefined ? current.name : validateName(patch.name, existing, id)
  const icon = patch.icon ?? current.icon
  const color = patch.color ?? current.color
  if (!isValidIcon(icon)) throw new Error('Unknown project icon')
  if (!isValidColor(color)) throw new Error('Unknown project color')
  const notify = patch.notify === undefined ? current.notify : checkNotify(patch.notify)
  return { ...current, name, icon, color, notify, updatedAt: clock.now() }
}

export function checkNotify(events: unknown): NotifyEvent[] {
  if (!Array.isArray(events) || !events.every(isNotifyEvent)) {
    throw new Error('Unknown notification event')
  }
  return unique(events) as NotifyEvent[]
}

export function addRepos(
  project: Project,
  repoKeys: readonly string[],
  clock: Clock = systemClock
): Project {
  return {
    ...project,
    repoKeys: unique([...project.repoKeys, ...repoKeys]),
    updatedAt: clock.now()
  }
}

export function removeRepos(
  project: Project,
  repoKeys: readonly string[],
  clock: Clock = systemClock
): Project {
  const drop = new Set(repoKeys)
  return {
    ...project,
    repoKeys: project.repoKeys.filter((k) => !drop.has(k)),
    updatedAt: clock.now()
  }
}

/** The same projects in the order of `ids`, which must name each of them exactly once. */
export function reorderProjects(projects: readonly Project[], ids: readonly string[]): Project[] {
  const left = new Map(projects.map((p) => [p.id, p]))
  const next: Project[] = []
  for (const id of Array.isArray(ids) ? ids : []) {
    const project = left.get(id)
    if (project) next.push(project)
    left.delete(id)
  }
  if (!Array.isArray(ids) || ids.length !== projects.length || left.size > 0) {
    throw new Error('Invalid project order')
  }
  return next
}

/** `ids` with `id` moved into the gap before position `beforeIndex` (`ids.length` is the end). */
export function moveProject(ids: readonly string[], id: string, beforeIndex: number): string[] {
  const from = ids.indexOf(id)
  if (from < 0) return [...ids]
  const next = ids.filter((other) => other !== id)
  next.splice(beforeIndex > from ? beforeIndex - 1 : beforeIndex, 0, id)
  return next
}

/** Remove every repo of a deleted account from all projects. Projects themselves stay. */
export function pruneAccount(projects: readonly Project[], accountId: string): Project[] {
  const prefix = `${accountId}:`
  return projects.map((p) => {
    const repoKeys = p.repoKeys.filter((k) => !k.startsWith(prefix))
    return repoKeys.length === p.repoKeys.length ? p : { ...p, repoKeys }
  })
}

export function aggregateProject(
  repoKeys: readonly string[],
  summaries: Readonly<Record<string, RepoSummary | undefined>>
): ProjectSummary {
  let loadedCount = 0
  let commits = 0
  let openChangeRequests = 0
  let lastMs: number | null = null
  let lastActivityAt: string | null = null
  let partial = false
  const people = new Set<string>()

  for (const key of repoKeys) {
    const s = summaries[key]
    if (!s) {
      partial = true
      continue
    }
    loadedCount++
    if (s.commitCount === null || s.contributorCount === null || s.openChangeRequests === null) {
      partial = true
    }
    commits += s.commitCount ?? 0
    openChangeRequests += s.openChangeRequests ?? 0
    for (const c of s.contributors.slice(0, MAX_TOP_CONTRIBUTORS)) {
      const id = c.email.trim().toLowerCase() || c.login.trim().toLowerCase()
      if (id) people.add(id)
    }
    if (s.lastActivityAt) {
      const ms = Date.parse(s.lastActivityAt)
      if (!Number.isNaN(ms) && (lastMs === null || ms > lastMs)) {
        lastMs = ms
        lastActivityAt = s.lastActivityAt
      }
    }
  }

  return {
    repoCount: repoKeys.length,
    loadedCount,
    commits,
    contributors: people.size,
    openChangeRequests,
    lastActivityAt,
    partial
  }
}
