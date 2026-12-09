import { countItems, getJson, getPage, getText, HttpError, paginate, postJson } from '../http'
import type {
  ChangeRequest,
  CheckState,
  ChecksInfo,
  Contributor,
  EventKind,
  CreateChangeRequestInput,
  LanguageShare,
  ProfileInfo,
  Repo,
  RepoActivity,
  RepoReadme,
  RepoSummary,
  Visibility
} from '../../shared/types'
import {
  ACTIVITY_DAYS,
  capReadme,
  countDates,
  fillDays,
  localDate,
  MAX_TAGS
} from '../../shared/overview'
import { topLanguages, yearDays, type WrappedData } from '../../shared/wrapped'
import { MAX_CONTRIBUTORS, MAX_LANGUAGES, type GitProvider, type VerifiedUser } from './types'
import { ok, required, sameOrigin, throwIfAllFailed } from './util'

interface GlUser {
  id: number
  username: string
  avatar_url?: string | null
  name?: string | null
  bio?: string | null
  web_url?: string
  followers?: number
  following?: number
}

interface GlEvent {
  action_name: string
  target_type?: string | null
  target_title?: string | null
  project_id?: number | null
  created_at: string
  push_data?: { commit_count?: number; ref?: string } | null
}

/** Events per day over the 365 days up to `today` (UTC), oldest first. */
export function eventHeatmap(
  events: readonly { created_at: string }[],
  today: Date
): NonNullable<ProfileInfo['heatmap']> {
  const counts = new Map<string, number>()
  for (const e of events) {
    const day = e.created_at.slice(0, 10)
    counts.set(day, (counts.get(day) ?? 0) + 1)
  }
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  const days = Array.from({ length: 365 }, (_, i) => {
    const date = new Date(end - (364 - i) * 86_400_000).toISOString().slice(0, 10)
    return { date, count: counts.get(date) ?? 0 }
  })
  return { source: 'events', total: days.reduce((n, d) => n + d.count, 0), days }
}

// The year is read in 12 date windows, each 100 per page and 10 pages: only a window busier than
// 1000 events is undercounted (at its start).
const EVENT_PAGES = 10
const EVENT_WINDOWS = 12
const WINDOW_DAYS = 31

/** One short line for a user event. GitLab events carry a project id, not a name. */
export function glEventText(e: GlEvent): string {
  const verb = e.action_name.replace(/\b\w/, (c) => c.toUpperCase())
  if (e.push_data?.ref) return `${verb} ${e.push_data.ref}`
  // "MergeRequest" reads as "merge request".
  const target = e.target_type?.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  return target ? `${verb} ${target}` : verb
}

/** The icon kind of a user event. */
export function glEventKind(e: GlEvent): EventKind {
  const action = e.action_name.toLowerCase()
  if (e.push_data?.ref) {
    if (action.startsWith('deleted')) return 'delete'
    return action.startsWith('pushed new') ? 'create' : 'push'
  }
  switch (e.target_type) {
    case 'MergeRequest':
      return action.startsWith('accepted') ? 'merge' : 'pr'
    case 'Issue':
      return 'issue'
    case 'Note':
    case 'DiffNote':
    case 'DiscussionNote':
      return 'comment'
    default:
      return 'other'
  }
}

interface GlProject {
  id: number
  name: string
  path_with_namespace: string
  namespace?: { full_path?: string }
  description: string | null
  visibility: string
  default_branch?: string | null
  web_url: string
  http_url_to_repo: string
  ssh_url_to_repo: string
  star_count: number
  forks_count: number
  open_issues_count?: number
  last_activity_at: string
  created_at?: string
  archived?: boolean
  forked_from_project?: unknown
  topics?: string[]
  tag_list?: string[]
  license?: { nickname?: string | null; name?: string } | null
  statistics?: { commit_count?: number; repository_size?: number } | null
  readme_url?: string | null
}

/** Commit pages read for the heatmap, one after another: 10 x 100 = 1,000 commits at most. */
const ACTIVITY_PAGES = 10

interface GlContributor {
  name: string
  email: string
  commits: number
}

interface GlMr {
  iid: number
  title: string
  state: string
  draft?: boolean
  work_in_progress?: boolean
  author: { username: string } | null
  reviewers?: { username: string }[]
  labels?: string[]
  source_branch: string
  target_branch: string
  web_url: string
  updated_at: string
}

interface GlPipeline {
  id: number
  status: string
  web_url: string
}

