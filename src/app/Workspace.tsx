import { CloneGroupsDialog } from '@/features/clones/CloneGroupsDialog'
import { Repositories } from '@/features/clones/Repositories'
import { WorkspaceHeader } from './WorkspaceHeader'
import { WorkspaceLayout } from './WorkspaceLayout'
import { WorkspacePanels } from './WorkspacePanels'
import { useKeyboardShortcuts } from './use-keyboard-shortcuts'
import { useWorkspace, type WorkspaceProps } from './use-workspace'

export function Workspace(props: WorkspaceProps) {
  const workspace = useWorkspace(props)
  const { clones, overview, visible, unavailable } = workspace
  useKeyboardShortcuts(workspace)
  return (
    <>
      <WorkspaceHeader {...workspace} />
      {clones.managing && (
        <CloneGroupsDialog {...clones.props} close={clones.close} save={clones.save} />
      )}
      {overview && <Repositories {...clones.props} />}
      {!visible && !overview && (
        <div className="lan-workspace-empty" role="status">
          {unavailable
            ? 'This checkout is no longer registered.'
            : 'Choose a checkout to start reviewing.'}
        </div>
      )}

      {visible && !overview && <WorkspaceLayout {...workspace} />}
      <WorkspacePanels {...workspace} />
    </>
  )
}
