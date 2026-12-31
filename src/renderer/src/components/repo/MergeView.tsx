import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import * as Checkbox from '@radix-ui/react-checkbox'
import { useVirtualizer } from '@tanstack/react-virtual'
import { cn } from '@/lib/cn'
import type { LineOrigin } from '@shared/conflict'
import type { ConflictChoice, ConflictFile, SideLabels } from '@shared/types'
import {
  choiceText,
  displayLine,
  editStart,
  previewLines,
  regionsIn,
  sideTitle
} from '../../lib/conflictView'
import { highlightLines, languageOf } from '../../lib/highlight'
import {
  checksOf,
  mergeLayout,
  outputStart,
  sideState,
  toggleSide,
  toggleSideAll,
  type MergeRow,
  type MergeSide
} from '../../lib/mergeView'
import { Badge, Button, IconButton, Textarea } from '../ui'

/** Row height in px: `leading-4.5` at 12px. Fixed, so the panes can be virtualised. */
const ROW = 18
/** Space for the gutter (box, number) and padding, beyond the longest line. */
const GUTTER = '6rem'

// Full class strings, so Tailwind sees them.
const SIDE: Record<
  MergeSide,
  { letter: string; tile: string; hunk: string; box: string; text: string }
> = {
  ours: {
    letter: 'A',
    tile: 'bg-(--ours-bg) text-(--ours-text)',
    hunk: 'bg-(--ours-bg) shadow-[inset_2px_0_0_var(--ours)]',
    box: 'data-[state=checked]:border-(--ours-text) data-[state=checked]:bg-(--ours-text) data-[state=indeterminate]:border-(--ours-text) data-[state=indeterminate]:bg-(--ours-text)',
    text: 'text-(--ours-text)'
  },
  theirs: {
    letter: 'B',
    tile: 'bg-(--theirs-bg) text-(--theirs-text)',
    hunk: 'bg-(--theirs-bg) shadow-[inset_2px_0_0_var(--theirs)]',
    box: 'data-[state=checked]:border-(--theirs-text) data-[state=checked]:bg-(--theirs-text) data-[state=indeterminate]:border-(--theirs-text) data-[state=indeterminate]:bg-(--theirs-text)',
    text: 'text-(--theirs-text)'
  }
}

const FILLER =
  'bg-[repeating-linear-gradient(135deg,var(--line)_0_1px,transparent_1px_6px)] shadow-[inset_2px_0_0_var(--line)]'

interface Mark {
  letter: string
  row: string
  /** The solid colour the legend shows for it. */
  swatch: string
  /** Also read out by screen readers, so the origin never rests on colour alone. */
  name: string
}

/** How Output marks each origin. Plain file text has no mark. */
function markOf(origin: LineOrigin, labels: SideLabels): Mark | null {
  switch (origin) {
    case 'text':
      return null
    case 'ours':
      return {
        letter: 'A',
        row: SIDE.ours.hunk,
        swatch: 'bg-(--ours)',
        name: `From ${labels.ours}`
      }
    case 'theirs':
      return {
        letter: 'B',
        row: SIDE.theirs.hunk,
        swatch: 'bg-(--theirs)',
        name: `From ${labels.theirs}`
      }
    case 'base':
      return {
        letter: 'C',
        row: 'bg-secondary shadow-[inset_2px_0_0_var(--text-muted)]',
        swatch: 'bg-muted-foreground',
        name: 'From the common ancestor'
      }
    case 'edited':
      return {
        letter: 'E',
        row: 'bg-secondary shadow-[inset_2px_0_0_var(--text-muted)]',
        swatch: 'bg-muted-foreground',
        name: 'Edited by hand'
      }
    case 'open':
      return {
        letter: '!',
        row: 'bg-(--warning-bg) shadow-[inset_2px_0_0_var(--warning-text)]',
        swatch: 'bg-(--warning-text)',
        name: 'Not resolved'
      }
  }
}

const SCROLLER =
  'min-h-0 flex-1 overflow-auto bg-background font-mono text-[12px] leading-4.5 whitespace-pre [tab-size:4] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring)'

/** The longest line, in `ch`, with a tab counted as its 4 columns. */
const widest = (lines: string[]): number =>
  lines.reduce((w, l) => Math.max(w, l.length + 3 * (l.split('\t').length - 1)), 0)

