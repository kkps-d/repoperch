import { readRefs } from '../git/refs.ts'
import { navigatorData, type LinkResolver } from '../navigator.ts'
import { observeClone } from '../clones.ts'
import type { ReadContext, ReadRequest } from './context.ts'
import { envelope } from './response.ts'
import { branchQuery, empty } from './validation.ts'

export function createHostReads({ repositories, git }: ReadContext, link: LinkResolver) {
  const { authorized, registered } = repositories

  async function clones({ target, query, signal }: ReadRequest) {
    const { branch } = branchQuery.parse(query)
    const repo = await authorized(registered(target), signal)
    const { data, generation } = await observeClone(git, repo, branch, signal)
    await authorized(repo, signal)
    return envelope(data, repo.checkout.target, generation)
  }

  async function navigator({ target, query, scope, signal }: ReadRequest) {
    empty.parse(query)
    const repo = await authorized(registered(target), signal)
    const refs = await readRefs(git, repo, signal)
    const data = await navigatorData(git, repo, refs, (path) => link(scope, path), signal)
    await authorized(repo, signal)
    return envelope(data, repo.checkout.target, refs.generation)
  }

  return { clones, navigator }
}
