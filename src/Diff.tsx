import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { NativeSelect } from '@/components/ui/native-select'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Fragment, useMemo, useLayoutEffect, useRef, useState } from 'react'
import { FileIcon } from './FileIcon'
import { Action, Filter } from './controls'
import { compare, fromHunks } from './comparison'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { diffQuery, snapshotQuery } from './data/queries'
import { ApiError } from './data/live'
import { ReadState } from './ReadState'
import { ImageDiff } from './ImageDiff'
import type { Change as ApiChange, Diff as ApiDiff } from '@forkette/contracts'
import type { LiveCheckout } from './data/model'
import { diffWordsWithSpace } from 'diff'
import type { Change } from './data/model'
import type { Props } from './Review'
// Lightweight highlighting for the TypeScript samples in the fixture adapter.
const tokens =
  /(\/\/.*|'[^']*'|"[^"]*"|\b(?:const|export|interface|return|function|import|from|await|if)\b|\b(?:string|number|Options|Partial)\b|\b\d+\b)/g
export function sourceLine(path: string, text: string) {
  if (!path.endsWith('.ts')) return text
  return text.split(tokens).map((token, index) => {
    if (index % 2 === 0) return token
    let color = 'var(--syntax-keyword)'
    if (token.startsWith('//')) color = 'var(--syntax-comment)'
    else if (/^['"]/.test(token)) color = 'var(--syntax-string)'
    else if (/^\d/.test(token)) color = 'var(--warning-foreground)'
    else if (/^(string|number|Options|Partial)$/.test(token)) color = 'var(--syntax-type)'
    return (
      <span key={index} style={{ color }}>
        {token}
      </span>
    )
  })
}
export function lines(text?: string) {
  if (!text) return []
  const result = text.split(/\r?\n/)
  if (result.at(-1) === '') result.pop()
  return result
}
function Preview({ children, close }: { children: React.ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDivElement>(null)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        ref={dialog}
        className="file-preview"
        overlayClassName="overlay file-preview-overlay"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          dialog.current?.focus()
        }}
        onEscapeKeyDown={(event) => {
          const focused = document.activeElement
          if (focused instanceof HTMLInputElement && focused.type !== 'range') event.preventDefault()
        }}
        onKeyDown={(event) => {
          if (event.key === ' ' && event.target === event.currentTarget) {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
      >
        <DialogTitle className="sr-only">File preview</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  )
}
export function Diff(
  props: Pick<Props, 'split' | 'setSplit' | 'preview' | 'setPreview'> & {
    file: Change
    caption: string
    inline?: boolean
  },
) {
  const [loaded, setLoaded] = useState(false)
  const { file } = props
  if (!loaded && (file.before?.length ?? 0) + (file.after?.length ?? 0) > 80000)
    return (
      <div className="empty">
        Changes are too large to display
        <Button onClick={() => setLoaded(true)}>Load Diff</Button>
      </div>
    )
  return <Patch {...props} />
}

type RemoteProps = Pick<Props, 'split' | 'setSplit' | 'preview' | 'setPreview' | 'diffScroll'> & {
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
}: RemoteProps) {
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
    placeholderData: working ? (prior) => prior : undefined,
  })
  const data = result.data
  const caption = data
    ? (data.left?.label ?? 'Empty') + ' → ' + (data.right?.label ?? 'Empty')
    : side
  const path = file.previousPath ? file.previousPath + ' → ' + file.displayPath : file.displayPath
  const modes =
    file.oldMode !== file.newMode && (file.oldMode ?? '—') + ' → ' + (file.newMode ?? '—')
  const compactHeader =
    (props.inline && !props.preview && data?.kind === 'text') ||
    (data?.kind === 'image' && pairs.length < 2 && !result.isPlaceholderData)
  const details =
    compactHeader && !modes && !data?.truncated ? null : (
      <div className="diff-info">
        <span>{side}</span>
        {result.isPlaceholderData && <span role="status">Updating…</span>}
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
  const error = (result.isError || !data) && (
    <ReadState result={result} label="diff" retry={retry} />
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
        ) : data?.kind === 'image' && !props.inline ? (
          <Action icon="expand" label="Open preview" click={() => props.setPreview(true)} />
        ) : null}
      </div>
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
          <div className="empty">
            {data.kind === 'mode'
              ? 'Mode change'
              : data.kind === 'large'
                ? 'File too large'
                : data.kind}
            {data.kind === 'large' && !expanded && !data.truncated && (
              <Button onClick={() => setExpanded(true)}>Load Diff</Button>
            )}
          </div>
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

type RemotePatch = {
  data: ApiDiff
  details: React.ReactNode
  context: number
  setContext: (context: number) => void
  ignore: boolean
  setIgnore: (ignore: boolean) => void
}

function Patch({
  file,
  caption,
  inline,
  split,
  setSplit,
  preview,
  setPreview,
  remote,
  diffScroll,
  scrollKey,
}: Parameters<typeof Diff>[0] & {
  remote?: RemotePatch
  diffScroll?: Props['diffScroll']
  scrollKey?: string
}) {
  const [wrap, setWrap] = useState<boolean>(),
    [whole, setWhole] = useState(false),
    [localIgnore, setLocalIgnore] = useState(false),
    [spaces, setSpaces] = useState(false)
  const [find, setFind] = useState(false),
    [query, setQuery] = useState(''),
    [localContext, setLocalContext] = useState(3)
  const { context, setContext, ignore, setIgnore } = remote ?? {
    context: localContext,
    setContext: setLocalContext,
    ignore: localIgnore,
    setIgnore: setLocalIgnore,
  }
  const [wide, setWide] = useState(true),
    [previewSplit, setPreviewSplit] = useState(true)
  const [line, setLine] = useState(''),
    [index, setIndex] = useState(0)
  const pane = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ old: number; text: string; offset: number } | null>(null)
  const patch = useMemo(
    () =>
      remote ? fromHunks(remote.data, whole) : compare(file.before, file.after, ignore, context),
    [file.before, file.after, ignore, context, remote?.data, whole],
  )
  useLayoutEffect(() => {
    const saved = scrollKey && diffScroll?.get(scrollKey)
    const el = pane.current
    if (saved && el) {
      el.scrollTop = saved.top
      el.scrollLeft = saved.left
    }
  }, [scrollKey, diffScroll, preview])
  useLayoutEffect(() => {
    const el = pane.current
    if (!el) return
    const measure = () => setWide(el.clientWidth >= 500)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [preview, !!patch])
  const active = Math.max(0, Math.min(index, (patch?.hunks.length ?? 1) - 1))
  useLayoutEffect(() => {
    const el = pane.current
    const saved = anchor.current
    if (!el || !saved || patch?.left[saved.old - 1] !== saved.text) return
    const row = el.querySelector<HTMLElement>('[data-context="' + saved.old + '"]')
    if (row)
      el.scrollTop +=
        row.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.offset
  }, [patch])
  useLayoutEffect(() => {
    if (find) pane.current?.parentElement?.querySelector('input')?.focus()
  }, [find])
  if (!patch) return <div className="empty">Diff exceeded the comparison limit.</div>
  const { left, right, rows, hunks, added, removed } = patch
  const columns = wide && (preview ? previewSplit : !inline && split)
  function jump(to: number) {
    const el = pane.current
    const target = el?.querySelector<HTMLElement>('[data-hunk="' + to + '"]')
    if (!el || !target) return
    setIndex(to)
    el.scrollTop = target.offsetTop
  }
  function hit(direction: number) {
    const all = Array.from(pane.current?.querySelectorAll<HTMLElement>('.hit') ?? [])
    if (!all.length) return
    const n = all.findIndex((item) => item.classList.contains('marked'))
    const el =
      all[n < 0 ? (direction > 0 ? 0 : all.length - 1) : (n + direction + all.length) % all.length]
    setLine(el.dataset.line!)
    el.scrollIntoView({ block: 'center' })
  }
  function code(i: number, side: 'old' | 'next' | 'both') {
    const row = rows[i],
      old = side === 'next' ? undefined : row.old,
      next = side === 'old' ? undefined : row.next
    if (!old && !next) return <div className="padding-cell" />
    const sign = !row.changed ? '' : old ? '-' : '+'
    const raw = next ? right[next - 1] : left[old! - 1]
    const text = raw.replace(/\n$/, '')
    const id = next ? 'n' + next : 'o' + old
    const show = (value: string) =>
      sourceLine(file.path, spaces ? value.replaceAll(' ', '·').replaceAll('\t', '→   ') : value)
    let content: React.ReactNode = show(text)
    if (row.changed && row.old && row.next && text.length < 2000) {
      const parts = diffWordsWithSpace(
        left[row.old - 1].replace(/\n$/, ''),
        right[row.next - 1].replace(/\n$/, ''),
        { timeout: 8 },
      )
      if (parts)
        content = parts
          .filter((p) => (old ? !p.added : !p.removed))
          .map((p, k) => (
            <span key={k} className={p.added || p.removed ? 'word-change' : ''}>
              {show(p.value)}
            </span>
          ))
    }
    const gutter = (num?: number) => (
      <button tabIndex={-1} className="gutter" onClick={() => setLine(id)}>
        {num}
      </button>
    )
    return (
      <div
        key={id}
        data-line={id}
        data-context={!row.changed ? row.old : undefined}
        className={
          'line ' +
          (sign === '+' ? 'add' : sign === '-' ? 'remove' : '') +
          (query && text.toLowerCase().includes(query.toLowerCase()) ? ' hit' : '') +
          (line === id ? ' marked' : '')
        }
      >
        {side !== 'next' && gutter(old)}
        {side !== 'old' && gutter(next)}
        <span>{sign}</span>
        <code>
          {content}
          {!raw.endsWith('\n') && (
            <small className="no-eol" title="No newline at end of file">
              {' '}
              ↵̸
            </small>
          )}
        </code>
      </div>
    )
  }
  function block(start: number, end: number) {
    const result = []
    for (let i = start; i < end; i++) {
      if (columns)
        result.push(
          <div key={i} className="pair">
            {code(i, 'old')}
            {code(i, 'next')}
          </div>,
        )
      else if (!rows[i].changed) result.push(code(i, 'both'))
      else {
        let j = i
        while (j < end && rows[j].changed) j++
        for (let k = i; k < j; k++) if (rows[k].old) result.push(code(k, 'old'))
        for (let k = i; k < j; k++) if (rows[k].next) result.push(code(k, 'next'))
        i = j - 1
      }
    }
    return result
  }
  const wrapping = wrap ?? columns
  const minColumn =
    columns && !wrapping
      ? rows.reduce(
          (width, row) =>
            Math.max(
              width,
              left[(row.old ?? 0) - 1]?.length ?? 0,
              right[(row.next ?? 0) - 1]?.length ?? 0,
            ),
          0,
        )
      : 0
  const content = (
    <section
      className={'diff ' + (preview ? 'preview' : '')}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) {
          if (e.key === 'Enter') hit(e.shiftKey ? -1 : 1)
          if (e.key === 'Escape') {
            e.stopPropagation()
            setQuery('')
            setFind(false)
            pane.current?.focus()
          }
          return
        }
        if (e.key === '/') {
          e.preventDefault()
          setFind(true)
        }
        if (e.ctrlKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          jump(active + (e.key === 'ArrowUp' ? -1 : 1))
        }
      }}
    >
      <div className="diff-head">
        <FileIcon path={file.path} />
        <strong className="truncate" title={file.path}>
          {file.path}
        </strong>
        <span className="caption">{caption}</span>
        <div className="actions">
          <Action
            icon="find"
            label="Find in diff"
            active={find}
            click={() => {
              setQuery('')
              setFind(!find)
            }}
          />
          <div className="view-switch">
            <Action
              icon="list"
              label="Unified"
              active={!columns}
              click={() => (preview ? setPreviewSplit(false) : setSplit(false))}
            />
            <Action
              icon="split"
              label="Split"
              active={columns}
              disabled={preview && !wide}
              click={() =>
                wide ? (preview ? setPreviewSplit(true) : setSplit(true)) : setPreview(true)
              }
            />
          </div>
          <Action
            icon="expand"
            label={preview ? 'Close preview' : 'Open preview'}
            click={() => setPreview(!preview)}
          />
        </div>
      </div>
      {remote?.details}
      <div className="diff-info">
        <span className="added">+{added}</span>
        <span className="removed">−{removed}</span>
        <Action
          icon="up"
          label="Previous change"
          disabled={!active}
          click={() => jump(active - 1)}
        />
        <span>
          {hunks.length ? active + 1 : 0} / {hunks.length}
        </span>
        <Action
          icon="down"
          label="Next change"
          disabled={active + 1 >= hunks.length}
          click={() => jump(active + 1)}
        />
        <NativeSelect
          title="Context lines"
          aria-label="Context lines"
          value={context}
          onChange={(e) => {
            setIndex(0)
            setContext(+e.target.value)
          }}
        >
          {[0, 3, 6, 12].map((n) => (
            <option key={n} value={n}>
              ±{n}
            </option>
          ))}
        </NativeSelect>
        <Toggle
          title="Ignore whitespace"
          pressed={ignore}
          onPressedChange={() => {
            setIndex(0)
            setIgnore(!ignore)
          }}
        >
          Ignore whitespace
        </Toggle>
        <Toggle
          title="Show whitespace"
          aria-label="Show whitespace"
          pressed={spaces}
          onPressedChange={setSpaces}
        >
          ¶
        </Toggle>
        <Toggle pressed={whole} onPressedChange={setWhole}>
          Whole file
        </Toggle>
        <Toggle pressed={wrapping} onPressedChange={setWrap}>
          Wrap
        </Toggle>
      </div>
      {find && <Filter placeholder="Find in diff" value={query} update={setQuery} />}
      <div
        tabIndex={0}
        ref={pane}
        className={'code scroll ' + (wrapping ? 'wrap' : '')}
        style={
          {
            '--column-width': minColumn ? 'calc(' + minColumn + 'ch + 85px)' : '0px',
          } as React.CSSProperties
        }
        onScroll={(e) => {
          const el = e.currentTarget
          if (diffScroll && scrollKey) {
            diffScroll.delete(scrollKey)
            diffScroll.set(scrollKey, { top: el.scrollTop, left: el.scrollLeft })
            if (diffScroll.size > 24) diffScroll.delete(diffScroll.keys().next().value!)
          }
          anchor.current = null
          if (el.scrollHeight <= el.clientHeight + 1) return
          if (remote && el.scrollTop > 0) {
            // Anchor to the index line, which survives insertions above it.
            const bounds = el.getBoundingClientRect()
            for (let y = bounds.top + 6; y < bounds.bottom; y += 16) {
              const row = document
                .elementFromPoint(bounds.left + 12, y)
                ?.closest<HTMLElement>('[data-context]')
              if (!row || !el.contains(row)) continue
              const old = Number(row.dataset.context)
              anchor.current = {
                old,
                text: left[old - 1],
                offset: row.getBoundingClientRect().top - bounds.top,
              }
              break
            }
          }
          const pos =
            Array.from(el.querySelectorAll<HTMLElement>('[data-hunk]')).filter(
              (n) => n.offsetTop <= el.scrollTop + 2,
            ).length - 1
          setIndex(
            el.scrollTop + el.clientHeight >= el.scrollHeight - 1
              ? hunks.length - 1
              : Math.max(0, pos),
          )
        }}
      >
        {!hunks.length && (
          <div className="empty">
            {ignore && file.before !== file.after ? (
              <Button onClick={() => setIgnore(false)}>Whitespace only · Show exact diff</Button>
            ) : rows.length ? (
              'No changes'
            ) : (
              'Empty file'
            )}
          </div>
        )}
        {hunks.map((h, i) => (
          <Fragment key={h.start}>
            {whole && block(hunks[i - 1]?.end ?? 0, h.start)}
            <div className="hunk-anchor" data-hunk={i} />
            <div className={'hunk ' + (i === active ? 'current-hunk' : '')}>{h.label}</div>
            {block(h.start, h.end)}
          </Fragment>
        ))}
        {whole && block(hunks.at(-1)?.end ?? 0, rows.length)}
      </div>
      {preview && <div className="preview-help">Space to close · ↑ ↓ to move between files</div>}
    </section>
  )
  return preview ? <Preview close={() => setPreview(false)}>{content}</Preview> : content
}
