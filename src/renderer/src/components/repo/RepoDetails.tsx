import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import type { LocalRemote, StashEntry, TagEntry, WorktreeEntry } from '@shared/types'
import { cn } from '@/lib/cn'
import { errorMessage } from '../../lib/errors'
import { readCollapsed, toggleCollapsed } from '../../state/collapsed'
import { useHiddenRefs } from '../../state/hiddenRefs'
import { Icon, IconButton, type IconName, Menu, type MenuEntry, TreeRow } from '../ui'

export type DetailsDialog = 'remotes' | 'tags' | 'worktrees' | 'stash'

interface RepoDetailsProps {
  path: string
  paneNumber: 1 | 2
  /** Split View is on: the block gets a header with the pane number. */
  split: boolean
  repoName: string
  branch: string | null
  stashes: StashEntry[]
  reloadToken: number
  onRevealCommit: (hash: string) => void
  onOpenDialog: (dialog: DetailsDialog) => void
  onOpenWorktree: (folder: string) => void
  /** Runs a git action from a row's menu; the pane reports a failure under `failure` and refreshes. */
  onRun: (failure: string, work: () => Promise<unknown>) => void
}

const REF_KIND: Record<string, { icon: IconName; label: string }> = {
  heads: { icon: 'monitor', label: 'Branch' },
  remotes: { icon: 'cloud', label: 'Remote branch' },
  tags: { icon: 'tag', label: 'Tag' }
}

interface Lists {
  remotes: LocalRemote[]
  tags: TagEntry[]
  worktrees: WorktreeEntry[]
}

/**
 * One pane's remotes, tags, worktrees and stashes, shown in the sidebar below the repo list.
 * The pane renders it through a portal, so it keeps owning the data, the graph and the dialogs.
 */
