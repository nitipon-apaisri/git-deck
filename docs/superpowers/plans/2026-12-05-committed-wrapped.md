# Committed Year-in-Review Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the Home profile, show a "Committed <year>" card for one account and save it as a PNG.

**Architecture:** A new `GitProvider.wrapped(today)` returns per-day commit counts and top languages through the same IPC path as `profile.get`. Pure functions in `src/shared/wrapped.ts` derive the stats and layout. The renderer draws one SVG, used both on screen and for the PNG.

**Tech Stack:** Electron, React, TypeScript, `node:test` under `tsx`, Vite `?inline` imports.

**Spec:** `docs/superpowers/specs/2026-12-05-committed-wrapped-design.md`. Visual reference: boards F and G in https://claude.ai/artifact/Mg9BG6GLWDdvHwdHtE7PMM

## Global Constraints

- Branch `feat/committed-wrapped`. No push. Merge only when the user asks.
- Gitmoji commits `{emoji} ({type}): {message}`, ending `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never `--no-verify`.
- `package.json` `dependencies` stays `react`, `react-dom`, `node-pty`.
- Colours only from tokens; no hex values in components.
- Code that does not need Electron must not import `electron`.
- Never log or expose a token; no repository name on the card, in `WrappedData` or in the image.
- Period: 1 January of the current year to today, UTC.
- Pane-safe: the account is a prop, never global state.

## Review Focus

1. GitHub GraphQL answers 200 with `errors` or no `viewer` (weak token): an error, never a 0-commit card. (Task 2)
2. GitHub per-day entries add up to less than the total (over 100 repositories): `partial` is true and the dialog says so. (Task 2)
3. GitLab events without `push_data` or for a removed branch: ignored. (Task 3)
4. A long username or languages without logos: everything stays inside the card. (Task 5)
5. 1 January, a leap year, and a streak crossing a month boundary: correct counts. (Task 1)

---

### Task 1: Shared types and statistics

**Files:**

- Create: `src/shared/wrapped.ts`
- Test: `tests/wrapped.test.ts`

**Interfaces (produces):**

```ts
export interface DayCount {
  date: string
  count: number
} // date is YYYY-MM-DD
export interface WrappedData {
  year: number
  username: string
  host: 'github' | 'gitlab'
  total: number
  days: DayCount[] // every day, 1 January to today
  languages: string[] // at most 3, most used first
  estimated: boolean // GitLab
  restricted: boolean // GitHub hid private contributions
  partial: boolean // the days add up to less than the total
}
export function yearDays(today: Date, counts: ReadonlyMap<string, number>): DayCount[]
export function wrappedStats(days: readonly DayCount[]): {
  longest: number
  average: number
  busiestDay: string | null
  busiestMonth: string | null
}
export function topLanguages(
  repos: readonly { commits: number; languages: Record<string, number> }[]
): string[]
```

- [ ] **Step 1: Write the failing tests**

```ts
const at = (iso: string): Date => new Date(`${iso}T12:00:00Z`)

test('yearDays runs from 1 January to today, leap years included', () => {
  assert.deepEqual(yearDays(at('2026-01-01'), new Map([['2026-01-01', 2]])), [
    { date: '2026-01-01', count: 2 }
  ])
  assert.equal(yearDays(at('2028-03-01'), new Map()).length, 61)
})

test('wrappedStats: streaks cross months, a single day counts as 1', () => {
  const days = yearDays(
    at('2026-02-10'),
    new Map([
      ['2026-01-30', 1],
      ['2026-01-31', 1],
      ['2026-02-01', 1],
      ['2026-02-05', 9]
    ])
  )
  assert.deepEqual(wrappedStats(days), {
    longest: 3,
    average: 2,
    busiestDay: 'Thursday',
    busiestMonth: 'February'
  })
})

test('wrappedStats with no commits', () => {
  assert.deepEqual(wrappedStats(yearDays(at('2026-01-03'), new Map())), {
    longest: 0,
    average: 0,
    busiestDay: null,
    busiestMonth: null
  })
})

