# GitDeck — build brief for Claude Code

You are building **GitDeck**, a desktop Git client in the spirit of GitKraken. It connects to GitHub, GitLab.com and self-hosted GitLab, lists the user's repos grouped by host, shows a summary per repo, and renders a commit graph from a local clone. It also supports **Projects** (named collections of repos from any host) and a **Split View** that shows two repos side by side.

Work through the phases below in order. If the user names a phase, do only that phase and stop after its Verify steps. Otherwise do not stop to ask for confirmation between phases. Ask only if something is genuinely ambiguous and cannot be resolved with the defaults in this file.

## How to work

- Build one phase at a time. At the end of each phase run its **Verify** steps, fix failures, then commit with a clear message and tick the phase's checkbox in this file.
- Keep dependencies minimal. Runtime deps are `react` and `react-dom` only. No UI kit, no state library, no native modules (no SQLite, no keytar). Persist with JSON files.
- Prefer small, typed, pure modules. Anything that does not need Electron must not import `electron`, so it can be tested in plain Node.
- Treat Electron GUI launch as unavailable if there is no display. Verify with typecheck, build and tests, and say clearly at the end what was not run visually.
- Never write secrets (tokens) to logs, error messages, or git config files.
- **Pane-safe UI.** Two repos can be on screen at once (Split View, Phase 8), so every repo-level component takes its repo as a prop and keeps its own state. No module-level singletons or global "current repo" in the renderer: the graph layout instance, the summary hook, scroll position, selected commit, clone progress, and the active tab all live inside the pane. Build it this way from Phase 5 on instead of retrofitting later.

## UI design (source of truth)

The visual design is already done. Do not invent colours, sizes or components. Read these before Phase 5:

- `docs/design-system/README.md`: usage rules (principles, colour, graph, type, spacing, projects, voice).
- `docs/design-system/tokens.json` and `tokens.css`: every colour (dark and light), type style, spacing, radius, shadow and shell size. `tokens.css` is the compiled form: dark in `:root, [data-theme="dark"]`, overrides in `[data-theme="light"]`.
- `docs/design-system/components/<Name>/README.md` and `preview.html`: guidelines and a live reference for Island, Button, Field, TreeRow, RefBadge, GraphRow, ProjectIcon, StatCard, Dialog. Open the previews in a browser to see the target.
- `docs/ui-boards/`: the full-screen boards (Main, Split, Project, plus the Accounts and Project dialogs, each in dark and light) as markup. They are templates with `sc-for` loops and a `./support.js` runtime that is not included, so read them as HTML and CSS reference, not as pages that run.

Rules for the renderer:

- Copy `docs/design-system/tokens.css` to `src/renderer/src/tokens.css` and import it once. Style only with `var(--token)`. No hex values in components or CSS modules except inside `tokens.css`.
- Theme is a `data-theme="dark" | "light"` attribute on `<html>`. Add a setting System / Dark / Light (default System, via `prefers-color-scheme`), persisted in localStorage as `gitdeck.theme`. Set the attribute before first paint to avoid a flash.
- Fonts: Inter for the interface and JetBrains Mono for hashes and paths. Install `@fontsource/inter` and `@fontsource/jetbrains-mono` as **devDependencies** and import their CSS in the renderer, so Vite bundles the `woff2` files into the app (runtime deps stay `react` and `react-dom`). The CSP must not allow remote fonts.
- Shell: 48 px toolbar, 40 px icon rail, 300 px sidebar, all as islands on the `window` ground with a 6 px gap. Tree rows 30 px, graph rows 28 px, graph lane 16 px.
- Keep the design-system components as real React components in `src/renderer/src/components/ui/` (`Island`, `Button`, `IconButton`, `Field`, `TreeRow`, `RefBadge`, `ProjectIcon`, `StatCard`, `Dialog`, `Avatar`) and use them everywhere, so a token change restyles the whole app.
- All status uses a word or icon as well as colour. Focus is a solid 2 px `--focus-ring` outline. Icon-only buttons have `aria-label`.
- Both themes must be checked: when a display is available, screenshot each main screen in dark and light.

## Stack and versions

Check each version with `pnpm view <pkg> version` before pinning. Known good at planning time:

| Package              | Version                                  |
| -------------------- | ---------------------------------------- |
| electron             | ^44                                      |
| electron-vite        | ^6 (rolldown based, needs Node >= 22.12) |
| vite                 | ^8                                       |
| @vitejs/plugin-react | ^6                                       |
| react / react-dom    | ^19                                      |
| typescript           | ~5.9 (do not use 7.x yet)                |
| tsx                  | ^4 (tests only)                          |

Install with `ELECTRON_SKIP_BINARY_DOWNLOAD=1 pnpm install` in headless or sandboxed environments.

Pitfalls to check against the installed docs/types rather than memory:

- electron-vite 6 config API. Read `node_modules/electron-vite` README and types. The older `externalizeDepsPlugin` may be deprecated or changed.
- Do **not** set `"type": "module"` in package.json. Main and preload must build to CommonJS so the preload works with `sandbox: true`.
- Renderer CSP is set with a `<meta>` tag. In dev, Vite injects inline scripts for React refresh, so add a tiny Vite plugin that strips the CSP meta tag when `ctx.server` is present (dev only).
- Use two tsconfigs (`tsconfig.node.json` for main/preload/shared, `tsconfig.web.json` for renderer/shared), with a root `tsconfig.json` that only references them. Scripts: `typecheck:node`, `typecheck:web`, `typecheck`.
- Shared code and the main process use **relative imports**. The renderer may use an `@shared` alias. This keeps `tsx` tests working without path mapping.

## Project layout

```
src/
  main/
    index.ts            app lifecycle, window, security settings
    ipc.ts              all ipcMain handlers
    store.ts            accounts, tokens, links, cache (JSON files)
    http.ts             injectable fetch, getJson, paginate, parseLink, countItems
    tls.ts              per-host insecure TLS allowlist + cert verify proc
    gitAuth.ts          env vars that give git an auth header for one host
    git.ts              local git service (no electron imports)
    providers/
      types.ts          GitProvider interface
      github.ts
      gitlab.ts
      index.ts          createProvider(account, token)
  preload/index.ts      contextBridge, exposes window.api
  shared/
    types.ts            domain types
    api.ts              IPC contract (Api interface)
    graph-layout.ts     lane assignment algorithm (pure)
    projects.ts         project helpers + aggregation (pure)
  renderer/
    index.html
    src/                main.tsx, App.tsx, styles.css, components/, lib/
                        components/: Sidebar, AccountsDialog, RepoPane, SplitView,
                                     ProjectOverview, ProjectsDialog, GitGraph, ...
                        lib/: splitState.ts (pure reducer), hooks, formatting helpers
tests/                  node:test files run through tsx
README.md
```

## Domain types (src/shared/types.ts)

- `Account`: `id, type ('github'|'gitlab'), label, baseUrl, host, username, avatarUrl?, allowInsecureTls`
- `AccountInput`: `type, label, baseUrl, token, allowInsecureTls`
- `Repo`: `key (accountId:remoteId), accountId, remoteId, name, fullName, namespace, description, visibility ('public'|'private'|'internal'), defaultBranch, webUrl, httpUrl, sshUrl, stars, forks, openIssues, updatedAt, archived, fork`
- `Contributor`: `name, login, email, avatarUrl, commits`
- `RepoSummary`: `commitCount, contributorCount, contributors[], branchCount, tagCount, openChangeRequests, languages[{name, percent}], license, createdAt, lastActivityAt, sizeKb, topics[]`. Counts are `number | null` (null means unknown).
- `Cached<T>`: `{ data, fetchedAt }`
- `GraphRef`: `{ name, kind: 'head'|'branch'|'remote'|'tag', current? }`
- `GraphCommit`: `hash, parents[], author, email, date (unix seconds), refs: GraphRef[], subject`
- `CommitDetail`: `hash, body, files[{path, additions|null, deletions|null}]` (null = binary)
- `LocalInfo`: path, currentBranch, headHash, detached, remotes[{name,url}] (credentials stripped from URLs), localBranches, remoteBranches, tags, latestTags[], commitCount, firstCommitAt, lastCommitAt, dirtyFiles, ahead, behind, sizeKb

## Project types (src/shared/types.ts)

- `Project`: `id, name, icon, color, repoKeys: string[], createdAt, updatedAt`. `icon` is either a built-in icon id (about 30 feather-style SVG icons such as `folder`, `rocket`, `server`, `layers`) or a single emoji; `color` is one of 8 palette ids. A repo key is `accountId:remoteId`. A project can hold repos from several accounts and hosts at once (for example a GitHub repo and a self-hosted GitLab repo).
- `ProjectSummary` (computed in the renderer by `shared/projects.ts`, never stored): `repoCount, loadedCount, commits, contributors, openChangeRequests, lastActivityAt, partial: boolean`. `partial` is true when any repo has no loaded summary or a null count.
- Split View state exists only in the renderer (`SplitState`, see Phase 8). The main process never needs it.

## IPC contract (src/shared/api.ts)

The renderer only ever sends **keys and ids**, never URLs or arbitrary paths. The main process looks up the repo from its own cache.

```ts
interface Api {
  secureStorageAvailable(): Promise<boolean>
  accounts: { list(); test(input); add(input); remove(id) }
  repos: { cached(accountId); fetch(accountId) } // stale-while-revalidate pair
  summary: { cached(repoKey); fetch(repoKey) }
  local: {
    links(): Promise<Record<repoKey, path>>
    link(repoKey): Promise<string | null> // folder picker, null if cancelled
    unlink(repoKey)
    clone(repoKey, protocol: 'https' | 'ssh'): Promise<string | null>
    info(path)
    graph(path, skip, limit)
    commit(path, hash)
    fetch(path)
    reveal(path)
    onCloneProgress(cb): () => void
    // Phases 11 to 13 (planned): status, diff, stage, unstage, discard, createCommit,
    // checkout, createBranch, renameBranch, deleteBranch, pull, push,
    // stash*, cherryPick, merge, abortOperation, continueOperation, onProgress
  }
  openExternal(url): Promise<void> // http/https only
  projects: {
    list(): Promise<Project[]>
    create(input: {
      name: string
      icon?: string
      color?: string
      repoKeys?: string[]
    }): Promise<Project>
    update(id: string, patch: { name?: string; icon?: string; color?: string }): Promise<Project>
    remove(id: string): Promise<void>
    addRepos(id: string, repoKeys: string[]): Promise<Project>
    removeRepos(id: string, repoKeys: string[]): Promise<Project>
  }
}
```

Any `path` argument must equal one of the stored link values, otherwise throw. Validate commit hashes with `/^[0-9a-f]{7,64}$/i`. Project calls validate that each repo key has the form `accountId:remoteId` and that the account exists.

---

## Phase 1 — Scaffold

- [x] package.json, tsconfigs, `electron.vite.config.ts`, `.gitignore` (node_modules, out, dist), minimal main/preload/renderer that opens a window showing "GitDeck".
- Window security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `setWindowOpenHandler` that denies and opens http(s) links externally, `will-navigate` blocked for foreign URLs, single-instance lock.

