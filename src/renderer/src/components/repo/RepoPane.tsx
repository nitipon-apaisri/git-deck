import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/cn'
import type { Account, Repo } from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { isLocalRepo } from '../../lib/localRepos'
import type { PaneCommands } from '../../lib/paletteItems'
import { isNarrow } from '../../lib/splitLayout'
import type { TabName } from '../../lib/splitState'
import {
  useBisect,
  useBranches,
  useLocalInfo,
  useOperation,
  useRepoSummary,
  useStashes
} from '../../state/repoData'
import { useElementSize } from '../../state/useElementSize'
import { usePushToast } from '../../state/toasts'
import { useLocalActions } from '../../state/useLocalActions'
import { activityFailed } from '../../lib/operationView'
import { useNow } from '../../state/useNow'
import { Button, ErrorBanner, Icon, IconButton, type IconName, Island, panelId, tabId } from '../ui'
import { GitGraph } from '../graph/GitGraph'
import { InfoTab } from './InfoTab'
import { BranchNameDialog, type BranchNameRequest } from './BranchNameDialog'
import { FileTab, type FileRequest } from './FileTab'
import { ConflictEditor } from './ConflictEditor'
import { LocalActions } from './LocalActions'
import { TabSwitcher, type SwitcherTab } from './TabSwitcher'
import { tabDirection } from '../../lib/tabMotion'
import { OverviewTab } from './OverviewTab'
import { BisectBanner, OperationBanner } from './OperationBanner'
import { ChangeRequestsTab } from './ChangeRequestsTab'
import { useChecks } from '../../state/changeData'
import type { BranchCheck } from '../../lib/graphView'
import { RepoHeader } from './RepoHeader'
import { RemotesDialog } from './RemotesDialog'
import { WorktreesDialog } from './WorktreesDialog'
import { RebaseDialog } from './RebaseDialog'
import { StashDialog } from './StashDialog'
import { BranchesDialog } from './BranchesDialog'
import { TagsDialog } from './TagsDialog'
import { RepoDetails, type DetailsDialog } from './RepoDetails'
import { TerminalPanel } from './TerminalPanel'
import { registerPane } from '../../state/paneCommands'

const TABS: { id: TabName; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Overview', icon: 'layers' },
  { id: 'graph', label: 'Graph', icon: 'git-graph' },
  { id: 'pulls', label: 'PR/MR', icon: 'git-pull-request' },
  { id: 'info', label: 'Info', icon: 'info' }
]
/** The last path segment, so a long path does not fill the tab strip. */
const fileLabel = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

/** A local repository has no host, so no PR/MR. Its Overview shows only what the clone holds. */
const LOCAL_TABS = TABS.filter((t) => t.id !== 'pulls')

interface RepoPaneProps {
  repo: Repo
  /** The account the repository belongs to, `null` if it was just removed. */
  account: Account | null
  /** Local folder this repository is linked to, if any. */
  linkedPath: string | undefined
  /** This pane has the focus in Split View. */
  active: boolean
  /** The open tab. Split View keeps it, so it survives a restart. */
  tab: TabName
  onTabChange: (tab: TabName) => void
  onActivate: () => void
  /** Called after a clone, link or unlink, so the workspace re-reads the links. */
  onLinksChanged: () => void
  /** 1 or 2: which pane this is. */
  paneNumber: 1 | 2
  /** Split View is on, so the pane says which one it is and can be closed. */
  split: boolean
  /** The close button's action (Split View only). */
  onClose?: () => void
  /** The sidebar's place for this pane's remotes, tags, worktrees and stashes. */
  detailsSlot?: HTMLElement | null
  /** Shows a repository in this pane, for example a worktree picked in the sidebar. */
  onOpenRepo?: (repoKey: string) => void
  className?: string
}

/**
 * One repository: header, local actions and tabs. It owns everything it shows: the
 * tab, the summary, clone and fetch state. Nothing is global, so two of these can
 * sit side by side in Split View.
 */
