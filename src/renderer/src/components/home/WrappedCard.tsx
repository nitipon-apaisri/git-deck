import type { Ref } from 'react'
import {
  BADGE,
  dayCount,
  footerLayout,
  languageSlots,
  monthText,
  streakText,
  wrappedStats,
  yearDays,
  type WrappedData
} from '@shared/wrapped'
import githubLogo from '../../assets/logos/github-dark.svg?inline'
import gitlabLogo from '../../assets/logos/gitlab.svg?inline'
import { heatLevel } from '../../lib/profileView'

// Data URIs, so the saved image carries the logos with it.
const FILES = import.meta.glob<string>('../../assets/logos/lang/*.svg', {
  query: '?inline',
  import: 'default',
  eager: true
})
const SLUGS: Record<string, string> = { 'C++': 'cplusplus', 'C#': 'csharp' }
const languageLogo = (name: string): string | undefined =>
  FILES[`../../assets/logos/lang/${SLUGS[name] ?? name.toLowerCase()}.svg`]

const HEAT_OPACITY = [1, 0.3, 0.5, 0.75, 1]
const ROW_LABELS = ['Longest streak', 'Busiest month', 'Average streak', 'Busiest day']
const muted = 'var(--text-muted)'

/**
 * The "Committed <year>" card as one SVG: the screen and the saved image share it. It is always
 * dark with the orange accent. Fonts are named literally, so the app's font setting cannot move
 * the layout, which is measured in Inter and JetBrains Mono.
 */
export function WrappedCard({
  data,
  selfHosted,
  ref
}: {
  data: WrappedData
  selfHosted: boolean
  ref?: Ref<SVGSVGElement>
}) {
  const stats = wrappedStats(data.days)
  const values = [
    streakText(stats.longest, stats.longestFrom, stats.longestTo),
    monthText(stats.busiestMonth, stats.busiestMonthTotal),
    dayCount(stats.average),
    stats.busiestDay ?? '—'
  ]
  const total = data.total.toLocaleString('en-US')
  const caption = `commits this year${data.estimated ? ' · estimated' : ''}`
  const footer = footerLayout(data.username, selfHosted)
  const slots = languageSlots(data.languages, (name) => !!languageLogo(name))

  // The whole year in week columns, Sunday on top; days after today stay empty.
  const counts = new Map(data.days.map((d) => [d.date, d.count]))
  const year = yearDays(new Date(Date.UTC(data.year, 11, 31)), counts)
  const max = Math.max(1, ...data.days.map((d) => d.count))
  const lead = new Date(Date.UTC(data.year, 0, 1)).getUTCDay()
  const pitch = 336 / Math.ceil((lead + year.length) / 7)
  const cell = pitch * 0.75

  const label = [
    `Committed ${data.year} by ${data.username}${selfHosted ? ' (self-hosted)' : ''}: ${total} ${caption}.`,
    ...ROW_LABELS.map((name, i) => `${name} ${values[i]}.`),
    ...(data.languages.length ? [`Top languages: ${data.languages.join(', ')}.`] : [])
  ].join(' ')

  return (
    <div data-theme="dark" className="flex min-h-0 justify-center bg-transparent">
      <svg
        ref={ref}
        data-accent-dot="orange"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 440 760"
        width={440}
        height={760}
        role="img"
        aria-label={label}
        className="h-auto max-h-[calc(100vh-220px)] w-auto max-w-full rounded-lg"
        fontFamily="'Inter', system-ui, sans-serif"
        fill="var(--text)"
      >
        <rect width={440} height={760} fill="var(--island)" />

        <g fill="none" strokeWidth={4}>
          <path d="M24 50V706" stroke="var(--lane-1)" />
          <path d="M24 340C24 362 48 356 48 378V522C48 544 24 538 24 560" stroke="var(--accent)" />
          <circle cx={24} cy={50} r={8} fill="var(--island)" stroke="var(--lane-1)" />
        </g>
        {[146, 706].map((y) => (
          <circle key={y} cx={24} cy={y} r={7} fill="var(--lane-1)" />
        ))}
        {[384, 428, 472, 516].map((y) => (
          <circle key={y} cx={48} cy={y} r={7} fill="var(--accent)" />
        ))}

        <text x={72} y={55} fontSize={15} fontWeight={600}>
          Committed {data.year}{' '}
          <tspan fontStyle="italic" fontSize={12} fontWeight={400} fill={muted}>
            (01/01 - current)
          </tspan>
        </text>
        {/* Shrinks past 5 characters, so a very large total stays on the card. */}
        <text x={72} y={182} fontSize={Math.min(100, 560 / total.length)} fontWeight={700}>
          {total}
        </text>
        <text x={72} y={216} fontSize={17} fill={muted}>
          {caption}
        </text>

        {year.map((d, i) => {
          const level = heatLevel(d.count, max)
          return (
            <rect
              key={d.date}
              x={72 + Math.floor((lead + i) / 7) * pitch}
              y={250 + ((lead + i) % 7) * pitch}
              width={cell}
              height={cell}
              rx={1}
              fill={level ? 'var(--accent)' : 'var(--hover)'}
              fillOpacity={HEAT_OPACITY[level]}
            />
          )
        })}

        {ROW_LABELS.map((name, i) => (
          <g key={name} fontSize={15}>
            <text x={72} y={389 + i * 44} fill={muted}>
              {name}
            </text>
            <text x={408} y={389 + i * 44} textAnchor="end" fontWeight={500}>
              {values[i]}
            </text>
            {i < 3 ? (
              <rect x={72} y={405 + i * 44} width={336} height={1} fill="var(--line)" />
            ) : null}
          </g>
        ))}

        {slots.length ? (
          <>
            <text x={72} y={589} fontSize={13} fill={muted}>
              Top languages
            </text>
            {slots.map((s) =>
              s.logo ? (
                <image
                  key={s.name}
                  href={languageLogo(s.name)}
                  x={s.x}
                  y={604}
                  width={s.width}
                  height={28}
                />
              ) : (
                <text
                  key={s.name}
                  x={s.x}
                  y={623}
                  fontSize={15}
                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                >
                  {s.text}
                </text>
              )
            )}
          </>
        ) : null}

        <image
          href={data.host === 'github' ? githubLogo : gitlabLogo}
          x={footer.x}
          y={697}
          width={18}
          height={18}
        />
        <text
          x={footer.textX}
          y={711}
          fontSize={15}
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {footer.text}
        </text>
        {footer.badgeX === null ? null : (
          <g fontSize={11} fill={muted}>
            <rect x={footer.badgeX} y={697} width={BADGE} height={18} rx={4} fill="var(--hover)" />
            <text
              x={footer.badgeX + BADGE / 2}
              y={710}
              textAnchor="middle"
              fontFamily="'JetBrains Mono', ui-monospace, monospace"
            >
              Self-hosted
            </text>
          </g>
        )}
      </svg>
    </div>
  )
}
