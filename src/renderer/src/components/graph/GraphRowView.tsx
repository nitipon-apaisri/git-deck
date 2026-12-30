import { memo, useState, type MouseEvent } from 'react'
import type { GraphRow } from '@shared/graph-layout'
import type { AccountType, GraphCommit } from '@shared/types'
import {
  NODE_RADIUS,
  ROW_HEIGHT,
  authorLabel,
  type BadgeView,
  type BranchCheck,
  type RefPill,
  commitDateText,
  commitDateTitle,
  edgePath,
  graphWidth,
  isHeadCommit,
  isWipHash,
  laneTone,
  laneX,
  refPills
} from '../../lib/graphView'
import { avatarFor } from '../../lib/commitAvatar'
import type { SelectHow } from '../../lib/graphSelection'
import { shortHash } from '../../lib/repoView'
import { Avatar, Icon } from '../ui'
import { RefPills } from './RefPills'

// One stroke or fill per lane colour: laneTone() gives 1 to 6.
const LINES = [
  '',
  '[stroke:var(--lane-1)]',
  '[stroke:var(--lane-2)]',
  '[stroke:var(--lane-3)]',
  '[stroke:var(--lane-4)]',
  '[stroke:var(--lane-5)]',
  '[stroke:var(--lane-6)]'
] as const
const NODES = [
  '',
  '[fill:var(--lane-1)]',
  '[fill:var(--lane-2)]',
  '[fill:var(--lane-3)]',
  '[fill:var(--lane-4)]',
  '[fill:var(--lane-5)]',
  '[fill:var(--lane-6)]'
] as const
// The band behind message to hash takes its colour from the lane; 0 is neutral.
const BANDS = [
  '[--band:var(--text)]',
  '[--band:var(--lane-1)]',
  '[--band:var(--lane-2)]',
  '[--band:var(--lane-3)]',
  '[--band:var(--lane-4)]',
  '[--band:var(--lane-5)]',
  '[--band:var(--lane-6)]'
] as const
// The tint sits behind the graph column only, drawn on a ::before inset 2px top and bottom so rows read
// as separate bands while the lane SVG keeps the full row height and stays aligned with the pills.
const BAND =
  "relative isolate flex-none self-stretch overflow-hidden before:absolute before:inset-x-0 before:inset-y-0.5 before:-z-10 before:border-r-2 before:border-(--band) before:bg-[color-mix(in_srgb,var(--band)_14%,transparent)] before:transition-[background-color] before:duration-(--motion-fast) before:ease-(--ease-out) before:content-[''] group-hover:before:bg-[color-mix(in_srgb,var(--band)_20%,transparent)] group-data-[selected=true]:before:bg-[color-mix(in_srgb,var(--band)_30%,transparent)]"
// Hover and selection tint start after the refs column, so the branch pills sit on the plain background.
const ROW =
  "absolute inset-x-0 group isolate flex cursor-pointer items-center gap-2 pr-3 pl-2 whitespace-nowrap before:absolute before:inset-y-0.5 before:right-0 before:left-[calc(var(--col-refs)+1.5rem)] before:-z-10 before:rounded-r-md before:transition-[background-color] before:duration-(--motion-fast) before:ease-(--ease-out) before:content-[''] hover:before:bg-accent data-[selected=true]:before:bg-(--selection)"
const LINE = '[fill:none] [stroke-width:2]'

const howOf = (event: MouseEvent): SelectHow =>
  event.shiftKey ? 'range' : event.metaKey || event.ctrlKey ? 'toggle' : 'one'

