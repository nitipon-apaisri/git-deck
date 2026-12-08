import { countItems, getJson, HttpError, paginate, postJson } from '../http'
import type {
  ChangeRequest,
  CheckState,
  CreateChangeRequestInput,
  ChecksInfo,
  Contributor,
  EventKind,
  LanguageShare,
  ProfileInfo,
  Repo,
  RepoActivity,
  RepoReadme,
  RepoSummary,
  Visibility
} from '../../shared/types'
import { capReadme, countDates, fillDays, MAX_TAGS } from '../../shared/overview'
import { topLanguages, yearDays, type WrappedData } from '../../shared/wrapped'
import { MAX_CONTRIBUTORS, MAX_LANGUAGES, type GitProvider, type VerifiedUser } from './types'
import { encodePath, ok, percent, required, sameOrigin, throwIfAllFailed } from './util'

interface GhUser {
  login: string
  avatar_url?: string
  name?: string | null
  bio?: string | null
  html_url?: string
  followers?: number
  following?: number
}

interface GhEvent {
  type: string
  created_at: string
  repo?: { name: string }
  payload?: {
    size?: number
    action?: string
    ref_type?: string
    pull_request?: { title?: string }
    issue?: { title?: string }
    commits?: { message?: string }[]
  }
}

interface GhGraphql {
  data?: {
    viewer?: {
      pinnedItems?: {
        nodes: ({
          nameWithOwner: string
          description: string | null
          url: string
          updatedAt: string
          primaryLanguage: { name: string } | null
        } | null)[]
      }
      contributionsCollection?: {
        contributionCalendar: {
          totalContributions: number
          weeks: { contributionDays: { date: string; contributionCount: number }[] }[]
        }
      }
    }
  }
}

const PROFILE_QUERY = `query {
  viewer {
    pinnedItems(first: 6, types: REPOSITORY) { nodes { ... on Repository {
      nameWithOwner description url updatedAt primaryLanguage { name } } } }
    contributionsCollection { contributionCalendar { totalContributions
      weeks { contributionDays { date contributionCount } } } }
  }
}`

interface GhYear {
  totalCommitContributions: number
  restrictedContributionsCount: number
  commitContributionsByRepository: {
    repository: {
      id: string
      languages: { edges: { size: number; node: { name: string } }[] } | null
    }
    contributions: { nodes: { occurredAt: string; commitCount: number }[] }
  }[]
}

// One query per quarter: a repository then has at most 92 daily entries, inside one page of 100.
const WRAPPED_QUERY = `query($from: DateTime!, $to: DateTime!) {
  viewer {
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      restrictedContributionsCount
      commitContributionsByRepository(maxRepositories: 100) {
        repository { id languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name } } } }
        contributions(first: 100) { nodes { occurredAt commitCount } }
      }
    }
  }
}`

const QUARTERS = [
  ['01-01', '03-31'],
  ['04-01', '06-30'],
  ['07-01', '09-30'],
  ['10-01', '12-31']
]

/** One short line for a public event. The repository is a separate field. */
export function eventText(e: GhEvent): string {
  const n = e.payload?.size
  switch (e.type) {
    case 'PushEvent':
      return `Pushed ${n && n > 1 ? `${n} commits` : 'a commit'}`
    case 'PullRequestEvent':
      return `${cap(e.payload?.action)} a pull request`
    case 'IssuesEvent':
      return `${cap(e.payload?.action)} an issue`
    case 'WatchEvent':
      return 'Starred'
    case 'CreateEvent':
      return `Created a ${e.payload?.ref_type ?? 'ref'}`
    case 'ForkEvent':
      return 'Forked'
    default:
      return e.type.replace(/Event$/, '')
  }
}

/** The title or message under an event line: a PR or issue title, or the newest pushed commit. */
export function eventDetail(e: GhEvent): string {
  const p = e.payload
  const text = p?.pull_request?.title ?? p?.issue?.title ?? p?.commits?.at(-1)?.message ?? ''
  return text.split('\n')[0]
}

