import type { Directory, DirectoryEntry, DirectoryLocation } from '@repoperch/contracts'
import type { ReactNode } from 'react'

export type PickerSelection = {
  name: string
  handle: string
  displayPath: string
  kind: 'directory' | 'file'
  entry?: DirectoryEntry
}

export type PickerSource = {
  locations(signal: AbortSignal): Promise<DirectoryLocation[]>
  browse(
    input: { handle: string; hidden: boolean; cursor?: string },
    signal: AbortSignal,
  ): Promise<Directory>
}

export type PickerPreview = {
  kind: string
  details: [string, ReactNode][]
  links?: DirectoryLocation[]
  icon?: ReactNode
}

type PickerMode =
  | { mode: 'file' | 'folder'; inspect?: never }
  | {
      mode: 'repository'
      inspect: (selection: PickerSelection, signal: AbortSignal) => Promise<PickerPreview>
    }

export type FilePickerProps = PickerMode & {
  source: PickerSource
  onConfirm: (selection: PickerSelection, signal: AbortSignal) => Promise<void>
  onCancel: () => void
  confirmLabel?: string
}
