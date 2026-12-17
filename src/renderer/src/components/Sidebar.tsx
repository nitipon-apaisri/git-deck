import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Account, Project, Repo } from '@shared/types'
import { timeAgo } from '../lib/format'
import { hostTileOf } from '../lib/presets'
import { LOCAL_ACCOUNT_ID, LOCAL_GROUP, isLocalRepo } from '../lib/localRepos'
import { remoteIdOf } from '../lib/projectForm'
import type { ProjectView } from '../lib/projectScope'
import {
  buildTree,
  flattenRows,
  worktreesKey,
  rowHeight,
  type AccountNode,
  type ListRow as Row
} from '../lib/sidebarTree'
import type { AccountRepos } from '../lib/workspaceReducer'
import { readCollapsed, toggleCollapsed } from '../state/collapsed'
import { usePanelSize } from '../state/panelSize'
import { readStored, writeStored } from '../state/storage'
import { PANEL_SIZES } from '../lib/panelSize'
import { ResizeHandle } from './ui/ResizeHandle'
import { clampRatio, DEFAULT_RATIO, DETAILS_RATIO_KEY, parseRatio } from '../lib/detailsSplit'
import { useNow } from '../state/useNow'
import { cn } from '../lib/cn'
import { BrandLogo } from './ui/BrandLogo'
import { RepoFilter } from './RepoFilter'
import { SidebarRail } from './SidebarRail'
import { RepoProjectMenu } from './projects/RepoProjectMenu'
import {
  Button,
  ErrorBanner,
  HostTile,
  Icon,
  IconButton,
  Island,
  Menu,
  Skeleton,
  Spinner,
  TreeRow
} from './ui'

/** Everything the sidebar needs to know about projects. */
export interface SidebarProjects {
  projects: Project[]
  /** The active project, or `null` for "All repositories". */
  scope: Project | null
  /** The project's repositories and unavailable keys. `null` without a project scope. */
  view: ProjectView | null
  overviewActive: boolean
  /** The last project change that failed, in words. */
  error: string | null
  onDismissError: () => void
  /** The project list could not be read from main. */
  loadError: string | null
  onRetryLoad: () => void
  onNewProject: (repoKeys?: string[]) => void
  /** Opens the project's form, where repositories are added. */
  onEditScope: () => void
  onOverview: () => void
  onToggleMember: (projectId: string, repoKey: string, member: boolean) => void
  onRemoveUnavailable: (repoKey: string) => void
}

interface SidebarProps {
  /** Collapsed to the icon rail. */
  rail: boolean
  onToggleRail: () => void
  /** Expands the sidebar and focuses the filter. */
  onSearch: () => void
  /** The first load of accounts and links is still running. */
  loading: boolean
  /** That first load failed. */
  loadError: string | null
  onRetryLoad: () => void
  accounts: Account[]
  byAccount: Record<string, AccountRepos>
  /** repo key -> local folder */
  links: Record<string, string>
  selectedKey: string | null
  /** repo key -> the pane (1 or 2) that shows it. Empty when split view is off. */
  paneMarks: Record<string, 1 | 2>
  /** A shown pane has a local folder: give the bottom of the sidebar to its details. */
  showDetails: boolean
  /** Hands each pane its place in the details panel. */
  onDetailsSlot: (pane: 0 | 1, el: HTMLElement | null) => void
  onSelect: (repoKey: string) => void
  onOpenInSplit: (repoKey: string) => void
  onConnect: () => void
  /** Folder picker: opens a local repository. */
  onOpenLocal: () => void
  onRemoveLocal: (repoKey: string) => void
  onRefresh: (accountId: string) => void
  onRefreshAll: () => void
  projects: SidebarProjects
}

/** Collapsing and expanding slides the panel's edge. */
const WIDTH_MOTION =
  'transition-[width] duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none'

