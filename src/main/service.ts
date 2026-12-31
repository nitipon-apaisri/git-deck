// The logic behind every IPC call. No electron import: dialogs, shell and event
// delivery are injected (`Ui`, `emitProgress`), so this runs under tsx tests.
import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { isAppIconId, type AppIconId } from '../shared/appIcon'
import type { Api, CloneProtocol, GitProgress, GitProgressOp } from '../shared/api'
import {
  addRepos,
  createProject,
  removeRepos,
  reorderProjects,
  updateProject,
  checkNotify,
  type ProjectInput,
  type ProjectPatch
} from '../shared/projects'
import type {
  Account,
  BranchDeleteResult,
  AccountInput,
  Cached,
  CheckoutTarget,
  ConflictAction,
  ConflictChoice,
  ConflictRequest,
  HunkRequest,
  RebaseTodoItem,
  DiffRequest,
  PullMode,
  Repo,
  RepoActivity,
  RepoReadme,
  RepoSummary,
  RepoTags,
  VerifiedUser,
  CreateChangeRequestInput
} from '../shared/types'
import {
  AI_PROVIDERS,
  AI_PROVIDER_IDS,
  isAiProvider,
  normalizeAiBaseUrl,
  type AiConfig,
  type AiProviderId
} from '../shared/ai'
import { TEST_PROMPT, buildPrompt, suggest as realSuggest, type SuggestOptions } from './ai'
import * as realGit from './git'
import { NO_OPERATION } from './git'
import { MAX_REGION_TEXT } from '../shared/conflict'
import { MAX_TAGS } from '../shared/overview'
import { accountIdFor } from './accountId'
import { gitAuthEnv } from './gitAuth'
import { TerminalManager, type SpawnPty } from './terminal'
import { watchRepo as realWatchRepo } from './watcher'
import { createProvider as realCreateProvider, normalizeBaseUrl } from './providers'
import type { GitProvider } from './providers/types'
import type { Store } from './store'
import { checkForUpdate, fetchReleaseNotes } from './updateCheck'
import { createPoller } from './notifyPoller'
import { ALL_NOTIFY_EVENTS, noticeBody } from '../shared/notify'
import { appendItem, markAllItemsRead, markItemRead, restoreItems } from '../shared/inbox'
import type { InboxItem } from '../shared/inbox'
import { allowHostTemporarily, setInsecureHosts } from './tls'
import { isHttp } from './urls'
import { fetchIconImage } from './iconImage'

/** `Api` minus the renderer-only event subscription. */
export type MainApi = Omit<Api, 'local'> & {
  local: Omit<Api['local'], 'onGitProgress' | 'onRepoChanged'>
}

export interface Ui {
  /** `null` when cancelled. */
  pickFolder(title: string): Promise<string | null>
  confirm(options: {
    message: string
    detail: string
    confirmLabel: string
    /** Shows the warning icon instead of the question mark. */
    warning?: boolean
  }): Promise<boolean>
  reveal(path: string): void
  openExternal(url: string): Promise<void>
  /** Shows the icon in the Dock and on every window. */
  applyAppIcon?(id: AppIconId): void
  /** The installed app version, for the update check. */
  version?: string
}

export type GitOps = Pick<
  typeof realGit,
  | 'repoRoot'
  | 'getRemotes'
  | 'getLocalInfo'
  | 'getGraph'
  | 'getCommitDetail'
  | 'fileHistory'
  | 'blame'
  | 'gitFetch'
  | 'cloneRepo'
  | 'getStatus'
  | 'getDiff'
  | 'stagePaths'
  | 'stageAll'
  | 'unstagePaths'
  | 'discardPaths'
  | 'createCommit'
  | 'getStagedDiff'
  | 'listBranches'
  | 'checkout'
  | 'createBranch'
  | 'renameBranch'
  | 'deleteBranch'
  | 'deleteRemoteBranch'
  | 'getBranchTarget'
  | 'getDefaultBranch'
  | 'pushBranch'
  | 'fastForwardBranch'
  | 'getRemoteBranchTarget'
  | 'getRemoteTarget'
  | 'pull'
  | 'push'
  | 'listWorktrees'
  | 'addWorktree'
  | 'removeWorktree'
  | 'lockWorktree'
  | 'pruneWorktrees'
  | 'worktreeDirty'
  | 'listStashes'
  | 'stashPush'
  | 'stashPaths'
  | 'stashApply'
  | 'stashPop'
  | 'stashDrop'
  | 'cherryPick'
  | 'selectionInfo'
  | 'merge'
  | 'getOperation'
  | 'continueOperation'
  | 'abortOperation'
  | 'listTags'
  | 'readReadme'
  | 'commitDays'
  | 'createTag'
  | 'deleteTag'
  | 'getTagRemote'
  | 'remoteTags'
  | 'pushTag'
  | 'deleteRemoteTag'
  | 'revert'
  | 'getResetImpact'
  | 'reset'
  | 'getRemotes'
  | 'addRemote'
  | 'renameRemote'
  | 'removeRemote'
  | 'setDefaultRemote'
  | 'getDefaultRemote'
  | 'rebase'
  | 'rebasePlan'
  | 'rebaseRun'
  | 'skipOperation'
  | 'readBisect'
  | 'bisectStart'
  | 'bisectMark'
  | 'bisectReset'
  | 'stageHunk'
  | 'unstageHunk'
  | 'discardLines'
  | 'getConflictFile'
  | 'resolveConflictRegions'
  | 'resolveConflictFile'
>

export interface ServiceDeps {
  store: Store
  ui: Ui
  emitProgress(progress: GitProgress): void
  emitRepoChanged(path: string): void
  emitInboxChanged?(): void
  emitTerminalData?(id: string, data: string): void
  emitTerminalExit?(id: string, exitCode: number): void
  /** Shows a PR/MR notification. Without it, nothing is polled. Text only: no URL, no token. */
  /** Resolves `null` when shown, else the system's reason. */
  emitNotify?(notice: {
    repoKey: string
    projectId: string
    title: string
    body: string
  }): Promise<string | null>
  /** Replaceable in tests: starts a pty. */
  spawnPty?: SpawnPty
  /** Replaceable in tests. */
  watchRepo?: typeof realWatchRepo
  createProvider?: (account: Pick<Account, 'id' | 'type' | 'baseUrl'>, token: string) => GitProvider
  git?: GitOps
  /** Replaceable in tests: asks the chosen provider for a commit message. */
  suggestMessage?: typeof realSuggest
}

const MAX_GRAPH_PAGE = 2000
const MAX_HIDDEN_REFS = 5000
const MAX_TOKEN_LENGTH = 512
const MAX_FILES_PER_CALL = 5000
const MAX_PATH_LENGTH = 4096
const MAX_MESSAGE_LENGTH = 100_000
const MAX_LABEL_LENGTH = 60
/** The account id of repositories opened from a folder. A real account id is a UUID. */
export const LOCAL_ACCOUNT = 'local'
const REPO_KEY_RE = /^([A-Za-z0-9_-]+):([A-Za-z0-9_.-]+)$/

const UNKNOWN_ERROR = 'Something went wrong'

/** Strips known tokens and URL credentials from a message before it leaves main. */
export function cleanMessage(err: unknown, secrets: readonly string[]): string {
  let message = err instanceof Error ? err.message : UNKNOWN_ERROR
  for (const secret of secrets) {
    if (secret.length >= 4) message = message.split(secret).join('[token]')
  }
  message = message.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, '$1')
  return message.trim() || UNKNOWN_ERROR
}

export function parseRepoKey(key: unknown): { accountId: string; remoteId: string } {
  const match = typeof key === 'string' ? REPO_KEY_RE.exec(key) : null
  if (!match) throw new Error('Invalid repository key')
  return { accountId: match[1], remoteId: match[2] }
}

/** Folder name for a clone: no separators, no leading dots, never empty. */
export function sanitizeFolderName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '')
  return cleaned.slice(0, 100) || 'repo'
}

function percentOf(line: string): number | null {
  const match = /(\d{1,3})%/.exec(line)
  return match ? Math.min(100, Number(match[1])) : null
}

