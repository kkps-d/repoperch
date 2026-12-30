import type { Change } from '@/data/model'

export type FileRevision = { oid: string; generation: string; parent?: string; pathId?: string }
export type InspectFileHandler = (file: Change, blame: boolean, revision?: FileRevision) => void