**Verify:** `pnpm typecheck` passes and `pnpm exec electron-vite build` produces `out/main`, `out/preload`, `out/renderer`.

## Phase 2 — Core services (no UI yet)

- [x] `http.ts`
  - `configureFetch(impl)`. Default is global `fetch`; `main/index.ts` swaps in `net.fetch` so the OS certificate store is used.
  - `getJson` with a 30 s timeout, `HttpError(status, message)`, tolerant of empty bodies and 204.
  - `parseLink(header)` returning `{ next, last }`.
  - `paginate(url, headers)` following `rel="next"`, capped at 100 pages.
  - `countItems(url, headers)`: request with `per_page=1`. Use `x-total` if present, else the `page` param of `rel="last"`, else array length. If `next` exists but neither total nor last does, return `null`.
- [x] `tls.ts`: set of insecure hostnames, `setCertificateVerifyProc` returning 0 for allowlisted hosts and -3 (default verification) otherwise, and a helper to allow a host temporarily while testing an unsaved account.
- [x] `store.ts`
  - `config.json` holds accounts, encrypted tokens, repo-to-folder links and projects. `cache.json` holds repo lists and summaries.
  - Tokens are encrypted with `safeStorage` and stored as base64. If encryption is unavailable, refuse to store the token and show a clear error.
  - Atomic writes (write temp file, rename). Removing an account also removes its tokens, cache and links, and removes its repos from every project. Do not auto-remove repos from a project just because a refresh no longer lists them (access may be temporary); the UI shows those as unavailable instead.
- [x] `gitAuth.ts`: build env for git using `GIT_CONFIG_COUNT/KEY_0/VALUE_0` with key `http.<origin>/.extraHeader` and value `Authorization: Basic base64(user:token)`. User is `x-access-token` for GitHub and `oauth2` for GitLab. Add `GIT_SSL_NO_VERIFY=true` only when the account allows insecure TLS. This scopes the token to one host and keeps it out of argv and `.git/config`.
- [x] `git.ts` (CLI via `execFile`, never a shell; env `GIT_TERMINAL_PROMPT=0`, `LC_ALL=C`)
  - `repoRoot(dir)` via `rev-parse --show-toplevel`
  - `getGraph(cwd, skip, limit)`: `git log --branches --remotes --tags --date-order --decorate=full --format=<fields joined by %x1f + %x1e> --skip N -n M`. Parse decorations from full ref names (`refs/heads/`, `refs/remotes/`, `tag: refs/tags/`, `HEAD -> ...`), drop `*/HEAD` and stash. Return `[]` for an empty repo. Verify that `%D` really honours `--decorate=full` with the installed git, and adapt if not.
  - `getLocalInfo(cwd)` using `symbolic-ref`, `rev-parse`, `remote -v`, `for-each-ref`, `tag --sort=-creatordate`, `rev-list --count HEAD`, `status --porcelain`, `rev-list --left-right --count @{upstream}...HEAD`, `count-objects -v`. Individual failures yield null, not a thrown error. Strip credentials from remote URLs.
  - `getCommitDetail(cwd, hash)`: `show -s --format=%B` plus `-c core.quotepath=false show -m --first-parent --numstat --format=`.
  - `gitFetch(cwd, env)` with `fetch --all --prune`.
  - `cloneRepo(url, dest, env, onLine)` via `spawn` with `--progress`, splitting stderr on `\r` and `\n`.
- [x] `shared/graph-layout.ts`: see **Graph algorithm** below.
- [x] `shared/projects.ts` (pure, no electron): `createProject`, `updateProject` (name trimmed, 1-60 chars, unique case-insensitively; icon must be a known icon id or a single emoji; color must be a known palette id; defaults are icon `folder` and the first palette color), `addRepos` / `removeRepos` (de-duplicate, keep order), `pruneAccount(projects, accountId)` and `aggregateProject(repoKeys, summaries)` (see Phase 9 for the rules).

**Verify:** `tests/` using `node:test` + `tsx` (`pnpm test`):

- `git.test.ts`: create temp repos with `git init`, including a repo with branches, a merge commit, tags and an empty repo. Assert graph output, parsed refs, local info, commit detail.
- `graph-layout.test.ts`: lane assignment on those repos. Assert no commit shares a lane with a still-open line, parents always appear after children, and merge commits produce a `bottom` edge to a second lane.
- `http.test.ts`: `parseLink`, `paginate`, `countItems` against a local `http.createServer`.
- `projects.test.ts`: create/update validation (name uniqueness and trimming, icon and color rules, defaults), add/remove de-duplication and order, `pruneAccount`, and `aggregateProject` with null counts, missing summaries and the same contributor appearing in several repos.

## Phase 3 — Providers

- [x] `GitProvider`: `verify()`, `listRepos()`, `getSummary(repo)`. Each provider is constructed with `(accountId, baseUrl, token)` and returns complete `Repo` objects.
- [x] **GitHub** (`api.github.com` for github.com, otherwise `<origin>/api/v3` for GitHub Enterprise). Headers: `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`.
  - verify: `GET /user`
  - list: `GET /user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member`, paginated
  - summary (run with `Promise.allSettled`, a failed piece becomes null/empty, not an error):
    - `GET /repos/{full}` for license, created, pushed, size, topics
    - commits: `countItems(.../commits)`; a 409 means empty repo, so 0
    - contributors: list `?per_page=25`, count via `countItems(.../contributors)`
    - languages: `/languages` (bytes → percent, top 8)
    - branches and tags: `countItems`
    - open PRs: `countItems(.../pulls?state=open)`
- [x] **GitLab** (`<baseUrl>/api/v4`, header `PRIVATE-TOKEN`). Make relative avatar URLs absolute using the base URL.
  - verify: `GET /user`
  - list: `GET /projects?membership=true&per_page=100&order_by=last_activity_at&sort=desc`, paginated
  - summary (same `allSettled` rule):
    - `GET /projects/:id?statistics=true&license=true` for `commit_count`, `repository_size`, license, dates, topics. If statistics are missing (low permission), fall back to `countItems(.../repository/commits)`.
    - contributors: `/repository/contributors?order_by=commits&sort=desc&per_page=100`; use `x-total` if sent, else the array length. Show the top 25.
    - languages: `/languages` (already percentages)
    - branches, tags, open MRs (`/merge_requests?state=opened`): `countItems`
- [x] `createProvider(account, token)` factory. Normalise the base URL (default per type, add `https://` if missing, http/https only, strip trailing slash).

**Verify:** `tests/providers.test.ts` runs both providers against a local mock server that mimics paginated lists, `Link` and `X-Total` headers, a 409 empty-repo response, and a 403 on contributors. Cover self-hosted base URLs with a path prefix.

## Phase 4 — IPC and main wiring

- [x] `ipc.ts` implements the full `Api` above.
  - Normalise and validate `AccountInput`. `accounts:add` verifies the token against the host first and rejects duplicates (same type, base URL and username).
  - De-duplicate in-flight requests per account and per repo.
  - Link: folder picker, `repoRoot`, then if no remote URL contains the repo's `fullName` (case-insensitive) show a "Link anyway?" confirmation.
  - Clone: parent-folder picker, destination `<parent>/<sanitised name>`, refuse if it exists and is non-empty, use `httpUrl` or `sshUrl`, attach auth env only for HTTPS, stream progress (line plus percent) over `clone:progress`, guard against concurrent clones of one repo, store the link on success.
  - Local fetch: look up the account from the linked repo and pass the scoped auth env.
  - `openExternal` accepts http/https only.
  - Projects: implement `projects.*` on top of `shared/projects.ts` and persist through the store. Return the updated `Project` from every mutation. Reject empty or duplicate names and unknown repo keys with plain error messages.
  - Concurrency: cap simultaneous git child processes at 4 with a small semaphore in `git.ts`, because two panes (and "Fetch all" in a project) can start work at the same time. Clone progress events must carry the `repoKey` so the right pane updates.
  - Errors thrown to the renderer carry plain, token-free messages.
- [x] `preload/index.ts` exposes `window.api` with `contextBridge`. Add `src/renderer/src/env.d.ts` declaring `window.api: Api`.
- [x] `main/index.ts`: configure fetch with `net.fetch`, install the certificate verifier, sync insecure hosts from stored accounts on start and after add/remove, register IPC.

**Verify:** typecheck passes, `electron-vite build` succeeds, and the full test suite is green.

## Phase 5 — Renderer: shell, accounts, sidebar

- [x] Theme and shell from **UI design** above: import `tokens.css`, theme switch (System / Dark / Light), 48 px toolbar, 40 px icon rail, 300 px sidebar island and a flexible main island. Build the `ui/` components listed there, a small inline SVG icon set (24 px viewBox, 1.8 px stroke, round caps, `currentColor`) and an `Avatar` that falls back to coloured initials (`--avatar-1` to `--avatar-4` with `--avatar-ink`) when the image fails.
- [x] **Accounts dialog**
  - Presets: GitHub.com, GitLab.com, GitLab self-hosted, GitHub Enterprise.
  - Fields: label, base URL (disabled for the .com presets), token (password input), "allow self-signed certificate" (shown for non-default hosts).
  - "Test connection" and "Create token" (opens the right token page with scopes pre-filled for GitLab).
  - Shows a warning if secure storage is unavailable, and lists existing accounts with remove (with confirm).
- [x] **Sidebar**
  - Account (host) → namespace (org/group) → repos. The user's own namespace sorts first, the rest alphabetically.
  - Per host: provider badge, label, repo count, spinner while loading, error indicator with the message in a tooltip.
  - Search across name, full name and description. When searching, groups auto-expand.
  - Badges: lock for private, "archived", "fork", dot for linked local clone.
  - Empty state with a "Connect GitHub / GitLab" button.
- [x] **App state**: load accounts and links, then for each account show cached repos immediately and refresh from the network in the background. Persist the selected repo key in localStorage, but keep selection behind one small `useSelection` hook so Phase 8 can replace it with the split-layout state without touching the sidebar. Clean Electron's `Error invoking remote method '…':` prefix from error messages.

**Verify:** typecheck and build. If a display and a launchable Electron binary exist, run `pnpm dev` and screenshot the accounts dialog and sidebar.

## Phase 6 — Renderer: repo view, overview, info

- [x] Build this phase as one self-contained `RepoPane` component with props `{ repo, active, onActivate }` that owns its tab state, summary hook and clone/fetch state. Everything below renders inside it.
- [x] Repo header: name, visibility badge, archived/fork badges, description, "Open on web".
- [x] Local actions: when not linked show **Clone (HTTPS)**, **Clone (SSH)**, **Link existing folder** with a progress bar during clone. When linked show **Open folder**, **Fetch**, **Unlink**. Fetch bumps a reload token so tabs refresh.
- [x] Summary hook: show the cached summary immediately, refresh in the background, show a subtle "updated … ago" and a reload button.
- [x] **Overview**: stat cards (commits, contributors, branches, tags, open PRs or MRs depending on provider, stars, forks, open issues; `—` for null), top-10 contributors with proportional bars and a "show more", a stacked language bar with legend, topic chips.
- [x] **Info**: remote section (full name, host, visibility, default branch, created, last activity, license, size, web URL, HTTPS and SSH clone URLs with copy buttons) and local section from `LocalInfo` (path, branch or detached HEAD, remotes, branch and tag counts with latest tags, commit count, first and last commit, uncommitted file count, ahead/behind, `.git` size).

