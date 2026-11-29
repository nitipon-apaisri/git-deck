import { useCallback, useEffect, useRef, useState } from 'react'
import type { InboxItem } from '@shared/inbox'
import { timeAgo } from '../lib/format'
import { usePushToast } from '../state/toasts'
import { Icon, Menu, type IconName, type MenuEntry } from './ui'

/** The row icon per event; items saved before `kind` existed show the repo glyph. */
const KIND_ICON: Record<NonNullable<InboxItem['kind']> | 'none', IconName> = {
  created: 'plus',
  merged: 'check',
  closed: 'x',
  review: 'eye',
  checksFailed: 'alert',
  stopped: 'lock',
  none: 'repo'
}

/** "host · owner/repo" -> "owner/repo": the host is the same on most rows. */
const repoOf = (title: string): string => title.split(' · ').slice(1).join(' · ') || title

interface NotificationBellProps {
  /** Opens the repository's PR/MR tab, as clicking an OS notification does. */
  onOpen: (target: { repoKey: string; projectId: string }) => void
}

/** The bell in the top bar: unread count and the inbox list. */
export function NotificationBell({ onOpen }: NotificationBellProps) {
  const button = useRef<HTMLButtonElement>(null)
  const [items, setItems] = useState<InboxItem[]>([])
  const [at, setAt] = useState<{ x: number; y: number; width: number; now: number } | null>(null)

  const refresh = useCallback(() => {
    window.api.inbox.list().then(setItems, () => {})
  }, [])
  useEffect(() => {
    refresh()
    return window.api.inbox.onChanged(refresh)
  }, [refresh])

  const push = usePushToast()
  const unread = items.filter((i) => !i.read).length

  function clearAll(): void {
    window.api.inbox
      .clear()
      .then((n) =>
        push({
          repo: '',
          action: `Cleared ${n} notification${n === 1 ? '' : 's'}`,
          message: '',
          undo: () => void window.api.inbox.undoClear().catch(() => {})
        })
      )
      .catch(() => {})
  }

  function open(): void {
    const rect = button.current?.getBoundingClientRect()
    if (rect)
      setAt({ x: Math.max(8, rect.right - 340), y: rect.bottom + 4, width: 340, now: Date.now() })
  }

  const entries: MenuEntry[] = [
    ...(items.length === 0
      ? [
          { kind: 'heading', id: 'title', label: 'Notifications' } satisfies MenuEntry,
          {
            kind: 'item',
            id: 'empty',
            label: "You're all caught up",
            detail: 'Events from your projects show up here.',
            leading: <Icon name="bell" size="sm" />,
            disabled: true,
            onSelect: () => {}
          } satisfies MenuEntry
        ]
      : [
          {
            kind: 'row',
            id: 'actions',
            label: unread > 0 ? `Notifications · ${unread} unread` : 'Notifications',
            items: [
              {
                kind: 'item',
                id: 'mark-all',
                label: 'Mark all read',
                iconOnly: true,
                leading: <Icon name="check" size="sm" />,
                disabled: unread === 0,
                onSelect: () => void window.api.inbox.markAllRead().catch(() => {})
              },
              {
                kind: 'item',
                id: 'clear',
                label: 'Clear all',
                leading: <Icon name="trash" size="sm" />,
                danger: true,
                iconOnly: true,
                onSelect: clearAll
              }
            ]
          } satisfies MenuEntry,
          { kind: 'separator', id: 'sep' } satisfies MenuEntry,
          ...items.map((i): MenuEntry => ({
            kind: 'item',
            id: i.id,
            label: repoOf(i.title),
            detail: i.body,
            muted: i.read,
            leading: (
              <span className="relative flex-none">
                <Icon name={KIND_ICON[i.kind ?? 'none']} size="sm" />
                {i.read ? null : (
                  <span
                    aria-label="Unread"
                    className="absolute -top-1 -left-1 size-1.5 rounded-full bg-(--accent)"
                  />
                )}
              </span>
            ),
            trailing: timeAgo(i.at, at?.now ?? i.at),
            onSelect: () => {
              void window.api.inbox.markRead(i.id).catch(() => {})
              onOpen({ repoKey: i.repoKey, projectId: i.projectId })
            }
          }))
        ])
  ]

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        title="Notifications"
        aria-haspopup="menu"
        onClick={open}
        className="relative inline-grid size-8 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Icon name="bell" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {at ? (
        <Menu
          label="Notifications"
          at={at}
          minWidth={at.width}
          entries={entries}
          onClose={() => setAt(null)}
        />
      ) : null}
    </>
  )
}