export function Sidebar({
  rail,
  onToggleRail,
  onSearch,
  loading,
  loadError,
  onRetryLoad,
  accounts,
  byAccount,
  links,
  selectedKey,
  paneMarks,
  showDetails,
  onDetailsSlot,
  onSelect,
  onOpenInSplit,
  onConnect,
  onOpenLocal,
  onRemoveLocal,
  onRefresh,
  onRefreshAll,
  projects: proj
}: SidebarProps) {
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<{ repo: Repo; x: number; y: number } | null>(null)
  /** Where the footer's "Add" menu opens. */
  const [addAt, setAddAt] = useState<{ x: number; y: number } | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed)
  /** The repo list's share of the height, in percent, when the details panel shows. */
  const [ratio, setRatio] = useState(() => parseRatio(readStored(DETAILS_RATIO_KEY)))
  const [width, setWidth] = usePanelSize('sidebar')
  const [resizing, setResizing] = useState(false)
  // Stable refs: a new callback each render would hand the slot back and forth forever.
  const slotRefs = useMemo(
    () =>
      [
        (el: HTMLElement | null) => onDetailsSlot(0, el),
        (el: HTMLElement | null) => onDetailsSlot(1, el)
      ] as const,
    [onDetailsSlot]
  )
  const saveRatio = (value: number): void => {
    const next = clampRatio(value)
    setRatio(next)
    writeStored(DETAILS_RATIO_KEY, String(next))
  }
  const now = useNow()
  // The rail has no filter field, so it ignores the typed text and keeps it for later.
  const filter = rail ? '' : query
  const searching = filter.trim() !== ''

  const { scope, view } = proj
  const nodes = useMemo(() => {
    const repos = view
      ? view.reposByAccount
      : Object.fromEntries(Object.entries(byAccount).map(([id, a]) => [id, a.repos]))
    // Local repositories lead the list, in a project too when it holds some.
    const withLocal =
      (repos[LOCAL_ACCOUNT_ID]?.length ?? 0) > 0 ? [LOCAL_GROUP, ...accounts] : accounts
    const tree = buildTree(withLocal, repos, filter)
    // In a project, a host with none of its repositories would be an empty heading.
    return view ? tree.filter((node) => node.total > 0) : tree
  }, [accounts, byAccount, filter, view])
  // Keys the lists cannot show. A search only keeps the ones whose id matches.
  const unavailable = useMemo(
    () =>
      (view?.unavailable ?? []).filter(
        (key) => !searching || key.toLowerCase().includes(filter.trim().toLowerCase())
      ),
    [view, searching, filter]
  )
  const rows = useMemo(
    () => flattenRows(nodes, collapsed, searching, unavailable),
    [nodes, collapsed, searching, unavailable]
  )
  const scrollRef = useRef<HTMLElement>(null)
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => rowHeight(rows[i]),
    getItemKey: (i) => rows[i].key,
    overscan: 10
  })
  // Keep the selected repo visible. A collapsed group hides it: nothing to scroll to then.
  useEffect(() => {
    if (selectedKey === null) return
    const index = rows.findIndex((r) => r.kind === 'repo' && r.key === selectedKey)
    if (index >= 0) virtual.scrollToIndex(index, { align: 'auto' })
    // Only a selection change or expanding scrolls: not every row change (a search or a collapse).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, rail])

  function toggle(key: string): void {
    setCollapsed(toggleCollapsed(key))
  }

  const hosted = Object.entries(byAccount)
    .filter(([id]) => id !== LOCAL_ACCOUNT_ID)
    .map(([, a]) => a)
  const hasLocal = (byAccount[LOCAL_ACCOUNT_ID]?.repos.length ?? 0) > 0
  const anyLoading = hosted.some((a) => a.loading)
  const lastFetched = hosted.reduce<number | null>(
    (latest, a) =>
      a.fetchedAt !== null && (latest === null || a.fetchedAt > latest) ? a.fetchedAt : latest,
    null
  )

  const isEmpty = accounts.length === 0 && !hasLocal && !scope

  function openAddMenu(button: HTMLElement): void {
    const rect = button.getBoundingClientRect()
    // The button sits at the bottom, so the menu flips above this point.
    setAddAt({ x: rect.left, y: rect.top - 4 })
  }
  const addMenu = addAt ? (
    <Menu
      label="Add"
      at={addAt}
      entries={[
        {
          kind: 'item',
          id: 'connect',
          label: 'Connect account',
          leading: <Icon name="plug" size="sm" />,
          onSelect: onConnect
        },
        {
          kind: 'item',
          id: 'open',
          label: 'Open a local repository',
          leading: <Icon name="folder" size="sm" />,
          onSelect: onOpenLocal
        }
      ]}
      onClose={() => setAddAt(null)}
    />
  ) : null

  const projectMenu = menu ? (
    <RepoProjectMenu
      repo={menu.repo}
      at={{ x: menu.x, y: menu.y }}
      projects={proj.projects}
      scope={scope}
      onToggle={(projectId, member) => proj.onToggleMember(projectId, menu.repo.key, member)}
      onNewProject={() => proj.onNewProject([menu.repo.key])}
      onClose={() => setMenu(null)}
    />
  ) : null

  if (rail) {
    return (
      <Island
        as="aside"
        aria-label="Repositories"
        className={cn('w-(--rail-width) flex-none', WIDTH_MOTION)}
      >
        <SidebarRail
          ready={!loading && !loadError && !isEmpty}
          rows={rows}
          byAccount={byAccount}
          selectedKey={selectedKey}
          paneMarks={paneMarks}
          projects={proj}
          onSelect={onSelect}
          onToggle={toggle}
          onRefresh={onRefresh}
          onMenu={(repo, x, y) => setMenu({ repo, x, y })}
          onSearch={onSearch}
          onAdd={openAddMenu}
          onExpand={onToggleRail}
        />
        {projectMenu}
        {addMenu}
      </Island>
    )
  }

  const collapseButton = (
    <IconButton
      label="Collapse sidebar (Ctrl/Cmd+B)"
      icon="sidebar"
      className="size-7"
      onClick={onToggleRail}
    />
  )

  return (
    <>
      <Island
        as="aside"
        aria-label="Repositories"
        // The content keeps its full width while the panel opens, so text does not rewrap.
        className={cn(
          'w-(--sidebar-width) flex-none [&>div]:min-w-(--sidebar-width) [&>nav]:min-w-(--sidebar-width)',
          // The edge follows the pointer, so no easing during a drag.
          !resizing && WIDTH_MOTION
        )}
        style={{ '--sidebar-width': `${width}px` } as CSSProperties}
      >
        {/* Without the filter row, the collapse button still needs its place. */}
        {loading || loadError || isEmpty ? (
          <div className="flex justify-end px-2.5 pt-2.5">{collapseButton}</div>
        ) : null}
        {loading ? (
          <SidebarSkeleton />
        ) : loadError ? (
          <div className="p-3">
            <ErrorBanner onRetry={onRetryLoad}>
              Could not load your accounts: {loadError}
            </ErrorBanner>
          </div>
        ) : isEmpty ? (
          <div className="flex flex-1 flex-col items-stretch gap-2 p-4">
            <h2 className="m-0 text-[15px] leading-5.5 font-semibold">No repositories</h2>
            <p className="m-0 mb-2 text-muted-foreground">
              Open a local repository, or add an account in Settings.
            </p>
            <Button
              variant="primary"
              icon="folder"
              className="w-full justify-center"
              onClick={onOpenLocal}
            >
              Open a repository
            </Button>
            <Button className="w-full justify-center" onClick={onConnect}>
              Connect to
              <BrandLogo brand="gitlab" />
              GitLab
              <span aria-hidden="true">/</span>
              <BrandLogo brand="github" />
              GitHub
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 px-2.5 pt-2.5 pb-2">
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <RepoFilter value={query} onChange={setQuery} scoped={scope !== null} />
                </div>
                {collapseButton}
              </div>
              {proj.loadError ? (
                <ErrorBanner onRetry={proj.onRetryLoad}>
                  Could not load your projects: {proj.loadError}
                </ErrorBanner>
              ) : null}
              {proj.error ? (
                <ErrorBanner onDismiss={proj.onDismissError}>{proj.error}</ErrorBanner>
              ) : null}
              {scope ? (
                <button
                  type="button"
                  className="flex h-7.5 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2.5 text-left text-foreground transition-[background-color,color] duration-(--motion-fast) ease-out hover:bg-accent aria-pressed:bg-(--selection) aria-pressed:font-medium"
                  aria-pressed={proj.overviewActive}
                  onClick={proj.onOverview}
                >
                  <Icon name="layers" size="sm" />
                  Project overview
                </button>
              ) : null}
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              <nav
                ref={scrollRef}
                className="min-h-0 overflow-y-auto pb-2"
                style={{ flex: `${showDetails ? ratio : 100} 1 0` }}
                aria-label="Accounts and repositories"
              >
                <div className="relative w-full" style={{ height: virtual.getTotalSize() }}>
                  {virtual.getVirtualItems().map((item) => (
                    <div
                      key={item.key}
                      className="absolute top-0 left-0 w-full"
                      style={{ height: item.size, transform: `translateY(${item.start}px)` }}
                    >
                      <SidebarRow
                        row={rows[item.index]}
                        searching={searching}
                        byAccount={byAccount}
                        links={links}
                        selectedKey={selectedKey}
                        paneMarks={paneMarks}
                        onSelect={onSelect}
                        onOpenInSplit={onOpenInSplit}
                        onToggle={toggle}
                        onRefresh={onRefresh}
                        onMenu={(repo, x, y) => setMenu({ repo, x, y })}
                        onRemoveLocal={onRemoveLocal}
                        onRemoveUnavailable={proj.onRemoveUnavailable}
                      />
                    </div>
                  ))}
                </div>
                {scope && !searching && scope.repoKeys.length === 0 ? (
                  <p className="m-0 px-4 py-3 text-muted-foreground">
                    This project has no repositories yet.
                  </p>
                ) : null}
                {searching && nodes.length === 0 && unavailable.length === 0 ? (
                  <p className="m-0 px-4 py-3 text-muted-foreground">
                    No repositories match “{query.trim()}”{scope ? ' in this project' : ''}.
                  </p>
                ) : null}
              </nav>
              <div className={showDetails ? 'contents' : 'hidden'}>
                <DetailsGrip ratio={ratio} onChange={saveRatio} />
                <section
                  aria-label="Repository details"
                  className="min-h-0 overflow-y-auto pb-2"
                  style={{ flex: `${100 - ratio} 1 0` }}
                >
                  <div ref={slotRefs[0]} />
                  <div ref={slotRefs[1]} />
                </section>
              </div>
            </div>
          </>
        )}
        {loading || loadError || isEmpty ? null : (
          <div className="mt-auto flex border-t border-border px-1 py-2">
            <IconButton
              label={scope ? 'Add repositories' : 'Add'}
              icon="plus"
              aria-haspopup={scope ? undefined : 'menu'}
              onClick={(e) => (scope ? proj.onEditScope() : openAddMenu(e.currentTarget))}
            />
            {accounts.length > 0 ? (
              <IconButton
                className="ml-auto"
                label={
                  anyLoading
                    ? 'Updating…'
                    : lastFetched !== null
                      ? `Refresh all (updated ${timeAgo(lastFetched, now)})`
                      : 'Refresh all'
                }
                icon="refresh"
                activity={anyLoading ? 'busy' : undefined}
                onClick={onRefreshAll}
              />
            ) : null}
          </div>
        )}
        {projectMenu}
        {addMenu}
      </Island>
      {/* Sits in the gap beside the panel, which clips its own content. */}
      <ResizeHandle
        edge="right"
        label="Resize sidebar"
        className="relative z-10 -mx-1.5 w-1.5 flex-none"
        min={PANEL_SIZES.sidebar.min}
        max={PANEL_SIZES.sidebar.max}
        value={width}
        onChange={setWidth}
        onReset={() => setWidth(PANEL_SIZES.sidebar.initial)}
        onDragging={setResizing}
      />
    </>
  )
}

interface SidebarRowProps {
  row: Row
  searching: boolean
  byAccount: Record<string, AccountRepos>
  links: Record<string, string>
  selectedKey: string | null
  paneMarks: Record<string, 1 | 2>
  onSelect: (repoKey: string) => void
  onOpenInSplit: (repoKey: string) => void
  onToggle: (key: string) => void
  onRefresh: (accountId: string) => void
  onMenu: (repo: Repo, x: number, y: number) => void
  onRemoveLocal: (repoKey: string) => void
  onRemoveUnavailable: (repoKey: string) => void
}

function SidebarRow({
  row,
  searching,
  byAccount,
  links,
  selectedKey,
  paneMarks,
  onSelect,
  onOpenInSplit,
  onToggle,
  onRefresh,
  onMenu,
  onRemoveLocal,
  onRemoveUnavailable
}: SidebarRowProps) {
  if (row.kind === 'unavailable-header') {
    return (
      <button
        type="button"
        className="flex h-full w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 pt-2.5 text-left text-[12px] font-medium text-warning"
        aria-expanded={row.expanded}
        onClick={() => onToggle(row.key)}
      >
        <Chevron open={row.expanded} />
        Unavailable ({row.count})
      </button>
    )
  }
  if (row.kind === 'unavailable') {
    return (
      <TreeRow
        level="repo"
        onClick={() => undefined}
        title="No loaded repository list has this one: access lost or account removed"
        leading={<Icon name="repo" size="sm" />}
        trailing={
          <IconButton
            label={`Remove ${remoteIdOf(row.repoKey)} from project`}
            icon="x"
            className="size-6"
            onClick={() => onRemoveUnavailable(row.repoKey)}
          />
        }
      >
        <span className="text-muted-foreground">{remoteIdOf(row.repoKey)}</span>
      </TreeRow>
    )
  }
  if (row.kind === 'host') {
    const { account } = row.node
    return (
      <HostRow
        node={row.node}
        expanded={row.expanded}
        searching={searching}
        state={byAccount[account.id]}
        onToggle={() => onToggle(row.key)}
        onRefresh={() => onRefresh(account.id)}
      />
    )
  }
  if (row.kind === 'namespace') {
    return (
      <TreeRow
        level="namespace"
        expanded={row.expanded}
        onClick={() => onToggle(row.key)}
        leading={<Chevron open={row.expanded} />}
      >
        {row.node.name}
      </TreeRow>
    )
  }
  const { repo } = row
  const mark = paneMarks[repo.key]
  const local = isLocalRepo(repo)
  return (
    <TreeRow
      level={row.nested ? 'repo-nested' : row.flat ? 'repo-flat' : 'repo'}
      selected={repo.key === selectedKey}
      onClick={() => onSelect(repo.key)}
      leading={<Icon name={local ? 'folder' : 'repo'} size="sm" />}
      title={repo.fullName}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(repo, e.clientX, e.clientY)
      }}
      action={
        <>
          {local ? (
            <IconButton
              label={`Remove ${repo.name} from the list`}
              icon="x"
              className="size-6"
              onClick={() => onRemoveLocal(repo.key)}
            />
          ) : null}
          <IconButton
            label={`Project options for ${repo.name}`}
            icon="more"
            className="size-6"
            aria-haspopup="menu"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              onMenu(repo, rect.left, rect.bottom + 4)
            }}
          />
          <IconButton
            label={`Open ${repo.name} in split view`}
            icon="columns"
            className="size-6"
            onClick={() => onOpenInSplit(repo.key)}
          />
        </>
      }
      trailing={
        <>
          {row.children > 0 ? (
            <IconButton
              label={`${row.childrenOpen ? 'Hide' : 'Show'} worktrees of ${repo.name}`}
              icon={row.childrenOpen ? 'chevron-down' : 'chevron-right'}
              className="size-6"
              aria-expanded={row.childrenOpen}
              onClick={() => onToggle(worktreesKey(repo.key))}
            />
          ) : null}
          {mark ? (
            <span
              className="grid size-4 place-items-center rounded-xs bg-primary text-[11px] leading-none font-semibold text-primary-foreground"
              role="img"
              aria-label={`Shown in pane ${mark}`}
              title={`Shown in pane ${mark}`}
            >
              {mark}
            </span>
          ) : null}
          {repo.archived ? (
            <span className="rounded-xs border border-border px-1.5 text-[11px] leading-4 text-muted-foreground">
              archived
            </span>
          ) : null}
          {repo.fork ? (
            <span className="rounded-xs border border-border px-1.5 text-[11px] leading-4 text-muted-foreground">
              fork
            </span>
          ) : null}
          {!local && repo.visibility === 'private' ? (
            <Icon name="lock" size="sm" label="Private" />
          ) : null}
          {!local && links[repo.key] ? (
            <span
              className="size-1.75 rounded-full bg-success"
              role="img"
              aria-label="Cloned locally"
              title="Cloned locally"
            />
          ) : null}
        </>
      }
    >
      {repo.name}
    </TreeRow>
  )
}

