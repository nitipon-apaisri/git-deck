import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { GraphCommit, SelectionInfo, TouchedFile } from '@shared/types'
import { cn } from '@/lib/cn'
import { authorLabel, commitDateTitle } from '../../lib/graphView'
import {
  clampListHeight,
  fileCountsText,
  fileTree,
  folderPaths,
  kindCounts,
  LIST_HEIGHT_KEY,
  parseListHeight,
  type FileFolder
} from '../../lib/graphSelection'
import { LETTER_STYLE, rowLetter, rowWord, splitPath } from '../../lib/changesView'
import { avatarFor } from '../../lib/commitAvatar'
import { Avatar, Button, ErrorBanner, Icon, IconButton, Skeleton } from '../ui'

interface MultiCommitPanelProps {
  /** Newest first, as the graph shows them. */
  commits: GraphCommit[]
  info: SelectionInfo | null
  error: string | null
  avatars?: ReadonlyMap<string, string>
  /** Goes back to one selected commit. */
  onPick: (hash: string) => void
  onClose: () => void
  /** Opens a file's diff over the whole selection. */
  onOpenFile: (path: string) => void
  /** Absent: the pane cannot write. `disabled` is the reason the button is off. */
  cherryPick?: { disabled: string | null; run: () => void }
}

/** The panel for two or more selected commits: what they are, what they change, and Cherry-pick. */
export function MultiCommitPanel({
  commits,
  info,
  error,
  avatars,
  onPick,
  onClose,
  onOpenFile,
  cherryPick
}: MultiCommitPanelProps) {
  const [listHeight, setListHeight] = useState(() =>
    parseListHeight(localStorage.getItem(LIST_HEIGHT_KEY))
  )
  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  function resize(value: number): void {
    const room = (bodyRef.current?.clientHeight ?? 0) - GRIP
    const next = clampListHeight(value, room)
    setListHeight(next)
    localStorage.setItem(LIST_HEIGHT_KEY, String(next))
  }

  /** Starts from the list's drawn height, which is less than `listHeight` for a few commits. */
  function startDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    const startY = event.clientY
    const startHeight = listRef.current?.offsetHeight ?? listHeight
    const move = (e: PointerEvent): void => resize(startHeight + e.clientY - startY)
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <aside
      className="flex min-h-0 min-w-0 animate-pane-in flex-col rounded-lg bg-secondary motion-reduce:animate-none"
      aria-label="Selected commits"
    >
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h3 className="m-0 min-w-0 flex-1 text-[15px] leading-5.5 font-semibold">
          {commits.length} commits selected
        </h3>
        <IconButton label="Clear selection" icon="x" onClick={onClose} />
      </div>

      {cherryPick ? (
        <div className="flex flex-none flex-col gap-1 px-3 pb-3">
          <Button
            variant="primary"
            className="flex-none"
            disabled={cherryPick.disabled !== null}
            title={
              cherryPick.disabled ?? 'Apply these commits on the checked-out branch, oldest first'
            }
            onClick={cherryPick.run}
          >
            Cherry pick {commits.length} commits
          </Button>
          {cherryPick.disabled ? (
            <p className="m-0 text-[12px] leading-4 text-muted-foreground">{cherryPick.disabled}</p>
          ) : null}
        </div>
      ) : null}

      <div ref={bodyRef} className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <ul
          ref={listRef}
          className="m-0 flex min-h-20 flex-initial list-none flex-col gap-1 overflow-auto p-0"
          style={{ maxHeight: listHeight }}
        >
          {commits.map((c) => {
            const author = authorLabel(c.author, c.email)
            return (
              <li key={c.hash}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground hover:bg-accent"
                  title={`Show only ${c.hash.slice(0, 7)}`}
                  onClick={() => onPick(c.hash)}
                >
                  <Avatar
                    name={author}
                    seed={c.email || author}
                    src={avatars ? avatarFor(c.email, avatars) : undefined}
                    size={24}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13px]">{c.subject || '(no message)'}</span>
                    <span className="truncate text-[12px] text-muted-foreground">
                      {commitDateTitle(c.date)} by {author}
                    </span>
                  </span>
                  <span className="hash flex-none text-[12px]">{c.hash.slice(0, 7)}</span>
                </button>
              </li>
            )
          })}
        </ul>

        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize commit list"
          aria-valuenow={listHeight}
          tabIndex={0}
          title="Drag to resize"
          className="group/grip flex h-3 flex-none cursor-row-resize touch-none items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring)"
          onPointerDown={startDrag}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0
            if (step === 0) return
            e.preventDefault()
            resize((listRef.current?.offsetHeight ?? listHeight) + step)
          }}
        >
          <span className="h-px flex-1 bg-border group-hover/grip:h-0.5 group-hover/grip:bg-(--border-strong) group-focus-visible/grip:h-0.5 group-focus-visible/grip:bg-(--border-strong)" />
        </div>

        <section className="flex min-h-20 flex-1 flex-col gap-1" aria-label="Changed files">
          {error ? (
            <ErrorBanner>Could not read the changes: {error}</ErrorBanner>
          ) : info ? (
            <ChangedFiles files={info.files} onOpen={onOpenFile} />
          ) : (
            <Skeleton label="Counting changed files" width="60%" />
          )}
        </section>
      </div>
    </aside>
  )
}

