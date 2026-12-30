import { useEffect, useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { NativeSelect } from '@/components/ui/native-select'
import { compareQuery } from '@/data/queries'
import { swapComparison, type Page } from '@/lib/page'
import { Button } from '@/components/ui/button'
import { ArrowUpDown } from 'lucide-react'
import { ApiError, fileChange } from '@/data/live'
import { ReadState } from '@/components/ReadState'
import type { Commit } from '@repoperch/contracts'
import type { LiveCheckout } from '@/data/model'
import type { ReviewProps } from '@/features/changes/types'
import { FileList } from '@/features/changes/FileList'
import { RemoteDiff } from '@/features/diff/RemoteDiff'
import { ComparisonCommit } from './ComparisonCommit'

export function LiveComparison({
  pair,
  target,
  generation,
  renewal,
  restart,
  rows,
  update,
  ...props
}: Omit<ReviewProps, 'target'> & {
  pair: NonNullable<Page['comparison']>
  target: LiveCheckout
  generation: string
  renewal: number
  restart: () => void
  rows: readonly Commit[]
}) {
  const result = useInfiniteQuery(compareQuery(target, generation, renewal, pair))
  const page = result.data?.pages[0]
  const mode = pair.mode ?? 'direct'
  const from = page?.from ?? pair.base
  const to = page?.to ?? pair.tip
  const files = useMemo(
    () => result.data?.pages.flatMap((page) => page.items.map(fileChange)) ?? [],
    [result.data],
  )
  const selected =
    files.find((file) => file.remote?.pathId === pair.pathId) ??
    files.find((file) => file.remote?.previousPathId && file.remote.previousPathId === pair.pathId)
  const chosen = selected ?? files[0]
  const seeking = !!pair.pathId && !selected && result.hasNextPage
  const { fetchNextPage, isFetching, isError } = result
  useEffect(() => {
    if (seeking && !isFetching && !isError) void fetchNextPage()
  }, [seeking, isFetching, isError, fetchNextPage])
  const expired = result.error instanceof ApiError && result.error.code === 'CURSOR_EXPIRED'
  const pagination = result.hasNextPage && !result.isFetchNextPageError && (
    <div className="comparison-more">
      <Button disabled={result.isFetching} onClick={() => void fetchNextPage()}>
        {result.isFetchingNextPage ? 'Loading more files…' : 'Load more files'}
      </Button>
    </div>
  )
  const endpointProps = { target, generation, renewal }
  return (
    <>
      <div className="comparison-header">
        <div className="comparison-endpoints">
          <ComparisonCommit
            {...endpointProps}
            side="From"
            oid={from}
            row={rows.find((row) => row.oid === from)}
          />
          <ComparisonCommit
            {...endpointProps}
            side="To"
            oid={to}
            row={rows.find((row) => row.oid === to)}
          />
        </div>
        <Button
          className="comparison-swap"
          aria-label="Swap"
          title="Swap comparison endpoints"
          disabled={!!pair.auto && !page}
          onClick={() => {
            update({
              comparison: swapComparison(
                { ...pair, pathId: pair.pathId ?? chosen?.remote?.pathId },
                page,
              ),
            })
            props.setPreview(false)
          }}
        >
          <ArrowUpDown aria-hidden="true" />
        </Button>
      </div>
      <div className="comparison-options">
        <NativeSelect
          aria-label="Comparison mode"
          value={mode}
          disabled={!!pair.auto && !page}
          onChange={(event) =>
            update({
              comparison: {
                ...pair,
                base: from,
                tip: to,
                auto: undefined,
                mode: event.target.value === 'merge-base' ? 'merge-base' : 'direct',
                mergeBase: undefined,
              },
            })
          }
        >
          <option value="direct">Direct comparison</option>
          <option value="merge-base">Merge-base review</option>
        </NativeSelect>
        {page && page.bases.length > 1 ? (
          <NativeSelect
            aria-label="Merge base"
            value={page.base ?? ''}
            onChange={(event) => update({ comparison: { ...pair, mergeBase: event.target.value } })}
          >
            <option value="" disabled>
              Choose a merge base
            </option>
            {page.bases.map((base) => (
              <option key={base} value={base}>
                {base}
              </option>
            ))}
          </NativeSelect>
        ) : (
          page?.base && (
            <span>
              Merge base <code title={page.base}>{page.base.slice(0, 12)}</code>
            </span>
          )
        )}
      </div>
      {(!page || result.isError) && (
        <ReadState
          result={result}
          label={result.isFetchNextPageError ? 'more comparison files' : 'comparison'}
          retry={
            expired ? restart : result.isFetchNextPageError ? () => void fetchNextPage() : undefined
          }
        />
      )}
      {page?.status === 'none' && (
        <div className="empty" role="status">
          No common history found.
        </div>
      )}
      {page?.status === 'shallow' && (
        <div className="empty" role="status">
          The shallow checkout has insufficient history to find a merge base.
        </div>
      )}
      {page?.status === 'multiple' && (
        <div className="empty" role="status">
          Multiple merge bases found. Choose a merge base to review changes.
        </div>
      )}
      {page?.status === 'ready' && (
        <FileList
          root={target.path}
          sections={{ Changes: files }}
          chosen={chosen}
          revision={{ oid: to, parent: page.base ?? from, generation }}
          choose={(file) => update({ comparison: { ...pair, pathId: file.remote?.pathId } })}
          preview={props.preview}
          show={() => props.setPreview(true)}
          more={pagination}
        >
          {(file) =>
            seeking && !isError ? (
              <div className="empty" role="status">
                Locating selected file…
              </div>
            ) : (
              file.remote && (
                <RemoteDiff
                  {...props}
                  key={file.remote.comparisonId}
                  target={target}
                  file={file.remote}
                  side={mode === 'direct' ? 'Direct comparison' : 'Merge-base review'}
                  revision={[mode, from, to, page.base].join(':')}
                  snapshot={generation}
                  refreshComparison={restart}
                />
              )
            )
          }
        </FileList>
      )}
    </>
  )
}
