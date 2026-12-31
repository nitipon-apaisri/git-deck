# Releasing GitDeck

Branches: `main` is released code only, `develop` is where features and fixes land, `stage` is the release candidate (frozen while tested). Slash commands `/stage`, `/release` and `/hotfix` (`.claude/commands/`) run the flows below. A release is a `vX.Y.Z` tag on `main`; a candidate is a `vX.Y.Z-rc.N` tag on `stage`. Pushing a tag builds nothing. After the push, the arm64 and x64 dmg and zip are built on a Mac and attached to a GitHub release (see Build and publish). A `-rc.` version is published as a pre-release, which the in-app update check never offers. The `releaser` subagent (`.claude/agents/releaser.md`) follows this file.

## Flow (local, up to the tag)

1. Start from a clean `main`. Run `pnpm typecheck` and `pnpm test`.
2. Write one notes file with three sections: **Fixes**, **Contents**, **Known limits**. The commit, the merge and the tag all use it, so the same text appears everywhere.
   Add the same notes to the top of `CHANGELOG.md` as a `## X.Y.Z` entry (sections `### Fixes`, `### Contents`, `### Known limits`, one `- ` line per item) in the release commit. The app bundles that file and shows it in Settings > About; `tests/changelog.test.ts` fails if the top entry is not the `package.json` version.
3. README sync first: `README.md` Features, Install, Known limits and Progress must match the notes (run the `doc-writer` subagent; its change is committed as `📝 (docs): sync README` before the release branch).
   `git switch -c chore/release-X.Y.Z`, change `"version"` in `package.json`, commit `🔖 (release): X.Y.Z` with the notes as the body.
4. `git switch main && git merge --no-ff chore/release-X.Y.Z`, message `🔀 (merge): release X.Y.Z` with the same notes.
5. `git tag -a vX.Y.Z -F <notes file>` on the merge commit. Check that `git rev-parse 'vX.Y.Z^{commit}' HEAD` prints the same hash twice.
6. End every commit with the attribution line the session gives. Never `--no-verify`.

## Rules

- **Never commit to `main`, `stage` or `develop` directly**; merges only. A `-rc` tag that is pushed is never reused either: the next candidate is `-rc.N+1`.
- **Never reuse or move a pushed tag.** People may already have it, and the backup workflow runs from the file in the tagged commit, so a fix needs a new version. Check first: `git ls-remote --tags origin vX.Y.Z`. A tag that exists only locally can be deleted and recreated.
- **The user pushes.** `.claude/settings.json` denies `Bash(git push*)` and `CLAUDE.md` says never push. Hand over `git push origin main && git push origin vX.Y.Z` (or the `/release` push line above). Deleting a remote tag is also theirs: `git push origin :refs/tags/vX.Y.Z`.
- **Push from a terminal**, not from a GitDeck build older than 0.1.3: older builds had no login `PATH`, so the husky hook failed with `pnpm: command not found`.
- Pasting terminal output into a prompt runs it as commands and leaves empty files (`gitdeck@X.Y.Z`, `gitleaks`). Delete them; they are untracked.

## Build and publish (on a Mac)

Only after the user has pushed the tag, and only when the user asked to publish: a release is public at once. `V` is the version without the `v`, for example `0.8.0` or `0.8.0-rc.1`.

1. Check that the code is the tagged code. Every line must succeed; stop if one does not:

   ```sh
   V=X.Y.Z
   git ls-remote --exit-code --tags origin "v$V"
   test -z "$(git status --porcelain)"
   git diff --quiet "v$V" HEAD
   ```

2. Build: `pnpm install --frozen-lockfile && pnpm package`. One run builds arm64 and x64 into `dist/`.
3. Start the app once with an empty data folder and look at the window: `dist/mac-arm64/GitDeck.app/Contents/MacOS/GitDeck --user-data-dir="$(mktemp -d)"`.
4. Publish with the notes file. Add `--prerelease` for a `-rc.` version. Name the four files: `dist/*.dmg` would also upload older versions.

   ```sh
   cd dist
   gh release create "v$V" --verify-tag --title "GitDeck $V" --notes-file <notes file> \
     "GitDeck-$V.dmg" "GitDeck-$V-arm64.dmg" "GitDeck-$V-mac.zip" "GitDeck-$V-arm64-mac.zip"
   ```

