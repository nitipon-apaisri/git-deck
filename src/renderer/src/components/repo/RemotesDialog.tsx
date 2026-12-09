import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { BranchList, LocalRemote } from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { remoteFormProblem, sameUrlRemote, upstreamRemote } from '../../lib/historyView'
import { Badge, Button, Dialog, ErrorBanner, IconButton, TextInput } from '../ui'

interface RemotesDialogProps {
  /** The linked folder. */
  path: string
  /** The folder's branches, to mark the remote the current branch tracks. */
  branches: BranchList | null
  /** Something changed: branches and the push and pull buttons read the folder again. */
  onChanged: () => void
  onClose: () => void
}

const ROW = 'flex items-center gap-2 rounded-md bg-secondary px-3 py-2'
// Inputs sit on a secondary row, so they take the card colour to stay visible.
const INPUT = 'h-8 bg-card'

/** Add, rename and remove the remotes of a folder. URLs never carry a token. */
export function RemotesDialog({ path, branches, onChanged, onClose }: RemotesDialogProps) {
  const [remotes, setRemotes] = useState<LocalRemote[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  // Bumped after every change, so the list is read again.
  const [version, setVersion] = useState(0)
  const reload = (): void => setVersion((n) => n + 1)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await window.api.local.remotes(path)
        if (!cancelled) setRemotes(data)
      } catch (err) {
        if (!cancelled) setProblem(errorMessage(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [path, version])

  const upstream = branches?.local.find((b) => b.current)?.upstream ?? null
  const inUse = upstreamRemote(upstream, remotes?.map((r) => r.name) ?? [])
  const empty = remotes?.length === 0
  const addOpen = adding || empty
  const duplicate = remotes ? sameUrlRemote(url, remotes) : null

  async function act(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setProblem(null)
    try {
      return (await work()) !== false
    } catch (err) {
      setProblem(errorMessage(err))
      return false
    } finally {
      setBusy(false)
      reload()
      onChanged()
    }
  }

  function closeAdd(): void {
    setAdding(false)
    setName('')
    setUrl('')
    setFieldError(null)
  }

  function openAdd(): void {
    setRenaming(null)
    setRemoving(null)
    setAdding(true)
  }

  async function add(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy) return
    const slip = remoteFormProblem(name, url)
    if (slip) return setFieldError(slip)
    setFieldError(null)
    setBusy(true)
    try {
      await window.api.local.addRemote(path, name.trim(), url.trim())
      closeAdd()
    } catch (err) {
      setFieldError(errorMessage(err))
    } finally {
      setBusy(false)
      reload()
      onChanged()
    }
  }

  async function rename(): Promise<void> {
    if (!renaming || !renaming.to.trim()) return
    const { from, to } = renaming
    if (await act(() => window.api.local.renameRemote(path, from, to.trim()))) setRenaming(null)
  }

  /** Clicking the current default clears it, back to upstream, then `origin`. */
  function chooseDefault(remote: LocalRemote): Promise<boolean> {
    return act(() => window.api.local.setDefaultRemote(path, remote.isDefault ? null : remote.name))
  }

  async function remove(remote: string): Promise<void> {
    if (await act(() => window.api.local.removeRemote(path, remote))) setRemoving(null)
  }

  /** Escape cancels the inline editor; the dialog stays open (see `data-escape-local`). */
  const escapeTo =
    (cancel: () => void) =>
    (event: KeyboardEvent): void => {
      if (event.key === 'Escape') cancel()
    }

  return (
    <Dialog
      title="Remotes"
      description="The servers this folder fetches from and pushes to."
      width={560}
      onClose={onClose}
    >
      {problem ? <ErrorBanner onDismiss={() => setProblem(null)}>{problem}</ErrorBanner> : null}

      <section className="flex flex-col gap-1" aria-label="Remotes">
        <div className="flex items-center justify-between">
          <h4 className="m-0 text-[12px] leading-4.5 font-semibold text-muted-foreground">
            Remotes · {(remotes?.length ?? 0).toLocaleString('en-GB')}
          </h4>
          <IconButton label="Add remote" icon="plus" disabled={busy || addOpen} onClick={openAdd} />
        </div>
        {remotes === null ? (
          <p className="m-0 text-muted-foreground">Loading…</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {remotes.map((remote) => (
              <li key={remote.name} className={ROW}>
                {renaming?.from === remote.name ? (
                  <form
                    data-escape-local
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onKeyDown={escapeTo(() => setRenaming(null))}
                    onSubmit={(e) => {
                      e.preventDefault()
                      void rename()
                    }}
                  >
                    <TextInput
                      aria-label={`New name for ${remote.name}`}
                      autoFocus
                      className={`${INPUT} flex-1`}
                      value={renaming.to}
                      spellCheck={false}
                      autoComplete="off"
                      disabled={busy}
                      onChange={(e) => setRenaming({ from: remote.name, to: e.target.value })}
                    />
                    <IconButton label="Save name" icon="check" type="submit" disabled={busy} />
                    <IconButton
                      label="Cancel rename"
                      icon="x"
                      disabled={busy}
                      onClick={() => setRenaming(null)}
                    />
                  </form>
                ) : removing === remote.name ? (
                  <div
                    data-escape-local
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onKeyDown={escapeTo(() => setRemoving(null))}
                  >
                    <p className="m-0 min-w-0 flex-1 [overflow-wrap:anywhere]">
                      Remove <span className="font-medium">{remote.name}</span>? Its remote branches
                      go too.
                    </p>
                    <Button
                      variant="danger"
                      autoFocus
                      disabled={busy}
                      onClick={() => void remove(remote.name)}
                    >
                      Remove
                    </Button>
                    <Button disabled={busy} onClick={() => setRemoving(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 flex items-center gap-2 font-medium [overflow-wrap:anywhere]">
                        {remote.name}
                        {inUse === remote.name ? (
                          <span title={`${branches?.current} tracks ${upstream}`}>
                            <Badge tone="accent">in use</Badge>
                          </span>
                        ) : null}
                        {remote.isDefault ? (
                          <span title="Pull and push use it when the branch has no upstream">
                            <Badge tone="accent">default</Badge>
                          </span>
                        ) : null}
                      </p>
                      <p className="m-0 font-mono text-[12px] text-muted-foreground [overflow-wrap:anywhere]">
                        {remote.url}
                      </p>
                    </div>
                    {remotes.length > 1 ? (
                      <IconButton
                        label={
                          remote.isDefault
                            ? `Stop using ${remote.name} as the default`
                            : `Use ${remote.name} as the default`
                        }
                        icon="check"
                        disabled={busy}
                        onClick={() => void chooseDefault(remote)}
                      />
                    ) : null}
                    <IconButton
                      label={`Rename ${remote.name}`}
                      icon="edit"
                      disabled={busy}
                      onClick={() => {
                        closeAdd()
                        setRemoving(null)
                        setRenaming({ from: remote.name, to: remote.name })
                      }}
                    />
                    <IconButton
                      label={`Remove ${remote.name}`}
                      icon="trash"
                      className="hover:text-(--danger)"
                      disabled={busy}
                      onClick={() => {
                        closeAdd()
                        setRenaming(null)
                        setRemoving(remote.name)
                      }}
                    />
                  </>
                )}
              </li>
            ))}

            {addOpen ? (
              <li className="flex flex-col gap-1">
                <form
                  data-escape-local
                  className={ROW}
                  onKeyDown={escapeTo(closeAdd)}
                  onSubmit={(e) => void add(e)}
                >
                  <TextInput
                    aria-label="Remote name"
                    placeholder="origin"
                    autoFocus
                    className={`${INPUT} w-32`}
                    value={name}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={busy}
                    onChange={(e) => {
                      setName(e.target.value)
                      setFieldError(null)
                    }}
                  />
                  <TextInput
                    aria-label="Remote URL"
                    placeholder="https://… or git@…"
                    className={`${INPUT} flex-1 font-mono`}
                    value={url}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={busy}
                    aria-invalid={fieldError ? true : undefined}
                    onChange={(e) => {
                      setUrl(e.target.value)
                      setFieldError(null)
                    }}
                  />
                  <IconButton label="Add remote" icon="check" type="submit" disabled={busy} />
                  {empty ? null : (
                    <IconButton label="Cancel" icon="x" disabled={busy} onClick={closeAdd} />
                  )}
                </form>
                {fieldError ? (
                  <p role="alert" className="m-0 px-1 text-[12px] text-(--danger-text)">
                    {fieldError}
                  </p>
                ) : duplicate ? (
                  <p className="m-0 px-1 text-[12px] text-(--warning-text)">
                    Same URL as {duplicate}.
                  </p>
                ) : (
                  <p className="m-0 px-1 text-[12px] text-muted-foreground">
                    HTTPS or SSH. Tokens come from your accounts, never from the URL.
                  </p>
                )}
              </li>
            ) : null}
          </ul>
        )}
      </section>
    </Dialog>
  )
}
