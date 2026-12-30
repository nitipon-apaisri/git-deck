// Local git service. No electron import, so it runs under tsx tests.
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { Semaphore } from './semaphore'
import {
  applyResolutions,
  ConflictParseError,
  conflictActions,
  conflictKindOf,
  hasMarkers,
  MAX_CONFLICT_BYTES,
  parseConflicts,
  sideLabels
} from '../shared/conflict'
import { parseBlame } from '../shared/blame'
import { parseBisectLog } from '../shared/bisect'
import { parseWorktrees, type ParsedWorktree } from '../shared/worktrees'
import { refArgs, visibleRefs } from '../shared/hiddenRefs'
import { hunkFingerprint, linePatch, parseUnifiedDiff, splitPatch } from '../shared/diff'
import {
  ACTIVITY_DAYS,
  countDates,
  fillDays,
  localDate,
  MAX_README_BYTES
} from '../shared/overview'
import type {
  ActivityDay,
  BranchList,
  ChangeKind,
  CheckoutTarget,
  CommitDetail,
  CommitFile,
  ConflictAction,
  ConflictKind,
  ConflictFile,
  ConflictRequest,
  ConflictSaveResult,
  BisectMark,
  BisectState,
  FileBlame,
  FileHistoryPage,
  DiffRequest,
  FileDiff,
  GraphCommit,
  GraphRef,
  HunkRequest,
  LocalBranch,
  LocalInfo,
  LocalRemote,
  OperationKind,
  MergeMode,
  OperationResult,
  TouchedFile,
  SelectionInfo,
  RebasePlan,
  RebaseTodoItem,
  OperationState,
  PullMode,
  RepoStatus,
  ResetImpact,
  ResetMode,
  StashEntry,
  StatusEntry,
  TagEntry
} from '../shared/types'

const MAX_BUFFER = 64 * 1024 * 1024
// A repo's own config can name a program for git to run (fsmonitor) on every status.
const SAFE_CONFIG = ['-c', 'core.fsmonitor=false']

const HASH_RE = /^[0-9a-f]{7,64}$/i
const FS = '\x1f'
const RS = '\x1e'

// Two panes and "Fetch all" can start work together, so cap child processes.
const MAX_GIT_PROCESSES = 4
const slots = new Semaphore(MAX_GIT_PROCESSES)

function gitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  // Optional locks off: a background `git status` must not rewrite the index, or the file
  // watcher would see our own read as a change.
  return {
    ...process.env,
    ...extra,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C'
  }
}

interface RunOptions {
  env?: Record<string, string>
  /** Written to the process's stdin, then closed. */
  stdin?: string
  /** Milliseconds before the process is killed. None by default: hooks can be slow. */
  timeout?: number
  /** Exit codes that are not failures, for example 1 from `git diff --no-index`. */
  okCodes?: number[]
}

// execFile, never a shell: arguments are not interpreted.
function exec(cwd: string, args: string[], options: RunOptions = {}): Promise<string> {
  return slots.run(
    () =>
      new Promise((resolve, reject) => {
        const child = execFile(
          'git',
          [...SAFE_CONFIG, ...args],
          {
            cwd,
            env: gitEnv(options.env),
            maxBuffer: MAX_BUFFER,
            encoding: 'utf8',
            timeout: options.timeout
          },
          (err, stdout, stderr) => {
            const code = err ? (err as { code?: unknown }).code : 0
            if (err && !(typeof code === 'number' && options.okCodes?.includes(code))) {
              // `git commit` explains "nothing to commit" on stdout, not stderr.
              reject(new Error(stderr.trim() || stdout.trim() || err.message))
            } else {
              resolve(stdout)
            }
          }
        )
        if (options.stdin !== undefined) {
          // A process that exits early closes the pipe; the callback reports why.
          child.stdin?.on('error', () => {})
          child.stdin?.end(options.stdin)
        }
      })
  )
}

function run(cwd: string, args: string[], env: Record<string, string> = {}): Promise<string> {
  return exec(cwd, args, { env })
}

async function tryRun(cwd: string, args: string[]): Promise<string | null> {
  try {
    return (await run(cwd, args)).trim()
  } catch {
    return null
  }
}

const toInt = (v: string | null): number | null =>
  v !== null && /^\d+$/.test(v) ? Number(v) : null

export async function repoRoot(dir: string): Promise<string | null> {
  return tryRun(dir, ['rev-parse', '--show-toplevel'])
}

/** The git directory and the common one (they differ in a linked worktree), absolute. */
export async function gitDirs(dir: string): Promise<{ gitDir: string; commonDir: string } | null> {
  const out = await tryRun(dir, ['rev-parse', '--absolute-git-dir', '--git-common-dir'])
  if (out === null) return null
  const [gitDir, common] = out.split('\n')
  if (!gitDir || !common) return null
  return { gitDir, commonDir: resolve(dir, common) }
}

export function parseDecorations(raw: string): GraphRef[] {
  const refs: GraphRef[] = []
  for (const part of raw.split(', ')) {
    const item = part.trim()
    if (!item) continue
    if (item === 'HEAD') {
      refs.push({ name: 'HEAD', kind: 'head' })
    } else if (item.startsWith('HEAD -> ')) {
      refs.push({ name: 'HEAD', kind: 'head' })
      refs.push({ name: item.slice('HEAD -> refs/heads/'.length), kind: 'branch', current: true })
    } else if (item.startsWith('tag: refs/tags/')) {
      refs.push({ name: item.slice('tag: refs/tags/'.length), kind: 'tag' })
    } else if (item.startsWith('refs/heads/')) {
      refs.push({ name: item.slice('refs/heads/'.length), kind: 'branch' })
    } else if (item.startsWith('refs/remotes/')) {
      const name = item.slice('refs/remotes/'.length)
      if (name.endsWith('/HEAD')) continue
      refs.push({ name, kind: 'remote' })
    }
    // Anything else (refs/stash, refs/notes, ...) is dropped.
  }
  return refs
}

export async function getGraph(
  cwd: string,
  skip: number,
  limit: number,
  /** Full names of refs to leave out, with the commits only they reach. */
  hidden: string[] = []
): Promise<GraphCommit[]> {
  const format = ['%H', '%P', '%an', '%ae', '%at', '%D', '%s'].join('%x1f') + '%x1e'
  let out: string
  try {
    out = await run(cwd, [
      'log',
      ...refArgs(hidden),
      '--date-order',
      '--decorate=full',
      `--format=${format}`,
      '--skip',
      String(Math.max(0, Math.floor(skip))),
      '-n',
      String(Math.max(0, Math.floor(limit)))
    ])
  } catch (err) {
    // An empty repository has no refs to log.
    if (/does not have any commits|unknown revision|bad default revision/i.test(String(err)))
      return []
    throw err
  }
  const hiddenSet = new Set(hidden)
  const commits: GraphCommit[] = []
  for (const record of out.split(RS)) {
    const rec = record.replace(/^\n/, '')
    if (!rec) continue
    const [hash, parents, author, email, date, deco, ...subject] = rec.split(FS)
    commits.push({
      hash,
      parents: parents ? parents.split(' ') : [],
      author,
      email,
      date: Number(date),
      // A hidden ref can still decorate a commit that a visible ref reaches.
      refs: visibleRefs(parseDecorations(deco ?? ''), hiddenSet),
      subject: subject.join(FS)
    })
  }
  return commits
}

export function stripCredentials(url: string): string {
  return url.replace(/^(https?:\/\/)[^/@]*@/i, '$1')
}

async function countLines(cwd: string, args: string[]): Promise<number | null> {
  const out = await tryRun(cwd, args)
  return out === null ? null : out.split('\n').filter(Boolean).length
}

/** Fetch remotes with credentials stripped. Empty when git cannot list them. */
export async function getRemotes(cwd: string): Promise<LocalRemote[]> {
  const raw = await tryRun(cwd, ['remote', '-v'])
  const remotes = new Map<string, string>()
  for (const line of (raw ?? '').split('\n')) {
    const m = /^(\S+)\t(\S+) \(fetch\)$/.exec(line)
    if (m) remotes.set(m[1], stripCredentials(m[2]))
  }
  return [...remotes].map(([name, url]) => ({ name, url }))
}

export async function getLocalInfo(cwd: string): Promise<LocalInfo> {
  const branch = await tryRun(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'])
  const head = await tryRun(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])
  const remotes = new Map((await getRemotes(cwd)).map((r) => [r.name, r.url] as const))

  const tagsRaw = await tryRun(cwd, ['tag', '--sort=-creatordate'])
  const tagList = tagsRaw ? tagsRaw.split('\n').filter(Boolean) : []

  const ab = await tryRun(cwd, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'])
  const [behind, ahead] = ab ? ab.split(/\s+/) : [null, null]

  const sizeRaw = await tryRun(cwd, ['count-objects', '-v'])
  let sizeKb: number | null = null
  if (sizeRaw) {
    const kv = Object.fromEntries(sizeRaw.split('\n').map((l) => l.split(': ')))
    sizeKb = (Number(kv['size']) || 0) + (Number(kv['size-pack']) || 0)
  }

  const roots = head ? await tryRun(cwd, ['log', '--max-parents=0', '--format=%at']) : null
  const rootDates = (roots ?? '').split('\n').filter(Boolean).map(Number)

  return {
    path: cwd,
    currentBranch: branch || null,
    headHash: head || null,
    detached: head !== null && !branch,
    remotes: [...remotes].map(([name, url]) => ({ name, url })),
    localBranches: await countLines(cwd, ['for-each-ref', 'refs/heads', '--format=%(refname)']),
    remoteBranches: await countLines(cwd, [
      'for-each-ref',
      'refs/remotes',
      '--format=%(refname)'
    ]).then(async (n) => {
      if (n === null) return null
      // Exclude the symbolic origin/HEAD entries.
      const heads = await countLines(cwd, [
        'for-each-ref',
        'refs/remotes/*/HEAD',
        '--format=%(refname)'
      ])
      return n - (heads ?? 0)
    }),
    tags: tagsRaw === null ? null : tagList.length,
    latestTags: tagList.slice(0, 5),
    commitCount: head ? toInt(await tryRun(cwd, ['rev-list', '--count', 'HEAD'])) : null,
    firstCommitAt: rootDates.length ? Math.min(...rootDates) : null,
    lastCommitAt: head ? toInt(await tryRun(cwd, ['log', '-1', '--format=%at'])) : null,
    dirtyFiles: await countLines(cwd, ['status', '--porcelain']),
    ahead: toInt(ahead ?? null),
    behind: toInt(behind ?? null),
    sizeKb
  }
}

export async function getCommitDetail(cwd: string, hash: string): Promise<CommitDetail> {
  if (!HASH_RE.test(hash)) throw new Error('Invalid commit hash')
  const body = (await run(cwd, ['show', '-s', '--format=%B', hash])).trim()
  const stat = await run(cwd, [
    '-c',
    'core.quotepath=false',
    'show',
    '-m',
    '--first-parent',
    '--numstat',
    '--format=',
    hash
  ])
  const files: CommitFile[] = []
  for (const line of stat.split('\n')) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    if (!m) continue
    files.push({
      path: m[3],
      additions: m[1] === '-' ? null : Number(m[1]),
      deletions: m[2] === '-' ? null : Number(m[2])
    })
  }
  return { hash, body, files }
}

export const HISTORY_PAGE_SIZE = 50

