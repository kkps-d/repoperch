import { z } from 'zod'
import { checkoutSchema } from './checkout.ts'
import { targetSchema } from './common.ts'
const handle = z.string().min(1).max(256)
export const directoryLocationSchema = z.object({
  name: z.string(),
  handle,
  displayPath: z.string(),
})
export const directoryEntrySchema = z.object({
  name: z.string(),
  kind: z.enum(['directory', 'file', 'link', 'other']),
  handle: handle.nullable(),
  candidate: z.boolean(),
  modifiedAt: z.iso.datetime().optional(),
  size: z.int().nonnegative().optional(),
})
export const locationsSchema = z.object({ items: z.array(directoryLocationSchema).max(256) })
export const directorySchema = z.object({
  location: directoryLocationSchema,
  breadcrumbs: z.array(directoryLocationSchema),
  parent: directoryLocationSchema.nullable(),
  items: z.array(directoryEntrySchema).max(250),
  nextCursor: handle.nullable(),
})
export const inspectionSchema = z.object({
  checkout: z.lazy(() => checkoutSchema),
  linked: z.array(directoryLocationSchema),
  branch: z.string().min(1).optional(),
  remote: z.string().min(1).optional(),
})
export const browseInputSchema = z.strictObject({
  handle,
  hidden: z.boolean().optional(),
  cursor: handle.optional(),
})
export const inspectInputSchema = z.strictObject({ handle })
export const forgetInputSchema = z.strictObject({ target: z.lazy(() => targetSchema) })
export type DirectoryLocation = z.infer<typeof directoryLocationSchema>
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>
export type Directory = z.infer<typeof directorySchema>
export type Inspection = z.infer<typeof inspectionSchema>
export type BrowseInput = z.infer<typeof browseInputSchema>
