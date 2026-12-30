import type { FileHistoryPage, FileRevision } from '@repoperch/contracts'
import { ReadError, unavailable } from '../git/index.ts'
import { metadata } from '../git/metadata.ts'
import { rawChanges } from '../git/raw-changes.ts'
import type { Pair } from '../changes/status.ts'
import type { FileContext, Input, Paging, HistoryOffset } from './reader.ts'
import { lookup, width, type Entry } from './revision.ts'
const MiB = 1024 * 1024

export function fileHistoryReader({ git, history, cursor, next, key }: FileContext) {
  async function fileHistory(
    input: Input,
    initialPath: Buffer,
    query: Paging,
  ): Promise<FileHistoryPage> {
    const { repo, traversal, signal } = input
    const id = key(input, 'file history', initialPath, query.limit)
    const state = cursor(id, query.cursor) as HistoryOffset | undefined
    let oid: string | undefined = state?.oid ?? input.oid
    let path = state?.path ?? initialPath
    let incomplete = false
    const matches: Omit<FileRevision, 'author' | 'authoredAt' | 'subject'>[] = []
    const pairs = new Map<string, Pair>()
    let more = true
    // Compare complete trees for rename detection and match raw path bytes.
    // Stop each batch at a merge, where the next parent may change.
    for (let scanned = 0; oid && scanned < 256 && more;) {
      const batch: { oid: string; parents: string[] }[] = []
      while (oid && batch.length < 16) {
        if (traversal.shallow.has(oid)) {
          incomplete = true
          oid = undefined
          break
        }
        const position = traversal.positions.get(oid)
        if (position === undefined) {
          incomplete = true
          oid = undefined
          break
        }
        const [, ...parents] = traversal.order[position].split(' ')
        const [parent] = parents
        if (parent && !traversal.positions.has(parent)) {
          incomplete = true
          oid = undefined
          break
        }
        batch.push({ oid, parents })
        oid = parent
        if (parents.length > 1) break
      }
      if (!batch.length) break
      scanned += batch.length
      const output = await git(
        repo.root,
        [
          'diff-tree',
          '--stdin',
          '--root',
          '-r',
          '-m',
          '--first-parent',
          '--raw',
          '-z',
          '--no-ext-diff',
          '--no-textconv',
          '--ignore-submodules=none',
          '--find-renames',
          '-l1000',
          '--abbrev=' + width(repo),
          '--',
        ],
        8 * MiB,
        signal,
        { input: batch.map((commit) => commit.oid).join('\n') + '\n' },
      )
      const parentsByOid = new Map(batch.map((commit) => [commit.oid, commit.parents]))
      let matchedOid: string | undefined
      for (const record of rawChanges(output, width(repo))) {
        if (record.oid === matchedOid || !record.path.equals(path)) continue
        matchedOid = record.oid
        const parents = parentsByOid.get(record.oid)
        if (!parents) throw unavailable()
        const [parentOid, ...otherParents] = parents
        // If a merge takes the file unchanged from another parent, take
        // that history. Record a merge that resolves the file differently.
        let selectedParent: string | undefined
        for (const parent of otherParents.slice(0, 32)) {
          if (!traversal.positions.has(parent)) continue
          let entry: Entry | undefined
          try {
            entry = await lookup(git, { ...input, oid: parent }, path)
          } catch (error) {
            if (!(error instanceof ReadError) || error.code !== 'PATH_MISSING') throw error
          }
          if (
            (entry?.oid === record.newId && entry.mode === record.newMode) ||
            (!entry && record.newMode === '000000')
          ) {
            selectedParent = parent
            break
          }
        }
        if (selectedParent) {
          oid = selectedParent
          break
        }
        const { change, pair } = history.fileChange(traversal, parentOid ? '1' : '', record)
        const { pathId, displayPath, previousPath, previousPathId, kind, comparisonId } = change
        matches.push({
          oid: record.oid,
          pathId,
          displayPath,
          previousPath,
          previousPathId,
          kind,
          parentOid,
          comparisonId,
          change,
        })
        pairs.set(comparisonId, pair)
        if (record.kind === 'R' && record.previous) path = record.previous
        if (kind === 'add' || kind === 'copy' || matches.length === query.limit) {
          oid = kind === 'add' || kind === 'copy' ? undefined : parentOid
          // The next request will report a boundary if it has not reached it yet.
          if (oid || kind === 'add' || kind === 'copy') incomplete = false
          more = false
          break
        }
      }
    }
    const fields = matches.length
      ? await metadata(
          git,
          repo,
          matches.map((match) => match.oid),
          'summary',
          signal,
        )
      : []
    if (fields.length !== matches.length * 4) throw unavailable()
    const items = matches.map((match, index): FileRevision => {
      const [oid, author, date, subject] = fields.slice(index * 4, index * 4 + 4)
      if (oid !== match.oid || !Number.isFinite(Date.parse(date))) throw unavailable()
      return {
        ...match,
        author,
        authoredAt: new Date(date).toISOString(),
        subject,
      }
    })
    history.issue(
      traversal,
      items.flatMap(({ change }) => (change ? [change] : [])),
      pairs,
    )
    return {
      items,
      incomplete,
      nextCursor: oid ? next(id, { oid, path: Buffer.from(path) }) : null,
    }
  }

  return fileHistory
}
