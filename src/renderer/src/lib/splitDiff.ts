import type { DiffLine } from '../../../shared/types'

/** One row of the side-by-side view. A `null` side is blank filler. */
export interface SplitRow {
  left: DiffLine | null
  right: DiffLine | null
}

/**
 * Pairs a hunk's lines for two columns: context and notes on both sides; a run of removed lines
 * sits next to the run of added lines that follows it, row by row, the shorter side padded blank.
 */
export function pairLines(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.type === 'context' || line.type === 'note') {
      rows.push({ left: line, right: line })
      i++
      continue
    }
    const dels: DiffLine[] = []
    const adds: DiffLine[] = []
    while (i < lines.length && lines[i].type === 'del') dels.push(lines[i++])
    while (i < lines.length && lines[i].type === 'add') adds.push(lines[i++])
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
      rows.push({ left: dels[k] ?? null, right: adds[k] ?? null })
    }
  }
  return rows
}
