import { useState } from 'react'
import { cn } from '@/lib/cn'
import { Icon, Menu, tabId, type IconName, type MenuEntry } from '../ui'

export interface SwitcherTab {
  id: string
  label: string
  icon: IconName
}

interface TabSwitcherProps {
  tabs: SwitcherTab[]
  value: string
  onChange: (id: string) => void
  /** Unique per pane, so `tabId` matches the tabpanel's `aria-labelledby`. */
  idPrefix: string
  /** Entries after the other tabs, such as a reload item. */
  extra?: MenuEntry[]
  /** Show every tab as its own icon instead of the current one with a popover. */
  inline?: boolean
}

/** The current tab as one icon button; clicking it lists the other tabs in a popover. */
export function TabSwitcher({
  tabs,
  value,
  onChange,
  idPrefix,
  extra = [],
  inline = false
}: TabSwitcherProps) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const current = tabs.find((t) => t.id === value) ?? tabs[0]
  const entries: MenuEntry[] = [
    ...tabs
      .filter((t) => t.id !== current.id)
      .map((t): MenuEntry => ({
        kind: 'item',
        id: t.id,
        label: t.label,
        leading: <Icon name={t.icon} size="sm" />,
        onSelect: () => onChange(t.id)
      })),
    ...extra
  ]
  const reload = extra.find(
    (e): e is Extract<MenuEntry, { kind: 'item' }> => e.kind === 'item' && e.id === 'reload'
  )
  if (inline) {
    return (
      <>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            id={tabId(idPrefix, t.id)}
            title={t.label}
            aria-label={t.label}
            aria-current={t.id === current.id ? 'page' : undefined}
            className={cn(
              'flex h-8 cursor-pointer items-center justify-center rounded-lg border-0 px-3.5 transition-[background-color,color] duration-(--motion-fast) ease-(--ease-out) hover:bg-accent',
              t.id === current.id
                ? 'bg-accent text-foreground'
                : 'bg-transparent text-muted-foreground'
            )}
            onClick={() => t.id !== current.id && onChange(t.id)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
        {reload ? (
          <button
            type="button"
            title={reload.label}
            aria-label={reload.label}
            disabled={reload.disabled}
            className="flex h-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent px-3.5 text-muted-foreground hover:bg-accent disabled:cursor-default disabled:opacity-45"
            onClick={reload.onSelect}
          >
            <Icon name="refresh" />
          </button>
        ) : null}
      </>
    )
  }
  return (
    <>
      <button
        type="button"
        id={tabId(idPrefix, current.id)}
        title={current.label}
        aria-label={`${current.label}. Change tab`}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        className="flex h-8 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent px-3.5 text-foreground transition-[background-color,color] duration-(--motion-fast) ease-(--ease-out) hover:bg-accent"
        onClick={(e) => {
          // Opens above the whole pill (the button's parent), so it never covers the pill.
          const pill = (
            e.currentTarget.closest('[data-pill]') ?? e.currentTarget
          ).getBoundingClientRect()
          setAt({ x: e.currentTarget.getBoundingClientRect().left, y: pill.top - 8 })
        }}
      >
        <Icon name={current.icon} />
      </button>
      {at ? <Menu label="Tabs" at={at} entries={entries} onClose={() => setAt(null)} /> : null}
    </>
  )
}