test('topLanguages weights shares by commits and reads only the 5 busiest repos', () => {
  const repos = [
    { commits: 100, languages: { TypeScript: 900, CSS: 100 } },
    { commits: 50, languages: { Go: 10 } },
    ...Array.from({ length: 3 }, () => ({ commits: 20, languages: { Shell: 1 } })),
    { commits: 1, languages: { Rust: 1 } }
  ]
  assert.deepEqual(topLanguages(repos), ['TypeScript', 'Shell', 'Go'])
  assert.deepEqual(topLanguages([{ commits: 3, languages: {} }]), [])
})
```

- [ ] **Step 2:** `node --import tsx --test tests/wrapped.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** `average` is the mean length of all streaks rounded to one decimal. Busiest weekday and month are by commit sum, full English names; ties go to the earlier one (Sunday first, January first). All dates in UTC.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `✨ (feat): year-in-review statistics`

### Task 2: GitHub data

**Files:**

- Modify: `src/main/providers/github.ts`, `src/main/providers/types.ts`
- Test: `tests/wrapped-providers.test.ts`

**Interfaces:**

- Consumes: Task 1.
- Produces: `GitProvider.wrapped(today: Date): Promise<WrappedData>`. `GitHubProvider` implements it. (Task 3 completes the interface for GitLab; run `pnpm typecheck` there.)

**Query:** `viewer.contributionsCollection(from:, to:)` once per started quarter (`<year>-01-01T00:00:00Z` to `<year>-03-31T23:59:59Z`, and so on; future quarters are skipped), requesting `totalCommitContributions`, `restrictedContributionsCount`, and `commitContributionsByRepository(maxRepositories: 100) { repository { id languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name } } } } contributions(first: 100) { nodes { occurredAt commitCount } } }`. Username from `GET /user`. GraphQL URL as in `getProfile`.

- [ ] **Step 1: Write the failing tests** against a local `node:http` server (pattern in `tests/providers.test.ts`), `today = 2026-05-10T00:00:00Z`:
  - `github wrapped sums quarters`: 2 GraphQL calls; Q1 total 3, Q2 total 2, same repository id in both → `total === 5`, `days.length === 130`, the day counts match `occurredAt.slice(0, 10)`, `languages` is `['TypeScript']`, `estimated === false`, `partial === false`; `JSON.stringify(result)` contains no repository id or name.
  - `github wrapped flags partial and restricted`: total 10, day entries 4, restricted 2 → `partial` and `restricted` true.
  - `github wrapped rejects GraphQL errors`: `200 { errors: [{ message: 'nope' }] }` and `200 { data: {} }` → `assert.rejects` with `HttpError`, and the message does not contain the token.
- [ ] **Step 2:** `node --import tsx --test tests/wrapped-providers.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `wrapped(today)`. Any quarter failing rejects the whole call. Merge repositories by `id` before `topLanguages`.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `✨ (feat): GitHub year-in-review data`

### Task 3: GitLab data

**Files:**

- Modify: `src/main/providers/gitlab.ts`
- Test: `tests/wrapped-providers.test.ts`

**Interfaces:** implements `wrapped(today)` with `estimated: true`, `restricted: false`, `partial: false`.

**Requests:** `GET /user`; `GET /users/:id/events?action=pushed&per_page=100&after=&before=` in 31-day windows (`after`/`before` exclusive) covering 1 January to today, `paginate(..., EVENT_PAGES)`; then `GET /projects/:id/languages` for the 5 projects with the most commits.

- [ ] **Step 1: Write the failing tests**
  - `gitlab wrapped sums pushed commits`: events with `push_data.commit_count` 3 and 2 on two days, one with `push_data: { action: 'removed', commit_count: 0 }`, one without `push_data`, one dated last year → `total === 5`, `estimated === true`, languages from the stub.
  - `gitlab wrapped keeps the numbers when languages fail`: a `/languages` 500 → `languages` is `[]`, `total` unchanged.
  - `gitlab wrapped rejects when events fail`: events 500 → `assert.rejects`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Drop events dated before 1 January or after today.
- [ ] **Step 4:** Run the tests and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `✨ (feat): GitLab year-in-review estimate`

### Task 4: IPC

**Files:**

- Modify: `src/shared/api.ts` (`profile.wrapped`, `IPC.profileWrapped: 'profile:wrapped'`), `src/main/service.ts` (beside `profile.get`), `src/main/ipcTable.ts`, `src/preload/index.ts`
- Test: `tests/service.test.ts`

**Interfaces (produces):** `window` API `profile.wrapped(accountId: string): Promise<WrappedData>`, wrapped and errored exactly as `profile.get`. The service passes `new Date()`.

- [ ] **Step 1: Write the failing test**, following the existing `profile` or account tests in `tests/service.test.ts`: an unknown account id gives the same error result as `profile.get`.
- [ ] **Step 2:** `node --import tsx --test tests/service.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the four edits.
- [ ] **Step 4:** Test and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `✨ (feat): IPC for the year-in-review card`

