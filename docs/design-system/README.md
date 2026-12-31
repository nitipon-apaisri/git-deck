GitDeck is a desktop Git client for people who work across GitHub, GitLab.com and self-hosted GitLab. The interface follows the JetBrains Islands look: a dark or light **window**, with every working area lifted onto a rounded **island**. Dense, quiet, one accent: blue by default in dark and light, burnt orange in warm, with violet, green and rose in Settings.

## Principles

- **Islands, not boxes.** Every panel (sidebar, repo view, each split pane, dialog) is an `island` with `radius-xl` on the `window` ground. Separate islands with a `space-2` (6px) gap of bare window. Never border an island and never nest an island in an island.
- **Quiet chrome, loud history.** Interface chrome stays neutral. Color is spent on the commit graph (`lane-1` to `lane-6`), ref badges, host tiles and project icons.
- **Two themes, one file.** Every component reads tokens only. Use the `dark` theme by default and switch with `data-theme="light"` on the root. Never hard-code a hex value.
- **Pane-safe.** Anything that shows one repository must work at 360px wide (`pane-min-width`) and must not assume it owns the window.

## shadcn/ui and Tailwind

The app builds its components with shadcn/ui (Radix) and Tailwind v4. Tokens stay the source of truth: `src/renderer/src/shadcn.css` points shadcn's variable names at them, on `:root` and on any `[data-theme]` element so a themed preview re-resolves, and dark is `data-theme='dark'` through a custom `dark:` variant.

| shadcn name | Token |
| --- | --- |
| `background`, `foreground` | `window`, `text` |
| `card`, `popover` | `island`, `island-raised` |
| `secondary`, `muted` | `island-raised` |
| `muted-foreground` | `text-muted` |
| `primary`, `primary-foreground` | `primary`, `on-primary` |
| `accent` | `hover` (a fill, not the `accent` token) |
| `border`, `input` | `line` |
| `ring` | `focus-ring` |
| `destructive` | `danger` |

Rules that came out of the migration:

- Colours come only from tokens: `bg-card`, or `bg-[var(--selection)]` for a token with no shadcn name. No hex values.
- Use `text-[12px]`, never `text-xs` or `text-sm`: Tailwind's text sizes also set a line height, and the design inherits the 18px body line height.
- Inside a `data-theme` element (the theme preview) use the raw tokens, which re-resolve there.
- Element resets live in `@layer base` in `global.css`, so a utility such as `outline-0` beats them.

## Color