## Phase 7 — Commit graph

- [x] `GitGraph` component with a toolbar (Reload, Fetch, "N commits loaded"). It must be pane-safe: its `GraphLayout` instance, paging state, scroll position and selected commit are per component instance.
- [x] Load pages of 500 via `local.graph(path, skip, 500)` and keep one stateful `GraphLayout` instance. Use a generation counter so a path change or reload cannot apply stale results. Load the next page when scrolled within about 20 rows of the end, and also when the content is shorter than the viewport.
- [x] Virtualised list: fixed row height 28 px, render only visible rows plus 10 overscan above and below, spacer element for total height, `ResizeObserver` for the viewport height.
- [x] Each row is a small SVG (graph lanes) followed by ref badges + subject, author with initials avatar, relative date (full date in tooltip) and short hash. Lane width 16 px, node radius 5, 2 px lines, colours `--lane-1` to `--lane-6` repeating. HEAD gets a ring in `--lane-1` filled with `--island`. Row geometry matches `docs/design-system/components/GraphRow/preview.html`.
- [x] Row SVG: draw `through` edges as vertical lines, `top` and `bottom` edges as S-curves (cubic Bézier with control points at the vertical midpoint), nodes last.
- [x] Ref badges: local branch, remote branch and tag styled differently, current branch emphasised, show up to 3 then "+n". Use the `RefBadge` kinds from the design system (HEAD, branch, feature, project, tag with the tag icon).
- [x] Selecting a row opens a detail panel (`local.commit`): full hash with copy, author and email, date, refs, message body, changed files with +/- counts (binary shown as "binary").
- [x] Empty states: not linked ("Use Clone or Link above"), empty repository, git error with message.

## Phase 8 — Split View (two repos at once)

Goal: the user can show two different repos side by side (or stacked), each fully working: overview, graph, info, clone, fetch.

- [x] `renderer/src/lib/splitState.ts`: a pure reducer, no React, so it can be unit tested.
  ```ts
  type PaneId = 0 | 1
  interface PaneState {
    repoKey: string | null
    tab: 'overview' | 'graph' | 'info'
  }
  interface SplitState {
    enabled: boolean
    orientation: 'horizontal' | 'vertical' // horizontal = side by side
    ratio: number // size of pane 0, clamped to 0.25-0.75
    panes: [PaneState, PaneState]
    active: PaneId
  }
  ```
  Actions: `select(repoKey)` loads the repo into the active pane; if it is already shown in the other pane, focus that pane instead (no duplicates). `openInSplit(repoKey)` enables split, puts the repo in the pane that is not active, and makes it active. `setActive`, `setTab(pane, tab)`, `close(pane)` (disables split and keeps the other pane's repo), `swap`, `setOrientation`, `setRatio` (clamped), `pruneRepos(validKeys)` (empties a pane whose repo no longer exists), `toggle`.
  Persist to localStorage under `gitdeck.split.v1`. Validate the shape on load and fall back to the default state on corrupt data.
- [x] `SplitView` component: CSS grid with a draggable divider (pointer events, `role="separator"`, `aria-valuenow`, arrow keys resize in 2 % steps, double-click resets to 50 %). Minimum pane size 360 px (side by side) or 240 px (stacked). Each pane is a `RepoPane`. The active pane has an accent outline; clicking inside a pane activates it. Sidebar selection loads into the active pane.
- [x] **Resizing.** The user can adjust the size of each repo view in several ways:
  - drag the divider between the panes (the ratio persists across restarts)
  - arrow keys on the focused divider, and double-click to reset to 50 %
  - resizing or maximising the app window reflows the panes smoothly; the ratio is kept and the minimum pane sizes still apply
  - if the window gets too narrow for two side-by-side panes (under 2 x 360 px plus the divider), fall back to stacked automatically without changing the saved orientation, and restore side by side when there is room again
  - optionally, a collapse/expand control on each pane that minimises it to a thin bar (a clamped ratio of 0.25 is the smallest normal size) _(not built, see docs/DECISIONS.md)_
- [x] Empty pane: placeholder "Pick a repository from the sidebar" and it becomes the active pane.
- [x] Controls: a "Split view" toggle, an orientation toggle, and a swap button in the main toolbar; a close button on each pane. In the sidebar, each repo row gets a hover action "Open in split view", and repos currently shown get a small `1` / `2` marker.
- [x] Narrow panes: `RepoPane` measures its own width with a `ResizeObserver` hook. Under 640 px: stat cards use 2 columns, the graph hides the author and date columns, the commit detail opens as an overlay drawer instead of a side column, and header buttons become icon-only.
- [x] Main window: set `minWidth: 1100` and `minHeight: 700` so two panes stay usable.
- [x] Shortcuts: `Ctrl/Cmd+Alt+S` toggles split view, `Ctrl/Cmd+1` and `Ctrl/Cmd+2` focus pane 1 or 2.

**Verify:**

- `tests/split-state.test.ts` (reducer): no duplicate repos, `openInSplit`, `close` and `swap`, `pruneRepos`, ratio clamping, persisted JSON round trip, and corrupt JSON falling back to the default.
- `pnpm typecheck` and `pnpm build` pass.
- If a display is available, open two repos with graphs, scroll them independently, drag the divider, switch orientation, and take screenshots. Otherwise say clearly that this was not run visually.

## Phase 9 — Projects

A **Project is a named group of repos from any connected host or account, with a custom name and icon** (similar to GitKraken Workspaces). Keep the data model small.

- [x] Data: `Project` in `config.json` (types above), including the user's custom `name`, `icon` and `color`. Names are trimmed, 1-60 chars and unique ignoring case. IDs are random UUIDs. A repo can belong to several projects.
- [x] `ProjectIcon` component renders a project's icon in a colored rounded square: a built-in SVG icon, or the emoji as text. It is used in the scope switcher, the project overview header, "Add to project" menus and the manage dialog. Fall back to the `folder` icon for unknown ids.
- [x] Scope switcher at the top of the sidebar: "All repositories", then each project with its icon, color and repo count, then "New project..." and "Manage projects...". The choice persists in localStorage (`gitdeck.scope`).
- [x] In a project scope the sidebar shows only that project's repos, still grouped host, then namespace, with search working inside the project. Repo keys that are not in any loaded repo list (account removed, access lost, not loaded yet) show in an "Unavailable" group with a remove button.
- [x] Adding repos:
  - a repo row context menu "Add to project..." with a checkbox list of projects plus "New project..."
  - the project dialog has a searchable multi-select of all repos, grouped by host
  - "Remove from project" in the context menu while in project scope
- [x] **Manage projects dialog**: create, edit, delete (with confirmation). Deleting a project never touches repos or local clones. The create/edit form has:
  - a name field with live validation (empty, too long, duplicate)
  - an **icon picker**: a searchable grid of the built-in icons plus a free text field that accepts one emoji
  - a **color picker** with the 8 palette colors
  - a live preview of the icon and name as they will appear in the sidebar
- [x] **Project overview page**, shown in the main area when a project scope is active and no repo is selected, and from a "Project overview" button in the sidebar:
  - header with the project icon, name and repo count, and an "Edit project" button
  - stat cards: repos, total commits, contributors, open PRs/MRs, last activity
  - a `partial` badge with a tooltip when some repos have no loaded summary or a null count; totals then count only what is known
  - a sortable table: name, host badge, visibility, commits, contributors, open PRs/MRs, last activity, local status (linked or not)
  - row click opens the repo in the active pane; a row button "Open in split view" opens it in the other pane (Phase 8)
  - cached summaries show immediately; missing or stale ones (older than 1 hour) load in the background with concurrency 3 and a "12/30 loaded" indicator; "Refresh all" forces a reload
- [x] **Fetch all linked**: runs the local fetch for every linked repo in the project, concurrency 2, and shows a per-repo list with success or failure. Cloning all repos is out of scope.
- [x] Aggregation rules (`aggregateProject`):
  - commits and open PRs/MRs are sums over known (non-null) values
  - contributors are the union of each repo's top contributors (at most 25 per repo), de-duplicated by lowercase email, else login, and displayed as approximate with a "~" or tooltip
  - last activity is the maximum across repos

**Verify:**

- `tests/projects.test.ts` from Phase 2 passes against the pure helpers.
- Typecheck and build pass.
- If a display is available, create a project with repos from two hosts, open its overview, then open two of its repos in Split View, and screenshot it. Otherwise say clearly that this was not run visually.

## Phase 10 — Polish and docs

- [x] Loading skeletons and error banners with a retry button everywhere data is fetched.
- [x] Keyboard: `Ctrl/Cmd+K` focuses search, arrow keys move through the graph rows, plus the Split View shortcuts from Phase 8. List all shortcuts in the README.
- [x] `README.md`: what it is, features (host integrations, graph, Projects, Split View), requirements (Node >= 22.12, git on PATH), `pnpm install`, `pnpm dev`, `pnpm build`, `pnpm test`, token scopes (GitHub classic `repo` or fine-grained read access to metadata and contents; GitLab `read_api` + `read_repository`), self-hosted notes (internal CAs work through the OS store, the self-signed toggle is per host), architecture overview, security model (token encryption, scoped git auth, validated IPC), known limits and roadmap, how to package later with electron-builder.
- [x] Final pass: `pnpm typecheck`, `pnpm test`, `pnpm build` all green.

---

## Phase 11 — Changes, diff, stage, commit

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-06, git write features). Phases 11 to 13 each run on their own branch and stop at their Verify steps.

**Groundwork (main):**

- [x] `git.ts`: export a typed write helper over the private `run`, with optional `stdin` and `timeout`. Commit messages go in on stdin (`commit -F -`), never through argv. Put `--` before every user-supplied path. Validate refs with `git check-ref-format` and hashes with `HASH_RE`.
- [x] Per-repo write serialisation so two writes never fight over `index.lock`. Done as a per-path queue (`serial` in `service.ts`), not `once`, because `once` would drop the second call's arguments.
- [x] Add each new git function to the `GitOps` pick in `service.ts`, and each new method to `Api.local`, `IPC`, the preload, `ipcTable.ts` and a `guard()`ed service method that starts with `linkedRepoKey(path)`.

**Main:**

- [x] `getStatus(cwd)`: `status --porcelain=v2 -z --branch`, parsed into staged, unstaged, untracked and conflicted entries (renames and deletes included).
- [x] `getDiff`: working-tree, staged and per-commit diffs parsed into hunks and lines. Cap the size, and report binary or oversized files instead of loading them.
- [x] `stage`, `unstage`, `stageAll`, `discard` (confirmed), `createCommit(message, { amend })`. Hunk staging through `git apply --cached` was a stretch goal and is not done; line staging is out.