const GH_KINDS: Record<string, EventKind> = {
  PushEvent: 'push',
  PullRequestEvent: 'pr',
  IssuesEvent: 'issue',
  IssueCommentEvent: 'comment',
  PullRequestReviewCommentEvent: 'comment',
  WatchEvent: 'star',
  CreateEvent: 'create',
  DeleteEvent: 'delete',
  ForkEvent: 'fork'
}

function cap(s: string | undefined): string {
  return s ? s[0].toUpperCase() + s.slice(1) : 'Updated'
}

interface GhRepo {
  id: number
  name: string
  full_name: string
  owner: { login: string }
  description: string | null
  private: boolean
  visibility?: string
  default_branch: string
  html_url: string
  clone_url: string
  ssh_url: string
  stargazers_count: number
  forks_count: number
  open_issues_count: number
  updated_at: string
  pushed_at: string | null
  created_at: string
  archived: boolean
  fork: boolean
  size: number
  topics?: string[]
  license?: { spdx_id: string | null; name: string } | null
}

interface GhContributor {
  login?: string
  avatar_url?: string
  contributions: number
}

interface GhPull {
  number: number
  title: string
  state: string
  draft?: boolean
  merged_at: string | null
  user: { login: string } | null
  requested_reviewers?: { login: string }[]
  labels?: { name: string }[]
  head: { ref: string; sha: string }
  base: { ref: string }
  html_url: string
  updated_at: string
}

interface GhCheckRun {
  name: string
  status: string
  conclusion: string | null
  html_url: string | null
}

interface GhStatus {
  context: string
  state: string
  target_url: string | null
}

export function normalizePull(p: GhPull): ChangeRequest {
  return {
    number: p.number,
    title: p.title,
    state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed',
    draft: p.draft ?? false,
    author: p.user?.login ?? '',
    reviewers: (p.requested_reviewers ?? []).map((u) => u.login),
    labels: (p.labels ?? []).map((l) => l.name),
    sourceBranch: p.head.ref,
    targetBranch: p.base.ref,
    webUrl: p.html_url,
    updatedAt: p.updated_at,
    checksRef: p.head.sha
  }
}

function runState(r: GhCheckRun): CheckState {
  if (r.status !== 'completed') return 'pending'
  if (r.conclusion === 'success' || r.conclusion === 'neutral' || r.conclusion === 'skipped') {
    return 'success'
  }
  return 'failure'
}

function statusState(state: string): CheckState {
  if (state === 'success') return 'success'
  return state === 'pending' ? 'pending' : 'failure'
}

/** Check runs and legacy commit statuses as one list; the worst item sets the state. */
export function normalizeChecks(runs: GhCheckRun[], statuses: GhStatus[]): ChecksInfo {
  const items = [
    ...runs.map((r) => ({ name: r.name, state: runState(r), url: r.html_url })),
    ...statuses.map((s) => ({ name: s.context, state: statusState(s.state), url: s.target_url }))
  ]
  return { state: worstState(items.map((i) => i.state)), items }
}

export function worstState(states: readonly CheckState[]): CheckState {
  if (states.includes('failure')) return 'failure'
  if (states.includes('pending')) return 'pending'
  return states.includes('success') ? 'success' : 'none'
}

function visibilityOf(r: GhRepo): Visibility {
  if (r.visibility === 'public' || r.visibility === 'private' || r.visibility === 'internal') {
    return r.visibility
  }
  return r.private ? 'private' : 'public'
}

/** `github.com` uses `api.github.com`; Enterprise uses `<origin>/api/v3`. */
export function githubApiRoot(baseUrl: string): string {
  const host = new URL(baseUrl).hostname.toLowerCase()
  if (host === 'github.com' || host === 'www.github.com') return 'https://api.github.com'
  return `${baseUrl.replace(/\/+$/, '')}/api/v3`
}

export class GitHubProvider implements GitProvider {
  private readonly root: string
  private readonly headers: Record<string, string>

  constructor(
    private readonly accountId: string,
    baseUrl: string,
    token: string
  ) {
    this.root = githubApiRoot(baseUrl)
    this.headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  }

  async verify(): Promise<VerifiedUser> {
    const user = required(await getJson<GhUser>(`${this.root}/user`, this.headers), 'GitHub')
    return { username: user.login, avatarUrl: user.avatar_url }
  }

