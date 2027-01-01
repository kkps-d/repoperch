import { useState } from 'react'
import { Divider } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { PendingState, ReadState, StatusArea } from '@/components/ReadState'
import { FileTools } from '@/features/file-history/FileTools'
import { Graph } from '@/features/history/Graph'
import { History } from '@/features/history/History'
import { Inspector } from '@/features/inspector/CommitInspector'
import { Review } from '@/features/changes/Review'
import { CompareClones } from '@/features/clones/CompareClones'
import { WorkspaceSidebar } from './WorkspaceSidebar'
import type { WorkspaceState } from './use-workspace'

export function WorkspaceLayout(workspace: WorkspaceState & { inventoryError?: React.ReactNode }) {
  const {
    narrow,
    drawer,
    setDrawer,
    hidden,
    navWidth,
    size,
    setWidth,
    comparing,
    clones,
    checkoutKey,
    target,
    state,
    update,
    branch,
    head,
    revealCommit,
    view,
    disconnected,
    hostName,
    events,
    showWorking,
    working,
    files,
    status,
    referenceVisit,
    gravatar,
    historyPosition,
    commitSearch,
    manualHistoryRefresh,
    graphHeight,
    body,
    setHeight,
    select,
    setHidden,
    split,
    setSplit,
    preview,
    setPreview,
    diffScroll,
  } = workspace
  const [area, setArea] = useState<HTMLElement | null>(null)
  const nav = <WorkspaceSidebar {...workspace} />

  const props = {
    state,
    update,
    split,
    setSplit,
    preview,
    setPreview,
    diffScroll,
  }
  return (
    <div className="body">
      {narrow ? (
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent aria-describedby={undefined}>
            <SheetTitle className="sr-only">Navigator</SheetTitle>
            {nav}
          </SheetContent>
        </Sheet>
      ) : (
        !hidden && (
          <>
            {nav}
            <Divider
              axis="x"
              size={navWidth}
              min={200}
              max={Math.min(400, size.width - 720)}
              update={setWidth}
              reset={() => setWidth(264)}
            />
          </>
        )
      )}
      <main>
        <StatusArea.Provider value={area}>
          {comparing ? (
            <CompareClones {...clones.props} />
          ) : (
            <FileTools
              key={checkoutKey}
              target={target}
              state={state}
              update={update}
              live={
                target.live
                  ? {
                      supported: target.filesEnabled,
                      branch,
                      head: head && head.kind !== 'unborn' ? head.oid : undefined,
                      reveal: (oid, generation) => {
                        const stash = state.view === 'All Commits' && state.stashOid
                        revealCommit(oid, generation)
                        if (stash) update({ stashOid: stash })
                      },
                    }
                  : undefined
              }
            >
              {showWorking && !working.data && !target.bare ? (
                <ReadState result={working} label="local changes" />
              ) : state.view === 'Local Changes' ? (
                <Review
                  key={checkoutKey}
                  {...props}
                  target={target}
                  files={files}
                  snapshot={status?.snapshot}
                  history={() => view('All Commits')}
                />
              ) : target.live ? (
                <History
                  key={checkoutKey + ':' + referenceVisit}
                  {...props}
                  gravatar={
                    gravatar.enabled &&
                    gravatar.online &&
                    !disconnected &&
                    events.state !== 'stale' &&
                    events.state !== 'unavailable'
                  }
                  target={target}
                  position={historyPosition}
                  search={state.stashOid ? undefined : commitSearch.highlights}
                  workingSnapshot={status?.snapshot}
                  manualRefresh={
                    manualHistoryRefresh?.key === checkoutKey ? manualHistoryRefresh.time : 0
                  }
                  height={graphHeight}
                  maxHeight={body - 200}
                  resize={(value) => setHeight(value / body)}
                  reset={() => setHeight(0.52)}
                />
              ) : (
                <>
                  {!state.expanded && (
                    <div
                      className="graph-area"
                      style={{
                        height: state.collapsed ? 'auto' : graphHeight,
                        flex: state.collapsed || !state.selected.length ? 1 : undefined,
                      }}
                    >
                      <Graph
                        refContext={workspace.references.refContext}
                        key={checkoutKey}
                        target={target}
                        selected={state.selected}
                        select={select}
                        scope={state.scope}
                        clearScope={() => update({ scope: null })}
                        compareLocal={
                          target.bare
                            ? undefined
                            : (index) =>
                                update({
                                  selected: [index],
                                  compareLocal: true,
                                  tab: 'Changes',
                                  collapsed: false,
                                })
                        }
                        inspect={(tab) =>
                          update({
                            tab,
                            compareLocal: false,
                            collapsed: false,
                          })
                        }
                        preview={() => update({ expanded: true, collapsed: false })}
                        reveal={(name) => {
                          update({ filter: name, mode: 'Refs' })
                          setHidden(false)
                          setDrawer(true)
                        }}
                      />
                    </div>
                  )}
                  {state.selected.length > 0 && (
                    <>
                      {!state.expanded && !state.collapsed && (
                        <Divider
                          axis="y"
                          size={graphHeight}
                          min={180}
                          max={body - 200}
                          update={(value) => setHeight(value / body)}
                          reset={() => setHeight(0.52)}
                        />
                      )}
                      <Inspector
                        version={working.dataUpdatedAt}
                        working={files}
                        key={checkoutKey}
                        {...props}
                        target={target}
                        select={select}
                      />
                    </>
                  )}
                </>
              )}
            </FileTools>
          )}
        </StatusArea.Provider>
        <div className="workspace-status">
          <div className="status-items" ref={setArea}>
            {workspace.inventoryError}
            {state.stashOid && state.view === 'All Commits' && (
              <div className="banner history-banner">
                Stash comparison{' '}
                <Button onClick={() => view('All Commits')}>Return to All Commits</Button>
              </div>
            )}
            {disconnected && (
              <div className="banner" role="status">
                {hostName(target.host)} offline · Showing cached results
              </div>
            )}
            {target.live && !disconnected && events.state === 'stale' && (
              <div className="banner" role="status">
                Connection lost · Showing cached results
                {events.lastContact &&
                  ' · Last contact ' + new Date(events.lastContact).toLocaleTimeString()}
              </div>
            )}
            {target.live && !disconnected && events.state === 'unavailable' && (
              <div className="banner" role="status">
                Checkout updates unavailable
              </div>
            )}
            {target.live && !disconnected && events.state === 'polling' && (
              <div className="banner" role="status">
                Polling for repository updates
              </div>
            )}
            {showWorking && (working.data || target.bare) && working.isError && (
              <ReadState result={working} label="local changes" />
            )}
            {showWorking && working.data && working.isFetching && !working.isError && (
              <PendingState inline>Updating local changes…</PendingState>
            )}
          </div>
          <span className="truncate" title={target.path}>
            {target.path}
          </span>
        </div>
      </main>
    </div>
  )
}
