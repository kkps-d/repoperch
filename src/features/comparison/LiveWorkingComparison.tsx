import { useEffect, useMemo, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { compareWorkingQuery, targetKey } from '@/data/queries'
import { Action, Icon } from '@/components/controls'
import { Button } from '@/components/ui/button'
import { ArrowUpDown } from 'lucide-react'
import { ApiError, fileChange } from '@/data/live'
import { PaneStatus, PendingState, ReadState, useRetainedRead } from '@/components/ReadState'
import type { Commit } from '@repoperch/contracts'
import type { LiveCheckout } from '@/data/model'
import type { ReviewProps } from '@/features/changes/types'
import { FileList } from '@/features/changes/FileList'
import { RemoteDiff } from '@/features/diff/RemoteDiff'
import { ComparisonCommit } from './ComparisonCommit'

export function LiveWorkingComparison({
  target,
  oid,
  row,
  generation,
  renewal,
  workingSnapshot,
  manualRefresh,
  restart,
  ...props
}: Omit<ReviewProps, 'target'> & {
  target: LiveCheckout
  oid: string
  row?: Commit
  generation: string
  renewal: number
  workingSnapshot?: string
  manualRefresh: number
  restart: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  const result = useInfiniteQuery({
    ...compareWorkingQuery(
      target,
      generation,
      oid,
      workingSnapshot,
      renewal,
      manualRefresh,
      attempt,
    ),
  })
  const data = useRetainedRead(JSON.stringify([targetKey(target), generation, oid]), result.data)
  const page = data?.pages[0]
  const files = useMemo(
    () => data?.pages.flatMap((page) => page.items.map(fileChange)) ?? [],
    [data],
  )
  const pathId = props.state.compareLocalPath
  const selected =
    files.find((file) => file.remote?.pathId === pathId) ??
    files.find((file) => file.remote?.previousPathId && file.remote.previousPathId === pathId)
  const chosen = selected ?? files[0]
  const seeking = !!pathId && !selected && result.hasNextPage
  const { fetchNextPage, isFetching, isError } = result
  const isPlaceholderData = !!data && !result.data
  useEffect(() => {
    if (seeking && !isFetching && !isError && !isPlaceholderData) void fetchNextPage()
  }, [seeking, isFetching, isError, isPlaceholderData, fetchNextPage])
  useEffect(() => {
    if (!selected && !seeking && chosen?.remote && !isPlaceholderData && !isFetching && !isError)
      props.update({ compareLocalPath: chosen.remote.pathId })
  }, [selected, seeking, chosen, isPlaceholderData, isFetching, isError])
  const reload = () => setAttempt((value) => value + 1)
  const expired = result.error instanceof ApiError && result.error.code === 'CURSOR_EXPIRED'
  const stale = result.error instanceof ApiError && result.error.code === 'SNAPSHOT_CHANGED'
  const retry =
    expired && !result.isFetchNextPageError ? restart : expired || stale ? reload : undefined
  const pagination = result.hasNextPage && !result.isFetchNextPageError && (
    <div className="comparison-more">
      <Button
        aria-busy={result.isFetchingNextPage}
        disabled={isFetching || seeking}
        onClick={() => void fetchNextPage()}
      >
        Load more files
      </Button>
    </div>
  )
  return (
    <>
      <div className="comparison-header">
        <div className="comparison-endpoints">
          <ComparisonCommit {...{ target, generation, renewal, oid, row }} side="From" />
          <div className="comparison-commit" role="group" aria-label="Local Changes">
            <span className="comparison-avatar" aria-hidden="true">
              <Icon name="changes" />
            </span>
            <span className="comparison-to">To</span>
            <strong className="comparison-local">Local Changes</strong>
          </div>
        </div>
        <Button disabled aria-label="Reverse Commits" title="Reverse Commits">
          <ArrowUpDown aria-hidden="true" />
        </Button>
        <Action
          icon="close"
          label="Close comparison"
          click={() => {
            props.setPreview(false)
            props.update({ compareLocal: false, compareLocalPath: undefined })
          }}
        />
      </div>
      {!page && <ReadState result={result} label="working comparison" retry={retry} />}
      <PaneStatus>
        {isPlaceholderData && isFetching && (
          <PendingState inline>Updating comparison…</PendingState>
        )}
        {(!page || isError) && (
          <ReadState
            result={result}
            cached={!!data}
            label={result.isFetchNextPageError ? 'more comparison files' : 'working comparison'}
            retry={retry}
          />
        )}
      </PaneStatus>
      {page && (
        <FileList
          root={target.path}
          sections={{ Changes: files }}
          chosen={chosen}
          choose={(file) => props.update({ compareLocalPath: file.remote?.pathId })}
          preview={props.preview}
          show={() => props.setPreview(true)}
          more={pagination}
        >
          {(file) =>
            seeking && !isError ? (
              <PendingState>Locating selected file…</PendingState>
            ) : (
              file.remote && (
                <RemoteDiff
                  {...props}
                  key={file.remote.pathId}
                  target={target}
                  file={file.remote}
                  side="Local Changes"
                  revision={oid}
                  snapshot={page.snapshot}
                  refreshComparison={reload}
                />
              )
            )
          }
        </FileList>
      )}
    </>
  )
}
