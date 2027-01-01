import { File, FileWarning, Files } from 'lucide-react'
import { EmptyState, ReadError } from '@/components/ReadState'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { NativeSelect } from '@/components/ui/native-select'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Fragment, useMemo, useLayoutEffect, useRef, useState } from 'react'
import { FileIcon } from '@/components/FileIcon'
import { Action, Filter, Icon, IconTooltip } from '@/components/controls'
import { compare, fromHunks } from '@/lib/comparison'
import type { Diff as ApiDiff } from '@repoperch/contracts'
import { diffWordsWithSpace } from 'diff'
import type { Change } from '@/data/model'
import { sourceLine } from './lines'
import type { DiffControls } from './types'

export function Preview({ children, close }: { children: React.ReactNode; close: () => void }) {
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
          if (focused instanceof HTMLInputElement && focused.type !== 'range')
            event.preventDefault()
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

type DiffProps = DiffControls & {
  file: Change
  caption: string
  inline?: boolean
}

export function Diff(props: DiffProps) {
  const [loaded, setLoaded] = useState(false)
  const { file } = props
  if (!loaded && (file.before?.length ?? 0) + (file.after?.length ?? 0) > 80000)
    return (
      <EmptyState
        icon={FileWarning}
        actions={<Button onClick={() => setLoaded(true)}>Load Diff</Button>}
      >
        Changes are too large to display
      </EmptyState>
    )
  return <Patch {...props} />
}

type RemotePatch = {
  data: ApiDiff
  details: React.ReactNode
  context: number
  setContext: (context: number) => void
  ignore: boolean
  setIgnore: (ignore: boolean) => void
}

export function Patch({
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
}: DiffProps & {
  remote?: RemotePatch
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
  if (!patch) return <ReadError>Diff exceeded the comparison limit.</ReadError>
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
          <ToggleGroup
            type="single"
            className="view-switch"
            aria-label="Diff layout"
            value={columns ? 'split' : 'unified'}
            onValueChange={(value) => {
              if (!value) return
              if (value === 'split' && !wide) setPreview(true)
              else if (preview) setPreviewSplit(value === 'split')
              else setSplit(value === 'split')
            }}
          >
            <IconTooltip label="Unified">
              <ToggleGroupItem value="unified" aria-label="Unified">
                <Icon name="list" />
              </ToggleGroupItem>
            </IconTooltip>
            <IconTooltip label="Split">
              <ToggleGroupItem value="split" aria-label="Split" disabled={preview && !wide}>
                <Icon name="split" />
              </ToggleGroupItem>
            </IconTooltip>
          </ToggleGroup>
          <Action
            icon={preview ? 'close' : 'expand'}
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
        {!hunks.length &&
          (ignore && file.before !== file.after ? (
            <EmptyState
              icon={Files}
              actions={<Button onClick={() => setIgnore(false)}>Show exact diff</Button>}
            >
              Whitespace only
            </EmptyState>
          ) : (
            <EmptyState icon={rows.length ? Files : File}>
              {rows.length ? 'No changes' : 'Empty file'}
            </EmptyState>
          ))}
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
