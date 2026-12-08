import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { cn } from '@/lib/cn'
import { useHiddenRefs } from '../../state/hiddenRefs'
import type { TagEntry } from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import {
  inTagTab,
  tagKind,
  tagRows,
  tagStartLabel,
  type TagRow,
  type TagTab
} from '../../lib/historyView'
import { useNow } from '../../state/useNow'
import {
  Button,
  Dialog,
  ErrorBanner,
  Field,
  Icon,
  IconButton,
  Menu,
  Spinner,
  Tabs,
  panelId,
  tabId,
  Textarea,
  TextInput,
  type MenuEntry
} from '../ui'

interface TagsDialogProps {
  /** The linked folder. */
  path: string
  /** A commit to tag, or `null` for the checked-out commit. */
  startHash: string | null
  /** Something changed: the graph reads its tags and badges again. */
  onChanged: () => void
  onClose: () => void
}

const FORM_ID = 'tag-form'
/** The search box only earns its room once the list is long. */
const SEARCH_FROM = 8
const NOTE_MS = 4000

/** Four lines of 12px text at 18px, so the cut falls between lines. */
const CLAMP_PX = 72

const MORE_CLASS =
  'cursor-pointer border-0 bg-transparent p-0 text-[12px] leading-4.5 text-(--accent-text) hover:underline'

