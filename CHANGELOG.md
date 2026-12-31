# Change log

What changed in each GitDeck release, newest first. The app shows this file in Settings > About. `docs/RELEASING.md` says how an entry is added: one `## X.Y.Z` heading per release, with the sections Fixes, Contents and Known limits.

## 0.8.0

### Fixes

- The GitHub token hint and the pre-filled Create token link ask for the `workflow` scope. Without it GitHub refuses a push that changes a file in `.github/workflows`.
- The About panel on a repository overview counts every tag of a local clone, not only the latest three.
- The graph column narrows to its lanes when the row is short of room, so the commit message and SHA stay on screen beside the details panel.
- The busiest weekday is shortened, so it no longer runs into the streak.

### Contents

- Cmd or Ctrl+click in the graph adds or removes one commit, so the selection can have gaps. Cherry-pick the picked commits from the panel or the right-click menu.
- A file opened from such a selection shows only the picked commits' own changes.
- While the details panel is open, the graph hides the date column when space is tight.
- Picker cards are filled, and the chosen one shows a check. The focus outline is grey in every theme and accent, and Settings opens without one.
- The graph header is in sentence case, the heaviest text weight is 600, and the accent swatches no longer grow on hover.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 Mac and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- An animated GIF used as a project icon keeps only its first frame, and SVG is refused.
- A GitHub token made from the earlier link lacks `workflow`: add the scope to it on GitHub, or save a new one through Edit account. GitDeck does not warn about it before the push. The new Create token link has not been checked in a running window.
- The diff of commits picked with Cmd or Ctrl+click does not label which commit each hunk comes from. A single commit cannot be added or removed with the keyboard.
- Cmd+click picks were checked in a running window on macOS, on a throwaway repo. Ctrl+click, Split View and narrow panes with picks were not.
- The grey focus outline was checked in Settings only, not on every screen.
- The graph's jump to HEAD, the image project icons, the reload buttons and the Changes panel and `// WIP` right-click menus have not been checked in a running window. The project pills were only partly checked.

## 0.7.0

### Fixes

- Discarding a file reads its name literally, so discarding `[i].ts` no longer also discards `i.ts`.

### Contents

- Project pills in the toolbar: click one to switch project, drag to reorder, or right-click to edit or move it.
- When the checked-out branch changes, the graph selects HEAD and scrolls to it.
- A project icon can be an uploaded image or an image fetched from a URL. The project keeps its own copy.
- Reload one account's repositories from the sidebar, Settings > Integrations or the project form.
- Select several files in the Changes panel, then right-click to stash or discard them. Other staged files stay staged.
- Right-click the `// WIP` row in the graph to stage, unstage or stash all changes, or discard the unstaged ones.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- An animated GIF used as a project icon keeps only its first frame, and SVG is refused.
- The graph's jump to HEAD, the image project icons, the reload buttons and the new right-click menus have not been checked in a running window. The project pills were only partly checked.

## 0.6.0

### Fixes

- Selecting several commits and opening a file now shows the real diff over the range, not an empty file or only the newest commit.
- Clicking Profile again goes back to the view you came from.
- The hover ghost pill in the graph keeps clear of the column edge.
- The repo details pane header sticks flush to the top, with no top padding, and the repo name stays readable in a split pane header.

### Contents

- Choose a default remote per folder. Pull and push use it, and choosing a remote re-points the branch.
- Remotes show one in-use mark, and you switch the remote from the sidebar menu.
- The sidebar and the commit details panel resize by dragging, up to what fits in the graph area, and the sizes are remembered.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- A commit range that spans two branches can show changes from unselected commits in between.
- The range diff fix and the resizable panels have not been checked in a running window.

## 0.5.0

### Fixes

- Double-clicking a branch pill to check it out no longer selects the branch name.
- Creating, pushing or deleting a tag shows a spinner on the Create tag button or on that tag's row.

### Contents

