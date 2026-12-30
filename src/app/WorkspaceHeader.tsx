import { GitFork } from 'lucide-react'
import { Action, Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { CloneMenu } from '@/features/clones/CloneMenu'
import { WorkspaceTabs } from './WorkspaceTabs'
import type { WorkspaceState } from './use-workspace'

export function WorkspaceHeader(workspace: WorkspaceState) {
  const {
    standalone,
    show,
    overview,
    comparing,
    clones,
    refresh,
    visible,
    find,
    canFind,
    narrow,
    target,
    hostName,
    head,
    branch,
    openHosts,
  } = workspace
  return (
    <header>
      <div className={'toolbar' + (standalone ? ' local-toolbar' : '')}>
        <div className="brand">
          <GitFork aria-hidden size={20} strokeWidth={2.2} />
          Forkette
        </div>
        <div className="tools">
          <Action icon="open" label="Open" click={() => show('Open')}>
            Open <kbd>Ctrl K</kbd>
          </Action>
          <Action
            icon="refresh"
            label="Refresh"
            click={overview || comparing ? clones.props.refresh : refresh}
            disabled={!visible && !overview}
          >
            Refresh
          </Action>
          <Action icon="find" label="Find" click={find} disabled={!canFind}>
            Find
          </Action>
        </div>
        {standalone && narrow && <Action icon="open" label="Open" click={() => show('Open')} />}
        {visible && !overview && (
          <Button
            className="context"
            aria-label={'Repository: ' + target.name}
            onClick={() => show('Repository')}
            title={target.path}
          >
            <Icon name="host" />
            {hostName(target.host)}
            <span>/</span>
            <strong>{target.name}</strong>
            <span
              className="branch-chip"
              title={head && head.kind !== 'unborn' ? head.oid : branch}
            >
              <Icon name="branch" />
              <span className="truncate">{branch}</span>
            </span>
            <Icon name="down" />
          </Button>
        )}
        {overview && <div style={{ flex: 1 }} />}
        {narrow && visible && !overview && <CloneMenu {...clones.props} />}
        <div className="tools">
          {visible && !narrow && !overview && <CloneMenu {...clones.props} />}
          {!standalone && (
            <Action icon="host" label="Hosts" click={openHosts ?? (() => show('Hosts'))}>
              Hosts <Icon name="down" />
            </Action>
          )}
        </div>
        {standalone &&
          openHosts &&
          (narrow ? (
            <Action icon="folder" label="Manage local repositories" click={openHosts} />
          ) : (
            <Action icon="folder" label="Manage local repositories" click={openHosts}>
              Local repositories
            </Action>
          ))}
        {overview && narrow && !standalone ? (
          <Button onClick={() => show('Open')}>Open</Button>
        ) : (
          <Action icon="more" label="More" click={() => show('More')} disabled={!visible} />
        )}
      </div>
      <WorkspaceTabs {...workspace} />
    </header>
  )
}