/** Commits that touched one file, following renames. `page` is 0-based. */
export async function fileHistory(
  cwd: string,
  path: string,
  page: number
): Promise<FileHistoryPage> {
  const skip = Math.max(0, Math.floor(page)) * HISTORY_PAGE_SIZE
  // The record mark leads each commit, so the file name `--name-only` prints after it
  // belongs to that record.
  const format = `%x1e${['%H', '%an', '%at', '%s'].join('%x1f')}`
  let out: string
  try {
    out = await run(cwd, [
      '-c',
      'core.quotepath=false',
      'log',
      '--follow',
      '--name-only',
      `--format=${format}`,
      '--skip',
      String(skip),
      '-n',
      String(HISTORY_PAGE_SIZE + 1),
      '--',
      path
    ])
  } catch (err) {
    if (/does not have any commits|unknown revision|bad default revision/i.test(String(err)))
      return { entries: [], hasMore: false }
    throw err
  }
  const entries: FileHistoryPage['entries'] = []
  for (const record of out.split(RS)) {
    if (!record.trim()) continue
    const [head, ...rest] = record.split('\n')
    const [hash, author, date, ...subject] = head.split(FS)
    const name = rest.map((l) => l.trim()).find(Boolean)
    entries.push({
      hash,
      author,
      date: Number(date),
      subject: subject.join(FS),
      path: name ?? path
    })
  }
  return {
    entries: entries.slice(0, HISTORY_PAGE_SIZE),
    hasMore: entries.length > HISTORY_PAGE_SIZE
  }
}

/** Who last changed each line. `rev` is a commit, or `null` for the work tree file. */
export async function blame(cwd: string, path: string, rev: string | null): Promise<FileBlame> {
  if (rev !== null && !HASH_RE.test(rev)) throw new Error('Invalid commit hash')
  const out = await run(cwd, [
    '-c',
    'core.quotepath=false',
    'blame',
    '--porcelain',
    ...(rev ? [rev] : []),
    '--',
    path
  ])
  // Git has no flag for this; a NUL byte is how it tells binary files apart too.
  if (out.includes('\0')) return { binary: true, lines: [] }
  return { binary: false, lines: parseBlame(out) }
}

export async function gitFetch(cwd: string, env: Record<string, string> = {}): Promise<void> {
  await run(cwd, ['fetch', '--all', '--prune'], env)
}

export function cloneRepo(
  url: string,
  dest: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  return slots.run(() =>
    progressProcess(undefined, ['clone', '--progress', '--', url, dest], env, onLine)
  )
}

// Lines git prints while it works. They are progress, not the reason a command failed.
const PROGRESS_RE =
  /^(remote: )?(Enumerating|Counting|Compressing|Writing|Receiving|Resolving|Total|Delta compression|Cloning into|Updating files|Unpacking|Checking out)/i

/**
 * Runs git and reports each stderr line as it arrives (git rewrites progress with a carriage return).
 * A failure carries the last few lines that are not progress, so a rejected push says why.
 */
function progressProcess(
  cwd: string | undefined,
  args: string[],
  env: Record<string, string>,
  onLine: (line: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...SAFE_CONFIG, ...args], { cwd, env: gitEnv(env) })
    let buffer = ''
    let last = ''
    const reasons: string[] = []
    const take = (line: string): void => {
      if (!line) return
      last = line
      if (!PROGRESS_RE.test(line)) reasons.push(line)
      onLine(line)
    }
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      buffer += chunk
      const parts = buffer.split(/[\r\n]/)
      buffer = parts.pop() ?? ''
      for (const line of parts) take(line)
    })
    child.on('error', (err) => reject(err))
    child.on('close', (code) => {
      take(buffer)
      if (code === 0) resolve()
      else {
        const why = reasons.slice(-5).join('\n') || last
        reject(new Error(why || `git ${args[0]} exited with code ${code}`))
      }
    })
  })
}

// Branches, checkout, pull and push

/** Throws unless `name` is a valid short branch name that does not look like an option. */
export async function assertBranchName(cwd: string, name: string): Promise<void> {
  if (typeof name !== 'string' || !name || name.length > 255 || name.startsWith('-')) {
    throw new Error(`"${String(name).slice(0, 60)}" is not a valid branch name`)
  }
  if ((await tryRun(cwd, ['check-ref-format', '--branch', name])) === null || /^@/.test(name)) {
    throw new Error(`"${name}" is not a valid branch name`)
  }
}

async function refExists(cwd: string, ref: string): Promise<boolean> {
  return (await tryRun(cwd, ['show-ref', '--verify', '--quiet', ref])) !== null
}

async function currentBranch(cwd: string): Promise<string | null> {
  return tryRun(cwd, ['symbolic-ref', '--short', '-q', 'HEAD'])
}

function parseTrack(track: string): { ahead: number; behind: number; gone: boolean } {
  const ahead = /ahead (\d+)/.exec(track)
  const behind = /behind (\d+)/.exec(track)
  return {
    ahead: ahead ? Number(ahead[1]) : 0,
    behind: behind ? Number(behind[1]) : 0,
    gone: track.trim() === 'gone'
  }
}

/** Branch names from `checkout: moving from A to B` reflog subjects, newest first, deduplicated. */
export function parseRecent(subjects: string, local: string[], current: string | null): string[] {
  const known = new Set(local)
  const out: string[] = []
  for (const line of subjects.split('\n')) {
    const to = /^checkout: moving from .+ to (.+)$/.exec(line)?.[1]
    if (to && to !== current && known.has(to) && !out.includes(to)) out.push(to)
  }
  return out.slice(0, 5)
}

export async function listBranches(cwd: string): Promise<BranchList> {
  const current = await currentBranch(cwd)
  const format = ['%(refname:short)', '%(upstream:short)', '%(upstream:track,nobracket)'].join(FS)
  const localRaw = (await tryRun(cwd, ['for-each-ref', 'refs/heads', `--format=${format}`])) ?? ''
  const local: LocalBranch[] = []
  for (const line of localRaw.split('\n')) {
    if (!line) continue
    const [name, upstream, track] = line.split(FS)
    local.push({
      name,
      upstream: upstream || null,
      ...parseTrack(track ?? ''),
      current: name === current
    })
  }
  local.sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name))
  const remoteRaw =
    (await tryRun(cwd, ['for-each-ref', 'refs/remotes', '--format=%(refname)'])) ?? ''
  const remote = remoteRaw
    .split('\n')
    .filter((ref) => ref && !ref.endsWith('/HEAD'))
    .map((ref) => ref.slice('refs/remotes/'.length))
    .sort()
  const remotesRaw = (await tryRun(cwd, ['remote'])) ?? ''
  return {
    current,
    detached:
      current === null && (await tryRun(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])) !== null,
    local,
    remote,
    defaultBranch: await getDefaultBranch(cwd),
    remotes: remotesRaw.split('\n').filter(Boolean),
    recent: parseRecent(
      (await tryRun(cwd, ['reflog', '-n', '200', '--format=%gs'])) ?? '',
      local.map((b) => b.name),
      current
    )
  }
}

export async function checkout(cwd: string, target: CheckoutTarget): Promise<void> {
  if (target.kind === 'commit') {
    if (!HASH_RE.test(target.hash)) throw new Error('Invalid commit hash')
    await run(cwd, ['checkout', '--detach', target.hash, '--'])
    return
  }
  if (target.kind === 'branch') {
    if (!(await refExists(cwd, `refs/heads/${target.name}`))) {
      throw new Error(`There is no branch named "${target.name}"`)
    }
    await run(cwd, ['checkout', target.name, '--'])
    return
  }
  if (target.kind !== 'remote') throw new Error('Unknown checkout target')
  if (!(await refExists(cwd, `refs/remotes/${target.name}`))) {
    throw new Error(`There is no remote branch named "${target.name}"`)
  }
  const slash = target.name.indexOf('/')
  const localName = target.name.slice(slash + 1)
  if (slash < 1 || !localName) throw new Error('Not a remote branch')
  await assertBranchName(cwd, localName)
  if (await refExists(cwd, `refs/heads/${localName}`)) {
    // Already have it: switch to it instead of failing on a name clash.
    await run(cwd, ['checkout', localName, '--'])
    return
  }
  await run(cwd, ['checkout', '--track', '-b', localName, target.name])
}

export async function createBranch(
  cwd: string,
  name: string,
  startPoint: string | null,
  switchTo: boolean
): Promise<void> {
  await assertBranchName(cwd, name)
  if (await refExists(cwd, `refs/heads/${name}`)) {
    throw new Error(`A branch named "${name}" already exists`)
  }
  let start: string[] = []
  if (startPoint !== null) {
    const isHash = HASH_RE.test(startPoint)
    const isRef =
      (await refExists(cwd, `refs/heads/${startPoint}`)) ||
      (await refExists(cwd, `refs/remotes/${startPoint}`))
    if (!isHash && !isRef) throw new Error('The starting point is not a branch or a commit')
    start = [startPoint]
  }
  if (switchTo) await run(cwd, ['checkout', '-b', name, ...start])
  else await run(cwd, ['branch', '--', name, ...start])
}

export async function renameBranch(cwd: string, from: string, to: string): Promise<void> {
  if (!(await refExists(cwd, `refs/heads/${from}`))) {
    throw new Error(`There is no branch named "${from}"`)
  }
  await assertBranchName(cwd, to)
  await run(cwd, ['branch', '-m', '--', from, to])
}

/**
 * Safe delete: git refuses a branch with commits that are not merged anywhere else.
 * `force` (`-D`) deletes it anyway, which loses those commits.
 */
export async function deleteBranch(cwd: string, name: string, force = false): Promise<void> {
  if (!(await refExists(cwd, `refs/heads/${name}`))) {
    throw new Error(`There is no branch named "${name}"`)
  }
  if (name === (await currentBranch(cwd))) {
    throw new Error(
      'You cannot delete the branch that is checked out. Switch to another one first.'
    )
  }
  await run(cwd, ['branch', force ? '-D' : '-d', '--', name])
}

/**
 * Splits `origin/topic` into its remote and branch by the repository's own remote names, the
 * longest first, because both a remote and a branch name may hold a slash.
 */
export async function getRemoteBranchTarget(
  cwd: string,
  ref: string
): Promise<{ remote: string; branch: string; url: string }> {
  const remotes = (await getRemotes(cwd)).sort((a, b) => b.name.length - a.name.length)
  const remote = remotes.find((r) => typeof ref === 'string' && ref.startsWith(`${r.name}/`))
  if (!remote) throw new Error(`"${String(ref).slice(0, 60)}" is not a remote branch`)
  const branch = ref.slice(remote.name.length + 1)
  await assertBranchName(cwd, branch)
  if (!(await refExists(cwd, `refs/remotes/${ref}`))) {
    throw new Error(`There is no remote branch "${ref}"`)
  }
  return { remote: remote.name, branch, url: remote.url }
}

/** Removes a branch on its remote (`git push <remote> :refs/heads/<branch>`). */
export async function deleteRemoteBranch(
  cwd: string,
  ref: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const { remote, branch } = await getRemoteBranchTarget(cwd, ref)
  await slots.run(() =>
    progressProcess(cwd, ['push', '--progress', '--', remote, `:refs/heads/${branch}`], env, onLine)
  )
}

