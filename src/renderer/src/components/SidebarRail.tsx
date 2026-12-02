import { useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { Repo } from '@shared/types'
import { hostTileOf } from '../lib/presets'
import { LOCAL_ACCOUNT_ID } from '../lib/localRepos'
import type { ListRow } from '../lib/sidebarTree'
import type { AccountRepos } from '../lib/workspaceReducer'
import { cn } from '../lib/cn'
import type { SidebarProjects } from './Sidebar'
import { Avatar, HostTile, Icon, IconButton } from './ui'

/** Height of one rail row in px. */
const ROW = 36

type RailRow = Extract<ListRow, { kind: 'host' | 'repo' }>

interface SidebarRailProps {
  /** False while accounts load, fail or are empty: only the expand button shows. */
  ready: boolean
  rows: ListRow[]
  byAccount: Record<string, AccountRepos>
  selectedKey: string | null
  paneMarks: Record<string, 1 | 2>
  projects: SidebarProjects
  onSelect: (repoKey: string) => void
  onToggle: (key: string) => void
  onRefresh: (accountId: string) => void
  onMenu: (repo: Repo, x: number, y: number) => void
  onSearch: () => void
  onConnect: () => void
  onOpenLocal: () => void
  onExpand: () => void
}

/** The collapsed sidebar: host logos and repository initials, with no labels. */
export function SidebarRail({
  ready,
  rows,
  byAccount,
  selectedKey,
  paneMarks,
  projects,
  onSelect,
  onToggle,
  onRefresh,
  onMenu,
  onSearch,
  onConnect,
  onOpenLocal,
  onExpand
}: SidebarRailProps) {
  // Namespace labels have no icon, and unavailable keys need their text: full sidebar only.
  const shown = ready
    ? rows.filter((r): r is RailRow => r.kind === 'host' || r.kind === 'repo')
    : []
  const scrollRef = useRef<HTMLElement>(null)
  const virtual = useVirtualizer({
    count: shown.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    getItemKey: (i) => shown[i].key,
    // Opens at the selected repository.
    initialOffset: () =>
      Math.max(0, shown.findIndex((r) => r.kind === 'repo' && r.key === selectedKey) - 3) * ROW,
    overscan: 10
  })
  const error = projects.error ?? projects.loadError
  // Set only just after a group is toggled: rows also mount on scroll, which must not animate.
  const [motion, setMotion] = useState<{ opened: string | null } | null>(null)
  useEffect(() => {
    if (!motion) return
    const timer = window.setTimeout(() => setMotion(null), 260)
    return () => window.clearTimeout(timer)
  }, [motion])

  return (
    <div className="flex min-h-0 w-(--rail-width) flex-1 animate-rise flex-col items-center gap-1 py-2 motion-reduce:animate-none">
      {ready ? (
        <>
          <IconButton label="Filter repositories (Ctrl/Cmd+K)" icon="search" onClick={onSearch} />
          {projects.scope ? (
            <IconButton
              label="Project overview"
              icon="layers"
              active={projects.overviewActive}
              aria-pressed={projects.overviewActive}
              onClick={projects.onOverview}
            />
          ) : null}
          {/* The message needs the width: the button opens the sidebar that shows it. */}
          {error ? (
            <IconButton label={error} icon="alert" className="text-warning" onClick={onExpand} />
          ) : null}
        </>
      ) : null}
      <nav
        ref={scrollRef}
        className="min-h-0 w-full flex-1 overflow-y-auto [scrollbar-width:none]"
        aria-label="Accounts and repositories"
      >
        <div className="relative w-full" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((item) => {
            const row = shown[item.index]
            return (
              <div
                key={item.key}
                className={cn(
                  'absolute top-0 left-0 grid w-full place-items-center',
                  motion &&
                    'transition-transform duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none'
                )}
                style={{ height: item.size, transform: `translateY(${item.start}px)` }}
              >
                {row.kind === 'host' ? (
                  <RailHost
                    row={row}
                    error={byAccount[row.node.account.id]?.error ?? null}
                    onToggle={() => {
                      setMotion({ opened: row.expanded ? null : row.key })
                      onToggle(row.key)
                    }}
                    onRetry={() => onRefresh(row.node.account.id)}
                  />
                ) : (
                  <span
                    className={cn(
                      motion?.opened === row.repo.accountId &&
                        'animate-rise motion-reduce:animate-none'
                    )}
                  >
                    <RailRepo
                      repo={row.repo}
                      selected={row.repo.key === selectedKey}
                      mark={paneMarks[row.repo.key]}
                      onSelect={() => onSelect(row.repo.key)}
                      onMenu={(x, y) => onMenu(row.repo, x, y)}
                    />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </nav>
      {ready && projects.scope ? (
        <IconButton label="Add repositories" icon="plus" onClick={projects.onEditScope} />
      ) : null}
      {ready && !projects.scope ? (
        <>
          <IconButton label="Connect account" icon="plus" onClick={onConnect} />
          <IconButton label="Open a local repository" icon="folder" onClick={onOpenLocal} />
        </>
      ) : null}
      <IconButton label="Expand sidebar (Ctrl/Cmd+B)" icon="sidebar" onClick={onExpand} />
    </div>
  )
}

interface RailHostProps {
  row: Extract<ListRow, { kind: 'host' }>
  error: string | null
  onToggle: () => void
  onRetry: () => void
}

function RailHost({ row, error, onToggle, onRetry }: RailHostProps) {
  const { account } = row.node
  const name = `${account.label} ${account.host}`
  const hosted = account.id === LOCAL_ACCOUNT_ID ? null : hostTileOf(account.type, account.baseUrl)
  return (
    <span className="relative">
      <button
        type="button"
        className={cn(
          'grid size-8 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-foreground hover:bg-accent',
          !row.expanded && 'opacity-50'
        )}
        aria-label={name}
        aria-expanded={row.expanded}
        title={name}
        onClick={onToggle}
      >
        {hosted ? (
          <HostTile tile={hosted.tile} host={hosted.host} brand={account.type} size={24} />
        ) : (
          <span className="grid size-6 place-items-center rounded-sm bg-secondary">
            <Icon name="folder" />
          </span>
        )}
      </button>
      {error ? (
        <IconButton
          label={`Could not load repositories: ${error} Retry`}
          icon="alert"
          className="absolute -right-1 -bottom-1 size-5 bg-card text-warning"
          onClick={onRetry}
        />
      ) : null}
    </span>
  )
}

interface RailRepoProps {
  repo: Repo
  selected: boolean
  mark: 1 | 2 | undefined
  onSelect: () => void
  onMenu: (x: number, y: number) => void
}

function RailRepo({ repo, selected, mark, onSelect, onMenu }: RailRepoProps) {
  const name = mark ? `${repo.fullName}, shown in pane ${mark}` : repo.fullName
  return (
    <button
      type="button"
      className={cn(
        'relative grid size-8 cursor-pointer place-items-center rounded-md border-0 p-0',
        selected ? 'bg-(--selection)' : 'bg-transparent hover:bg-accent'
      )}
      aria-label={name}
      aria-current={selected ? 'true' : undefined}
      title={name}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu(e.clientX, e.clientY)
      }}
    >
      <Avatar name={repo.name} size={24} />
      {mark ? (
        <span
          className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-xs bg-primary text-[10px] leading-none font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          {mark}
        </span>
      ) : null}
    </button>
  )
}