### Task 5: The card

**Files:**

- Modify: `src/shared/wrapped.ts`, `tests/wrapped.test.ts`, `src/renderer/src/main.tsx` (add `@fontsource/inter/latin-700.css`)
- Create: `src/renderer/src/components/home/WrappedCard.tsx`, `src/renderer/src/assets/logos/lang/*.svg`

**Interfaces (produces):**

```ts
// src/shared/wrapped.ts
export function footerLayout(username: string): { text: string; x: number; textX: number }
export function languageSlots(
  names: readonly string[],
  hasLogo: (name: string) => boolean
): { name: string; logo: boolean; x: number; width: number; text: string }[]
// WrappedCard.tsx
export function WrappedCard(props: { data: WrappedData; ref?: Ref<SVGSVGElement> }): JSX.Element
```

- [ ] **Step 1: Write the failing tests**

```ts
test('footer: logo and name are centred, a long name is cut', () => {
  assert.deepEqual(footerLayout('ab'), { text: 'ab', x: 198, textX: 224 })
  const long = footerLayout('x'.repeat(60))
  assert.equal(long.text.length, 28)
  assert.ok(long.text.endsWith('…') && long.x >= 64)
})

test('language slots stay inside the card', () => {
  const slots = languageSlots(
    ['Jupyter Notebook', 'Objective-C++', 'Common Workflow Language'],
    () => false
  )
  const last = slots[slots.length - 1]
  assert.ok(last.x + last.width <= 408)
  assert.equal(slots.length, 3)
})
```

