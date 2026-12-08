import { useState, type FormEvent } from 'react'
import type { StashEntry } from '@shared/types'
import { errorMessage } from '../../lib/errors'
import { timeAgo } from '../../lib/format'
import { stashTitle } from '../../lib/operationView'
import { readStored, writeStored } from '../../state/storage'
import { useNow } from '../../state/useNow'
import {
  Button,
  Dialog,
  ErrorBanner,
  Field,
  IconButton,
  Spinner,
  SwitchOption,
  TextInput
} from '../ui'

interface StashDialogProps {
  /** The linked folder. */
  path: string
  stashes: StashEntry[]
  /** Something changed on disk: graph, branches and the stash list read it again. */
  onChanged: () => void
  onClose: () => void
}

const FORM_ID = 'stash-form'
const UNTRACKED_KEY = 'gitdeck.stashUntracked'

/** Save the working changes aside, and apply, pop or drop what was saved before. */
export function StashDialog({ path, stashes, onChanged, onClose }: StashDialogProps) {
  const now = useNow()
  const [message, setMessage] = useState('')
  const [untracked, setUntracked] = useState(() => readStored(UNTRACKED_KEY) === 'on')
  const [busy, setBusy] = useState(false)
  /** The stash a row action works on, or `null` while the form stashes. */
  const [busyHash, setBusyHash] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function act(work: () => Promise<unknown>, hash: string | null = null): Promise<boolean> {
    setBusy(true)
    setBusyHash(hash)
    setProblem(null)
    try {
      await work()
      return true
    } catch (err) {
      setProblem(errorMessage(err))
      return false
    } finally {
      setBusy(false)
      // Even a failed apply may have touched files.
      onChanged()
    }
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault()
    if (busy) return
    if (await act(() => window.api.local.stashPush(path, message, untracked))) setMessage('')
  }

  const stashing = busy && busyHash === null

  return (
    <Dialog
      title="Stash"
      description="Put your uncommitted changes aside, then bring them back later."
      width={560}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <form id={FORM_ID} className="flex flex-col gap-3" onSubmit={(e) => void save(e)}>
          <Field label="Message (optional)">
            {(control) => (
              <TextInput
                {...control}
                data-autofocus
                className="w-full"
                value={message}
                maxLength={500}
                autoComplete="off"
                disabled={busy}
                onChange={(e) => setMessage(e.target.value)}
              />
            )}
          </Field>
          <div className="flex items-center justify-between gap-4">
            <SwitchOption
              bare
              label="Include untracked files"
              checked={untracked}
              disabled={busy}
              onChange={(on) => {
                setUntracked(on)
                writeStored(UNTRACKED_KEY, on ? 'on' : 'off')
              }}
            />
            <Button
              variant="primary"
              icon="layers"
              type="submit"
              activity={stashing ? 'busy' : undefined}
              disabled={busy}
            >
              {stashing ? 'Stashing…' : 'Stash changes'}
            </Button>
          </div>
        </form>

        {problem ? <ErrorBanner onDismiss={() => setProblem(null)}>{problem}</ErrorBanner> : null}

        <section className="flex flex-col gap-1" aria-label="Saved stashes">
          <h4 className="m-0 text-[12px] leading-4.5 font-semibold text-muted-foreground">
            Saved stashes · {stashes.length.toLocaleString('en-GB')}
          </h4>
          {stashes.length === 0 ? (
            <p className="m-0 text-muted-foreground">Nothing is stashed.</p>
          ) : (
            <ul className="m-0 flex max-h-80 list-none flex-col gap-1 overflow-auto p-0">
              {stashes.map((entry) => (
                <li
                  key={entry.hash}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-secondary px-3 py-2"
                >
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <p className="m-0 [overflow-wrap:anywhere]">{stashTitle(entry)}</p>
                    <p className="m-0 text-[12px] text-muted-foreground">
                      {entry.branch ? `on ${entry.branch} · ` : ''}
                      {timeAgo(entry.createdAt * 1000, now)}
                    </p>
                  </div>
                  {busyHash === entry.hash ? (
                    <span className="flex h-8 w-8 items-center justify-center">
                      <Spinner label={`Working on ${stashTitle(entry)}`} />
                    </span>
                  ) : (
                    <>
                      <IconButton
                        label="Apply and keep the stash"
                        icon="download"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => window.api.local.stashApply(path, entry.index, entry.hash),
                            entry.hash
                          )
                        }
                      />
                      <IconButton
                        label="Apply and remove the stash"
                        icon="arrow-up"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => window.api.local.stashPop(path, entry.index, entry.hash),
                            entry.hash
                          )
                        }
                      />
                      <IconButton
                        label="Delete the stash"
                        icon="trash"
                        className="hover:text-(--danger)"
                        disabled={busy}
                        onClick={() =>
                          void act(
                            () => window.api.local.stashDrop(path, entry.index, entry.hash),
                            entry.hash
                          )
                        }
                      />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Dialog>
  )
}