export function RepoDetails({
  path,
  paneNumber,
  split,
  repoName,
  branch,
  stashes,
  reloadToken,
  onRevealCommit,
  onOpenDialog,
  onOpenWorktree,
  onRun
}: RepoDetailsProps) {
  const [menu, setMenu] = useState<{
    label: string
    x: number
    y: number
    entries: MenuEntry[]
  } | null>(null)
  const [lists, setLists] = useState<Lists | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed)
  const hidden = useHiddenRefs(path)

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      window.api.local.remotes(path),
      window.api.local.tags(path),
      window.api.local.worktrees(path)
    ]).then(
      ([remotes, tags, worktrees]) => {
        if (cancelled) return
        // The folder this pane shows is not "another" worktree.
        setLists({ remotes, tags, worktrees: worktrees.filter((w) => w.path !== path) })
        setError(null)
      },
      (err: unknown) => !cancelled && setError(errorMessage(err))
    )
    return () => {
      cancelled = true
    }
  }, [path, reloadToken])

  const openMenu =
    (label: string, entries: () => MenuEntry[]) =>
    (event: MouseEvent): void => {
      event.preventDefault()
      setMenu({ label, x: event.clientX, y: event.clientY, entries: entries() })
    }
  const item = (
    id: string,
    label: string,
    icon: IconName,
    onSelect: () => void,
    extra?: { danger?: boolean; disabled?: boolean }
  ): MenuEntry => ({
    kind: 'item',
    id,
    label,
    leading: <Icon name={icon} size="sm" />,
    onSelect,
    ...extra
  })
  const copy = (id: string, label: string, text: string): MenuEntry =>
    item(id, label, 'copy', () => void navigator.clipboard.writeText(text))
  const sep: MenuEntry = { kind: 'separator', id: 'sep' }
  const hasRemote = (lists?.remotes.length ?? 0) > 0
  const api = window.api.local

  const tagMenu = (t: TagEntry): MenuEntry[] => [
    item('reveal', 'Show in graph', 'git-graph', () => onRevealCommit(t.hash)),
    ...(hasRemote
      ? [
          item('push', 'Push to remote', 'arrow-up', () =>
            onRun(`Could not push ${t.name}`, () => api.pushTag(path, t.name))
          )
        ]
      : []),
    copy('copy', 'Copy name', t.name),
    sep,
    item(
      'delete',
      'Delete tag',
      'trash',
      () => onRun(`Could not delete ${t.name}`, () => api.deleteTag(path, t.name)),
      { danger: true }
    ),
    // shortcut: offered whenever a remote exists, since checking the remote's tags needs the network; the main process reports a missing tag.
    ...(hasRemote
      ? [
          item(
            'delete-remote',
            'Delete from remote',
            'trash',
            () =>
              onRun(`Could not delete ${t.name} on the remote`, () =>
                api.deleteRemoteTag(path, t.name)
              ),
            { danger: true }
          )
        ]
      : [])
  ]
  const remoteMenu = (r: LocalRemote): MenuEntry[] => [
    ...(lists && lists.remotes.length > 1 && !r.inUse
      ? [
          item('use', 'Use for pull and push', 'check', () =>
            onRun(`Could not switch to ${r.name}`, () => api.setDefaultRemote(path, r.name))
          )
        ]
      : []),
    copy('copy', 'Copy URL', r.url),
    item('rename', 'Rename…', 'edit', () => onOpenDialog('remotes')),
    sep,
    item(
      'remove',
      'Remove remote',
      'trash',
      () => onRun(`Could not remove ${r.name}`, () => api.removeRemote(path, r.name)),
      { danger: true }
    )
  ]
  const stashMenu = (s: StashEntry): MenuEntry[] => [
    item('apply', 'Apply', 'download', () =>
      onRun('Could not apply the stash', () => api.stashApply(path, s.index, s.hash))
    ),
    item('pop', 'Pop', 'arrow-up', () =>
      onRun('Could not pop the stash', () => api.stashPop(path, s.index, s.hash))
    ),
    copy('copy', 'Copy message', s.message),
    sep,
    item(
      'drop',
      'Drop stash',
      'trash',
      () => onRun('Could not drop the stash', () => api.stashDrop(path, s.index, s.hash)),
      { danger: true }
    )
  ]
  const worktreeMenu = (w: WorktreeEntry): MenuEntry[] => [
    item('open', 'Open', 'folder', () => onOpenWorktree(w.path)),
    item('lock', w.locked === null ? 'Lock' : 'Unlock', 'lock', () =>
      onRun('Could not change the lock', () => api.worktreeLock(path, w.path, w.locked === null))
    ),
    copy('copy', 'Copy path', w.path),
    sep,
    // A worktree with changes fails here; the Worktrees dialog offers "Remove anyway".
    item(
      'remove',
      'Remove worktree',
      'trash',
      () => onRun('Could not remove the worktree', () => api.worktreeRemove(path, w.path, false)),
      {
        danger: true,
        disabled: w.locked !== null || w.prunable !== null
      }
    )
  ]

  const key = (part: string): string => `details:${paneNumber}:${part}`
  const isOpen = (part: string): boolean => !collapsed.has(key(part))
  const toggle = (part: string): void => setCollapsed(toggleCollapsed(key(part)))

  const body = (
    <>
      {error ? (
        <p className="m-0 px-3 py-1 text-[12px] text-muted-foreground">
          Could not read this repository: {error}
        </p>
      ) : null}
      <Section
        label="Remotes"
        icon="globe"
        count={lists?.remotes.length}
        open={isOpen('remotes')}
        onToggle={() => toggle('remotes')}
        onManage={() => onOpenDialog('remotes')}
      >
        {lists?.remotes.map((r) => (
          <TreeRow
            key={r.name}
            level="repo-flat"
            title={`${r.url}\nOpen the Remotes dialog`}
            onClick={() => onOpenDialog('remotes')}
            onContextMenu={openMenu(`Actions for ${r.name}`, () => remoteMenu(r))}
          >
            {r.name}
            {r.inUse ? (
              <span className="text-[11px] text-(--accent-text)"> · in use</span>
            ) : null}{' '}
            <span className="font-mono text-[12px] text-muted-foreground">{r.url}</span>
          </TreeRow>
        ))}
      </Section>
      <Section
        label="Tags"
        icon="tag"
        count={lists?.tags.length}
        open={isOpen('tags')}
        onToggle={() => toggle('tags')}
        onManage={() => onOpenDialog('tags')}
      >
        {lists?.tags.map((t) => (
          <TreeRow
            key={t.name}
            level="repo-flat"
            title={`${t.message ?? t.name}\nShow in the graph`}
            onClick={() => onRevealCommit(t.hash)}
            onContextMenu={openMenu(`Actions for ${t.name}`, () => tagMenu(t))}
          >
            {t.name}{' '}
            <span className="font-mono text-[12px] text-muted-foreground">
              {t.hash.slice(0, 7)}
            </span>
          </TreeRow>
        ))}
      </Section>
      <Section
        label="Worktrees"
        icon="folder"
        count={lists?.worktrees.length}
        open={isOpen('worktrees')}
        onToggle={() => toggle('worktrees')}
        onManage={() => onOpenDialog('worktrees')}
      >
        {lists?.worktrees.map((w) => (
          <TreeRow
            key={w.path}
            level="repo-flat"
            title={`${w.path}\nOpen this worktree`}
            onClick={() => onOpenWorktree(w.path)}
            onContextMenu={openMenu('Worktree actions', () => worktreeMenu(w))}
          >
            {w.path.split(/[\\/]/).pop()}{' '}
            <span className="font-mono text-[12px] text-muted-foreground">
              {w.branch ?? 'detached'}
            </span>
          </TreeRow>
        ))}
      </Section>
      <Section
        label="Stashes"
        icon="box"
        count={stashes.length}
        open={isOpen('stashes')}
        onToggle={() => toggle('stashes')}
        onManage={() => onOpenDialog('stash')}
      >
        {stashes.map((s) => (
          <TreeRow
            key={s.hash}
            level="repo-flat"
            title={`${s.message}\nOpen the Stash dialog`}
            onClick={() => onOpenDialog('stash')}
            onContextMenu={openMenu('Stash actions', () => stashMenu(s))}
          >
            <span className="font-mono text-[12px]">stash@{`{${s.index}}`}</span>{' '}
            <span className="text-muted-foreground">{s.message}</span>
          </TreeRow>
        ))}
      </Section>
      {hidden.all.length > 0 ? (
        <Section
          label="Hidden"
          icon="eye-off"
          count={hidden.all.length}
          open={isOpen('hidden')}
          onToggle={() => toggle('hidden')}
          action={
            <IconButton
              label={
                hidden.showHidden
                  ? 'Leave hidden refs out of the graph'
                  : 'Show hidden refs in the graph'
              }
              icon={hidden.showHidden ? 'eye' : 'eye-off'}
              className="size-6"
              aria-pressed={hidden.showHidden}
              onClick={() => hidden.setShowHidden(!hidden.showHidden)}
            />
          }
        >
          {hidden.all.map((full) => {
            const [, kind, ...rest] = full.split('/')
            const name = rest.join('/')
            // Same marks as the graph's ref pills: local branch, remote branch, tag.
            const ref = REF_KIND[kind] ?? REF_KIND.heads
            return (
              <TreeRow
                key={full}
                level="repo-flat"
                title={`${ref.label} ${full}\nUnhide`}
                leading={<Icon name={ref.icon} size="sm" />}
                onClick={() => hidden.setRef(full, false)}
                trailing={
                  <IconButton
                    label={`Unhide ${name}`}
                    icon="eye"
                    className="size-6"
                    onClick={() => hidden.setRef(full, false)}
                  />
                }
              >
                {name}
              </TreeRow>
            )
          })}
        </Section>
      ) : null}
      {menu ? (
        <Menu
          label={menu.label}
          at={{ x: menu.x, y: menu.y }}
          entries={menu.entries}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </>
  )

  if (!split) return <div className="flex flex-col pt-1">{body}</div>
  const paneOpen = isOpen('pane')
  return (
    <div className="flex flex-col">
      <button
        type="button"
        className="sticky top-0 z-1 flex h-7.5 cursor-pointer items-center gap-2 rounded-md border-0 bg-card px-2.5 text-left font-semibold text-foreground hover:bg-accent"
        aria-expanded={paneOpen}
        title={branch ? `${repoName} · ${branch}` : repoName}
        onClick={() => toggle('pane')}
      >
        <Chevron open={paneOpen} />
        <span
          className="grid size-4 place-items-center rounded-xs bg-primary text-[11px] leading-none font-semibold text-primary-foreground"
          aria-label={`Pane ${paneNumber}`}
        >
          {paneNumber}
        </span>
        {/* The name keeps its width; the branch only gets what is left. */}
        <span className="min-w-0 truncate">{repoName}</span>
        {branch ? (
          <span className="min-w-0 flex-1 truncate text-right font-mono text-[12px] font-normal text-muted-foreground">
            {branch}
          </span>
        ) : null}
      </button>
      {paneOpen ? <div className="flex flex-col pl-2">{body}</div> : null}
    </div>
  )
}

interface SectionProps {
  label: string
  icon: IconName
  /** `undefined` while the first read runs. */
  count: number | undefined
  open: boolean
  onToggle: () => void
  onManage?: () => void
  /** Replaces the Manage button. */
  action?: ReactNode
  children: ReactNode
}

function Section({ label, icon, count, open, onToggle, onManage, action, children }: SectionProps) {
  return (
    <section aria-label={label} className="flex flex-col">
      <div className="mx-1.5 flex items-center gap-1">
        <button
          type="button"
          className="flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-1 text-left text-[12px] font-medium text-muted-foreground hover:bg-accent"
          aria-expanded={open}
          onClick={onToggle}
        >
          <Chevron open={open} />
          <Icon name={icon} size="sm" />
          <span className="text-foreground">{label}</span>
          {count !== undefined ? <span>{count}</span> : null}
        </button>
        {action ?? (
          <IconButton
            label={`Manage ${label.toLowerCase()}`}
            icon="settings"
            className="size-6"
            onClick={onManage}
          />
        )}
      </div>
      {open ? (
        count === 0 ? (
          <p className="m-0 py-1 pl-10 text-[12px] text-muted-foreground">
            No {label.toLowerCase()}
          </p>
        ) : (
          children
        )
      ) : null}
    </section>
  )
}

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