- Light theme is warm and dimmed on purpose: sand `window` (#efe0c8), cream `island` (#f7ebd7), brown `text` (#2a1a0e), with no pure white surface, so a full screen of it does not glare. Amber #f4ae52 is a highlight only (the tag badge), always under dark text. Dark theme surfaces are unchanged.
- Ground: `window` behind everything, `island` for panels, `island-raised` for inputs and stat cards placed on an island, `hover` for hover fills. Rows are never striped.
- Text: `text` for primary copy, `text-muted` for counts, column headers and hints. Links and ghost buttons use `accent-text`. Do not set text in `accent`; it is for marks only (active tab underline, active rail icon, active pane outline, progress).
- The one `primary` button on a screen is `primary` with `on-primary` text. Every other button is a default button filled with `island-raised`, or a ghost button with no fill.
- Selection is the `selection` fill under a `text` label. Hover is `hover`. Focus is a solid 2px `focus-ring` outline (the `text-muted` grey, never the accent) with a 2px offset on every focusable element except text fields, which show no outline (the caret is the only cue).
- Edges: `line` for hairline dividers. A control's own edge (checkbox, divider grip) uses `border-strong`, which holds 3:1. Buttons, badges, text fields and picker cards have no edge; they are filled with `island-raised` or a token colour. A chosen picker card takes the `selection` fill and a check in `accent-text`, never an `accent` border; a chosen colour swatch shows a check, not a ring.
- Status always carries a word or icon: **Cloned** with a `success` dot, **Partial** and **Unavailable** with `warning-text` and the alert icon, deletions with `danger` and a minus sign. Never use red against green alone.
- Hosts: GitHub `host-github` tile with "GH", GitLab `host-gitlab` with "GL", self-hosted GitLab and GitHub Enterprise `host-selfhosted` with "SH" or "GE". The label is `text`.

## Commit graph

- Lane _n_ uses `lane-1` to `lane-6` and repeats after six. Lanes sit `graph-lane-width` (16px) apart, rows are `graph-row-height` (28px). Lines are 2px, nodes are 5px radius discs, and the HEAD node is a ring in `lane-1`.
- Ref badges set in `badge` on `radius-xs`: HEAD `ref-head-*` (solid), local branch `ref-main-*`, feature branch `ref-feature-*`, remote project branch `ref-project-*`, tag `ref-tag-*` with the tag icon. Show at most three badges per row, then "+n".
- Hashes, paths and file names are set in `hash` (mono). Everything else is Inter.

## Conflict editor

- Ours is A in `ours` (teal) and theirs is B in `theirs` (purple). `-bg` tints a hunk row, a 2px inset stripe in the mark colour edges it, and `-text` sets labels and the ticked checkbox. Red and green are never used for sides.
- Hatched `line` filler rows pad the shorter side of a hunk, so A and B stay row for row. A hunk whose other side was taken is dimmed to 45%.
- Output marks each line with a letter as well as the tint (A, B, C ancestor, E edited, ! unresolved in `warning-*`), and shows a legend, so colour is never the only cue.
- Code is coloured by highlight.js classes mapped to `syntax-keyword`, `-string`, `-number`, `-comment`, `-title` and `-attr`, each 4.5:1 on `window`.

## Type

- Set interface text in `body` (13px). Field labels and selected rows use `body-strong`. Counts, column headers and hints use `small` in `text-muted`.
- Page-level names use `title` (repo) or `title-lg` (project). Dialog titles use `subtitle`. Pane headers and the commit subject use `heading`. Stat values use `stat`.
- Weights are 400, 500 and 600 only. No italics, no all caps, no letter-spacing.

## Spacing, radius and layout

- Spacing steps are `space-1` (4) to `space-6` (24). Rows pad `space-4` horizontally; islands pad `space-5`; dialogs and the project overview pad `space-6`.
- Radius by role: islands and stat cards `radius-xl`; dialogs `radius-dialog`; rail buttons, project tiles and icon-grid buttons `radius-lg`; buttons, inputs, tree rows and icon buttons `radius-md`; host chips `radius-sm`; ref badges `radius-xs`; avatars, dots and pane markers `radius-round`.
- Appearance: `appearance.css` holds the accent presets (`data-accent` on `<html>`) and the font choices (`data-font`). Motion uses `motion-fast` (hover, press), `motion-base` (dialogs, menus) and `ease-out`; Views arrive with `rise` (project overview, Home, tabs); a repo pane does not, because switching repos would blink and `pane-in` (graph panels); the Graph tab does not, because it stays mounted and the animation would replay as a blink on every return (an open graph panel stays still on return too). Each time the graph is shown, `Skeleton` rows cover it for 0.5 s, loaded or not; a tree chevron turns with `motion-fast`. Entrance only: no exit animations, and virtualised rows never animate. Reduced motion turns it all off.
- Shell: `toolbar-height` 48px on top (on macOS it is also the title bar: the traffic lights sit in its left `titlebar-inset` and the bar drags the window), `rail-width` 56px, `sidebar-width` 300px, tree rows `tree-row-height` 30px. The sidebar can collapse to the rail.
- Split View: two panes side by side, each an island, joined by a `divider-width` (12px) draggable grip in `border-strong`. The active pane has a 1px `accent` outline and a numbered `neutral` marker. Below two times `pane-min-width` the panes stack. In Split View the commit detail and Changes panels open under the graph, not beside it.
- Shadows only on floating layers: `shadow-menu` for menus and popovers, `shadow-dialog` for dialogs. Resting islands use `shadow-island` (none in dark).

## Activity and stopped operations

- **Button activity:** a button that runs a git write (Fetch, Pull, Push, the branch button, Clone, Link) swaps its own icon: a spinner in `--accent` while it runs (static with reduced motion), a `--success` check for 4 s, a `--danger` cross for 6 s. Only the icon takes the colour; the button keeps its fill. The tooltip carries git's latest line while it runs, and one visually hidden status line tells screen readers.
- **Toast:** an error from a local write shows top-right (below the title bar), newest on top, at most 3, on `bg-card` with `shadow-menu` and a `--danger` alert icon (no side stripe), Copy details and Dismiss; Esc dismisses the newest (not while a dialog or menu is open); it sits above dialogs. It stays until dismissed and names the repository, so Split View is clear.
- **Stopped operation** (merge, cherry-pick, revert, rebase, bisect): a block on `--warning-bg` with a 3 px left stripe in `--warning-text`, the step as a warning `Badge`, conflict kinds as neutral `Badge`s. Abort is `danger`. It is not an island: it sits inside one.

## Projects

- A project is a name, an icon and a color. The icon sits in a `radius-lg` tile filled with the project color at 20% and a glyph in the full `proj-*` color. Offer the eight `proj-*` colors and a grid of glyphs; do not allow free-form hex.
- A repository can belong to several projects. Project aggregates add known counts; if any repository has not been loaded, mark the figure **Partial** instead of guessing.

## Iconography

- Line icons only: 24px viewBox, 1.8px stroke, round caps and joins, `currentColor`. Show them at `icon-size` (18px) in the toolbar, rail and tree and `icon-size-sm` (14px) inside buttons, rows and badges.
- Icons in this system are drawn for GitDeck (folder, branch, tag, commit, search, settings, plus, check, x, alert, external link, split, host glyphs). They are not copied from JetBrains. No emoji, no filled icons.
- Icon-only buttons need an `aria-label`. Hit target is 32px.

## Voice

- Sentence case everywhere: "Connect an account", "Add account", "Test connection". Buttons name the action, not "OK".
- Say what happens and what is stored: "Uses a personal access token, stored encrypted in your OS keychain." Warnings are plain and specific: "Only enable this for hosts you trust. It applies to gitlab.acme.dev only."
- Numbers are exact where known and "Partial" or "Unavailable" where not. Never show a placeholder zero.
- No exclamation marks, no emoji, no marketing copy.

## Logo

No logo was supplied. Set the name "GitDeck" in `heading` weight 600, with a `primary` rounded tile (`radius-md`) behind a white branch glyph where a mark is needed. Replace this when a real mark exists.
