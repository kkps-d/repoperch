import { useContext } from 'react'
import { Icon } from '@/components/controls'
import { saveFile } from '@/lib/save-file'
import { FileIcon } from '@/components/FileIcon'
import { useMenu, copy } from '@/components/Menu'
import type { Change } from '@/data/model'
import { InspectFile } from '@/features/file-history/FileTools'
import { FileStatus } from '@/components/FileStatus'
import type { FileRevision } from '@/features/file-history/types'
import type { ViewMode } from './file-entries'

export function FileRow({
  mode = 'List',
  depth = 0,
  root,
  reveal,
  selectRow,
  open,
  file,
  selected,
  choose,
  preview,
  expanded,
  revision,
}: {
  mode?: ViewMode
  depth?: number
  root: string
  reveal?: () => void
  open?: () => void
  selectRow?: () => void
  file: Change
  selected: boolean
  choose: () => void
  preview?: () => void
  expanded?: boolean
  revision?: FileRevision | ((file: Change) => FileRevision)
}) {
  const menu = useMenu()
  const inspect = useContext(InspectFile)
  const origin = typeof revision === 'function' ? revision(file) : revision
  return (
    <button
      onContextMenu={(event) => {
        if (!selected) selectRow?.()
        menu(event, [
          ['Open', open ?? choose],
          !!inspect &&
            file.status !== '?' && ['Blame/Timeline…', () => inspect(file, true, origin)],
          !!inspect && file.status !== '?' && ['History…', () => inspect(file, false, origin)],
          !!reveal && file.status !== 'D' && ['Show in File Tree', reveal],
          null,
          !file.remote && [
            file.status === 'D' ? 'Save Parent Version…' : 'Save as…',
            () => saveFile(file),
          ],
          ['Copy Path', () => copy(file.path)],
          ['Copy Full Path', () => copy(root + '/' + file.path)],
        ])
      }}
      className={'file-row ' + (selected ? 'chosen' : '')}
      style={mode === 'Tree' ? { paddingLeft: 22 + depth * 14 } : undefined}
      aria-current={selected || undefined}
      aria-expanded={expanded}
      onClick={choose}
      title={file.remote?.previousPath ? file.remote.previousPath + ' → ' + file.path : file.path}
      onKeyDown={(event) => {
        if (event.key === ' ' && preview) {
          event.preventDefault()
          if (open) open()
          else choose()
          preview()
        }
      }}
    >
      {expanded !== undefined && <Icon name={expanded ? 'down' : 'right'} />}
      {file.status && <FileStatus status={file.status} />}
      <FileIcon path={file.path} />
      <span className="truncate">{mode === 'List' ? file.path : file.path.split('/').at(-1)}</span>
      {mode === 'Combined List' && (
        <span className="parent-path truncate">{file.path.split('/').slice(0, -1).join('/')}</span>
      )}
    </button>
  )
}