**Renderer:**

- [x] New `Changes` tab (`TabName`, its sanitiser and `RepoPane` tab list): staged and unstaged lists, stage toggles, message box, one primary Commit button, amend option.
- [x] `DiffView`: opens inside the pane from a Changes row or from a file row in the commit detail panel. Unified view only.
- [x] `useStatus` and `useDiff` hooks keyed on `reloadToken`; `LocalInfo.dirtyFiles` linking to the tab was left out.
- [x] Add dark and light boards for Changes and the diff under `docs/ui-boards/` (`Changes.dc.html`, `ChangesLight.dc.html`). The new `Textarea` and diff lines use tokens only.

**Verify:**

- `tests/git.test.ts` covers status (each state), diff parsing, stage, unstage, discard, commit and amend against temp repos. Argument-injection cases (a path that starts with `-`, a path outside the repo) are rejected.
- `tests/service.test.ts` covers the new channels, including the handler-coverage assertion.
- Typecheck, lint, build pass and the existing suite stays green.
- If a display is available, stage, commit and amend in a scratch repo, then screenshot Changes and a diff in both themes. Otherwise say clearly that this was not run visually.

## Phase 12 — Branches, checkout, push and pull

- [x] `checkout` (branch, remote branch as a tracking branch, detached commit), `createBranch`, `renameBranch`, `deleteBranch` (confirmed, never the current branch).
- [x] `pull` (`--ff-only` by default, a clear "diverged" error, merge-pull as an explicit option) and `push` (sets upstream when there is none; force only as `--force-with-lease`, confirmed).
- [x] Reuse `gitAuthEnv` through the `fetchLocal` pattern. The header is scoped to the account's origin, so a remote on another host fails with a clear message and never prompts.
- [x] Generalise `clone:progress` into a `git:progress` event and use it for push and pull.
- [x] Renderer: branch menu in `LocalActions`; push and pull buttons driven by ahead and behind; `onContextMenu` on graph rows and ref badges using the point-anchored `Menu`.
- [x] README token scopes: pushing needs write access (GitHub classic `repo`, or fine-grained contents write; GitLab `write_repository`). Read-only tokens keep working for everything else.

**Verify:** temp-repo tests with a bare repo as the remote cover checkout, branch create, rename and delete, fast-forward pull, diverged pull, push, set-upstream and rejected push. No token in argv, errors or `.git/config`. Typecheck, lint, build pass.

## Phase 13 — Stash, cherry-pick, merge

- [x] Stash: push (message, include-untracked option), list, apply, pop, drop (confirmed). The list sits in a Stash dialog opened from the repo header, not in the Changes panel (see `DECISIONS.md`).
- [x] `cherryPick(hash)` from the commit context menu and `merge(branch)` (with a `--no-ff` option).
- [x] On conflict, read the state from `status`, show a banner with the conflicted files, and offer Abort (`cherry-pick --abort` or `merge --abort`) and Continue after the user resolves the files elsewhere (`local.reveal` opens the folder). There is no in-app conflict editor.
- [x] On open, detect an in-progress merge or cherry-pick through `rev-parse --git-path MERGE_HEAD` and `CHERRY_PICK_HEAD`.

**Verify:** temp-repo tests cover stash round trips, a clean cherry-pick, a conflicting cherry-pick then abort, a clean merge, a conflicting merge then abort, and resuming an in-progress state. Typecheck, lint, build pass.

## Phase 14a — Tags, revert, reset, remotes

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-06, Phase 14 scope). Runs on its own branch and stops at its Verify steps.

**Groundwork:**

- [x] Reuse the Phase 11 rules for every new call: the typed write helper, the per-repo write queue (`serial` in `service.ts`), `assertBranchName` / `git check-ref-format` for names, `HASH_RE` for hashes and `--` before user-supplied paths.
- [x] Wire each call through `GitOps` in `service.ts`, `Api.local`, `IPC`, the preload, `ipcTable.ts` and a `guard()`ed service method that starts with `linkedRepoKey(path)`.

**Main (`git.ts`, beside `cherryPick` and `merge`):**

- [x] Tags: `listTags`, `createTag` (lightweight, or annotated with the message on stdin, never argv), `deleteTag` (confirmed in main), `pushTag` and `deleteRemoteTag` through `getRemoteTarget` and `remoteAuthEnv`.
- [x] `revert(hash)` with `--no-edit`. Merge commits are refused, as for cherry-pick. A conflict returns `{ conflicted: true }` through `OperationResult`.
- [x] `reset(hash, mode)` for `soft`, `mixed` and `hard`. `hard` is confirmed in main and says how many files it will discard. Refused while a merge, cherry-pick, revert or rebase is in progress.
- [x] Remotes: `addRemote`, `renameRemote`, `removeRemote` on top of `getRemotes`. URLs are validated and pass through `stripCredentials`. A token never goes into a URL or `.git/config`.
- [x] Extend `getOperation`, `continueOperation` and `abortOperation` to understand `REVERT_HEAD`.

**Renderer:**

- [x] Graph context-menu entries (tag here, revert, reset to here), built from the pure `refActions` so they are tested without a DOM. Revert and reset are not offered with a merge commit or during an operation.
- [x] A Tags dialog opened from the repo header, beside the Stash dialog.
- [x] A Remotes dialog opened from the repo header, because the app has no repo settings page (see `DECISIONS.md`).
- [x] The operation banner shows revert.
- [x] Dark and light boards for the Tags and Remotes dialogs: not done, the gap is logged in `DECISIONS.md`. The dialogs use tokens only.

**Verify:**

- `tests/git-history.test.ts` and `tests/service-history.test.ts` cover each call against temp repos (a bare repo as the remote for tag push and delete): tag create, annotate, delete and push; revert clean, then conflict and abort; reset in each mode; remote add, rename and remove. Argument-injection cases (a name or path that starts with `-`, a URL with credentials) are rejected.
- No token in argv, errors or `.git/config`.
- Typecheck, lint, build pass and the existing suite stays green.
- If a display is available, run each new screen in a scratch repo and screenshot it in both themes. Otherwise say clearly that this was not run visually.

## Phase 14b — Rebase and hunk staging

- [x] `rebase(onto)`, non-interactive only. Read the state from `rebase-merge` and `rebase-apply` through `rev-parse --git-path`. Refuse a detached HEAD and a dirty tree.
- [x] Extend `continueOperation` and `abortOperation`, and add `skipOperation`, for rebase. Reuse the conflict banner and add Skip. Opening a repo mid-rebase shows the banner.
- [x] Pushing a rebased branch goes through the existing `--force-with-lease` confirm. Nothing pushes by itself.
- [x] `stageHunk` and `unstageHunk` through `git apply --cached`, using the hunks that `src/shared/diff.ts` already parses. The patch goes in on stdin and is rebuilt from the diff in main, not taken from the renderer. Line-level staging stays out.
- [x] Renderer: per-hunk Stage and Unstage buttons in `DiffView`, a "Rebase onto" entry on branch badges and graph rows, and Skip in the banner.

**Verify:** temp-repo tests cover a clean rebase, a conflicting rebase then abort, skip, resuming an in-progress rebase, and hunk stage and unstage round trips (including a new file and a deletion), plus argument-injection cases. Typecheck, lint, build pass. Say plainly if the screens were not run in a live window.

## Phase 15a — Conflict data and whole-file resolution

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-06, Phase 15 scope). The editor is split in two so the git layer is proven before any screen depends on it. Runs on its own branch and stops at its Verify steps.

**Groundwork:**

- [x] Reuse the Phase 11 rules for every new call: the typed write helper, the per-repo write queue (`serial` in `service.ts`), `--` before user-supplied paths, and a `guard()`ed service method that starts with `linkedRepoKey(path)`. Wire each call through `GitOps`, `Api.local`, `IPC`, the preload and `ipcTable.ts`.
- [x] A file path from the renderer must be one that `git status` lists as conflicted right now (as `knownPaths` does). Never write to any other path.

**Shared (pure, no Electron):**