/** A tag message cut to CLAMP_PX; "… View more" ends its last line, "View less" follows the full text. */
function TagMessage({ text }: { text: string }) {
  const box = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  // The full height, so max-height has a number to animate to.
  const [full, setFull] = useState(0)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // Against the clamp, not clientHeight: that is mid-transition after a collapse.
    setFull(el.scrollHeight)
    setCut(el.scrollHeight > CLAMP_PX + 1)
  }, [text])
  return (
    <div className="relative mt-1">
      <p
        ref={box}
        style={{ maxHeight: open ? full : CLAMP_PX }}
        className="m-0 overflow-hidden text-[12px] leading-4.5 text-muted-foreground transition-[max-height] duration-(--motion-base) ease-(--ease-out) [overflow-wrap:anywhere]"
      >
        {text}
        {cut && open ? (
          <>
            {' '}
            <button
              type="button"
              aria-expanded
              className={MORE_CLASS}
              onClick={() => setOpen(false)}
            >
              View less
            </button>
          </>
        ) : null}
      </p>
      {cut ? (
        // Sits on the end of the last visible line and covers the text under it.
        <span
          className={`absolute right-0 bottom-0 flex h-4.5 items-center bg-linear-to-r from-transparent to-secondary to-25% pl-8 text-[12px] text-muted-foreground transition-opacity duration-(--motion-base) ease-(--ease-out) ${open ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
        >
          …&nbsp;
          <button
            type="button"
            aria-expanded={false}
            tabIndex={open ? -1 : 0}
            className={MORE_CLASS}
            onClick={() => setOpen(true)}
          >
            View more
          </button>
        </span>
      ) : null}
    </div>
  )
}

/** Make a tag, push it, and delete it here or on the remote. */
export function TagsDialog({ path, startHash, onChanged, onClose }: TagsDialogProps) {
  const now = useNow()
  const tabsId = useId()
  const [tags, setTags] = useState<TagEntry[] | null>(null)
  // `undefined` while the first read runs, `null` when the repository has no remote.
  const [remote, setRemote] = useState<Record<string, string> | null | undefined>(undefined)
  const [remoteProblem, setRemoteProblem] = useState<string | null>(null)
  const [tab, setTab] = useState<TagTab>('all')
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [messageOpen, setMessageOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // The tag whose row shows a spinner while its action runs.
  const [busyTag, setBusyTag] = useState<string | null>(null)
  // Which create button is running, so only that one shows its activity.
  const [creating, setCreating] = useState<'create' | 'push' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [menu, setMenu] = useState<{ row: TagRow; x: number; y: number } | null>(null)

  // The status line goes away by itself.
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [note])

  // Bumped after every change, so the list and the remote are read again.
  const [version, setVersion] = useState(0)
  const reload = (): void => setVersion((n) => n + 1)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await window.api.local.tags(path)
        if (!cancelled) setTags(data)
      } catch (err) {
        if (!cancelled) setProblem(errorMessage(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [path, version])

  // Over the network, so it lands after the local list; earlier marks stay until it does.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await window.api.local.remoteTags(path)
        if (cancelled) return
        setRemote(data)
        setRemoteProblem(null)
      } catch (err) {
        if (cancelled) return
        setRemote((r) => (r === undefined ? {} : r))
        setRemoteProblem(errorMessage(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [path, version])

  async function act(
    work: () => Promise<unknown>,
    done?: string,
    tagName?: string
  ): Promise<boolean> {
    setBusy(true)
    setBusyTag(tagName ?? null)
    setProblem(null)
    setNote(null)
    try {
      const result = await work()
      // A declined confirm resolves `false` and changes nothing.
      if (result !== false && done) setNote(done)
      return result !== false
    } catch (err) {
      setProblem(errorMessage(err))
      return false
    } finally {
      setBusy(false)
      setBusyTag(null)
      reload()
      onChanged()
    }
  }

  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const tagName = name.trim()
    if (!tagName || busy) return
    // Enter submits through the first button, the plain Create.
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const push = submitter?.dataset.push === 'true'
    setFieldError(null)
    setBusy(true)
    setCreating(push ? 'push' : 'create')
    setProblem(null)
    try {
      await window.api.local.createTag(path, tagName, startHash, message.trim() || null)
      setName('')
      setMessage('')
      setMessageOpen(false)
      setNote(`Created ${tagName}.`)
      if (push) {
        try {
          await window.api.local.pushTag(path, tagName)
          setNote(`Created and pushed ${tagName}.`)
        } catch (err) {
          // The tag exists; only the push failed.
          setProblem(errorMessage(err))
        }
      }
    } catch (err) {
      setFieldError(errorMessage(err))
    } finally {
      setBusy(false)
      setCreating(null)
      reload()
      onChanged()
    }
  }

  const entriesFor = (row: TagRow): MenuEntry[] => {
    const entries: MenuEntry[] = [
      {
        kind: 'item',
        id: 'copy-name',
        label: 'Copy name',
        leading: <Icon name="copy" size="sm" />,
        onSelect: () => void navigator.clipboard.writeText(row.name)
      }
    ]
    if (row.tag) {
      entries.push(
        {
          kind: 'item',
          id: 'copy-hash',
          label: 'Copy commit hash',
          leading: <Icon name="copy" size="sm" />,
          onSelect: () => void navigator.clipboard.writeText(row.hash)
        },
        { kind: 'separator', id: 'sep' },
        {
          kind: 'item',
          id: 'delete',
          label: 'Delete locally',
          danger: true,
          leading: <Icon name="trash" size="sm" />,
          onSelect: () =>
            void act(() => window.api.local.deleteTag(path, row.name), undefined, row.name)
        }
      )
    } else {
      entries.push({ kind: 'separator', id: 'sep' })
    }
    // A tag known to be only here has nothing to delete on the remote.
    if (row.sync !== 'local') {
      entries.push({
        kind: 'item',
        id: 'delete-remote',
        label: 'Delete on remote',
        danger: true,
        leading: <Icon name="trash" size="sm" />,
        onSelect: () =>
          void act(
            () => window.api.local.deleteRemoteTag(path, row.name),
            `Deleted ${row.name} on the remote.`,
            row.name
          )
      })
    }
    return entries
  }

  const needle = filter.trim().toLowerCase()
  const hidden = useHiddenRefs(path)
  const rows = tags ? tagRows(tags, remote ?? null) : null
  // No remote: no tabs, the plain list as before.
  const tabbed = remote !== null
  const remoteLoading = remote === undefined
  const count = (t: TagTab): number => (rows ?? []).filter((r) => inTagTab(r, t)).length
  const badge = (t: TagTab) =>
    t !== 'all' && remoteLoading ? (
      <Spinner label="Reading the remote" />
    ) : t !== 'all' && remoteProblem ? (
      '–'
    ) : (
      count(t).toLocaleString('en-GB')
    )
  const activeTab: TagTab = tabbed ? tab : 'all'
  const shown = (rows ?? []).filter(
    (r) => inTagTab(r, activeTab) && r.name.toLowerCase().includes(needle)
  )
  // Local and Remote mean nothing until the remote answers.
  const remoteBlocked = activeTab !== 'all' && (remoteProblem !== null || remoteLoading)

  const remoteNote = remoteProblem ? (
    <p className="m-0 text-[12px] text-muted-foreground" title={remoteProblem}>
      Couldn&apos;t reach the remote ·{' '}
      <button type="button" className={MORE_CLASS} onClick={reload}>
        Retry
      </button>
    </p>
  ) : null

  const emptyText =
    activeTab === 'local'
      ? 'Every tag is on the remote.'
      : activeTab === 'remote'
        ? 'No tags on the remote.'
        : 'This repository has no tags.'

  const list =
    rows === null ? (
      <p className="m-0 text-muted-foreground">Loading…</p>
    ) : remoteBlocked ? (
      (remoteNote ?? <p className="m-0 text-muted-foreground">Reading the remote…</p>)
    ) : shown.length === 0 ? (
      <p className="m-0 text-muted-foreground">{needle ? 'No tag matches.' : emptyText}</p>
    ) : (
      <ul className="m-0 flex max-h-80 list-none flex-col gap-1 overflow-auto p-0">
        {shown.map((row) => {
          const full = `refs/tags/${row.name}`
          const isHidden = row.tag !== null && hidden.all.includes(full)
          const canPush = row.tag !== null && row.sync !== 'pushed'
          return (
            <li
              key={row.name}
              className={cn(
                'flex items-start gap-1 rounded-md bg-secondary py-2 pr-2 pl-3',
                isHidden && 'opacity-60'
              )}
            >
              <div className="min-w-0 flex-1">
                <p className="m-0 flex flex-wrap items-center gap-x-2 font-medium [overflow-wrap:anywhere]">
                  {row.name}
                  {row.sync === 'pushed' || row.sync === 'remote' ? (
                    <span className="flex text-muted-foreground" title="On the remote">
                      <Icon name="cloud" size="sm" label="On the remote" />
                    </span>
                  ) : row.sync === 'differs' ? (
                    <span className="flex text-(--warning-text)" title="Differs from the remote">
                      <Icon name="alert" size="sm" label="Differs from the remote" />
                    </span>
                  ) : null}
                  {row.tag ? (
                    <span className="text-[12px] font-normal text-muted-foreground">
                      {tagKind(row.tag)}
                    </span>
                  ) : null}
                </p>
                <p className="m-0 text-[12px] text-muted-foreground">
                  {row.hash.slice(0, 7)} ·{' '}
                  {row.tag ? timeAgo(row.tag.createdAt * 1000, now) : 'only on the remote'}
                </p>
                {row.tag?.message ? <TagMessage text={row.tag.message} /> : null}
              </div>
              {row.tag ? (
                <IconButton
                  label={
                    isHidden ? `Show ${row.name} in the graph` : `Hide ${row.name} from the graph`
                  }
                  icon={isHidden ? 'eye-off' : 'eye'}
                  onClick={() => hidden.setRef(full, !isHidden)}
                />
              ) : null}
              {canPush ? (
                <IconButton
                  label="Push this tag to the remote"
                  icon="arrow-up"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => window.api.local.pushTag(path, row.name),
                      `Pushed ${row.name}.`,
                      row.name
                    )
                  }
                />
              ) : null}
              {busyTag === row.name ? (
                <span className="flex h-8 w-8 items-center justify-center">
                  <Spinner label={`Working on ${row.name}`} />
                </span>
              ) : (
                <IconButton
                  label={`More actions for ${row.name}`}
                  aria-haspopup="menu"
                  icon="more"
                  disabled={busy}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setMenu({ row, x: r.left, y: r.bottom + 4 })
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>
    )

  return (
    <Dialog
      title="Tags"
      description={`A new tag points at ${tagStartLabel(startHash)}.`}
      width={560}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <form id={FORM_ID} className="flex flex-col gap-2" onSubmit={(e) => void create(e)}>
          <Field label="Tag name" error={fieldError}>
            {(control) => (
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <TextInput
                    {...control}
                    data-autofocus
                    value={name}
                    placeholder="v1.2.0"
                    spellCheck={false}
                    autoComplete="off"
                    disabled={busy}
                    onChange={(e) => {
                      setName(e.target.value)
                      setFieldError(null)
                    }}
                  />
                </div>
                <Button
                  type="submit"
                  data-push="false"
                  activity={creating === 'create' ? 'busy' : undefined}
                  disabled={busy || !name.trim()}
                >
                  {creating === 'create' ? 'Creating…' : 'Create'}
                </Button>
                <Button
                  variant="primary"
                  icon="arrow-up"
                  type="submit"
                  data-push="true"
                  activity={creating === 'push' ? 'busy' : undefined}
                  disabled={busy || !name.trim() || remote === null}
                  title={remote === null ? 'This repository has no remote' : undefined}
                >
                  {creating === 'push' ? 'Creating and pushing…' : 'Create and push'}
                </Button>
              </div>
            )}
          </Field>
          {messageOpen ? (
            <Field label="Message" hint="With a message the tag is annotated.">
              {(control) => (
                <Textarea
                  {...control}
                  value={message}
                  maxLength={5000}
                  disabled={busy}
                  onChange={(e) => setMessage(e.target.value)}
                />
              )}
            </Field>
          ) : (
            <button
              type="button"
              className={cn(MORE_CLASS, 'self-start')}
              onClick={() => setMessageOpen(true)}
            >
              Add message
            </button>
          )}
        </form>

        {problem ? <ErrorBanner onDismiss={() => setProblem(null)}>{problem}</ErrorBanner> : null}
        {note ? (
          <p className="m-0 text-muted-foreground" role="status">
            {note}
          </p>
        ) : null}

        <section className="flex flex-col gap-2" aria-label="Tags">
          {tabbed ? (
            <Tabs
              label="Which tags"
              idPrefix={tabsId}
              value={tab}
              onChange={(id) => setTab(id as TagTab)}
              tabs={(['all', 'local', 'remote'] as const).map((t) => ({
                id: t,
                label: t === 'all' ? 'All' : t === 'local' ? 'Local' : 'Remote',
                badge: badge(t)
              }))}
            />
          ) : (
            <h4 className="m-0 text-[12px] leading-4.5 font-semibold text-muted-foreground">
              Tags · {(tags?.length ?? 0).toLocaleString('en-GB')}
            </h4>
          )}
          <div
            className="flex flex-col gap-1"
            role={tabbed ? 'tabpanel' : undefined}
            id={tabbed ? panelId(tabsId, activeTab) : undefined}
            aria-labelledby={tabbed ? tabId(tabsId, activeTab) : undefined}
          >
            {activeTab === 'all' ? remoteNote : null}
            {rows !== null && rows.length >= SEARCH_FROM && !remoteBlocked ? (
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter tags…"
                aria-label="Filter tags"
                className="mb-1 h-8 w-full rounded-md border border-transparent bg-muted px-2.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-(--accent-text)"
              />
            ) : null}
            {list}
          </div>
        </section>
      </div>
      {menu ? (
        <Menu
          label={`Actions for ${menu.row.name}`}
          at={{ x: menu.x, y: menu.y }}
          entries={entriesFor(menu.row)}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </Dialog>
  )
}
