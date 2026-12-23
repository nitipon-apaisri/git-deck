import { Fragment, useEffect, useState } from 'react'
import { cn } from '@/lib/cn'
import { moveProject } from '@shared/projects'
import type { Project } from '@shared/types'
import { useScrollFade } from '../../state/useScrollFade'
import { Icon, Menu, ProjectIcon, type MenuEntry } from '../ui'

interface ProjectPillsProps {
  projects: Project[]
  /** The active project, or `null` for "All". */
  scopeId: string | null
  onSelect: (projectId: string | null) => void
  onEdit: (projectId: string) => void
  /** Every project id, in the new order. */
  onReorder: (ids: string[]) => void
}

const PILL =
  'relative flex h-8 flex-none scroll-mx-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent pr-2.5 pl-1 font-medium text-foreground hover:bg-accent aria-pressed:bg-(--selection)'

/** Where a drop would land: how many pills have their middle left of the pointer. */
function gapAt(row: HTMLElement, x: number): number {
  return [...row.querySelectorAll('[data-project]')].filter((pill) => {
    const rect = pill.getBoundingClientRect()
    return x > rect.left + rect.width / 2
  }).length
}

/** The projects as a row of pills in the toolbar, scrolling sideways when they do not fit. */
export function ProjectPills({
  projects,
  scopeId,
  onSelect,
  onEdit,
  onReorder
}: ProjectPillsProps) {
  const [strip, setStrip] = useState<HTMLDivElement | null>(null)
  const fade = useScrollFade(strip)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [gap, setGap] = useState<number | null>(null)
  const ids = projects.map((p) => p.id)

  useEffect(() => {
    strip
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [strip, scopeId, projects])

  function move(id: string, beforeIndex: number): void {
    const next = moveProject(ids, id, beforeIndex)
    if (next.some((other, i) => other !== ids[i])) onReorder(next)
  }

  // Below the pill: a menu over the toolbar's window-drag area would lose its clicks.
  function openMenu(id: string, pill: HTMLElement, x: number): void {
    setMenu({ id, x, y: pill.getBoundingClientRect().bottom + 4 })
  }

  function endDrag(): void {
    setDragId(null)
    setGap(null)
  }

  function menuEntries(id: string): MenuEntry[] {
    const i = ids.indexOf(id)
    return [
      {
        kind: 'item',
        id: 'edit',
        label: 'Edit project…',
        leading: <Icon name="edit" size="sm" />,
        onSelect: () => onEdit(id)
      },
      { kind: 'separator', id: 'sep-move' },
      {
        kind: 'item',
        id: 'left',
        label: 'Move left',
        disabled: i === 0,
        onSelect: () => move(id, i - 1)
      },
      {
        kind: 'item',
        id: 'right',
        label: 'Move right',
        disabled: i === ids.length - 1,
        onSelect: () => move(id, i + 2)
      }
    ]
  }

  return (
    <>
      <div
        ref={setStrip}
        role="group"
        aria-label="Projects"
        className="scroll-hidden scroll-fade w-fit max-w-full overflow-x-auto [-webkit-app-region:no-drag]"
        data-fade-start={fade.start || undefined}
        data-fade-end={fade.end || undefined}
        onWheel={(e) => {
          // A mouse wheel only scrolls down and up; a trackpad already sends sideways movement.
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        <div
          className="flex w-max items-center gap-1"
          onDragOver={(e) => {
            if (!dragId) return
            e.preventDefault()
            setGap(gapAt(e.currentTarget, e.clientX))
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setGap(null)
          }}
          onDrop={(e) => {
            if (!dragId) return
            e.preventDefault()
            move(dragId, gapAt(e.currentTarget, e.clientX))
            endDrag()
          }}
        >
          <button
            type="button"
            className={PILL}
            aria-pressed={scopeId === null}
            aria-label="All repositories"
            onClick={() => onSelect(null)}
          >
            <ProjectIcon icon="repo" color="primary" size="sm" />
            All
          </button>
          {projects.map((p, i) => (
            <Fragment key={p.id}>
              {/* The divider before a pill doubles as the insertion line while dragging. */}
              <span
                className={cn(
                  'h-5 w-px flex-none bg-border',
                  gap === i && 'scale-x-200 bg-primary'
                )}
                aria-hidden="true"
              />
              <button
                type="button"
                data-project
                draggable
                className={cn(
                  PILL,
                  dragId === p.id && 'opacity-50',
                  // The end of the row has no divider, so the last pill draws that line.
                  gap === projects.length &&
                    i === projects.length - 1 &&
                    'after:absolute after:inset-y-1 after:right-0 after:w-0.5 after:bg-primary'
                )}
                title={p.name}
                aria-pressed={scopeId === p.id}
                onClick={() => onSelect(p.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openMenu(p.id, e.currentTarget, e.clientX)
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
                  e.preventDefault()
                  openMenu(p.id, e.currentTarget, e.currentTarget.getBoundingClientRect().left)
                }}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('application/x-gitdeck-project', p.id)
                  setDragId(p.id)
                }}
                onDragEnd={endDrag}
              >
                <ProjectIcon icon={p.icon} color={p.color} size="sm" />
                <span className="max-w-32 truncate">{p.name}</span>
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      {menu ? (
        <Menu
          label="Project actions"
          at={menu}
          entries={menuEntries(menu.id)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </>
  )
}
