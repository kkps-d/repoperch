import { Button } from '@/components/ui/button'
import { useState, useRef, useLayoutEffect } from 'react'
import { Action } from '@/components/controls'
import type { AnyCheckout, Change } from '@/data/model'
import { FileRow } from '@/features/changes/FileRow'
import type { DiffControls } from '@/features/diff/types'
import type { FileRevision } from '@/features/file-history/types'

// Expanding the list should only request patches near the visible part of the inspector.
function InlineDiff({ children, preview }: { children: React.ReactNode; preview: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useLayoutEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: container.current!.closest('.commit-detail'),
      rootMargin: '240px 0px',
    })
    observer.observe(container.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={container} className="commit-inline-diff">
      {(visible || preview) && children}
    </div>
  )
}

export function CommitFiles({
  files,
  comparison,
  open,
  reveal,
  render,
  revision,
  ...props
}: Pick<DiffControls, 'preview' | 'setPreview'> & {
  target: AnyCheckout
  files?: Change[]
  comparison?: React.ReactNode
  open: (file: Change) => void
  reveal?: (file: Change) => void
  render: (
    file: Change,
    preview: boolean,
    setPreview: DiffControls['setPreview'],
  ) => React.ReactNode
  revision?: (file: Change) => FileRevision
}) {
  const [expanded, setExpanded] = useState(new Set<string>())
  const [active, setActive] = useState('')
  const visible = files?.slice(0, 100) ?? []
  const id = (file: Change) => file.remote?.pathId ?? file.path
  const all = visible.every((file) => expanded.has(id(file)))
  function show(file: Change) {
    setExpanded((current) => new Set(current).add(id(file)))
    setActive(id(file))
  }
  return (
    <div
      className="commit-files"
      onKeyDown={(event) => {
        if (!props.preview || event.target instanceof HTMLInputElement) return
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const index = visible.findIndex((file) => id(file) === active)
        const next = visible[index + (event.key === 'ArrowDown' ? 1 : -1)]
        if (next) show(next)
      }}
    >
      <div className="section-title">
        {files && (
          <span>
            {files.length} changed {files.length === 1 ? 'file' : 'files'}
          </span>
        )}
        {comparison}
        {files && visible.length > 1 && (
          <div className="commit-files-actions">
            {files.length > visible.length && (
              <Button onClick={() => open(files[0])}>View all changes</Button>
            )}
            <Button onClick={() => setExpanded(new Set(visible.map(id)))} disabled={all}>
              Expand All
            </Button>
            <Button onClick={() => setExpanded(new Set())} disabled={!expanded.size}>
              Collapse All
            </Button>
          </div>
        )}
      </div>
      {visible.map((file) => {
        const isOpen = expanded.has(id(file))
        const preview = props.preview && active === id(file)
        return (
          <div key={id(file)}>
            <div className="commit-file">
              <FileRow
                root={props.target.path}
                file={file}
                revision={revision}
                selected={false}
                expanded={isOpen}
                reveal={reveal && (() => reveal(file))}
                open={() => show(file)}
                choose={() => {
                  if (!isOpen) show(file)
                  else {
                    const next = new Set(expanded)
                    next.delete(id(file))
                    setExpanded(next)
                  }
                }}
                preview={() => props.setPreview(true)}
              />
              <Action
                icon="changes"
                label={'Open ' + file.path + ' in Changes'}
                click={() => open(file)}
              />
            </div>
            {isOpen && (
              <InlineDiff preview={preview}>
                {render(file, preview, (next) => {
                  setActive(id(file))
                  props.setPreview(next)
                })}
              </InlineDiff>
            )}
          </div>
        )
      })}
    </div>
  )
}