interface HostRowProps {
  node: AccountNode
  expanded: boolean
  searching: boolean
  state: AccountRepos | undefined
  onToggle: () => void
  onRefresh: () => void
}

function HostRow({ node, expanded, searching, state, onToggle, onRefresh }: HostRowProps) {
  const { account } = node
  if (account.id === LOCAL_ACCOUNT_ID) {
    return (
      <TreeRow
        level="host"
        expanded={expanded}
        onClick={onToggle}
        leading={
          <>
            <Chevron open={expanded} />
            <span className="grid size-5 flex-none place-items-center rounded-sm bg-secondary">
              <Icon name="folder" />
            </span>
          </>
        }
        trailing={<span>{searching ? node.matched : node.total}</span>}
      >
        {account.label}{' '}
        <span className="text-[12px] font-normal text-muted-foreground">{account.host}</span>
      </TreeRow>
    )
  }
  const { tile, host } = hostTileOf(account.type, account.baseUrl)
  const known = state !== undefined && (state.fetchedAt !== null || state.repos.length > 0)
  const count = searching ? node.matched : node.total
  return (
    <TreeRow
      level="host"
      expanded={expanded}
      onClick={onToggle}
      leading={
        <>
          <Chevron open={expanded} />
          <HostTile tile={tile} host={host} brand={account.type} />
        </>
      }
      action={
        <IconButton
          label={`Reload repositories of ${account.label}`}
          icon="refresh"
          className="size-6"
          disabled={state?.loading}
          onClick={onRefresh}
        />
      }
      trailing={
        <>
          {state?.loading ? <Spinner label={`Loading ${account.label}`} /> : null}
          {state?.error ? (
            <IconButton
              label={`Could not load repositories: ${state.error} Retry`}
              icon="alert"
              className="size-6 text-warning"
              onClick={onRefresh}
            />
          ) : null}
          {known ? <span>{count}</span> : null}
        </>
      }
    >
      {account.label}{' '}
      <span className="text-[12px] font-normal text-muted-foreground">{account.host}</span>
    </TreeRow>
  )
}

