import { useEffect, useState } from 'react'
import { useHiddenRefs } from '../../state/hiddenRefs'
import { cn } from '@/lib/cn'
import type { BranchList, LocalBranch, Repo } from '@shared/types'
import {
  refActions,
  remoteGroups,
  remoteOnly,
  remoteState,
  syncState,
  trackingText,
  type RefAction
} from '../../lib/branchView'
import { refMenuEntries } from '../../lib/refMenu'
import {
  activityDone,
  activityFailed,
  activityLabel,
  activityWaitTitle,
  buttonActivity,
  type ActivityKind
} from '../../lib/operationView'
import type { LocalActions as Actions } from '../../state/useLocalActions'
import { Button, Icon, IconButton, Menu, type IconName, type MenuEntry } from '../ui'

interface LocalActionsProps {
  repo: Repo
  linkedPath: string | undefined
  actions: Actions
  /** `null` until the folder has been read. */
  branches: BranchList | null
  onNewBranch: () => void
  onRenameBranch: (from: string) => void
  /** A merge, cherry-pick, revert or rebase is waiting, so no second one starts. */
  operationActive: boolean
  stashCount: number
  onStash: () => void
  /** Opens the repository on its host; omitted for a local-only repo. */
  onOpenWeb?: () => void
  onTags: () => void
  onBranches: () => void
  onRemotes: () => void
  onWorktrees: () => void
  terminalOpen: boolean
  onToggleTerminal: () => void
  /** A narrow pane: the sync button shows only its count. */
  compact?: boolean
  /** When the summary was last read, for the sync button's tooltip. */
  updated?: string
}

type OpenMenu = { id: 'branch' | 'sync' | 'more'; x: number; y: number }
type BranchRef = { kind: 'branch' | 'remote'; name: string; current: boolean }

/** Buttons inside the joined Fetch / Pull / Push strip: the strip draws the fill. */
const SEGMENT = 'h-full rounded-none bg-transparent pr-1.5 pl-3'
const DIVIDER = 'border-l border-card'
const SEGMENT_CARET = 'h-full w-7 rounded-none bg-transparent'