- [x] `ConflictKind` on `StatusEntry` (`conflict: ConflictKind | null`), read from the `XY` of a porcelain v2 `u` line: `both-modified` (UU), `both-added` (AA), `deleted-by-us` (DU), `deleted-by-them` (UD), `added-by-us` (AU), `added-by-them` (UA), `both-deleted` (DD). Keep `conflicted: boolean`.
- [x] `shared/conflict.ts`: `parseConflicts(text)` returns `Segment[]` where a segment is `{ type: 'text', lines }` or `{ type: 'conflict', ours, base | null, theirs, oursLabel, theirsLabel }`. It understands the default, `diff3` and `zdiff3` marker styles, CRLF and LF (the file's own line ending is kept and reported), and a missing final newline. It refuses, rather than guesses, on an unterminated or nested marker block. `applyResolutions(segments, choices)` rebuilds the text. A choice is `ours`, `theirs`, `both` (ours then theirs), `base` (only when the file has it) or `{ text }` (edited, size capped). The fingerprint is not in `shared/`: main hashes the file bytes with SHA-1 (`node:crypto`), because the renderer never computes it.
- [x] `sideLabels(kind, target)`: which side is which. In a merge or cherry-pick or revert, ours is the current branch and theirs is the incoming commit. In a rebase the two swap (ours is the branch being rebased onto, theirs is the commit being replayed). The labels say "Current" and "Incoming", or "Upstream" and "Your commit", in words, never by colour alone.

**Main (`git.ts`, beside `continueOperation`):**

- [x] `getConflictFile(cwd, path)` returns `{ path, kind, binary, tooLarge, submodule, eol, segments, fingerprint }`. It reads the work-tree file (what the user sees, including edits already made). A binary, over-size (reuse the diff cap) or submodule conflict returns no segments and only allows the whole-file actions below. Refuse a path that is a symlink or resolves outside the repository root.
- [x] `resolveConflictRegions(cwd, request)` with `{ path, fingerprint, choices }`. Main re-reads the file, refuses with "Reload the file and try again" if the fingerprint changed, re-parses it, applies the choices itself and writes the result. The renderer never sends the whole file. Write atomically (temp file in the same folder, then rename), keep the file mode, the line ending and the final-newline state. When no marker is left it stages the file with `git add -- path`, so it leaves the banner's list. A file with regions still open is written but not staged.
- [x] `resolveConflictFile(cwd, { path, action })` for whole-file actions: `ours` and `theirs` (`git checkout --ours|--theirs -- path`, then `add`), `keep` (the file exists on one side: `add`) and `delete` (`git rm -- path`) for the delete-versus-modify kinds, and `markResolved` (stage the work-tree file as it is, refused while a `<<<<<<<` or `>>>>>>>` line remains, like Continue). `delete` is confirmed in main. `both-deleted` offers `delete` only.
- [x] `continueOperation` is unchanged. Check that it works when every file was resolved through the new calls and when none is left to stage.
- [x] The conflict list also works with no operation in progress (a conflicting `stash pop` or `stash apply` leaves unmerged paths with no `MERGE_HEAD`). The calls take the path from `status`, not from `getOperation`. Without an operation `sideLabels` says "Current" and "Stash".

**Verify (done: `tests/conflict.test.ts`, `tests/git-conflict.test.ts`, `tests/service-conflict.test.ts`):** temp-repo tests (real conflicts made by merge, cherry-pick, revert, rebase and stash pop) cover:

- parsing: one region, several regions, `diff3` and `zdiff3`, CRLF, no final newline, an empty side, marker-like text that is not a marker, an unterminated block (refused);
- every choice, and a round trip where resolving all regions to `ours` gives the same bytes as `git checkout --ours`;
- a stale fingerprint is refused and the file is untouched;
- delete-versus-modify (both directions), add/add, both-deleted, binary and over-size files;
- a symlink, a path outside the repo, a path not in conflict, and a path that starts with `-` are rejected;
- after the last file is resolved, `continueOperation` finishes the merge, the cherry-pick and the rebase (including a rebase that stops again on the next commit).

Typecheck, lint, build pass and the existing suite stays green. No token in argv, errors or `.git/config`.

## Phase 15b — Conflict editor screen

**Renderer (pane-safe: the editor state lives in `RepoPane`, like the diff):**

- [x] `lib/conflictView.ts` (pure, tested): region summary text, the result preview for the current choices, "can save", "all regions resolved", and the side labels.
- [x] `useConflictFile(path)` hook keyed on `reloadToken` and the pane's repo, next to `useDiff`. No global "current conflict".
- [x] `ConflictEditor` opens inside the pane from a file row in the operation banner or from a conflicted row in Changes. Each region is a card with the two sides next to each other (the base too when the file has one), line numbers, and the buttons Accept current, Accept incoming, Accept both, and Edit (a `Textarea` with the result for that region). Below the regions sits a read-only preview of the whole result. Sides are named in words and carry an icon, so colour is never the only cue.
- [x] Footer: "Save and mark resolved" (primary, enabled when every region has a choice), "Save for later" (writes without staging) and Close. It uses native buttons, `details` and the Dialog focus trap, and every icon button has an `aria-label`. The Tab order was not tried by hand.
- [x] Whole-file actions for the kinds without regions: a small panel with Keep file, Delete file, Use current or Use incoming, each saying in words what it does.
- [x] The operation banner lists its files as buttons that open the editor, and each file in the list shows its kind in words ("both modified", "deleted by them"). A file that was just resolved leaves the list. The banner's Continue is unchanged. "Open folder" stays.
- [x] Dark and light boards for the editor under `docs/ui-boards/` (`Conflict.dc.html`, `ConflictLight.dc.html`). The editor uses tokens only, no hex values.

**Verify (done: `tests/conflict-view.test.ts`, and a run of the built app in a scratch repo, see `DECISIONS.md`):** unit tests for `conflictView.ts`; a service test that drives the whole flow through `GitOps` (conflicting merge, then regions resolved, then Continue). Typecheck, lint, build pass and the existing suite stays green. If a display is available, resolve a real conflict in a scratch repo in the window and screenshot the editor in both themes. Otherwise say clearly that it was not run visually.

## Phase 16 — Line-level staging

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-06, Phase 16 scope). It extends the hunk staging of 14b and the diff dialog, and needs no new IPC call. Runs on its own branch and stops at its Verify steps.

**Groundwork:**

- [x] Reuse the 14b rules: the typed write helper, the per-repo write queue (`serial` in `service.ts`), `knownPaths`, `--` before the path, and the patch rebuilt in main from the file's own diff. Nothing the renderer sends is ever applied as text.
- [x] Same limits as hunk staging: tracked files only, not in conflict, not renamed, not binary or too large. In addition a file that the diff shows as created or deleted (`new file mode`, `deleted file mode`) is staged as a whole, because a half-created file has no clean patch.

**Shared (`shared/diff.ts`, pure):**

- [x] `HunkRequest` gets an optional `lines: number[]`: positions in the hunk's `lines` array of the changed lines to stage or unstage. Absent means the whole hunk, as today. The fingerprint still names the hunk.
- [x] `FileDiff.change: 'created' | 'deleted' | null`, read by `parseUnifiedDiff` from the header lines before the first hunk, so the renderer can hide the line checkboxes for those files.
- [x] `linePatch(header, hunkText, selected, direction)` builds a patch for part of one hunk, from the raw hunk text so no byte changes (CRLF, tabs, trailing spaces). To stage (`direction: 'stage'`): a selected `+` or `-` stays, an unselected `+` is dropped, an unselected `-` becomes a context line. To unstage (`'unstage'`, applied with `--reverse`) the roles swap: an unselected `+` becomes a context line and an unselected `-` is dropped. The hunk header counts are recomputed from the lines kept. It refuses an empty selection, an index that is not an added or deleted line, a duplicate, and a hunk that holds a `\ No newline at end of file` note when only some lines are selected (the whole hunk still stages).

**Main (`git.ts`, beside `stageHunk`):**

- [x] `stageHunk` and `unstageHunk` read `request.lines`. With lines they build `linePatch` from the same re-read diff and the same fingerprint check as 14b, then `git apply --cached --recount --whitespace=nowarn` on stdin (with `--reverse` to unstage). The work tree is never touched.
- [x] Refuse a stale hunk ("Reload the diff and try again"), an out-of-range, duplicate or non-integer index, more indexes than the hunk has lines, and a created or deleted file.
- [x] `checkHunk` in `service.ts` validates `lines` (an array of integers from 0 to the hunk size, capped) and passes it on. No new call, channel or confirm.

**Renderer:**

- [x] `lib/lineSelection.ts` (pure, tested): toggle one line, select a range with shift-click, select or clear every changed line of a hunk, count, the button label ("Stage 3 lines", "Unstage 1 line"), and which hunks may be selected (no `note` line, a file that is not created or deleted).
- [x] `DiffView`: each added or removed line gets a checkbox in a new gutter column when the diff can be staged. A hunk with selected lines shows "Stage N lines" or "Unstage N lines" beside the existing hunk button, plus "Select all" and "Clear". A change is still marked by `+` and `−`, and a selected line by its checked box, never by colour alone. Every checkbox has an `aria-label` ("Select added line 12"). The selection belongs to the dialog and is cleared when the diff reloads, so it never refers to an old fingerprint. One hunk is staged per click, so no index shifts between calls.
- [x] `GitGraph.runHunk` passes `lines` through. Errors and the busy state use the 14b banner.
- [x] Dark and light boards: not drawn, log the gap in `DECISIONS.md` as before. The checkbox column uses tokens only.

**Verify:**

- `tests/diff.test.ts` or a new `tests/line-patch.test.ts` covers `linePatch` for every mix of added, removed and context lines in both directions, the recomputed counts, a no-newline hunk (refused for a partial selection, fine for all lines), CRLF kept byte for byte, and each refused selection.
- Temp-repo tests (`tests/git-write.test.ts` or a new file): stage some lines of one hunk and check `git diff --cached` shows exactly those and the work tree is unchanged; stage the rest and get the same index as staging the file; unstage a subset; a round trip (stage then unstage the same lines, for a set of fixed selections) returns the index and work tree to where they started; a stale fingerprint, a bad index, an untracked, renamed, conflicted, created or deleted file are refused; a path that starts with `-` or is outside the repo is rejected.
- Service tests cover the `lines` validation and the linked-folder check.
- Typecheck, lint, build pass and the existing suite stays green. No token in argv, errors or `.git/config`.
- Run the diff dialog on a scratch repo in the window, in both themes. If there is no display, say plainly that it was not run visually.

## Phase 17 — Leaner menus and Delete branch

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-07, Phase 17 scope). Runs on `feat/menu-submenus-delete-branch`.

- [x] `ui/Menu.tsx`: a `submenu` entry kind (Radix `Sub`), recursive rendering, and `onContextMenu` on an item. Other menus are unchanged.
- [x] `lib/branchView.ts` (pure, tested): `RefActionItem.submenu`, `menuLayout` (ref actions, commit actions, a Reset submenu, a Copy submenu), `remoteGroups` (every remote branch under its remote) and `delete-remote-branch`. `lib/refMenu.ts` turns the layout into `Menu` entries.
- [x] Delete branch: `deleteBranch` asks again before it force-deletes unmerged work (`branch -D`); new `deleteRemoteBranch` (`push <remote> :refs/heads/<branch>`, with confirm and the scoped auth of other pushes) through `git.ts`, `service.ts`, `shared/api.ts`, `ipcTable.ts`, preload and `useLocalActions`.
- [x] Graph: a commit menu with Reset and Copy submenus; branch badges offer Delete (local) or Delete on the remote.
- [x] Branch selector: every remote branch under its remote's heading, and each branch row has a chevron that opens the same ref menu as the graph on hover (no commit actions).
- [x] Dark and light boards: not drawn, gap logged in `DECISIONS.md`. Tokens only.

**Verify:** `tests/branch-view.test.ts`, `tests/git-remote.test.ts` and `tests/service-remote.test.ts` cover the layout, force and remote delete, declined confirms and the no-token rule. Typecheck, lint, build and the suite pass. Run the menus on a scratch repo in the window.

## Phase 18 — AI commit messages (Claude Code CLI)

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-07, Phase 18 scope). Runs on `phase/18-ai-commit-message`.

- [x] `src/main/ai.ts` (no electron import): `findClaude` (PATH, then the usual install folders), `runClaude` (`claude -p --tools "" --no-session-persistence`, prompt on stdin, 60 s timeout), `buildPrompt` (gitmoji table, summary, diff capped at 60 KB) and `cleanReply`.
- [x] `git.ts` `getStagedDiff` (summary plus diff of the index only; works before the first commit).
- [x] `suggestCommitMessage(path)` through `shared/api.ts`, preload, `ipcTable.ts` and `service.ts` (`guard`, linked folder, "Stage some changes first"). It never commits.
- [x] Settings: an AI section with an opt-in toggle (`state/ai.ts`, off by default) and a note on what is sent.
- [x] Changes tab: a sparkles icon button inside the message field (top right), shown only when enabled, disabled with no staged files or with conflicts. It only fills the message field.
- [x] Dark and light boards: not drawn, gap logged in `DECISIONS.md`. Tokens only.

**Verify:** `tests/ai.test.ts` covers the prompt, truncation, reply cleaning, a fake `claude` (success, failure, timeout, empty, missing), `getStagedDiff` and the service call (staged diff only, no commit). Typecheck, lint, build and the suite pass. Try Generate on a scratch repo in the window.

---

## Phase 19 — Integrated terminal

Scope decision and reasons: `docs/DECISIONS.md` (2026-11-07, Phase 19). Runs on `phase/19-terminal`. This overturns the Phase 18 "no terminal" call and allows one native module, `node-pty`.

