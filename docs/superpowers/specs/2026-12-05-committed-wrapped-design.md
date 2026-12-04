# Committed <year>: a year-in-review card

## Intent

A Spotify Wrapped style summary of one account's year, made to look good enough to share.

Design reference: board "F · Committed 2026" in
https://claude.ai/artifact/Mg9BG6GLWDdvHwdHtE7PMM (private; sample data).

## Goals

- One card per connected account: total commits, commit heatmap, longest streak, average streak,
  busiest weekday, busiest month, top 3 languages.
- "Save as image" produces a PNG of the card.
- No repository names anywhere on the card, so it is safe to share.

## Non-goals

Past years, lines added or removed, hour of day, a combined card across accounts, other card styles,
direct posting to social networks.

## Anti-goals

- A wrong number shown as if it were exact.
- A repository name or token in the card or the saved image.
- A new runtime dependency.

## Approaches

| Approach                       | Trade-off                                                    |
| ------------------------------ | ------------------------------------------------------------ |
| A. Host APIs (**chosen**)      | No clones needed. New fetching code. GitLab is an estimate.  |
| B. Reuse the Home heatmap data | Least work, but counts contributions or events, not commits. |
| C. Read local clones           | Exact, but misses every repository that is not cloned.       |

## Behaviour

- A button on the Home profile opens a dialog for the account being viewed.
- Available all year. Period: 1 January of the current year to today (UTC). The title is
  "Committed <year>".
- Nothing is cached, like the rest of the profile. The dialog has loading, error (with retry) and
  "no commits yet this year" states.
- The card is always dark.

## Card

440 x 760, as in the design reference:

- "Committed <year>" top left.
- Total commits, weight 700 (a deliberate exception to the 400–600 rule).
- On GitLab accounts the line under the total reads "commits this year · estimated", on screen and
  in the saved image.
- Heatmap of commits per day, with no month labels.
- Longest streak with its dates, average streak, busiest day, busiest month with its commit count.
- Top languages: logo only, no names or percentages, most used first. The name is the logo's
  accessible label.
- Bottom centre: host mark, then the username, in `font-mono`. A self-hosted account (GitHub
  Enterprise or self-hosted GitLab) adds a "Self-hosted" badge; the host name is not shown.
- Thick (4px) blue main line down the left with an orange branch carrying a dot per stat.
- Inter elsewhere. No GitDeck logo or name.

## Definitions

- **Streak:** consecutive days with at least one commit. A single day is a streak of 1.
- **Average streak:** mean length of all streaks in the period, one decimal.
- **Busiest day / month:** the weekday / month with the most commits. Ties go to the earlier one.
- **Top languages:** from the 5 repositories with the most commits. Each repository's language
  shares are weighted by your commits there; the top 3 names are shown.

## Data

New provider method (`GitProvider`), IPC channel and preload entry, following `getProfile`.
Counting and streaks are pure functions so they run under `tsx` tests.

**GitHub and GitHub Enterprise (GraphQL).** `contributionsCollection(from, to)`, one query per
quarter so no repository exceeds the 100 daily entries per page:
`totalCommitContributions`, `restrictedContributionsCount`, and
`commitContributionsByRepository(maxRepositories: 100)` with each repository's languages and daily
`commitCount`. The total comes from `totalCommitContributions`; days and months come from the
per-repository entries. GitHub counts only default-branch (or `gh-pages`) commits under a linked
email. If `restrictedContributionsCount` is above 0, the dialog says some private work is not
included.

**GitLab.com and self-hosted.** The user's push events for the year, reusing the windowed paging in
`gitlab.ts`; sum `push_data.commit_count` per day and per project. Languages from
`/projects/:id/languages`. The dialog says the figures are estimates: a push can include other
people's commits, and a very busy window is capped.

**Failures.** If any commit-count request fails, show the error and no card. If only languages
fail, leave that row out.

## Rendering and saving

- The card is a single SVG React component, scaled to fit the dialog (the app's minimum window
  height, 700, is shorter than the card).
- "Save as image" serialises that SVG, draws it on a canvas at 2x and downloads a PNG. Fonts and
  logos must be embedded as data URIs and token colours resolved to values, or they are lost in the
  file.
- Colours come from tokens, pinned to the dark theme and the orange accent preset. The heatmap
  uses the accent at four opacities, because the dark theme's heat tokens are blue. It draws the
  whole year, with days after today empty.
- If GitHub's daily entries add up to less than its total, the dialog says streaks and busiest day
  are partial.

## Calls I made (check these)

1. Language logos: about 20 common languages bundled from svgl.app; a language without a logo shows
   its name instead, so the card never shows an unidentifiable mark.
2. The card ignores the accent preset and stays orange, so the branch never matches the blue line.
3. Rendering as SVG, so the screen and the saved file share one layout.
4. The longer estimate explanation and the private-work note sit in the dialog, not on the card or
   the image.
5. A long username is shortened with an ellipsis.

## Left to the builder

File layout, query text, the language-logo list, button label and placement within the profile
header.

## Testing

`tsx` tests for streak, average, busiest and language weighting; mock-server tests for both
providers; a manual check of the dialog and a saved PNG.
