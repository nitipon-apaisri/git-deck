// Pure: the layout and the checkbox logic of the A | B merge view, so tests run it without a DOM.
import type { ResolvedLine } from '../../../shared/conflict'
import type { ConflictChoice, ConflictFile } from '../../../shared/types'
import { displayLine } from './conflictView'

export type MergeSide = 'ours' | 'theirs'

/** One line of one side: its index in that side's text (0-based), or a filler that pads a hunk. */
export type Cell = { line: number } | null

export interface MergeRow {
  a: Cell
  b: Cell
  /** The conflict this row belongs to, `null` for text both sides share. */
  region: number | null
  /** The first row of a conflict: it carries the checkboxes. */
  first: boolean
}

export interface MergeLayout {
  /** Each side's lines, as the file would read with that side taken everywhere. */
  a: string[]
  b: string[]
  rows: MergeRow[]
  /** The row each conflict starts on. */
  starts: number[]
}

/**
 * Lines A and B up row for row: shared text sits side by side, and the shorter side of a conflict
 * is padded with fillers. A conflict empty on both sides still gets one row, for its checkboxes.
 */
export function mergeLayout(file: ConflictFile): MergeLayout {
  const a: string[] = []
  const b: string[] = []
  const rows: MergeRow[] = []
  const starts: number[] = []
  for (const segment of file.segments ?? []) {
    if (segment.type === 'text') {
      for (const text of segment.lines) {
        rows.push({ a: { line: a.length }, b: { line: b.length }, region: null, first: false })
        a.push(displayLine(text))
        b.push(displayLine(text))
      }
      continue
    }
    const region = starts.length
    starts.push(rows.length)
    const height = Math.max(1, segment.ours.length, segment.theirs.length)
    for (let i = 0; i < height; i++) {
      rows.push({
        a: i < segment.ours.length ? { line: a.length + i } : null,
        b: i < segment.theirs.length ? { line: b.length + i } : null,
        region,
        first: i === 0
      })
    }
    a.push(...segment.ours.map(displayLine))
    b.push(...segment.theirs.map(displayLine))
  }
  return { a, b, rows, starts }
}

/** Which boxes a choice ticks. The ancestor or edited text ticks neither. */
export function checksOf(choice: ConflictChoice): Record<MergeSide, boolean> {
  return {
    ours: choice === 'ours' || choice === 'both',
    theirs: choice === 'theirs' || choice === 'both'
  }
}

function choiceOf(checks: Record<MergeSide, boolean>): ConflictChoice {
  if (checks.ours && checks.theirs) return 'both'
  if (checks.ours) return 'ours'
  if (checks.theirs) return 'theirs'
  return null
}

/** Ticking or unticking one side's box. Both ticked is A, then B. */
export function toggleSide(choice: ConflictChoice, side: MergeSide): ConflictChoice {
  const checks = checksOf(choice)
  return choiceOf({ ...checks, [side]: !checks[side] })
}

/** A pane header's box: ticked when every conflict takes that side, mixed when some do. */
export function sideState(choices: ConflictChoice[], side: MergeSide): boolean | 'mixed' {
  const n = choices.filter((c) => checksOf(c)[side]).length
  return n === 0 ? false : n === choices.length ? true : 'mixed'
}

/** The header box: takes the side for every conflict, or, when all already do, drops it. */
export function toggleSideAll(choices: ConflictChoice[], side: MergeSide): ConflictChoice[] {
  const on = sideState(choices, side) !== true
  return choices.map((c) => choiceOf({ ...checksOf(c), [side]: on }))
}

/**
 * The Output line a conflict starts at, to scroll to it. A conflict that resolved to no lines
 * points at the line after it.
 */
export function outputStart(lines: ResolvedLine[], region: number): number {
  const at = lines.findIndex((l) => l.region !== null && l.region >= region)
  if (at >= 0) return at
  return Math.max(0, lines.length - 1)
}