  /** github.com: api.github.com/graphql; Enterprise: <origin>/api/graphql (root is .../api/v3). */
  private get graphqlUrl(): string {
    return `${this.root.replace(/\/v3$/, '')}/graphql`
  }

  private async contributions(from: string, to: string): Promise<GhYear> {
    const body = await postJson<{
      data?: { viewer?: { contributionsCollection?: GhYear } }
      errors?: { message?: string }[]
    }>(this.graphqlUrl, this.headers, { query: WRAPPED_QUERY, variables: { from, to } })
    const year = body?.data?.viewer?.contributionsCollection
    // GraphQL answers 200 for a refused query: without this a weak token would show 0 commits.
    if (body?.errors?.length || !year) {
      const why = body?.errors?.[0]?.message?.slice(0, 300)
      throw new HttpError(0, `GitHub did not return your commits${why ? `: ${why}` : ''}`)
    }
    return year
  }

  async wrapped(today: Date): Promise<WrappedData> {
    const user = required(await getJson<GhUser>(`${this.root}/user`, this.headers), 'GitHub')
    const year = today.getUTCFullYear()
    const now = today.toISOString().slice(5, 10)
    const quarters = await Promise.all(
      QUARTERS.filter(([start]) => start <= now).map(([start, end]) =>
        this.contributions(`${year}-${start}T00:00:00Z`, `${year}-${end}T23:59:59Z`)
      )
    )
    const counts = new Map<string, number>()
    const repos = new Map<string, { commits: number; languages: Record<string, number> }>()
    for (const q of quarters) {
      for (const { repository, contributions } of q.commitContributionsByRepository) {
        const repo = repos.get(repository.id) ?? {
          commits: 0,
          languages: Object.fromEntries(
            (repository.languages?.edges ?? []).map((e) => [e.node.name, e.size])
          )
        }
        repos.set(repository.id, repo)
        for (const { occurredAt, commitCount } of contributions.nodes) {
          const day = occurredAt.slice(0, 10)
          counts.set(day, (counts.get(day) ?? 0) + commitCount)
          repo.commits += commitCount
        }
      }
    }
    const days = yearDays(today, counts)
    const total = quarters.reduce((n, q) => n + q.totalCommitContributions, 0)
    return {
      year,
      username: user.login,
      host: 'github',
      total,
      days,
      languages: topLanguages([...repos.values()]),
      estimated: false,
      restricted: quarters.some((q) => q.restrictedContributionsCount > 0),
      partial: days.reduce((n, d) => n + d.count, 0) < total
    }
  }

