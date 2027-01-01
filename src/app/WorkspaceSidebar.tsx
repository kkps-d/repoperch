import { GitCompareArrows } from 'lucide-react'
import { Icon } from '@/components/controls'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Navigator } from '@/features/navigation/Navigator'
import { CommitSearch } from '@/features/search/Search'
import { References } from '@/features/navigation/References'
import type { WorkspaceState } from './use-workspace'

export function WorkspaceSidebar(workspace: WorkspaceState) {
  const {
    narrow,
    navWidth,
    target,
    comparing,
    state,
    view,
    dirty,
    clones,
    setDrawer,
    operation,
    searchable,
    commitSearch,
    checkoutKey,
    status,
    account,
    disconnected,
    add,
    revealCommit,
    compareRef,
    comparisonRevisions,
    update,
    notify,
  } = workspace
  return (
    <aside className={narrow ? 'drawer' : ''} style={{ width: narrow ? 264 : navWidth }}>
      <div className="routes">
        <Button
          disabled={target.bare}
          title={target.bare ? 'Bare repository' : ''}
          className={!comparing && state.view === 'Local Changes' ? 'chosen' : ''}
          onClick={() => view('Local Changes')}
        >
          <Icon name="changes" />
          Local Changes{dirty > 0 && <Badge className="count">{dirty}</Badge>}
        </Button>
        <Button
          className={!comparing && state.view === 'All Commits' ? 'chosen' : ''}
          onClick={() => view('All Commits')}
        >
          <Icon name="history" />
          All Commits
        </Button>
        <Button
          className={comparing ? 'chosen' : ''}
          onClick={() => {
            clones.showCompare()
            setDrawer(false)
          }}
        >
          <GitCompareArrows size={16} aria-hidden /> Compare clones
        </Button>
        {operation && <Button onClick={() => view('Local Changes')}>{operation}</Button>}
      </div>
      {target.live ? (
        <Tabs
          value={searchable && commitSearch.session.open ? 'Search' : 'Refs'}
          onValueChange={(value) => commitSearch.update({ open: value === 'Search' })}
        >
          {searchable && (
            <TabsList className="tabs" aria-label="Repository navigator">
              <TabsTrigger value="Refs" aria-label="References" title="References">
                <Icon name="branch" />
              </TabsTrigger>
              <TabsTrigger value="Search" aria-label="Search Commits" title="Search Commits">
                <Icon name="find" />
              </TabsTrigger>
            </TabsList>
          )}
          {searchable && (
            <TabsContent value="Search" className="nav-tab-content" tabIndex={-1}>
              <CommitSearch key={checkoutKey} search={commitSearch} selected={state.historyOid} />
            </TabsContent>
          )}
          <TabsContent value="Refs" className="nav-tab-content" tabIndex={-1}>
            <Navigator
              key={checkoutKey}
              target={target}
              status={status}
              csrf={account?.csrfToken}
              offline={disconnected}
              notify={notify}
              inDrawer={narrow}
              add={add}
              reveal={revealCommit}
              compare={target.compareEnabled ? compareRef : undefined}
              comparisonRevisions={comparisonRevisions}
              filter={state.filter}
              update={(filter) => update({ filter })}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <References
          target={target}
          targets={workspace.targets}
          state={state}
          update={update}
          select={workspace.select}
          reveal={workspace.reveal}
          open={workspace.open}
          references={workspace.references}
        />
      )}
    </aside>
  )
}