export function RepoPane({
  repo,
  account,
  linkedPath,
  active,
  tab: savedTab,
  onTabChange,
  onActivate,
  onLinksChanged,
  paneNumber,
  split,
  onClose,
  detailsSlot = null,
  onOpenRepo,
  className
}: RepoPaneProps) {
  const isLocal = isLocalRepo(repo)
  // A saved "pulls" tab means nothing here: start on the graph. Changes moved into
  // the graph as its "// WIP" row, so a saved "changes" tab opens the graph too.
  const tab = savedTab === 'changes' || (isLocal && savedTab === 'pulls') ? 'graph' : savedTab
  // The open file's tab is local to this pane: it is not saved with the layout.
  const [file, setFile] = useState<FileRequest | null>(null)
  const [fileShown, setFileShown] = useState(false)
  const showFile = file !== null && fileShown && linkedPath !== undefined
  const closeFile = (): void => {
    setFile(null)
    setFileShown(false)
  }
  const idPrefix = useId()
  const shownTab = showFile ? 'file' : tab
  const graphShown = shownTab === 'graph'
  // `dir` is 0 on mount, so a repository switch or app start does not slide.
  const [nav, setNav] = useState({ id: shownTab, dir: 0 })
  if (nav.id !== shownTab) setNav({ id: shownTab, dir: tabDirection(nav.id, shownTab) })
  const pageSlide = cn(
    'motion-reduce:animate-none',
    nav.dir > 0 && 'animate-pane-in',
    nav.dir < 0 && 'animate-pane-in-left'
  )
  const now = useNow()
  const { ref, width } = useElementSize<HTMLElement>()
  const narrow = isNarrow(width)
  // A swap moves this pane in the DOM, and the browser then resets the panel's scroll.
  const panel = useRef<HTMLDivElement>(null)
  const panelTop = useRef(0)
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = panelTop.current
  }, [paneNumber])
  // The graph mounts on the first visit and then stays, so its scroll position, loaded
  // pages and selected commit survive a trip to another tab.
  const [graphSeen, setGraphSeen] = useState(tab === 'graph')
  if (tab === 'graph' && !graphSeen) setGraphSeen(true)
  const [webError, setWebError] = useState<string | null>(null)
  // The shell starts on the first open and then stays, hidden or not, until the pane goes.
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [terminalSeen, setTerminalSeen] = useState(false)
  function toggleTerminal(): void {
    setTerminalOpen((open) => !open)
    setTerminalSeen(true)
  }
  useEffect(() => {
    if (!active || !linkedPath) return
    function onKeyDown(event: KeyboardEvent): void {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.code !== 'Backquote') return
      event.preventDefault()
      setTerminalOpen((open) => !open)
      setTerminalSeen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, linkedPath])

  const { summary, fetchedAt, loading, error, reload } = useRepoSummary(isLocal ? null : repo.key)
  const pushToast = usePushToast()
  const actions = useLocalActions(repo.key, linkedPath, onLinksChanged, (kind, message) =>
    pushToast({ repo: repo.fullName, action: activityFailed(kind), message })
  )
  const { branches } = useBranches(linkedPath ?? null, actions.reloadToken + actions.watchToken)
  // A commit the command palette asked to show. `n` makes asking twice for one hash count.
  const [reveal, setReveal] = useState<{ hash: string; n: number } | null>(null)
  // What the command palette may do on this pane, offered while it has the focus.
  const { fetch, pull, checkout } = actions
  const commands = useMemo<PaneCommands>(
    () => ({
      linked: linkedPath !== undefined,
      currentBranch: branches?.current ?? null,
      branches: branches?.local.map((b) => b.name) ?? [],
      fetch,
      pull: () => pull('ff-only'),
      checkout: (name) => checkout({ kind: 'branch', name }),
      toggleTerminal,
      reveal: (hash) => {
        onTabChange('graph')
        setReveal((r) => ({ hash, n: (r?.n ?? 0) + 1 }))
      },
      loadTags: async () => (linkedPath ? await window.api.local.tags(linkedPath) : [])
    }),
    // `toggleTerminal` and `onTabChange` only set state, so a stale copy still works.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linkedPath, branches, fetch, pull, checkout]
  )
  useEffect(() => (active ? registerPane(commands) : undefined), [active, commands])
  // CI of the checked-out branch, for the dot on its pill. One read per branch change.
  const currentBranch = branches?.current ?? null
  const branchChecks = useChecks(isLocal || !linkedPath ? null : repo.key, currentBranch)
  const ci = useMemo<BranchCheck | undefined>(
    () =>
      branchChecks && currentBranch
        ? { branch: currentBranch, state: branchChecks.state }
        : undefined,
    [branchChecks, currentBranch]
  )
  const { stashes } = useStashes(linkedPath ?? null, actions.reloadToken + actions.watchToken)
  const { operation } = useOperation(linkedPath ?? null, actions.reloadToken + actions.watchToken)
  const bisect = useBisect(linkedPath ?? null, actions.reloadToken + actions.watchToken)
  // The commit picked as bad, waiting for a good one. Per pane, like everything else here.
  const [bisectBad, setBisectBad] = useState<string | null>(null)
  const [stashOpen, setStashOpen] = useState(false)
  const [rebaseBase, setRebaseBase] = useState<string | null>(null)
  // `hash` is the commit a new tag points at, `null` for the checked-out one.
  const [branchesOpen, setBranchesOpen] = useState(false)
  const [tagsRequest, setTagsRequest] = useState<{ hash: string | null } | null>(null)
  const [remotesOpen, setRemotesOpen] = useState(false)
  const [worktreesOpen, setWorktreesOpen] = useState(false)
  // The conflicted file open in the editor. It lives here, so each pane has its own.
  const [conflictFile, setConflictFile] = useState<string | null>(null)
  const [nameRequest, setNameRequest] = useState<BranchNameRequest | null>(null)
  // Only read the folder while the Info tab is showing it.
  const local = useLocalInfo(
    tab === 'info' ? (linkedPath ?? null) : null,
    actions.reloadToken + actions.watchToken
  )

  function openDialog(dialog: DetailsDialog): void {
    if (dialog === 'remotes') setRemotesOpen(true)
    else if (dialog === 'tags') setTagsRequest({ hash: null })
    else if (dialog === 'worktrees') setWorktreesOpen(true)
    else setStashOpen(true)
  }

  async function openWorktree(path: string, folder: string): Promise<void> {
    try {
      const opened = await window.api.local.worktreeOpen(path, folder)
      onLinksChanged()
      onOpenRepo?.(opened.key)
    } catch (err) {
      pushToast({
        repo: repo.fullName,
        action: 'Could not open the worktree',
        message: errorMessage(err)
      })
    }
  }

  /** A sidebar details menu action; deletes confirm in the main process and resolve `false` when declined. */
  async function runDetail(failure: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work()
    } catch (err) {
      pushToast({ repo: repo.fullName, action: failure, message: errorMessage(err) })
    } finally {
      actions.refresh()
    }
  }

  async function openWeb(): Promise<void> {
    setWebError(null)
    try {
      await window.api.openExternal(repo.webUrl)
    } catch (err) {
      setWebError(errorMessage(err))
    }
  }

  const problem = webError
  const status = error
    ? summary
      ? 'Showing saved data'
      : 'Could not load'
    : fetchedAt
      ? `Updated ${timeAgo(fetchedAt, now)}`
      : loading
        ? 'Loading…'
        : ''
  // Width a side panel takes on the right of the graph, so the floating pill centres on the rest.
  const [inset, setInset] = useState(0)
  const switcherTabs: SwitcherTab[] = [
    ...(isLocal ? LOCAL_TABS : TABS),
    ...(file && linkedPath
      ? [{ id: 'file', label: fileLabel(file.path), icon: 'code' as const }]
      : [])
  ]

  return (
    <Island
      as="section"
      ref={ref}
      aria-label={split ? `Pane ${paneNumber}: ${repo.fullName}` : repo.fullName}
      tabIndex={-1}
      data-pane={paneNumber - 1}
      data-narrow={narrow ? 'true' : undefined}
      className={cn('flex-1', className)}
      data-active={active}
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
    >
      <div className="flex flex-col gap-3 p-2 empty:hidden">
        <RepoHeader
          repo={repo}
          account={account}
          local={isLocal}
          compact={narrow}
          hideDescription={tab === 'overview' && !showFile}
        />
        {operation ? (
          <OperationBanner
            state={operation}
            busy={actions.busy !== null}
            onContinue={actions.continueOperation}
            onAbort={actions.abortOperation}
            onSkip={actions.skipOperation}
            onResolveFile={setConflictFile}
            onOpenFolder={actions.openFolder}
          />
        ) : null}
        {bisect ? (
          <BisectBanner
            state={bisect}
            busy={actions.busy !== null}
            onMark={actions.bisectMark}
            onReset={actions.bisectReset}
            onOpenCommit={(hash) => commands.reveal(hash)}
          />
        ) : bisectBad ? (
          <section
            className="flex animate-banner-in flex-wrap items-center gap-2 rounded-md bg-(--warning-bg) px-3 py-2 text-(--warning-text) motion-reduce:animate-none"
            aria-label="Bisect: pick a good commit"
            role="status"
          >
            <span className="flex-none">
              <Icon name="alert" size="sm" />
            </span>
            <span className="min-w-0 flex-1 wrap-anywhere">
              Right-click a commit that was still good and choose "Bisect: mark as good".
            </span>
            <Button variant="ghost" onClick={() => setBisectBad(null)}>
              Cancel
            </Button>
          </section>
        ) : null}
        {problem ? <ErrorBanner copyText={problem}>{problem}</ErrorBanner> : null}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          className="pointer-events-none absolute bottom-3 left-2 z-10 flex justify-center transition-[right] duration-(--motion-fast) ease-(--ease-out)"
          style={{ right: 8 + (tab === 'graph' && !showFile ? inset : 0) }}
        >
          <div
            data-pill
            className="pointer-events-auto flex max-w-full items-center gap-1 rounded-xl border border-border bg-(--island) p-1 shadow-lg"
          >
            <TabSwitcher
              tabs={switcherTabs}
              value={showFile ? 'file' : tab}
              onChange={(id) => {
                setFileShown(id === 'file')
                if (id !== 'file') onTabChange(id as TabName)
              }}
              idPrefix={idPrefix}
              inline={!narrow || !graphShown}
              extra={
                !isLocal && !linkedPath
                  ? [
                      { kind: 'separator', id: 'sep' },
                      {
                        kind: 'item',
                        id: 'reload',
                        label: 'Reload summary',
                        trailing: status,
                        leading: <Icon name="refresh" size="sm" />,
                        disabled: loading,
                        onSelect: reload
                      }
                    ]
                  : []
              }
            />
            {/* Always mounted so the dock can animate its width. A narrow pane's actions
                wrap, which cannot be squeezed, so there they just hide. */}
            <div
              className={cn(
                'grid min-w-0 transition-[grid-template-columns,margin,opacity] duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none',
                graphShown ? 'grid-cols-[1fr]' : '-ml-1 grid-cols-[0fr] opacity-0',
                narrow && !graphShown && 'hidden'
              )}
              inert={!graphShown}
            >
              <div
                className={cn(
                  'flex min-w-0 items-center gap-1 overflow-clip [overflow-clip-margin:4px]',
                  !narrow && '[&>div]:flex-nowrap'
                )}
              >
                <span className="h-5 w-px flex-none bg-border" aria-hidden="true" />
                <LocalActions
                  repo={repo}
                  linkedPath={linkedPath}
                  actions={actions}
                  branches={branches}
                  compact={narrow}
                  onNewBranch={() =>
                    setNameRequest({
                      kind: 'create',
                      startPoint: null,
                      startLabel: 'the current commit'
                    })
                  }
                  onRenameBranch={(from) => setNameRequest({ kind: 'rename', from })}
                  operationActive={operation !== null}
                  updated={isLocal ? undefined : status}
                  onBranches={() => setBranchesOpen(true)}
                />
              </div>
            </div>
            {/* Outside the collapsing grid, so every tab keeps these. */}
            <span className="h-5 w-px flex-none bg-border" aria-hidden="true" />
            {linkedPath ? (
              <>
                <IconButton
                  label="Terminal (Ctrl+`)"
                  icon="terminal"
                  className="h-8 w-8 rounded-lg bg-transparent"
                  active={terminalOpen}
                  aria-pressed={terminalOpen}
                  onClick={toggleTerminal}
                />
                <IconButton
                  label="Open folder"
                  icon="folder"
                  className="h-8 w-8 rounded-lg"
                  disabled={actions.busy !== null}
                  onClick={actions.openFolder}
                />
              </>
            ) : null}
            {!isLocal ? (
              <IconButton
                label="Open on host"
                icon="globe"
                className="h-8 w-8 rounded-lg"
                onClick={() => void openWeb()}
              />
            ) : null}
            {split && onClose ? (
              <>
                <span className="h-5 w-px flex-none bg-border" aria-hidden="true" />
                <IconButton
                  label="Close pane"
                  icon="x"
                  className="h-8 w-8 rounded-lg"
                  onClick={onClose}
                />
              </>
            ) : null}
          </div>
        </div>
        <div
          ref={panel}
          className={cn(
            'flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto px-2.5 pt-2.5 pb-16',
            // The graph scrolls inside itself, so the panel does not. The pill straddles the top edge
            // of a half-height footer, overlapping the last rows a little.
            tab === 'graph' && !showFile ? 'overflow-hidden pb-8' : 'px-4 pb-16'
          )}
          onScroll={(e) => {
            if (e.currentTarget.clientHeight > 0) panelTop.current = e.currentTarget.scrollTop
          }}
          role="tabpanel"
          id={panelId(idPrefix, showFile ? 'file' : tab)}
          aria-labelledby={tabId(idPrefix, showFile ? 'file' : tab)}
          tabIndex={0}
          data-tab={tab}
        >
          {error && tab !== 'graph' ? (
            <ErrorBanner onRetry={reload} retrying={loading} className="mb-3">
              {summary ? 'Could not refresh the summary: ' : 'Could not load the summary: '}
              {error}
            </ErrorBanner>
          ) : null}
          {graphSeen ? (
            <div
              className={cn(
                'flex min-h-0 flex-1 motion-reduce:animate-none [[hidden]]:hidden',
                nav.dir > 0 && 'animate-slide-in-right',
                nav.dir < 0 && 'animate-slide-in-left'
              )}
              hidden={!graphShown}
            >
              <GitGraph
                contributors={summary?.contributors}
                accountAvatar={account?.avatarUrl}
                path={linkedPath ?? null}
                defaultBranch={repo.defaultBranch}
                host={account?.type ?? null}
                ci={ci}
                visible={tab === 'graph' && !showFile}
                reveal={reveal}
                onBranchSwitch={(hash) => setReveal((r) => ({ hash, n: (r?.n ?? 0) + 1 }))}
                reloadToken={actions.reloadToken}
                watchToken={actions.watchToken}
                onChanged={actions.refresh}
                onInset={setInset}
                narrow={narrow}
                split={split}
                place={paneNumber}
                onResolveConflict={linkedPath ? setConflictFile : undefined}
                onOpenHistory={
                  linkedPath
                    ? (path, rev) => {
                        setFile({ path, rev })
                        setFileShown(true)
                      }
                    : undefined
                }
                menuOps={
                  linkedPath
                    ? {
                        busy: actions.busy !== null,
                        checkout: actions.checkout,
                        changeFiles: actions.changeFiles,
                        deleteBranch: actions.deleteBranch,
                        deleteRemoteBranch: actions.deleteRemoteBranch,
                        pushBranch: actions.pushBranch,
                        fastForwardBranch: actions.fastForwardBranch,
                        createBranch: (startPoint, startLabel) =>
                          setNameRequest({ kind: 'create', startPoint, startLabel }),
                        renameBranch: (from) => setNameRequest({ kind: 'rename', from }),
                        cherryPick: actions.cherryPick,
                        merge: actions.merge,
                        rebase: actions.rebase,
                        rebaseInteractive: setRebaseBase,
                        revert: actions.revert,
                        reset: actions.reset,
                        createTag: (hash) => setTagsRequest({ hash }),
                        currentBranch: branches?.current ?? null,
                        operationActive: operation !== null || bisect !== null,
                        bisectBad,
                        bisectPick: setBisectBad,
                        bisectStart: (bad, good) => {
                          setBisectBad(null)
                          actions.bisectStart(bad, good)
                        }
                      }
                    : undefined
                }
              />
            </div>
          ) : null}
          {showFile && file && linkedPath ? (
            <div className={cn('flex min-h-0 flex-1 flex-col', pageSlide)}>
              <FileTab
                // A new file starts on History again.
                key={`${file.path}:${file.rev}`}
                repoPath={linkedPath}
                file={file}
                onOpenCommit={(hash) => {
                  setFileShown(false)
                  commands.reveal(hash)
                }}
                onClose={closeFile}
              />
            </div>
          ) : null}
          {tab === 'pulls' && !showFile && account ? (
            <div key={tab} className={pageSlide}>
              <ChangeRequestsTab
                repoKey={repo.key}
                host={account.type}
                webUrl={repo.webUrl}
                defaultBranch={repo.defaultBranch}
                linkedPath={linkedPath}
                branches={branches}
                active={tab === 'pulls'}
              />
            </div>
          ) : null}
          {!showFile && (tab === 'overview' || tab === 'info') ? (
            // Keyed on the tab so each switch replays the arrival.
            <div key={tab} className={cn('flex flex-col gap-3', pageSlide)}>
              {tab === 'overview' ? (
                <OverviewTab
                  repo={repo}
                  account={account}
                  summary={summary}
                  loading={loading}
                  linkedPath={linkedPath}
                  narrow={narrow}
                  local={isLocal}
                />
              ) : (
                <InfoTab
                  repo={repo}
                  account={account}
                  summary={summary}
                  linkedPath={linkedPath}
                  local={local}
                />
              )}
            </div>
          ) : null}
        </div>
      </div>
      {terminalSeen && linkedPath ? (
        <TerminalPanel
          path={linkedPath}
          visible={terminalOpen}
          onClose={() => setTerminalOpen(false)}
        />
      ) : null}
      {detailsSlot && linkedPath
        ? createPortal(
            <RepoDetails
              path={linkedPath}
              paneNumber={paneNumber}
              split={split}
              repoName={repo.name}
              branch={currentBranch}
              stashes={stashes}
              reloadToken={actions.reloadToken + actions.watchToken}
              onRevealCommit={commands.reveal}
              onOpenDialog={openDialog}
              onOpenWorktree={(folder) => void openWorktree(linkedPath, folder)}
              onRun={(failure, work) => void runDetail(failure, work)}
            />,
            detailsSlot
          )
        : null}
      {stashOpen && linkedPath ? (
        <StashDialog
          path={linkedPath}
          stashes={stashes}
          onChanged={actions.refresh}
          onClose={() => setStashOpen(false)}
        />
      ) : null}
      {rebaseBase && linkedPath ? (
        <RebaseDialog
          path={linkedPath}
          base={rebaseBase}
          onChanged={actions.refresh}
          onClose={() => setRebaseBase(null)}
        />
      ) : null}
      {branchesOpen && linkedPath ? (
        <BranchesDialog
          path={linkedPath}
          onChanged={actions.refresh}
          onClose={() => setBranchesOpen(false)}
        />
      ) : null}
      {tagsRequest && linkedPath ? (
        <TagsDialog
          path={linkedPath}
          startHash={tagsRequest.hash}
          onChanged={actions.refresh}
          onClose={() => setTagsRequest(null)}
        />
      ) : null}
      {remotesOpen && linkedPath ? (
        <RemotesDialog
          path={linkedPath}
          onChanged={actions.refresh}
          onClose={() => setRemotesOpen(false)}
        />
      ) : null}
      {worktreesOpen && linkedPath ? (
        <WorktreesDialog
          path={linkedPath}
          branches={branches}
          onChanged={() => {
            actions.refresh()
            onLinksChanged()
          }}
          onClose={() => setWorktreesOpen(false)}
        />
      ) : null}
      {conflictFile && linkedPath ? (
        <ConflictEditor
          path={linkedPath}
          file={conflictFile}
          reloadToken={actions.reloadToken + actions.watchToken}
          onChanged={actions.refresh}
          onClose={() => setConflictFile(null)}
        />
      ) : null}
      {nameRequest ? (
        <BranchNameDialog
          request={nameRequest}
          onCreate={actions.createBranch}
          onRename={actions.renameBranch}
          onClose={() => setNameRequest(null)}
        />
      ) : null}
    </Island>
  )
}