  async getProfile(): Promise<ProfileInfo> {
    const h = this.headers
    const user = required(await getJson<GhUser>(`${this.root}/user`, h), 'GitHub')
    const settled = await Promise.allSettled([
      getJson<{ login: string; avatar_url?: string }[]>(`${this.root}/user/orgs?per_page=30`, h),
      getJson<GhEvent[]>(
        `${this.root}/users/${encodeURIComponent(user.login)}/events?per_page=30`,
        h
      ),
      postJson<GhGraphql>(this.graphqlUrl, h, { query: PROFILE_QUERY }),
      getJson<GhRepo[]>(`${this.root}/user/repos?per_page=6&sort=pushed`, h)
    ])
    throwIfAllFailed(settled)
    const [orgs, events, gql, recent] = settled

    const viewer = ok(gql, null)?.data?.viewer
    const pinned = (viewer?.pinnedItems?.nodes ?? []).filter((n) => n !== null)
    const weeks = viewer?.contributionsCollection?.contributionCalendar
    const recentRepos = ok(recent, null)
    return {
      username: user.login,
      name: user.name ?? '',
      bio: user.bio ?? '',
      avatarUrl: user.avatar_url ?? '',
      webUrl: user.html_url ?? '',
      followers: typeof user.followers === 'number' ? user.followers : null,
      following: typeof user.following === 'number' ? user.following : null,
      orgs: (ok(orgs, null) ?? []).map((o) => ({ name: o.login, avatarUrl: o.avatar_url ?? '' })),
      repoKind: pinned.length > 0 ? 'pinned' : 'recent',
      repos:
        pinned.length > 0
          ? pinned.map((r) => ({
              fullName: r.nameWithOwner,
              description: r.description ?? '',
              language: r.primaryLanguage?.name ?? '',
              updatedAt: r.updatedAt,
              webUrl: r.url
            }))
          : (Array.isArray(recentRepos) ? recentRepos : []).map((r) => ({
              fullName: r.full_name,
              description: r.description ?? '',
              language: '',
              updatedAt: r.pushed_at ?? r.updated_at,
              webUrl: r.html_url
            })),
      events: (ok(events, null) ?? []).slice(0, 10).map((e) => ({
        kind: GH_KINDS[e.type] ?? 'other',
        text: eventText(e),
        detail: eventDetail(e),
        repo: e.repo?.name ?? '',
        at: e.created_at
      })),
      heatmap: weeks
        ? {
            source: 'calendar' as const,
            total: weeks.totalContributions,
            days: weeks.weeks.flatMap((w) =>
              w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))
            )
          }
        : null
    }
  }

  async listRepos(): Promise<Repo[]> {
    const raw = await paginate<GhRepo>(
      `${this.root}/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member`,
      this.headers
    )
    return raw.map((r) => ({
      key: `${this.accountId}:${r.id}`,
      accountId: this.accountId,
      remoteId: String(r.id),
      name: r.name,
      fullName: r.full_name,
      namespace: r.owner.login,
      description: r.description ?? '',
      visibility: visibilityOf(r),
      defaultBranch: r.default_branch ?? '',
      webUrl: r.html_url,
      httpUrl: r.clone_url,
      sshUrl: r.ssh_url,
      stars: r.stargazers_count ?? 0,
      forks: r.forks_count ?? 0,
      openIssues: r.open_issues_count ?? 0,
      updatedAt: r.pushed_at ?? r.updated_at,
      archived: r.archived,
      fork: r.fork
    }))
  }

  async getSummary(repo: Repo): Promise<RepoSummary> {
    const base = `${this.root}/repos/${encodePath(repo.fullName)}`
    const h = this.headers
    const settled = await Promise.allSettled([
      getJson<GhRepo>(base, h),
      // 409 means an empty repository, which has zero commits.
      countItems(`${base}/commits`, h).catch((err: unknown) => {
        if (err instanceof HttpError && err.status === 409) return 0
        throw err
      }),
      getJson<GhContributor[]>(`${base}/contributors?per_page=${MAX_CONTRIBUTORS}`, h),
      countItems(`${base}/contributors`, h),
      getJson<Record<string, number>>(`${base}/languages`, h),
      countItems(`${base}/branches`, h),
      countItems(`${base}/tags`, h),
      countItems(`${base}/pulls?state=open`, h)
    ])
    throwIfAllFailed(settled)
    const [info, commits, contribList, contribCount, langs, branches, tags, prs] = settled

    const meta = ok(info, null)
    const list = ok(contribList, null)
    const contributors: Contributor[] = (Array.isArray(list) ? list : [])
      .slice(0, MAX_CONTRIBUTORS)
      .map((c) => ({
        name: c.login ?? '',
        login: c.login ?? '',
        email: '',
        avatarUrl: c.avatar_url ?? '',
        commits: c.contributions
      }))

    let contributorCount = ok(contribCount, null)
    // A short list is the whole list, so its length is the count.
    if (contributorCount === null && Array.isArray(list) && list.length < MAX_CONTRIBUTORS) {
      contributorCount = list.length
    }

    return {
      commitCount: ok(commits, null),
      contributorCount,
      contributors,
      branchCount: ok(branches, null),
      tagCount: ok(tags, null),
      openChangeRequests: ok(prs, null),
      languages: languageShares(ok(langs, null)),
      license: meta?.license ? licenseName(meta.license) : null,
      createdAt: meta?.created_at ?? null,
      lastActivityAt: meta ? (meta.pushed_at ?? meta.updated_at ?? null) : null,
      sizeKb: typeof meta?.size === 'number' ? meta.size : null,
      topics: meta?.topics ?? []
    }
  }

  async listChangeRequests(repo: Repo): Promise<ChangeRequest[]> {
    const url = `${this.root}/repos/${encodePath(repo.fullName)}/pulls?state=all&sort=updated&direction=desc&per_page=50`
    return (await paginate<GhPull>(url, this.headers, 2)).map(normalizePull)
  }

  async createChangeRequest(repo: Repo, input: CreateChangeRequestInput): Promise<ChangeRequest> {
    const url = `${this.root}/repos/${encodePath(repo.fullName)}/pulls`
    const { title, body, head, base, draft } = input
    const pull = required(
      await postJson<GhPull>(url, this.headers, { title, body, head, base, draft }),
      'GitHub'
    )
    return sameOrigin(normalizePull(pull), this.root)
  }

  async getChecks(repo: Repo, ref: string): Promise<ChecksInfo> {
    const base = `${this.root}/repos/${encodePath(repo.fullName)}/commits/${encodeURIComponent(ref)}`
    const settled = await Promise.allSettled([
      getJson<{ check_runs?: GhCheckRun[] }>(`${base}/check-runs?per_page=100`, this.headers),
      getJson<{ statuses?: GhStatus[] }>(`${base}/status?per_page=100`, this.headers)
    ])
    // A bad token must surface; a missing endpoint or disabled CI is just "no CI info".
    for (const r of settled) {
      if (r.status === 'rejected' && r.reason instanceof HttpError && r.reason.status === 401) {
        throw r.reason
      }
    }
    return normalizeChecks(
      ok(settled[0], null)?.check_runs ?? [],
      ok(settled[1], null)?.statuses ?? []
    )
  }

  async readme(repo: Repo): Promise<Omit<RepoReadme, 'source'> | null> {
    const url = `${this.root}/repos/${encodePath(repo.fullName)}/readme`
    let body: { name?: string; content?: string; encoding?: string } | null
    try {
      body = await getJson(url, this.headers)
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) return null
      throw err
    }
    if (!body || typeof body.content !== 'string') return null
    const text =
      body.encoding === 'base64'
        ? Buffer.from(body.content, 'base64').toString('utf8')
        : body.content
    return { name: body.name || 'README.md', ...capReadme(text) }
  }

  /** `retryMs` is how long to wait before asking again after a 202 (tests pass 0). */
  async activity(repo: Repo, retryMs = 2000): Promise<Omit<RepoActivity, 'source'>> {
    const url = `${this.root}/repos/${encodePath(repo.fullName)}/stats/commit_activity`
    type Week = { week: number; days: number[] }
    let body = await getJson<Week[] | Record<string, never>>(url, this.headers)
    // 202 with `{}`: GitHub is computing the statistics. Ask once more, then say so.
    if (body !== null && !Array.isArray(body)) {
      await new Promise((r) => setTimeout(r, retryMs))
      body = await getJson<Week[] | Record<string, never>>(url, this.headers)
    }
    if (body !== null && !Array.isArray(body)) {
      return { days: fillDays(new Map()), truncated: false, computing: true }
    }
    // 204 (an empty repository) is no commits. `week` is a Sunday at 00:00 UTC.
    const dates: string[] = []
    for (const w of body ?? []) {
      w.days.forEach((n, i) => {
        const date = new Date((w.week + i * 86_400) * 1000).toISOString()
        for (let k = 0; k < n; k++) dates.push(date)
      })
    }
    return { days: fillDays(countDates(dates)), truncated: false, computing: false }
  }

  async latestTags(repo: Repo): Promise<string[]> {
    const url = `${this.root}/repos/${encodePath(repo.fullName)}/tags?per_page=${MAX_TAGS}`
    const tags = await getJson<{ name: string }[]>(url, this.headers)
    return (Array.isArray(tags) ? tags : []).slice(0, MAX_TAGS).map((t) => t.name)
  }
}

function licenseName(l: { spdx_id: string | null; name: string }): string {
  return l.spdx_id && l.spdx_id !== 'NOASSERTION' ? l.spdx_id : l.name
}

function languageShares(bytes: Record<string, number> | null): LanguageShare[] {
  if (!bytes) return []
  const entries = Object.entries(bytes).filter(([, n]) => typeof n === 'number' && n > 0)
  const total = entries.reduce((sum, [, n]) => sum + n, 0)
  return entries
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_LANGUAGES)
    .map(([name, n]) => ({ name, percent: percent(n, total) }))
}
