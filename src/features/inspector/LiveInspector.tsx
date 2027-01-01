import { useRef, useLayoutEffect } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import type {
  CommitDetail,
  GraphRow as ApiGraphRow,
  Status as ApiStatus,
} from '@repoperch/contracts'
import { Button } from '@/components/ui/button'
import { AuthorAvatar } from '@/components/AuthorAvatar'
import { highlight, type SearchHighlights } from '@/features/search/Search'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { commitChangesQuery } from '@/data/queries'
import { ApiError } from '@/data/live'
import { PaneStatus, ReadState, useRetainedRead } from '@/components/ReadState'
import { Action } from '@/components/controls'
import { copy } from '@/components/Menu'
import type { Change, LiveCheckout } from '@/data/model'
import { inspectorTabs } from '@/lib/page'
import { RevisionTree } from './RevisionTree'
import { RemoteDiff } from '@/features/diff/RemoteDiff'
import type { ReviewProps } from '@/features/changes/types'
import { FileList } from '@/features/changes/FileList'
import { CommitFiles } from './CommitFiles'
import { ParentMenu, ParentPatch } from './Parents'
import { groupChanges, parentIndices, parentSelection } from './parent-changes'
import { HistoryRefs } from './HistoryRefs'
import { LiveComparison } from '@/features/comparison/LiveComparison'
import { LiveWorkingComparison } from '@/features/comparison/LiveWorkingComparison'

function gitTime(time: string, offset: number) {
  const local = new Date(Date.parse(time) + offset * 60_000).toISOString()
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0')
  return (
    local.slice(0, 19).replace('T', ' ') + ' ' + (offset < 0 ? '−' : '+') + hours + ':' + minutes
  )
}

