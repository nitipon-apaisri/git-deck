import type { ReactNode } from 'react'
import type { Account, Repo } from '@shared/types'
import type { PaneId } from '../lib/splitState'
import type { Split } from '../state/useSplit'
import { RepoPane } from './repo/RepoPane'
import { EmptyPane, type EmptyKind } from './split/EmptyPane'
import { SplitView } from './split/SplitView'
import { Island } from './ui'

interface MainPaneProps {
  split: Split
  repos: Repo[]
  accounts: Account[]
  /** repo key -> local folder */
  links: Record<string, string>
  /** Some account is still loading its repositories. */
  loading: boolean
  onLinksChanged: () => void
  /** The project overview. It replaces the panes while it shows. */
  overview: ReactNode
  /** Names the overview region for assistive tech: the project overview, or Home. */
  overviewLabel?: string
  /** The sidebar's details places, one per pane. */
  detailsSlots: [HTMLElement | null, HTMLElement | null]
  onOpenRepo: (repoKey: string) => void
}

/**
 * One repository, or two in Split View. Each pane is a `RepoPane` keyed by its
 * repository, so a swap moves a pane (graph, scroll and all) instead of rebuilding it.
 */
export function MainPane({
  split,
  repos,
  accounts,
  links,
  loading,
  onLinksChanged,
  overview,
  overviewLabel = 'Project overview',
  detailsSlots,
  onOpenRepo
}: MainPaneProps) {
  const { state } = split

  function pane(id: PaneId) {
    const { repoKey, tab } = state.panes[id]
    const repo = repoKey ? repos.find((r) => r.key === repoKey) : undefined
    const active = state.active === id
    if (repo) {
      return (
        <RepoPane
          key={repo.key}
          repo={repo}
          account={accounts.find((a) => a.id === repo.accountId) ?? null}
          linkedPath={links[repo.key]}
          active={active}
          tab={tab}
          onTabChange={(next) => split.setTab(id, next)}
          onActivate={() => split.setActive(id)}
          onLinksChanged={onLinksChanged}
          paneNumber={id === 0 ? 1 : 2}
          split={state.enabled}
          onClose={() => split.close(id)}
          detailsSlot={detailsSlots[id]}
          onOpenRepo={onOpenRepo}
        />
      )
    }
    const waiting = repoKey !== null && loading
    const kind: EmptyKind = waiting ? 'loading' : state.enabled ? 'pick' : 'select'
    return (
      <EmptyPane
        key={`empty-${id}`}
        pane={id}
        kind={kind}
        active={active}
        onActivate={() => split.setActive(id)}
        onClose={state.enabled ? () => split.close(id) : undefined}
      />
    )
  }

  if (overview) {
    return (
      <main className="flex min-h-0 min-w-0 flex-1" aria-label={overviewLabel}>
        <Island key={overviewLabel} className="flex-1 animate-rise motion-reduce:animate-none">
          {overview}
        </Island>
      </main>
    )
  }

  return (
    <main className="flex min-h-0 min-w-0 flex-1" aria-label="Repositories">
      <SplitView
        enabled={state.enabled}
        orientation={state.orientation}
        ratio={state.ratio}
        onRatioChange={split.setRatio}
        first={pane(state.enabled ? 0 : state.active)}
        second={state.enabled ? pane(1) : null}
      />
    </main>
  )
}