export interface BranchTarget {
  remote: string
  /** Credentials already stripped. */
  url: string
  /** The branch on the remote (`refs/heads/x`) it tracks, or `null` when it has no upstream. */
  ref: string | null
}

/** The remote a local branch pushes to and fast-forwards from: its upstream, else `origin`. */
export async function getBranchTarget(cwd: string, name: string): Promise<BranchTarget> {
  await assertBranchName(cwd, name)
  if (!(await refExists(cwd, `refs/heads/${name}`))) {
    throw new Error(`There is no branch named "${name}"`)
  }
  const remotes = await getRemotes(cwd)
  if (remotes.length === 0) throw new Error('This repository has no remote')
  const tracked = await tryRun(cwd, ['config', '--get', `branch.${name}.remote`])
  const merge = await tryRun(cwd, ['config', '--get', `branch.${name}.merge`])
  if (tracked && tracked !== '.' && merge) {
    const remote = remotes.find((r) => r.name === tracked)
    if (!remote) throw new Error(`The remote "${tracked}" is not configured`)
    return { remote: remote.name, url: remote.url, ref: merge }
  }
  const remote =
    remotes.find((r) => r.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : null)
  if (!remote)
    throw new Error('Several remotes exist and none is named origin. Set an upstream first.')
  return { remote: remote.name, url: remote.url, ref: null }
}

/** Pushes one local branch to its upstream, and sets the upstream when it has none. */
export async function pushBranch(
  cwd: string,
  name: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const target = await getBranchTarget(cwd, name)
  const args = target.ref
    ? ['push', '--progress', '--', target.remote, `refs/heads/${name}:${target.ref}`]
    : ['push', '--progress', '--set-upstream', '--', target.remote, `refs/heads/${name}`]
  await slots.run(() => progressProcess(cwd, args, env, onLine))
}

/**
 * Moves a local branch up to its upstream without checking it out. Git itself refuses anything
 * but a fast-forward, and refuses the checked-out branch (that one is a Pull).
 */
export async function fastForwardBranch(
  cwd: string,
  name: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const target = await getBranchTarget(cwd, name)
  if (!target.ref) throw new Error(`"${name}" has no upstream branch to fast-forward from`)
  if (name === (await currentBranch(cwd))) {
    throw new Error('This branch is checked out. Use Pull to update it.')
  }
  try {
    await slots.run(() =>
      progressProcess(
        cwd,
        ['fetch', '--progress', '--', target.remote, `${target.ref}:refs/heads/${name}`],
        env,
        onLine
      )
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/non-fast-forward|rejected/i.test(message)) {
      throw new Error(
        `"${name}" cannot be fast-forwarded: it and its upstream each have commits the other lacks.`,
        { cause: err }
      )
    }
    throw err
  }
}

/** The branch a repository treats as its default: the remote's HEAD, else `main` or `master`. */
export async function getDefaultBranch(cwd: string): Promise<string | null> {
  const head = await tryRun(cwd, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'])
  if (head?.startsWith('origin/')) return head.slice('origin/'.length)
  for (const name of ['main', 'master']) {
    if (await refExists(cwd, `refs/heads/${name}`)) return name
  }
  return null
}

export interface RemoteTarget {
  remote: string
  /** Credentials already stripped. */
  url: string
  /** The checked-out branch already tracks a branch on `remote`. */
  hasUpstream: boolean
  branch: string
}

const DEFAULT_REMOTE_KEY = 'gitdeck.remote'

/** The remote the user chose for this folder, or `null` when none is set or it no longer exists. */
export async function getDefaultRemote(cwd: string): Promise<string | null> {
  const name = await tryRun(cwd, ['config', '--local', '--get', DEFAULT_REMOTE_KEY])
  return name && (await remoteExists(cwd, name)) ? name : null
}

/**
 * Chooses the remote pull and push use: the default for branches with no upstream, and now
 * for the current branch too. A branch tracking another remote follows `name/<branch>` when it
 * exists there; otherwise it loses its upstream, so the next push publishes it on `name`.
 * `null` only clears the default.
 */
export async function setDefaultRemote(cwd: string, name: string | null): Promise<void> {
  if (name === null) {
    await tryRun(cwd, ['config', '--local', '--unset', DEFAULT_REMOTE_KEY])
    return
  }
  await assertRemoteName(cwd, name)
  const remotes = await getRemotes(cwd)
  if (!remotes.some((r) => r.name === name)) throw new Error(`There is no remote "${name}"`)
  await run(cwd, ['config', '--local', DEFAULT_REMOTE_KEY, name])
  const branch = await currentBranch(cwd)
  if (!branch) return
  const upstream = await tryRun(cwd, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    `${branch}@{upstream}`
  ])
  if (!upstream) return
  const current = remotes
    .map((r) => r.name)
    .filter((n) => upstream.startsWith(`${n}/`))
    .sort((a, b) => b.length - a.length)[0]
  if (!current || current === name) return
  if (await refExists(cwd, `refs/remotes/${name}/${branch}`)) {
    await run(cwd, ['branch', '--set-upstream-to', `${name}/${branch}`, branch])
  } else {
    await run(cwd, ['branch', '--unset-upstream', branch])
  }
}

/**
 * The remote a pull or push talks to: the upstream's remote, else the one the user chose, else
 * `origin`, else the only remote. Never a guess between several.
 */
export async function getRemoteTarget(cwd: string): Promise<RemoteTarget> {
  const branch = await currentBranch(cwd)
  if (!branch) throw new Error('Check out a branch first. HEAD is detached.')
  const remotes = await getRemotes(cwd)
  if (remotes.length === 0) throw new Error('This repository has no remote')
  const tracked = await tryRun(cwd, ['config', '--get', `branch.${branch}.remote`])
  const merge = await tryRun(cwd, ['config', '--get', `branch.${branch}.merge`])
  const hasUpstream = !!tracked && tracked !== '.' && !!merge
  const name = hasUpstream
    ? tracked
    : ((await getDefaultRemote(cwd)) ??
      (remotes.find((r) => r.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : null))
        ?.name)
  if (!name)
    throw new Error(
      'Several remotes exist and none is named origin. Choose a default remote in the Remotes dialog.'
    )
  const remote = remotes.find((r) => r.name === name)
  if (!remote) throw new Error(`The remote "${name}" is not configured`)
  return { remote: remote.name, url: remote.url, hasUpstream, branch }
}

function explainPull(message: string): Error {
  if (/not possible to fast-forward|diverging branches|cannot fast-forward/i.test(message)) {
    return new Error(
      'The branches have diverged: this branch and its upstream each have commits the other lacks. Pull and merge instead, or push after resolving it elsewhere.'
    )
  }
  return new Error(message)
}

export async function pull(
  cwd: string,
  mode: PullMode,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  if (mode !== 'ff-only' && mode !== 'merge') throw new Error('Unknown pull mode')
  const target = await getRemoteTarget(cwd)
  if (!target.hasUpstream) {
    throw new Error(`"${target.branch}" has no upstream branch to pull from. Push it first.`)
  }
  // `--no-rebase` and `--no-edit` keep a user's pull.rebase setting and an editor out of it.
  const flags = mode === 'ff-only' ? ['--ff-only'] : ['--no-rebase', '--no-edit']
  try {
    await slots.run(() => progressProcess(cwd, ['pull', '--progress', ...flags], env, onLine))
  } catch (err) {
    throw explainPull(err instanceof Error ? err.message : String(err))
  }
}

export interface PushOptions {
  /** `--force-with-lease`: refuses if the remote moved since the last fetch. */
  forceWithLease?: boolean
}

export async function push(
  cwd: string,
  options: PushOptions = {},
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const target = await getRemoteTarget(cwd)
  const args = ['push', '--progress']
  if (options.forceWithLease) args.push('--force-with-lease')
  // Remote and branch come from git's own config, never from the caller. Plain `git push`
  // follows the upstream and refuses when its branch name differs.
  if (!target.hasUpstream) args.push('--set-upstream', target.remote, target.branch)
  await slots.run(() => progressProcess(cwd, args, env, onLine))
}

// Working tree: status, diff, stage, unstage, discard, commit

const KIND: Record<string, ChangeKind> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange'
}

const kindOf = (letter: string): ChangeKind | null => KIND[letter] ?? null

/** Parses `git status --porcelain=v2 -z --branch`. Entries are sorted by path. */
export function parseStatus(raw: string): RepoStatus {
  let branch: string | null = null
  let head: string | null = null
  const entries: StatusEntry[] = []
  const fields = raw.split('\0')
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]
    if (!field) continue
    if (field.startsWith('# branch.oid ')) {
      const oid = field.slice('# branch.oid '.length)
      // "(initial)" is a repository with no commits yet.
      head = oid === '(initial)' ? null : oid
    } else if (field.startsWith('# branch.head ')) {
      const name = field.slice('# branch.head '.length)
      branch = name === '(detached)' ? null : name
    } else if (field.startsWith('# ')) {
      continue
    } else if (field.startsWith('1 ')) {
      // 1 XY sub mH mI mW hH hI path
      const parts = field.split(' ')
      const xy = parts[1]
      entries.push({
        path: parts.slice(8).join(' '),
        origPath: null,
        index: kindOf(xy[0]),
        worktree: kindOf(xy[1]),
        untracked: false,
        conflicted: false,
        conflict: null
      })
    } else if (field.startsWith('2 ')) {
      // 2 XY sub mH mI mW hH hI Xscore path, then the old path as the next field
      const parts = field.split(' ')
      const xy = parts[1]
      entries.push({
        path: parts.slice(9).join(' '),
        origPath: fields[++i] ?? null,
        index: kindOf(xy[0]),
        worktree: kindOf(xy[1]),
        untracked: false,
        conflicted: false,
        conflict: null
      })
    } else if (field.startsWith('u ')) {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const parts = field.split(' ')
      entries.push({
        path: parts.slice(10).join(' '),
        origPath: null,
        index: null,
        worktree: null,
        untracked: false,
        conflicted: true,
        conflict: conflictKindOf(parts[1])
      })
    } else if (field.startsWith('? ')) {
      entries.push({
        path: field.slice(2),
        origPath: null,
        index: null,
        worktree: null,
        untracked: true,
        conflicted: false,
        conflict: null
      })
    }
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { branch, head, entries }
}

export async function getStatus(cwd: string): Promise<RepoStatus> {
  // `all` lists untracked files one by one instead of as a folder.
  const out = await run(cwd, [
    '-c',
    'core.quotepath=false',
    'status',
    '--porcelain=v2',
    '-z',
    '--branch',
    '--untracked-files=all'
  ])
  const email = await tryRun(cwd, ['config', '--get', 'user.email'])
  return { ...parseStatus(out), ...(email ? { email } : {}) }
}

/** Every path must be one `git status` lists (or the old path of a rename). */
async function knownPaths(cwd: string, paths: string[]): Promise<StatusEntry[]> {
  if (paths.length === 0) throw new Error('No files selected')
  const status = await getStatus(cwd)
  const byPath = new Map<string, StatusEntry>()
  for (const entry of status.entries) {
    byPath.set(entry.path, entry)
    if (entry.origPath) byPath.set(entry.origPath, entry)
  }
  const found: StatusEntry[] = []
  for (const path of paths) {
    const entry = byPath.get(path)
    if (!entry) throw new Error(`${path} has no changes`)
    if (!found.includes(entry)) found.push(entry)
  }
  return found
}