export function LiveInspector({
  avatarHash,
  search,
  target,
  oid,
  fallback,
  comparisonRows = [],
  detail,
  generation,
  renewal,
  workingSnapshot,
  manualRefresh,
  restart,
  head,
  follow,
  restoreScroll,
  back,
  ...props
}: ReviewProps & {
  target: LiveCheckout
  oid: string
  fallback?: ApiGraphRow
  avatarHash?: string
  comparisonRows?: readonly ApiGraphRow[]
  search?: SearchHighlights
  detail: UseQueryResult<CommitDetail>
  generation: string
  renewal: number
  workingSnapshot?: string
  manualRefresh: number
  restart: () => void
  head: ApiStatus['head']
  follow: (oid: string, inspectorTop: number) => void
  restoreScroll: number
  back?: () => void
}) {
  const { state, update } = props
  const commit = detail.data ?? fallback
  const showCommitter =
    detail.data &&
    (detail.data.author !== detail.data.committer ||
      detail.data.authoredAt !== detail.data.committedAt ||
      detail.data.authorOffsetMinutes !== detail.data.committerOffsetMinutes)
  const match = search?.matches.has(oid) ? search : undefined
  const messageQuery = match?.mode === 'message' ? match.query : undefined
  const message = detail.data?.message.trimEnd()
  const body =
    message === commit?.subject
      ? ''
      : message?.startsWith(commit?.subject + '\n')
        ? message.slice((commit?.subject ?? '').length).trimStart()
        : message
  const pair = target.compareEnabled && !state.stashOid ? state.comparison : undefined
  const count = target.compareEnabled && !state.stashOid ? (state.historySelection?.length ?? 0) : 0
  const local =
    target.compareWorkingEnabled && !target.bare && !state.stashOid && state.compareLocal
  const tab =
    local || pair || count > 2
      ? 'Changes'
      : state.tab === 'File Tree' && !target.filesEnabled
        ? 'Commit'
        : state.tab
  const parents = commit?.parents ?? []
  const parent = parentSelection(parents, state.parent)
  const indices = parentIndices(parents, parent)
  function revealPath(file: Change) {
    if (!target.filesEnabled || !file.remote) return
    update({
      tab: 'File Tree',
      collapsed: false,
      path: file.remote.pathId,
      treeDisplayPath: file.path,
      treeDirectoryPathIds: file.remote.directoryPathIds ?? [],
    })
  }
  const paths = useQueries({
    queries: indices.map((index) => ({
      ...commitChangesQuery(
        target,
        generation,
        oid,
        renewal,
        parents.length ? index + 1 : undefined,
      ),
      enabled: !!commit && !state.collapsed && tab !== 'File Tree' && !local && !pair && count <= 2,
    })),
  })
  const pending = paths.find((result) => !result.data)
  const changes = useRetainedRead(
    JSON.stringify([generation, oid, parent]),
    pending ? undefined : groupChanges(paths, indices),
  )
  const files = changes?.files ?? []
  const variants = (file: Change) => changes!.variants(file)
  const revision = (file: Change) => ({ oid, parent: parents[variants(file)[0].index], generation })
  const detailsScroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (detailsScroll.current) detailsScroll.current.scrollTop = restoreScroll
  }, [oid, tab, restoreScroll, !!commit])
  const chosen = files.find((file) => file.remote?.pathId === state.historyPath) ?? files[0]
  const retry = (error: Error | null) =>
    error instanceof ApiError && error.code === 'CURSOR_EXPIRED' ? restart : undefined
  const failed = paths.filter((result) => result.isError)
  const notice = (failed.length ? failed : pending ? [pending] : []).map((result) => {
    const index = indices[paths.indexOf(result)]
    return (
      <ReadState
        key={index}
        result={result}
        cached={!!changes}
        label={parents.length > 1 ? 'files for parent ' + (index + 1) : 'changed files'}
        retry={retry(result.error)}
      />
    )
  })
  const comparison =
    parents.length > 1 ? (
      <ParentMenu
        parents={parents}
        value={parent}
        choose={(next) => update({ parent: next, historyPath: chosen?.remote?.pathId })}
      />
    ) : null
  function renderDiff(
    file: Change,
    inline = false,
    preview = props.preview,
    setPreview = props.setPreview,
  ) {
    return (
      <ParentPatch
        key={oid + ':' + file.remote?.pathId}
        parents={parents}
        variants={variants(file)}
        showBasis={inline && parent === 'all'}
      >
        {(change, index) =>
          change.remote && (
            <RemoteDiff
              {...props}
              key={change.remote.comparisonId}
              inline={inline}
              preview={preview}
              setPreview={setPreview}
              target={target}
              file={change.remote}
              side={parents.length ? 'Parent ' + (index + 1) : 'Empty tree'}
              revision={oid}
              snapshot={generation}
              refreshComparison={restart}
            />
          )
        }
      </ParentPatch>
    )
  }
  return (
    <section className={'inspector ' + (state.collapsed ? 'collapsed' : '')}>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = inspectorTabs.find((tab) => tab === value)
          if (next) update({ tab: next, collapsed: false })
        }}
      >
        <div className="tabs">
          {back && <Action icon="left" label="Back to previous commit" click={back} />}
          <TabsList aria-label="Commit inspector" className="h-full">
            {inspectorTabs
              .filter((name) => local || target.filesEnabled || name !== 'File Tree')
              .map((name) => {
                const disabled = count > 2 || (!!(local || pair) && name !== 'Changes')
                const title =
                  count > 2 ? 'Select two commits or a single commit' : 'Select a single commit'
                return (
                  <TabsTrigger
                    key={name}
                    value={name}
                    disabled={disabled}
                    title={disabled ? title : undefined}
                  >
                    {name}
                  </TabsTrigger>
                )
              })}
          </TabsList>
          <div className="actions">
            <Action
              icon={state.expanded ? 'collapse' : 'expand'}
              label={state.expanded ? 'Restore split' : 'Expand inspector'}
              click={() => update({ expanded: !state.expanded, collapsed: false })}
            />
            <Action
              icon={state.collapsed ? 'openBottom' : 'closeBottom'}
              label={state.collapsed ? 'Show details' : 'Collapse details'}
              click={() => update({ collapsed: !state.collapsed, expanded: false })}
            />
          </div>
        </div>
        <TabsContent value={tab} className="inspector-tab-content">
          {!state.collapsed &&
            (count > 2 ? (
              <div className="comparison-selection empty">
                <strong>Select two commits to see difference between them</strong>
                <span>{count} commits selected</span>
                <Button onClick={() => void copy(state.historySelection?.join('\n') ?? '')}>
                  Copy IDs
                </Button>
              </div>
            ) : pair ? (
              <LiveComparison
                {...props}
                key={[pair.base, pair.tip].sort().join(':')}
                update={update}
                target={target}
                pair={pair}
                generation={generation}
                renewal={renewal}
                restart={restart}
                rows={comparisonRows}
              />
            ) : local ? (
              <LiveWorkingComparison
                {...props}
                key={oid}
                {...{
                  target,
                  oid,
                  generation,
                  renewal,
                  restart,
                  workingSnapshot,
                  manualRefresh,
                }}
                row={commit}
              />
            ) : tab === 'File Tree' ? (
              <>
                <div className="revisions">
                  <div>
                    <code title={oid}>{oid.slice(0, 12)}</code>
                    <strong className="truncate" title={commit?.subject}>
                      {commit?.subject}
                    </strong>
                  </div>
                </div>
                <RevisionTree
                  snapshot={{ target, generation, oid, renewal, restart }}
                  selection={
                    state.path
                      ? {
                          pathId: state.path,
                          displayPath: state.treeDisplayPath ?? state.path,
                          directoryPathIds: state.treeDirectoryPathIds ?? [],
                        }
                      : undefined
                  }
                  choose={(entry) =>
                    update({
                      path: entry.pathId,
                      treeDisplayPath: entry.displayPath,
                      treeDirectoryPathIds: entry.directoryPathIds,
                    })
                  }
                />
              </>
            ) : !commit ? (
              <ReadState result={detail} label="commit" retry={retry(detail.error)} />
            ) : tab === 'Commit' ? (
              <div className="commit-detail scroll" ref={detailsScroll}>
                <div className="metadata live-metadata">
                  <span>Author</span>
                  <div className="commit-author">
                    <AuthorAvatar name={commit.author} hash={avatarHash} />
                    <span>
                      {highlight(commit.author, match?.mode === 'author' ? match.query : undefined)}{' '}
                      ·{' '}
                      {detail.data
                        ? gitTime(detail.data.authoredAt, detail.data.authorOffsetMinutes)
                        : commit.authoredAt}
                    </span>
                  </div>
                  {showCommitter && (
                    <>
                      <span>Committer</span>
                      <div>
                        {detail.data.committer} ·{' '}
                        {gitTime(detail.data.committedAt, detail.data.committerOffsetMinutes)}
                      </div>
                    </>
                  )}
                  <span>Commit</span>
                  <div className="live-commit-id">
                    <code>{highlight(commit.oid, messageQuery)}</code>
                    <Action icon="copy" label="Copy ID" click={() => copy(commit.oid)} />
                  </div>
                  <span>Parents</span>
                  <div>
                    {parents.map((id) => {
                      const boundary = fallback?.edges.some(
                        (edge) => edge.parent === id && edge.boundary,
                      )
                      return boundary ? (
                        <span key={id} title={id}>
                          {id.slice(0, 12)} (history boundary)
                        </span>
                      ) : (
                        <Button
                          key={id}
                          title={id}
                          onClick={() => follow(id, detailsScroll.current?.scrollTop ?? 0)}
                        >
                          <code>{id.slice(0, 12)}</code>
                        </Button>
                      )
                    })}
                    {!parents.length && 'Empty tree'}
                  </div>
                  {!!commit.refs.length && (
                    <>
                      <span>Refs</span>
                      <div>
                        <HistoryRefs refs={commit.refs} head={head} />
                      </div>
                    </>
                  )}
                </div>
                <h2>{highlight(commit.subject, messageQuery)}</h2>
                {detail.data && body && <p>{highlight(body, messageQuery)}</p>}
                <PaneStatus>
                  {!detail.data && (
                    <ReadState result={detail} label="commit message" retry={retry(detail.error)} />
                  )}
                </PaneStatus>
                <CommitFiles
                  {...props}
                  target={target}
                  key={generation + ':' + oid + ':' + renewal + ':' + parent}
                  files={changes?.files}
                  revision={revision}
                  reveal={target.filesEnabled ? revealPath : undefined}
                  comparison={comparison}
                  open={(file) => update({ historyPath: file.remote?.pathId, tab: 'Changes' })}
                  render={(file, preview, setPreview) =>
                    renderDiff(file, true, preview, setPreview)
                  }
                />
                <PaneStatus>{notice}</PaneStatus>
              </div>
            ) : (
              <>
                <div className="revisions">
                  <div>
                    <code>{oid.slice(0, 12)}</code>
                    <strong className="truncate" title={commit.subject}>
                      {commit.subject}
                    </strong>
                    {comparison ?? (
                      <span>
                        {parents[0] ? 'Parent 1 · ' + parents[0].slice(0, 12) : 'Empty tree'}
                      </span>
                    )}
                  </div>
                </div>
                <PaneStatus>{notice}</PaneStatus>
                {changes && (
                  <FileList
                    root={target.path}
                    sections={{ Changes: files }}
                    chosen={chosen}
                    revision={revision}
                    reveal={target.filesEnabled ? revealPath : undefined}
                    choose={(file) => update({ historyPath: file.remote?.pathId })}
                    preview={props.preview}
                    show={() => props.setPreview(true)}
                  >
                    {(file) => renderDiff(file)}
                  </FileList>
                )}
              </>
            ))}
        </TabsContent>
      </Tabs>
    </section>
  )
}
