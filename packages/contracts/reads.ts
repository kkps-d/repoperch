// Server-only route metadata. The browser imports the root contracts entry.
import type { z } from 'zod'
import {
  avatarHashesSchema,
  navigatorSchema,
  commitDetailSchema,
  historyPageSchema,
  searchPageSchema,
} from './history.ts'
import { comparePageSchema, compareWorkingPageSchema } from './comparison.ts'
import {
  treePageSchema,
  revisionBlobSchema,
  fileHistoryPageSchema,
  blamePageSchema,
} from './files.ts'
import { cloneSchema } from './clones.ts'
import { changeSchema } from './changes.ts'
import { statisticsSchema } from './statistics.ts'
import { diffSchema } from './diff.ts'
import { statusSchema } from './checkout.ts'
import { pageSchema } from './common.ts'
import type { ReadResource } from './protocol.ts'

export const reads = {
  navigator: { path: '/navigator', response: navigatorSchema },
  clones: { path: '/clones', response: cloneSchema },
  status: { path: '/status', response: statusSchema },
  changes: { path: '/changes', response: pageSchema(changeSchema) },
  history: { path: '/history', response: historyPageSchema },
  avatars: { path: '/avatars', response: avatarHashesSchema },
  search: { path: '/search', response: searchPageSchema },
  compare: { path: '/compare', response: comparePageSchema },
  'compare-working': { path: '/compare-working', response: compareWorkingPageSchema },
  statistics: { path: '/statistics', response: statisticsSchema },
  tree: { path: '/tree', response: treePageSchema },
  blob: { path: '/blob', response: revisionBlobSchema },
  'file-history': { path: '/file-history', response: fileHistoryPageSchema },
  blame: { path: '/blame', response: blamePageSchema },
  commit: { path: '/commits/:oid', response: commitDetailSchema },
  commitChanges: { path: '/commits/:oid/changes', response: pageSchema(changeSchema) },
  diff: { path: '/diff', response: diffSchema },
} as const satisfies Record<ReadResource, { path: string; response: z.ZodType }>