- [ ] **Step 2:** Run `tests/wrapped.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the layout.** Mono advance 9px at 15px; logo 18px, gap 8px, centre of 440. Language slots start at x=72, gap 20, logo slot 28px (40px for Go), text slot 9px per character, shortened with `…` to fit 336px in total.
- [ ] **Step 4: Add logos** from svgl.app for: TypeScript, JavaScript, Python, Java, Go, Rust, C, C++, C#, PHP, Ruby, Swift, Kotlin, Dart, HTML, CSS, SCSS, Shell, Vue, Svelte. Use the dark-background variant where there is one. Download into an empty scratch directory and reject any file containing `<script`, `foreignObject` or `onload`. A language svgl does not have stays as text.
- [ ] **Step 5: Implement `WrappedCard`** as `<svg viewBox="0 0 440 760" role="img">` with an `aria-label` that states every figure and language name. Geometry, copied from board F:
  - Background `var(--island)`. Title "Committed {year}" x=72, baseline 55, 15px/600.
  - Total x=72, baseline ~182, 100px/700, formatted `en-US`. Caption at baseline ~216, 17px muted: "commits this year", plus " · estimated" when `data.estimated`.
  - Heatmap from y=250: whole year, 7 rows from Sunday, columns fitted to 336px (about 5px cells), days after today empty. Empty `var(--hover)`; levels from `heatLevel` as `var(--accent)` at opacity .3, .5, .75, 1. No month labels.
  - Four 44px rows from y=362: Longest streak, Average streak, Busiest day, Busiest month; `var(--line)` dividers; "1 day" singular.
  - "Top languages" label at y=576, slots at y=604; the whole block is omitted when `languages` is empty.
  - Footer at y=706: `BrandLogo` file for the host and the username in `'JetBrains Mono'`.
  - Lines 4px: `var(--lane-1)` from (24,50) to (24,706) with a ring r=8 at the top and dots r=7 at y=146 and 706; branch `var(--accent)` `M24 340C24 362 48 356 48 378V522C48 544 24 538 24 560` with dots r=7 at x=48, y=384, 428, 472, 516.
  - Text uses `'Inter'` literally, not `--font-sans`. Wrapper has `data-theme="dark"`, the svg `data-accent-dot="orange"`, so colours stay fixed under any setting. Logos are `<image href>` with `?inline` data URIs.
- [ ] **Step 6:** Tests, `pnpm typecheck`, `pnpm lint`. Expected: PASS.
- [ ] **Step 7: Commit** `✨ (feat): Committed year-in-review card`

### Task 6: Save as image

**Files:**

- Create: `src/renderer/src/lib/wrappedImage.ts`
- Test: `tests/wrapped.test.ts`

**Interfaces (produces):**

```ts
export function inlineVars(svg: string, lookup: (name: string) => string): string
export async function saveCardPng(svg: SVGSVGElement, fileName: string): Promise<void>
```

- [ ] **Step 1: Write the failing test**

```ts
test('inlineVars replaces every token reference', () => {
  const out = inlineVars('<rect fill="var(--island)" stroke="var(--accent)"/>', (n) =>
    n === '--island' ? ' #111111' : '#222222'
  )
  assert.equal(out, '<rect fill="#111111" stroke="#222222"/>')
})
```

- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** `saveCardPng`: serialise a clone with width 880 and height 1520; resolve variables from `getComputedStyle(svg)`; insert `@font-face` rules for Inter 400/500/600/700 and JetBrains Mono 400 using `?inline` woff2 from `@fontsource`; load as a `data:image/svg+xml` URL (the CSP allows `data:`, not `blob:`); draw on a canvas; download with `<a download>`. Reject with an `Error` if the image fails to load. Keep the file free of top-level Vite imports in `inlineVars`' path so `tsx` can load it: put the `?inline` imports behind a dynamic `import()` of `wrappedFonts.ts`.
- [ ] **Step 4:** Tests and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `✨ (feat): save the Committed card as PNG`

### Task 7: Dialog, button, docs and check

**Files:**

- Create: `src/renderer/src/components/home/WrappedDialog.tsx`
- Modify: `src/renderer/src/components/home/HomeProfile.tsx` (header, right side), `docs/DECISIONS.md`

**Interfaces:** `WrappedDialog({ accountId, onClose }: { accountId: string; onClose: () => void })`.

- [ ] **Step 1: Implement** with the house `Dialog` (520), titled "Committed {year}". States: loading (`Spinner`), error (`ErrorBanner` with retry), `total === 0` ("No commits yet this year."), card scaled to `max-height: calc(100vh - 220px)`. A response arriving after close or account change is ignored. Footer: one primary "Save as image" (busy while saving, disabled without a card); file name `committed-{year}-{username}.png`. A failed save shows an `ErrorBanner`.
- [ ] **Step 2: Notes under the card:** estimated: "GitLab figures are estimated from your push events."; restricted: "Some private contributions are not included."; partial: "Streaks and busiest day cover your 100 most active repositories per quarter."
- [ ] **Step 3:** Add a ghost `Button` "Committed {year}" to the profile header, keyed by `account.id` so switching accounts closes the dialog.
- [ ] **Step 4:** Log in `docs/DECISIONS.md`: SVG rendering, weight 700 exception, fixed colours, text fallback for languages, GitLab estimate.
- [ ] **Step 5:** `pnpm typecheck && pnpm test && pnpm lint && pnpm format:check && pnpm build`. Expected: all pass.
- [ ] **Step 6: Manual check** with `pnpm dev` (say plainly if there is no display): open for a GitHub and a GitLab account; compare with boards F and G in dark, light and warm; save a PNG and confirm fonts, logos and colours survived; compare one account's total with its host profile.
- [ ] **Step 7: Commit** `✨ (feat): open Committed from the Home profile`
- [ ] **Step 8:** README sync with the `doc-writer` subagent, commit `📝 (docs): sync README`. Do not merge until the user asks.
