import { z } from 'zod'
import { changeSchema } from './changes.ts'
import { oidSchema } from './history.ts'

const handle = z.string().regex(/^[a-f0-9]{64}$/)
const file = z.object({
  pathId: handle,
  displayPath: z.string(),
  oid: oidSchema,
  mode: z.string().regex(/^\d{6}$/),
})
const treeEntry = file.extend({
  name: z.string(),
  kind: z.enum(['tree', 'file', 'symlink', 'submodule']),
  directoryPathIds: z.array(handle),
})
export const treePageSchema = z.object({
  items: z.array(treeEntry),
  nextCursor: handle.nullable(),
})
export const revisionBlobSchema = file.extend({
  kind: z.enum(['text', 'binary', 'large', 'symlink', 'submodule', 'lfs']),
  bytes: z.int().nonnegative().nullable(),
  text: z.string().nullable(),
})
const attribution = z.object({
  oid: oidSchema,
  pathId: handle,
  displayPath: z.string(),
  author: z.string(),
  authoredAt: z.iso.datetime(),
  subject: z.string(),
})
const fileRevision = attribution.extend({
  previousPath: z.string().optional(),
  previousPathId: handle.optional(),
  kind: changeSchema.shape.kind,
  parentOid: oidSchema.optional(),
  comparisonId: handle.optional(),
  change: changeSchema.optional(),
})
export const fileHistoryPageSchema = z.object({
  items: z.array(fileRevision),
  nextCursor: handle.nullable(),
  incomplete: z.boolean(),
})
const blameLine = attribution.extend({
  line: z.int().positive(),
  originalLine: z.int().positive(),
  boundary: z.boolean(),
  text: z.string(),
})
export const blamePageSchema = z.object({
  items: z.array(blameLine),
  nextCursor: handle.nullable(),
})
export type TreeEntry = z.infer<typeof treeEntry>
export type TreePage = z.infer<typeof treePageSchema>
export type RevisionBlob = z.infer<typeof revisionBlobSchema>
export type FileRevision = z.infer<typeof fileRevision>
export type FileHistoryPage = z.infer<typeof fileHistoryPageSchema>
export type BlameLine = z.infer<typeof blameLine>
export type BlamePage = z.infer<typeof blamePageSchema>
