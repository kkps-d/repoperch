import { FolderGit2 } from 'lucide-react'
import { EmptyState } from '@/components/ReadState'
import { CloneGroupsDialog } from '@/features/clones/CloneGroupsDialog'
import { Repositories } from '@/features/clones/Repositories'
import { WorkspaceHeader } from './WorkspaceHeader'
import { WorkspaceLayout } from './WorkspaceLayout'
import { WorkspacePanels } from './WorkspacePanels'
import { useKeyboardShortcuts } from './use-keyboard-shortcuts'
import { useWorkspace, type WorkspaceProps } from './use-workspace'

export function Workspace(props: WorkspaceProps & { inventoryError?: React.ReactNode }) {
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
        <EmptyState icon={FolderGit2}>
          {unavailable
            ? 'This checkout is no longer registered.'
            : 'Choose a checkout to start reviewing.'}
        </EmptyState>
      )}

      {visible && !overview && (
        <WorkspaceLayout {...workspace} inventoryError={props.inventoryError} />
      )}
      {(overview || !visible) && props.inventoryError && (
        <div className="workspace-status">
          <div className="status-items">{props.inventoryError}</div>
        </div>
      )}
      <WorkspacePanels {...workspace} />
    </>
  )
}