const MODEL_RE = /^[A-Za-z0-9][\w.:/#@+-]{0,127}$/

/** Provider, model and URL from the page. The model never starts with `-`: it is a CLI argument. */
export function checkAiConfig(raw: unknown): AiConfig {
  const c = raw as Partial<Record<keyof AiConfig, unknown>> | null
  if (typeof c !== 'object' || c === null || !isAiProvider(c.provider)) {
    throw new Error('Choose an AI provider')
  }
  const config: AiConfig = { provider: c.provider }
  const model = typeof c.model === 'string' ? c.model.trim() : ''
  if (model) {
    if (!MODEL_RE.test(model)) throw new Error('The model name is not valid')
    config.model = model
  }
  if (c.provider === 'compatible') {
    config.baseUrl = normalizeAiBaseUrl(typeof c.baseUrl === 'string' ? c.baseUrl : '')
  }
  return config
}

function checkAiProvider(provider: unknown): AiProviderId {
  if (!isAiProvider(provider) || !AI_PROVIDERS[provider].key) {
    throw new Error('This provider takes no API key')
  }
  return provider
}

function normaliseInput(raw: unknown): AccountInput {
  if (typeof raw !== 'object' || raw === null) throw new Error('Invalid account details')
  const input = raw as Record<string, unknown>
  if (input['type'] !== 'github' && input['type'] !== 'gitlab') {
    throw new Error('Account type must be GitHub or GitLab')
  }
  const type = input['type']
  const baseUrl = normalizeBaseUrl(
    type,
    typeof input['baseUrl'] === 'string' ? input['baseUrl'] : ''
  )
  const token = typeof input['token'] === 'string' ? input['token'].trim() : ''
  if (!token) throw new Error('Access token is required')
  if (/\s/.test(token)) throw new Error('Access token must not contain spaces or line breaks')
  if (token.length > MAX_TOKEN_LENGTH) throw new Error('Access token is too long')
  const label =
    (typeof input['label'] === 'string' ? input['label'].trim() : '') || new URL(baseUrl).host
  if (label.length > MAX_LABEL_LENGTH) {
    throw new Error(`Account name must be at most ${MAX_LABEL_LENGTH} characters`)
  }
  return { type, label, baseUrl, token, allowInsecureTls: input['allowInsecureTls'] === true }
}

function cloneUrlFor(repo: Repo, protocol: CloneProtocol): string {
  if (protocol === 'https') {
    if (!isHttp(repo.httpUrl)) throw new Error('This repository has no HTTPS clone URL')
    return repo.httpUrl
  }
  if (protocol === 'ssh') {
    if (!/^(ssh:\/\/|[\w.-]+@[\w.-]+:)/.test(repo.sshUrl)) {
      throw new Error('This repository has no SSH clone URL')
    }
    return repo.sshUrl
  }
  throw new Error('Clone protocol must be https or ssh')
}

function checkFileList(files: unknown): string[] {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES_PER_CALL) {
    throw new Error('Choose at least one file')
  }
  for (const file of files) {
    if (typeof file !== 'string' || !file || file.length > MAX_PATH_LENGTH || file.includes('\0')) {
      throw new Error('A file name is not valid')
    }
  }
  return files as string[]
}

function checkBranchName(name: unknown): string {
  if (typeof name !== 'string' || !name || name.length > 255 || name.includes('\0')) {
    throw new Error('The branch name is not valid')
  }
  return name
}

function checkRebaseTodo(value: unknown): RebaseTodoItem[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 500) {
    throw new Error('The todo list is not valid')
  }
  return value.map((v) => {
    const i = v as Partial<RebaseTodoItem> | null
    if (
      typeof i?.hash !== 'string' ||
      !/^[0-9a-f]{40,64}$/i.test(i.hash) ||
      typeof i.action !== 'string' ||
      (i.message !== undefined && typeof i.message !== 'string')
    ) {
      throw new Error('The todo list is not valid')
    }
    return { hash: i.hash, action: i.action as RebaseTodoItem['action'], message: i.message }
  })
}

function checkChangeRequest(input: unknown): CreateChangeRequestInput {
  const i = input as Partial<CreateChangeRequestInput> | null
  const title = typeof i?.title === 'string' ? i.title.trim() : ''
  if (!title || title.length > 256) throw new Error('The title must be 1 to 256 characters')
  if (typeof i?.body !== 'string' || i.body.length > 60000)
    throw new Error('The description is too long')
  return {
    title,
    body: i.body,
    head: checkBranchName(i.head),
    base: checkBranchName(i.base),
    draft: i.draft === true
  }
}

const MAX_STASH_MESSAGE_LENGTH = 500
const MAX_TAG_MESSAGE_LENGTH = 5000

function checkTagName(name: unknown): string {
  if (typeof name !== 'string' || !name || name.length > 255 || name.includes('\0')) {
    throw new Error('The tag name is not valid')
  }
  return name
}

const MAX_HUNK_LINES = 100_000

function checkHunk(value: unknown): HunkRequest {
  const h = value as Partial<HunkRequest> | null
  if (
    typeof h !== 'object' ||
    h === null ||
    typeof h.path !== 'string' ||
    !h.path ||
    h.path.length > MAX_PATH_LENGTH ||
    h.path.includes('\0') ||
    (h.source !== 'worktree' && h.source !== 'staged') ||
    typeof h.index !== 'number' ||
    typeof h.fingerprint !== 'string' ||
    (h.lines !== undefined &&
      (!Array.isArray(h.lines) ||
        h.lines.length > MAX_HUNK_LINES ||
        h.lines.some((n) => !Number.isInteger(n) || n < 0 || n > MAX_HUNK_LINES)))
  ) {
    throw new Error('The hunk is not valid')
  }
  const request: HunkRequest = {
    path: h.path,
    source: h.source,
    index: h.index,
    fingerprint: h.fingerprint
  }
  if (h.lines !== undefined) request.lines = h.lines
  return request
}

const CONFLICT_ACTIONS = new Set(['ours', 'theirs', 'keep', 'delete', 'mark-resolved'])
const MAX_CONFLICT_CHOICES = 10_000
const CONFLICT_WORDS = new Set(['ours', 'theirs', 'both', 'base'])

function checkConflictPath(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > MAX_PATH_LENGTH ||
    value.includes('\0')
  ) {
    throw new Error('The file path is not valid')
  }
  return value
}

function checkConflictRequest(value: unknown): ConflictRequest {
  const r = value as Partial<ConflictRequest> | null
  if (
    typeof r !== 'object' ||
    r === null ||
    typeof r.fingerprint !== 'string' ||
    !/^[0-9a-f]{40}$/.test(r.fingerprint) ||
    !Array.isArray(r.choices) ||
    r.choices.length > MAX_CONFLICT_CHOICES
  ) {
    throw new Error('The conflict request is not valid')
  }
  const choices = r.choices.map((c: unknown): ConflictChoice => {
    if (c === null) return null
    if (typeof c === 'string' && CONFLICT_WORDS.has(c)) return c as ConflictChoice
    const text = (c as { text?: unknown } | null)?.text
    if (typeof text === 'string' && text.length <= MAX_REGION_TEXT) return { text }
    throw new Error('The conflict request is not valid')
  })
  return { path: checkConflictPath(r.path), fingerprint: r.fingerprint, choices }
}

function checkRemoteText(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || !value || value.length > max || value.includes('\0')) {
    throw new Error(`The ${what} is not valid`)
  }
  return value
}

function checkStashRef(index: unknown, hash: unknown): { index: number; hash: string } {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 10_000) {
    throw new Error('The stash is not valid')
  }
  if (typeof hash !== 'string' || !/^[0-9a-f]{7,64}$/i.test(hash)) {
    throw new Error('The stash is not valid')
  }
  return { index, hash }
}

function checkTarget(target: unknown): CheckoutTarget {
  const t = target as Partial<Record<string, unknown>> | null
  if (!t || typeof t !== 'object') throw new Error('The checkout target is not valid')
  if (t['kind'] === 'commit') {
    if (typeof t['hash'] !== 'string') throw new Error('Invalid commit hash')
    return { kind: 'commit', hash: t['hash'] }
  }
  if (t['kind'] === 'branch' || t['kind'] === 'remote') {
    return { kind: t['kind'], name: checkBranchName(t['name']) }
  }
  throw new Error('The checkout target is not valid')
}

function checkDiffRequest(request: unknown): DiffRequest {
  const r = request as Partial<DiffRequest> | null
  if (!r || typeof r !== 'object') throw new Error('The diff request is not valid')
  if (r.source !== 'worktree' && r.source !== 'staged' && r.source !== 'commit') {
    throw new Error('The diff source is not valid')
  }
  const [path] = checkFileList([r.path])
  if (r.source === 'commit' && typeof r.hash !== 'string') throw new Error('Invalid commit hash')
  if (r.from !== undefined && (r.source !== 'commit' || typeof r.from !== 'string')) {
    throw new Error('Invalid commit hash')
  }
  if (
    r.commits !== undefined &&
    (r.source !== 'commit' ||
      !Array.isArray(r.commits) ||
      r.commits.length === 0 ||
      r.commits.length > 500 ||
      r.commits.some((h) => typeof h !== 'string'))
  ) {
    throw new Error('Invalid commit hash')
  }
  return {
    source: r.source,
    path,
    hash: r.source === 'commit' ? r.hash : undefined,
    ...(r.from !== undefined ? { from: r.from } : {}),
    ...(r.commits !== undefined ? { commits: r.commits } : {})
  }
}

