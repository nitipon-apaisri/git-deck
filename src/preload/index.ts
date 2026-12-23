// The only bridge between the sandboxed page and main. Every call is a fixed
// channel with plain data, so the page never gets ipcRenderer itself.
import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type Api, type GitProgress, type IpcResult, type NotifyTarget } from '../shared/api'

async function call<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (!result.ok) throw new Error(result.error)
  return result.value
}

const api: Api = {
  secureStorageAvailable: () => call(IPC.secureStorageAvailable),
  terminal: {
    create: (path, cols, rows) => call(IPC.terminalCreate, path, cols, rows),
    write: (id, data) => call(IPC.terminalWrite, id, data),
    resize: (id, cols, rows) => call(IPC.terminalResize, id, cols, rows),
    kill: (id) => call(IPC.terminalKill, id),
    onData: (cb) => {
      const listener = (_event: unknown, id: string, data: string): void => cb(id, data)
      ipcRenderer.on(IPC.terminalData, listener)
      return () => {
        ipcRenderer.removeListener(IPC.terminalData, listener)
      }
    },
    onExit: (cb) => {
      const listener = (_event: unknown, id: string, code: number): void => cb(id, code)
      ipcRenderer.on(IPC.terminalExit, listener)
      return () => {
        ipcRenderer.removeListener(IPC.terminalExit, listener)
      }
    }
  },
  accounts: {
    list: () => call(IPC.accountsList),
    test: (input) => call(IPC.accountsTest, input),
    add: (input) => call(IPC.accountsAdd, input),
    remove: (id) => call(IPC.accountsRemove, id),
    testEdit: (id, patch) => call(IPC.accountsTestEdit, id, patch),
    update: (id, patch) => call(IPC.accountsUpdate, id, patch)
  },
  repos: {
    cached: (accountId) => call(IPC.reposCached, accountId),
    fetch: (accountId) => call(IPC.reposFetch, accountId)
  },
  summary: {
    cached: (repoKey) => call(IPC.summaryCached, repoKey),
    fetch: (repoKey) => call(IPC.summaryFetch, repoKey)
  },
  repo: {
    readme: (repoKey, refresh) => call(IPC.repoReadme, repoKey, refresh),
    activity: (repoKey, refresh) => call(IPC.repoActivity, repoKey, refresh),
    tags: (repoKey, refresh) => call(IPC.repoTags, repoKey, refresh)
  },
  profile: {
    get: (accountId) => call(IPC.profileGet, accountId),
    wrapped: (accountId) => call(IPC.profileWrapped, accountId)
  },
  changes: {
    list: (repoKey) => call(IPC.changesList, repoKey),
    checks: (repoKey, ref) => call(IPC.changesChecks, repoKey, ref),
    create: (repoKey, input) => call(IPC.changesCreate, repoKey, input)
  },
  local: {
    links: () => call(IPC.localLinks),
    link: (repoKey) => call(IPC.localLink, repoKey),
    unlink: (repoKey) => call(IPC.localUnlink, repoKey),
    clone: (repoKey, protocol) => call(IPC.localClone, repoKey, protocol),
    info: (path) => call(IPC.localInfo, path),
    graph: (path, skip, limit, hidden) => call(IPC.localGraph, path, skip, limit, hidden),
    commit: (path, hash) => call(IPC.localCommit, path, hash),
    fetch: (path) => call(IPC.localFetch, path),
    reveal: (path) => call(IPC.localReveal, path),
    status: (path) => call(IPC.localStatus, path),
    fileHistory: (path, file, page) => call(IPC.localFileHistory, path, file, page),
    blame: (path, file, rev) => call(IPC.localBlame, path, file, rev),
    diff: (path, request) => call(IPC.localDiff, path, request),
    stage: (path, files) => call(IPC.localStage, path, files),
    unstage: (path, files) => call(IPC.localUnstage, path, files),
    stageAll: (path) => call(IPC.localStageAll, path),
    discard: (path, files) => call(IPC.localDiscard, path, files),
    createCommit: (path, message, amend) => call(IPC.localCreateCommit, path, message, amend),
    branches: (path) => call(IPC.localBranches, path),
    checkout: (path, target) => call(IPC.localCheckout, path, target),
    createBranch: (path, name, startPoint, checkout) =>
      call(IPC.localCreateBranch, path, name, startPoint, checkout),
    renameBranch: (path, from, to) => call(IPC.localRenameBranch, path, from, to),
    deleteBranch: (path, name) => call(IPC.localDeleteBranch, path, name),
    deleteRemoteBranch: (path, name) => call(IPC.localDeleteRemoteBranch, path, name),
    deleteBranches: (path, items, force) => call(IPC.localDeleteBranches, path, items, force),
    pushBranch: (path, name) => call(IPC.localPushBranch, path, name),
    fastForwardBranch: (path, name) => call(IPC.localFastForwardBranch, path, name),
    pull: (path, mode) => call(IPC.localPull, path, mode),
    push: (path, force) => call(IPC.localPush, path, force),
    suggestCommitMessage: (path, config) => call(IPC.localSuggestCommitMessage, path, config),
    worktrees: (path) => call(IPC.localWorktrees, path),
    worktreeAdd: (path, branch, create) => call(IPC.localWorktreeAdd, path, branch, create),
    worktreeOpen: (path, folder) => call(IPC.localWorktreeOpen, path, folder),
    worktreeRemove: (path, folder, force) => call(IPC.localWorktreeRemove, path, folder, force),
    worktreeLock: (path, folder, lock) => call(IPC.localWorktreeLock, path, folder, lock),
    worktreePrune: (path) => call(IPC.localWorktreePrune, path),
    stashes: (path) => call(IPC.localStashes, path),
    stashPush: (path, message, untracked, files) =>
      call(IPC.localStashPush, path, message, untracked, files),
    stashApply: (path, index, hash) => call(IPC.localStashApply, path, index, hash),
    stashPop: (path, index, hash) => call(IPC.localStashPop, path, index, hash),
    stashDrop: (path, index, hash) => call(IPC.localStashDrop, path, index, hash),
    cherryPick: (path, hash) => call(IPC.localCherryPick, path, hash),
    selection: (path, hashes) => call(IPC.localSelection, path, hashes),
    merge: (path, branch, mode) => call(IPC.localMerge, path, branch, mode),
    tags: (path) => call(IPC.localTags, path),
    createTag: (path, name, hash, message) => call(IPC.localCreateTag, path, name, hash, message),
    deleteTag: (path, name) => call(IPC.localDeleteTag, path, name),
    pushTag: (path, name) => call(IPC.localPushTag, path, name),
    remoteTags: (path) => call(IPC.localRemoteTags, path),
    deleteRemoteTag: (path, name) => call(IPC.localDeleteRemoteTag, path, name),
    revert: (path, hash) => call(IPC.localRevert, path, hash),
    reset: (path, hash, mode) => call(IPC.localReset, path, hash, mode),
    remotes: (path) => call(IPC.localRemotes, path),
    addRemote: (path, name, url) => call(IPC.localAddRemote, path, name, url),
    renameRemote: (path, from, to) => call(IPC.localRenameRemote, path, from, to),
    removeRemote: (path, name) => call(IPC.localRemoveRemote, path, name),
    setDefaultRemote: (path, name) => call(IPC.localSetDefaultRemote, path, name),
    rebase: (path, onto) => call(IPC.localRebase, path, onto),
    rebasePlan: (path, base) => call(IPC.localRebasePlan, path, base),
    rebaseRun: (path, base, todo) => call(IPC.localRebaseRun, path, base, todo),
    skipOperation: (path) => call(IPC.localSkipOperation, path),
    stageHunk: (path, hunk) => call(IPC.localStageHunk, path, hunk),
    unstageHunk: (path, hunk) => call(IPC.localUnstageHunk, path, hunk),
    discardLines: (path, hunk) => call(IPC.localDiscardLines, path, hunk),
    conflictFile: (path, file) => call(IPC.localConflictFile, path, file),
    resolveConflict: (path, request) => call(IPC.localResolveConflict, path, request),
    resolveConflictFile: (path, file, action) =>
      call(IPC.localResolveConflictFile, path, file, action),
    operation: (path) => call(IPC.localOperation, path),
    bisect: (path) => call(IPC.localBisect, path),
    bisectStart: (path, bad, good) => call(IPC.localBisectStart, path, bad, good),
    bisectMark: (path, mark) => call(IPC.localBisectMark, path, mark),
    bisectReset: (path) => call(IPC.localBisectReset, path),
    continueOperation: (path) => call(IPC.localContinueOperation, path),
    abortOperation: (path) => call(IPC.localAbortOperation, path),
    repos: () => call(IPC.localRepos),
    open: () => call(IPC.localOpen),
    remove: (repoKey) => call(IPC.localRemove, repoKey),
    watch: (path) => call(IPC.localWatch, path),
    unwatch: (path) => call(IPC.localUnwatch, path),
    onRepoChanged: (cb) => {
      const listener = (_event: unknown, path: string): void => cb(path)
      ipcRenderer.on(IPC.repoChanged, listener)
      return () => {
        ipcRenderer.removeListener(IPC.repoChanged, listener)
      }
    },
    onGitProgress: (cb) => {
      const listener = (_event: unknown, progress: GitProgress): void => cb(progress)
      ipcRenderer.on(IPC.gitProgress, listener)
      return () => {
        ipcRenderer.removeListener(IPC.gitProgress, listener)
      }
    }
  },
  ai: {
    saveKey: (provider, key) => call(IPC.aiSaveKey, provider, key),
    removeKey: (provider) => call(IPC.aiRemoveKey, provider),
    hasKey: (provider) => call(IPC.aiHasKey, provider),
    test: (config) => call(IPC.aiTest, config)
  },
  openExternal: (url) => call(IPC.openExternal, url),
  checkForUpdate: () => call(IPC.checkForUpdate),
  releaseNotes: () => call(IPC.releaseNotes),
  appIcon: {
    get: () => call(IPC.appIconGet),
    set: (id) => call(IPC.appIconSet, id)
  },
  notify: {
    enabled: () => call(IPC.notifyEnabled),
    setEnabled: (on) => call(IPC.notifySetEnabled, on),
    test: () => call(IPC.notifyTest)
  },
  inbox: {
    list: () => call(IPC.inboxList),
    markRead: (id) => call(IPC.inboxMarkRead, id),
    markAllRead: () => call(IPC.inboxMarkAllRead),
    clear: () => call(IPC.inboxClear),
    undoClear: () => call(IPC.inboxUndoClear),
    onChanged: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on(IPC.inboxChanged, listener)
      return () => {
        ipcRenderer.removeListener(IPC.inboxChanged, listener)
      }
    }
  },
  projects: {
    list: () => call(IPC.projectsList),
    create: (input) => call(IPC.projectsCreate, input),
    update: (id, patch) => call(IPC.projectsUpdate, id, patch),
    remove: (id) => call(IPC.projectsRemove, id),
    reorder: (ids) => call(IPC.projectsReorder, ids),
    addRepos: (id, repoKeys) => call(IPC.projectsAddRepos, id, repoKeys),
    removeRepos: (id, repoKeys) => call(IPC.projectsRemoveRepos, id, repoKeys),
    fetchIcon: (url) => call(IPC.projectsFetchIcon, url),
    onNotifyOpen: (cb) => {
      const listener = (_event: unknown, target: NotifyTarget): void => cb(target)
      ipcRenderer.on(IPC.notifyOpen, listener)
      return () => {
        ipcRenderer.removeListener(IPC.notifyOpen, listener)
      }
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
