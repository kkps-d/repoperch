import { z } from 'zod'

export const cloneMemberSchema = z.strictObject({
  host: z.string().min(1).max(128),
  repo: z.string().min(1).max(128),
  branch: z.string().min(1).max(4096).nullable(),
  remote: z.string().min(1).max(1024).nullable(),
  match: z.string().min(1).max(4096).nullable(),
})
export type CloneMember = z.infer<typeof cloneMemberSchema>

export const cloneRepoKey = ({ host, repo }: Pick<CloneMember, 'host' | 'repo'>) =>
  JSON.stringify([host, repo])

const groupSchema = z.strictObject({
  id: z.string().min(1).max(128),
  members: z.array(cloneMemberSchema).min(2),
})
const pairSchema = z.tuple([cloneMemberSchema, cloneMemberSchema])
export type CloneGroup = z.infer<typeof groupSchema>
export type ClonePair = z.infer<typeof pairSchema>

export const cloneGroupsSchema = z
  .strictObject({
    revision: z.int().nonnegative(),
    groups: z.array(groupSchema),
    dismissed: z.array(pairSchema),
  })
  .refine(({ groups, dismissed }) => {
    const ids = new Set(groups.map((group) => group.id))
    const members = groups.flatMap((group) => group.members)
    const repos = new Set(members.map(cloneRepoKey))
    return (
      ids.size === groups.length &&
      repos.size === members.length &&
      dismissed.every(([a, b]) => cloneRepoKey(a) !== cloneRepoKey(b))
    )
  }, 'Each repository can belong to only one group.')
export type CloneGroups = z.infer<typeof cloneGroupsSchema>
