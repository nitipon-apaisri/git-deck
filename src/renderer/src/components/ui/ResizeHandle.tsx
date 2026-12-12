import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { cn } from '@/lib/cn'

const STEP = 16

// For the panel edge being dragged: the pointer axis, the way that grows it and the keys.
const EDGES = {
  right: { axis: 'clientX', sign: 1, grow: 'ArrowRight', shrink: 'ArrowLeft' },
  left: { axis: 'clientX', sign: -1, grow: 'ArrowLeft', shrink: 'ArrowRight' },
  top: { axis: 'clientY', sign: -1, grow: 'ArrowUp', shrink: 'ArrowDown' }
} as const

interface ResizeHandleProps {
  label: string
  edge: keyof typeof EDGES
  /** The panel's size on screen, in px. */
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  /** Double-click, Home or Enter. */
  onReset?: () => void
  onDragging?: (dragging: boolean) => void
  /** Keeps a small grip drawn. Otherwise the line shows only on hover and focus. */
  grip?: boolean
  className?: string
  style?: CSSProperties
}

/** A draggable divider on one edge of a panel; arrow keys nudge it. */
export function ResizeHandle({
  label,
  edge,
  value,
  min,
  max,
  onChange,
  onReset,
  onDragging,
  grip = false,
  className,
  style
}: ResizeHandleProps) {
  const { axis, sign, grow, shrink } = EDGES[edge]
  const vertical = axis === 'clientX'
  const drag = useRef<{ at: number; from: number } | null>(null)
  const clamp = (size: number): number => Math.min(max, Math.max(min, Math.round(size)))
  const end = (): void => {
    drag.current = null
    onDragging?.(false)
  }
  return (
    <span
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      className={cn(
        'group flex touch-none items-center justify-center focus-visible:outline-none',
        vertical ? 'cursor-col-resize' : 'cursor-row-resize',
        className
      )}
      style={style}
      onPointerDown={(event: PointerEvent<HTMLSpanElement>) => {
        if (event.button !== 0) return
        // No text selection while dragging.
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { at: event[axis], from: value }
        onDragging?.(true)
      }}
      onPointerMove={(event) => {
        if (!drag.current) return
        const moved = (event[axis] - drag.current.at) * sign
        // A plain click must not save the on-screen size over the chosen one.
        if (moved !== 0) onChange(clamp(drag.current.from + moved))
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === grow) onChange(clamp(value + STEP))
        else if (event.key === shrink) onChange(clamp(value - STEP))
        else if (onReset && (event.key === 'Home' || event.key === 'Enter')) onReset()
        else return
        event.preventDefault()
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          'rounded-full transition-[background-color,opacity] duration-(--motion-fast)',
          grip
            ? 'h-4 w-0.5 bg-muted-foreground/50 group-hover:bg-(--accent-text) group-focus-visible:bg-(--accent-text)'
            : cn(
                'bg-(--accent) opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 group-active:opacity-100',
                vertical ? 'h-10 w-0.75' : 'h-0.75 w-10'
              )
        )}
      />
    </span>
  )
}