interface GraphRowViewProps {
  row: GraphRow
  index: number
  total: number
  /** Lane count of the widest row being drawn, so every graph column lines up. */
  lanes: number
  now: number
  defaultBranch: string
  /** The repo's host, for the remote mark on a branch. */
  host: AccountType | null
  ci?: BranchCheck
  /** No author or date column. */
  compact: boolean
  selected: boolean
  /** Changed files, for the "// WIP" row. */
  wipCount?: number
  id: string
  onSelect: (hash: string, how: SelectHow) => void
  /** Right-click on the row (`ref` null) or on one of its badges. Absent when nothing is offered. */
  onMenu?: (commit: GraphCommit, at: { x: number; y: number }, ref: BadgeView | null) => void
  /** Double-click on a badge. Absent: badges do nothing. */
  onActivate?: (badge: BadgeView) => void
  /** The branch a commit with no refs sits on, by row index. Called on hover only. */
  ghostFor?: (index: number) => RefPill | null
  /** Host avatars by lower-cased author email. */
  avatars?: ReadonlyMap<string, string>
}

/** Lane drawing for one row: lines first, then the node on top. */
function Lanes({
  row,
  lanes,
  link,
  who
}: {
  row: GraphRow
  lanes: number
  link?: boolean
  /** Author, for the avatar that replaces the node of an ordinary commit. */
  who?: { name: string; email: string; title: string; src?: string }
}) {
  const head = isHeadCommit(row.commit.refs)
  const wip = isWipHash(row.commit.hash)
  const x = laneX(row.lane)
  const mid = ROW_HEIGHT / 2
  // A merge or a commit without an author stays a dot; the rest show their author's avatar.
  const avatar = who && !wip && row.commit.parents.length < 2
  return (
    <div className={`relative ${BANDS[laneTone(row.color)]}`}>
      <svg
        className="block flex-none"
        width={graphWidth(lanes)}
        height={ROW_HEIGHT}
        viewBox={`0 0 ${graphWidth(lanes)} ${ROW_HEIGHT}`}
        aria-hidden="true"
      >
        {link ? (
          <line
            className={`[stroke-width:2] ${LINES[laneTone(row.color)]}`}
            x1={0}
            y1={mid}
            x2={x}
            y2={mid}
          />
        ) : null}
        {row.edges
          .filter((e) => e.part === 'through')
          .map((e, i) => (
            <path key={`t${i}`} className={`${LINE} ${LINES[laneTone(e.color)]}`} d={edgePath(e)} />
          ))}
        {row.edges
          .filter((e) => e.part !== 'through')
          .map((e, i) => (
            <path
              key={`c${i}`}
              className={`${LINE} ${LINES[laneTone(e.color)]}${wip ? ' [stroke-dasharray:3_3]' : ''}`}
              d={edgePath(e)}
            />
          ))}
        {wip ? (
          <circle
            className={`[fill:var(--island)] [stroke-width:2] [stroke-dasharray:3_2] ${LINES[laneTone(row.color)]}`}
            cx={x}
            cy={mid}
            r={NODE_RADIUS}
          />
        ) : avatar ? null : head ? (
          <circle
            className="[fill:var(--island)] [stroke-width:2] [stroke:var(--lane-1)]"
            cx={x}
            cy={mid}
            r={NODE_RADIUS}
          />
        ) : (
          <circle className={NODES[laneTone(row.color)]} cx={x} cy={mid} r={NODE_RADIUS} />
        )}
      </svg>
      {avatar ? (
        <span
          className="absolute grid size-4.5 place-items-center rounded-full ring-2 ring-(--band)"
          style={{ left: x - 9, top: (ROW_HEIGHT - 18) / 2 }}
          title={who.title}
        >
          <Avatar name={who.name} seed={who.email || who.name} src={who.src} size={18} />
        </span>
      ) : null}
    </div>
  )
}

