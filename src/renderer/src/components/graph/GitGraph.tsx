import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { refFullName } from '@shared/hiddenRefs'
import { useHiddenRefs } from '../../state/hiddenRefs'
import type { KeyboardEvent } from 'react'
import { useCommitDetail, useGraph, useSelectionInfo } from '../../state/graphData'
import { rangeHashes, toggleHash, type SelectHow } from '../../lib/graphSelection'
import { useNow } from '../../state/useNow'
import {
  ROW_HEIGHT,
  WIP_HASH,
  moveIndex,
  branchSwitchTarget,
  needsNextPage,
  type SeenBranch,
  scrollToRow,
  visibleRange,
  widestLane
} from '../../lib/graphView'
import { cn } from '@/lib/cn'
import type {
  AccountType,
  Contributor,
  CheckoutTarget,
  DiffRequest,
  GraphCommit,
  HunkRequest,
  MergeMode,
  ResetMode
} from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { canStageHunks, wipActions, type WipAction } from '../../lib/changesView'
import { refActions, type RefAction } from '../../lib/branchView'
import { refMenuEntries } from '../../lib/refMenu'
import {
  badgeCheckoutTarget,
  defaultGraphWidth,
  graphWidth as lanesWidth,
  laneBranchPill,
  type BadgeView,
  type BranchCheck
} from '../../lib/graphView'
import { avatarMap } from '../../lib/commitAvatar'
import { detailPlacement } from '../../lib/splitLayout'
import { GRAPH_MIN_WIDTH, PANEL_SIZES } from '../../lib/panelSize'
import { usePanelSize } from '../../state/panelSize'
import { ResizeHandle } from '../ui/ResizeHandle'
import { Button, ErrorBanner, Icon, Menu, Modal, Skeleton, type MenuEntry } from '../ui'
import { useDiff, useStatus } from '../../state/changesData'
import { DiffView } from '../repo/DiffView'
import { ChangesPanel } from './ChangesPanel'
import { CommitDetailPanel } from './CommitDetailPanel'
import { MultiCommitPanel } from './MultiCommitPanel'
import { GraphHeader } from './GraphHeader'
import { GraphRowView } from './GraphRowView'

interface GitGraphProps {
  /** The repo's host contributors, for author avatars. Absent: every author gets a generated one. */
  contributors?: Contributor[]
  /** The connected account: its photo goes on commits made with the repo's `user.email`. */
  accountAvatar?: string
  /** The linked folder, `null` when the repository is not cloned or linked. */
  path: string | null
  defaultBranch: string
  /** The repo's host, for the remote mark on a branch pill. */
  host?: AccountType | null
  /** CI of the checked-out branch, for the dot on its pill. */
  ci?: BranchCheck
  /** False while another tab is showing. The graph stays mounted to keep its place. */
  visible: boolean
  /** Select this commit and scroll to it, loading more history until it is found. */
  reveal?: { hash: string; n: number } | null
  /** HEAD is on another branch now: the commit to show. The pane answers with a `reveal`. */
  onBranchSwitch?: (hash: string) => void
  /** Changes after a fetch, a clone or a link: the history is read again. */
  reloadToken: number
  /** Changes when files or refs change on disk: status and diff reload, the graph only if HEAD moved. */
  watchToken: number
  /** Tells the pane that the folder changed, so Info and the branches reload too. */
  onChanged: () => void
  /** Width in px that a side panel takes on the right (0 when none), to centre a floating bar. */
  onInset?: (px: number) => void
  /** A narrow pane: no author or date column. */
  narrow: boolean
  /** Split View is on: the detail opens under the graph, as in a narrow pane. */
  split: boolean
  /** Which pane this is. A swap changes it, and the scroll position is put back. */
  place: 1 | 2
  /** What a right-click may do. Absent: no menu (nothing is writable). */
  menuOps?: GraphMenuOps
  /** Opens the pane's conflict editor for a file in conflict. Absent: the rows only show it. */
  onResolveConflict?: (file: string) => void
  /** Opens a file's history tab. `rev` is the commit the diff came from, `null` for the work tree. */
  onOpenHistory?: (file: string, rev: string | null) => void
}