/** Which edges of a sideways-scrolling element have more content hidden past them. */
function useScrollFade(el: HTMLElement | null): { start: boolean; end: boolean } {
  const [fade, setFade] = useState({ start: false, end: false })
  useEffect(() => {
    if (!el) return
    const update = (): void => {
      const start = el.scrollLeft > 1
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setFade((f) => (f.start === start && f.end === end ? f : { start, end }))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      el.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [el])
  return fade
}

/** Clone, link, open, fetch, branch, pull, push and unlink for one repository. */
export function LocalActions({
  repo,
  linkedPath,
  actions,
  branches,
  onNewBranch,
  onRenameBranch,
  operationActive,
  stashCount,
  onStash,
  onOpenWeb,
  onTags,
  onBranches,
  onRemotes,
  onWorktrees,
  terminalOpen,
  onToggleTerminal,
  compact = false,
  updated
}: LocalActionsProps) {
  const { busy } = actions
  const hidden = useHiddenRefs(linkedPath ?? null)
  const working = busy !== null
  // A disabled button says what it waits for instead of going silent.
  const waitTitle = busy ? activityWaitTitle(busy) : undefined
  const outcome = actions.outcome
  const activity = (owns: readonly ActivityKind[]) => buttonActivity(owns, busy, outcome)
  // The tooltip of a button that runs a write: git's line while it runs, then how it ended.
  function titleFor(owns: readonly ActivityKind[], base?: string): string | undefined {
    const a = activity(owns)
    if (a === 'busy' && busy) return actions.progress?.line ?? activityLabel(busy)
    if (a === 'success' && outcome) return activityDone(outcome.kind)
    if (a === 'error' && outcome) return activityFailed(outcome.kind)
    return waitTitle ?? base
  }
  // One live region for the screen reader: the label once, not every output line.
  const status = busy
    ? activityLabel(busy)
    : outcome
      ? outcome.status === 'success'
        ? activityDone(outcome.kind)
        : activityFailed(outcome.kind)
      : ''
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const fade = useScrollFade(row)

  if (linkedPath) {
    const state = remoteState(branches)
    const current = branches?.local.find((b) => b.current) ?? null
    const branchName = branches
      ? (branches.current ?? (branches.detached ? 'Detached HEAD' : 'No commits'))
      : 'Branches'

    function open(id: OpenMenu['id'], el: HTMLElement): void {
      const rect = el.getBoundingClientRect()
      setMenu({ id, x: rect.left, y: rect.bottom + 4 })
    }

    function entriesFor(id: OpenMenu['id']): MenuEntry[] {
      if (id === 'sync') {
        return [
          {
            kind: 'item',
            id: 'ff',
            label: 'Pull (fast-forward only)',
            disabled: !state.pull.enabled,
            onSelect: () => actions.pull('ff-only')
          },
          {
            kind: 'item',
            id: 'merge',
            label: 'Pull and merge',
            trailing: 'creates a merge commit',
            disabled: !state.pull.enabled,
            onSelect: () => actions.pull('merge')
          },
          {
            kind: 'item',
            id: 'push',
            label: state.push.label,
            disabled: !state.push.enabled,
            onSelect: () => actions.push(false)
          },
          { kind: 'item', id: 'fetch', label: 'Fetch', onSelect: actions.fetch },
          { kind: 'separator', id: 's-force' },
          {
            kind: 'item',
            id: 'force',
            label: 'Force push (with lease)…',
            danger: true,
            disabled: !state.force,
            onSelect: () => actions.push(true)
          }
        ]
      }
      if (id === 'more') {
        const list: MenuEntry[] = [
          {
            kind: 'item',
            id: 'stash',
            label: 'Stash',
            leading: <Icon name="layers" size="sm" />,
            trailing: stashCount > 0 ? String(stashCount) : undefined,
            onSelect: onStash
          },
          {
            kind: 'item',
            id: 'folder',
            label: 'Open folder',
            leading: <Icon name="folder" size="sm" />,
            disabled: working,
            onSelect: actions.openFolder
          },
          ...(onOpenWeb && repo.accountId !== 'local'
            ? [
                {
                  kind: 'item' as const,
                  id: 'web',
                  label: 'Open on host',
                  leading: <Icon name="globe" size="sm" />,
                  onSelect: onOpenWeb
                }
              ]
            : []),
          { kind: 'separator', id: 's-open' },
          {
            kind: 'item',
            id: 'tags',
            label: 'Tags',
            leading: <Icon name="tag" size="sm" />,
            onSelect: onTags
          },
          {
            kind: 'item',
            id: 'remotes',
            label: 'Remotes',
            leading: <Icon name="globe" size="sm" />,
            onSelect: onRemotes
          },
          {
            kind: 'item',
            id: 'worktrees',
            label: 'Worktrees',
            leading: <Icon name="folder" size="sm" />,
            onSelect: onWorktrees
          }
        ]
        if (hidden.all.length > 0) {
          list.push({
            kind: 'item',
            id: 'show-hidden',
            label: `${hidden.showHidden ? 'Hide' : 'Show'} hidden (${hidden.all.length})`,
            leading: <Icon name={hidden.showHidden ? 'eye' : 'eye-off'} size="sm" />,
            keepOpen: true,
            onSelect: () => hidden.setShowHidden(!hidden.showHidden)
          })
        }
        if (repo.accountId !== 'local') {
          list.push(
            { kind: 'separator', id: 's-unlink' },
            {
              kind: 'item',
              id: 'unlink',
              label: 'Unlink folder',
              leading: <Icon name="link" size="sm" />,
              trailing: 'nothing is deleted',
              danger: true,
              disabled: working,
              onSelect: actions.unlink
            }
          )
        }
        return list
      }
      const list: MenuEntry[] = []
      // A click checks the branch out; its other actions open from the hover `⋯` or the Right arrow.
      const row = (b: LocalBranch, id: string): MenuEntry => ({
        kind: 'submenu',
        id,
        label: b.name,
        leading: (
          <span
            className="grid w-3.5 flex-none place-items-center text-(--accent-text)"
            aria-hidden="true"
          >
            {b.current ? <Icon name="check" size="sm" /> : null}
          </span>
        ),
        trailing: trackingText(b) || undefined,
        current: b.current,
        onSelect: b.current ? () => {} : () => actions.checkout({ kind: 'branch', name: b.name }),
        entries: refEntries({ kind: 'branch', name: b.name, current: b.current })
      })
      const locals = branches?.local ?? []
      const recent = (branches?.recent ?? [])
        .map((name) => locals.find((b) => b.name === name))
        .filter((b): b is LocalBranch => !!b)
      if (current) list.push(row(current, `l:${current.name}`))
      if (recent.length > 0) {
        list.push({ kind: 'heading', id: 'h-recent', label: 'Recent' })
        for (const b of recent) list.push(row(b, `recent:${b.name}`))
      }
      list.push({ kind: 'heading', id: 'h-local', label: 'Local' })
      for (const b of locals) {
        if (!b.current && !recent.includes(b)) list.push(row(b, `l:${b.name}`))
      }
      // Only remote branches with no local twin: the rest are already above.
      const only = new Set(branches ? remoteOnly(branches) : [])
      for (const group of branches ? remoteGroups(branches) : []) {
        const names = group.names.filter((n) => only.has(n))
        if (names.length === 0) continue
        list.push({
          kind: 'heading',
          id: `h-remote:${group.remote}`,
          label: `Remote (${group.remote})`
        })
        for (const name of names) {
          list.push({
            kind: 'submenu',
            id: `r:${name}`,
            label: name.slice(group.remote.length + 1),
            onSelect: () => actions.checkout({ kind: 'remote', name }),
            entries: refEntries({ kind: 'remote', name, current: false })
          })
        }
      }
      return list
    }

    // Kept at the bottom of the branch menu while its list scrolls.
    function pinnedFor(id: OpenMenu['id']): MenuEntry[] {
      if (id !== 'branch') return []
      const list: MenuEntry[] = [
        { kind: 'item', id: 'new', label: 'New branch…', onSelect: onNewBranch },
        { kind: 'item', id: 'manage', label: 'Manage branches…', onSelect: onBranches }
      ]
      return list
    }

    function runRefAction(action: RefAction): void {
      switch (action.type) {
        case 'checkout-branch':
          return actions.checkout({ kind: 'branch', name: action.name })
        case 'checkout-remote':
          return actions.checkout({ kind: 'remote', name: action.name })
        case 'rename-branch':
          return onRenameBranch(action.name)
        case 'delete-branch':
          return actions.deleteBranch(action.name)
        case 'delete-remote-branch':
          return actions.deleteRemoteBranch(action.name)
        case 'push-branch':
          return actions.pushBranch(action.name)
        case 'fast-forward-branch':
          return actions.fastForwardBranch(action.name)
        case 'merge':
          return actions.merge(action.branch, action.mode)
        case 'rebase':
          return actions.rebase(action.onto)
        case 'copy':
          void navigator.clipboard?.writeText(action.text).catch(() => {})
      }
    }

    function refEntries(ref: BranchRef): MenuEntry[] {
      // No commit under the pointer here, so only the branch's own actions.
      const items = refActions(ref, null, {
        currentBranch: current?.name ?? null,
        isMerge: false,
        operationActive
      })
      return refMenuEntries(items, current?.name ?? null, working, runRefAction)
    }

    const sync = syncState(state)
    const syncEnabled =
      sync.kind === 'pull' ? state.pull.enabled : sync.kind === 'push' ? state.push.enabled : true
    const syncRun = {
      pull: () => actions.pull('ff-only'),
      push: () => actions.push(false),
      fetch: actions.fetch
    }[sync.kind]
    const syncTitle = [
      titleFor(
        [sync.kind],
        sync.kind === 'fetch' ? 'Fetch' : (sync.kind === 'pull' ? state.pull : state.push).title
      ),
      updated
    ]
      .filter(Boolean)
      .join(' · ')

    return (
      <div
        ref={setRow}
        className="scroll-hidden scroll-fade flex min-w-0 flex-1 items-center gap-2 overflow-x-auto *:shrink-0"
        data-fade-start={fade.start || undefined}
        data-fade-end={fade.end || undefined}
      >
        <Button
          icon="git-branch"
          activity={activity(['branch'])}
          disabled={working || !branches}
          className="max-w-55 min-w-0"
          title={titleFor(
            ['branch'],
            branches?.detached ? 'HEAD is detached. Choose a branch to switch to it.' : 'Branches'
          )}
          aria-haspopup="menu"
          aria-expanded={menu?.id === 'branch'}
          onClick={(e) => open('branch', e.currentTarget)}
        >
          <span className="truncate">{branchName}</span>
          <Icon name="chevron-down" size="xs" />
        </Button>
        <div
          className={cn(
            'inline-flex h-9 items-center overflow-hidden rounded-md',
            sync.primary ? 'bg-primary text-primary-foreground' : 'bg-secondary'
          )}
          role="group"
          aria-label="Sync"
        >
          <Button
            icon={{ pull: 'arrow-down', push: 'arrow-up', fetch: 'refresh' }[sync.kind] as IconName}
            activity={activity([sync.kind])}
            disabled={working || !syncEnabled}
            title={syncTitle}
            aria-label={sync.label}
            className={cn(SEGMENT, sync.primary && 'text-primary-foreground')}
            onClick={syncRun}
          >
            {compact && sync.kind !== 'fetch'
              ? (sync.label.split(' ')[1] ?? <span className="sr-only">{sync.label}</span>)
              : sync.label}
          </Button>
          <IconButton
            label="More ways to sync"
            icon="chevron-down"
            disabled={working}
            className={cn(SEGMENT_CARET, DIVIDER, sync.primary && 'text-primary-foreground')}
            aria-haspopup="menu"
            aria-expanded={menu?.id === 'sync'}
            onClick={(e) => open('sync', e.currentTarget)}
          />
        </div>
        <span className="relative">
          <IconButton
            label={
              stashCount > 0
                ? `More repository actions, ${stashCount} stashed`
                : 'More repository actions'
            }
            icon="more"
            className="size-9"
            aria-haspopup="menu"
            aria-expanded={menu?.id === 'more'}
            onClick={(e) => open('more', e.currentTarget)}
          />
          {stashCount > 0 ? (
            <span
              className="pointer-events-none absolute top-1.5 right-1.5 size-1.5 rounded-full bg-(--accent)"
              aria-hidden="true"
            />
          ) : null}
        </span>
        <span className="sr-only" role="status">
          {status}
        </span>
        <IconButton
          label="Terminal (Ctrl+`)"
          icon="terminal"
          className="size-9"
          active={terminalOpen}
          aria-pressed={terminalOpen}
          onClick={onToggleTerminal}
        />
        {menu ? (
          <Menu
            label={{ branch: 'Branches', sync: 'Sync', more: 'More actions' }[menu.id]}
            at={{ x: menu.x, y: menu.y }}
            entries={entriesFor(menu.id)}
            pinned={pinnedFor(menu.id)}
            minWidth={menu.id === 'branch' ? 240 : undefined}
            searchable={menu.id === 'branch'}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {repo.httpUrl ? (
        <Button
          variant="primary"
          icon="download"
          activity={activity(['clone'])}
          title={titleFor(['clone'])}
          disabled={working}
          onClick={() => actions.clone('https')}
        >
          Clone (HTTPS)
        </Button>
      ) : null}
      {repo.sshUrl ? (
        <Button
          icon="download"
          activity={activity(['clone'])}
          title={titleFor(['clone'])}
          disabled={working}
          onClick={() => actions.clone('ssh')}
        >
          Clone (SSH)
        </Button>
      ) : null}
      <Button
        icon="link"
        activity={activity(['link'])}
        title={titleFor(['link'])}
        disabled={working}
        onClick={actions.link}
      >
        Link existing folder
      </Button>
      <span className="sr-only" role="status">
        {status}
      </span>
    </div>
  )
}
