import { ResizeHandle } from '../ui/ResizeHandle'

export const MIN_REFS = 96
export const MIN_GRAPH = 72
export const MAX_COL = 480

const handle = 'absolute inset-y-0 -right-2 z-10 w-3'

// No overflow clipping here: the divider sits half outside the cell, in the gap.
const cell = 'relative flex-none'

interface GraphHeaderProps {
  refsWidth: number
  graphWidth: number
  /** No author or date column, as in the rows. */
  compact: boolean
  onRefsWidth: (width: number) => void
  onGraphWidth: (width: number) => void
}

/** Column titles over the commit rows. It repeats the row's gaps and widths so they line up. */
export function GraphHeader({
  refsWidth,
  graphWidth,
  compact,
  onRefsWidth,
  onGraphWidth
}: GraphHeaderProps) {
  return (
    <div className="flex h-7 flex-none items-center gap-2 rounded-md bg-muted pr-3 pl-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase select-none">
      <span className={cell} style={{ width: refsWidth }}>
        <span className="block truncate">Branch / tag</span>
        <ResizeHandle
          grip
          edge="right"
          label="Resize branch / tag column"
          className={handle}
          min={MIN_REFS}
          max={MAX_COL}
          value={refsWidth}
          onChange={onRefsWidth}
        />
      </span>
      <span className={cell} style={{ width: graphWidth }}>
        <span className="block truncate">Graph</span>
        <ResizeHandle
          grip
          edge="right"
          label="Resize graph column"
          className={handle}
          min={MIN_GRAPH}
          max={MAX_COL}
          value={graphWidth}
          onChange={onGraphWidth}
        />
      </span>
      <span className="min-w-0 flex-[1_0_12ch] truncate">Commit message</span>
      {compact ? null : <span className="w-19 flex-none truncate">Date</span>}
      <span className="w-14 flex-none truncate">SHA</span>
    </div>
  )
}
