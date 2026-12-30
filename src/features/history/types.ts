import type { Page } from '@/lib/page'

export type Position = { top: number; left: number }
type Visit = { selection: Partial<Page>; position: Position; inspectorTop: number }
export type HistoryPosition = Position & { trail: Visit[]; renewal: number; visited?: boolean }
