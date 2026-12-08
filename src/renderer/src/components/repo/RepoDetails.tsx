import { useEffect, useState, type ReactNode } from 'react'
import type { LocalRemote, StashEntry, TagEntry, WorktreeEntry } from '@shared/types'
import { cn } from '@/lib/cn'
import { errorMessage } from '../../lib/errors'
import { readCollapsed, toggleCollapsed } from '../../state/collapsed'
import { Icon, IconButton, type IconName, TreeRow } from '../ui'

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
  onOpenWorktree
}: RepoDetailsProps) {
  const [lists, setLists] = useState<Lists | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed)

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
          >
            {r.name} <span className="font-mono text-[12px] text-muted-foreground">{r.url}</span>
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
          >
            <span className="font-mono text-[12px]">stash@{`{${s.index}}`}</span>{' '}
            <span className="text-muted-foreground">{s.message}</span>
          </TreeRow>
        ))}
      </Section>
    </>
  )

  if (!split) return <div className="flex flex-col">{body}</div>
  const paneOpen = isOpen('pane')
  return (
    <div className="flex flex-col">
      <button
        type="button"
        className="sticky top-0 z-1 flex h-7.5 cursor-pointer items-center gap-2 rounded-md border-0 bg-card px-2.5 text-left font-semibold text-foreground hover:bg-accent"
        aria-expanded={paneOpen}
        onClick={() => toggle('pane')}
      >
        <Chevron open={paneOpen} />
        <span
          className="grid size-4 place-items-center rounded-xs bg-primary text-[11px] leading-none font-semibold text-primary-foreground"
          aria-label={`Pane ${paneNumber}`}
        >
          {paneNumber}
        </span>
        <span className="min-w-0 flex-1 truncate">{repoName}</span>
        {branch ? (
          <span className="truncate font-mono text-[12px] font-normal text-muted-foreground">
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
  onManage: () => void
  children: ReactNode
}

function Section({ label, icon, count, open, onToggle, onManage, children }: SectionProps) {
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
        <IconButton
          label={`Manage ${label.toLowerCase()}`}
          icon="settings"
          className="size-6"
          onClick={onManage}
        />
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