/** Paths to hand to git for the entries: a rename needs both sides. */
function pathsOf(entries: StatusEntry[]): string[] {
  const paths = new Set<string>()
  for (const entry of entries) {
    paths.add(entry.path)
    if (entry.origPath) paths.add(entry.origPath)
  }
  return [...paths]
}

/** Git's hash of a tree with nothing in it, to diff a root commit against. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export async function getDiff(cwd: string, request: DiffRequest): Promise<FileDiff> {
  const { source, path } = request
  const base = ['-c', 'core.quotepath=false']
  const flags = ['--no-color', '--no-ext-diff', '--no-textconv', '--unified=3']
  let patch: string
  if (source === 'commit') {
    if (!request.hash || !HASH_RE.test(request.hash)) throw new Error('Invalid commit hash')
    if (request.from !== undefined && !HASH_RE.test(request.from)) {
      throw new Error('Invalid commit hash')
    }
    if (request.commits?.some((h) => !HASH_RE.test(h))) throw new Error('Invalid commit hash')
  }
  if (source === 'commit' && request.commits !== undefined) {
    // Separate commits: one patch each, so the commits between them stay out.
    patch = await run(cwd, [
      ...base,
      'log',
      '--no-walk=unsorted',
      '-m',
      '--first-parent',
      '-p',
      '--format=',
      ...flags,
      ...request.commits,
      '--',
      path
    ])
  } else if (source === 'commit' && request.from !== undefined) {
    // Several commits: from the oldest one's first parent (the empty tree for a root commit).
    const parent = await tryRun(cwd, ['rev-parse', '--verify', '-q', `${request.from}^`])
    patch = await run(cwd, [
      ...base,
      'diff',
      ...flags,
      parent ?? EMPTY_TREE,
      request.hash as string,
      '--',
      path
    ])
  } else if (source === 'commit') {
    patch = await run(cwd, [
      ...base,
      'show',
      '-m',
      '--first-parent',
      '--format=',
      ...flags,
      request.hash as string,
      '--',
      path
    ])
  } else if (source === 'staged') {
    await knownPaths(cwd, [path])
    patch = await run(cwd, [...base, 'diff', '--cached', ...flags, '--', path])
  } else {
    const [entry] = await knownPaths(cwd, [path])
    patch = entry.untracked
      ? await exec(cwd, [...base, 'diff', '--no-index', ...flags, '--', '/dev/null', path], {
          okCodes: [1]
        })
      : await run(cwd, [...base, 'diff', ...flags, '--', path])
  }
  return parseUnifiedDiff(path, patch)
}

export async function stagePaths(cwd: string, paths: string[]): Promise<void> {
  const entries = await knownPaths(cwd, paths)
  await run(cwd, ['add', '-A', '--', ...pathsOf(entries)])
}

export async function stageAll(cwd: string): Promise<void> {
  await run(cwd, ['add', '-A'])
}

export async function unstagePaths(cwd: string, paths: string[]): Promise<void> {
  const entries = await knownPaths(cwd, paths)
  const targets = pathsOf(entries)
  const hasHead = (await tryRun(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])) !== null
  // Before the first commit there is no HEAD to restore from.
  if (hasHead) await run(cwd, ['restore', '--staged', '--', ...targets])
  else await run(cwd, ['rm', '--cached', '-r', '-q', '--', ...targets])
}

/**
 * Throws away work-tree changes. Untracked files are deleted, tracked files go back
 * to what the index holds. Staged changes are kept.
 */
export async function discardPaths(cwd: string, paths: string[]): Promise<void> {
  const entries = await knownPaths(cwd, paths)
  if (entries.some((e) => e.conflicted)) throw new Error('Resolve the conflict before discarding')
  const untracked = entries.filter((e) => e.untracked).map((e) => e.path)
  const tracked = entries.filter((e) => !e.untracked && e.worktree).map((e) => e.path)
  // Literal, or a file named `[id].ts` would also discard `i.ts`.
  if (tracked.length > 0) await run(cwd, ['--literal-pathspecs', 'restore', '--', ...tracked])
  if (untracked.length > 0) {
    await run(cwd, ['--literal-pathspecs', 'clean', '-f', '-q', '--', ...untracked])
  }
}

/** The staged change as a file summary plus a diff, for the commit message suggestion. */
export async function getStagedDiff(cwd: string): Promise<{ stat: string; diff: string }> {
  const base = ['-c', 'core.quotepath=false', 'diff', '--cached', '--no-color', '--no-ext-diff']
  const [stat, diff] = await Promise.all([
    run(cwd, [...base, '--stat']),
    run(cwd, [...base, '--no-textconv', '--unified=3'])
  ])
  return { stat, diff }
}

export async function createCommit(cwd: string, message: string, amend: boolean): Promise<void> {
  const text = message.trim()
  if (!text && !amend) throw new Error('Write a commit message')
  const args = ['commit']
  if (amend) args.push('--amend')
  if (text) args.push('-F', '-')
  else args.push('--no-edit')
  // The message goes in on stdin, so it never appears in a process list.
  await exec(cwd, args, { stdin: text ? `${text}\n` : undefined })
}

// Linked worktrees

export async function listWorktrees(cwd: string): Promise<ParsedWorktree[]> {
  return parseWorktrees((await tryRun(cwd, ['worktree', 'list', '--porcelain'])) ?? '')
}

/** `create` makes `branch` from HEAD, otherwise `branch` must already exist and be free. */
export async function addWorktree(
  cwd: string,
  folder: string,
  branch: string,
  create: boolean
): Promise<void> {
  await assertBranchName(cwd, branch)
  const exists = await refExists(cwd, `refs/heads/${branch}`)
  if (create && exists) throw new Error(`A branch named "${branch}" already exists`)
  if (!create && !exists) throw new Error(`There is no branch named "${branch}"`)
  await exec(
    cwd,
    create
      ? ['worktree', 'add', '-b', branch, '--', folder]
      : ['worktree', 'add', '--', folder, branch]
  )
}

export async function removeWorktree(cwd: string, folder: string, force: boolean): Promise<void> {
  await exec(cwd, ['worktree', 'remove', ...(force ? ['--force'] : []), '--', folder])
}

export async function lockWorktree(cwd: string, folder: string, lock: boolean): Promise<void> {
  await exec(cwd, ['worktree', lock ? 'lock' : 'unlock', '--', folder])
}

export async function pruneWorktrees(cwd: string): Promise<void> {
  await exec(cwd, ['worktree', 'prune'])
}

/** True when the worktree has changes or untracked files that a plain remove would refuse. */
export async function worktreeDirty(folder: string): Promise<boolean> {
  return ((await tryRun(folder, ['status', '--porcelain'])) ?? '').length > 0
}

// Stash, cherry-pick and merge

const MAX_STASH_MESSAGE = 500

function stashRef(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > 10_000) throw new Error('Invalid stash')
  return `stash@{${index}}`
}

/** `%gs` reads "On main: message" or "WIP on main: abc1234 subject". */
export function parseStashSubject(subject: string): { branch: string | null; message: string } {
  const named = /^On ([^:]+): ([\s\S]*)$/.exec(subject)
  if (named) return { branch: named[1], message: named[2] }
  const wip = /^WIP on ([^:]+): ([\s\S]*)$/.exec(subject)
  if (wip) return { branch: wip[1], message: `WIP: ${wip[2]}` }
  return { branch: null, message: subject }
}

export async function listStashes(cwd: string): Promise<StashEntry[]> {
  const format = ['%H', '%ct', '%gs'].join('%x1f') + '%x1e'
  const out = (await tryRun(cwd, ['stash', 'list', `--format=${format}`])) ?? ''
  const entries: StashEntry[] = []
  for (const row of out.split(RS)) {
    const text = row.replace(/^\n/, '')
    if (!text) continue
    const [hash, at, subject] = text.split(FS)
    entries.push({
      index: entries.length,
      hash,
      createdAt: toInt(at) ?? 0,
      ...parseStashSubject(subject ?? '')
    })
  }
  return entries
}

/** The stash must still be at `index` with the hash the user saw. */
async function checkStash(cwd: string, index: number, hash: string): Promise<string> {
  const ref = stashRef(index)
  if (typeof hash !== 'string' || !HASH_RE.test(hash)) throw new Error('Invalid stash')
  const now = await tryRun(cwd, ['rev-parse', '--verify', '-q', ref])
  if (!now || !now.toLowerCase().startsWith(hash.toLowerCase())) {
    throw new Error('The stash list changed. Reload it and try again.')
  }
  return ref
}

export async function stashPush(
  cwd: string,
  message: string,
  includeUntracked: boolean,
  only: string[] = []
): Promise<void> {
  const text = message.trim()
  if (text.length > MAX_STASH_MESSAGE) throw new Error('The stash message is too long')
  // Literal only with paths: without them git's own `:/` for untracked files would stop matching.
  const args = [...(only.length > 0 ? ['--literal-pathspecs'] : []), 'stash', 'push']
  if (includeUntracked) args.push('--include-untracked')
  // The message is the value of -m, so it cannot be read as an option.
  if (text) args.push('-m', text)
  if (only.length > 0) args.push('--', ...only)
  const out = await run(cwd, args)
  // Git exits 0 and says so on stdout when there was nothing to save.
  if (/no local changes to save/i.test(out)) throw new Error('There are no changes to stash')
}

/**
 * Stashes only these files, staged and unstaged changes together, new files included.
 * Git's own `stash push -- <paths>` also saves every other staged file and fails on a staged
 * rename, so the index is emptied first and the other files' staged state is put back after.
 */
export async function stashPaths(cwd: string, message: string, paths: string[]): Promise<void> {
  const wanted = pathsOf(await knownPaths(cwd, paths))
  const { entries, head } = await getStatus(cwd)
  if (head === null) throw new Error('Make a first commit before stashing')
  if (entries.some((e) => e.conflicted)) throw new Error('Resolve the conflicts before stashing')
  const staged = entries.filter((e) => e.index)
  const tree = staged.length > 0 ? (await run(cwd, ['write-tree'])).trim() : null
  let restage = staged
  try {
    if (tree) {
      await run(cwd, ['--literal-pathspecs', 'restore', '--staged', '--', ...pathsOf(staged)])
    }
    // A staged edit undone in the work tree leaves nothing to stash: its staged state stays.
    const changed = new Set(pathsOf((await getStatus(cwd)).entries))
    const targets = wanted.filter((p) => changed.has(p))
    if (targets.length === 0) throw new Error('There are no changes to stash')
    await stashPush(cwd, message, true, targets)
    restage = staged.filter((e) => !pathsOf([e]).some((p) => targets.includes(p)))
  } finally {
    if (tree && restage.length > 0) {
      const source = `--source=${tree}`
      const files = pathsOf(restage)
      await run(cwd, ['--literal-pathspecs', 'restore', source, '--staged', '--', ...files])
    }
  }
}

export async function stashApply(cwd: string, index: number, hash: string): Promise<void> {
  await run(cwd, ['stash', 'apply', '--quiet', await checkStash(cwd, index, hash)])
}

export async function stashPop(cwd: string, index: number, hash: string): Promise<void> {
  await run(cwd, ['stash', 'pop', '--quiet', await checkStash(cwd, index, hash)])
}

export async function stashDrop(cwd: string, index: number, hash: string): Promise<void> {
  await run(cwd, ['stash', 'drop', '--quiet', await checkStash(cwd, index, hash)])
}

