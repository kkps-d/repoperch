import { z } from 'zod'
import { oidSchema, sideSchema, targetSchema } from '@forkette/contracts'
import { ReadError } from '../git/index.ts'
export const empty = z.strictObject({})
const id = z.string().regex(/^[a-f0-9]{64}$/)
export const integer = (min: number, max: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(min).max(max))
const paging = {
  cursor: id.optional(),
  limit: integer(1, 250).default(100),
}
export const changesQuery = z.strictObject({
  ...paging,
  side: sideSchema,
  snapshot: id,
  filter: z.string().max(256).optional(),
})
export const diffQuery = z.strictObject({
  comparisonId: id,
  context: integer(0, 100).default(3),
  whitespace: z.enum(['exact', 'ignore']).default('exact'),
  size: z.enum(['normal', 'expanded']).default('normal'),
})
export const historyQuery = z
  .strictObject({ ...paging, stash: oidSchema.optional() })
  .refine((q) => !(q.cursor && q.stash))
export const commitParams = targetSchema.extend({ oid: oidSchema })
export const commitQuery = z.strictObject({ generation: id.optional() })
export const commitChangesQuery = z.strictObject({
  ...paging,
  ...commitQuery.shape,
  parent: integer(1, 65535).optional(),
})
const revisionFile = { generation: id, oid: oidSchema, pathId: id }
export const treeQuery = z.strictObject({
  ...revisionFile,
  ...paging,
  pathId: id.optional(),
})
export const blobQuery = z.strictObject(revisionFile)
export const fileHistoryQuery = z.strictObject({ ...revisionFile, ...paging })
export const blameQuery = z.strictObject({ ...revisionFile, ...paging })
export const invalid = () => new ReadError(400, 'INVALID_QUERY', 'Invalid request parameters.')
export const repositoriesQuery = z.strictObject(paging)
export const branchQuery = z.strictObject({ branch: z.string().max(4096).optional() })