interface SideBoxProps {
  side: MergeSide
  checked: boolean | 'mixed'
  label: string
  disabled: boolean
  onToggle: () => void
}

function SideBox({ side, checked, label, disabled, onToggle }: SideBoxProps) {
  return (
    <Checkbox.Root
      checked={checked === 'mixed' ? 'indeterminate' : checked}
      onCheckedChange={onToggle}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        'grid size-3.5 flex-none cursor-pointer place-items-center rounded-[3px] border border-(--border-strong) bg-transparent text-(--window) disabled:cursor-default disabled:opacity-45',
        SIDE[side].box
      )}
    >
      <Checkbox.Indicator className="leading-none">
        {checked === 'mixed' ? (
          <span className="block h-0.5 w-2 rounded-full bg-current" />
        ) : (
          <svg viewBox="0 0 12 12" className="size-2.5" aria-hidden>
            <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        )}
      </Checkbox.Indicator>
    </Checkbox.Root>
  )
}

interface PaneProps {
  side: MergeSide
  title: string
  lines: string[]
  html: string[]
  rows: MergeRow[]
  choices: ConflictChoice[]
  current: number
  disabled: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  onScroll: () => void
  onPick: (region: number) => void
  onToggle: (region: number) => void
  onToggleAll: () => void
}

