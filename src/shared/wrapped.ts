/** The "Committed <year>" card: its data and the counting behind it. All dates are UTC. */

export interface DayCount {
  /** YYYY-MM-DD */
  date: string
  count: number
}

export interface WrappedData {
  year: number
  username: string
  host: 'github' | 'gitlab'
  total: number
  /** Every day, 1 January to today. */
  days: DayCount[]
  /** At most 3, most used first. */
  languages: string[]
  /** GitLab: counted from push events. */
  estimated: boolean
  /** GitHub hid private contributions. */
  restricted: boolean
  /** The days add up to less than the total. */
  partial: boolean
}

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

export function yearDays(today: Date, counts: ReadonlyMap<string, number>): DayCount[] {
  const days: DayCount[] = []
  const end = today.toISOString().slice(0, 10)
  for (let t = Date.UTC(today.getUTCFullYear(), 0, 1); ; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10)
    if (date > end) return days
    days.push({ date, count: counts.get(date) ?? 0 })
  }
}

export function wrappedStats(days: readonly DayCount[]): {
  longest: number
  /** The longest streak's first and last day; the earlier one of equal streaks. */
  longestFrom: string | null
  longestTo: string | null
  average: number
  busiestDay: string | null
  busiestMonth: string | null
  busiestMonthTotal: number
} {
  const streaks: number[] = []
  const weekdays = WEEKDAYS.map(() => 0)
  const months = MONTHS.map(() => 0)
  let run = 0
  let longest = 0
  let longestFrom: string | null = null
  let longestTo: string | null = null
  for (const [i, { date, count }] of days.entries()) {
    if (count > 0) {
      run++
      if (run > longest) {
        longest = run
        longestFrom = days[i - run + 1].date
        longestTo = date
      }
      const d = new Date(`${date}T00:00:00Z`)
      weekdays[d.getUTCDay()] += count
      months[d.getUTCMonth()] += count
    } else if (run) {
      streaks.push(run)
      run = 0
    }
  }
  if (run) streaks.push(run)
  // indexOf takes the first of equal sums, so ties go to the earlier one.
  const busiest = (sums: number[], names: string[]): string | null =>
    streaks.length ? names[sums.indexOf(Math.max(...sums))] : null
  const mean = streaks.reduce((a, b) => a + b, 0) / (streaks.length || 1)
  return {
    longest,
    longestFrom,
    longestTo,
    average: Math.round(mean * 10) / 10,
    busiestDay: busiest(weekdays, WEEKDAYS),
    busiestMonth: busiest(months, MONTHS),
    busiestMonthTotal: Math.max(...months)
  }
}

export const dayCount = (n: number): string => `${n} ${n === 1 ? 'DAY' : 'DAYS'}`

/** DD/MM */
const shortDate = (date: string): string => `${date.slice(8)}/${date.slice(5, 7)}`

export function streakText(length: number, from: string | null, to: string | null): string {
  if (!from || !to) return dayCount(length)
  const range = from === to ? shortDate(from) : `${shortDate(from)} - ${shortDate(to)}`
  return `${dayCount(length).toUpperCase()} [ ${range} ]`
}

export const monthText = (month: string | null, total: number): string =>
  month ? `${month.toUpperCase()} [ ${total.toLocaleString('en-US')} committed ]` : '—'

/** Each repository's language shares, weighted by your commits there; the 5 busiest repositories. */
export function topLanguages(
  repos: readonly { commits: number; languages: Record<string, number> }[]
): string[] {
  const score = new Map<string, number>()
  for (const repo of [...repos].sort((a, b) => b.commits - a.commits).slice(0, 5)) {
    const entries = Object.entries(repo.languages)
    const size = entries.reduce((sum, [, n]) => sum + n, 0)
    if (size <= 0) continue
    for (const [name, n] of entries) {
      score.set(name, (score.get(name) ?? 0) + (n / size) * repo.commits)
    }
  }
  return [...score]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name)
}

// Layout of the 440 wide card. Text is monospaced there, 9 units per character at 15px.
const CHAR = 9

/** Width of the "Self-hosted" badge after the username. */
export const BADGE = 85

export function footerLayout(
  username: string,
  selfHosted = false
): { text: string; x: number; textX: number; badgeX: number | null } {
  // The badge takes room, so the name is cut sooner to stay clear of the timeline.
  const limit = selfHosted ? 21 : 28
  const text = username.length > limit ? `${username.slice(0, limit - 1)}…` : username
  const logo = 18 + 8
  const name = text.length * CHAR
  const x = (440 - logo - name - (selfHosted ? 8 + BADGE : 0)) / 2
  const textX = x + logo
  return { text, x, textX, badgeX: selfHosted ? textX + name + 8 : null }
}

/** The language row, x 72 to 408: a logo where there is one, else the name, shortened to fit. */
export function languageSlots(
  names: readonly string[],
  hasLogo: (name: string) => boolean
): { name: string; logo: boolean; x: number; width: number; text: string }[] {
  const slots = names.map((name) => ({ name, logo: hasLogo(name), text: name }))
  const width = (s: (typeof slots)[number]): number =>
    s.logo ? (s.name === 'Go' ? 40 : 28) : s.text.length * CHAR
  const used = (): number => slots.reduce((sum, s) => sum + width(s), 20 * (slots.length - 1))
  while (used() > 336) {
    const longest = slots
      .filter((s) => !s.logo)
      .reduce((a, b) => (b.text.length > a.text.length ? b : a))
    longest.text = `${longest.text.replace(/…$/, '').slice(0, -1)}…`
  }
  let x = 72
  return slots.map((s) => {
    const slot = { ...s, x, width: width(s) }
    x += slot.width + 20
    return slot
  })
}

/** Writes token values into markup that will be read without the app's stylesheets. */
export function inlineVars(svg: string, lookup: (name: string) => string): string {
  return svg.replace(/var\((--[\w-]+)\)/g, (_, name: string) => lookup(name).trim())
}