export interface GraphMenuOps {
  /** A write is already running, so the entries are off. */
  busy: boolean
  checkout: (target: CheckoutTarget) => void
  /** The "// WIP" row's entries. */
  changeFiles: (action: WipAction) => void
  deleteBranch: (name: string) => void
  /** `origin/topic`: asks, then removes the branch on the remote. */
  deleteRemoteBranch: (name: string) => void
  pushBranch: (name: string) => void
  fastForwardBranch: (name: string) => void
  createBranch: (startPoint: string, startLabel: string) => void
  renameBranch: (name: string) => void
  cherryPick: (hash: string | string[]) => void
  merge: (branch: string, mode: MergeMode) => void
  rebase: (onto: string) => void
  /** Opens the interactive rebase dialog on the commits after `base`. */
  rebaseInteractive: (base: string) => void
  revert: (hash: string) => void
  reset: (hash: string, mode: ResetMode) => void
  /** Opens the Tags dialog on this commit. */
  createTag: (hash: string) => void
  /** Bisect: remember the bad commit, then start with the good one. */
  bisectPick: (bad: string) => void
  bisectStart: (bad: string, good: string) => void
  /** The commit picked as bad, waiting for a good one. */
  bisectBad: string | null
  /** The checked-out branch, `null` while detached. */
  currentBranch: string | null
  /** A merge, cherry-pick, revert or rebase is waiting, so no second one starts. */
  operationActive: boolean
}

/** Row width that is neither a sized column nor the date: gaps, padding, the SHA and 240px of message. */
const ROW_REST = 340
/** The date column and its gap. */
const DATE_COL = 84

// Scroll room after the last row, so it can be lifted above the floating dock.
// shortcut: fixed at one row; measure the dock if a narrow pane's wrapped actions still cover it.
const END_SPACE = ROW_HEIGHT

/**
 * The commit graph of one repository. Its layout, pages, scroll position and selected
 * commit all live here, so two panes show two independent graphs.
 */
/** How long the skeleton covers the graph each time it is shown, loaded or not. */
const SKELETON_MS = 500
/** Enough to fill a very tall pane; the overflow is clipped. */
const SKELETON_ROWS = 80

const EMPTY =
  'col-span-full flex min-h-40 flex-col items-center justify-center gap-2 text-center text-muted-foreground [&_p]:m-0 [&_p]:max-w-[48ch] [&_p]:[overflow-wrap:anywhere]'

