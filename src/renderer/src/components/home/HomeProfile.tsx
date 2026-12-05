import { useId, useMemo, useState, type ReactNode } from 'react'
import type { Account, EventKind, ProfileInfo, Repo } from '@shared/types'
import { timeAgo } from '../../lib/format'
import { hostTileOf } from '../../lib/presets'
import { readStored, writeStored } from '../../state/storage'
import { useProfile } from '../../state/profileData'
import { useElementSize } from '../../state/useElementSize'
import { useNow } from '../../state/useNow'
import { isNarrow } from '../../lib/splitLayout'
import { ActivityStatList, CARD, CARD_HEADING, MUTED } from '../repo/CommitsCard'
import { activityStats } from '../../lib/repoView'
import {
  Avatar,
  Button,
  ErrorBanner,
  Heatmap,
  HostTile,
  Icon,
  IconButton,
  Skeleton,
  Spinner,
  type IconName
} from '../ui'
import { cn } from '@/lib/cn'
import { WrappedDialog } from './WrappedDialog'

const EVENT_ICONS: Record<EventKind, IconName> = {
  push: 'arrow-up',
  create: 'plus',
  delete: 'trash',
  pr: 'swap',
  merge: 'check',
  issue: 'alert',
  comment: 'edit',
  star: 'star',
  fork: 'git-branch',
  other: 'activity'
}

const ACCOUNT_KEY = 'gitdeck.homeAccount'
const HIDE_NAMES_KEY = 'gitdeck.hideRepoNames'
const HIDDEN_NAME = '******'

interface HomeProfileProps {
  accounts: Account[]
  /** Loaded repositories by account, to open a profile repo that is in the sidebar. */
  reposByAccount: Record<string, Repo[]>
  onOpenRepo: (repoKey: string) => void
  onConnect: () => void
}

/** The Home screen: one account at a time, with a switcher. Needs no repository. */
export function HomeProfile({ accounts, reposByAccount, onOpenRepo, onConnect }: HomeProfileProps) {
  const [picked, setPicked] = useState(() => readStored(ACCOUNT_KEY))
  const account = accounts.find((a) => a.id === picked) ?? accounts[0] ?? null
  const { profile, loading, error, reload } = useProfile(account?.id ?? null)

  if (!account) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <h2 className="m-0 text-[15px] leading-5.5 font-semibold">Home needs an account</h2>
        <p className="m-0 mb-2 text-muted-foreground">
          Connect GitHub or GitLab to see your profile, repositories and activity here.
        </p>
        <Button variant="primary" onClick={onConnect}>
          Add an account
        </Button>
      </div>
    )
  }

  function pick(id: string): void {
    setPicked(id)
    writeStored(ACCOUNT_KEY, id)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6">
      {accounts.length > 1 ? (
        <div role="group" aria-label="Account" className="flex flex-wrap gap-2">
          {accounts.map((a) => {
            const { tile, host } = hostTileOf(a.type, a.baseUrl)
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === account.id}
                onClick={() => pick(a.id)}
                className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-(--border-strong) bg-transparent px-3 text-foreground hover:bg-accent aria-pressed:border-transparent aria-pressed:bg-(--selection)"
              >
                <HostTile tile={tile} host={host} brand={a.type} />
                {a.label}
              </button>
            )
          })}
        </div>
      ) : null}

      {error ? (
        <ErrorBanner onRetry={reload}>Could not load this profile: {error}</ErrorBanner>
      ) : null}
      {profile ? (
        <ProfileBody
          account={account}
          profile={profile}
          updating={loading}
          repos={reposByAccount[account.id] ?? []}
          onOpenRepo={onOpenRepo}
        />
      ) : loading ? (
        <ProfileSkeleton />
      ) : null}
    </div>
  )
}

