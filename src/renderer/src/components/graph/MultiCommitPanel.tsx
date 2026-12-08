import type { GraphCommit, SelectionInfo } from '@shared/types'
import { authorLabel, commitDateTitle } from '../../lib/graphView'
import { fileCountsText } from '../../lib/graphSelection'
import { avatarFor } from '../../lib/commitAvatar'
import { Avatar, Button, ErrorBanner, IconButton, Skeleton } from '../ui'

interface MultiCommitPanelProps {
  /** Newest first, as the graph shows them. */
  commits: GraphCommit[]
  info: SelectionInfo | null
  error: string | null
  avatars?: ReadonlyMap<string, string>
  /** Goes back to one selected commit. */
  onPick: (hash: string) => void
  onClose: () => void
  /** Absent: the pane cannot write. `disabled` is the reason the button is off. */
  cherryPick?: { disabled: string | null; run: () => void }
}

/** The panel for two or more selected commits: what they are, what they change, and Cherry-pick. */
export function MultiCommitPanel({
  commits,
  info,
  error,
  avatars,
  onPick,
  onClose,
  cherryPick
}: MultiCommitPanelProps) {
  return (
    <aside
      className="flex min-h-0 min-w-0 animate-pane-in flex-col rounded-lg bg-secondary motion-reduce:animate-none"
      aria-label="Selected commits"
    >
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h3 className="m-0 min-w-0 flex-1 text-[15px] leading-5.5 font-semibold">
          {commits.length} commits selected
        </h3>
        <IconButton label="Clear selection" icon="x" onClick={onClose} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 pb-3">
        {cherryPick ? (
          <Button
            variant="primary"
            disabled={cherryPick.disabled !== null}
            title={
              cherryPick.disabled ?? 'Apply these commits on the checked-out branch, oldest first'
            }
            onClick={cherryPick.run}
          >
            Cherry pick {commits.length} commits
          </Button>
        ) : null}

        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {commits.map((c) => {
            const author = authorLabel(c.author, c.email)
            return (
              <li key={c.hash}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-foreground hover:bg-accent"
                  title={`Show only ${c.hash.slice(0, 7)}`}
                  onClick={() => onPick(c.hash)}
                >
                  <Avatar
                    name={author}
                    seed={c.email || author}
                    src={avatars ? avatarFor(c.email, avatars) : undefined}
                    size={24}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[13px]">{c.subject || '(no message)'}</span>
                    <span className="truncate text-[12px] text-muted-foreground">
                      {commitDateTitle(c.date)} by {author}
                    </span>
                  </span>
                  <span className="hash flex-none text-[12px]">{c.hash.slice(0, 7)}</span>
                </button>
              </li>
            )
          })}
        </ul>

        <section className="flex flex-col gap-1" aria-label="Changed files">
          <h4 className="m-0 text-[12px] leading-4.5 font-semibold text-muted-foreground">
            Changed files
          </h4>
          {error ? (
            <ErrorBanner>Could not read the changes: {error}</ErrorBanner>
          ) : info ? (
            <p className="m-0 text-[13px]">{fileCountsText(info.files)}</p>
          ) : (
            <Skeleton label="Counting changed files" width="60%" />
          )}
        </section>
      </div>
    </aside>
  )
}
