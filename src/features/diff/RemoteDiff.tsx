import { FileWarning } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { useState } from 'react'
import { FileIcon } from '@/components/FileIcon'
import { Action } from '@/components/controls'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { diffQuery, snapshotQuery, targetKey } from '@/data/queries'
import { ApiError } from '@/data/live'
import { EmptyState, ReadState, useDelayedPending, useRetainedRead } from '@/components/ReadState'
import { ImageDiff } from './ImageDiff'
import type { Change as ApiChange } from '@repoperch/contracts'
import type { LiveCheckout } from '@/data/model'
import { Patch, Preview } from './Diff'
import type { DiffControls } from './types'

type RemoteDiffProps = DiffControls & {
  target: LiveCheckout
  file: ApiChange
  side: string
  snapshot: string
  refreshComparison?: () => void
  revision?: string
  inline?: boolean
}

export function RemoteDiff({
  target,
  file,
  side,
  snapshot,
  refreshComparison,
  revision,
  ...props
}: RemoteDiffProps) {
  const [context, setContext] = useState(3)
  const [ignore, setIgnore] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [pair, setPair] = useState('')
  const client = useQueryClient()
  const pairs = file.conflictPairs ?? []
  const pairKey = (item: (typeof pairs)[number]) => JSON.stringify([item.left, item.right])
  const comparisonId =
    pairs.find((item) => pairKey(item) === pair)?.comparisonId ?? file.comparisonId
  // Review keys this component by checkout-scoped path ID and side. Keep the
  // same pane mounted across snapshot changes so refresh preserves its view.
  const working = ['Unstaged', 'Staged', 'Conflicts', 'Local Changes'].includes(side)
  const result = useQuery({
    ...diffQuery(target, { comparisonId, snapshot, context, ignore, expanded }),
  })
  // Keep context and whitespace changes in the existing reader. Pinned diffs must
  // also match the exact revision and comparison, even when the path is the same.
  const scope = JSON.stringify([
    targetKey(target),
    revision,
    side,
    file.pathId,
    pair,
    working ? null : [snapshot, comparisonId],
  ])
  const data = useRetainedRead(scope, result.data)
  const updating = useDelayedPending(!!data && result.isFetching && !result.isError)
  const caption = data
    ? (data.left?.label ?? 'Empty') + ' → ' + (data.right?.label ?? 'Empty')
    : side
  const path = file.previousPath ? file.previousPath + ' → ' + file.displayPath : file.displayPath
  const modes =
    file.oldMode !== file.newMode && (file.oldMode ?? '—') + ' → ' + (file.newMode ?? '—')
  const compactHeader =
    (props.inline && !props.preview && data?.kind === 'text') ||
    (data?.kind === 'image' && pairs.length < 2)
  const details =
    compactHeader && !modes && !data?.truncated ? null : (
      <div className="diff-info">
        <span>{side}</span>

        {modes && <code>{modes}</code>}
        {pairs.length > 1 && (
          <NativeSelect
            aria-label="Conflict comparison"
            value={comparisonId}
            onChange={(event) => {
              const selected = pairs.find((item) => item.comparisonId === event.target.value)
              if (selected) setPair(pairKey(selected))
            }}
          >
            {pairs.map((item) => (
              <option key={item.comparisonId} value={item.comparisonId}>
                {item.left} → {item.right}
              </option>
            ))}
          </NativeSelect>
        )}
        {data?.truncated && (
          <>
            <span>Diff truncated</span>
            {!expanded && <Button onClick={() => setExpanded(true)}>Load Diff</Button>}
          </>
        )}
      </div>
    )
  const stale = result.error instanceof ApiError && result.error.code === 'SNAPSHOT_CHANGED'
  const expired =
    result.error instanceof ApiError &&
    ['INVALID_QUERY', 'CURSOR_EXPIRED'].includes(result.error.code)
  const retry =
    (expired || stale) && refreshComparison
      ? refreshComparison
      : stale
        ? () =>
            void client.invalidateQueries({
              queryKey: snapshotQuery(target).queryKey,
            })
        : undefined
  const updatingNotice = updating && (
    <span className="diff-updating" role="status">
      Updating…
    </span>
  )
  const error = (result.isError || !data) && (
    <ReadState result={result} label="diff" retry={retry} cached={!!data} />
  )
  if (data?.kind === 'text') {
    return (
      <Patch
        {...props}
        scrollKey={JSON.stringify([revision, side, file.pathId, pair])}
        file={{
          path,
          status: '',
          before: data.before ?? undefined,
          after: data.after ?? undefined,
        }}
        caption={caption}
        remote={{
          data,
          context,
          setContext,
          ignore,
          setIgnore,
          details: (
            <>
              {updatingNotice}
              {details}
              {error}
            </>
          ),
        }}
      />
    )
  }
  const content = (
    <section className={'diff ' + (props.preview ? 'preview' : '')}>
      <div className="diff-head">
        <FileIcon path={file.displayPath} />
        <strong className="truncate" title={path}>
          {path}
        </strong>
        <span className="caption">{caption}</span>
        {props.preview ? (
          <Action icon="close" label="Close preview" click={() => props.setPreview(false)} />
        ) : !props.inline ? (
          <Action icon="expand" label="Open preview" click={() => props.setPreview(true)} />
        ) : null}
      </div>
      {updatingNotice}
      {details}
      {error}
      {data?.kind === 'image' && data.images && (
        <ImageDiff
          data={data}
          images={data.images}
          openPreview={props.inline && !props.preview ? () => props.setPreview(true) : undefined}
        />
      )}
      {data && data.kind !== 'image' && (
        <>
          <EmptyState
            icon={FileWarning}
            actions={
              data.kind === 'large' &&
              !expanded &&
              !data.truncated && <Button onClick={() => setExpanded(true)}>Load Diff</Button>
            }
          >
            {data.kind === 'mode'
              ? 'Mode change'
              : data.kind === 'large'
                ? 'File too large'
                : data.kind}
          </EmptyState>
          {data.kind !== 'mode' && (
            <div className="scroll">
              {[data.left, data.right].map(
                (endpoint, index) =>
                  endpoint && (
                    <div key={index} className="diff-metadata">
                      {endpoint.label}
                      {endpoint.bytes !== null &&
                        ' · ' + endpoint.bytes.toLocaleString() + ' bytes'}
                      {data.kind !== 'binary' && data.kind !== 'large' && (
                        <pre>{(index === 0 ? data.before : data.after) ?? endpoint.version}</pre>
                      )}
                    </div>
                  ),
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
  return props.preview ? (
    <Preview close={() => props.setPreview(false)}>{content}</Preview>
  ) : (
    content
  )
}
