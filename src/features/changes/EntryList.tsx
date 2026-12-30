import { useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useRef } from 'react'
import type { Change } from '@/data/model'
import type { FileEntry } from './file-entries'

type EntryListProps = {
  entries: FileEntry[]
  selected?: Change
  children: (entry: FileEntry) => React.ReactNode
}

function WindowedRows({ entries, selected, children }: EntryListProps) {
  const content = useRef<HTMLDivElement>(null)
  const list = useVirtualizer({
    count: entries.length,
    getScrollElement: () => content.current?.parentElement ?? null,
    estimateSize: () => 30,
    overscan: 12,
  })
  const position = entries.findIndex((e) => 'file' in e && e.file === selected)
  useLayoutEffect(() => {
    if (position >= 0) list.scrollToIndex(position, { align: 'auto' })
  }, [position, list])
  return (
    <div ref={content} style={{ position: 'relative', height: list.getTotalSize() }}>
      {list.getVirtualItems().map((item) => (
        <div key={item.key} style={{ position: 'absolute', top: item.start, width: '100%' }}>
          {children(entries[item.index])}
        </div>
      ))}
    </div>
  )
}

export function EntryList(props: EntryListProps) {
  return props.entries.length > 150 ? (
    <WindowedRows {...props} />
  ) : (
    props.entries.map(props.children)
  )
}