- [x] `src/main/terminal.ts` (no electron import): `TerminalManager` with `create(cwd, cols, rows)`, `write`, `resize`, `kill`, `killAll`; the pty is injected (`SpawnPty`) and `node-pty` is imported only on a real spawn. `defaultShell`, `shellEnv` (adds `TERM`, drops `ELECTRON_RUN_AS_NODE`) and `ensureHelperExecutable` (pnpm unpacks `spawn-helper` without the execute bit).
- [x] Service and IPC: `terminal.create` (linked folders only), `write`, `resize`, `kill`; events `terminal:data` and `terminal:exit` to the renderer; `shutdown` ends every shell when the app quits.
- [x] Renderer: `TerminalPanel` (xterm.js and the fit addon, colours from tokens via `lib/terminalTheme.ts`). Each `RepoPane` owns its shell: a Terminal button in the repo actions and Ctrl+\` (active pane) open a panel under the tabs, closing hides it and keeps the shell, and it ends with the pane.
- [x] `pnpm-workspace.yaml` allows the `node-pty` install script; `package.json` `dependencies` gains `node-pty`; `@xterm/xterm` and `@xterm/addon-fit` are devDependencies.

**Verify:** `tests/terminal.test.ts` (fake pty: input, output, exit, resize, kill, bad arguments, failing spawn, shell and env defaults, token colours, service refuses an unlinked folder and forwards events). Typecheck, lint, build pass. A real `node-pty` shell ran under Electron 45. Try the panel in the window.

---

---

## Phases 20 to 25 — Roadmap

Scope decisions and reasons: `docs/DECISIONS.md` (2026-11-21, Roadmap). One branch per phase, in this order: quick wins first, the biggest feature in the middle, packaging last so it ships everything before it. Every phase: pure logic gets `tsx` tests (no `electron` import), the UI gets a manual Verify list, say plainly what was not checked visually, run `design-qa` after UI phases, tick `PLAN.md` and `README.md`, commit locally, never push.

## Phase 20 — Sidebar virtualization

Runs on `phase/20-sidebar-virtualization`. Fixes the known limit "the sidebar list is not virtualised" in `docs/DECISIONS.md`.

- [x] `@tanstack/react-virtual` as a devDependency (Vite bundles it, so the "dependencies stay three" rule holds).
- [x] `lib/sidebarTree.ts`: a pure `flattenRows` that turns the tree and its collapsed groups into one array of 30px rows; tested.
- [x] `Sidebar.tsx` renders only the visible window. The active repo scrolls into view, keyboard focus and the menu search survive unmounted rows, and the sidebar shows no flash on launch.
- [x] The project form's repo list uses the same windowed list.

**Verify:** `flattenRows` tests (collapse, expand, filter, empty). Typecheck, lint, tests, build. Manual: 1000+ rows (fixture repos) scroll smoothly, the active row stays visible, search and arrow keys work.

## Phase 21 — Command palette

Runs on `phase/21-command-palette`.

- [x] Shortcut Mod+Shift+P in `useShortcuts` and `shortcutOf` (Mod+K stays search).
- [x] `lib/paletteItems.ts` (pure): build items for repos, branches, tags and actions (fetch, pull, open Settings, switch theme, toggle terminal) from the active pane; filter with the existing deferred-query filter; tested.
- [x] Centred modal on `ui/Modal` with tokens only: type to filter, arrows and Enter run, Esc closes. No commit or file-content search in v1.

**Verify:** `paletteItems` tests (per-pane context, no active repo, ranking, empty query). Manual: opens from either pane in Split View and acts on the pane that had focus.

## Phase 22 — Pull requests, merge requests and CI (read-only)

Runs on `phase/22-pr-mr-ci`. Read-only: no new token scopes (GitHub `repo`, GitLab `read_api`).

- [x] First, check the GitHub checks and statuses endpoints, the GitLab merge request and pipeline endpoints, and their scopes against the official docs. Log the result in `docs/DECISIONS.md`.
- [x] `GitProvider` gains `listChangeRequests(repo)` and `getChecks(repo, ref)`; GitHub and GitLab implement them with the existing pagination helpers (same-origin only). Normalised types live in `src/shared`. A host or version without the endpoint returns "no CI info", not an error.
- [x] IPC channels for both; no token in any error text.
- [x] Renderer: a PR/MR tab in `RepoPane` (hidden for local-only repos) with title, state, author, reviewers, labels and checks, "Open in browser", and "Create PR/MR" as a link to the host's compare page. A status dot beside the branch pill in the graph.
- [x] Per-pane cache. Fetch on tab open, manual refresh, and window focus when the data is older than 60s. No background polling.

**Verify:** mock-server tests per provider (open, merged, closed, draft, pagination, missing endpoint, 401, cross-origin Link dropped) and normaliser tests on fixture JSON. Manual: a real GitHub repo and a GitLab repo.

## Phase 23 — File history and blame

Runs on `phase/23-history-blame`.

- [x] `git.ts`: `fileHistory(repo, path, page)` (`git log --follow`, paged) and `blame(repo, path, rev)` (`--porcelain` via `exec`); a pure `parseBlame`; tested.
- [x] Renderer: a per-file tab in `RepoPane` (works in Split View), opened from a file in the changes or commit-detail list. History is the default view and Blame is a toggle in the same tab. Click a line or entry to open that commit.

**Verify:** temp-repo tests (rename, deleted file, binary file, boundary commit, uncommitted lines in blame) and `parseBlame` tests. Manual: tab behaviour in two panes.

## Phase 24 — Bisect

Runs on `phase/24-bisect`.

- [x] `git.ts`: `bisectStart`, `bisectMark` (good, bad, skip), `bisectReset`; a pure state reader from the git dir (`gitDirs()`); tested on temp repos.
- [x] Extend `lib/operationView.ts` and `OperationBanner` so a running bisect shows the commit under test with Good, Bad, Skip and Abort, and the result commit at the end. Start from a graph row's context menu ("Bisect from here as bad", then pick a good commit). Never during another operation.

**Verify:** temp-repo test that bisects a known history to the expected commit, plus skip and abort. Manual: the banner in the window.

## Phase 25 — Packaging and update notice

Runs on `phase/25-packaging`. Reverses the "installers" part of the old non-goal (see `docs/DECISIONS.md`). Silent auto-update stays out until there is an Apple Developer ID.

- [x] `electron-builder` (devDependency), macOS dmg and zip for arm64 and x64, with `node-pty` in `asarUnpack` and one native runner per architecture. `pnpm package` script.
- [x] `.github/workflows/release.yml`: on a `v*` tag, build both architectures and attach the files to a GitHub Release. The user pushes tags; nothing here pushes.
- [x] `src/main/updateCheck.ts` (no electron import): compare the app version with the latest release of this public repo; pure `isNewer`; tested. A "Check for updates" button in Settings and a banner with "Download" that opens the release page. No check at launch.
- [x] README: install steps and the Gatekeeper note (right-click Open, or `xattr -dr com.apple.quarantine`).

**Verify:** `isNewer` and release-payload tests. `pnpm package` produces a dmg on the build machine and the app starts with a working terminal. Not verifiable here: signing and notarization (there is no Developer ID), and the workflow until a tag is pushed.

## Phases 26 to 32 — Roadmap 2

Priority order chosen by the user on 2026-11-22; reasons and open questions in `docs/DECISIONS.md` (2026-11-22, Roadmap 2). Phase 26 changes the branch workflow first; Phases 27 to 32 then branch from `develop`. Same rules as Phases 20 to 25: one branch per phase, pure logic gets `tsx` tests (no `electron` import), UI gets a manual Verify list, say plainly what was not checked visually, run `design-qa` after UI phases, tick `PLAN.md` and `README.md`, commit locally, never push. Nothing here is started.

## Phase 26 — Release workflow: develop, stage, main

Runs on `chore/release-workflow`, branched from `main` (the last one that does). Needs the user's approval of this plan first. Reason and trade-offs in `docs/DECISIONS.md` (2026-11-22, Release workflow).

Model: `main` is released code only. `develop` is the integration branch. `stage` is the release candidate, frozen while it is tested. Features and fixes branch from `develop`; a hotfix for released code branches from `main`. Merges are always `--no-ff`. Nothing here pushes: the user pushes.

- [x] Create `develop` and `stage` locally from `main`. The user pushes them and sets `develop` as the default branch on GitHub if wanted.
- [x] `.github/workflows/release.yml`: a tag like `v0.2.0-rc.1` publishes a GitHub pre-release (`prerelease: ${{ contains(github.ref_name, '-rc.') }}`); `vX.Y.Z` stays a normal release. The update check already reads the latest non-pre-release; a test confirms `isNewer` and the check ignore `-rc` tags.
- [x] Project slash commands in `.claude/commands/`, each a thin file that follows `docs/RELEASING.md`:
  - `stage`: clean `develop`, run typecheck and tests, merge `develop` into `stage` with `--no-ff` (`🔀 (merge): stage <version>-rc.N`), bump the version to `X.Y.Z-rc.N`, tag `vX.Y.Z-rc.N`. Hands over the push command.
  - `release`: `stage` must be clean and equal to the tested rc. Final version bump and notes, merge `stage` into `main` with `--no-ff`, tag `vX.Y.Z`, then merge `main` back into `develop` and `stage` so the bump is not lost. Hands over the push commands.
  - `hotfix`: branch `fix/<slug>` from `main`; after the user merges it, release a patch from `main`, then merge `main` into `stage` and `develop`.
- [x] A refusal in each command: dirty tree, wrong branch, a tag that already exists on the remote, a stage that is behind `develop` when `release` runs (say so, do not merge for the user).
- [x] Rules updated together, and kept consistent: `CLAUDE.md`, `AGENTS.md` ("branch from `develop`", "never commit to `main`, `stage` or `develop`", merge targets), `docs/RELEASING.md` (flow, rc builds, hotfix sync-back, the new gotchas), `.claude/agents/releaser.md` and `committer.md`. The `.claude/settings.json` deny on `git push*` stays.
- [x] README: contributing note on the branch model.

**Verify:** run the three commands against a throw-away clone with a bare remote: `stage` produces an rc tag on `stage`; `release` lands `main` and merges back into `develop` and `stage`; `hotfix` syncs back; each refusal fires. The workflow change is proven only by pushing a real `-rc` tag (not checked here). Say so in the report.

## Phase 27 — Line-level discard

Runs on `phase/27-line-discard`. Builds on the existing line staging in the diff dialog. Destructive, so it confirms first.

- [x] `git.ts`: `discardLines(repo, path, selection)` reverses the selected lines of the working-tree diff (reverse patch through `git apply -R` on stdin, the same path line staging uses). A pure patch builder is shared with line staging, not copied.
- [x] Refuse (clear error, nothing written) when the patch no longer applies because the file changed; never leave a half-applied file.
- [x] Renderer: a "Discard selected lines" action beside Stage and Unstage in the diff dialog, with a confirm that names the file and the line count. Danger colour from tokens. Untracked and binary files stay whole-file only.
- [x] README: remove "line-level discard" from "Not planned".

**Verify:** temp-repo tests (single line, mixed add and delete selection, line in a hunk with context, CRLF file, file changed since the diff was read, untracked file refused). Manual: discard one line, then undo via nothing (it is not undoable, the confirm says so).

## Phase 28 — Create pull request / merge request

Runs on `phase/28-create-pr-mr`. Write access: GitHub's `repo` scope already allows it; GitLab needs `api` instead of `read_api`. A token that lacks it gets a clear message, not a silent failure.

- [x] First, check the GitHub create-pull-request and GitLab create-merge-request endpoints and scopes against the official docs. Log the result and the GitLab scope change in `docs/DECISIONS.md`.
- [x] `GitProvider` gains `createChangeRequest(repo, { title, body, head, base, draft })`; GitHub and GitLab implement it (same-origin only, no token in any error). Normalised result type in `src/shared`.
- [x] IPC channel with validated input. Existing "Create PR/MR" link stays as the fallback when the token is read-only.
- [x] Renderer: a "Create PR/MR" dialog in the PR/MR tab: source branch (current by default), target (default branch), title (last commit subject), body, draft toggle. Offers "Push branch first" when the branch has no upstream. Opens the new PR/MR on success. Hidden for local-only repos.
- [x] Settings, Integrations: say which scope enables creation; the token help text for GitLab is updated.

**Verify:** mock-server tests per provider (created, draft, already exists, 401, 403 missing scope, 422 validation, cross-origin dropped). Manual: a real GitHub repo and a GitLab repo (not checked before).

## Phase 29 — More AI providers for commit messages

Runs on `phase/29-ai-providers`. Today `AiSection` supports only the Claude Code CLI. Extend it without changing "opt-in, nothing is committed for you".

- [x] A provider interface for "suggest a message from a staged diff" in main, with the current Claude CLI as the first implementation. The diff cap (60 KB) and the warning text apply to every provider.
- [x] HTTP providers first: OpenAI and Gemini (and any OpenAI-compatible base URL). Keys live only in Electron `safeStorage`, never in a URL, config file, log or error message.
- [x] CLI providers second: Codex and OpenCode through the user's installed command, run with an argument array, no shell. Missing command gives a plain message.
- [x] Settings, AI: choose the provider, store its key, a "Test" button; the sparkles button uses the chosen one. The warning names where the diff goes.

**Verify:** mock-server tests for each HTTP provider (success, 401, 429, timeout, oversized diff truncated, key absent from errors). CLI providers tested with a fake executable. Manual: each real provider, which cannot be checked without keys.

## Phase 30 — Change log

Runs on `phase/30-changelog`. The "change log" is GitDeck's own, per release version (decided 2026-11-24; see `docs/DECISIONS.md`).

- [x] `CHANGELOG.md` at the repo root, one `## X.Y.Z` entry per release (Fixes, Contents, Known limits), backfilled from 0.1.2 on. A pure parser in `src/shared/changelog.ts`, tested.
- [x] Settings > About shows the bundled file, newest first, the installed version open. `docs/RELEASING.md` and the `releaser` agent add the entry at each release; a test fails if the top entry is not the `package.json` version.