function ProfileBody({
  account,
  profile,
  updating,
  repos,
  onOpenRepo
}: {
  account: Account
  profile: ProfileInfo
  updating: boolean
  repos: Repo[]
  onOpenRepo: (repoKey: string) => void
}) {
  const now = useNow()
  const [hideNames, setHideNames] = useState(() => readStored(HIDE_NAMES_KEY) === '1')
  const repoName = (name: string): string => (hideNames ? HIDDEN_NAME : name)
  const toggleNames = (): void => {
    setHideNames(!hideNames)
    writeStored(HIDE_NAMES_KEY, hideNames ? '0' : '1')
  }
  const { ref, width } = useElementSize<HTMLDivElement>()
  const narrow = isNarrow(width)
  const noun = profile.heatmap?.source === 'events' ? 'event' : 'contribution'
  const byFullName = useMemo(() => new Map(repos.map((r) => [r.fullName, r.key])), [repos])
  const ago = (iso: string): string => {
    const t = Date.parse(iso)
    return Number.isNaN(t) ? '' : timeAgo(t, now)
  }
  const name = profile.name || profile.username
  const heatmapNote = profile.heatmap
    ? profile.heatmap.source === 'events'
      ? 'Counted from events'
      : `From ${account.host}`
    : null

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-5">
        <Avatar src={profile.avatarUrl || undefined} name={name} size={56} />
        <div className="flex min-w-0 flex-1 basis-80 flex-col gap-1">
          <h1 className="m-0 flex items-center gap-2 text-[22px] leading-7 font-semibold">
            {name}
            {updating ? <Spinner label="Updating profile" /> : null}
          </h1>
          <div className="font-mono text-[12px] leading-4 text-muted-foreground">
            @{profile.username} · {account.label}
          </div>
          {profile.bio ? <p className="m-0 max-w-140">{profile.bio}</p> : null}
        </div>
        {/* Keyed, so switching accounts closes the dialog. */}
        <Committed key={account.id} account={account} />
        <IconButton
          label={hideNames ? 'Show repository names' : 'Hide repository names'}
          icon={hideNames ? 'eye-off' : 'eye'}
          onClick={toggleNames}
        />
      </header>

      <Card title="Contributions" sub="Last 12 months" note={heatmapNote}>
        {profile.heatmap ? (
          <div className={cn('flex gap-6', narrow ? 'flex-col' : 'items-stretch')}>
            <div className="flex min-w-0 flex-auto flex-col gap-2">
              <Heatmap
                days={profile.heatmap.days}
                noun={noun}
                label={`${profile.heatmap.total} ${noun}s in the last 12 months`}
              />
            </div>
            <ActivityStatList
              stats={activityStats(profile.heatmap.days)}
              narrow={narrow}
              totalLabel={profile.heatmap.source === 'events' ? 'Events' : 'Contributions'}
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md bg-(--warning-bg) px-3 py-2 text-(--warning-text)">
            <Icon name="alert" size="sm" />
            Unavailable. The host did not return a contribution calendar or events.
          </div>
        )}
      </Card>

      <div
        className={cn(
          'items-start gap-4',
          narrow ? 'flex flex-col' : 'grid grid-cols-[minmax(0,1fr)_320px]'
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          <Card
            title={profile.repoKind === 'pinned' ? 'Pinned repositories' : 'Recent repositories'}
          >
            {profile.repos.length === 0 ? (
              <p className="m-0 text-muted-foreground">No repositories to show.</p>
            ) : (
              <div className={cn('grid gap-2', narrow ? 'grid-cols-1' : 'grid-cols-2')}>
                {profile.repos.map((r) => {
                  const key = byFullName.get(r.fullName)
                  const body = (
                    <>
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon name="repo" size="sm" />
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {repoName(r.fullName)}
                        </span>
                        <span className="flex-none text-[12px] leading-4 text-muted-foreground">
                          {ago(r.updatedAt)}
                        </span>
                      </span>
                      <span className="text-[12px] leading-4 text-muted-foreground">
                        {r.description || 'No description'}
                      </span>
                      {r.language ? (
                        <span className="text-[12px] leading-4 text-muted-foreground">
                          {r.language}
                        </span>
                      ) : null}
                    </>
                  )
                  const cls = 'flex min-w-0 flex-col gap-1 rounded-md bg-secondary p-3 text-left'
                  return key ? (
                    <button
                      key={r.fullName}
                      type="button"
                      className={cn(
                        cls,
                        'cursor-pointer bg-transparent text-foreground hover:bg-accent'
                      )}
                      onClick={() => onOpenRepo(key)}
                    >
                      {body}
                    </button>
                  ) : (
                    <div key={r.fullName} className={cls} title="Not in your repository list">
                      {body}
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          <Card title="Recent activity">
            {profile.events.length === 0 ? (
              <p className="m-0 text-muted-foreground">No recent activity.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {profile.events.map((e, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-3 rounded-md px-3 py-2 hover:bg-(--hover)"
                  >
                    <span className="mt-0.5">
                      <Icon name={EVENT_ICONS[e.kind]} size="sm" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span className="flex-none">{e.text}</span>
                        {e.repo ? (
                          <span className="min-w-0 truncate text-muted-foreground">
                            {repoName(e.repo)}
                          </span>
                        ) : null}
                      </span>
                      {e.detail ? (
                        <span
                          className="truncate text-[12px] leading-4 text-muted-foreground"
                          title={e.detail}
                        >
                          {e.detail}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex-none text-[12px] leading-4 text-muted-foreground">
                      {ago(e.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-3 self-stretch">
          <Card title="About">
            <dl className="m-0 flex flex-col gap-2">
              <Row label="Organizations">{profile.orgs.length}</Row>
              <Row
                label={
                  profile.heatmap?.source === 'events'
                    ? 'Events, 12 months'
                    : 'Contributions, 12 months'
                }
              >
                {profile.heatmap ? profile.heatmap.total : '—'}
              </Row>
              <Row label="Recent events">{profile.events.length}</Row>
              {profile.followers !== null ? <Row label="Followers">{profile.followers}</Row> : null}
              {profile.following !== null ? <Row label="Following">{profile.following}</Row> : null}
            </dl>
          </Card>

          {profile.orgs.length > 0 ? <OrgsCard orgs={profile.orgs} /> : null}
        </div>
      </div>

      <p className="m-0 text-[12px] leading-4 text-muted-foreground">
        Profile data is read with your account token, which stays encrypted in your OS keychain.
      </p>
    </div>
  )
}

// Each bar of the chart icon rises from its foot, one after another.
const GROWING_BARS = cn(
  '[&_path]:origin-bottom [&_path]:[transform-box:fill-box] [&_path]:motion-safe:animate-bar-grow',
  '[&_path:nth-child(2)]:[animation-delay:90ms] [&_path:nth-child(3)]:[animation-delay:180ms]'
)

function Committed({ account }: { account: Account }) {
  const [open, setOpen] = useState(false)
  // The bars grow once on mount, then again on each hover or keyboard focus.
  const [growing, setGrowing] = useState(true)
  const grow = (): void => setGrowing(true)
  return (
    <>
      <Button
        variant="soft"
        className={cn(
          'border border-(--accent)/40 hover:border-(--accent) focus-visible:border-(--accent)',
          growing && GROWING_BARS
        )}
        onClick={() => setOpen(true)}
        onPointerEnter={grow}
        onFocus={grow}
        // The last bar ends last.
        onAnimationEnd={(e) => {
          if ((e.target as Element).matches(':last-child')) setGrowing(false)
        }}
      >
        <Icon name="bar-chart" size="sm" />
        Committed {new Date().getUTCFullYear()}
      </Button>
      {open ? (
        <WrappedDialog
          accountId={account.id}
          selfHosted={hostTileOf(account.type, account.baseUrl).host === 'selfhosted'}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function Card({
  title,
  sub,
  note,
  children
}: {
  title: string
  sub?: string
  note?: string | null
  children: ReactNode
}) {
  const id = useId()
  return (
    <section className={CARD} aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className={CARD_HEADING} id={id}>
          {title}
          {sub ? <span className={cn(MUTED, 'ml-2 font-normal')}>{sub}</span> : null}
        </h2>
        {note ? <span className={MUTED}>{note}</span> : null}
      </div>
      {children}
    </section>
  )
}

const TOP_ORGS = 10

function OrgsCard({ orgs }: { orgs: ProfileInfo['orgs'] }) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? orgs : orgs.slice(0, TOP_ORGS)
  return (
    <Card title="Organizations">
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Organizations">
        {shown.map((o) => (
          <li key={o.name} className="flex h-7 items-center gap-1.5 rounded-sm bg-secondary px-2.5">
            <Avatar src={o.avatarUrl || undefined} name={o.name} size={24} />
            {o.name}
          </li>
        ))}
      </ul>
      {orgs.length > TOP_ORGS ? (
        <div>
          <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer' : `Show all (${orgs.length - TOP_ORGS} more)`}
          </Button>
        </div>
      ) : null}
    </Card>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-5 items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 truncate text-right">{children}</dd>
    </div>
  )
}

function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-5">
        <Skeleton circle width={32} height={32} label="Loading profile" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton width={180} height={22} />
          <Skeleton width={260} />
        </div>
      </div>
      <Skeleton height={96} />
      <Skeleton height={140} />
    </div>
  )
}