export function GitGraph({
  contributors,
  accountAvatar,
  path,
  defaultBranch,
  host = null,
  ci,
  visible,
  reveal = null,
  onBranchSwitch,
  reloadToken,
  watchToken,
  onChanged,
  onInset,
  narrow,
  split,
  place,
  menuOps,
  onResolveConflict,
  onOpenHistory
}: GitGraphProps) {
  const idPrefix = useId()
  const now = useNow()
  const statusState = useStatus(path, reloadToken + watchToken, visible)
  const { status } = statusState
  // Uncommitted changes sit on top of HEAD as a "// WIP" row. No commits yet: no row.
  const wipHead = status && status.entries.length > 0 ? status.head : null
  const hidden = useHiddenRefs(path)
  const graph = useGraph(path, reloadToken, wipHead, status?.head ?? null, hidden.active)
  const { rows, loading, done, error, loadMore, reload } = graph

  // After a checkout, from here or from anywhere else: show the commit now at HEAD. The
  // request goes after `useGraph`'s own effect, so both land in one render.
  const seenBranch = useRef<SeenBranch | null>(null)
  useEffect(() => {
    if (path === null || !status) return
    const target = branchSwitchTarget(seenBranch.current, path, status)
    seenBranch.current = { path, branch: status.branch }
    if (target) onBranchSwitch?.(target)
    // `status.head` alone (a commit) must not re-run it, and `onBranchSwitch` is only a setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, status?.branch])

  const viewport = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [viewportWidth, setViewportWidth] = useState(0)
  // The last position seen while visible: a hidden tab reports nothing useful.
  const savedTop = useRef(0)

  // The selection is a hash, not an index, so it survives a reload.
  const [selectedHash, setSelectedHash] = useState<string | null>(null)
  const selectedIndex = useMemo(
    () => (selectedHash === null ? -1 : rows.findIndex((r) => r.commit.hash === selectedHash)),
    [rows, selectedHash]
  )
  const selected = selectedIndex >= 0 ? rows[selectedIndex].commit : null
  // Shift+click or Shift+arrow: the other end of a range that starts at `selectedHash`.
  const [extentHash, setExtentHash] = useState<string | null>(null)
  // Cmd or Ctrl+click: commits picked one by one, in click order. Replaces the range.
  const [picked, setPicked] = useState<string[] | null>(null)
  const range = useMemo(() => {
    if (picked) {
      const set = new Set(picked)
      return rows.map((r) => r.commit.hash).filter((h) => set.has(h))
    }
    return extentHash === null ? [] : rangeHashes(rows, selectedHash, extentHash)
  }, [rows, selectedHash, extentHash, picked])
  // `selected` can leave the graph while other picks stay (its branch was hidden): no panel then.
  const multi = selected && range.length > 1 ? range : null
  const multiSet = useMemo(() => new Set(multi), [multi])
  const multiCommits = useMemo(
    () => (multi ? rows.filter((r) => multiSet.has(r.commit.hash)).map((r) => r.commit) : []),
    [rows, multi, multiSet]
  )
  // Oldest first: the order they are picked in.
  const oldestFirst = useMemo(() => (multi ? [...multi].reverse() : []), [multi])
  const selection = useSelectionInfo(path, oldestFirst, reloadToken + watchToken)
  const grid = useRef<HTMLDivElement>(null)
  const panelOpen = selected !== null
  // Reset while hidden, so the first frame back is already the skeleton.
  const [ready, setReady] = useState(false)
  if (!visible && ready) setReady(false)
  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => setReady(true), SKELETON_MS)
    return () => clearTimeout(timer)
  }, [visible])
  // A hidden element restarts its CSS animations when shown. A panel that was already open
  // when the tab was left stays still, until the selection changes.
  const [stillHash, setStillHash] = useState<string | null>(null)
  if (!visible && stillHash !== selectedHash) setStillHash(selectedHash)
  else if (stillHash !== null && stillHash !== selectedHash) setStillHash(null)
  const placement = detailPlacement(split, narrow)
  const side = placement === 'side'
  const [detailWidth, setDetailWidth] = usePanelSize('detailWidth')
  const [detailHeight, setDetailHeight] = usePanelSize('detailHeight')
  // The panel as drawn, which is smaller than the saved size when it gives way to the graph.
  const [drawnPanel, setDrawnPanel] = useState({ size: 0, area: 0, max: 0 })
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const report = (): void => {
      const style = getComputedStyle(el)
      // The panel is the grid's second column or row; the gap sits between the two.
      const tracks = (side ? style.gridTemplateColumns : style.gridTemplateRows).split(' ')
      const size = tracks.length === 2 ? parseFloat(tracks[1]) : 0
      const gap = parseFloat(side ? style.columnGap : style.rowGap) || 0
      onInset?.(side && size > 0 ? size + gap : 0)
      // No dragging past what fits, or the saved size would differ from the drawn one.
      const area = side ? el.clientWidth : el.clientHeight
      const max = side
        ? Math.min(PANEL_SIZES.detailWidth.max, area - gap - GRAPH_MIN_WIDTH)
        : (area * PANEL_SIZES.detailHeight.max) / 100
      setDrawnPanel({ size, area, max })
    }
    report()
    const observer = new ResizeObserver(report)
    observer.observe(el)
    return () => {
      observer.disconnect()
      onInset?.(0)
    }
    // The saved sizes move the tracks without resizing the grid, so the observer misses them.
  }, [onInset, panelOpen, side, detailWidth, detailHeight])
  const wipSelected = selected?.hash === WIP_HASH && !multi
  // The WIP row has no commit behind it, so it has no detail to read.
  const selectedCommit = selected && !wipSelected && !multi ? selected : null
  const detail = useCommitDetail(path, selectedCommit?.hash ?? null)
  // The file whose diff is open, for the selected commit or for the WIP row.
  const [diffFile, setDiffFile] = useState<DiffRequest | null>(null)
  const openDiff =
    diffFile &&
    (diffFile.source !== 'commit'
      ? wipSelected
      : diffFile.commits
        ? picked !== null && diffFile.commits.join() === oldestFirst.join()
        : diffFile.from
          ? diffFile.hash === multi?.[0] && diffFile.from === oldestFirst[0]
          : diffFile.hash === selected?.hash && !multi)
      ? diffFile
      : null
  const diff = useDiff(path, openDiff, reloadToken + watchToken)
  // Prev/next walks the commit's file list, in the order the details panel shows it.
  const commitFiles =
    openDiff?.source !== 'commit'
      ? []
      : openDiff.from || openDiff.commits
        ? (selection.info?.files ?? [])
        : (detail.detail?.files ?? [])
  const fileIndex = commitFiles.findIndex((f) => f.path === openDiff?.path)
  const goToFile = (i: number) =>
    openDiff?.hash && setDiffFile({ ...openDiff, path: commitFiles[i].path })
  const commitNav =
    fileIndex >= 0
      ? {
          index: fileIndex,
          total: commitFiles.length,
          onPrev: fileIndex > 0 ? () => goToFile(fileIndex - 1) : undefined,
          onNext: fileIndex < commitFiles.length - 1 ? () => goToFile(fileIndex + 1) : undefined
        }
      : undefined
  const [hunkBusy, setHunkBusy] = useState(false)
  const [hunkError, setHunkError] = useState<string | null>(null)

  async function runHunk(
    source: 'worktree' | 'staged' | 'discard',
    request: HunkRequest
  ): Promise<void> {
    if (!path || hunkBusy) return
    setHunkBusy(true)
    setHunkError(null)
    try {
      if (source === 'discard') await window.api.local.discardLines(path, request)
      else if (source === 'staged') await window.api.local.unstageHunk(path, request)
      else await window.api.local.stageHunk(path, request)
    } catch (err) {
      setHunkError(errorMessage(err))
    } finally {
      setHunkBusy(false)
      // Status, the diff and the Changes lists read the folder again.
      onChanged()
    }
  }

  // The last file was committed or discarded while the WIP row was selected.
  if (selectedHash === WIP_HASH && wipHead === null && status !== null) setSelectedHash(null)

  const linked = path !== null
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      // A zero height means the tab is hidden. Keep the last real size.
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight)
        setViewportWidth(el.clientWidth)
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [linked])

  // The browser resets a scroll position when the element is detached, which is what a
  // tab change (display: none) and a pane swap (the DOM node moves) both do.
  useLayoutEffect(() => {
    const el = viewport.current
    if (visible && el) el.scrollTop = savedTop.current
  }, [visible, place])

  useEffect(() => {
    if (
      needsNextPage({
        scrollTop,
        viewportHeight,
        rowCount: rows.length,
        done,
        loading,
        error: error !== null
      })
    ) {
      loadMore()
    }
  }, [scrollTop, viewportHeight, rows.length, done, loading, error, loadMore])

  // A reveal request is handled once. While its commit is not loaded yet, more history loads.
  const [handled, setHandled] = useState(0)
  const pending = reveal !== null && visible && reveal.n !== handled
  if (pending) {
    if (rows.some((r) => r.commit.hash === reveal.hash)) {
      setHandled(reveal.n)
      setSelectedHash(reveal.hash)
      setExtentHash(null)
      setPicked(null)
    } else if (done) {
      setHandled(reveal.n) // not in this history: nothing to show
    }
  }
  useEffect(() => {
    if (pending) loadMore()
  }, [pending, rows.length, loadMore])
  useEffect(() => {
    const el = viewport.current
    if (handled === 0 || !el || selectedIndex < 0) return
    el.scrollTop = savedTop.current = scrollToRow(
      selectedIndex,
      el.scrollTop,
      el.clientHeight - END_SPACE
    )
    // Only when a request lands, not on every later selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handled])

  const shown = visibleRange(scrollTop, viewportHeight, rows.length)
  const drawn = rows.slice(shown.start, shown.end)
  const lanes = widestLane(drawn.map((r) => r.width))
  // Column widths for this pane; the graph column follows its lane count until dragged.
  const [refsCol, setRefsCol] = useState(180)
  const [graphCol, setGraphCol] = useState<number | null>(null)
  const spare = viewportWidth - refsCol - ROW_REST
  // Beside an open panel, which shows the date, the message gets the date's place when space is tight.
  const hideDate =
    narrow || (selected !== null && spare - DATE_COL < (graphCol ?? lanesWidth(lanes)))
  const room = spare - (hideDate ? 0 : DATE_COL)
  const graphColWidth = graphCol ?? defaultGraphWidth(lanes, room)

  const selfEmail = status?.email
  const avatars = useMemo(
    () => avatarMap(contributors, { email: selfEmail, avatarUrl: accountAvatar }),
    [contributors, selfEmail, accountAvatar]
  )
  const select = useCallback(
    (hash: string, how: SelectHow) => {
      // The WIP row is not a commit, so it is never one of several.
      if (how === 'toggle' && hash !== WIP_HASH) {
        const current = multi ?? (selected && selected.hash !== WIP_HASH ? [selected.hash] : [])
        const next = toggleHash(current, hash)
        setPicked(next.hashes)
        setSelectedHash(next.anchor)
        setExtentHash(null)
        return
      }
      setPicked(null)
      // Shift with nothing selected yet acts as a plain click.
      if (how === 'range' && selectedHash !== null) setExtentHash(hash)
      else {
        setSelectedHash(hash)
        setExtentHash(null)
      }
    },
    [selectedHash, selected, multi]
  )
  const clearSelection = (): void => {
    setSelectedHash(null)
    setExtentHash(null)
    setPicked(null)
  }
  const pickDisabled = !menuOps
    ? null
    : menuOps.busy
      ? 'Another action is running'
      : menuOps.operationActive
        ? 'Finish or abort the waiting operation first'
        : selection.info === null
          ? 'Checking the commits…'
          : selection.info.onHead.length > 0
            ? `Already on ${menuOps.currentBranch ?? 'HEAD'}: ${selection.info.onHead.length} of these commits`
            : null
  const ghostFor = useCallback(
    (index: number) => laneBranchPill(rows, index, defaultBranch),
    [rows, defaultBranch]
  )

  const [menu, setMenu] = useState<{
    x: number
    y: number
    commit: GraphCommit
    ref: BadgeView | null
  } | null>(null)
  const activateBadge = (badge: BadgeView) => {
    const target = badgeCheckoutTarget(badge)
    if (target && menuOps && !menuOps.busy) menuOps.checkout(target)
  }
  const openMenu = (commit: GraphCommit, at: { x: number; y: number }, ref: BadgeView | null) => {
    // Outside the selection, the right-clicked row becomes the selection.
    if (!multiSet.has(commit.hash)) select(commit.hash, 'one')
    setMenu({ ...at, commit, ref })
  }

  function runAction(action: RefAction, commit: GraphCommit): void {
    if (!menuOps) return
    switch (action.type) {
      case 'checkout-branch':
        return menuOps.checkout({ kind: 'branch', name: action.name })
      case 'checkout-remote':
        return menuOps.checkout({ kind: 'remote', name: action.name })
      case 'checkout-commit':
        return menuOps.checkout({ kind: 'commit', hash: action.hash })
      case 'create-branch':
        return menuOps.createBranch(action.startPoint, commit.hash.slice(0, 7))
      case 'rename-branch':
        return menuOps.renameBranch(action.name)
      case 'delete-branch':
        return menuOps.deleteBranch(action.name)
      case 'delete-remote-branch':
        return menuOps.deleteRemoteBranch(action.name)
      case 'push-branch':
        return menuOps.pushBranch(action.name)
      case 'fast-forward-branch':
        return menuOps.fastForwardBranch(action.name)
      case 'merge':
        return menuOps.merge(action.branch, action.mode)
      case 'cherry-pick':
        return menuOps.cherryPick(action.hash)
      case 'rebase':
        return menuOps.rebase(action.onto)
      case 'rebase-interactive':
        return menuOps.rebaseInteractive(action.base)
      case 'revert':
        return menuOps.revert(action.hash)
      case 'reset':
        return menuOps.reset(action.hash, action.mode)
      case 'create-tag':
        return menuOps.createTag(action.hash)
      case 'bisect-bad':
        return menuOps.bisectPick(action.hash)
      case 'bisect-good':
        return menuOps.bisectStart(action.bad, action.good)
      case 'copy':
        void navigator.clipboard?.writeText(action.text).catch(() => {})
    }
  }

  function wipEntries(): MenuEntry[] {
    if (!menuOps) return []
    return wipActions(status?.entries ?? [], menuOps.operationActive).flatMap((action) => {
      const item: MenuEntry = {
        kind: 'item',
        id: action.id,
        label: action.label,
        danger: action.id === 'discard',
        disabled: menuOps.busy || action.disabled,
        onSelect: () => menuOps.changeFiles(action)
      }
      return action.id === 'stash' || action.id === 'discard'
        ? [{ kind: 'separator', id: `${action.id}-sep` }, item]
        : [item]
    })
  }

  function menuEntries(commit: GraphCommit, ref: BadgeView | null): MenuEntry[] {
    if (commit.hash === WIP_HASH) return wipEntries()
    if (multi && multiSet.has(commit.hash)) {
      return [
        {
          kind: 'item',
          id: 'cherry-pick-many',
          label: `Cherry pick ${multi.length} commits`,
          disabled: pickDisabled !== null,
          onSelect: () => menuOps?.cherryPick(oldestFirst)
        },
        {
          kind: 'item',
          id: 'copy-hashes',
          label: 'Copy hashes',
          onSelect: () =>
            void navigator.clipboard?.writeText(oldestFirst.join('\n')).catch(() => {})
        }
      ]
    }
    const items = refActions(
      ref ? { kind: ref.refKind, name: ref.name, current: ref.current } : null,
      commit.hash,
      menuOps && {
        currentBranch: menuOps.currentBranch,
        isMerge: commit.parents.length > 1,
        operationActive: menuOps.operationActive,
        bisectBad: menuOps.bisectBad
      }
    )
    const entries: MenuEntry[] = refMenuEntries(
      items,
      menuOps?.currentBranch ?? null,
      !!menuOps?.busy,
      (action) => runAction(action, commit),
      ref?.name
    )
    // The checked-out branch and HEAD stay: hiding them would hide where you are.
    const full = ref && !ref.current ? refFullName(ref.refKind, ref.name) : null
    if (full) {
      entries.push(
        { kind: 'separator', id: 'hide-sep' },
        {
          kind: 'item',
          id: 'hide-ref',
          label: 'Hide',
          leading: <Icon name="eye-off" size="sm" />,
          onSelect: () => hidden.setRef(full, true)
        }
      )
    }
    return entries
  }

  function onScroll(): void {
    const el = viewport.current
    if (!el) return
    if (visible && el.clientHeight > 0) savedTop.current = el.scrollTop
    setScrollTop(el.scrollTop)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape' && selectedHash !== null) {
      event.preventDefault()
      clearSelection()
      return
    }
    const pageRows = Math.max(1, Math.floor(viewportHeight / ROW_HEIGHT) - 1)
    // Shift+arrow moves the far end of the range; the anchor stays.
    const extend = event.shiftKey && selectedIndex >= 0
    const extentIndex =
      extentHash === null ? -1 : rows.findIndex((r) => r.commit.hash === extentHash)
    const from = extend && extentIndex >= 0 ? extentIndex : selectedIndex
    const next = moveIndex(event.key, from >= 0 ? from : null, rows.length, pageRows)
    if (next === null) return
    event.preventDefault()
    select(rows[next].commit.hash, extend ? 'range' : 'one')
    const el = viewport.current
    if (el) el.scrollTop = scrollToRow(next, el.scrollTop, el.clientHeight - END_SPACE)
  }

  if (path === null) {
    return (
      <div className={cn(EMPTY, 'flex-1')}>
        <Icon name="git-branch" />
        <p>Not cloned on this computer. Use Clone or Link existing folder above.</p>
      </div>
    )
  }

  const firstLoad = rows.length === 0 && (loading || (!done && error === null))
  const emptyRepo = rows.length === 0 && done && error === null
  const failedFirst = rows.length === 0 && error !== null
  const skeleton = !ready || firstLoad

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-2"
      data-detail={selected ? 'open' : 'closed'}
      data-narrow={narrow ? 'true' : undefined}
    >
      {skeleton ? (
        <div className="absolute inset-0 flex flex-col gap-3.5 overflow-hidden px-2 pt-2">
          <Skeleton height={28} label="Loading commits" className="flex-none" />
          {Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <Skeleton key={i} width={`${90 - ((i * 17) % 40)}%`} className="flex-none" />
          ))}
        </div>
      ) : null}
      {/* Hidden rather than unmounted, so scroll position and selection survive. */}
      <div
        ref={grid}
        className={cn(
          'relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3',
          stillHash !== null && '*:animate-none',
          skeleton && 'invisible'
        )}
        style={
          selected
            ? side
              ? // The graph keeps its minimum, so the panel gives way in a small window.
                {
                  gridTemplateColumns: `minmax(${GRAPH_MIN_WIDTH}px, 1fr) minmax(280px, ${detailWidth}px)`
                }
              : { gridTemplateRows: `minmax(0, 1fr) minmax(160px, ${detailHeight}%)` }
            : undefined
        }
      >
        {emptyRepo ? (
          <div className={EMPTY}>
            <Icon name="git-branch" />
            <p>This repository has no commits yet.</p>
          </div>
        ) : null}
        {failedFirst ? (
          <div className={EMPTY} role="alert">
            <Icon name="alert" />
            <p>Could not read the history: {error}</p>
            <Button onClick={reload}>Try again</Button>
          </div>
        ) : null}

        <div
          className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden [[hidden]]:hidden"
          hidden={rows.length === 0}
        >
          <GraphHeader
            refsWidth={refsCol}
            graphWidth={graphColWidth}
            compact={hideDate}
            onRefsWidth={setRefsCol}
            onGraphWidth={setGraphCol}
          />
          <div
            ref={viewport}
            style={
              {
                '--col-refs': `${refsCol}px`,
                '--col-graph': `${graphColWidth}px`
              } as React.CSSProperties
            }
            className="min-h-0 flex-1 overflow-auto rounded-md -outline-offset-2 focus-visible:outline-2 focus-visible:outline-(--focus-ring)"
            role="listbox"
            aria-label="Commits"
            aria-multiselectable="true"
            aria-activedescendant={selected ? `${idPrefix}-${selected.hash}` : undefined}
            tabIndex={0}
            onScroll={onScroll}
            onKeyDown={onKeyDown}
          >
            <div className="relative" style={{ height: rows.length * ROW_HEIGHT + END_SPACE }}>
              {drawn.map((row, i) => (
                <GraphRowView
                  key={row.commit.hash}
                  id={`${idPrefix}-${row.commit.hash}`}
                  row={row}
                  index={shown.start + i}
                  total={rows.length}
                  lanes={lanes}
                  now={now}
                  defaultBranch={defaultBranch}
                  host={host}
                  ci={ci}
                  compact={hideDate}
                  selected={
                    multi ? multiSet.has(row.commit.hash) : row.commit.hash === selectedHash
                  }
                  wipCount={status?.entries.length}
                  onSelect={select}
                  onMenu={menuOps ? openMenu : undefined}
                  onActivate={menuOps ? activateBadge : undefined}
                  ghostFor={ghostFor}
                  avatars={avatars}
                />
              ))}
            </div>
          </div>
          {error !== null && rows.length > 0 ? (
            <p
              className="m-0 flex flex-none items-center gap-2 rounded-md bg-(--warning-bg) px-3 py-2 text-warning [&_span]:min-w-0 [&_span]:flex-1 [&_span]:wrap-anywhere"
              role="alert"
            >
              <Icon name="alert" size="sm" />
              <span>Could not load more commits: {error}</span>
              <Button onClick={loadMore}>Try again</Button>
            </p>
          ) : null}
        </div>

        {/* Absolute, so it takes no grid cell: it covers the gap before the panel. */}
        {selected && drawnPanel.size > 0 ? (
          side ? (
            <ResizeHandle
              edge="left"
              label="Resize details panel"
              className="absolute inset-y-0 z-10 w-3"
              style={{ right: drawnPanel.size }}
              min={PANEL_SIZES.detailWidth.min}
              max={Math.max(PANEL_SIZES.detailWidth.min, drawnPanel.max)}
              value={drawnPanel.size}
              onChange={setDetailWidth}
              onReset={() => setDetailWidth(PANEL_SIZES.detailWidth.initial)}
            />
          ) : (
            <ResizeHandle
              edge="top"
              label="Resize details panel"
              className="absolute inset-x-0 z-10 h-3"
              style={{ bottom: drawnPanel.size }}
              min={160}
              max={Math.max(160, drawnPanel.max)}
              value={drawnPanel.size}
              onChange={(px) => setDetailHeight((px / drawnPanel.area) * 100)}
              onReset={() => setDetailHeight(PANEL_SIZES.detailHeight.initial)}
            />
          )
        ) : null}
        {multi ? (
          <MultiCommitPanel
            commits={multiCommits}
            info={selection.info}
            error={selection.error}
            avatars={avatars}
            onPick={(hash) => select(hash, 'one')}
            onOpenFile={(file) =>
              setDiffFile({
                source: 'commit',
                hash: multi[0],
                // Picked one by one: only their own changes, not those of the commits in between.
                ...(picked ? { commits: oldestFirst } : { from: oldestFirst[0] }),
                path: file
              })
            }
            onClose={clearSelection}
            cherryPick={
              menuOps
                ? { disabled: pickDisabled, run: () => menuOps.cherryPick(oldestFirst) }
                : undefined
            }
          />
        ) : null}
        {selectedCommit ? (
          <CommitDetailPanel
            key={selectedCommit.hash}
            commit={selectedCommit}
            state={detail}
            defaultBranch={defaultBranch}
            avatars={avatars}
            onClose={clearSelection}
            onOpenFile={(file) =>
              setDiffFile({ source: 'commit', hash: selectedCommit.hash, path: file })
            }
          />
        ) : null}
        {/* Always mounted, so a commit message being written survives selecting a commit. */}
        <ChangesPanel
          path={path}
          hidden={!wipSelected}
          status={status}
          loading={statusState.loading}
          error={statusState.error}
          reload={statusState.reload}
          onChanged={onChanged}
          onOpenFile={(source, file) => setDiffFile({ source, path: file })}
          onResolveFile={(file) => onResolveConflict?.(file)}
          onClose={() => setSelectedHash(null)}
        />
        {menu && menuOps ? (
          <Menu
            // A new menu for each place, so it opens at the pointer and not where the last one was.
            key={`${menu.x}:${menu.y}`}
            label={menu.commit.hash === WIP_HASH ? 'Uncommitted changes' : 'Commit actions'}
            at={{ x: menu.x, y: menu.y }}
            entries={menuEntries(menu.commit, menu.ref)}
            onClose={() => setMenu(null)}
          />
        ) : null}
        {openDiff ? (
          <Modal
            label={
              openDiff.source === 'commit'
                ? openDiff.from || openDiff.commits
                  ? `Changes in ${multi?.length ?? 0} commits`
                  : `Changes in commit ${openDiff.hash?.slice(0, 7)}`
                : `${openDiff.source === 'staged' ? 'Staged' : 'Unstaged'} changes`
            }
            className="h-[calc(100vh-96px)] w-[calc(100vw-48px)]"
            onClose={() => setDiffFile(null)}
          >
            {hunkError ? (
              <div className="p-4">
                <ErrorBanner onDismiss={() => setHunkError(null)}>{hunkError}</ErrorBanner>
              </div>
            ) : null}
            <DiffView
              path={openDiff.path}
              onClose={() => setDiffFile(null)}
              subtitle={
                openDiff.source === 'commit'
                  ? openDiff.from
                    ? `${openDiff.from.slice(0, 7)}..${openDiff.hash?.slice(0, 7)}`
                    : openDiff.commits
                      ? `${openDiff.commits.length} selected commits, oldest first`
                      : openDiff.hash?.slice(0, 7)
                  : openDiff.source === 'staged'
                    ? 'Staged'
                    : 'Unstaged'
              }
              nav={commitNav}
              state={diff}
              onHistory={
                onOpenHistory
                  ? () => {
                      setDiffFile(null)
                      onOpenHistory(
                        openDiff.path,
                        openDiff.source === 'commit' ? (openDiff.hash ?? null) : null
                      )
                    }
                  : undefined
              }
              hunkAction={
                openDiff.source !== 'commit' &&
                canStageHunks(
                  status?.entries.find((e) => e.path === openDiff.path),
                  openDiff.source
                )
                  ? {
                      label: openDiff.source === 'staged' ? 'Unstage hunk' : 'Stage hunk',
                      busy: hunkBusy,
                      lineDirection: openDiff.source === 'staged' ? 'unstage' : 'stage',
                      onRun: (index, fingerprint, lines) =>
                        void runHunk(openDiff.source as 'worktree' | 'staged', {
                          path: openDiff.path,
                          source: openDiff.source as 'worktree' | 'staged',
                          index,
                          fingerprint,
                          ...(lines ? { lines } : {})
                        }),
                      onDiscard:
                        openDiff.source === 'worktree'
                          ? (index, fingerprint, lines) =>
                              void runHunk('discard', {
                                path: openDiff.path,
                                source: 'worktree',
                                index,
                                fingerprint,
                                lines
                              })
                          : undefined
                    }
                  : undefined
              }
            />
          </Modal>
        ) : null}
      </div>
    </div>
  )
}
