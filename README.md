<div align="center">

<img src="build/icons/sun.png" alt="GitDeck" width="128" height="128" />

# GitDeck

A desktop Git client for GitHub, GitLab.com and self-hosted GitLab.

[Features](#features) · [Install](#install) · [Accounts](#connecting-an-account) · [Develop](#getting-started) · [Docs](#docs)

</div>

<br />

Browse every repository you can reach, read its commit graph, group repositories from different hosts into Projects, and put two repositories side by side. Built with Electron, React and TypeScript.

## Features

|              |                                                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Home**     | Account switcher and a profile: avatar, bio, a contribution heatmap, recent repos and activity, and About counts and orgs.                                              |
| **Connect**  | GitHub.com, GitHub Enterprise, GitLab.com and self-hosted GitLab, any number of accounts. Open any local folder, clone over HTTPS or SSH, or link an existing clone.    |
| **Read**     | Lane graph of the whole history (500 commits per page, virtualised), repository overview, file history and blame, pull and merge requests with CI status.               |
| **Change**   | Stage by file, hunk or line. Commit, branches, push and pull, stash, cherry-pick, merge, tags, revert, reset, remotes, worktrees, rebase (also interactive) and bisect. |
| **Resolve**  | Side-by-side conflict view, resolved region by region.                                                                                                                  |
| **Organise** | Projects in the toolbar (named groups of repositories from any host), Split View (two repositories at once), a command palette, hide branches and tags per repository.  |
| **Extras**   | Optional AI commit messages, an integrated terminal, PR/MR notifications, four themes, five accents each.                                                               |

<details>
<summary>More detail</summary>

- **Home.** Shown when no repository is selected, and at startup when no tabs are restored. The **Profile** button in the toolbar (a person icon, right after Preferences) opens it without closing tabs. Clicking it again goes back to the view you had before. One account at a time, picked in the switcher. The page has a header (avatar, name, handle, bio). The last profile saved on this machine shows first, with a small spinner after the name while the fresh one loads. A failed refresh keeps the saved profile and a banner offers Retry. Removing an account clears its saved profile. A Contributions card holds the heatmap, with active days, busiest day and current streak beside it. Then two columns: Recent or Pinned repositories and Recent activity on the left, and About (counts, followers, following) and Organizations on the right (320px). Organizations shows 10, then **Show all**. Each repository tile has a repo icon and its last update time. Each activity row has an action icon, the repository and, when there is one, a muted second line with the title: a pull request, merge request or issue title, or the newest pushed commit message. An **eye button** at the end of the profile header hides repository names: the names in repository tiles and in Recent activity show as `******`. The choice is remembered across restarts and shared by all accounts. Descriptions, commit messages, titles and the sidebar still show names. Heatmap cells are 11 to 18 px and grow to fill a wide card. One column when the pane is narrow. The GitHub heatmap is the contribution calendar (GraphQL). On GitLab, the heatmap is counted from the account's events, with month labels and a hover tooltip on each day. GitLab activity names a repository from the recent project list, and looks up the other projects of the latest 10 events by id. The **Committed `<year>`** button in the profile header opens a card of the account's commits since 1 January, titled with the range (01/01 - current): the total, a heatmap of the year, longest streak with its dates (DD/MM), average streak, busiest day, busiest month with its commit count, and up to three languages (as logos where there is one, else the name). A self-hosted account adds a **Self-hosted** badge after the username. The card names no repositories and is always dark with the orange accent. A download icon beside the dialog's close button, **Save as image**, saves it as a PNG. On GitLab its figures are estimated from push events; neither the card nor the dialog says so. On GitHub, a note says when some private contributions are not included, and when streaks, the busiest day and the busiest month cover only the 100 most active repositories per quarter.
- **Repository overview.** A dashboard: header with visibility, default branch and topics; a 12-month commit heatmap with commits, active days, busiest day and current streak; the rendered README; an About panel with licence, dates, size and latest tags; languages; and the top 5 contributors. Counts come from the linked clone when there is one, else from the host. Saved data shows first and refreshes in the background. If a refresh fails, the saved data stays and a banner offers Retry.
- **Local clones.** Fetch, open the folder, and read local branch, ahead/behind and working tree state. A local repository has an Overview too: its README, the 12-month commit heatmap and the latest tags, all read from the clone. It has no languages or contributors, and licence, created and size show "—". On a linked remote repository, **Unlink folder** is a red icon in the dock, behind a divider. It asks for confirmation first, and nothing on disk is deleted.
- **Sync button.** In the repository's floating dock, one button runs the next step for the current branch, and its label says which: `Pull ↓3` when the branch is behind its upstream (fast-forward only), else `Push ↑2` when it is ahead, `Publish` when the branch has no upstream yet (it pushes and sets the upstream), else `Fetch`. The `⋯` next to it opens a menu with Pull (fast-forward only), Pull and merge, Push, Fetch and Force push (with lease). In a narrow pane, a pull or push with a count shows only its arrow and number.
- **Commit graph.** Each row is tinted in its lane's colour behind the graph column. Ref pills take their lane's colour and connect to the commit's node. The node shows the author's avatar: the host's photo when the host sends one for that email (the connected account's photo for the repository's `user.email`), else a pattern made from the email, the same each time. Authors are matched by exact email only. The author column is gone, the graph column is wider by default (it narrows to its lanes when the row is short of room, unless you drag it; with the details panel open, the date column then hides too), and lanes are wider with rounded edges. Each time the graph is shown (a repository opened or switched to, or the Graph tab returned to), skeleton rows cover it for 0.5 s, and longer if the first rows are still loading. The list has one row of empty room after the last commit, so the last commit can be scrolled above the floating dock. When the checked-out branch changes (a checkout from GitDeck, a terminal or another tool), the graph selects HEAD and scrolls just far enough to show it, so the detail panel opens. A first load, a repository switch in a pane and a commit on the same branch do nothing.
- **Commit range.** Shift+click a commit, or hold Shift and press Up or Down, to select a range. Cmd or Ctrl+click adds or removes one commit, so the selection can have gaps. Two or more commits open a panel with the list, the files they change and a **Cherry pick N commits** button. The button applies them oldest first. It is off when some of them are already on HEAD, and its hover text says so. Files are listed by **Path** or **Tree**, with counts of added (A), modified (M), deleted (D) and renamed (R) files. Clicking a file opens its diff over the whole range, from before the oldest commit to the newest. When the commits were picked with Cmd or Ctrl+click, it shows each picked commit's own changes instead, oldest first. Right-click a picked commit for the same **Cherry pick N commits** entry; right-clicking a commit outside the picks replaces them. Drag the divider between the list and the files, or focus it and press Up or Down (20 px a step). Its height is remembered.
- **History operations.** Tags (create, annotate, push, delete here or on the remote), cherry-pick (a merge commit is picked against its first parent), revert, reset (soft, mixed or hard, with a confirm for hard), remotes (add, rename, remove; the remote pull and push use for the current branch is marked **in use**, and an add that repeats an existing URL shows a warning; with two or more remotes, a check button, or **Use for pull and push** in a sidebar remote's right-click menu, switches pull and push to that remote: the current branch follows it, and the choice is kept in the folder's git config as `gitdeck.remote` for branches with no upstream), rebase onto a branch or commit, and interactive rebase from a graph row (reorder, reword, squash, fixup, drop). Revert and rebase reuse the conflict banner, and a rebase can skip the commit it stopped on. The Tags dialog reads the remote's tags with `git ls-remote --tags` when it opens and after each action. A tag pushed as it is here shows a cloud mark; a tag that differs from the remote shows an alert mark; a tag only on the remote is listed too. All, Local (not pushed) and Remote tabs show a count each. The create form has a name, a message box and a **Push to remote** switch (remembered across the app, off and disabled with no remote) beside one **Create tag** button. URLs never carry a token. While a tag is created, pushed or deleted, the Create tag button or that tag's row shows a spinner. Pull and push pick their remote in this order: the branch's upstream remote, the folder's default, `origin`, then the only remote.
- **Merge.** From a branch's menu: fast-forward, a merge commit (`--no-ff`), or squash. A squash makes one commit with no message dialog. A squash that conflicts is undone and reported, not resolved in the app.
- **Conflicts.** A file with conflict regions opens in a full-window view. A is ours and B is theirs, each the whole file with syntax colours, and the two panes scroll together. A checkbox per conflict takes a side (A only, B only, or both, A then B). A checkbox in each pane's header takes that side for every conflict. The Output pane below shows the file as it will be saved, each line marked with its origin: A, B, C (common ancestor), E (edited) or `!` (unresolved). The bar has previous and next conflict (Alt+Up and Alt+Down), Use the ancestor, Edit and Undo; Undo all is in the footer. A whole-file conflict, such as a file deleted on one side, keeps the small dialog.
- **Branch picker.** A click or Enter on a branch checks it out. The picker groups the current branch, Recent (up to 5, from the reflog), Local, and Remote (origin) with only the remote branches that have no local copy. Each row has a `⋯` that opens its actions (merge, delete, copy) after a short hover, on click, or with the Right arrow.
- **Changes panel.** The staged and unstaged lists with the commit box. Cmd or Ctrl+click adds or removes one file from the selection, and Shift+click selects a range, within one list. A plain click still opens the diff. Right-click acts on the selected files, or on the file alone when it is not selected: **Stash file** (or **Stash N files**), and in Changes only, **Discard changes** (it asks first). Stash is off while any file is in conflict, and a conflicted file has no menu. A stash of chosen files includes new files, takes staged and unstaged changes together, and leaves other staged files staged. The `// WIP` row in the graph has its own menu: **Stage all changes** (off during conflicts), **Unstage all changes**, **Stash all changes** (off during conflicts or an unfinished merge, rebase or other operation) and **Discard unstaged changes** (it asks first, and keeps staged changes).
- **Diff view.** Opens from a file in a commit or in the Changes panel, in a near-full-window dialog. One header shows the path, the short hash (for a commit), the added and removed line totals, a Unified or Split layout toggle (the choice is remembered), Previous and Next file for a commit, History and close. Unified has a line-number gutter that stays in place when the diff scrolls sideways. Split shows removed lines on the left and added lines on the right. Line checkboxes are in Unified only; hunk Stage and Unstage work in both.
- **Worktrees.** The Worktrees dialog opens from the gear button beside Worktrees in the sidebar's details panel. It adds (on a new or existing branch, in a folder you pick), opens, locks, unlocks, removes and prunes worktrees. A worktree with changes is refused unless you confirm a forced remove. Worktrees nest under their repository in the sidebar, and each opens in its own tab.
- **Bisect.** Start from a graph row. A banner shows the commit under test with Good, Bad, Skip and Abort, then the result.
- **Pull and merge requests, CI.** A tab with state, author, reviewers, labels and checks, plus a status dot beside the branch in the graph. "Create PR/MR" opens the host's compare page.
- **Notifications.** Off by default. In Edit project, pick the events to watch: new, merged, closed, reviewer requested, checks failed. GitDeck checks the project's hosted repositories every 2 minutes while it is open (no webhooks, nothing leaves your machine but the usual API reads). Clicking a notification opens the PR/MR tab. Settings > Notifications turns them all off and sends a test notification. The bell in the top bar shows the unread count and up to 100 recent notifications. A row shows the repository, the event text (up to two lines), an event icon (items saved before this existed show a repo icon) and an unread dot; read rows are muted. **Mark all read** and **Clear all** are icon buttons on the heading row. Clear all empties the list and shows a 6-second Undo notice. Undo is kept in memory, so it is lost when GitDeck quits, and it brings back only the last Clear all. An empty list says "You're all caught up".
- **Accounts.** Removing an account keeps its projects and folder links. Adding the same account again (same host and username) brings them back. The id is a hash of the host and username, so a new id on the host is a different account. **Edit account** in Settings, Integrations (the pencil button) changes a connected account's label, token and self-signed certificate setting, and keeps its place in the list. A blank label shows the host name. The type, base URL and username cannot be changed, because they make up the id. A new token must belong to the same username (case ignored). **Test connection** in the same panel checks the host with the typed token (or the saved token when the field is empty) and the self-signed setting, then shows "Connected as" and the username. It refuses another user's token and saves nothing. Save checks the host with the new token or setting first, and saves nothing if the check fails. **Create token** opens the host's token page and lists the scopes needed. Settings, Integrations lists only connected accounts. Each account row there has a reload button that re-fetches that account's repositories. It shows a busy state while loading, and `Could not reload: …` under the row when the fetch fails. Host filter chips (All, GitHub, GitLab, each with a count) appear when both hosts are connected. An account on a host other than github.com or gitlab.com has a **Self-hosted** badge. **Add account** opens the add form in a dialog, and an empty list says no accounts are connected yet.
- **Project form.** New and Edit project have General and Repositories tabs; Repositories shows how many are selected. Edit project adds Notifications. The Repositories tab has a chip per account, with its host logo, to filter the list, and a search that also matches the account name or host. A reload icon beside the "N selected" count re-fetches the repository lists: every host when the All chip is chosen, or only the chosen host. The Local group is never reloaded.
- **Project icon.** A project's icon is a built-in glyph, one emoji, or an image. **Upload image…** takes a PNG, JPEG, WebP or GIF file. Or paste an image URL and press **Fetch** (http or https only). GitDeck crops the image to a square and stores it with the project as a PNG of 96 px (48 or 64 px when 96 px is too large), so the project keeps working without the file or the URL. SVG is refused. **Remove** goes back to the default icon.
- **AI commit messages.** Off by default. A sparkles button fills the message field from the staged diff using the Claude Code, Codex or OpenCode CLI, or OpenAI, Gemini or any OpenAI-compatible server with a key kept in the OS keychain. It never commits.
- **Terminal.** A shell per pane, opened with the Terminal button or Ctrl+\`, in the repository's folder. The Terminal, Open folder and Open on host buttons sit at the end of the floating dock on every repository tab, after a divider. Terminal and Open folder need a linked folder. Open on host shows for any repository that is not local, linked or not.
- **Command palette.** `Mod+Shift+P` jumps to repositories, branches and tags and runs actions such as fetch, pull and theme switch.
- **Split View.** Each pane keeps its own tab, graph and scroll position, with a draggable divider. The pane you are not using dims to 70% opacity with a short fade, so the active pane stands out. A repository pane's **Close pane** button sits at the right end of its floating dock, after a divider.
- **Scopes.** Switching between All repositories and a project saves what was on screen for the scope you leave: both panes' repositories and tabs, Split View with its orientation and divider, and whether the overview or Home was showing. Coming back restores it. A scope opened for the first time starts with nothing open. A repository that is no longer in the scope leaves its pane empty. The saved views stay on this machine, for the 50 most recent scopes.
- **Project pills.** The toolbar shows **All**, then one pill per project in the saved order, with a divider between pills. Click a pill to switch scope. Drag a pill to reorder it, or right-click it (or press Shift+F10) for **Edit project…**, **Move left** and **Move right**. The new order is saved. When the pills do not fit, the row scrolls sideways with faded edges, the mouse wheel scrolls it, and the selected pill scrolls into view. The row is hidden when there are no projects. The scope dropdown stays, for **New project…** and **Manage projects…**.
- **Sidebar.** The collapse button beside the filter, or `Mod+B` (not in the terminal), folds the sidebar to a 56 px rail. The rail shows each host as its logo and each repository as an initial tile, with no labels, filter or Unavailable group. Its top button expands the sidebar, and its bottom **+** opens the same Add menu as the footer. Clicking a host logo opens or closes its group. A host that failed to load keeps its retry button. Each remote host row (GitHub or GitLab) has a reload icon, shown on hover or keyboard focus, that re-fetches that account's repository list. The local row has none. The footer holds **Add** at the left and **Refresh all** at the right, and its tooltip shows when the lists were last updated. A selected tile is filled, with no outline. The width eases when it collapses or expands. Below the repository list, a **details panel** shows the open repository's **Remotes**, **Tags**, **Worktrees** and **Stashes**, each with a count and a gear button that opens its dialog. The panel shows only when the open repository has a linked folder. Clicking a tag shows its commit in the graph, a remote or stash row opens its dialog, and a worktree row opens that worktree. Right-click a row for its menu: a tag (show in graph, push, copy name, delete, delete from remote), a remote (copy URL, rename, remove), a stash (apply, pop, copy message, drop) or a worktree (open, lock or unlock, copy path, remove). When the open repository has hidden branches or tags, a **Hidden** section follows Stashes and opens and closes like the others. Each row has an icon for its kind (a monitor for a local branch, a cloud for a remote branch, a tag for a tag) and an eye button that unhides it. A click on the row unhides it too. The section's header eye button shows hidden refs in the graph, or leaves them out again. In Split View the panel has one block per pane, headed by the pane number, the repository name and the branch. The divider between the list and the panel moves by drag, by the arrow keys (5 points at a time), or with Home or Enter. Double-click resets it to 70/30. The split is remembered across restarts.
- **Panel sizes.** Three panels resize by drag. The sidebar is 240 to 480 px wide (default 300). Dragging does not fold it into the rail; `Mod+B` or the collapse button does that. The right-hand panel (commit details, a commit range or Changes) is 280 to 640 px wide (default 360), and the graph keeps at least 360 px. Under the graph, in Split View or in a pane narrower than 760 px, the panel is 160 px to 70% of the pane's height (default 40%). Each edge has a handle: drag it, or focus it and press an arrow key (16 px a step). Double-click, Home or Enter resets it. The line shows on hover or focus. Sizes are remembered across restarts and shared by every repository and both Split View panes. A wider sidebar leaves less room, so the right-hand panel can move under the graph and Split View panes can stack.
- **Appearance.** Four themes: System, Light, Dark and Warm (sand tones). System follows the OS and picks Light or Dark. Five accent colours, and each theme keeps its own (blue by default in Light and Dark, orange in Warm). A choice of font. Accounts are connected in Settings too. The app icon picker has six built-in icons, with Sun as the default. The choice sets the Dock and window icon and is kept between launches.
- **Motion.** The project overview or Home eases in when it opens, and a sidebar chevron turns when its group opens. In a repository, a tab slides in from its side of the dock (left or right by the dock's order, with no fade), the dock's width animates, and its highlight glides to the open tab. The Graph slides in the same way without fading, so it does not blink. Opening a repository or switching to one does not animate. Nothing animates at app start except the Committed button's chart bars, which grow when the button appears and again on hover or focus. There are no exit animations, and virtualised rows do not animate, except the rail rows of a group that was just opened. Reduced motion turns all of it off.

</details>

## Install

Download the dmg for your Mac (`arm64` for Apple silicon, the plain one for Intel) from [Releases](https://github.com/nitipon-apaisri/git-deck/releases) and drag GitDeck to Applications.

The build is ad-hoc signed but not notarised (there is no Developer ID), so macOS blocks the first launch with "Apple could not verify GitDeck is free of malware". Once per downloaded build:

1. Click **Done** (not Move to Trash).
2. Open System Settings, Privacy & Security.
3. Click **Open Anyway** next to the GitDeck notice.

Or run `xattr -dr com.apple.quarantine /Applications/GitDeck.app` and open the app again. On macOS 15 and later, right-click, Open no longer bypasses the prompt. A build with no signature at all shows "GitDeck is damaged" on Apple silicon; the `xattr` command clears that too.

GitDeck does not update itself. Settings, About, Check for updates asks GitHub for the latest release and links to its page. Nothing is checked at launch. To update, download the new dmg and replace GitDeck in Applications. Silent auto-update needs a Developer ID signature and notarisation, which are not set up.

## Connecting an account

Open **Settings**, **Integrations**, press **Add account**, pick a host, paste a token, press **Test connection**, then **Add account**. GitDeck only ever sends the token to that host.

| Host   | Token                                                                                                                                                                                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub | A classic token with the `repo`, `read:org` and `workflow` scopes, or a fine-grained token with read access to **Metadata** and **Contents** (read and write **Contents** to push). Pushing a change to `.github/workflows` needs `workflow`, or read and write **Workflows** on a fine-grained token. |
| GitLab | A personal access token with the `api` and `read_repository` scopes (`api` is what creates merge requests; `read_api` still reads; add `write_repository` to push).                                                                                                                                    |

Cloning a private repository over HTTPS uses the same token. For SSH, GitDeck uses whatever your own `ssh` setup already does.

**Self-hosted hosts**

- Choose **GitLab self-hosted** or **GitHub Enterprise** and type the base URL, for example `https://git.example.com`. A path prefix such as `https://example.com/gitlab` works. A missing `https://` is added.
- Internal certificate authorities work without any setting, because GitDeck uses the operating system's certificate store.
- A host with a self-signed certificate needs **Allow self-signed certificate for this host**. It is per host, never global, and it also applies to the `git` commands for that host.

## Getting started

Needs Node.js 22.12 or newer, [pnpm](https://pnpm.io) (other package managers are not supported), and `git` on your `PATH`. For tokens to be stored you need an OS keychain that Electron can use (macOS Keychain, Windows DPAPI, or a Linux secret service); see [Security model](#security-model).

```sh
pnpm install
pnpm dev        # run the app with hot reload
pnpm build      # production build into out/
pnpm test       # unit and integration tests (node:test through tsx)
pnpm typecheck  # TypeScript, main and renderer
pnpm lint       # ESLint
```

`pnpm format` runs Prettier. A pre-commit hook runs lint-staged and a secret scan (gitleaks). Build an installer with `pnpm package` (output in `dist/`).

<details>
<summary>Notifications under <code>pnpm dev</code> on macOS</summary>

The Electron that pnpm installs is only linker-signed, so macOS never lists it in System Settings > Notifications and refuses its notifications (`UNErrorDomain error 1`). Sign it once: `codesign --force --deep --sign - node_modules/electron/dist/Electron.app`, restart `pnpm dev`, click **Send a test notification** in Settings > Notifications and allow it when macOS asks. Reinstalling Electron undoes this. The packaged app is signed by electron-builder and does not need it.

</details>

## Keyboard shortcuts

`Mod` is Ctrl on Windows and Linux, Cmd on macOS. `Mod+K` is ignored while a dialog is open, so it never steals a keystroke from a form.

<details>
<summary>All shortcuts</summary>

| Shortcut                  | What it does                                                       |
| ------------------------- | ------------------------------------------------------------------ |
| `Mod+K`                   | Focus the sidebar filter. Opens the sidebar first if it is closed. |
| `Mod+B`                   | Collapse the sidebar to icons, or expand it. Not in the terminal.  |
| `Esc` in the filter       | Clear the filter. A second press leaves the field.                 |
| `Mod+Alt+S`               | Turn Split View on or off.                                         |
| `Mod+1`, `Mod+2`          | Focus pane 1 or pane 2 (Split View).                               |
| `Up`, `Down`              | In the graph: select the previous or next commit.                  |
| `Shift+Up`, `Shift+Down`  | In the graph: extend the commit selection by one row.              |
| `Mod+click` a commit      | In the graph: add or remove that commit from the selection.        |
| `PageUp`, `PageDown`      | In the graph: move by a page of commits.                           |
| `Home`, `End`             | In the graph: first or last loaded commit.                         |
| `Esc` in the graph        | Close the commit details.                                          |
| Arrow keys on the divider | Move the Split View divider by 2%. Double-click it to centre it.   |
| Arrow keys in a menu      | Move between items. `Enter` or `Space` chooses, `Esc` closes.      |
| `Esc` in a dialog         | Close the dialog.                                                  |

</details>

## Projects

A project is a named group of repositories from any host or account, with its own icon and colour.

1. Open the scope switcher at the left of the toolbar and choose **New project…**, or right-click a repository (or use its `…` button) and choose **New project…**.
2. Give it a name (1 to 60 characters, unique ignoring case), an icon (built in, one emoji, or an image) and a colour, and tick the repositories.
3. Choose the project in the scope switcher, or click its pill in the toolbar. The sidebar then shows only its repositories, still grouped by host and namespace. Repositories that no loaded list has any more (access lost, account removed) wait in an **Unavailable** group with a remove button.
4. **Project overview** shows totals, a sortable table and "Fetch all linked". Commits and open requests are sums over the repositories that reported a value. Contributors are merged across the top 25 of each repository and are approximate (`~`). A **Partial** badge means some counts are missing.

Deleting a project never touches the repositories or your local clones. Removing an account keeps its repositories in your projects; they come back when you add the same account again.

## Architecture

```
src/main       Electron main process. Owns every side effect: window, IPC, store, http, tls, git, providers.
src/preload    contextBridge: exposes window.api, nothing else.
src/renderer   React UI. Talks to main only through window.api.
src/shared     Domain types, the IPC contract and pure code (graph layout, project helpers). No electron import.
tests          node:test through tsx.
docs           Design system, UI boards, DECISIONS.md.
```

<details>
<summary>How it fits together</summary>

- **Main** holds the accounts, the encrypted tokens, the caches and the project list in the user data folder (`config.json`, `cache.json`, written atomically). Providers (`GitHubProvider`, `GitLabProvider`) turn an account and a token into repositories and summaries. `git.ts` runs `git` and parses its output.
- **The renderer sends keys, not locations.** It names a repository by its key (`accountId:remoteId`) and a project by its id. Main looks the repository up in its own cache, and only runs git in folders that are linked to a repository. It can pass two URLs: a web link to open in your browser, and an image URL for a project icon (`projects.fetchIcon`). Main refuses anything but `http` and `https` for both, sends no headers or tokens with the image request, caps it at 2 MB, and keeps it only if its bytes are a PNG, JPEG, WebP or GIF.
- **Pure code is kept apart from Electron.** Anything that does not need Electron does not import it, so it runs under `tsx` in plain tests. The renderer's logic (graph paging, split state, project rows, sorting) is in `renderer/src/lib` as pure functions; React hooks are in `renderer/src/state`.
- **The graph** is laid out by a stateful lane-assignment class (`src/shared/graph-layout.ts`) that accepts pages as they load. Rows are SVG, drawn only for the visible range.
- **Panes are independent.** There is no global "current repository". Each pane owns its tab, summary, graph and scroll, so two can sit side by side.
- **Styling** is shadcn/ui components on Tailwind CSS. Colours come from the tokens in `docs/design-system/tokens.css` (copied to `src/renderer/src/tokens.css`), used as `var(--…)`, and `shadcn.css` maps the shadcn names onto them. No hex values in components. The theme is a `data-theme` attribute on `<html>`.
- The only runtime dependencies are `react`, `react-dom` and `node-pty` (the one native module, for the integrated terminal). Fonts, UI libraries and build tools are dev dependencies.

</details>

## Security model

- **Tokens are encrypted** with Electron `safeStorage` (the OS keychain) before they touch disk, and are decrypted only in the main process to make a request. If secure storage is unavailable, GitDeck refuses to store a token. On Linux, the plaintext `basic_text` fallback counts as unavailable.
- **A token never leaves its host.** It goes in a request header to that account's own host. It is never put in a URL, a log line, an error message, `.git/config` or the arguments of a process.
- **Git gets its credentials from the environment.** For clone and fetch, GitDeck sets a one-off `GIT_CONFIG_*` variable that adds an `Authorization` header for that single origin. Nothing is written to the repository's config, and other hosts get nothing.

<details>
<summary>More</summary>

- **IPC is a narrow, validated surface.** `window.api` offers fixed functions. Main validates every argument at runtime, and errors go back as plain messages with no stack.
- **The window is locked down.** `contextIsolation` on, `nodeIntegration` off, the renderer sandboxed, a Content Security Policy that forbids inline scripts, and navigation limited to the app itself. Links to web pages open in your browser, and only `http` and `https` ones.
- **TLS is checked by default.** The self-signed option is stored per host and applies to nothing else.
- **A pre-commit secret scan** (gitleaks) runs on every commit.

</details>

## Known limits and roadmap

- Developed and checked on macOS, against mock GitHub Enterprise and GitLab servers, and used against a real self-hosted GitLab instance. Not run against github.com or gitlab.com, or on Windows or Linux.
- A repository's summary can take a moment on a large repository: counts come from several API calls, and a host that rate-limits you may return partial counts. Partial totals are marked as such.
- Only the first 25 contributors of each repository are read, so contributor totals are approximate.
- A removed account's repositories stay in its projects and show under **Unavailable** until the account is added again or the repository is removed from the project.
- If the username of an account changes on the host, adding it again creates a new id, so its projects and folder links are not restored. Edit account refuses a token for another username, so it cannot fix this.
- Edit account and its Test connection button (Settings, Integrations) were not checked in a running window. The host filter chips, the Self-hosted badge and the Add account dialog were not checked in a running window either.
- The GitHub token hint in Settings, Integrations and the pre-filled Create token link now include `workflow`. Neither was checked in a running window. A GitHub token made from the earlier link lacks `workflow`, so GitHub refuses a push that changes a `.github/workflows` file. Add the scope to that token on GitHub (the token stays the same), or save a new one through Edit account. GitDeck does not warn about it before the push.
- The reload buttons (the sidebar host rows, Settings, Integrations and the project form's Repositories tab) were not checked in a running window.
- The Home profile changes and the toolbar Profile button were not checked in a running window: the Contributions stats and heatmap cell size, Organizations with Show all, the repo icons, the activity icons and title lines, and the saved profile with its spinner and Retry banner.
- The Committed card was seen in a running window with a GitLab account. Its title range, streak dates (DD/MM), busiest month count and Self-hosted badge, Save as image (now the download icon beside close), a saved PNG, GitHub accounts and the light and warm themes were not checked there.
- The hide-names eye button (names shown as `******` in repository tiles and Recent activity, remembered across restarts) and the Committed button's chart bar animation (on appear, hover and focus) were not checked in a running window.
- The Committed figures on GitLab are estimates from push events, not a commit count. On GitHub they can leave out private contributions, and streaks and the busiest day cover only the 100 most active repositories per quarter.
- The notification bell (the heading row, Clear all with its Undo notice, the row icons and unread dots) was not checked in a running window. Undo is kept in memory, so it is lost when GitDeck quits.
- On GitLab, a repository name in Recent activity stays blank when its project lookup fails.
- The project icon image (upload, URL fetch, the square crop and Remove) was not checked in a running window. A URL is fetched once and the copy is kept, so a later change on the host does not reach the project. Animated GIFs keep only their first frame.
- The Light, Dark and Warm themes and the per-theme accent defaults were not checked in a running window.
- The entrance motion (project overview and Home, sidebar chevron) was not checked in a running window. The tab dock (every tab as an icon, its gliding highlight and the page slide by dock order) was not checked in a running window either, and neither were two parts of the no-blink fix (no animation on a repository, an open graph panel staying still). The rows kept on a reload were. The skeleton on each show of the graph, which replaced the spinner, was not checked in a running window: the user saw a screenshot of an earlier skeleton only. There are no exit animations, and virtualised rows (the graph and sidebar lists) do not animate, except the rail rows of a group that was just opened.
- The collapsed sidebar (the rail, its expand and add buttons, `Mod+B`, the footer buttons and the eased width) was not checked in a running window.
- The panel resize handles (the sidebar edge, the right-hand panel and the panel under the graph) were not checked in a running window: drag feel, when the line shows, double-click reset, and the layout when the sidebar is widened (the panel moves under the graph, or Split View stacks).
- The Home and Project overview side columns are not resizable.
- The graph's jump to HEAD when the checked-out branch changes was not checked in a running window. A checkout from one detached commit to another is not seen as a switch. After a reload the graph keeps its old rows until the first new page arrives, so the jump can use the old row order, and a new WIP row or a reorder could leave the commit one row off the edge.
- The graph's end room (one row after the last commit, so the last commit clears the dock) was not checked in a running window. Keys that move the selection (Up, Down, PageUp, PageDown, Home and End) reveal the selected row one row above the bottom. The room is a fixed row height, so a narrow Split View pane with wrapped dock actions may still cover the last commit.
- The diff dialog's layout and its Split view were checked by the user in a running window, from a screenshot, and reviewed against the design system from the code only.
- Line staging checkboxes appear in the Unified view only. Split view stages whole hunks.
- The Changes panel's file multi-select, its file right-click menu and the `// WIP` row's right-click menu were not checked in a running window. The Changes panel's own **Stage all** still works during conflicts, unlike the `// WIP` row's **Stage all**, and the stash dialog still works during a merge.
- The branch picker (checkout on click, Recent, the hover `⋯`) was not checked in a running window. There is no stash-and-switch prompt for a dirty tree (see `docs/DECISIONS.md`).
- The Tags dialog's remote marks, its All, Local and Remote tabs and the Push to remote switch were not checked in a running window. The remote read needs network access to the tag remote and gives up after 20 seconds. Without it the dialog shows "Couldn't reach the remote" with a Retry, and no marks. It was not checked against a live remote.
- The **in use** mark, check button and sidebar menu entry for remotes were not checked in a running window. The host link (Open on host) still matches any remote, not the chosen one.
- Split View has two panes at most.
- The Close pane button in the Split View dock, and the header row that now shows only for an archived or fork repository or a description, were not checked in a running window.
- Restoring a scope's saved view (repositories, tabs, Split View and overview) was not checked in a running window.
- The toolbar project pills were run and looked good, but these were not checked one by one in a running window: the edge fades, the mouse wheel scroll, the selected pill scrolling into view, drag to reorder (including past the visible edge), the right-click and Shift+F10 menu, window drag from empty toolbar space, and both themes.
- A squash merge that conflicts is undone and reported. Merge normally to resolve it; the in-app conflict editor does not cover squashes.
- Cherry-picking a merge commit uses its first parent (`git cherry-pick -m 1`). There is no parent choice, and reverting a merge is still refused.
- The app icon changes the Dock and window icon only while GitDeck runs. The Finder and `.app` icon is always the default, Sun (`build/icon.icns`). Windows and Linux are not packaged, so the icon is not checked there.
- The graph shows the history that `git log` reports for the linked folder. Detached HEAD and graphs with more than about ten lanes at once were not checked.
- The diff of commits picked with Cmd or Ctrl+click does not label which commit each hunk comes from. A single commit cannot be added or removed with the keyboard.
- Cmd+click commit picks were checked in a running window on macOS, on a throwaway repo. Ctrl+click, Split View and narrow panes with commit picks were not checked in a running window.
- A commit range that spans two branches can show changes from unselected commits in between. Its diff runs from before the oldest selected commit to the newest, so it includes the commits that lie between them.
- A commit range that spans parallel branches can show an empty diff for a file that changed only on a side branch. Its diff runs from the parent of the oldest selected commit to the newest. Not checked in a running window.
- Worktrees were tested against temporary repositories. The Worktrees dialog and the nested sidebar rows were not run in a window. Moving a worktree is not supported.
- The sidebar details panel (its sections, row clicks, the resize divider and the right-click menus) was not checked in a running window.
- The Hidden section of the details panel (its kind icons, the row eye buttons and the header eye that shows hidden refs in the graph) was not checked in a running window.
- A tag's **Push to remote** and **Delete from remote** menu entries show for every tag when the repository has a remote, not only for tags the remote has. The main process reports a missing tag as an error.
- Removing a worktree with changes from its right-click menu fails with an error. Use **Remove anyway** in the Worktrees dialog.
- The GitLab heatmap is an estimate counted from events. It reads the last 12 months in 31-day windows, each capped at 1000 events, so a window busier than that is undercounted.
- The Overview README is rendered as Markdown. Raw HTML in a README (badges, centred logos) is not shown, and relative images show a placeholder.
- Overview commit counts from the host (no linked clone) read at most 1,000 commits on GitLab, and the card says so.
- On GitHub, contributors come with no email. Other authors' photos show only for GitHub noreply addresses, and everyone else gets the generated pattern.
- Local commit counts use the checked-out branch (HEAD). GitHub's stats use the default branch, so the two can differ.
- GitHub may still be computing commit stats on first open. The card shows a loading state and a Try again button.
- The conflict view picks per conflict, not per line. Output is not a free editor: Edit opens a text box above it. There is no AI resolve and no external merge tool.
- In the conflict view, line numbers do not stay put when the panes scroll sideways. The Diff view has no syntax colours.
- Not notarised (no Apple Developer ID), so macOS asks to confirm the first launch. See Install.
- The x64 build is cross-built on an arm64 Mac and has not been run on an Intel Mac.
- The update check is manual only (Settings, About, Check for updates).

Not planned for this version: a full-file three-way editor, OAuth sign-in (tokens only), a SQLite cache, silent auto-update, signing and notarisation, more than two panes, drag-and-drop between projects, and cloning every repository of a project at once.

## Docs

- [`PLAN.md`](PLAN.md): the build brief. [`docs/DECISIONS.md`](docs/DECISIONS.md): each call the brief left open.
- [`docs/RELEASING.md`](docs/RELEASING.md): branches, the `/stage`, `/release` and `/hotfix` commands, and release gotchas.
- [`docs/design-system/`](docs/design-system/) and [`docs/ui-boards/`](docs/ui-boards/): the visual source of truth.

`main` is released code only, `develop` is where features and fixes land, and `stage` holds the release candidate. Branch from `develop` and merge with `--no-ff`. A `vX.Y.Z-rc.N` tag on `stage` is a candidate, published as a GitHub pre-release to test; `vX.Y.Z` on `main` is the release. Both are built and published from a Mac; `.github/workflows/release.yml` is a manual backup.

## Built with Claude Code

GitDeck was written with Claude Code. Token use for this repository, read from Claude Code transcripts on 1 machine on 2026-12-30 (126 sessions and 124 subagent runs since 2026-11-05):

| Tokens      |   Amount |
| ----------- | -------: |
| Output      |    4.54M |
| Fresh input |    15.0K |
| Cache write |   21.19M |
| Cache read  |     717M |
| **Total**   | **743M** |

Most of the total is cache reads, which are billed at a much lower rate, so the total is not a measure of cost. This is a snapshot, refreshed on each README sync.

## Progress

**47 of 47 phases done.** Tick a phase here when its PLAN.md checkboxes are done and its branch is merged.

<details>
<summary>Phase checklist</summary>

- [x] Phase 1: Scaffold
- [x] Phase 2: Core services (no UI yet)
- [x] Phase 3: Providers
- [x] Phase 4: IPC and main wiring
- [x] Phase 5: Renderer: shell, accounts, sidebar
- [x] Phase 6: Renderer: repo view, overview, info
- [x] Phase 7: Commit graph
- [x] Phase 8: Split View (two repos at once)
- [x] Phase 9: Projects
- [x] Phase 10: Polish and docs
- [x] Phase 11: Changes, diff, stage, commit
- [x] Phase 12: Branches, checkout, push and pull
- [x] Phase 13: Stash, cherry-pick, merge
- [x] Phase 14a: Tags, revert, reset, remotes
- [x] Phase 14b: Rebase and hunk staging
- [x] Phase 15a: Conflict data and whole-file resolution
- [x] Phase 15b: Conflict editor screen
- [x] Phase 16: Line-level staging
- [x] Phase 17: Leaner menus and Delete branch
- [x] Phase 18: AI commit messages (Claude Code CLI)
- [x] Phase 19: Integrated terminal
- [x] Phase 20: Sidebar virtualization
- [x] Phase 21: Command palette
- [x] Phase 22: Pull requests, merge requests and CI
- [x] Phase 23: File history and blame
- [x] Phase 24: Bisect
- [x] Phase 25: Packaging and update notice
- [x] Phase 26: Release workflow (develop, stage, main)
- [x] Phase 27: Line-level discard
- [x] Phase 28: Create pull request / merge request
- [x] Phase 29: More AI providers for commit messages
- [x] Phase 30: Change log detail
- [x] Phase 31: Interactive rebase
- [x] Phase 32: Project event notifications
- [x] Phase 33: Graph commit order (date order)
- [x] Phase 34: Branch badge and double-click checkout
- [x] Phase 35: Notification bell
- [x] Phase 36: Branch management
- [x] Phase 37: Easier notification setup
- [x] Phase 38: Git activity UI
- [x] Phase 39: Button activity and toasts
- [x] Phase 40: Repo header overflow menu
- [x] Phase 41: Hide branches and tags
- [x] Phase 42: Git worktrees
- [x] Phase 43: Home profile
- [x] Phase 44: Repo Overview dashboard
- [x] Phase 45: Default remote

</details>
