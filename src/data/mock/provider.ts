import {
  archiveFiles,
  changes,
  hasPackages,
  history,
  local,
  options,
  packageChanges,
  refs,
  revision,
  searchArchive,
  targets,
} from './fixtures'
import { fileHistory } from './file-history'
import type { Provider, Checkout } from '@/data/model'
import { mockGraph } from './graph'

export function mockProvider(): Provider {
  let step = 0,
    tick = 0
  function set(value: number) {
    tick = 0
    step = value
  }
  return {
    scenarios: {
      target: 0,
      host: 'studio',
      advance() {
        tick++
      },
      reset() {
        set(0)
      },
      actions: [
        { name: 'Agent edits options.ts to 14', run: () => set(1) },
        { name: 'Agent stages options.ts', run: () => set(2) },
      ],
    },
    namespace: 'mock',
    defaults: [0, 1, 3],
    async inventory(signal) {
      signal.throwIfAborted()
      return targets.map((t, i) => checkout(t, i, () => local(i, step, tick)))
    },
  }
}

function checkout(
  item: (typeof targets)[number],
  target: number,
  read: () => ReturnType<typeof local>,
): Checkout {
  return {
    ...item,
    repo: item.name,
    worktree: target === 2 ? 'docs' : 'default',
    generation: '1',
    bare: target === 6,
    tabSuffix: target === 2 ? item.branch : undefined,
    operation: target === 2 ? 'Rebase in progress · 1 conflict' : undefined,
    dirty: Object.keys(local(target, 0)).length > 0,
    initialFile: target === 0 ? options : undefined,
    refs: refs(target),
    revision: (index) => revision(target, index),
    graph: (scope) => mockGraph(target, scope),
    async working(signal) {
      signal.throwIfAborted()
      return read()
    },
    async timeline(start, path, signal) {
      signal.throwIfAborted()
      return fileHistory(target, start, path)
    },
    async search(mode, search, signal) {
      signal.throwIfAborted()
      if (target === 3) return searchArchive(mode, search)
      return Array.from({ length: history.length }, (_, index) => index).filter((index) => {
        if (target === 1 && index === 0) return false
        const commit = revision(target, index)
        const parent = commit.parents[0]
        const files = changes(
          parent === undefined ? {} : revision(target, parent).tree,
          commit.tree,
        )
        const fields = {
          Message: commit.subject,
          Author: commit.author,
          Path: files.map((file) => file.path).join(' '),
          'Changed text': files.map((file) => [file.before, file.after].join(' ')).join(' '),
        }
        return fields[mode as keyof typeof fields]?.toLowerCase().includes(search)
      })
    },
    async inspect({ to, from: baseline, kind }, files, signal) {
      signal.throwIfAborted()
      const commit = revision(target, to)
      if (kind === 'tree')
        return [
          ...Object.entries(commit.tree)
            .sort()
            .map(([path, after]) => ({ path, after, status: '' })),
          ...(target === 3 && hasPackages(to) ? archiveFiles() : []),
        ]
      const parent = baseline === undefined ? undefined : revision(target, baseline)
      if (!files) {
        const delta = changes(parent?.tree ?? {}, commit.tree)
        return target === 3 ? delta.concat(packageChanges(baseline, to)) : delta
      }
      const working = { ...revision(target, targets[target].head).tree }
      for (const side of ['Staged', 'Unstaged', 'Conflicts']) {
        for (const f of files[side] ?? []) {
          if (f.after === undefined) delete working[f.path]
          else working[f.path] = f.after
        }
      }
      const delta = changes(commit.tree, working)
      return target === 3 ? delta.concat(packageChanges(to, targets[target].head)) : delta
    },
  }
}