**Verify:** parser and file-shape tests. Manual: the list in the About section of a window.

## Phase 31 — Interactive rebase

Runs on `phase/31-interactive-rebase`. The largest and riskiest phase; it comes after the smaller ones are stable.

- [x] `git.ts`: `rebasePlan(repo, base)` lists the commits to replay; `rebaseRun(repo, base, todo)` runs `git rebase -i` with a generated todo (pick, reword, squash, fixup, drop, reorder) fed through `GIT_SEQUENCE_EDITOR` pointing at a temp file, never a shell string. Refuse on a dirty tree, on pushed commits unless the user confirms, and on merge commits in range.
- [x] Reuse `OperationBanner` and the conflict editor for stops: Continue, Skip, Abort. A running rebase is detected from the git dir, as bisect is.
- [x] Renderer: a todo-list editor dialog (reorder, change action, edit reword messages) opened from a graph row's context menu ("Rebase onto here, interactively"). Abort is always visible.
- [x] README: remove "interactive rebase" from "Not planned".

**Verify:** temp-repo tests (reorder, squash, fixup, drop, reword, conflict then continue, conflict then abort, refused cases). Manual: the editor and the banner in the window.

## Phase 32 — Project event notifications (polling, not webhooks)

Runs on `phase/32-notifications`. A desktop app has no public URL, so real webhooks would need a relay server, which breaks the "no runtime dependencies, tokens stay local" model. This phase polls the host's events instead. Whether that is acceptable is an open question in `docs/DECISIONS.md`.

- [x] A pure event differ: given the previous and current PR/MR lists of a repo, emit events (created, merged, closed, new review, checks failed); tested.
- [x] Per-project settings: which events to watch. Polling runs only while the app is open, at an interval no shorter than 60 s, reusing the Phase 22 cache and the same-origin and rate-limit handling. Stops on 401 or 403.
- [x] Native notifications through Electron `Notification` in main, with the host and repo name only (no token, no diff). Click opens the PR/MR in the pane. Off by default.

**Verify:** differ tests (new, merged, closed, reopened, no change, first load emits nothing). Mock-server polling tests (interval, backoff on 429, stop on 401). Manual: a notification on a real PR/MR, which cannot be checked without one.

## Phases 33 to 39 — Roadmap 3

Requested and settled with the user on 2026-11-25 (questions and answers in `docs/DECISIONS.md`, 2026-11-25, Roadmap 3). Same rules as Phases 20 to 32: one branch per phase from `develop`, pure logic gets `tsx` tests (no `electron` import), UI gets a manual Verify list, say plainly what was not checked visually, run `design-qa` after UI phases, tick `PLAN.md` and `README.md`, commit locally, never push. Nothing here is started. Colours only from tokens.

## Phase 33 — Graph commit order (date order)

Runs on `fix/graph-date-order`. Today `getGraph` uses `--topo-order`, so a merged branch's older commits can appear above or between newer commits of another branch, which reads as "old commits over newer ones".

- [x] `git.ts` `getGraph`: `--topo-order` becomes `--date-order` (parents still follow their children, rows follow commit time as far as the graph allows). No setting.
- [x] `src/shared/graph-layout.ts` needs no new rule: it only needs parents after children. Update the "in topo order" wording in the algorithm section below.
- [x] Paging (`--skip`, `-n`) stays stable because the order is deterministic; a test proves two pages join with no gap or repeat.

**Verify:** temp-repo test with a merged branch whose commits are older than a sibling's (row order follows commit time, every parent below its children, pages join). Manual: the history in the user's screenshot reads newest to oldest.

## Phase 34 — Branch badge and double-click checkout

Runs on `phase/34-badge-checkout`.

- [x] `lib/graphView.ts`: one pill per branch name. A local and a remote ref at the same commit merge into one pill; ahead/behind shows only when they differ. Pure, tested.
- [x] `RefPills.tsx`: monitor icon means local, the provider logo means remote, each with a tooltip; the check mark means HEAD only (changed after Phase 34: the checked-out branch gets it back, drawn solid, see `docs/DECISIONS.md`); the empty circle is removed. The "+n" entries are interactive too.
- [x] Double-click a badge (new `onActivate` prop, threaded through `GraphRowView` to `GitGraph`): local branch checks it out; remote-only checks out the existing local branch of that name or creates a tracking branch; a tag does nothing. A dirty tree shows git's error, with no auto-stash. Reuses `menuOps.checkout` and the existing checkout IPC.

**Verify:** tests for pill merging and the badge-to-checkout-target mapping. Manual: double-click local, remote-only and tag badges on a clean and a dirty tree; read the new pill in both themes.

## Phase 35 — Notification bell

Runs on `phase/35-notification-bell`. Builds on Phase 32; no new event types.

- [x] An inbox in main: every poller notice is also appended, kept across restarts in the user data folder, capped at 100, holding title, body, repository, link and time only (no token, no diff). Pure store logic, no `electron` import. List, mark read and mark all read through IPC.
- [x] A bell in the top bar with the unread count and a list. Clicking an item opens that repository's PR/MR tab (the existing notification click path) and marks it read; "Mark all read".
- [x] The OS notification stays as it is.

**Verify:** store tests (append, cap at 100, mark read, mark all, survives a reload). Manual: the bell count and list after a real PR event, and after a restart.

## Phase 36 — Branch management

Runs on `phase/36-branch-management`.

- [x] A Branches dialog (same pattern as `TagsDialog`) opened from the repo header and the graph menu: Local and Remote sections, search, checkboxes, "Delete selected". The current and default branches cannot be selected. Local uses `-d` with a "force" option for unmerged branches; remote delete (`push --delete`) confirms with the count first.
- [x] Bulk delete runs one branch at a time and returns a result per branch, so one failure does not stop the rest.
- [x] "Update remote branch": per-branch Push (to its upstream, setting it when missing) and Fast-forward (a local branch from its remote without checking it out, refused when it cannot fast-forward). A new `fastForwardBranch` in `git.ts`. Both are also in the badge menu (`lib/refMenu.ts`).
- [x] New IPC channels in `src/shared/api.ts`, `ipcTable.ts` and the preload, validated in main. No token in any URL or error.

**Verify:** temp-repo tests (fast-forward ok, fast-forward refused, bulk delete with one failure, current and default branch rejected, force delete). Manual: the dialog in a window, with a real remote.

## Phase 37 — Easier notification setup

Runs on `phase/37-notification-setup`, after Phase 35. Notification enablement is per project (`Project.notify`), not per repository, so these controls act on the owning project.

- [x] Edit project: a Notifications tab with an "Enable all events" switch above the per-event checkboxes.
- [x] A new project follows the app-wide switch in Settings > Notifications, which stays the master off.

**Verify:** tests for the all-events toggle (on, off, partial). Manual: set up notifications for a project in two clicks.

## Phase 38 — Git activity UI

Runs on `phase/38-git-activity-ui`, after Phase 37. Settled with the user on 2026-11-25 (see `docs/DECISIONS.md`). Colours only from tokens.

- [x] One activity indicator per `RepoPane` for everything in `actions.busy` (clone, link, fetch, pull, push, branch): the label, a bar, git's live line when there is one, then a confirmation that fades after 4 s. The header buttons stay in place, disabled, with a tooltip naming what runs.
- [x] The merge, cherry-pick, revert, rebase and bisect banners become cards with a warning accent stripe, `Badge` conflict kinds and a `danger` Abort.
- [x] Rebase shows "Step 3 of 7": an optional `OperationState.step`, read in main from the rebase directory (the one non-UI change).
- [x] A repo error shows in `ErrorBanner` with a Copy details button.

**Verify:** tests for `operationStepText`, the activity words and the rebase `step` (a rebase stopped twice, a merge with none). Manual: fetch, push and a stopped rebase in dark and light.

## Phase 39 — Button activity and toasts

Runs on `phase/39-button-activity`, after Phase 38. Settled with the user on 2026-11-25 after trying the Phase 38 look (see `docs/DECISIONS.md`). Colours only from tokens.

