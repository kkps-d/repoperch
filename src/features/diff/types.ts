import type { Dispatch, SetStateAction } from 'react'

export type DiffControls = {
  split: boolean
  setSplit: Dispatch<SetStateAction<boolean>>
  preview: boolean
  setPreview: Dispatch<SetStateAction<boolean>>
  diffScroll?: Map<string, { top: number; left: number }>
}