- Shift+click selects a range of commits in the graph: cherry-pick them all, list the files they change by path or tree, and open a file's diff over the range.
- A details panel in the sidebar shows the open repository's remotes, tags, worktrees and stashes, with a right-click menu on each row.
- Hidden branches and tags are listed in the sidebar, each with an unhide button, and Show hidden refs moved there from the toolbar.
- Unlink folder is a red icon in the dock and asks first. The dock Stash button and the Tags, Remotes and Worktrees menu entries are gone; they open from the sidebar.
- The Committed card on the Home profile sums up the account's year (commits, heatmap, streaks, busiest day and month, languages) and saves as a PNG.
- An eye button on the Home profile hides repository names.
- The Tags dialog marks pushed and changed tags, lists remote-only tags, and has All, Local and Remote tabs and a Push to remote switch.
- In Split View the inactive pane dims.
- The Remotes dialog uses icon buttons with an inline add form, marks the remote in use and warns about a duplicate URL.
- The Stash dialog matches the Tags dialog layout.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- A commit range that spans two branches can show changes from unselected commits in between.
- On GitLab, the Committed figures are estimates from push events.
- Several of these UI changes have not been checked in a running window, including the sidebar details panel and Hidden section, the Tags dialog marks and tabs, and the hide-names button.

## 0.4.0

### Fixes

- Clicking a menu's button again now closes the menu.
- The last commit in the graph can be scrolled above the dock.
- The graph tab no longer blinks when you return to it or the history reloads.
- Graph rows line up with the header columns.

### Contents

- The sidebar collapses to an icon rail (Mod+B).
- Repository actions and tabs sit in a floating dock, with a one-click sync button and Close pane in Split View.
- A | B merge view for conflicts, with an Output pane and syntax colours.
- New graph row style with lane tints and avatars, and a loading skeleton.
- Merge commits can be cherry-picked.
- Each scope restores its last view, and view changes are animated.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- Several of these UI changes have not been checked in a running window, including the sidebar rail and Close pane in the dock.

## 0.3.0

### Fixes

- Graph rows now follow date order, and a branch pill with no CI status no longer shows an empty dot.
- Removing an account keeps its projects and folder links. Accounts move to stable ids at startup, so removing and re-adding one restores them.
- The GitLab heatmap now covers the whole year, and followers and following are hidden when the host sends none.
- Menus no longer squash their rows or section headings.

### Contents

- Home profile: contributions heatmap with month labels and tooltips (GitLab counted from events), organizations with Show all, repository tiles, and recent activity with icons, the repository and the PR, issue or commit title. The last profile is cached and shown while a new one loads.
- Notification bell with a saved inbox: repository, event icon and unread dot on each row, Mark all read, and Clear all with an Undo notice. An all-events switch and a bell in the repository header.
- Git worktrees from a dialog and nested sidebar rows.
- Branches dialog with bulk delete, push and fast-forward. The branch picker checks out on click and groups recent and remote-only branches.
- Graph: GitKraken-style ref pills with a clickable +n card, double-click a badge to check out, and hide branches and tags.
- Edit a connected account (label, token, self-signed option) with Test connection, and an integrations list with host filter chips, a Self-hosted badge and an Add account dialog.
- Diff dialog with a side-by-side mode and a flatter layout.
- Four themes (System, Light, Dark, Warm) with a separate accent colour for each.
- Rebase shows a step counter, and git writes show one activity indicator. Button icons show git activity, and errors go to toasts.
- Tags, Remotes and Unlink moved into a header overflow menu.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- Not checked in a running window: the notification bell, the Home profile, Edit account and Test connection, the host filter chips, the themes, the branch picker and the Worktrees dialog.
- Undo for Clear all is kept in memory and is lost when GitDeck quits.
- Line staging checkboxes appear in the Unified diff view only. Split view stages whole hunks.
- The GitLab heatmap is an estimate counted from events, in 31-day windows capped at 1000 events each.
- Not run against github.com or gitlab.com, or on Windows or Linux.

## 0.2.0

### Fixes

- None. No fixes to 0.1.6 features; fixes made while building the new features are part of them.

### Contents

- Discard chosen lines of a file from the diff, not only the whole file (phase 27).
- Create a pull request or merge request from GitDeck, with an option to push the branch first (phase 28). GitLab now asks for the `api` token scope to create merge requests.
- More AI providers for commit messages: OpenAI, Gemini, any OpenAI-compatible server (such as Ollama), and the Codex and OpenCode command-line tools (phase 29). Keys are kept encrypted.
- GitDeck's own change log in Settings > About, with a button to check GitHub for newer release notes (phase 30).
- Interactive rebase from a commit's graph menu: reorder, drop, squash, fixup and reword commits (phase 31).
- PR/MR notifications per project (new, merged, closed, reviewer requested, checks failed), checked every 2 minutes while GitDeck is open, with an Allow notifications switch and a test button in Settings > Notifications (phase 32).

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- Notifications are polled, so they can arrive up to 2 minutes late.
- Not checked by hand: the Merged, Reviewer requested and Checks failed notification types, and notifications for GitLab.
- Interactive rebase has no edit or break actions and does not rebase merge commits.
- The new AI providers have not been tried with live keys.