export function normalizeMr(m: GlMr): ChangeRequest {
  return {
    number: m.iid,
    title: m.title,
    state: m.state === 'merged' ? 'merged' : m.state === 'opened' ? 'open' : 'closed',
    draft: m.draft ?? m.work_in_progress ?? false,
    author: m.author?.username ?? '',
    reviewers: (m.reviewers ?? []).map((u) => u.username),
    labels: m.labels ?? [],
    sourceBranch: m.source_branch,
    targetBranch: m.target_branch,
    webUrl: m.web_url,
    updatedAt: m.updated_at,
    checksRef: m.source_branch
  }
}

export function pipelineState(status: string): CheckState {
  if (status === 'success') return 'success'
  if (['failed', 'canceled', 'canceling'].includes(status)) return 'failure'
  // skipped and manual pipelines did not run, so they say nothing.
  return ['skipped', 'manual'].includes(status) ? 'none' : 'pending'
}

export function normalizePipeline(p: GlPipeline | undefined): ChecksInfo {
  if (!p) return { state: 'none', items: [] }
  const state = pipelineState(p.status)
  return { state, items: [{ name: `Pipeline #${p.id}`, state, url: p.web_url }] }
}

function visibilityOf(v: string): Visibility {
  return v === 'public' || v === 'internal' ? v : 'private'
}

export class GitLabProvider implements GitProvider {
  private readonly baseUrl: string
  private readonly root: string
  private readonly headers: Record<string, string>

  constructor(
    private readonly accountId: string,
    baseUrl: string,
    token: string
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.root = `${this.baseUrl}/api/v4`
    this.headers = { 'PRIVATE-TOKEN': token }
  }

  /** Relative avatar URLs (self-hosted) become absolute against the base URL. */
  private absolute(url: string | null | undefined): string | undefined {
    if (!url) return undefined
    try {
      return new URL(url, `${this.baseUrl}/`).toString()
    } catch {
      return undefined
    }
  }

  async verify(): Promise<VerifiedUser> {
    const user = required(await getJson<GlUser>(`${this.root}/user`, this.headers), 'GitLab')
    return { username: user.username, avatarUrl: this.absolute(user.avatar_url) }
  }

  /** The user's events for the last year, newest first: one request chain per date window, all in parallel. */
  private async events(userId: number): Promise<GlEvent[]> {
    const day = (offset: number): string =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const windows = Array.from({ length: EVENT_WINDOWS }, (_, i) => {
      // after/before are exclusive dates: window i holds days (-i*31 - 30) .. (-i*31), no overlap.
      const before = day(1 - i * WINDOW_DAYS)
      const after = day(-(i + 1) * WINDOW_DAYS)
      return paginate<GlEvent>(
        `${this.root}/users/${userId}/events?per_page=100&after=${after}&before=${before}`,
        this.headers,
        EVENT_PAGES
      )
    })
    return (await Promise.all(windows)).flat()
  }