async function gitPathExists(cwd: string, name: string): Promise<string | null> {
  const rel = await tryRun(cwd, ['rev-parse', '--git-path', name])
  if (!rel) return null
  const full = resolve(cwd, rel)
  return existsSync(full) ? full : null
}

const OPERATION_FILES: [string, OperationKind][] = [
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert']
]

export const NO_OPERATION = 'There is no merge, cherry-pick, revert or rebase in progress'

const REBASE_DIRS = ['rebase-merge', 'rebase-apply']

/** The rebase directory of a running rebase. `git am` also uses rebase-apply: not ours. */
async function rebaseDir(cwd: string): Promise<string | null> {
  for (const name of REBASE_DIRS) {
    const dir = await gitPathExists(cwd, name)
    if (dir && !existsSync(resolve(dir, 'applying'))) return dir
  }
  return null
}

/** "3 of 7" from the two counter files of a rebase, or `null` when either is missing. */
function readRebaseStep(dir: string): { current: number; total: number } | null {
  const read = (names: string[]): number | null => {
    for (const name of names) {
      try {
        const n = Number.parseInt(readFileSync(resolve(dir, name), 'utf8').trim(), 10)
        if (Number.isInteger(n) && n > 0) return n
      } catch {
        // Try the other backend's file name.
      }
    }
    return null
  }
  // rebase-merge counts with msgnum and end, rebase-apply with next and last.
  const current = read(['msgnum', 'next'])
  const total = read(['end', 'last'])
  return current && total && current <= total ? { current, total } : null
}

/** The kind of the merge, cherry-pick, revert or rebase waiting for the user, and its target. */
async function findOperation(cwd: string): Promise<{
  kind: OperationKind
  target: string | null
  step: { current: number; total: number } | null
} | null> {
  let kind: OperationKind | null = null
  let file: string | null = null
  let step: { current: number; total: number } | null = null
  // A rebase replays commits one by one and may leave CHERRY_PICK_HEAD too: it wins.
  const dir = await rebaseDir(cwd)
  if (dir) {
    kind = 'rebase'
    file = resolve(dir, 'onto')
    step = readRebaseStep(dir)
  }
  for (const [name, candidate] of kind ? [] : OPERATION_FILES) {
    file = await gitPathExists(cwd, name)
    if (file) {
      kind = candidate
      break
    }
  }
  if (!file || !kind) return null
  let target: string | null
  try {
    const first = readFileSync(file, 'utf8').split('\n')[0].trim()
    target = HASH_RE.test(first) ? first.slice(0, 7) : null
  } catch {
    target = null
  }
  return { kind, target, step }
}

/** The merge, cherry-pick, revert or rebase waiting for the user, or `null`. */
export async function getOperation(cwd: string): Promise<OperationState | null> {
  const found = await findOperation(cwd)
  if (!found) return null
  const conflicts = (await getStatus(cwd)).entries.filter((e) => e.conflicted)
  const conflictKinds: Record<string, ConflictKind> = {}
  for (const e of conflicts) if (e.conflict) conflictKinds[e.path] = e.conflict
  return { ...found, conflicted: conflicts.map((e) => e.path), conflictKinds }
}

async function assertNoOperation(cwd: string): Promise<void> {
  if (await readBisect(cwd)) {
    throw new Error(
      'A bisect is in progress. Finish or abort it before starting another operation.'
    )
  }
  const state = await getOperation(cwd)
  if (state) {
    throw new Error(
      `A ${state.kind} is already in progress. Continue or abort it before starting another.`
    )
  }
}

/** After a stop: conflicts mean the user decides, anything else is an error to report. */
async function settle(cwd: string, abort: string[], failure: unknown): Promise<OperationResult> {
  const state = await getOperation(cwd)
  if (state && state.conflicted.length > 0) return { conflicted: true }
  if (state) {
    // Stopped without conflicts, for example a cherry-pick that became empty.
    await tryRun(cwd, abort)
  }
  throw failure instanceof Error ? failure : new Error(String(failure))
}

/** `hash` is one commit, or several picked in the order given (oldest first). */
export async function cherryPick(cwd: string, hash: string | string[]): Promise<OperationResult> {
  const hashes = Array.isArray(hash) ? hash : [hash]
  if (hashes.length === 0) throw new Error('Invalid commit hash')
  for (const h of hashes) {
    if (typeof h !== 'string' || !HASH_RE.test(h)) throw new Error('Invalid commit hash')
    if ((await tryRun(cwd, ['cat-file', '-e', `${h}^{commit}`])) === null) {
      throw new Error('That commit does not exist in this repository')
    }
  }
  await assertNoOperation(cwd)
  let merges = false
  for (const h of hashes) {
    const parents = (await tryRun(cwd, ['rev-list', '--parents', '-n', '1', h])) ?? ''
    if (parents.trim().split(' ').length > 2) merges = true
  }
  // shortcut: a merge is picked against its first parent (-m 1, the branch it was merged into); add a parent choice if -m 2 is ever needed.
  // git >= 2.21 accepts -m on plain commits too, so one flag covers a mixed list.
  const mainline = merges ? ['-m', '1'] : []
  try {
    await run(cwd, ['cherry-pick', ...mainline, ...hashes])
    return { conflicted: false }
  } catch (err) {
    const state = await getOperation(cwd)
    if (state && state.conflicted.length === 0) {
      // Stopped with nothing to resolve: the changes are already in the branch.
      await tryRun(cwd, ['cherry-pick', '--abort'])
      throw new Error('Nothing to apply: the changes of this commit are already in the branch.', {
        cause: err
      })
    }
    return settle(cwd, ['cherry-pick', '--abort'], err)
  }
}

/**
 * Net change of each path over commits listed oldest first, from `git log --name-status`
 * lines, sorted by path. A path added then deleted again is left out. Merge commits list no files.
 */
export function touchedFiles(output: string): TouchedFile[] {
  const first = new Map<string, string>()
  const last = new Map<string, string>()
  for (const line of output.split('\n')) {
    const parts = line.split('\t')
    if (parts.length < 2) continue
    const kind = parts[0][0]
    const file = parts[parts.length - 1]
    if (!first.has(file)) first.set(file, kind)
    last.set(file, kind)
  }
  const files: TouchedFile[] = []
  for (const [path, f] of first) {
    const l = last.get(path)
    if (f === 'A') {
      if (l !== 'D') files.push({ path, kind: 'added' })
    } else if (l === 'D') files.push({ path, kind: 'deleted' })
    else if (f === 'R' || l === 'R') files.push({ path, kind: 'renamed' })
    else files.push({ path, kind: 'modified' })
  }
  return files.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0))
}

/** For a selection of commits, oldest first: which HEAD already has, and the files they change. */
export async function selectionInfo(cwd: string, hashes: string[]): Promise<SelectionInfo> {
  for (const h of hashes) {
    if (typeof h !== 'string' || !HASH_RE.test(h)) throw new Error('Invalid commit hash')
  }
  const onHead: string[] = []
  for (const h of hashes) {
    if ((await tryRun(cwd, ['merge-base', '--is-ancestor', h, 'HEAD'])) !== null) onHead.push(h)
  }
  const log = await run(cwd, ['log', '--no-walk=unsorted', '--name-status', '--format=', ...hashes])
  return { onHead, files: touchedFiles(log) }
}

export async function merge(
  cwd: string,
  branch: string,
  mode: MergeMode = 'ff'
): Promise<OperationResult> {
  if (typeof branch !== 'string' || !branch || branch.startsWith('-')) {
    throw new Error('Invalid branch name')
  }
  const isLocal = await refExists(cwd, `refs/heads/${branch}`)
  if (!isLocal && !(await refExists(cwd, `refs/remotes/${branch}`))) {
    throw new Error(`There is no branch named "${branch}"`)
  }
  await assertNoOperation(cwd)
  if (mode === 'squash') return squashMerge(cwd, branch)
  // `--no-edit` keeps an editor out of it. Without `--no-ff` git may fast-forward.
  const args = ['merge', '--no-edit', mode === 'no-ff' ? '--no-ff' : '--ff', branch]
  try {
    await run(cwd, args)
    return { conflicted: false }
  } catch (err) {
    return settle(cwd, ['merge', '--abort'], err)
  }
}

/**
 * `git merge --squash` only stages the result, so commit it here.
 * shortcut: a conflict is undone and reported, there is no resolve flow (a squash leaves no
 * MERGE_HEAD for the operation banner), upgrade when users ask to resolve a squash in the app.
 */
async function squashMerge(cwd: string, branch: string): Promise<OperationResult> {
  try {
    await run(cwd, ['merge', '--squash', branch])
    if ((await tryRun(cwd, ['diff', '--cached', '--quiet'])) !== null) {
      throw new Error('Nothing to merge: the branch has no changes the current branch lacks.')
    }
    await run(cwd, ['commit', '-m', `🔀 (merge): Squash merge ${branch}`])
    return { conflicted: false }
  } catch (err) {
    const conflict = Boolean(await tryRun(cwd, ['diff', '--name-only', '--diff-filter=U']))
    await tryRun(cwd, ['reset', '--merge'])
    throw conflict
      ? new Error(
          `Squash merge of "${branch}" has conflicts and was undone. Merge it normally to resolve them.`,
          { cause: err }
        )
      : err
  }
}

const CONFLICT_MARKER = /^(<{7}|>{7})( |$)/m
const MAX_SCAN_BYTES = 5 * 1024 * 1024

/**
 * The absolute path of a regular file inside the repository, or `null`. A symlink, or a path that
 * goes through one out of the repository, is not followed: nothing outside is read or written.
 */
function workFile(cwd: string, path: string): string | null {
  try {
    const root = realpathSync(cwd)
    const full = resolve(root, path)
    if (full === root || !full.startsWith(root + sep)) return null
    if (!lstatSync(full).isFile()) return null
    const parent = realpathSync(dirname(full))
    return parent === root || parent.startsWith(root + sep) ? full : null
  } catch {
    return null
  }
}

/** Files that still carry conflict markers. Missing, huge, binary and symlinked files are skipped. */
function stillMarked(cwd: string, paths: string[]): string[] {
  const marked: string[] = []
  for (const path of paths) {
    const full = workFile(cwd, path)
    if (!full) continue
    try {
      if (lstatSync(full).size > MAX_SCAN_BYTES) continue
      if (CONFLICT_MARKER.test(readFileSync(full, 'utf8'))) marked.push(path)
    } catch {
      // Deleted by the user: that is a resolution.
    }
  }
  return marked
}

/**
 * Stages the files the user fixed, then finishes the merge, cherry-pick or revert. Refuses while a
 * file still holds conflict markers.
 */
