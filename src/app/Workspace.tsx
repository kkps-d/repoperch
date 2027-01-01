import { useState } from 'react'
import { FolderGit2 } from 'lucide-react'
import { EmptyState, StatusArea } from '@/components/ReadState'
import { CloneGroupsDialog } from '@/features/clones/CloneGroupsDialog'
import { Repositories } from '@/features/clones/Repositories'
import { WorkspaceHeader } from './WorkspaceHeader'
import { WorkspaceLayout } from './WorkspaceLayout'
import { WorkspaceStatus } from './WorkspaceStatus'
import { WorkspacePanels } from './WorkspacePanels'
import { useKeyboardShortcuts } from './use-keyboard-shortcuts'
import { useWorkspace, type WorkspaceProps } from './use-workspace'

export function Workspace(props: WorkspaceProps & { inventoryError?: React.ReactNode }) {
  const workspace = useWorkspace(props)
  const [area, setArea] = useState<HTMLDivElement | null>(null)
  const { clones, overview, visible, unavailable } = workspace
  useKeyboardShortcuts(workspace)
  return (
    <StatusArea.Provider value={area}>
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

      {visible && !overview && <WorkspaceLayout {...workspace} />}
      <WorkspaceStatus
        workspace={workspace}
        inventoryError={props.inventoryError}
        setArea={setArea}
      />
      <WorkspacePanels {...workspace} />
    </StatusArea.Provider>
  )
}