/** What the list looks like before the accounts have loaded: three hosts, a few repos each. */
function SidebarSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-2.5" aria-busy="true">
      <Skeleton height={36} label="Loading repositories" />
      <Skeleton height={32} />
      {[0, 1, 2].map((host) => (
        <div key={host} className="flex flex-col gap-2.5">
          <Skeleton width="55%" />
          {[0, 1, 2].map((repo) => (
            <Skeleton key={repo} width={`${80 - repo * 12}%`} className="ml-6" />
          ))}
        </div>
      ))}
    </div>
  )
}

/** The line between the repo list and the details panel. Drag, arrow keys, double-click resets. */
function DetailsGrip({ ratio, onChange }: { ratio: number; onChange: (value: number) => void }) {
  function startDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    const box = event.currentTarget.parentElement?.parentElement?.getBoundingClientRect()
    if (!box || box.height === 0) return
    const move = (e: PointerEvent): void => onChange(((e.clientY - box.top) / box.height) * 100)
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize repository details"
      aria-valuenow={ratio}
      aria-valuemin={30}
      aria-valuemax={85}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className="group/grip flex h-2.25 flex-none cursor-row-resize touch-none items-center px-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring)"
      onPointerDown={startDrag}
      onDoubleClick={() => onChange(DEFAULT_RATIO)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowUp' ? -5 : e.key === 'ArrowDown' ? 5 : 0
        if (step !== 0) onChange(ratio + step)
        else if (e.key === 'Home' || e.key === 'Enter') onChange(DEFAULT_RATIO)
        else return
        e.preventDefault()
      }}
    >
      <span className="h-px flex-1 bg-border group-hover/grip:h-0.5 group-hover/grip:bg-(--border-strong) group-focus-visible/grip:h-0.5 group-focus-visible/grip:bg-(--border-strong)" />
    </div>
  )
}

/** One chevron that turns, so a group opening or closing eases instead of swapping icons. */
function Chevron({ open }: { open: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex transition-transform duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none',
        open && 'rotate-90'
      )}
    >
      <Icon name="chevron-right" size="sm" />
    </span>
  )
}