/** One side's whole file, its conflicts tinted, row-aligned with the other side. */
function Pane({
  side,
  title,
  lines,
  html,
  rows,
  choices,
  current,
  disabled,
  scrollRef,
  onScroll,
  onPick,
  onToggle,
  onToggleAll
}: PaneProps) {
  const look = SIDE[side]
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 20
  })
  const width = useMemo(() => widest(lines), [lines])
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      aria-label={`${look.letter}: ${title}`}
    >
      <div className="flex flex-none items-center gap-2 border-b border-border bg-card px-2 py-1.5 text-[12px]">
        <SideBox
          side={side}
          checked={sideState(choices, side)}
          label={`Take ${title} for every conflict`}
          disabled={disabled}
          onToggle={onToggleAll}
        />
        <span
          className={cn(
            'grid size-5 flex-none place-items-center rounded-(--radius-xs) font-semibold',
            look.tile
          )}
          aria-hidden
        >
          {look.letter}
        </span>
        <span className={cn('min-w-0 truncate font-semibold', look.text)} title={title}>
          {title}
        </span>
      </div>
      <div
        ref={scrollRef}
        className={SCROLLER}
        tabIndex={0}
        aria-label={`${title}, the whole file`}
        onScroll={onScroll}
      >
        <div
          className="relative min-w-full"
          style={{ height: virtual.getTotalSize(), width: `calc(${width}ch + ${GUTTER})` }}
        >
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index]
            const cell = row[side === 'ours' ? 'a' : 'b']
            const region = row.region
            const choice = region === null ? null : (choices[region] ?? null)
            const taken = checksOf(choice)[side]
            // The other side was taken: this hunk is left out, so it is dimmed.
            const dropped = region !== null && choice !== null && !taken
            return (
              <div
                key={item.key}
                className={cn(
                  'absolute top-0 right-0 left-0 flex',
                  region !== null && (cell ? look.hunk : FILLER),
                  region !== null && 'cursor-pointer'
                )}
                style={{ height: ROW, transform: `translateY(${item.start}px)` }}
                onClick={region !== null ? () => onPick(region) : undefined}
              >
                <span
                  className={cn(
                    'grid w-6 flex-none place-items-center select-none',
                    region !== null && region === current && 'bg-(--selection)'
                  )}
                >
                  {row.first && region !== null ? (
                    <SideBox
                      side={side}
                      checked={taken}
                      label={`Take ${title} for conflict ${region + 1}`}
                      disabled={disabled}
                      onToggle={() => onToggle(region)}
                    />
                  ) : null}
                </span>
                <span
                  className="w-10 flex-none pr-2 text-right text-muted-foreground select-none"
                  aria-hidden
                >
                  {cell ? cell.line + 1 : ''}
                </span>
                {cell ? (
                  <span
                    className={cn('pr-3 pl-2', dropped && 'opacity-45')}
                    // Safe: highlightLines escapes the file text.
                    dangerouslySetInnerHTML={{ __html: html[cell.line] || ' ' }}
                  />
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

interface MergeViewProps {
  file: ConflictFile
  choices: ConflictChoice[]
  disabled: boolean
  onChoose: (index: number, choice: ConflictChoice) => void
  onChoices: (next: ConflictChoice[]) => void
}

/**
 * The A | B merge view: both sides as whole files, row-aligned and scrolling together, a box per
 * conflict on each side, and Output (the file as it would be saved) below.
 */
export function MergeView({ file, choices, disabled, onChoose, onChoices }: MergeViewProps) {
  const { labels } = file
  const eol = file.eol ?? '\n'
  const regions = useMemo(() => regionsIn(file), [file])
  const layout = useMemo(() => mergeLayout(file), [file])
  const language = languageOf(file.path)
  const aHtml = useMemo(() => highlightLines(layout.a, language), [layout, language])
  const bHtml = useMemo(() => highlightLines(layout.b, language), [layout, language])
  const output = useMemo(() => previewLines(file, choices), [file, choices])
  const outputText = useMemo(() => output.map((l) => displayLine(l.text)), [output])
  const outputHtml = useMemo(() => highlightLines(outputText, language), [outputText, language])
  const outputWidth = useMemo(() => widest(outputText), [outputText])

  const [current, setCurrent] = useState(0)
  const [draft, setDraft] = useState<string | null>(null)
  const aRef = useRef<HTMLDivElement>(null)
  const bRef = useRef<HTMLDivElement>(null)
  const outRef = useRef<HTMLDivElement>(null)

  const outVirtual = useVirtualizer({
    count: output.length,
    getScrollElement: () => outRef.current,
    estimateSize: () => ROW,
    overscan: 20
  })

  // Output follows the current conflict, and the choice made in it.
  useEffect(() => {
    if (output.length > 0)
      outVirtual.scrollToIndex(outputStart(output, current), { align: 'center' })
    // The virtualizer object is new each render; following it would scroll on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, output])

  function syncFrom(from: HTMLDivElement | null, to: HTMLDivElement | null): void {
    if (from && to && to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop
  }

  function pick(region: number): void {
    if (region !== current) setDraft(null)
    setCurrent(region)
  }

  function go(region: number): void {
    if (region < 0 || region >= regions.length) return
    pick(region)
    // Both panes are the same height, row for row: scrolling one moves the other.
    const top = layout.starts[region] * ROW
    const pane = aRef.current
    if (pane) pane.scrollTop = Math.max(0, top - pane.clientHeight / 2 + ROW)
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    go(current + (event.key === 'ArrowUp' ? -1 : 1))
  }

  const region = regions[current]
  const choice = choices[current] ?? null
  const ours = sideTitle(labels.ours, regions[0]?.oursLabel ?? '')
  const theirs = sideTitle(labels.theirs, regions[0]?.theirsLabel ?? '')

  const pane = (side: MergeSide) => ({
    side,
    rows: layout.rows,
    choices,
    current,
    disabled,
    onPick: pick,
    onToggle: (r: number) => {
      pick(r)
      onChoose(r, toggleSide(choices[r] ?? null, side))
    },
    onToggleAll: () => onChoices(toggleSideAll(choices, side))
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" onKeyDown={onKeyDown}>
      <div className="grid min-h-0 flex-55 grid-cols-2 overflow-hidden rounded-md border border-border">
        <Pane
          {...pane('ours')}
          title={ours}
          lines={layout.a}
          html={aHtml}
          scrollRef={aRef}
          onScroll={() => syncFrom(aRef.current, bRef.current)}
        />
        <div className="flex min-h-0 min-w-0 border-l border-border">
          <Pane
            {...pane('theirs')}
            title={theirs}
            lines={layout.b}
            html={bHtml}
            scrollRef={bRef}
            onScroll={() => syncFrom(bRef.current, aRef.current)}
          />
        </div>
      </div>

      <div className="flex flex-none flex-wrap items-center gap-2 text-[12px]">
        <IconButton
          label="Previous conflict (Alt+Up)"
          icon="arrow-up"
          disabled={current === 0}
          onClick={() => go(current - 1)}
        />
        <IconButton
          label="Next conflict (Alt+Down)"
          icon="arrow-down"
          disabled={current >= regions.length - 1}
          onClick={() => go(current + 1)}
        />
        <span className="font-semibold" role="status">
          Conflict {current + 1} of {regions.length}
        </span>
        <Badge
          tone={
            choice === 'ours' || choice === 'theirs'
              ? choice
              : choice === null
                ? 'warning'
                : 'neutral'
          }
        >
          {choiceText(choice, labels)}
        </Badge>
        <span className="flex-1" />
        {region?.base ? (
          <Button
            aria-pressed={choice === 'base'}
            className={cn(choice === 'base' && 'bg-accent')}
            disabled={disabled}
            onClick={() => onChoose(current, 'base')}
          >
            Use the ancestor
          </Button>
        ) : null}
        <Button
          variant="ghost"
          icon="edit"
          disabled={disabled || draft !== null || !region}
          onClick={() => region && setDraft(editStart(region, choice, eol))}
        >
          Edit
        </Button>
        {choice !== null ? (
          <Button variant="ghost" disabled={disabled} onClick={() => onChoose(current, null)}>
            Undo
          </Button>
        ) : null}
      </div>

      {draft !== null ? (
        <div className="flex flex-none flex-col gap-2">
          <Textarea
            aria-label={`Edited result for conflict ${current + 1}`}
            className="font-mono text-[12px] leading-4.5"
            rows={Math.min(10, Math.max(3, draft.split('\n').length + 1))}
            value={draft}
            spellCheck={false}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              icon="check"
              disabled={disabled}
              onClick={() => {
                onChoose(current, { text: draft })
                setDraft(null)
              }}
            >
              Use this text
            </Button>
            <Button disabled={disabled} onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <span className="text-[12px] text-muted-foreground">
              An empty box removes these lines.
            </span>
          </div>
        </div>
      ) : null}

      <section
        className="flex min-h-0 flex-45 flex-col overflow-hidden rounded-md border border-border"
        aria-label="Output"
      >
        <div className="flex flex-none flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-card px-3 py-1.5 text-[12px]">
          <span className="font-semibold">Output</span>
          <span className="text-muted-foreground">The file as it would be saved</span>
          <span className="flex-1" />
          <Legend output={output} labels={labels} />
        </div>
        <div
          ref={outRef}
          className={SCROLLER}
          tabIndex={0}
          aria-label="The file as it would be saved"
        >
          <div
            className="relative min-w-full"
            style={{
              height: outVirtual.getTotalSize(),
              width: `calc(${outputWidth}ch + ${GUTTER})`
            }}
          >
            {outVirtual.getVirtualItems().map((item) => {
              const line = output[item.index]
              const mark = markOf(line.origin, labels)
              return (
                <div
                  key={item.key}
                  className={cn('absolute top-0 right-0 left-0 flex', mark?.row)}
                  style={{ height: ROW, transform: `translateY(${item.start}px)` }}
                  title={mark?.name}
                  onClick={line.region !== null ? () => pick(line.region!) : undefined}
                >
                  <span
                    className={cn(
                      'w-6 flex-none text-center text-muted-foreground select-none',
                      line.region !== null && line.region === current && 'bg-(--selection)'
                    )}
                  >
                    <span aria-hidden>{mark?.letter}</span>
                    {mark ? <span className="sr-only">{mark.name}: </span> : null}
                  </span>
                  <span
                    className="w-10 flex-none pr-2 text-right text-muted-foreground select-none"
                    aria-hidden
                  >
                    {item.index + 1}
                  </span>
                  <span
                    className="pr-3 pl-2"
                    // Safe: highlightLines escapes the file text.
                    dangerouslySetInnerHTML={{ __html: outputHtml[item.index] || ' ' }}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </section>
    </div>
  )
}

/** Names only the origins Output holds, in a fixed order. */
function Legend({ output, labels }: { output: { origin: LineOrigin }[]; labels: SideLabels }) {
  const marks = (['ours', 'theirs', 'base', 'edited', 'open'] as const)
    .filter((o) => output.some((l) => l.origin === o))
    .map((o) => markOf(o, labels))
    .filter((m): m is Mark => m !== null)
  if (marks.length === 0) return null
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-muted-foreground">
      {marks.map((m) => (
        <li key={m.letter} className="inline-flex items-center gap-1.5">
          <span className={cn('size-2.5 rounded-[2px]', m.swatch)} aria-hidden />
          <span className="font-mono">{m.letter}</span> {m.name}
        </li>
      ))}
    </ul>
  )
}