## 0.1.6

### Fixes

- None. No bug fixes since 0.1.5.

### Contents

- Add the develop/stage/main release workflow (phase 26): rc tags on stage, releases on main, slash commands and the releaser subagent.
- Plan Phase 26 and renumber the roadmap (docs only).
- Promote 0.1.6-rc.1 to 0.1.6; no app code changes since 0.1.5.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- The quarantined-download behaviour of the ad-hoc build should be confirmed by downloading in a browser.

## 0.1.5

### Fixes

- The Open on web button in the repo header uses a globe icon.

### Contents

- Pull requests and merge requests: status filter tabs and coloured status badges.
- Tags dialog refined: a Push icon and a per-tag menu with danger deletes, a tag filter, a "push after create" checkbox, and long tag messages clamped with an expand/collapse View more control.
- Docs: the Phases 26 to 31 roadmap plan (no app change).

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- The new UI (status tabs, Tags dialog) was covered by typecheck and the unit tests only; it was not checked visually for this release.
- The release workflow is proven only by a real run.

## 0.1.4

### Fixes

- Terminal: the chmod of the node-pty spawn-helper now targets app.asar.unpacked, to fix "posix_spawnp failed" in the packaged app. This fix has not been run in a packaged build yet.

### Contents

- README: Gatekeeper install steps, node-pty noted as a runtime dependency, and the phase 11-25 features added to the feature list.
- docs/RELEASING.md and the releaser subagent.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and has never been run on an Intel Mac.
- The update check is manual only (Settings, About).

## 0.1.3

### Fixes

- Opening the downloaded app no longer says "GitDeck is damaged": the macOS builds are now ad-hoc signed. You still get the normal "unidentified developer" prompt: right-click the app and choose Open, or run `xattr -dr com.apple.quarantine /Applications/GitDeck.app`.
- Git hooks and the integrated terminal now find pnpm and node when the app is started from Finder or the Dock. The login-shell PATH fix in 0.1.0 to 0.1.2 never applied; it is fixed and tested against a real login shell.
- Release builds do not publish through electron-builder and use one macos-15 job for both architectures (from 0.1.2).

### Contents

- Commit graph, Changes panel, diff and conflict editor, stash, tags, remotes.
- Integrated terminal per pane; AI commit message via the Claude Code CLI.
- GitHub, GitLab.com and self-hosted GitLab; read-only PR/MR and CI status.
- Projects, Split View, command palette, file history and blame, bisect.
- macOS DMG and zip for arm64 and x64; manual update check in Settings > About.

### Known limits

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 runner and not run in CI.
- The quarantined-download behaviour of the ad-hoc build is not tested yet.
- Update check is manual only.
- 0.1.2 installs keep the old PATH bug: push from a terminal until you update.

## 0.1.2

### Fixes

- Release builds no longer fail with "GitHub Personal Access Token is not set": electron-builder runs with --publish never and the workflow uploads the files.
- The release workflow uses one macos-15 job that builds both arm64 and x64.
- Hooks and the terminal find pnpm and node when the app is started from Finder (login shell PATH).

### Contents

- First published build: commit graph, Changes panel, diff and conflict editor, stash, tags, remotes.
- Integrated terminal per pane; AI commit message via the Claude Code CLI.
- GitHub, GitLab.com and self-hosted GitLab; read-only PR/MR and CI status.
- Projects, Split View, command palette, file history and blame, bisect.
- macOS DMG and zip for arm64 and x64; manual update check in Settings > About.

### Known limits

- Builds are unsigned and not notarised: macOS Gatekeeper will warn on first open.
- The x64 build is cross-built on an arm64 runner and not run in CI.
- Update check is manual only.
- v0.1.0 and v0.1.1 were tagged but never produced a release; use v0.1.2.