const TOGGLE =
  'flex h-7 cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 not-first:border-l not-first:border-border text-[12px] text-foreground transition-[background-color] duration-(--motion-fast) ease-(--ease-out) hover:bg-accent aria-pressed:bg-(--selection) aria-pressed:font-medium'
/** The divider's height (h-3), in px. */
const GRIP = 12
const ROW = 'flex min-h-6.5 min-w-0 items-center gap-2 text-[12px]'
const FILE = cn(
  ROW,
  'w-full cursor-pointer rounded-md border-0 bg-transparent p-0 text-left text-foreground hover:bg-accent'
)
/** Indent per tree level, in px. */
const STEP = 14

function KindMark({ kind }: { kind: TouchedFile['kind'] }) {
  return (
    <span className={cn('w-4 flex-none text-center font-mono font-semibold', LETTER_STYLE[kind])}>
      <span aria-hidden>{rowLetter(kind)}</span>
      <span className="sr-only">{rowWord(kind)}: </span>
    </span>
  )
}

/** "M 9  A 2" after a folder: how many files of each kind sit under it. */
function KindCounts({ counts }: { counts: ReturnType<typeof kindCounts> }) {
  return (
    <span className="flex flex-none gap-2 font-mono">
      {(['modified', 'added', 'deleted', 'renamed'] as const)
        .filter((k) => counts[k] > 0)
        .map((k) => (
          <span key={k} className={LETTER_STYLE[k]}>
            {rowLetter(k)} {counts[k]}
          </span>
        ))}
    </span>
  )
}

/** The files a selection changes, as a flat path list or a folder tree. */
function ChangedFiles({ files, onOpen }: { files: TouchedFile[]; onOpen: (path: string) => void }) {
  const [view, setView] = useState<'path' | 'tree'>('path')
  const tree = useMemo(() => fileTree(files), [files])
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const allPaths = useMemo(() => folderPaths(tree), [tree])
  const allOpen = allPaths.length > 0 && allPaths.every((p) => open.has(p))
  const toggle = (path: string): void =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (!next.delete(path)) next.add(path)
      return next
    })

  function renderFolder(folder: FileFolder, depth: number): React.ReactNode {
    return (
      <>
        {folder.folders.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              className={cn(
                ROW,
                'w-full cursor-pointer rounded-md border-0 bg-transparent p-0 text-left text-foreground hover:bg-accent'
              )}
              style={{ paddingLeft: depth * STEP }}
              aria-expanded={open.has(f.path)}
              onClick={() => toggle(f.path)}
            >
              <Icon name={open.has(f.path) ? 'chevron-down' : 'chevron-right'} size="sm" />
              <span className="min-w-0 truncate text-muted-foreground">{f.name}</span>
              <KindCounts counts={f.counts} />
            </button>
            {open.has(f.path) ? (
              <ul className="m-0 list-none p-0">{renderFolder(f, depth + 1)}</ul>
            ) : null}
          </li>
        ))}
        {folder.files.map((f) => (
          <li key={f.path}>
            <button
              type="button"
              className={FILE}
              style={{ paddingLeft: depth * STEP }}
              title={`Show the changes in ${f.path}`}
              onClick={() => onOpen(f.path)}
            >
              <KindMark kind={f.kind} />
              <span className="hash min-w-0 truncate">{splitPath(f.path).name}</span>
            </button>
          </li>
        ))}
      </>
    )
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <div
          className="flex flex-none overflow-hidden rounded-md border border-border"
          role="group"
          aria-label="File view"
        >
          {(
            [
              ['path', 'Path', 'list'],
              ['tree', 'Tree', 'folder']
            ] as const
          ).map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              className={TOGGLE}
              aria-pressed={view === value}
              onClick={() => setView(value)}
            >
              <Icon name={icon} size="sm" />
              {label}
            </button>
          ))}
        </div>
        <h4
          className="m-0 ml-auto flex text-[13px] leading-5 font-semibold"
          title={fileCountsText(files)}
        >
          <span className="sr-only">{fileCountsText(files)}</span>
          <span aria-hidden className="flex">
            <KindCounts counts={kindCounts(files)} />
          </span>
        </h4>
      </div>
      {view === 'tree' && allPaths.length > 0 ? (
        <Button
          variant="ghost"
          className="h-7 self-start px-2 text-[12px]"
          onClick={() => setOpen(allOpen ? new Set() : new Set(allPaths))}
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </Button>
      ) : null}
      <ul className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-auto p-0">
        {view === 'tree'
          ? renderFolder(tree, 0)
          : files.map((f) => {
              const { dir, name } = splitPath(f.path)
              return (
                <li key={f.path}>
                  <button
                    type="button"
                    className={FILE}
                    title={`Show the changes in ${f.path}`}
                    onClick={() => onOpen(f.path)}
                  >
                    <KindMark kind={f.kind} />
                    <span className="hash min-w-0 flex-1 truncate">
                      <span className="text-muted-foreground">{dir}</span>
                      {name}
                    </span>
                  </button>
                </li>
              )
            })}
      </ul>
    </>
  )
}