function GraphRowViewBase({
  row,
  index,
  total,
  lanes,
  now,
  defaultBranch,
  host,
  ci,
  compact,
  selected,
  wipCount = 0,
  id,
  onSelect,
  onMenu,
  onActivate,
  ghostFor,
  avatars
}: GraphRowViewProps) {
  const { commit } = row
  const [hovered, setHovered] = useState(false)
  if (isWipHash(commit.hash)) {
    return (
      <div
        id={id}
        className={ROW}
        role="option"
        aria-selected={selected}
        aria-posinset={index + 1}
        aria-setsize={total}
        data-selected={selected ? 'true' : undefined}
        style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
        onClick={(event) => onSelect(commit.hash, howOf(event))}
        // Shift+click grows the selection; stop the browser selecting text as well.
        onMouseDown={(event) => event.shiftKey && event.preventDefault()}
        onContextMenu={
          onMenu
            ? (event) => {
                event.preventDefault()
                onMenu(commit, { x: event.clientX, y: event.clientY }, null)
              }
            : undefined
        }
      >
        <span className="w-(--col-refs) flex-none overflow-hidden">
          <span className="hash rounded-md border border-dashed border-border px-2 text-[12px] leading-5 text-muted-foreground">
            // WIP
          </span>
        </span>
        <div className={`${BAND} ${BANDS[0]} w-(--col-graph)`}>
          <Lanes row={row} lanes={lanes} />
        </div>
        <span
          className="inline-flex items-center gap-1 text-[12px] text-(--warning-text)"
          title={`${wipCount} changed ${wipCount === 1 ? 'file' : 'files'}`}
        >
          <Icon name="edit" size="xs" />
          {wipCount}
          <span className="sr-only"> changed {wipCount === 1 ? 'file' : 'files'}, uncommitted</span>
        </span>
      </div>
    )
  }
  const author = authorLabel(commit.author, commit.email)
  const pills = refPills(commit.refs, defaultBranch)
  const ghost = hovered && pills.length === 0 && ghostFor ? ghostFor(index) : null
  return (
    <div
      id={id}
      className={ROW}
      role="option"
      aria-selected={selected}
      aria-posinset={index + 1}
      aria-setsize={total}
      data-selected={selected ? 'true' : undefined}
      style={{ top: index * ROW_HEIGHT, height: ROW_HEIGHT }}
      onClick={(event) => onSelect(commit.hash, howOf(event))}
      // Shift+click grows the selection; stop the browser selecting text as well.
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onContextMenu={
        onMenu
          ? (event) => {
              event.preventDefault()
              onMenu(commit, { x: event.clientX, y: event.clientY }, null)
            }
          : undefined
      }
    >
      <RefPills
        pills={pills}
        ghost={ghost}
        tone={laneTone(row.color)}
        host={host}
        ci={ci}
        onActivate={onActivate}
        onMenu={
          onMenu
            ? (event, badge) => {
                event.preventDefault()
                event.stopPropagation()
                onMenu(commit, { x: event.clientX, y: event.clientY }, badge)
              }
            : undefined
        }
      />
      <div
        className={`${BAND} ${BANDS[laneTone(row.color)]} w-(--col-graph)`}
        title={pills.map((p) => p.title).join('\n') || undefined}
      >
        <Lanes
          row={row}
          lanes={lanes}
          link={pills.length > 0}
          who={{
            name: author,
            email: commit.email,
            title: commit.email ? `${author} <${commit.email}>` : author,
            src: avatars ? avatarFor(commit.email, avatars) : undefined
          }}
        />
      </div>
      <span className="min-w-0 flex-[1_0_12ch] truncate" title={commit.subject}>
        {commit.subject || '(no message)'}
      </span>
      {compact ? null : (
        <>
          <span
            className="w-19 flex-none text-[12px] text-muted-foreground"
            title={commitDateTitle(commit.date)}
          >
            {commitDateText(commit.date, now)}
          </span>
        </>
      )}
      <span className="hash w-14 flex-none text-[12px] text-muted-foreground">
        {shortHash(commit.hash)}
      </span>
    </div>
  )
}

/** Memoised: scrolling redraws only the rows that entered the window. */
export const GraphRowView = memo(GraphRowViewBase)
