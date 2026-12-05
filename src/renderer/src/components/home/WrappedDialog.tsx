import { useEffect, useRef, useState } from 'react'
import type { WrappedData } from '@shared/wrapped'
import { errorMessage } from '../../lib/errors'
import type { ButtonActivity } from '../../lib/operationView'
import { Dialog, ErrorBanner, IconButton, Spinner } from '../ui'
import { WrappedCard } from './WrappedCard'
import { saveCardPng } from './wrappedImage'

const NOTES = {
  restricted: 'Some private contributions are not included.',
  partial:
    'Streaks, busiest day and busiest month cover your 100 most active repositories per quarter.'
} as const

/** The "Committed <year>" card of one account, read fresh each time it opens. */
export function WrappedDialog({
  accountId,
  selfHosted,
  onClose
}: {
  accountId: string
  selfHosted: boolean
  onClose: () => void
}) {
  const [data, setData] = useState<WrappedData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState<ButtonActivity>('idle')
  const [attempt, setAttempt] = useState(0)
  const card = useRef<SVGSVGElement>(null)

  useEffect(() => {
    let cancelled = false
    window.api.profile
      .wrapped(accountId)
      .then((answer) => {
        if (!cancelled) setData(answer)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [accountId, attempt])

  const shown = data && data.total > 0 ? data : null

  async function save(): Promise<void> {
    if (!card.current || !shown) return
    setSaving('busy')
    setSaveError(null)
    try {
      await saveCardPng(card.current, `committed-${shown.year}-${shown.username}.png`)
      setSaving('success')
    } catch (err) {
      setSaveError(errorMessage(err))
      setSaving('error')
    }
  }

  return (
    <Dialog
      title="Committed"
      hideTitle
      width={520}
      onClose={onClose}
      headerActions={
        <IconButton
          label="Save as image"
          icon="download"
          activity={saving}
          disabled={!shown || saving === 'busy'}
          onClick={() => void save()}
        />
      }
    >
      {error ? (
        // Clear of the floating header buttons.
        <div className="pt-8">
          <ErrorBanner
            onRetry={() => {
              setError(null)
              setAttempt((n) => n + 1)
            }}
          >
            Could not load your commits: {error}
          </ErrorBanner>
        </div>
      ) : !data ? (
        <div className="flex justify-center py-8">
          <Spinner label="Counting your commits" />
        </div>
      ) : !shown ? (
        <p className="m-0 py-4 text-center text-muted-foreground">No commits yet this year.</p>
      ) : (
        <WrappedCard ref={card} data={shown} selfHosted={selfHosted} />
      )}
      {saveError ? <ErrorBanner>Could not save the image: {saveError}</ErrorBanner> : null}
      {data
        ? (Object.keys(NOTES) as (keyof typeof NOTES)[])
            .filter((key) => data[key])
            .map((key) => (
              <p key={key} className="m-0 text-[12px] leading-4 text-muted-foreground">
                {NOTES[key]}
              </p>
            ))
        : null}
    </Dialog>
  )
}