export async function continueOperation(cwd: string): Promise<void> {
  const state = await getOperation(cwd)
  if (!state) throw new Error(NO_OPERATION)
  const marked = stillMarked(cwd, state.conflicted)
  if (marked.length > 0) {
    throw new Error(
      `These files still contain conflict markers: ${marked.slice(0, 5).join(', ')}${marked.length > 5 ? ', ...' : ''}`
    )
  }
  if (state.conflicted.length > 0) await run(cwd, ['add', '-A', '--', ...state.conflicted])
  // `true` as the editor accepts the message git prepared.
  const env = { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' }
  if (state.kind === 'merge') await run(cwd, ['commit', '--no-edit'], env)
  else if (state.kind === 'rebase') await rebaseStep(cwd, 'continue', env)
  else await run(cwd, [state.kind, '--continue'], env)
}

export async function abortOperation(cwd: string): Promise<void> {
  const state = await getOperation(cwd)
  if (!state) throw new Error(NO_OPERATION)
  await run(cwd, [state.kind, '--abort'])
}

// Merge conflicts: read a file's regions, resolve them, or resolve the whole file

const NOT_FILE = 'This path is not a plain file inside the repository'

/** The status entry of a path that is in conflict right now. Nothing else is accepted. */
async function conflictedEntry(
  cwd: string,
  path: unknown
): Promise<StatusEntry & { conflict: ConflictKind }> {
  if (typeof path !== 'string' || !path || path.includes('\0')) throw new Error('Invalid file path')
  const entry = (await getStatus(cwd)).entries.find((e) => e.path === path)
  if (!entry || !entry.conflicted || !entry.conflict) throw new Error(`${path} is not in conflict`)
  return { ...entry, conflict: entry.conflict }
}

/** A submodule conflict names a commit, not text. Git lists mode 160000 for its stages. */
async function isSubmodule(cwd: string, path: string): Promise<boolean> {
  const out = await run(cwd, ['ls-files', '-u', '-z', '--', path])
  return out.split('\0').some((entry) => entry.startsWith('160000 '))
}

const fingerprintOf = (data: Buffer): string => createHash('sha1').update(data).digest('hex')

type ConflictText =
  | { ok: true; text: string; fingerprint: string; full: string }
  | { ok: false; reason: 'binary' | 'too-large' | 'symlink' }

/** Reads the work-tree file as text, unless it is not a plain, small, UTF-8 file. */
function readConflictText(cwd: string, path: string): ConflictText {
  const full = workFile(cwd, path)
  if (!full) return { ok: false, reason: 'symlink' }
  if (lstatSync(full).size > MAX_CONFLICT_BYTES) return { ok: false, reason: 'too-large' }
  const data = readFileSync(full)
  if (data.subarray(0, 8000).includes(0)) return { ok: false, reason: 'binary' }
  const text = data.toString('utf8')
  // Text that does not survive a round trip is not UTF-8: writing it back would corrupt it.
  if (!Buffer.from(text, 'utf8').equals(data)) return { ok: false, reason: 'binary' }
  return { ok: true, text, fingerprint: fingerprintOf(data), full }
}

/**
 * One conflicted file as regions the user can pick from. A file without markers to edit (binary,
 * too large, a symlink, a submodule, or a delete-versus-modify) comes back without `segments`,
 * and only the whole-file `actions` apply.
 */
export async function getConflictFile(cwd: string, path: string): Promise<ConflictFile> {
  const entry = await conflictedEntry(cwd, path)
  const kind = entry.conflict
  const operation = (await findOperation(cwd))?.kind ?? null
  const file: ConflictFile = {
    path,
    kind,
    unsupported: null,
    detail: null,
    eol: null,
    finalNewline: false,
    segments: null,
    fingerprint: null,
    actions: conflictActions(kind),
    operation,
    labels: sideLabels(operation)
  }
  if (!hasMarkers(kind)) return { ...file, unsupported: 'whole-file' }
  if (await isSubmodule(cwd, path)) return { ...file, unsupported: 'submodule' }
  const read = readConflictText(cwd, path)
  if (!read.ok) return { ...file, unsupported: read.reason }
  try {
    const parsed = parseConflicts(read.text)
    return {
      ...file,
      eol: parsed.eol,
      finalNewline: parsed.finalNewline,
      segments: parsed.segments,
      fingerprint: read.fingerprint
    }
  } catch (err) {
    if (!(err instanceof ConflictParseError)) throw err
    return { ...file, unsupported: 'unparseable', detail: err.message }
  }
}

/** Writes through a temporary file in the same folder, so a crash never leaves half a file. */
function writeAtomic(full: string, data: string): void {
  const mode = lstatSync(full).mode & 0o7777
  const tmp = `${full}.gitdeck-${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, data, { mode, flag: 'wx' })
    chmodSync(tmp, mode)
    renameSync(tmp, full)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {
      // Never created.
    }
    throw err
  }
}

const MAX_CHOICES = 10_000
const MAX_RESULT_BYTES = 8 * 1024 * 1024
const CHOICES = new Set(['ours', 'theirs', 'both', 'base'])

/**
 * Applies a choice to each region of a file and writes it. The renderer sends choices and a
 * fingerprint, never the file: main re-reads it, refuses one that changed, and builds the result
 * itself. The file is staged once no region is left open.
 */
export async function resolveConflictRegions(
  cwd: string,
  request: ConflictRequest
): Promise<ConflictSaveResult> {
  const { path, fingerprint, choices } = request ?? {}
  if (typeof fingerprint !== 'string' || !/^[0-9a-f]{40}$/.test(fingerprint)) {
    throw new Error('The conflict request is not valid')
  }
  if (!Array.isArray(choices) || choices.length > MAX_CHOICES) {
    throw new Error('The conflict request is not valid')
  }
  for (const choice of choices) {
    const ok =
      choice === null ||
      (typeof choice === 'string' && CHOICES.has(choice)) ||
      (typeof choice === 'object' && typeof (choice as { text?: unknown }).text === 'string')
    if (!ok) throw new Error('The conflict request is not valid')
  }
  const entry = await conflictedEntry(cwd, path)
  if (!hasMarkers(entry.conflict)) {
    throw new Error(
      'This file has no conflict regions. Use Keep, Delete, Use current or Use incoming.'
    )
  }
  if (await isSubmodule(cwd, entry.path)) {
    throw new Error('Resolve a submodule conflict outside the app')
  }
  const read = readConflictText(cwd, entry.path)
  if (!read.ok) {
    throw new Error(
      read.reason === 'symlink'
        ? NOT_FILE
        : read.reason === 'too-large'
          ? 'This file is too large to resolve here'
          : 'This file is binary, not text. Use Use current or Use incoming.'
    )
  }
  if (read.fingerprint !== fingerprint) {
    throw new Error('The file changed since it was read. Reload the file and try again.')
  }
  let result: string
  try {
    result = applyResolutions(parseConflicts(read.text), choices)
  } catch (err) {
    if (err instanceof ConflictParseError) throw new Error(err.message, { cause: err })
    throw err
  }
  if (result.length > MAX_RESULT_BYTES) throw new Error('The result is too large')
  writeAtomic(read.full, result)
  const open = choices.filter((c) => c === null).length
  let staged = false
  if (open === 0 && stillMarked(cwd, [entry.path]).length === 0) {
    await run(cwd, ['add', '--', entry.path])
    staged = true
  }
  return { staged, open, fingerprint: fingerprintOf(Buffer.from(result, 'utf8')) }
}

/**
 * Resolves a whole file. `ours` and `theirs` are git's sides (see `sideLabels`), `keep` stages the
 * file as it is on disk (delete-versus-modify), `delete` removes it, and `mark-resolved` stages
 * a file that was fixed elsewhere, refused while a marker line is left in it. The caller asks the
 * user before `delete`.
 */
export async function resolveConflictFile(
  cwd: string,
  path: string,
  action: ConflictAction
): Promise<void> {
  const entry = await conflictedEntry(cwd, path)
  if (!conflictActions(entry.conflict).includes(action)) {
    throw new Error(`"${String(action).slice(0, 40)}" is not possible for this file`)
  }
  if (action !== 'delete' && (await isSubmodule(cwd, entry.path))) {
    throw new Error('Resolve a submodule conflict outside the app')
  }
  if (action === 'ours' || action === 'theirs') {
    await run(cwd, ['checkout', `--${action}`, '--', entry.path])
    await run(cwd, ['add', '--', entry.path])
  } else if (action === 'keep') {
    await run(cwd, ['add', '--', entry.path])
  } else if (action === 'delete') {
    await run(cwd, ['rm', '-f', '-q', '--', entry.path])
  } else {
    const marked = stillMarked(cwd, [entry.path])
    if (marked.length > 0) throw new Error('The file still contains conflict markers')
    // `-A` also stages a deletion, for a file that was removed by hand.
    await run(cwd, ['add', '-A', '--', entry.path])
  }
}

// Tags, revert, reset and remotes

/** Throws unless `name` is a valid tag name that does not look like an option. */
export async function assertTagName(cwd: string, name: string): Promise<void> {
  if (typeof name !== 'string' || !name || name.length > 255 || name.startsWith('-')) {
    throw new Error(`"${String(name).slice(0, 60)}" is not a valid tag name`)
  }
  if ((await tryRun(cwd, ['check-ref-format', `refs/tags/${name}`])) === null) {
    throw new Error(`"${name}" is not a valid tag name`)
  }
}

async function assertCommit(cwd: string, hash: unknown): Promise<string> {
  if (typeof hash !== 'string' || !HASH_RE.test(hash)) throw new Error('Invalid commit hash')
  if ((await tryRun(cwd, ['cat-file', '-e', `${hash}^{commit}`])) === null) {
    throw new Error('That commit does not exist in this repository')
  }
  return hash
}

// Preferred first. Anything else is not shown as a README.
const README_RE = /^readme(\.(md|markdown|mdown|txt|rst))?$/i
const README_RANK = ['.md', '.markdown', '.mdown', '', '.txt', '.rst']

/** The README at the top of a working tree, capped at `MAX_README_BYTES`. `null` when there is none. */
export function readReadme(
  cwd: string
): { name: string; markdown: string; truncated: boolean } | null {
  let names: string[]
  try {
    names = readdirSync(cwd).filter((n) => README_RE.test(n))
  } catch {
    return null
  }
  const ext = (n: string): string => (n.includes('.') ? n.slice(n.indexOf('.')).toLowerCase() : '')
  names.sort((a, b) => README_RANK.indexOf(ext(a)) - README_RANK.indexOf(ext(b)))
  for (const name of names) {
    const file = join(cwd, name)
    // A symlink could point anywhere on disk; only a plain file in the tree is read.
    if (!lstatSync(file).isFile()) continue
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(MAX_README_BYTES + 1)
      const read = readSync(fd, buf, 0, buf.length, 0)
      const truncated = read > MAX_README_BYTES
      const text = new TextDecoder().decode(buf.subarray(0, Math.min(read, MAX_README_BYTES)))
      return { name, markdown: text, truncated }
    } finally {
      closeSync(fd)
    }
  }
  return null
}

/** Commits per day on HEAD for the last 12 months, every day present. An empty repository is all zeros. */
export async function commitDays(cwd: string, now = new Date()): Promise<ActivityDay[]> {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (ACTIVITY_DAYS - 1))
  const out = await tryRun(cwd, [
    'log',
    `--since=${localDate(start)} 00:00`,
    '--format=%as',
    'HEAD',
    '--'
  ])
  return fillDays(countDates(out ? out.split('\n') : []), now)
}

const MAX_TAG_MESSAGE = 5000

export async function listTags(cwd: string): Promise<TagEntry[]> {
  const format =
    [
      '%(refname)',
      '%(objecttype)',
      '%(*objectname)',
      '%(objectname)',
      '%(creatordate:unix)',
      '%(contents:subject)'
    ].join('%1f') + '%1e'
  const out =
    (await tryRun(cwd, [
      'for-each-ref',
      '--sort=-creatordate',
      `--format=${format}`,
      'refs/tags'
    ])) ?? ''
  const tags: TagEntry[] = []
  for (const row of out.split(RS)) {
    const text = row.replace(/^\n/, '')
    if (!text) continue
    const [ref, type, target, object, at, subject] = text.split(FS)
    const annotated = type === 'tag'
    tags.push({
      name: ref.replace(/^refs\/tags\//, ''),
      hash: annotated && target ? target : object,
      annotated,
      message: annotated ? subject || null : null,
      createdAt: toInt(at) ?? 0
    })
  }
  return tags
}

/** A tag at `hash`, or at HEAD when `hash` is `null`. A message makes it annotated. */
export async function createTag(
  cwd: string,
  name: string,
  hash: string | null,
  message: string | null
): Promise<void> {
  await assertTagName(cwd, name)
  const target = hash === null ? 'HEAD' : await assertCommit(cwd, hash)
  if (hash === null && (await tryRun(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])) === null) {
    throw new Error('There is no commit to tag yet')
  }
  if (await refExists(cwd, `refs/tags/${name}`)) throw new Error(`The tag "${name}" already exists`)
  const text = (message ?? '').trim()
  if (text.length > MAX_TAG_MESSAGE) throw new Error('The tag message is too long')
  // The message goes in on stdin, never as an argument.
  if (text) await exec(cwd, ['tag', '-a', '-F', '-', name, target], { stdin: text + '\n' })
  else await run(cwd, ['tag', name, target])
}

export async function deleteTag(cwd: string, name: string): Promise<void> {
  await assertTagName(cwd, name)
  if (!(await refExists(cwd, `refs/tags/${name}`))) throw new Error(`There is no tag "${name}"`)
  await run(cwd, ['tag', '-d', name])
}

/**
 * The remote a tag goes to: `origin`, else the only remote. Unlike pull and push it does not
 * need a checked-out branch, because a tag belongs to no branch.
 */
export async function getTagRemote(cwd: string): Promise<RemoteTarget> {
  const remotes = await getRemotes(cwd)
  if (remotes.length === 0) throw new Error('This repository has no remote')
  const remote =
    remotes.find((r) => r.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : null)
  if (!remote) throw new Error('Several remotes exist and none is named origin.')
  return { remote: remote.name, url: remote.url, hasUpstream: false, branch: '' }
}

const LS_REMOTE_MS = 20_000

/** Tag name to the commit it points at on the tag remote, with annotated tags peeled. */
export async function remoteTags(
  cwd: string,
  env: Record<string, string> = {}
): Promise<Record<string, string>> {
  const target = await getTagRemote(cwd)
  const out = await exec(cwd, ['ls-remote', '--tags', '--', target.remote], {
    env,
    timeout: LS_REMOTE_MS
  })
  return parseLsRemoteTags(out)
}

export function parseLsRemoteTags(out: string): Record<string, string> {
  const tags: Record<string, string> = {}
  for (const line of out.split('\n')) {
    const [hash, ref] = line.trim().split('\t')
    if (!hash || !ref?.startsWith('refs/tags/')) continue
    const peeled = ref.endsWith('^{}')
    const name = ref.slice('refs/tags/'.length, peeled ? -3 : undefined)
    // The peeled line names the commit, so it wins over the tag object's hash.
    if (peeled || !(name in tags)) tags[name] = hash
  }
  return tags
}

async function tagRefspec(cwd: string, name: string, deleting: boolean): Promise<string[]> {
  await assertTagName(cwd, name)
  const target = await getTagRemote(cwd)
  // Deleting only needs the name, because the local tag may already be gone.
  if (!deleting && !(await refExists(cwd, `refs/tags/${name}`))) {
    throw new Error(`There is no tag "${name}"`)
  }
  const ref = `refs/tags/${name}`
  return ['push', '--progress', '--', target.remote, deleting ? `:${ref}` : ref]
}

export async function pushTag(
  cwd: string,
  name: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const args = await tagRefspec(cwd, name, false)
  await slots.run(() => progressProcess(cwd, args, env, onLine))
}

export async function deleteRemoteTag(
  cwd: string,
  name: string,
  env: Record<string, string> = {},
  onLine: (line: string) => void = () => {}
): Promise<void> {
  const args = await tagRefspec(cwd, name, true)
  await slots.run(() => progressProcess(cwd, args, env, onLine))
}

/** Reverts one commit onto the current branch. Stops on conflicts, like a cherry-pick. */
export async function revert(cwd: string, hash: string): Promise<OperationResult> {
  await assertCommit(cwd, hash)
  await assertNoOperation(cwd)
  const parents = (await tryRun(cwd, ['rev-list', '--parents', '-n', '1', hash])) ?? ''
  if (parents.split(' ').length > 2) {
    throw new Error(
      'This is a merge commit. Reverting a merge needs a mainline, which is not supported.'
    )
  }
  if ((await currentBranch(cwd)) === null) {
    throw new Error('Check out a branch first. HEAD is detached.')
  }
  try {
    await run(cwd, ['revert', '--no-edit', hash])
    return { conflicted: false }
  } catch (err) {
    const state = await getOperation(cwd)
    if (state && state.conflicted.length === 0) {
      // Stopped with nothing to resolve: the commit was already undone.
      await tryRun(cwd, ['revert', '--abort'])
      throw new Error('Nothing to revert: the changes of this commit are already undone.', {
        cause: err
      })
    }
    return settle(cwd, ['revert', '--abort'], err)
  }
}

/** What a hard reset to `hash` would lose, for the confirm. */
export async function getResetImpact(cwd: string, hash: string): Promise<ResetImpact> {
  await assertCommit(cwd, hash)
  const count = toInt(await tryRun(cwd, ['rev-list', '--count', `${hash}..HEAD`]))
  const status = await getStatus(cwd)
  return {
    commits: count ?? 0,
    files: status.entries.filter((e) => !e.untracked).length
  }
}

export async function reset(cwd: string, hash: string, mode: ResetMode): Promise<void> {
  if (mode !== 'soft' && mode !== 'mixed' && mode !== 'hard') throw new Error('Unknown reset mode')
  await assertCommit(cwd, hash)
  await assertNoOperation(cwd)
  await run(cwd, ['reset', `--${mode}`, hash])
}

const REMOTE_URL_RE =
  /^(?:(?:https?|ssh|git):\/\/[^\s/@:]+(?::\d+)?(?:\/\S*)?|(?:https?|ssh|git):\/\/[^\s/@]+@[^\s/@:]+(?::\d+)?(?:\/\S*)?|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:\S+|\/\S*|[A-Za-z]:[\\/]\S*)$/

/** Throws unless `name` is a safe remote name that does not look like an option. */
export async function assertRemoteName(cwd: string, name: string): Promise<void> {
  if (typeof name !== 'string' || !name || name.length > 100 || name.startsWith('-')) {
    throw new Error('The remote name is not valid')
  }
  if (
    /\s/.test(name) ||
    (await tryRun(cwd, ['check-ref-format', `refs/remotes/${name}/x`])) === null
  ) {
    throw new Error('The remote name is not valid')
  }
}

/** Throws for a URL that carries a secret or could run a helper program. */
export function assertRemoteUrl(url: string): string {
  const value = typeof url === 'string' ? url.trim() : ''
  if (!value || value.length > 2048 || value.startsWith('-') || value.includes('::')) {
    throw new Error('The remote URL is not valid')
  }
  // `https://token@host` and `https://user:password@host` keep secrets out of .git/config.
  if (/^https?:\/\/[^/]*@/i.test(value) || /^[a-z]+:\/\/[^/@]*:[^/@]*@/i.test(value)) {
    throw new Error('Do not put a username, password or token in the URL. Sign in with an account.')
  }
  if (!REMOTE_URL_RE.test(value)) throw new Error('The remote URL is not valid')
  return value
}

async function remoteExists(cwd: string, name: string): Promise<boolean> {
  return (await getRemotes(cwd)).some((r) => r.name === name)
}

export async function addRemote(cwd: string, name: string, url: string): Promise<void> {
  await assertRemoteName(cwd, name)
  const clean = assertRemoteUrl(url)
  if (await remoteExists(cwd, name)) throw new Error(`The remote "${name}" already exists`)
  await run(cwd, ['remote', 'add', '--', name, clean])
}

export async function renameRemote(cwd: string, from: string, to: string): Promise<void> {
  await assertRemoteName(cwd, from)
  await assertRemoteName(cwd, to)
  if (!(await remoteExists(cwd, from))) throw new Error(`There is no remote "${from}"`)
  if (await remoteExists(cwd, to)) throw new Error(`The remote "${to}" already exists`)
  const chosen = await getDefaultRemote(cwd)
  await run(cwd, ['remote', 'rename', '--', from, to])
  if (chosen === from) await setDefaultRemote(cwd, to)
}

export async function removeRemote(cwd: string, name: string): Promise<void> {
  await assertRemoteName(cwd, name)
  if (!(await remoteExists(cwd, name))) throw new Error(`There is no remote "${name}"`)
  const chosen = await getDefaultRemote(cwd)
  await run(cwd, ['remote', 'remove', '--', name])
  // A later remote of the same name must not inherit the choice.
  if (chosen === name) await setDefaultRemote(cwd, null)
}

// Rebase and hunk staging

/**
 * `rebase --continue` or `--skip`. The next commit may conflict in turn: that is not a failure,
 * the banner shows the new files.
 */
async function rebaseStep(
  cwd: string,
  step: 'continue' | 'skip',
  env: Record<string, string>
): Promise<void> {
  try {
    await run(cwd, ['rebase', `--${step}`], env)
  } catch (err) {
    const next = await getOperation(cwd)
    if (next?.kind === 'rebase' && next.conflicted.length > 0) return
    throw err
  }
}

/** Drops the commit the rebase stopped on. Only a rebase can skip. */
export async function skipOperation(cwd: string): Promise<void> {
  const state = await getOperation(cwd)
  if (!state) throw new Error(NO_OPERATION)
  if (state.kind !== 'rebase') throw new Error('Only a rebase can skip a commit')
  await rebaseStep(cwd, 'skip', { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' })
}

/**
 * Replays the current branch on top of `onto`: a local branch, a remote branch (`origin/x`) or a
 * commit hash. Non-interactive only. Stops on conflicts, like a merge.
 */
export async function rebase(cwd: string, onto: string): Promise<OperationResult> {
  if (typeof onto !== 'string' || !onto || onto.length > 255 || onto.startsWith('-')) {
    throw new Error('Invalid branch or commit')
  }
  // First: during a rebase HEAD is detached, and "already in progress" is the useful answer.
  await assertNoOperation(cwd)
  const branch = await currentBranch(cwd)
  if (!branch) throw new Error('Check out a branch first. HEAD is detached.')
  let ref: string
  if (await refExists(cwd, `refs/heads/${onto}`)) ref = `refs/heads/${onto}`
  else if (await refExists(cwd, `refs/remotes/${onto}`)) ref = `refs/remotes/${onto}`
  else if (
    HASH_RE.test(onto) &&
    (await tryRun(cwd, ['cat-file', '-e', `${onto}^{commit}`])) !== null
  )
    ref = onto
  else throw new Error(`There is no branch or commit named "${onto}"`)
  if (ref === `refs/heads/${branch}`) throw new Error('A branch cannot be rebased onto itself')
  const status = await getStatus(cwd)
  if (status.entries.some((e) => !e.untracked)) {
    throw new Error('Commit or stash your changes before rebasing.')
  }
  const env = { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' }
  try {
    // Config that would stash, reorder or open an editor is switched off for this run.
    await exec(cwd, ['-c', 'rebase.autoStash=false', 'rebase', '--no-autosquash', ref], { env })
    return { conflicted: false }
  } catch (err) {
    return settle(cwd, ['rebase', '--abort'], err)
  }
}

const MAX_REBASE_COMMITS = 500
const MAX_REWORD_MESSAGE = 10_000
const REBASE_ACTIONS = new Set(['pick', 'reword', 'squash', 'fixup', 'drop'])

/** POSIX single quotes: git runs the editor and `exec` lines through `sh`. */
function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * The commits an interactive rebase onto `base` would replay, oldest first, and which of them a
 * remote-tracking branch already has. `base` is a commit of the current branch's history.
 */
export async function rebasePlan(cwd: string, base: string): Promise<RebasePlan> {
  await assertCommit(cwd, base)
  if (!(await currentBranch(cwd))) throw new Error('Check out a branch first. HEAD is detached.')
  if ((await tryRun(cwd, ['merge-base', '--is-ancestor', base, 'HEAD'])) === null) {
    throw new Error('Choose a commit in the history of the current branch')
  }
  const out = await run(cwd, [
    'log',
    '--reverse',
    `--format=${RS}%H${FS}%P${FS}%B`,
    `-n${MAX_REBASE_COMMITS + 1}`,
    `${base}..HEAD`
  ])
  const commits: RebasePlan['commits'] = []
  for (const record of out.split(RS)) {
    if (!record.trim()) continue
    const [hash, parents, ...body] = record.replace(/^\n/, '').split(FS)
    if (parents.includes(' ')) {
      throw new Error(
        'There is a merge commit in this range. Interactive rebase does not replay merges.'
      )
    }
    const message = body.join(FS).trim()
    commits.push({ hash, subject: message.split('\n')[0], message })
  }
  if (commits.length === 0) throw new Error('There are no commits after that one to rebase')
  if (commits.length > MAX_REBASE_COMMITS) {
    throw new Error(`Too many commits to rebase at once (the limit is ${MAX_REBASE_COMMITS})`)
  }
  const unpushed = new Set(
    (await run(cwd, ['rev-list', 'HEAD', '--not', base, '--remotes'])).split('\n').filter(Boolean)
  )
  return { commits, pushed: commits.map((c) => c.hash).filter((h) => !unpushed.has(h)) }
}

/**
 * Runs `git rebase -i` onto `base` with a todo built here from checked hashes and actions. The
 * todo reaches git through a temp file (GIT_SEQUENCE_EDITOR copies it), a reworded message goes
 * in its own file, so no user text is ever part of a command line. Stops on conflicts, like a merge.
 */
export async function rebaseRun(
  cwd: string,
  base: string,
  todo: RebaseTodoItem[],
  allowPushed: boolean
): Promise<OperationResult> {
  await assertNoOperation(cwd)
  const plan = await rebasePlan(cwd, base)
  const status = await getStatus(cwd)
  if (status.entries.some((e) => !e.untracked)) {
    throw new Error('Commit or stash your changes before rebasing.')
  }
  if (plan.pushed.length > 0 && !allowPushed) {
    throw new Error('Some of these commits are already pushed. Rewriting them needs a force push.')
  }
  if (!Array.isArray(todo) || todo.length !== plan.commits.length) {
    throw new Error('The todo list must name every commit once')
  }
  const known = new Set(plan.commits.map((c) => c.hash))
  const seen = new Set<string>()
  for (const item of todo) {
    if (!item || !REBASE_ACTIONS.has(item.action) || !known.has(item.hash) || seen.has(item.hash)) {
      throw new Error('The todo list is not valid')
    }
    seen.add(item.hash)
    if (item.action === 'reword') {
      const message = typeof item.message === 'string' ? item.message.trim() : ''
      if (!message || message.length > MAX_REWORD_MESSAGE) {
        throw new Error('A reworded commit needs a message')
      }
    }
  }
  const firstKept = todo.find((i) => i.action !== 'drop')
  if (!firstKept || firstKept.action === 'squash' || firstKept.action === 'fixup') {
    throw new Error('The first commit that is kept must be a pick or a reword')
  }
  const dir = mkdtempSync(join(tmpdir(), 'gitdeck-rebase-'))
  try {
    const lines: string[] = []
    todo.forEach((item, i) => {
      if (item.action === 'drop') return
      lines.push(`${item.action === 'reword' ? 'pick' : item.action} ${item.hash}`)
      if (item.action === 'reword') {
        const file = join(dir, `message-${i}`)
        writeFileSync(file, `${item.message!.trim()}\n`)
        lines.push(`exec git commit --amend --allow-empty -q -F ${shQuote(file)}`)
      }
    })
    const todoFile = join(dir, 'todo')
    writeFileSync(todoFile, `${lines.join('\n')}\n`)
    const env = { GIT_SEQUENCE_EDITOR: `cp ${shQuote(todoFile)}`, GIT_EDITOR: 'true' }
    await exec(
      cwd,
      ['-c', 'rebase.autoStash=false', '-c', 'rebase.autoSquash=false', 'rebase', '-i', base],
      { env }
    )
    return { conflicted: false }
  } catch (err) {
    return settle(cwd, ['rebase', '--abort'], err)
  } finally {
    // A stopped rebase has read the todo, but a reworded message is read when its exec runs.
    // That happens before the stop only for earlier commits, so keep the files while it runs.
    if (!(await getOperation(cwd))) rmSync(dir, { recursive: true, force: true })
  }
}

/** Checks the request, re-reads the file's diff and returns the one hunk as a patch. */
async function hunkPatch(cwd: string, request: HunkRequest, discard = false): Promise<string> {
  const { source, path, index, fingerprint, lines } = request
  if (source !== 'worktree' && source !== 'staged') throw new Error('Invalid hunk')
  if (!Number.isInteger(index) || index < 0 || index > 100_000) throw new Error('Invalid hunk')
  if (typeof fingerprint !== 'string' || !/^[0-9a-f]{8}$/.test(fingerprint)) {
    throw new Error('Invalid hunk')
  }
  const [entry] = await knownPaths(cwd, [path])
  if (entry.conflicted) throw new Error('Resolve the conflict before staging parts of this file')
  if (entry.origPath) throw new Error('A renamed file is staged as a whole, not hunk by hunk')
  if (source === 'worktree' && (entry.untracked || !entry.worktree)) {
    throw new Error(
      'Only changes to a tracked file can be staged hunk by hunk. Stage the whole file.'
    )
  }
  if (source === 'staged' && !entry.index) throw new Error(`${path} has nothing staged`)
  const patch = await run(cwd, [
    '-c',
    'core.quotepath=false',
    'diff',
    ...(source === 'staged' ? ['--cached'] : []),
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--unified=3',
    '--',
    path
  ])
  const parsed = parseUnifiedDiff(path, patch)
  if (parsed.binary || parsed.tooLarge) throw new Error('This file cannot be staged hunk by hunk')
  const parts = splitPatch(patch)
  const hunk = parsed.hunks[index]
  if (
    parts.hunks.length !== parsed.hunks.length ||
    !hunk ||
    hunkFingerprint(hunk.lines) !== fingerprint
  ) {
    throw new Error('The file changed since this diff was read. Reload the diff and try again.')
  }
  // The patch is rebuilt here from the file itself. Nothing from the renderer is applied.
  if (lines === undefined) return parts.header + parts.hunks[index]
  if (parsed.change) {
    throw new Error('A file that is created or deleted is staged as a whole, not line by line')
  }
  if (
    !Array.isArray(lines) ||
    lines.length > hunk.lines.length ||
    lines.some((n) => !Number.isInteger(n) || n < 0 || n >= hunk.lines.length) ||
    new Set(lines).size !== lines.length
  ) {
    throw new Error('Invalid line selection')
  }
  return linePatch(
    parts.header,
    parts.hunks[index],
    lines,
    // A discard reverts the worktree: the same patch an unstage builds, applied with --reverse.
    source === 'staged' || discard ? 'unstage' : 'stage'
  )
}

export async function stageHunk(cwd: string, request: HunkRequest): Promise<void> {
  if (request.source !== 'worktree') throw new Error('Only an unstaged hunk can be staged')
  const patch = await hunkPatch(cwd, request)
  await exec(cwd, ['apply', '--cached', '--recount', '--whitespace=nowarn', '-'], { stdin: patch })
}

export async function unstageHunk(cwd: string, request: HunkRequest): Promise<void> {
  if (request.source !== 'staged') throw new Error('Only a staged hunk can be unstaged')
  const patch = await hunkPatch(cwd, request)
  await exec(cwd, ['apply', '--cached', '--reverse', '--recount', '--whitespace=nowarn', '-'], {
    stdin: patch
  })
}

/** Throws away the selected changed lines of a tracked file's worktree diff. `git apply` writes all or nothing. */
export async function discardLines(cwd: string, request: HunkRequest): Promise<void> {
  if (request.source !== 'worktree' || request.lines === undefined) {
    throw new Error('Select unstaged lines to discard')
  }
  const patch = await hunkPatch(cwd, request, true)
  await exec(cwd, ['apply', '--reverse', '--recount', '--whitespace=nowarn', '-'], { stdin: patch })
}

// Bisect

/** The running bisect, or `null`. Read from the git dir, so it survives a restart. */
export async function readBisect(cwd: string): Promise<BisectState | null> {
  const dirs = await gitDirs(cwd)
  if (!dirs || !existsSync(resolve(dirs.gitDir, 'BISECT_START'))) return null
  let log = ''
  try {
    log = readFileSync(resolve(dirs.gitDir, 'BISECT_LOG'), 'utf8')
  } catch {
    // Just started: no log yet.
  }
  return { ...parseBisectLog(log), current: await tryRun(cwd, ['rev-parse', 'HEAD']) }
}

export async function bisectStart(cwd: string, bad: string, good: string): Promise<BisectState> {
  await assertCommit(cwd, bad)
  await assertCommit(cwd, good)
  if (
    bad === good ||
    (await tryRun(cwd, ['rev-parse', bad])) === (await tryRun(cwd, ['rev-parse', good]))
  ) {
    throw new Error('Pick a good commit that is different from the bad one')
  }
  await assertNoOperation(cwd) // also refuses a second bisect
  await run(cwd, ['bisect', 'start', bad, good])
  const state = await readBisect(cwd)
  if (!state) throw new Error('The bisect did not start')
  return state
}

export async function bisectMark(cwd: string, mark: BisectMark): Promise<BisectState> {
  if (mark !== 'good' && mark !== 'bad' && mark !== 'skip') throw new Error('Invalid bisect mark')
  const before = await readBisect(cwd)
  if (!before) throw new Error('There is no bisect in progress')
  if (before.result) throw new Error('The bisect has already found its commit. Finish it.')
  await run(cwd, ['bisect', mark])
  return (await readBisect(cwd)) ?? before
}

/** Ends the bisect and returns to the branch it started on. */
export async function bisectReset(cwd: string): Promise<void> {
  if (!(await readBisect(cwd))) throw new Error('There is no bisect in progress')
  await run(cwd, ['bisect', 'reset'])
}