  /** Project id to full path for these events: the recent list first, then one lookup per other id. */
  private async projectNames(
    events: readonly GlEvent[],
    known: readonly GlProject[]
  ): Promise<Map<number, string>> {
    const names = new Map(known.map((p) => [p.id, p.path_with_namespace]))
    const missing = [...new Set(events.map((e) => e.project_id))].filter(
      (id): id is number => !!id && !names.has(id)
    )
    const found = await Promise.allSettled(
      missing.map((id) =>
        getJson<GlProject>(`${this.root}/projects/${id}?simple=true`, this.headers)
      )
    )
    found.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) names.set(missing[i], r.value.path_with_namespace)
    })
    return names
  }

  /** Counted from push events, so an estimate: a push can carry other people's commits. */
  async wrapped(today: Date): Promise<WrappedData> {
    const user = required(await getJson<GlUser>(`${this.root}/user`, this.headers), 'GitLab')
    const year = today.getUTCFullYear()
    const day = (n: number): string => new Date(Date.UTC(year, 0, n)).toISOString().slice(0, 10)
    const first = `${year}-01-01`
    const last = today.toISOString().slice(0, 10)
    const windows: Promise<GlEvent[]>[] = []
    // after/before are exclusive. Day 0 is 31 December, day 1 is 1 January.
    for (let start = 1; day(start) <= last; start += WINDOW_DAYS) {
      windows.push(
        paginate<GlEvent>(
          `${this.root}/users/${user.id}/events?action=pushed&per_page=100&after=${day(start - 1)}&before=${day(start + WINDOW_DAYS)}`,
          this.headers,
          EVENT_PAGES
        )
      )
    }
    const counts = new Map<string, number>()
    const projects = new Map<number, number>()
    let total = 0
    for (const e of (await Promise.all(windows)).flat()) {
      const date = e.created_at.slice(0, 10)
      const commits = e.push_data?.commit_count ?? 0
      if (commits <= 0 || date < first || date > last) continue
      total += commits
      counts.set(date, (counts.get(date) ?? 0) + commits)
      if (e.project_id) projects.set(e.project_id, (projects.get(e.project_id) ?? 0) + commits)
    }
    const busiest = [...projects].sort((a, b) => b[1] - a[1]).slice(0, 5)
    const languages = await Promise.allSettled(
      busiest.map(([id]) =>
        getJson<Record<string, number>>(`${this.root}/projects/${id}/languages`, this.headers)
      )
    )
    return {
      year,
      username: user.username,
      host: 'gitlab',
      total,
      days: yearDays(today, counts),
      languages: topLanguages(
        busiest.map(([, commits], i) => ({ commits, languages: ok(languages[i], null) ?? {} }))
      ),
      estimated: true,
      restricted: false,
      partial: false
    }
  }

  async getProfile(): Promise<ProfileInfo> {
    const h = this.headers
    const user = required(await getJson<GlUser>(`${this.root}/user`, h), 'GitLab')
    const settled = await Promise.allSettled([
      getJson<{ full_path: string; avatar_url?: string | null }[]>(
        `${this.root}/groups?min_access_level=10&per_page=30`,
        h
      ),
      this.events(user.id),
      getJson<GlProject[]>(
        `${this.root}/projects?membership=true&order_by=last_activity_at&sort=desc&per_page=6`,
        h
      )
    ])
    throwIfAllFailed(settled)
    const [groups, events, projects] = settled
    const latest = (ok(events, null) ?? []).slice(0, 10)
    const names = await this.projectNames(latest, ok(projects, null) ?? [])
    return {
      username: user.username,
      name: user.name ?? '',
      bio: user.bio ?? '',
      avatarUrl: this.absolute(user.avatar_url) ?? '',
      webUrl: user.web_url ?? '',
      followers: typeof user.followers === 'number' ? user.followers : null,
      following: typeof user.following === 'number' ? user.following : null,
      orgs: (ok(groups, null) ?? []).map((g) => ({
        name: g.full_path,
        avatarUrl: this.absolute(g.avatar_url) ?? ''
      })),
      repoKind: 'recent',
      repos: (ok(projects, null) ?? []).map((p) => ({
        fullName: p.path_with_namespace,
        description: p.description ?? '',
        language: '',
        updatedAt: p.last_activity_at,
        webUrl: p.web_url
      })),
      events: latest.map((e) => ({
        kind: glEventKind(e),
        text: glEventText(e),
        detail: (!e.push_data?.ref && e.target_title) || '',
        repo: (e.project_id && names.get(e.project_id)) || '',
        at: e.created_at
      })),
      heatmap: ok(events, null) ? eventHeatmap(ok(events, null) ?? [], new Date()) : null
    }
  }

  async listRepos(): Promise<Repo[]> {
    const raw = await paginate<GlProject>(
      `${this.root}/projects?membership=true&per_page=100&order_by=last_activity_at&sort=desc`,
      this.headers
    )
    return raw.map((p) => ({
      key: `${this.accountId}:${p.id}`,
      accountId: this.accountId,
      remoteId: String(p.id),
      name: p.name,
      fullName: p.path_with_namespace,
      namespace: p.namespace?.full_path ?? p.path_with_namespace.split('/').slice(0, -1).join('/'),
      description: p.description ?? '',
      visibility: visibilityOf(p.visibility),
      defaultBranch: p.default_branch ?? '',
      webUrl: p.web_url,
      httpUrl: p.http_url_to_repo,
      sshUrl: p.ssh_url_to_repo,
      stars: p.star_count ?? 0,
      forks: p.forks_count ?? 0,
      openIssues: p.open_issues_count ?? 0,
      updatedAt: p.last_activity_at,
      archived: p.archived ?? false,
      fork: p.forked_from_project != null
    }))
  }

  async getSummary(repo: Repo): Promise<RepoSummary> {
    const base = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}`
    const h = this.headers
    const settled = await Promise.allSettled([
      getJson<GlProject>(`${base}?statistics=true&license=true`, h),
      getPage<GlContributor>(
        `${base}/repository/contributors?order_by=commits&sort=desc&per_page=100`,
        h
      ),
      getJson<Record<string, number>>(`${base}/languages`, h),
      countItems(`${base}/repository/branches`, h),
      countItems(`${base}/repository/tags`, h),
      countItems(`${base}/merge_requests?state=opened`, h)
    ])
    throwIfAllFailed(settled)
    const [info, contribs, langs, branches, tags, mrs] = settled

    const meta = ok(info, null)
    let commitCount: number | null = meta?.statistics?.commit_count ?? null
    if (commitCount === null) {
      // Low permission: no statistics. Count through the commits endpoint instead.
      try {
        commitCount = await countItems(`${base}/repository/commits`, h)
      } catch {
        commitCount = null
      }
    }

    const page = ok(contribs, null)
    const contributors: Contributor[] = (page?.items ?? []).slice(0, MAX_CONTRIBUTORS).map((c) => ({
      name: c.name,
      login: '',
      email: c.email,
      avatarUrl: '',
      commits: c.commits
    }))

    const repoSize = meta?.statistics?.repository_size
    return {
      commitCount,
      contributorCount: page ? (page.total ?? page.items.length) : null,
      contributors,
      branchCount: ok(branches, null),
      tagCount: ok(tags, null),
      openChangeRequests: ok(mrs, null),
      languages: languageShares(ok(langs, null)),
      license: meta?.license ? (meta.license.nickname ?? meta.license.name ?? null) : null,
      createdAt: meta?.created_at ?? null,
      lastActivityAt: meta?.last_activity_at ?? null,
      sizeKb: typeof repoSize === 'number' ? Math.round(repoSize / 1024) : null,
      topics: meta?.topics ?? meta?.tag_list ?? []
    }
  }

  async listChangeRequests(repo: Repo): Promise<ChangeRequest[]> {
    const url = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}/merge_requests?state=all&order_by=updated_at&sort=desc&per_page=50`
    return (await paginate<GlMr>(url, this.headers, 2)).map(normalizeMr)
  }

  async createChangeRequest(repo: Repo, input: CreateChangeRequestInput): Promise<ChangeRequest> {
    const url = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}/merge_requests`
    const payload = {
      title: input.draft ? `Draft: ${input.title}` : input.title,
      description: input.body,
      source_branch: input.head,
      target_branch: input.base
    }
    const mr = required(await postJson<GlMr>(url, this.headers, payload), 'GitLab')
    return sameOrigin(normalizeMr(mr), this.root)
  }

  async getChecks(repo: Repo, ref: string): Promise<ChecksInfo> {
    const url = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}/pipelines?ref=${encodeURIComponent(ref)}&order_by=id&sort=desc&per_page=1`
    try {
      const list = await getJson<GlPipeline[]>(url, this.headers)
      return normalizePipeline(Array.isArray(list) ? list[0] : undefined)
    } catch (err) {
      // Pipelines disabled (403/404) or an old version: no CI info. A bad token still throws.
      if (err instanceof HttpError && err.status !== 401 && err.status < 500) {
        return { state: 'none', items: [] }
      }
      throw err
    }
  }

  async readme(repo: Repo): Promise<Omit<RepoReadme, 'source'> | null> {
    const base = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}`
    const meta = await getJson<GlProject>(base, this.headers)
    // `readme_url` is a web link ending in the file name; the README sits at the root.
    const fromUrl = meta?.readme_url ? meta.readme_url.split('/').pop() : undefined
    const name = fromUrl ? decodeURIComponent(fromUrl) : 'README.md'
    const ref = repo.defaultBranch || meta?.default_branch || 'HEAD'
    const url = `${base}/repository/files/${encodeURIComponent(name)}/raw?ref=${encodeURIComponent(ref)}`
    try {
      return { name, ...capReadme(await getText(url, this.headers)) }
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null
      throw err
    }
  }

  async activity(repo: Repo): Promise<Omit<RepoActivity, 'source'>> {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (ACTIVITY_DAYS - 1))
    const url = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}/repository/commits?since=${encodeURIComponent(`${localDate(start)}T00:00:00Z`)}&per_page=100`
    // `paginate` reads pages in sequence, never in parallel, to stay inside rate limits.
    const commits = await paginate<{ authored_date?: string; created_at?: string }>(
      url,
      this.headers,
      ACTIVITY_PAGES
    )
    const dates = commits.map((c) => c.authored_date ?? c.created_at ?? '')
    return {
      days: fillDays(countDates(dates), now),
      // shortcut: a full last page may also be the exact end; counting would cost another request.
      truncated: commits.length >= ACTIVITY_PAGES * 100,
      computing: false
    }
  }

  async latestTags(repo: Repo): Promise<string[]> {
    const url = `${this.root}/projects/${encodeURIComponent(repo.remoteId)}/repository/tags?order_by=updated&sort=desc&per_page=${MAX_TAGS}`
    const tags = await getJson<{ name: string }[]>(url, this.headers)
    return (Array.isArray(tags) ? tags : []).slice(0, MAX_TAGS).map((t) => t.name)
  }
}

function languageShares(percents: Record<string, number> | null): LanguageShare[] {
  if (!percents) return []
  return Object.entries(percents)
    .filter(([, n]) => typeof n === 'number' && n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_LANGUAGES)
    .map(([name, n]) => ({ name, percent: Math.round(n * 10) / 10 }))
}
