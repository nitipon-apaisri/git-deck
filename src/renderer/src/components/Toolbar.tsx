import type { Account, Project } from '@shared/types'
import type { Orientation } from '../lib/splitState'
import { ProjectPills } from './projects/ProjectPills'
import { ScopeSwitcher } from './projects/ScopeSwitcher'
import { NotificationBell } from './NotificationBell'
import { IconButton } from './ui'

interface ToolbarProps {
  /** macOS: no native title bar, so leave room for the traffic lights. */
  insetTitleBar: boolean
  /** Not shown for now: the accounts button is hidden. */
  accounts: Account[]
  onOpenAccounts: () => void
  splitEnabled: boolean
  orientation: Orientation
  onToggleSplit: () => void
  homeActive: boolean
  onHome: () => void
  onToggleOrientation: () => void
  onSwap: () => void
  /** The scope selector shows once there is something to select. */
  showScope: boolean
  projects: Project[]
  scope: Project | null
  onScope: (projectId: string | null) => void
  onNewProject: () => void
  onManage: () => void
  onEditProject: (projectId: string) => void
  onReorderProjects: (projectIds: string[]) => void
  onOpenPreferences: () => void
  onOpenNotification: (target: { repoKey: string; projectId: string }) => void
}

export function Toolbar({
  insetTitleBar,
  splitEnabled,
  orientation,
  onToggleSplit,
  homeActive,
  onHome,
  onToggleOrientation,
  onSwap,
  showScope,
  projects,
  scope,
  onScope,
  onNewProject,
  onManage,
  onEditProject,
  onReorderProjects,
  onOpenPreferences,
  onOpenNotification
}: ToolbarProps) {
  const showPills = showScope && projects.length > 0
  // Frames the project pills: one after the dropdown, one before the buttons.
  const divider = showPills ? (
    <span className="h-5 w-px flex-none bg-border" aria-hidden="true" />
  ) : null

  return (
    <header
      className="flex h-(--toolbar-height) flex-none items-center gap-2 px-3 data-[inset=true]:pl-(--titlebar-inset) [-webkit-app-region:drag] [&_button]:[-webkit-app-region:no-drag] [&_label]:[-webkit-app-region:no-drag]"
      data-inset={insetTitleBar ? 'true' : undefined}
    >
      {showScope ? (
        <div className="ml-4 w-60 min-w-0">
          <ScopeSwitcher
            projects={projects}
            scope={scope}
            onSelect={onScope}
            onNew={onNewProject}
            onManage={onManage}
          />
        </div>
      ) : null}
      {divider}
      <div className="min-w-0 flex-1">
        {showPills ? (
          <ProjectPills
            projects={projects}
            scopeId={scope?.id ?? null}
            onSelect={onScope}
            onEdit={onEditProject}
            onReorder={onReorderProjects}
          />
        ) : null}
      </div>
      {divider}
      <div className="flex items-center justify-end gap-1" role="group" aria-label="Split view">
        {splitEnabled ? (
          <>
            <IconButton
              label={
                orientation === 'horizontal'
                  ? 'Stack the panes on top of each other'
                  : 'Put the panes side by side'
              }
              icon="rotate"
              onClick={onToggleOrientation}
            />
            <IconButton label="Swap the panes" icon="swap" onClick={onSwap} />
          </>
        ) : null}
        <IconButton
          label="Split view (Ctrl/Cmd+Alt+S)"
          icon="columns"
          active={splitEnabled}
          aria-pressed={splitEnabled}
          onClick={onToggleSplit}
        />
        <NotificationBell onOpen={onOpenNotification} />
        <IconButton label="Preferences" icon="sliders" onClick={onOpenPreferences} />
        <IconButton
          label="Profile"
          icon="user"
          active={homeActive}
          aria-pressed={homeActive}
          onClick={onHome}
        />
      </div>
    </header>
  )
}