5. Check the uploads, still in `dist`. It must print four `OK` lines:

   ```sh
   gh api "repos/{owner}/{repo}/releases/tags/v$V" \
     --jq '.assets[] | "\(.digest | sub("sha256:"; ""))  \(.name)"' | shasum -a 256 -c -
   ```

6. `gh release list --limit 3`: a normal release is `Latest`, a candidate is `Pre-release`.

If the build fails, fix it on a branch and release a new version; the pushed tag stays where it is.

## Backup: the GitHub runner

`.github/workflows/release.yml` does the same build on GitHub, started by hand: `gh workflow run release.yml --ref vX.Y.Z`. Never run it for a version that is already published: it can replace the published files.

- It works only for tags that contain the manual trigger, so 0.7.0 and older cannot use it.
- Tags up to 0.7.0, and any hotfix cut from `main` before this change reaches `main`, still start the workflow when the tag is pushed. Cancel that run before publishing from the Mac.
- Follow it with `gh run list --workflow=Release --limit 3` and `gh run view <id> --json status,conclusion,jobs`. On failure: `gh run view <id> --log-failed | tail -40`.
- It sets no release body. Add it: `gh release edit vX.Y.Z --title "GitDeck X.Y.Z" --notes-file <notes file>`. Then do steps 5 and 6 above; for step 5, download the files first (`gh release download vX.Y.Z`), because they were not built here.

## Gotchas (each one cost a release)

| Symptom                                                                                                    | Cause                                                                                       | What the repo does now                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Job cancelled in 1 s: "configuration 'macos-14-arm64-us-default' is not supported"; x64 job queued forever | GitHub retired `macos-14` and `macos-13`                                                    | `macos-15`. Check GitHub's runner changelog before reusing a label                                                                             |
| "GitHub Personal Access Token is not set" after a successful package step                                  | electron-builder publishes implicitly when built on a git tag                               | `package` script has `--publish never`; `gh release create` uploads (`softprops/action-gh-release` in the backup workflow)                     |
| Each matrix job built both architectures                                                                   | `arch: [arm64, x64]` on the targets in `electron-builder.yml` overrides `--arm64` / `--x64` | One job builds both; no matrix                                                                                                                 |
| "GitDeck is damaged and can't be opened" on a browser download                                             | Apple silicon refuses a quarantined app with no signature                                   | `identity: '-'` (ad-hoc) and `hardenedRuntime: false`. Users: right-click, Open, or `xattr -dr com.apple.quarantine /Applications/GitDeck.app` |
| `pnpm: command not found` in a hook run from GitDeck                                                       | A Finder-launched app has a minimal `PATH`                                                  | `src/main/shellPath.ts` loads the login shell `PATH` at start                                                                                  |
| That `PATH` code did nothing in 0.1.0 to 0.1.2                                                             | `"$PATH__MARK__"` is one (empty) variable name in zsh                                       | Use `${PATH}`; the test runs a fake login shell and asserts the value is applied                                                               |
| A `-rc` run published a normal release                                                                     | Nothing marked it as a pre-release                                                          | Pass `--prerelease` for a `-rc.` version. The backup workflow reads it from the tag name                                                       |
| Release job stays queued, then "The job was not acquired by Runner of type hosted" (0.7.0)                 | GitHub had no free arm64 Mac                                                                | Releases are built on a Mac; the workflow is a manual backup                                                                                   |
| A built app exits at once when your installed GitDeck is open                                              | `requestSingleInstanceLock` in `src/main/index.ts`                                          | Test a build with `--user-data-dir=<tmp dir>`                                                                                                  |

## Known limits to state in every release

- Not notarised (no Apple Developer ID): macOS still asks to confirm the first launch.
- The x64 build is cross-built on an arm64 Mac and has not been run on an Intel Mac.
- The update check is manual only (Settings, About).
- The quarantined-download behaviour of the ad-hoc build was not tested before 0.1.3 shipped; confirm it by downloading in a browser.

## Ideas (not built)

- Fill the release body from the tag message in the workflow.
- Developer ID signing and notarisation (needs an Apple account).
- A separate Intel runner (`macos-15-intel`) to test the x64 build.