- [x] Fetch, Pull, Push, the branch button, Clone and Link show their own state in their icon: a spinner while running, a green check for 4 s on success, a red cross for 6 s on failure. Only the icon changes colour; reduced motion shows a static icon.
- [x] Every error from a local write shows as a toast (top-right, newest first, at most 3, `role="alert"`, Copy details, Dismiss, Esc, stays until dismissed), at the app level so Split View is clear about the repository. Errors of the create and rename branch dialogs stay inside the dialogs.
- [x] The Phase 38 activity pill and the inline write-error banner are removed. The banner stays for the summary load error.

**Verify:** tests for `buttonActivity`, `activityFailed` and the toast reducer (add, cap, dismiss). Manual: a push that works, one that fails (no remote) and Split View with a failure in the other pane.

---

## Phase 40 — Repo header overflow menu

Runs on `phase/40-header-overflow`.

- [x] In `LocalActions` (the header's action row), Tags, Remotes and Unlink move into one always-visible "…" popover. Fetch, Pull, Push, the branch button and the repo name stay. Unlink is a `danger` entry. Stash stays a visible button (its count is useful at a glance) and Link existing folder stays visible beside Clone while no folder is linked.

**Verify:** keyboard open/close/Esc, each entry opens its dialog, Unlink is red. Check Split View width.

## Phase 41 — Hide branches and tags

Runs on `phase/41-hide-refs`.

- [x] Hiding is a per-repo view filter keyed by repo path, kept in the local UI store; git is never touched. HEAD cannot be hidden.
- [x] A hidden ref loses its pill and its list entry; commits reachable only from hidden refs drop out of the graph (pass the visible refs, not `--all`). A "Show hidden (n)" toggle brings them back.
- [x] Entry points: pill context menu "Hide", an eye icon in the Branches and Tags dialogs, and an "Unhide" eye in the same dialogs (hidden rows stay listed, dimmed) and the sidebar details panel's Hidden section (each hidden ref with an unhide eye, plus the show-hidden toggle). Glob patterns (`dependabot/*`) are a later phase.

**Verify:** temp-repo test that the graph omits hidden-only commits and keeps shared ones; manual hide and unhide of a branch and a tag.

## Phase 42 — Git worktrees

Runs on `phase/42-worktrees`.

- [x] Main: `git worktree list --porcelain` parser (shared, tested), add (new or existing branch, folder picker), remove (`danger`, force when dirty), lock/unlock, prune. IPC added to the contract.
- [x] Sidebar: worktrees nest under their parent repo; click opens a normal `RepoPane` tab (own graph, changes, scroll). The terminal opens in the worktree path.
- Out of scope: moving a worktree.
- [x] Sidebar collapse memory: the "Unavailable" section becomes collapsible, and worktree rows use the same `gitdeck.collapsed` key pattern. Groups and the sidebar open state are already remembered.

**Verify:** temp-repo tests for list/add/remove/prune and the parser; manual open of two worktrees in Split View.

## Phase 43 — Home profile

Runs on `phase/43-home-profile`. Largest phase, so last.

- [x] "Home" is a fixed entry above the repo list, shown when no repo is selected (replacing the "All Repositories" empty state) and at startup when no tabs are restored. Selecting a repo leaves Home; clicking Home returns without closing tabs.
- [x] One account at a time with a switcher. Shows avatar, name, bio, followers/following, orgs, recent or pinned repos, recent activity and, for GitHub, a contribution heatmap (GraphQL). GitLab shows what its API gives (events).
- [x] Provider methods are mock-server tested; tokens stay in `safeStorage`.
- [x] The Home section follows the `gitdeck.collapsed` key pattern.

**Verify:** provider tests with mock servers; manual account switch and the empty-state replacement.

## Phase 44 — Repo Overview dashboard

Runs on `phase/44-overview-dashboard`. Redesign of the Overview tab in the style of the Home profile: minimal, clean, dashboard. Decisions: `marked` as a devDependency plus a sanitizer; README read from the linked clone first, host API as fallback; About is duplicated on Overview and `InfoTab` stays as is.

- [x] Layout (`OverviewTab.tsx`): header (name, visibility badge, default-branch chip, description, topic chips, open-on-host link); no stat cards; a full-width Commits card with a 12-month heatmap in the Home profile style (53 weeks, 26 and sideways scroll when `narrow`) and a stats block beside it (Commits, Active days, Busiest day, Current streak; below the heatmap when `narrow`); then a grid of a wide README card and a 320px right rail of About (License, Created, Last activity, Default branch, Visibility, Size, then the latest tags under it with a count and "+n"), Languages and Contributors (top 5 plus Show more; avatar, name and share bar, no commit counts). One column when `narrow` (under 760px). Cards use `bg-(--island-raised) rounded-xl p-4` with 15px headings, tokens only, no hex. Per-pane state only. Skeleton, empty and error states per card.
- [x] README pipeline: shared type `RepoReadme { name, markdown, source: 'local' | 'host', truncated }` and IPC `repo:readme`. Main reads `README*` (case-insensitive, capped at about 512 KB) from the linked clone, else `GitProvider.readme(repo)` (GitHub `/repos/{full}/readme`, GitLab raw file on the default branch). Cached like the summary. Renderer hook `useReadme(repoKey)` owned per pane. Tokens never appear in URLs or errors.
- [x] Commit activity and tags: IPC `repo:activity` returns per-day commit counts for the last 12 months, from `git log --since` in a linked clone, else from the host API (GitHub `/stats/commit_activity`, which carries 7 daily counts per week and answers 202 while it computes, so show a loading state and retry once; GitLab `/projects/:id/repository/commits?since=` paged and capped at about 1,000 commits, flagged `truncated` and noted on the card). Every stat in the Commits card is derived from these days and `repo:tags` the latest tag names (local `git tag --sort=-creatordate`, host API fallback). Source is shown on the card ("From the local clone" or the host name); an API-sourced card adds the hint "Link a clone for exact counts". Self-hosted GitLab and GitHub Enterprise use the same endpoints under the account's base URL (existing `normalizeBaseUrl` and insecure-host handling). GitLab pages are fetched in sequence, never in parallel; a 429 or any API failure shows an `ErrorBanner` with retry, never a blank card. Results are cached per repo (not refetched on tab switch) to stay inside admin-set rate limits. Older GHES may answer empty or 202 for longer, which keeps the loading state. Heat colours use the existing `--heat-*` tokens. Cached like the summary, per pane.
- [x] Markdown: `pnpm add -D marked`; `lib/markdown.ts` `renderMarkdown()` with an allowlist sanitizer (no scripts, handlers or iframes; links and images `https:` only; relative images become a placeholder; links open externally). `ReadmeCard.tsx` has a header (README.md, source badge, copy) and a scrollable body. `dependencies` stays `react`, `react-dom`, `node-pty`.
- [x] Docs: log the `marked` devDependency and the README source choice in `docs/DECISIONS.md`; `doc-writer` README sync before merging.
- Out of scope: resolving relative image links, editing the README, moving About out of `InfoTab`, exact GitLab counts beyond the cap.
- Design mockup: https://claude.ai/artifact/TV6pn3WRuW2A9br91ZGGH8 (wide and narrow boards, sample data).

**Verify:** tests for local README path resolution (case, missing, oversize), provider `readme` normalisation (base64, raw, 404) and the sanitizer (script, `onerror`, `javascript:` URL, relative image, table kept); `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm format:check`, `pnpm build`; run the app and check Overview wide and in a narrow Split View pane, light and dark, loading, empty and error states, and a README with tables, images and code; `impeccable detect` on changed files and the `design-qa` subagent.

## Phase 45 — Default remote

Runs on `feat/default-remote`. With several remotes and none named `origin`, pull and push stopped with "Set an upstream first". The user can now choose a default remote per folder.

- [x] Stored in the folder's own git config as `gitdeck.remote`; no new store. `getRemoteTarget` order: the branch's upstream remote, the chosen remote (ignored when it no longer exists), `origin`, the only remote, else an error that points to the Remotes dialog. A rename carries the choice along; a removal clears it.
- [x] Choosing a remote also moves the current branch onto it: its upstream becomes `<remote>/<branch>` when that exists, else the upstream is dropped so the next push publishes there. Other branches keep their upstream.
- [x] IPC `local:setDefaultRemote`. `local.remotes` marks the remote pull and push use for the current branch with `inUse`: one **in use** badge, no second badge. A check button in the Remotes dialog and **Use for pull and push** in a sidebar remote's right-click menu choose a remote (shown with two or more remotes, on those not in use); the sidebar row also shows "in use".
- Out of scope: using the chosen remote for the host link (`service.ts` matches any remote), a per-branch remote.

**Verify:** `tests/git-remote.test.ts` (tie-break, the branch moves onto the chosen remote, rename, remove); `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm format:check`; open the Remotes dialog with two remotes and check the badge and button, light and dark.

---

---

## Graph algorithm (src/shared/graph-layout.ts)

Stateful class so pages can be appended. Keep:

- `lanes: (string | null)[]` where each entry is the hash that lane is waiting for
- `laneColor: number[]`
- a colour counter modulo the palette size

For each commit, in the order `git log` gives (parents always after their children; `--date-order` from Phase 33, `--topo-order` before):

1. `incoming` = every lane index whose entry equals this commit's hash.
2. If `incoming` is non-empty: `lane = incoming[0]`, colour is that lane's colour. Otherwise allocate the first free lane (new branch tip) and take a new colour.
3. Emit edges from the lane state **before** mutating it: for every non-null lane, `top` (from that lane to this commit's lane) if it is in `incoming`, otherwise `through`.
4. Set every `incoming` lane to null.
5. Parents: the first parent goes into `lane` and emits a `bottom` edge straight down. Each further parent reuses a lane that already waits for it, otherwise gets a freshly allocated lane and colour. Emit a `bottom` edge from `lane` to that lane using that lane's colour. A commit with no parents leaves its lane free.
6. Pop trailing null lanes. Track `width` (highest lane index used plus 1) per row and `maxLanes` overall.

Row shape: `{ commit, lane, color, edges: { part: 'top'|'bottom'|'through', from, to, color }[], width }`.

## Definition of done

- `pnpm typecheck`, `pnpm test` and `pnpm build` all pass from a clean clone.
- Provider logic is covered by mock-server tests, and the graph and git service by temp-repo tests.
- No token ever appears in logs, error messages, `.git/config` or process arguments.
- Split View shows two different repos at once with independent graphs, tabs and scrolling; Projects survive an app restart; removing an account removes its repos from every project.
- README is accurate, and the final report to the user lists what was verified and what was not (in particular any visual run of the Electron window).

## Non-goals for this version

Interactive rebase, line-level discard, in-app PR/MR creation (these three are planned in Phases 27, 28 and 31), a full-file three-way editor, `rerere`, external merge tools, submodule conflicts, in-app PR/MR review, OAuth login (tokens only), SQLite cache, silent auto-update (an update notice is Phase 25), more than two split panes, drag-and-drop between projects, cloning all repos of a project at once.
