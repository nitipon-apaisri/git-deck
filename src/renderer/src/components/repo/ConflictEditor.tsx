import { useState } from 'react'
import type { ConflictAction, ConflictChoice, ConflictFile } from '@shared/types'
import {
  actionHelp,
  actionLabel,
  canFinish,
  canSaveDraft,
  conflictKindSentence,
  emptyChoices,
  openCount,
  progressText,
  regionsIn,
  savedText,
  sidesHint,
  unsupportedText
} from '../../lib/conflictView'
import { errorMessage } from '../../lib/errors'
import { useConflictFile } from '../../state/conflictData'
import { Button, Dialog, ErrorBanner, Skeleton } from '../ui'
import { MergeView } from './MergeView'

interface ConflictEditorProps {
  /** The linked folder. */
  path: string
  /** The conflicted file, relative to the folder. */
  file: string
  /** Changes when the folder changes, so the file is read again. */
  reloadToken: number
  /** Tells the pane that the folder changed, so the banner, graph and Changes reload. */
  onChanged: () => void
  onClose: () => void
}

interface WholeFileProps {
  file: ConflictFile
  busy: boolean
  onRun: (action: ConflictAction) => void
}

// A button's colour matches its action: the sides keep their colours, deleting is danger.
const WHOLE_FILE_VARIANT: Partial<Record<ConflictAction, 'ours' | 'theirs' | 'danger'>> = {
  ours: 'ours',
  theirs: 'theirs',
  delete: 'danger'
}

/** A file with no regions to pick from: the actions that apply to the file as a whole. */
function WholeFile({ file, busy, onRun }: WholeFileProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-muted-foreground">
        {unsupportedText(file.unsupported ?? 'whole-file', file.detail)}
      </p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {file.actions.map((action) => (
          <li key={action} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button
              variant={WHOLE_FILE_VARIANT[action] ?? 'primary'}
              disabled={busy}
              onClick={() => onRun(action)}
            >
              {actionLabel(action, file.labels)}
            </Button>
            <span className="min-w-0 flex-1 text-[12px] text-muted-foreground">
              {actionHelp(action, file.labels)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Resolves one conflicted file: an A | B merge view when it has regions, else the whole-file
 * actions. It owns its choices, so two panes can each
 * have an editor. Main re-reads the file when it saves and builds the text itself, so the
 * choices are all it sends.
 */
export function ConflictEditor({
  path,
  file,
  reloadToken,
  onChanged,
  onClose
}: ConflictEditorProps) {
  const { file: data, loading, error, reload } = useConflictFile(path, file, reloadToken)
  const [draft, setDraft] = useState<{ fingerprint: string | null; choices: ConflictChoice[] }>({
    fingerprint: null,
    choices: []
  })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const regions = data ? regionsIn(data) : []
  // Choices belong to one reading of the file: a new reading starts again.
  const choices =
    data && draft.fingerprint === data.fingerprint ? draft.choices : data ? emptyChoices(data) : []
  const setChoices = (next: ConflictChoice[]): void =>
    setDraft({ fingerprint: data?.fingerprint ?? null, choices: next })
  const choose = (index: number, choice: ConflictChoice): void =>
    setChoices(choices.map((c, i) => (i === index ? choice : c)))

  async function work(job: () => Promise<void>): Promise<void> {
    setBusy(true)
    setProblem(null)
    setNote(null)
    try {
      await job()
    } catch (err) {
      setProblem(errorMessage(err))
    } finally {
      setBusy(false)
      // Even a failed write may have changed the file.
      onChanged()
    }
  }

  const save = (): Promise<void> =>
    work(async () => {
      if (!data?.fingerprint) return
      const result = await window.api.local.resolveConflict(path, {
        path: file,
        fingerprint: data.fingerprint,
        choices
      })
      if (result.staged) onClose()
      else setNote(savedText(result))
    })

  const runAction = (action: ConflictAction): Promise<void> =>
    work(async () => {
      // `false`: the user declined the confirm, and nothing changed.
      if (await window.api.local.resolveConflictFile(path, file, action)) onClose()
    })

  const markable = data?.actions.includes('mark-resolved') ?? false
  const merging = Boolean(data?.segments && regions.length > 0)

  return (
    <Dialog
      title={`Resolve ${file}`}
      description={
        data
          ? `${merging ? `${regions.length} ${regions.length === 1 ? 'conflict' : 'conflicts'} · ` : ''}${conflictKindSentence(data.kind, data.labels)}`
          : undefined
      }
      width={merging ? 'full' : 960}
      onClose={onClose}
      actionsStart={
        data && merging ? (
          <>
            <span className="text-[12px] text-muted-foreground" role="status">
              {note ?? progressText(choices)}
            </span>
            {openCount(choices) < choices.length ? (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setChoices(emptyChoices(data))}
              >
                Undo all
              </Button>
            ) : null}
          </>
        ) : undefined
      }
      actions={
        merging ? (
          <>
            <Button disabled={busy} onClick={onClose}>
              Close
            </Button>
            {!canFinish(choices) ? (
              <Button disabled={busy || !canSaveDraft(choices)} onClick={() => void save()}>
                Save for later
              </Button>
            ) : null}
            <Button
              variant="primary"
              icon="check"
              disabled={busy || !canFinish(choices)}
              onClick={() => void save()}
            >
              Save and mark resolved
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {data ? (
        <p className="m-0 text-[12px] text-muted-foreground">
          {sidesHint(data.operation, data.labels)}
        </p>
      ) : null}
      {error ? (
        <ErrorBanner onRetry={reload} retrying={loading}>
          Could not read this file: {error}
        </ErrorBanner>
      ) : null}
      {problem ? <ErrorBanner onDismiss={() => setProblem(null)}>{problem}</ErrorBanner> : null}
      {!data && loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton label="Reading the file" width="50%" />
          <Skeleton width="85%" />
          <Skeleton width="70%" />
        </div>
      ) : null}

      {data && data.unsupported ? (
        <WholeFile file={data} busy={busy} onRun={(a) => void runAction(a)} />
      ) : null}

      {data && data.segments && regions.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-muted-foreground">
            No conflict markers are left in this file. Mark it as resolved to stage it as it is.
          </p>
          <div>
            <Button
              variant="primary"
              icon="check"
              disabled={busy || !markable}
              onClick={() => void runAction('mark-resolved')}
            >
              Mark as resolved
            </Button>
          </div>
        </div>
      ) : null}

      {data && merging ? (
        <MergeView
          key={data.fingerprint}
          file={data}
          choices={choices}
          disabled={busy}
          onChoose={choose}
          onChoices={setChoices}
        />
      ) : null}
    </Dialog>
  )
}