export function createService(deps: ServiceDeps): {
  api: MainApi
  syncInsecureHosts(): void
  /** Ends every terminal session. Called when the app quits. */
  shutdown(): void
} {
  const { store, ui } = deps
  const git: GitOps = deps.git ?? realGit
  const makeProvider = deps.createProvider ?? realCreateProvider
  const suggest = deps.suggestMessage ?? realSuggest

  function askAi(raw: unknown, prompt: string): Promise<string> {
    const config = checkAiConfig(raw)
    const options: SuggestOptions = { model: config.model, baseUrl: config.baseUrl }
    if (AI_PROVIDERS[config.provider].key) options.key = store.getAiKey(config.provider)
    return suggest(config.provider, prompt, options)
  }

  const inflight = new Map<string, Promise<unknown>>()
  const writeQueues = new Map<string, Promise<unknown>>()
  const cloning = new Set<string>()
  /** Folders with a pull or push running: one network write at a time per folder. */
  const remoteBusy = new Set<string>()
  const watchRepo = deps.watchRepo ?? realWatchRepo
  const terminals = new TerminalManager(
    {
      data: (id, data) => deps.emitTerminalData?.(id, data),
      exit: (id, code) => deps.emitTerminalExit?.(id, code)
    },
    deps.spawnPty
  )
  /** One watcher per folder, shared by every pane that shows it. */
  const watched = new Map<string, { count: number; stop: Promise<() => void> }>()

  /** Callers that ask for the same thing while it is running share one request. */
  function once<T>(key: string, job: () => Promise<T>): Promise<T> {
    const running = inflight.get(key)
    if (running) return running as Promise<T>
    const promise = job().finally(() => inflight.delete(key))
    inflight.set(key, promise)
    return promise
  }

  /**
   * Writes to one repository run one after another, so two of them never fight over
   * `index.lock`. Unlike `once`, every call runs, with its own arguments.
   */
  function serial<T>(path: string, job: () => Promise<T>): Promise<T> {
    const previous = writeQueues.get(path) ?? Promise.resolve()
    const result = previous.catch(() => {}).then(job)
    const tail = result.catch(() => {})
    writeQueues.set(path, tail)
    void tail.then(() => {
      if (writeQueues.get(path) === tail) writeQueues.delete(path)
    })
    return result
  }

  function syncInsecureHosts(): void {
    setInsecureHosts(
      store
        .listAccounts()
        .filter((a) => a.allowInsecureTls)
        .map((a) => new URL(a.baseUrl).hostname)
    )
  }

  function allTokens(): string[] {
    return [
      ...store.listAccounts().map((a) => store.getToken(a.id)),
      ...AI_PROVIDER_IDS.map((id) => store.getAiKey(id))
    ].filter((t): t is string => typeof t === 'string')
  }

  /** Every error leaves main with a plain, token-free message. */
  function guard<A extends unknown[], R>(
    fn: (...args: A) => Promise<R>,
    secretsOf?: (...args: A) => unknown[]
  ): (...args: A) => Promise<R> {
    return async (...args) => {
      try {
        return await fn(...args)
      } catch (err) {
        const extra = (secretsOf?.(...args) ?? []).filter((s): s is string => typeof s === 'string')
        // No `cause`: the original error may carry a token, and only the message leaves main.
        // eslint-disable-next-line preserve-caught-error
        throw new Error(cleanMessage(err, [...allTokens(), ...extra]))
      }
    }
  }
  const tokenOfInput = (input: unknown): unknown[] => [(input as { token?: unknown } | null)?.token]

  // Lookups

  function requireAccount(accountId: string): Account {
    const account = store.listAccounts().find((a) => a.id === accountId)
    if (!account) throw new Error('Account not found')
    return account
  }

  function requireToken(account: Account): string {
    const token = store.getToken(account.id)
    if (!token)
      throw new Error('The saved token cannot be read. Remove the account and add it again.')
    return token
  }

  function requireRepo(repoKey: unknown): Repo {
    const { accountId } = parseRepoKey(repoKey)
    requireAccount(accountId)
    const repo = store.getCachedRepos(accountId)?.data.find((r) => r.key === repoKey)
    if (!repo) throw new Error('Repository not found. Refresh the repository list and try again.')
    return repo
  }

  /** A path argument must be a folder the user linked, never an arbitrary path. */
  function linkedRepoKey(path: unknown): string {
    const entry = Object.entries(store.getLinks()).find(([, linked]) => linked === path)
    if (!entry) throw new Error('This folder is not linked to a repository')
    return entry[0]
  }

  function authEnvFor(account: Account): Record<string, string> {
    return gitAuthEnv({
      type: account.type,
      baseUrl: account.baseUrl,
      token: requireToken(account),
      allowInsecureTls: account.allowInsecureTls
    })
  }

  // Accounts

  async function verify(input: AccountInput) {
    const host = new URL(input.baseUrl).hostname
    // An unsaved account is not in the allowlist yet, so allow its host for this call.
    const release = input.allowInsecureTls ? allowHostTemporarily(host) : () => {}
    try {
      return await makeProvider(
        { id: 'pending', type: input.type, baseUrl: input.baseUrl },
        input.token
      ).verify()
    } finally {
      release()
    }
  }

  /** The inbox as it was before the last Clear all, kept in memory for Undo. */
  let lastCleared: InboxItem[] | null = null

  // PR/MR notifications: polled in main, only for projects that turned events on.
  const poller = createPoller({
    // Off in Settings: nothing is watched, and turning it on starts from a fresh baseline.
    projects: () => (store.notificationsEnabled() ? store.getProjects() : []),
    list: (key) => withProvider(key, [], (p, r) => p.listChangeRequests(r)),
    checks: (key, ref) =>
      withProvider(key, { state: 'none', items: [] }, (p, r) => p.getChecks(r, ref)),
    notify: ({ repoKey, projectId, kind, cr }) => {
      const repo = requireRepo(repoKey)
      const host = requireAccount(repo.accountId).host
      const body =
        kind === 'stopped' || !cr
          ? 'Stopped checking for PR/MR events: the host refused the token.'
          : noticeBody(kind, cr)
      const title = `${host} · ${repo.fullName}`
      void store
        .inboxUpdate((items) =>
          appendItem(items, {
            id: randomUUID(),
            title,
            body,
            repoKey,
            projectId,
            at: Date.now(),
            read: false,
            kind
          })
        )
        .then(() => deps.emitInboxChanged?.())
        .catch(() => {})
      void deps.emitNotify?.({ repoKey, projectId, title, body })
    }
  })
  if (deps.emitNotify) poller.start()

  async function addAccount(raw: AccountInput): Promise<Account> {
    const input = normaliseInput(raw)
    const user = await verify(input)
    const duplicate = store
      .listAccounts()
      .some(
        (a) =>
          a.type === input.type &&
          a.baseUrl === input.baseUrl &&
          a.username.toLowerCase() === user.username.toLowerCase()
      )
    if (duplicate) throw new Error('This account is already added')
    if (!store.secureStorageAvailable()) {
      throw new Error('Secure storage is unavailable, so the token cannot be stored safely')
    }
    const account: Account = {
      // Stable, so re-adding an account restores the projects and links that use its repo keys.
      id: accountIdFor({ type: input.type, baseUrl: input.baseUrl, username: user.username }),
      type: input.type,
      label: input.label,
      baseUrl: input.baseUrl,
      host: new URL(input.baseUrl).host,
      username: user.username,
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      allowInsecureTls: input.allowInsecureTls
    }
    await store.saveAccount(account, input.token)
    syncInsecureHosts()
    return account
  }

  /** Reads an edit request: what changes, and the token to try (the new one, or the saved one). */
  function readEdit(account: Account, raw: unknown) {
    if (typeof raw !== 'object' || raw === null) throw new Error('Invalid account details')
    const patch = raw as Record<string, unknown>
    const label =
      (typeof patch['label'] === 'string' ? patch['label'].trim() : account.label) || account.host
    if (label.length > MAX_LABEL_LENGTH) {
      throw new Error(`Account name must be at most ${MAX_LABEL_LENGTH} characters`)
    }
    const newToken = typeof patch['token'] === 'string' ? patch['token'].trim() : ''
    if (/\s/.test(newToken)) throw new Error('Access token must not contain spaces or line breaks')
    if (newToken.length > MAX_TOKEN_LENGTH) throw new Error('Access token is too long')
    const allowInsecureTls =
      typeof patch['allowInsecureTls'] === 'boolean'
        ? patch['allowInsecureTls']
        : account.allowInsecureTls
    return { label, newToken, allowInsecureTls, token: newToken || requireToken(account) }
  }

  /** The host must accept the token and it must belong to this account's user. */
  async function verifyEdit(
    account: Account,
    edit: ReturnType<typeof readEdit>
  ): Promise<VerifiedUser> {
    const user = await verify({
      type: account.type,
      label: edit.label,
      baseUrl: account.baseUrl,
      token: edit.token,
      allowInsecureTls: edit.allowInsecureTls
    })
    if (user.username.toLowerCase() !== account.username.toLowerCase()) {
      throw new Error('This token belongs to another user. Add it as a new account instead.')
    }
    return user
  }

  async function updateAccount(id: string, raw: unknown): Promise<Account> {
    const account = requireAccount(id)
    const edit = readEdit(account, raw)
    if (!store.secureStorageAvailable()) {
      throw new Error('Secure storage is unavailable, so the token cannot be stored safely')
    }
    // Check the host with the new token and setting before anything is saved.
    if (edit.newToken || edit.allowInsecureTls !== account.allowInsecureTls) {
      await verifyEdit(account, edit)
    }
    const updated: Account = {
      ...account,
      label: edit.label,
      allowInsecureTls: edit.allowInsecureTls
    }
    await store.saveAccount(updated, edit.token)
    syncInsecureHosts()
    // A repo the poller stopped on a refused token is checked again.
    poller.restart()
    return updated
  }

  /** Tries an edit against the host without saving it. */
  async function testEdit(id: string, raw: unknown): Promise<VerifiedUser> {
    const account = requireAccount(id)
    return verifyEdit(account, readEdit(account, raw))
  }

  // Repos and summaries

  function fetchRepos(accountId: string): Promise<Cached<Repo[]>> {
    return once(`repos:${accountId}`, async () => {
      const account = requireAccount(accountId)
      const repos = await makeProvider(account, requireToken(account)).listRepos()
      // The account may have been removed while the request ran.
      requireAccount(accountId)
      await store.setCachedRepos(accountId, repos)
      return store.getCachedRepos(accountId) ?? { data: repos, fetchedAt: Date.now() }
    })
  }

  /** A summary for a repository opened from a folder, read from git alone. */
  function fetchLocalSummary(repoKey: string): Promise<Cached<RepoSummary>> {
    return once(`summary:${repoKey}`, async () => {
      const path = store.getLinks()[repoKey]
      if (!store.getLocalRepos().some((r) => r.key === repoKey) || !path) {
        throw new Error('Repository not found. Open the folder again and try again.')
      }
      const info = await git.getLocalInfo(path)
      const summary: RepoSummary = {
        commitCount: info.commitCount,
        contributorCount: null,
        contributors: [],
        branchCount: info.localBranches,
        tagCount: info.tags,
        openChangeRequests: null,
        languages: [],
        license: null,
        createdAt: info.firstCommitAt ? new Date(info.firstCommitAt * 1000).toISOString() : null,
        lastActivityAt: info.lastCommitAt ? new Date(info.lastCommitAt * 1000).toISOString() : null,
        sizeKb: info.sizeKb,
        topics: []
      }
      await store.setCachedSummary(repoKey, summary)
      return store.getCachedSummary(repoKey) ?? { data: summary, fetchedAt: Date.now() }
    })
  }

  function fetchSummary(repoKey: string): Promise<Cached<RepoSummary>> {
    if (parseRepoKey(repoKey).accountId === LOCAL_ACCOUNT) return fetchLocalSummary(repoKey)
    const repo = requireRepo(repoKey)
    return once(`summary:${repoKey}`, async () => {
      const account = requireAccount(repo.accountId)
      const summary = await makeProvider(account, requireToken(account)).getSummary(repo)
      requireAccount(repo.accountId)
      await store.setCachedSummary(repoKey, summary)
      return store.getCachedSummary(repoKey) ?? { data: summary, fetchedAt: Date.now() }
    })
  }

  // Overview cards, kept in memory only: a README can be 512 KB, too much for the JSON store.
  const overviewCache = new Map<string, unknown>()

  /**
   * The linked clone when its folder is still a repository, else the host. Cached per repo
   * and link, so linking a clone reads it at once; `refresh` skips the cache.
   */
  function overview<T>(
    kind: string,
    repoKey: unknown,
    refresh: unknown,
    empty: T,
    fromClone: (path: string) => Promise<T>,
    fromHost: (p: GitProvider, r: Repo) => Promise<T>,
    keep: (value: T) => boolean = () => true
  ): Promise<T> {
    parseRepoKey(repoKey)
    const path = store.getLinks()[repoKey as string]
    const key = `${kind}:${repoKey as string}:${path ?? ''}`
    if (refresh !== true && overviewCache.has(key)) {
      return Promise.resolve(overviewCache.get(key) as T)
    }
    return once(key, async () => {
      const linked = path ? (await git.repoRoot(path)) !== null : false
      const value = linked
        ? await fromClone(path as string)
        : await withProvider(repoKey as string, empty, fromHost)
      if (keep(value)) overviewCache.set(key, value)
      return value
    })
  }

  /** Host-side data for one repo. A local-only repo has no host, so it gets `empty`. */
  async function withProvider<T>(
    repoKey: string,
    empty: T,
    call: (p: GitProvider, r: Repo) => Promise<T>
  ) {
    if (parseRepoKey(repoKey).accountId === LOCAL_ACCOUNT) return empty
    const repo = requireRepo(repoKey)
    const account = requireAccount(repo.accountId)
    return call(makeProvider(account, requireToken(account)), repo)
  }

  // Local repositories

  async function linkRepo(repoKey: string): Promise<string | null> {
    const repo = requireRepo(repoKey)
    const picked = await ui.pickFolder(`Select the local folder of ${repo.fullName}`)
    if (!picked) return null
    const root = await git.repoRoot(picked)
    if (!root) throw new Error('The selected folder is not inside a git repository')
    const needle = repo.fullName.toLowerCase()
    const remotes = await git.getRemotes(root)
    if (!remotes.some((r) => r.url.toLowerCase().includes(needle))) {
      const proceed = await ui.confirm({
        message: 'Link anyway?',
        detail: `None of this folder's remotes mention ${repo.fullName}.`,
        confirmLabel: 'Link anyway'
      })
      if (!proceed) return null
    }
    await store.setLink(repoKey, root)
    return root
  }

  async function registerLocal(picked: string, parentKey?: string): Promise<Repo> {
    const root = await git.repoRoot(picked)
    if (!root) throw new Error('That folder is not a Git repository')
    const id = createHash('sha1').update(root).digest('hex').slice(0, 12)
    const info = await git.getLocalInfo(root)
    const name = basename(root) || 'repository'
    const repo: Repo = {
      key: `${LOCAL_ACCOUNT}:${id}`,
      accountId: LOCAL_ACCOUNT,
      remoteId: id,
      name,
      fullName: name,
      namespace: LOCAL_ACCOUNT,
      description: root,
      visibility: 'private',
      defaultBranch: info.currentBranch ?? '',
      webUrl: '',
      httpUrl: '',
      sshUrl: '',
      stars: 0,
      forks: 0,
      openIssues: 0,
      updatedAt: info.lastCommitAt ? new Date(info.lastCommitAt * 1000).toISOString() : '',
      archived: false,
      fork: false,
      ...(parentKey ? { parentKey } : {})
    }
    await store.addLocalRepo(repo, root)
    return repo
  }

  async function openLocal(): Promise<Repo | null> {
    const picked = await ui.pickFolder('Select a Git repository to open')
    return picked ? registerLocal(picked) : null
  }

  /** The folder must be one of this repository's own worktrees, as git lists them. */
  async function worktreeOf(path: string, folder: unknown): Promise<string> {
    if (typeof folder !== 'string' || !folder) throw new Error('Invalid worktree')
    const found = (await git.listWorktrees(path)).find((w) => w.path === folder)
    if (!found || found.isMain) throw new Error('That is not a linked worktree of this repository')
    return found.path
  }

  async function cloneInto(repoKey: string, protocol: CloneProtocol): Promise<string | null> {
    const repo = requireRepo(repoKey)
    const url = cloneUrlFor(repo, protocol)
    if (cloning.has(repoKey)) throw new Error('This repository is already being cloned')
    cloning.add(repoKey)
    try {
      const account = requireAccount(repo.accountId)
      // Auth is only for HTTPS. SSH uses the user's own keys.
      const env = protocol === 'https' ? authEnvFor(account) : {}
      const parent = await ui.pickFolder(`Choose a folder to clone ${repo.fullName} into`)
      if (!parent) return null
      const dest = join(parent, sanitizeFolderName(repo.name))
      const entries = await readdir(dest).then(
        (names) => names,
        (err: NodeJS.ErrnoException) => {
          if (err.code === 'ENOENT') return null
          throw new Error(`${dest} already exists and is not a folder`)
        }
      )
      if (entries && entries.length > 0) throw new Error(`${dest} already exists and is not empty`)
      await git.cloneRepo(url, dest, env, (line) =>
        deps.emitProgress({ repoKey, op: 'clone', line, percent: percentOf(line) })
      )
      const root = (await git.repoRoot(dest)) ?? dest
      await store.setLink(repoKey, root)
      return root
    } finally {
      cloning.delete(repoKey)
    }
  }

  function fetchLocal(path: string): Promise<void> {
    const repoKey = linkedRepoKey(path)
    return once(`fetch:${path}`, async () => {
      const account = store.listAccounts().find((a) => a.id === parseRepoKey(repoKey).accountId)
      await git.gitFetch(path, account ? authEnvFor(account) : {})
    })
  }

  /**
   * Auth for a pull or push. Only the account's own origin gets a token, so a remote on
   * another host fails here with a plain message instead of a prompt. SSH remotes use the
   * user's own keys.
   */
  function remoteAuthEnv(repoKey: string, remoteUrl: string): Record<string, string> {
    if (!isHttp(remoteUrl)) return {}
    const account = store.listAccounts().find((a) => a.id === parseRepoKey(repoKey).accountId)
    if (!account) return {}
    const remoteOrigin = new URL(remoteUrl).origin
    if (remoteOrigin !== new URL(account.baseUrl).origin) {
      throw new Error(
        `This remote is on ${new URL(remoteUrl).host}, but the account for this repository is on ${account.host}. GitDeck only signs in to the account's own host.`
      )
    }
    return authEnvFor(account)
  }

  /** Pull or push for one folder, with progress lines tagged for its pane. */
  async function withRemote<T>(
    path: string,
    op: GitProgressOp,
    job: (env: Record<string, string>, onLine: (line: string) => void) => Promise<T>,
    pick: (cwd: string) => Promise<{ url: string }> = git.getRemoteTarget
  ): Promise<T> {
    const repoKey = linkedRepoKey(path)
    if (remoteBusy.has(path)) throw new Error('A pull or push is already running for this folder')
    remoteBusy.add(path)
    try {
      const target = await pick(path)
      const env = remoteAuthEnv(repoKey, target.url)
      return await job(env, (line) =>
        deps.emitProgress({ repoKey, op, line, percent: percentOf(line) })
      )
    } finally {
      remoteBusy.delete(path)
    }
  }

  // Projects

  /** Read, change and assign with no `await` between, so calls cannot interleave. */
  function mutateProjects<T>(
    change: (projects: ReturnType<Store['getProjects']>) => {
      next: ReturnType<Store['getProjects']>
      result: T
    }
  ): Promise<T> {
    const { next, result } = change(store.getProjects())
    return store.setProjects(next).then(() => {
      poller.restart()
      return result
    })
  }

  function checkKeys(keys: unknown, accountsMustExist: boolean): string[] {
    if (!Array.isArray(keys)) throw new Error('Invalid repository list')
    // A repository opened from a folder has the account id `local`, which always exists.
    const known = new Set([...store.listAccounts().map((a) => a.id), LOCAL_ACCOUNT])
    for (const key of keys) {
      const { accountId } = parseRepoKey(key)
      if (accountsMustExist && !known.has(accountId)) {
        throw new Error('A repository belongs to an account that no longer exists')
      }
    }
    return keys as string[]
  }

  const text = (value: unknown, what: string, optional = false): string | undefined => {
    if (value === undefined && optional) return undefined
    if (typeof value !== 'string') throw new Error(`Invalid ${what}`)
    return value
  }

  const api: MainApi = {
    secureStorageAvailable: guard(async () => store.secureStorageAvailable()),
    terminal: {
      create: guard(async (path, cols, rows) => {
        linkedRepoKey(path)
        return terminals.create(path, cols, rows)
      }),
      write: guard(async (id, data) => terminals.write(id, data)),
      resize: guard(async (id, cols, rows) => terminals.resize(id, cols, rows)),
      kill: guard(async (id) => terminals.kill(id)),
      // Events flow main to renderer; preload implements these, the service never does.
      onData: () => () => {},
      onExit: () => () => {}
    },
    accounts: {
      list: guard(async () => store.listAccounts()),
      test: guard(async (input) => verify(normaliseInput(input)), tokenOfInput),
      add: guard(addAccount, tokenOfInput),
      remove: guard(async (id) => {
        requireAccount(id)
        await store.removeAccount(id)
        syncInsecureHosts()
      }),
      testEdit: guard(testEdit, (_id, patch) => [(patch as { token?: unknown } | null)?.token]),
      update: guard(updateAccount, (_id, patch) => [(patch as { token?: unknown } | null)?.token])
    },
    repos: {
      cached: guard(async (accountId) => {
        requireAccount(accountId)
        return store.getCachedRepos(accountId)
      }),
      fetch: guard(async (accountId) => fetchRepos(accountId))
    },
    summary: {
      cached: guard(async (repoKey) => {
        requireAccount(parseRepoKey(repoKey).accountId)
        return store.getCachedSummary(repoKey)
      }),
      fetch: guard(async (repoKey) => fetchSummary(repoKey))
    },
    repo: {
      readme: guard((repoKey, refresh) =>
        overview<RepoReadme | null>(
          'readme',
          repoKey,
          refresh,
          null,
          async (path) => {
            const found = git.readReadme(path)
            return found ? { ...found, source: 'local' } : null
          },
          async (p, r) => {
            const found = await p.readme(r)
            return found ? { ...found, source: 'host' } : null
          }
        )
      ),
      activity: guard((repoKey, refresh) =>
        overview<RepoActivity>(
          'activity',
          repoKey,
          refresh,
          { days: [], source: 'local', truncated: false, computing: false },
          async (path) => ({
            days: await git.commitDays(path),
            source: 'local',
            truncated: false,
            computing: false
          }),
          async (p, r) => ({ ...(await p.activity(r)), source: 'host' }),
          // Never keep "still computing": the next open asks GitHub again.
          (value) => !value.computing
        )
      ),
      tags: guard((repoKey, refresh) =>
        overview<RepoTags>(
          'tags',
          repoKey,
          refresh,
          { names: [], source: 'local' },
          async (path) => {
            const all = await git.listTags(path)
            return {
              names: all.slice(0, MAX_TAGS).map((t) => t.name),
              total: all.length,
              source: 'local'
            }
          },
          async (p, r) => ({ names: await p.latestTags(r), source: 'host' })
        )
      )
    },
    profile: {
      get: guard(async (accountId) => {
        const account = requireAccount(accountId)
        return makeProvider(account, requireToken(account)).getProfile()
      }),
      wrapped: guard(async (accountId) => {
        const account = requireAccount(accountId)
        return makeProvider(account, requireToken(account)).wrapped(new Date())
      })
    },
    changes: {
      list: guard((repoKey) => withProvider(repoKey, [], (p, r) => p.listChangeRequests(r))),
      create: guard(async (repoKey, input) => {
        const v = checkChangeRequest(input)
        if (parseRepoKey(repoKey as string).accountId === LOCAL_ACCOUNT) {
          throw new Error('A local-only repository has no host to create a request on')
        }
        return withProvider(repoKey as string, null as never, (p, r) => p.createChangeRequest(r, v))
      }),
      checks: guard((repoKey, ref) =>
        withProvider(repoKey, { state: 'none', items: [] }, (p, r) => p.getChecks(r, String(ref)))
      )
    },
    local: {
      links: guard(async () => store.getLinks()),
      link: guard(linkRepo),
      unlink: guard(async (repoKey) => {
        if (parseRepoKey(repoKey).accountId === LOCAL_ACCOUNT) {
          throw new Error('Use Remove to forget a local repository')
        }
        const folder = store.getLinks()[repoKey as string]
        const ok = await ui.confirm({
          message: 'Unlink this folder?',
          detail: `GitDeck stops using ${folder ?? 'the folder'} for this repository. Nothing on disk is deleted, and you can link it again later.`,
          confirmLabel: 'Unlink',
          warning: true
        })
        if (!ok) return
        await store.removeLink(repoKey)
      }),
      clone: guard(cloneInto),
      watch: guard(async (path) => {
        linkedRepoKey(path)
        const path_ = path as string
        const entry = watched.get(path_)
        if (entry) {
          entry.count += 1
          return
        }
        const stop = watchRepo(path_, () => deps.emitRepoChanged(path_)).catch(() => () => {})
        watched.set(path_, { count: 1, stop })
        await stop
      }),
      unwatch: guard(async (path) => {
        // No link check: closing must work even after the folder was unlinked.
        if (typeof path !== 'string') throw new Error('Invalid path')
        const entry = watched.get(path)
        if (!entry) return
        entry.count -= 1
        if (entry.count > 0) return
        watched.delete(path)
        ;(await entry.stop)()
      }),
      info: guard(async (path) => {
        linkedRepoKey(path)
        return git.getLocalInfo(path)
      }),
      graph: guard(async (path, skip, limit, hidden = []) => {
        linkedRepoKey(path)
        if (!Number.isInteger(skip) || skip < 0) throw new Error('Invalid graph offset')
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GRAPH_PAGE) {
          throw new Error(`Graph page size must be between 1 and ${MAX_GRAPH_PAGE}`)
        }
        // Each name becomes one `--exclude=` argument, so it needs no escaping, only a sane shape.
        if (
          !Array.isArray(hidden) ||
          hidden.length > MAX_HIDDEN_REFS ||
          hidden.some(
            (h) => typeof h !== 'string' || !/^refs\/(heads|remotes|tags)\/[^\s*?[\\]+$/.test(h)
          )
        ) {
          throw new Error('Invalid hidden refs')
        }
        return git.getGraph(path, skip, limit, hidden)
      }),
      commit: guard(async (path, hash) => {
        linkedRepoKey(path)
        return git.getCommitDetail(path, hash)
      }),
      fileHistory: guard(async (path, file, page) => {
        linkedRepoKey(path)
        const [name] = checkFileList([file])
        if (!Number.isInteger(page) || (page as number) < 0) throw new Error('Invalid page')
        return git.fileHistory(path, name, page as number)
      }),
      blame: guard(async (path, file, rev) => {
        linkedRepoKey(path)
        const [name] = checkFileList([file])
        return git.blame(path, name, rev === null ? null : String(rev))
      }),
      fetch: guard(async (path) => fetchLocal(path)),
      status: guard(async (path) => {
        linkedRepoKey(path)
        return git.getStatus(path)
      }),
      diff: guard(async (path, request) => {
        linkedRepoKey(path)
        return git.getDiff(path, checkDiffRequest(request))
      }),
      stage: guard(async (path, files) => {
        linkedRepoKey(path)
        const list = checkFileList(files)
        return serial(path, () => git.stagePaths(path, list))
      }),
      unstage: guard(async (path, files) => {
        linkedRepoKey(path)
        const list = checkFileList(files)
        return serial(path, () => git.unstagePaths(path, list))
      }),
      stageAll: guard(async (path) => {
        linkedRepoKey(path)
        return serial(path, () => git.stageAll(path))
      }),
      discard: guard(async (path, files) => {
        linkedRepoKey(path)
        const list = checkFileList(files)
        const ok = await ui.confirm({
          message:
            list.length === 1
              ? `Discard changes to ${list[0]}?`
              : `Discard changes to ${list.length} files?`,
          detail:
            'Changes that are not staged are lost, and new files are deleted. This cannot be undone.',
          confirmLabel: 'Discard'
        })
        if (!ok) return false
        await serial(path, () => git.discardPaths(path, list))
        return true
      }),
      createCommit: guard(async (path, message, amend) => {
        linkedRepoKey(path)
        if (typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH) {
          throw new Error('The commit message is not valid')
        }
        if (typeof amend !== 'boolean') throw new Error('Amend must be true or false')
        return serial(path, () => git.createCommit(path, message, amend))
      }),
      branches: guard(async (path) => {
        linkedRepoKey(path)
        return git.listBranches(path)
      }),
      checkout: guard(async (path, target) => {
        linkedRepoKey(path)
        const checked = checkTarget(target)
        return serial(path, () => git.checkout(path, checked))
      }),
      createBranch: guard(async (path, name, startPoint, checkout) => {
        linkedRepoKey(path)
        const branch = checkBranchName(name)
        const start = startPoint === null ? null : checkBranchName(startPoint)
        if (typeof checkout !== 'boolean') throw new Error('Checkout must be true or false')
        return serial(path, () => git.createBranch(path, branch, start, checkout))
      }),
      renameBranch: guard(async (path, from, to) => {
        linkedRepoKey(path)
        const oldName = checkBranchName(from)
        const newName = checkBranchName(to)
        return serial(path, () => git.renameBranch(path, oldName, newName))
      }),
      deleteBranch: guard(async (path, name) => {
        linkedRepoKey(path)
        const branch = checkBranchName(name)
        const ok = await ui.confirm({
          message: `Delete the branch ${branch}?`,
          detail:
            'Git refuses if it has commits that are not merged anywhere else. The remote branch is not touched.',
          confirmLabel: 'Delete'
        })
        if (!ok) return false
        try {
          await serial(path, () => git.deleteBranch(path, branch))
        } catch (err) {
          // Git refuses a branch with work that is nowhere else. Ask again before losing it.
          if (!/not fully merged/.test(err instanceof Error ? err.message : '')) throw err
          const force = await ui.confirm({
            message: `Force delete ${branch}?`,
            detail:
              'It has commits that are not merged into any other branch. They are lost if you continue.',
            confirmLabel: 'Force delete'
          })
          if (!force) return false
          await serial(path, () => git.deleteBranch(path, branch, true))
        }
        return true
      }),
      deleteRemoteBranch: guard(async (path, name) => {
        linkedRepoKey(path)
        const ref = checkBranchName(name)
        const ok = await ui.confirm({
          message: `Delete ${ref} on the remote?`,
          detail:
            'Anyone who already fetched it keeps their copy. A local branch with the same name is not touched.',
          confirmLabel: 'Delete on remote'
        })
        if (!ok) return false
        await withRemote(
          path,
          'push',
          (env, onLine) => git.deleteRemoteBranch(path, ref, env, onLine),
          (cwd) => git.getRemoteBranchTarget(cwd, ref)
        )
        return true
      }),
      deleteBranches: guard(async (path, items, force) => {
        linkedRepoKey(path)
        if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
          throw new Error('Choose between 1 and 500 branches')
        }
        if (typeof force !== 'boolean') throw new Error('Force must be true or false')
        const picked = items.map((i: { name?: unknown; remote?: unknown }) => {
          if (typeof i !== 'object' || i === null || typeof i.remote !== 'boolean') {
            throw new Error('Invalid branch list')
          }
          return { name: checkBranchName(i.name), remote: i.remote }
        })
        const remoteCount = picked.filter((i) => i.remote).length
        if (remoteCount > 0) {
          const ok = await ui.confirm({
            message: `Delete ${remoteCount} ${remoteCount === 1 ? 'branch' : 'branches'} on the remote?`,
            detail:
              'Anyone who already fetched them keeps their copy. Local branches with the same names are not touched.',
            confirmLabel: 'Delete on remote'
          })
          if (!ok) return null
        }
        const results: BranchDeleteResult[] = []
        for (const item of picked) {
          try {
            const info = await git.listBranches(path)
            const bare = item.remote ? item.name.slice(item.name.indexOf('/') + 1) : item.name
            if (!item.remote && item.name === info.current) {
              throw new Error('This is the checked-out branch. Switch to another one first.')
            }
            if (bare === info.defaultBranch) throw new Error('This is the default branch.')
            if (item.remote) {
              await withRemote(
                path,
                'push',
                (env, onLine) => git.deleteRemoteBranch(path, item.name, env, onLine),
                (cwd) => git.getRemoteBranchTarget(cwd, item.name)
              )
            } else {
              await serial(path, () => git.deleteBranch(path, item.name, force))
            }
            results.push({ ...item, ok: true })
          } catch (err) {
            results.push({
              ...item,
              ok: false,
              error: err instanceof Error ? err.message : String(err)
            })
          }
        }
        return results
      }),
      pushBranch: guard(async (path, name) => {
        linkedRepoKey(path)
        const branch = checkBranchName(name)
        await withRemote(
          path,
          'push',
          (env, onLine) => git.pushBranch(path, branch, env, onLine),
          (cwd) => git.getBranchTarget(cwd, branch)
        )
      }),
      fastForwardBranch: guard(async (path, name) => {
        linkedRepoKey(path)
        const branch = checkBranchName(name)
        await serial(path, () =>
          withRemote(
            path,
            'pull',
            (env, onLine) => git.fastForwardBranch(path, branch, env, onLine),
            (cwd) => git.getBranchTarget(cwd, branch)
          )
        )
      }),
      pull: guard(async (path, mode) => {
        linkedRepoKey(path)
        if (mode !== 'ff-only' && mode !== 'merge') throw new Error('Unknown pull mode')
        const pullMode: PullMode = mode
        return serial(path, () =>
          withRemote(path, 'pull', (env, onLine) => git.pull(path, pullMode, env, onLine))
        )
      }),
      push: guard(async (path, force) => {
        linkedRepoKey(path)
        if (typeof force !== 'boolean') throw new Error('Force must be true or false')
        if (force) {
          const ok = await ui.confirm({
            message: 'Force push this branch?',
            detail:
              'This replaces the remote branch with yours. It is refused if someone pushed since your last fetch, but commits that only the remote has will be lost.',
            confirmLabel: 'Force push'
          })
          if (!ok) return false
        }
        await withRemote(path, 'push', (env, onLine) =>
          git.push(path, { forceWithLease: force }, env, onLine)
        )
        return true
      }),
      suggestCommitMessage: guard(async (path, config) => {
        linkedRepoKey(path)
        checkAiConfig(config)
        const { stat, diff } = await git.getStagedDiff(path)
        if (!diff.trim()) throw new Error('Stage some changes first')
        return askAi(config, buildPrompt(stat, diff))
      }),
      worktrees: guard(async (path) => {
        const key = linkedRepoKey(path)
        const open = new Map(
          store.getLocalRepos().map((r) => [store.getLinks()[r.key], r.key] as const)
        )
        return (await git.listWorktrees(path)).map((w) => ({
          ...w,
          repoKey: w.isMain ? key : (open.get(w.path) ?? null)
        }))
      }),
      worktreeAdd: guard(async (path, branch, create) => {
        const parentKey = linkedRepoKey(path)
        if (typeof branch !== 'string' || !branch.trim()) throw new Error('Choose a branch')
        if (typeof create !== 'boolean') throw new Error('Create must be true or false')
        const folder = await ui.pickFolder('Select an empty folder for the worktree')
        if (!folder) return null
        await serial(path, () => git.addWorktree(path, folder, branch.trim(), create))
        return registerLocal(folder, parentKey)
      }),
      worktreeOpen: guard(async (path, folder) => {
        const parentKey = linkedRepoKey(path)
        return registerLocal(await worktreeOf(path, folder), parentKey)
      }),
      worktreeRemove: guard(async (path, folder, force) => {
        linkedRepoKey(path)
        if (typeof force !== 'boolean') throw new Error('Force must be true or false')
        const target = await worktreeOf(path, folder)
        const dirty = await git.worktreeDirty(target)
        if (dirty && !force) throw new Error('This worktree has changes. Use force to remove it.')
        const ok = await ui.confirm({
          message: dirty
            ? 'Remove this worktree and its uncommitted changes?'
            : 'Remove this worktree?',
          detail: `The folder ${target} is deleted. The branch stays.`,
          confirmLabel: 'Remove'
        })
        if (!ok) return false
        await serial(path, () => git.removeWorktree(path, target, force))
        const entry = store.getLocalRepos().find((r) => store.getLinks()[r.key] === target)
        if (entry) await store.removeLocalRepo(entry.key)
        return true
      }),
      worktreeLock: guard(async (path, folder, lock) => {
        linkedRepoKey(path)
        if (typeof lock !== 'boolean') throw new Error('Lock must be true or false')
        const target = await worktreeOf(path, folder)
        return serial(path, () => git.lockWorktree(path, target, lock))
      }),
      worktreePrune: guard(async (path) => {
        linkedRepoKey(path)
        return serial(path, () => git.pruneWorktrees(path))
      }),
      stashes: guard(async (path) => {
        linkedRepoKey(path)
        return git.listStashes(path)
      }),
      stashPush: guard(async (path, message, includeUntracked, files) => {
        linkedRepoKey(path)
        if (typeof message !== 'string' || message.length > MAX_STASH_MESSAGE_LENGTH) {
          throw new Error('The stash message is not valid')
        }
        if (typeof includeUntracked !== 'boolean') {
          throw new Error('Include untracked must be true or false')
        }
        if (files === undefined) {
          return serial(path, () => git.stashPush(path, message, includeUntracked))
        }
        const list = checkFileList(files)
        return serial(path, () => git.stashPaths(path, message, list))
      }),
      stashApply: guard(async (path, index, hash) => {
        linkedRepoKey(path)
        const stash = checkStashRef(index, hash)
        return serial(path, () => git.stashApply(path, stash.index, stash.hash))
      }),
      stashPop: guard(async (path, index, hash) => {
        linkedRepoKey(path)
        const stash = checkStashRef(index, hash)
        return serial(path, () => git.stashPop(path, stash.index, stash.hash))
      }),
      stashDrop: guard(async (path, index, hash) => {
        linkedRepoKey(path)
        const stash = checkStashRef(index, hash)
        const ok = await ui.confirm({
          message: 'Drop this stash?',
          detail: 'The saved changes are deleted. This cannot be undone from the app.',
          confirmLabel: 'Drop'
        })
        if (!ok) return false
        await serial(path, () => git.stashDrop(path, stash.index, stash.hash))
        return true
      }),
      cherryPick: guard(async (path, hash) => {
        linkedRepoKey(path)
        const list = Array.isArray(hash) ? hash : [hash]
        if (list.length === 0 || list.length > 500 || list.some((h) => typeof h !== 'string')) {
          throw new Error('Invalid commit hash')
        }
        return serial(path, () => git.cherryPick(path, list))
      }),
      selection: guard(async (path, hashes) => {
        linkedRepoKey(path)
        if (!Array.isArray(hashes) || hashes.length > 500) throw new Error('Invalid commit hash')
        return git.selectionInfo(path, hashes)
      }),
      merge: guard(async (path, branch, mode) => {
        linkedRepoKey(path)
        const name = checkBranchName(branch)
        if (mode !== 'ff' && mode !== 'no-ff' && mode !== 'squash') {
          throw new Error('Merge mode must be ff, no-ff or squash')
        }
        return serial(path, () => git.merge(path, name, mode))
      }),
      operation: guard(async (path) => {
        linkedRepoKey(path)
        return git.getOperation(path)
      }),
      bisect: guard(async (path) => {
        linkedRepoKey(path)
        return git.readBisect(path)
      }),
      bisectStart: guard(async (path, bad, good) => {
        linkedRepoKey(path)
        if (typeof bad !== 'string' || typeof good !== 'string')
          throw new Error('Invalid commit hash')
        return serial(path, () => git.bisectStart(path, bad, good))
      }),
      bisectMark: guard(async (path, mark) => {
        linkedRepoKey(path)
        return serial(path, () => git.bisectMark(path, mark))
      }),
      bisectReset: guard(async (path) => {
        linkedRepoKey(path)
        const state = await git.readBisect(path)
        if (!state) throw new Error('There is no bisect in progress')
        if (!state.result) {
          const ok = await ui.confirm({
            message: 'Abort the bisect?',
            detail: 'You go back to the branch you started on. The marks are forgotten.',
            confirmLabel: 'Abort'
          })
          if (!ok) return false
        }
        await serial(path, () => git.bisectReset(path))
        return true
      }),
      continueOperation: guard(async (path) => {
        linkedRepoKey(path)
        return serial(path, () => git.continueOperation(path))
      }),
      abortOperation: guard(async (path) => {
        linkedRepoKey(path)
        const state = await git.getOperation(path)
        if (!state) throw new Error(NO_OPERATION)
        const ok = await ui.confirm({
          message: `Abort the ${state.kind}?`,
          detail: 'Everything the operation changed is undone, including your conflict fixes.',
          confirmLabel: 'Abort'
        })
        if (!ok) return false
        await serial(path, () => git.abortOperation(path))
        return true
      }),
      tags: guard(async (path) => {
        linkedRepoKey(path)
        return git.listTags(path)
      }),
      createTag: guard(async (path, name, hash, message) => {
        linkedRepoKey(path)
        const tag = checkTagName(name)
        if (hash !== null && typeof hash !== 'string') throw new Error('Invalid commit hash')
        if (
          message !== null &&
          (typeof message !== 'string' || message.length > MAX_TAG_MESSAGE_LENGTH)
        ) {
          throw new Error('The tag message is not valid')
        }
        return serial(path, () => git.createTag(path, tag, hash, message))
      }),
      deleteTag: guard(async (path, name) => {
        linkedRepoKey(path)
        const tag = checkTagName(name)
        const ok = await ui.confirm({
          message: `Delete the tag ${tag}?`,
          detail:
            'Only the local tag is deleted. A copy on the remote stays until you delete it there.',
          confirmLabel: 'Delete'
        })
        if (!ok) return false
        await serial(path, () => git.deleteTag(path, tag))
        return true
      }),
      pushTag: guard(async (path, name) => {
        linkedRepoKey(path)
        const tag = checkTagName(name)
        await withRemote(
          path,
          'push',
          (env, onLine) => git.pushTag(path, tag, env, onLine),
          git.getTagRemote
        )
      }),
      remoteTags: guard(async (path) => {
        const repoKey = linkedRepoKey(path)
        if ((await git.getRemotes(path)).length === 0) return null
        // Not through withRemote: a read must not block, or be blocked by, a push or pull.
        const target = await git.getTagRemote(path)
        return git.remoteTags(path, remoteAuthEnv(repoKey, target.url))
      }),
      deleteRemoteTag: guard(async (path, name) => {
        linkedRepoKey(path)
        const tag = checkTagName(name)
        const ok = await ui.confirm({
          message: `Delete the tag ${tag} on the remote?`,
          detail: 'Anyone who already fetched it keeps their copy. The local tag is not touched.',
          confirmLabel: 'Delete on remote'
        })
        if (!ok) return false
        await withRemote(
          path,
          'push',
          (env, onLine) => git.deleteRemoteTag(path, tag, env, onLine),
          git.getTagRemote
        )
        return true
      }),
      revert: guard(async (path, hash) => {
        linkedRepoKey(path)
        if (typeof hash !== 'string') throw new Error('Invalid commit hash')
        return serial(path, () => git.revert(path, hash))
      }),
      reset: guard(async (path, hash, mode) => {
        linkedRepoKey(path)
        if (typeof hash !== 'string') throw new Error('Invalid commit hash')
        if (mode !== 'soft' && mode !== 'mixed' && mode !== 'hard') {
          throw new Error('Unknown reset mode')
        }
        if (mode === 'hard') {
          const impact = await git.getResetImpact(path, hash)
          const lost = [
            impact.commits > 0
              ? `${impact.commits} commit${impact.commits === 1 ? '' : 's'} leave this branch`
              : null,
            impact.files > 0
              ? `${impact.files} file${impact.files === 1 ? '' : 's'} with changes ${impact.files === 1 ? 'is' : 'are'} overwritten`
              : null
          ].filter(Boolean)
          const ok = await ui.confirm({
            message: `Hard reset to ${hash.slice(0, 7)}?`,
            detail: `${lost.length > 0 ? `${lost.join(' and ')}. ` : ''}Staged and unstaged changes to tracked files are lost. Commits can still be found in the reflog, changes cannot.`,
            confirmLabel: 'Hard reset'
          })
          if (!ok) return false
        }
        await serial(path, () => git.reset(path, hash, mode))
        return true
      }),
      remotes: guard(async (path) => {
        linkedRepoKey(path)
        const remotes = await git.getRemotes(path)
        // Detached HEAD or an unresolved tie: no remote is in use.
        const used = await git.getRemoteTarget(path).then(
          (t) => t.remote,
          () => null
        )
        return remotes.map((r) => ({ ...r, inUse: r.name === used }))
      }),
      setDefaultRemote: guard(async (path, name) => {
        linkedRepoKey(path)
        const remote = name === null ? null : checkRemoteText(name, 'remote name', 100)
        return serial(path, () => git.setDefaultRemote(path, remote))
      }),
      addRemote: guard(async (path, name, url) => {
        linkedRepoKey(path)
        const remote = checkRemoteText(name, 'remote name', 100)
        const address = checkRemoteText(url, 'remote URL', 2048)
        return serial(path, () => git.addRemote(path, remote, address))
      }),
      renameRemote: guard(async (path, from, to) => {
        linkedRepoKey(path)
        const oldName = checkRemoteText(from, 'remote name', 100)
        const newName = checkRemoteText(to, 'remote name', 100)
        return serial(path, () => git.renameRemote(path, oldName, newName))
      }),
      removeRemote: guard(async (path, name) => {
        linkedRepoKey(path)
        const remote = checkRemoteText(name, 'remote name', 100)
        const ok = await ui.confirm({
          message: `Remove the remote ${remote}?`,
          detail: 'Its remote-tracking branches are deleted here. Nothing changes on the server.',
          confirmLabel: 'Remove'
        })
        if (!ok) return false
        await serial(path, () => git.removeRemote(path, remote))
        return true
      }),
      rebase: guard(async (path, onto) => {
        linkedRepoKey(path)
        const target = checkBranchName(onto)
        return serial(path, () => git.rebase(path, target))
      }),
      rebasePlan: guard(async (path, base) => {
        linkedRepoKey(path)
        const hash = checkBranchName(base)
        return serial(path, () => git.rebasePlan(path, hash))
      }),
      rebaseRun: guard(async (path, base, todo) => {
        linkedRepoKey(path)
        const hash = checkBranchName(base)
        const items = checkRebaseTodo(todo)
        return serial(path, async () => {
          const { pushed } = await git.rebasePlan(path, hash)
          if (pushed.length > 0) {
            const ok = await ui.confirm({
              message: `Rewrite ${pushed.length} pushed commit${pushed.length === 1 ? '' : 's'}?`,
              detail:
                "A remote already has them. After the rebase you must force-push, which can overwrite other people's work.",
              confirmLabel: 'Rewrite'
            })
            if (!ok) return null
          }
          return git.rebaseRun(path, hash, items, pushed.length > 0)
        })
      }),
      skipOperation: guard(async (path) => {
        linkedRepoKey(path)
        const state = await git.getOperation(path)
        if (!state) throw new Error(NO_OPERATION)
        if (state.kind !== 'rebase') throw new Error('Only a rebase can skip a commit')
        const ok = await ui.confirm({
          message: 'Skip this commit?',
          detail: 'The commit the rebase stopped on is dropped, and its changes are not applied.',
          confirmLabel: 'Skip commit'
        })
        if (!ok) return false
        await serial(path, () => git.skipOperation(path))
        return true
      }),
      stageHunk: guard(async (path, hunk) => {
        linkedRepoKey(path)
        const request = checkHunk(hunk)
        return serial(path, () => git.stageHunk(path, request))
      }),
      unstageHunk: guard(async (path, hunk) => {
        linkedRepoKey(path)
        const request = checkHunk(hunk)
        return serial(path, () => git.unstageHunk(path, request))
      }),
      discardLines: guard(async (path, hunk) => {
        linkedRepoKey(path)
        const request = checkHunk(hunk)
        const count = request.lines?.length ?? 0
        const ok = await ui.confirm({
          message: `Discard ${count} ${count === 1 ? 'line' : 'lines'} in ${request.path}?`,
          detail: 'The lines are removed from the file. This cannot be undone.',
          confirmLabel: 'Discard'
        })
        if (!ok) return false
        await serial(path, () => git.discardLines(path, request))
        return true
      }),
      conflictFile: guard(async (path, file) => {
        linkedRepoKey(path)
        return git.getConflictFile(path, checkConflictPath(file))
      }),
      resolveConflict: guard(async (path, request) => {
        linkedRepoKey(path)
        const checked = checkConflictRequest(request)
        return serial(path, () => git.resolveConflictRegions(path, checked))
      }),
      resolveConflictFile: guard(async (path, file, action) => {
        linkedRepoKey(path)
        const name = checkConflictPath(file)
        if (typeof action !== 'string' || !CONFLICT_ACTIONS.has(action)) {
          throw new Error('The conflict action is not valid')
        }
        if (action === 'delete') {
          const ok = await ui.confirm({
            message: `Delete ${name}?`,
            detail:
              'The file is removed from the work tree and the conflict is resolved by deleting it.',
            confirmLabel: 'Delete'
          })
          if (!ok) return false
        }
        await serial(path, () => git.resolveConflictFile(path, name, action as ConflictAction))
        return true
      }),
      reveal: guard(async (path) => {
        linkedRepoKey(path)
        ui.reveal(path)
      }),
      repos: guard(async () => store.getLocalRepos()),
      open: guard(openLocal),
      remove: guard(async (repoKey) => {
        if (parseRepoKey(repoKey).accountId !== LOCAL_ACCOUNT) {
          throw new Error('Only a local repository can be removed this way')
        }
        await store.removeLocalRepo(repoKey as string)
      })
    },
    ai: {
      saveKey: guard(
        async (provider, key) => {
          const id = checkAiProvider(provider)
          const value = typeof key === 'string' ? key.trim() : ''
          if (!value) throw new Error('Enter the API key')
          if (/\s/.test(value))
            throw new Error('The API key must not contain spaces or line breaks')
          if (value.length > MAX_TOKEN_LENGTH) throw new Error('The API key is too long')
          await store.saveAiKey(id, value)
        },
        (_provider, key) => [key]
      ),
      removeKey: guard(async (provider) => store.removeAiKey(checkAiProvider(provider))),
      hasKey: guard(async (provider) => store.hasAiKey(checkAiProvider(provider))),
      test: guard(async (config) => askAi(config, TEST_PROMPT))
    },
    checkForUpdate: guard(async () => checkForUpdate(ui.version ?? '0.0.0')),
    releaseNotes: guard(async () => fetchReleaseNotes(ui.version ?? '0.0.0')),
    openExternal: guard(async (url) => {
      if (typeof url !== 'string' || !isHttp(url)) {
        throw new Error('Only http and https links can be opened')
      }
      await ui.openExternal(url)
    }),
    appIcon: {
      get: guard(async () => store.getAppIcon()),
      set: guard(async (id) => {
        if (!isAppIconId(id)) throw new Error('Unknown app icon')
        await store.setAppIcon(id)
        ui.applyAppIcon?.(id)
      })
    },
    notify: {
      enabled: guard(async () => store.notificationsEnabled()),
      setEnabled: guard(async (on) => {
        if (typeof on !== 'boolean') throw new Error('Invalid notifications setting')
        await store.setNotificationsEnabled(on)
        poller.restart()
      }),
      test: guard(async () => {
        if (!deps.emitNotify) return 'Notifications are not available here.'
        if (!store.notificationsEnabled())
          return 'Notifications are off. Tick Allow notifications first.'
        const error = await deps.emitNotify({
          repoKey: '',
          projectId: '',
          title: 'GitDeck',
          body: 'Notifications work.'
        })
        if (error === null) return null
        // UNErrorDomain 1: macOS did not allow it (permission off, or a linker-signed dev Electron).
        return /UNErrorDomain error 1\b/.test(error)
          ? `macOS did not allow it (${error}). Turn on notifications for GitDeck in System Settings > Notifications. Running pnpm dev: re-sign Electron first (see the README).`
          : error
      })
    },
    inbox: {
      list: guard(async () => store.inboxList()),
      markRead: guard(async (id: string) => {
        if (typeof id !== 'string') throw new Error('Invalid notification')
        await store.inboxUpdate((items) => markItemRead(items, id))
        deps.emitInboxChanged?.()
      }),
      markAllRead: guard(async () => {
        await store.inboxUpdate(markAllItemsRead)
        deps.emitInboxChanged?.()
      }),
      clear: guard(async () => {
        const before = store.inboxList()
        if (before.length > 0) lastCleared = before
        await store.inboxUpdate(() => [])
        deps.emitInboxChanged?.()
        return before.length
      }),
      undoClear: guard(async () => {
        const back = lastCleared
        lastCleared = null
        if (!back) return
        await store.inboxUpdate((items) => restoreItems(items, back))
        deps.emitInboxChanged?.()
      }),
      onChanged: () => () => {}
    },
    projects: {
      list: guard(async () => store.getProjects()),
      create: guard(async (input) => {
        const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<
          string,
          unknown
        >
        const projectInput: ProjectInput = {
          name: text(raw['name'], 'project name') as string,
          icon: text(raw['icon'], 'icon', true),
          color: text(raw['color'], 'color', true),
          repoKeys: raw['repoKeys'] === undefined ? undefined : checkKeys(raw['repoKeys'], true)
        }
        return mutateProjects((projects) => {
          const created = createProject(projects, projectInput)
          // A new project follows the app-wide switch; Settings stays the master off.
          const project = store.notificationsEnabled()
            ? { ...created, notify: [...ALL_NOTIFY_EVENTS] }
            : created
          return { next: [...projects, project], result: project }
        })
      }),
      update: guard(async (id, patch) => {
        const raw = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<
          string,
          unknown
        >
        const projectPatch: ProjectPatch = {
          name: text(raw['name'], 'project name', true),
          icon: text(raw['icon'], 'icon', true),
          color: text(raw['color'], 'color', true),
          notify: raw['notify'] === undefined ? undefined : checkNotify(raw['notify'])
        }
        return mutateProjects((projects) => {
          const project = updateProject(projects, id, projectPatch)
          return { next: projects.map((p) => (p.id === id ? project : p)), result: project }
        })
      }),
      remove: guard(async (id) =>
        mutateProjects((projects) => {
          if (!projects.some((p) => p.id === id)) throw new Error('Project not found')
          return { next: projects.filter((p) => p.id !== id), result: undefined }
        })
      ),
      reorder: guard(async (ids) =>
        mutateProjects((projects) => {
          const next = reorderProjects(projects, ids)
          return { next, result: next }
        })
      ),
      addRepos: guard(async (id, repoKeys) => {
        const keys = checkKeys(repoKeys, true)
        return mutateProjects((projects) => {
          const current = projects.find((p) => p.id === id)
          if (!current) throw new Error('Project not found')
          const project = addRepos(current, keys)
          return { next: projects.map((p) => (p.id === id ? project : p)), result: project }
        })
      }),
      removeRepos: guard(async (id, repoKeys) => {
        const keys = checkKeys(repoKeys, false)
        return mutateProjects((projects) => {
          const current = projects.find((p) => p.id === id)
          if (!current) throw new Error('Project not found')
          const project = removeRepos(current, keys)
          return { next: projects.map((p) => (p.id === id ? project : p)), result: project }
        })
      }),
      fetchIcon: guard(async (url) => fetchIconImage(text(url, 'image URL') as string)),
      // Events flow main to renderer; preload implements this, the service never does.
      onNotifyOpen: () => () => {}
    }
  }

  return {
    api,
    syncInsecureHosts,
    shutdown: () => {
      poller.stop()
      terminals.killAll()
    }
  }
}
