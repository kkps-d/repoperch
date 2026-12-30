import { beforeEach, describe, expect, test, vi } from 'vitest'
import { mockProvider } from '../src/data/mock/provider'
import { checkout } from '../src/data/live'
import { identity, type Checkout } from '../src/data/model'
import { initialWorkspace, restore, serialize, type Workspace } from '../src/app/workspace-state'
import type { Page } from '../src/lib/page'

describe('workspace persistence', () => {
  test('only restores revision trees on hosts advertising file reads', () => {
    const target = checkout(
      {
        name: 'app',
        displayPath: '/app',
        objectFormat: 'sha1',
        bare: false,
        target: { host: 'local', repo: 'app', worktree: 'main' },
      },
      ['files'],
    )
    const state = restore([target], [0])
    const selection = {
      tab: 'File Tree' as const,
      path: 'b'.repeat(64),
      treeDisplayPath: 'lib/code.ts',
      treeDirectoryPathIds: ['a'.repeat(64)],
    }
    Object.assign(state.pages[0], selection)
    const saved = serialize([target], state)
    expect(restore([target], [], saved).pages[0]).toMatchObject(selection)
    expect(restore([{ ...target, filesEnabled: false }], [], saved).pages[0].tab).toBe('Commit')
  })
  let targets: Checkout[]
  let defaults: number[]
  let initial: Workspace

  beforeEach(async () => {
    const provider = mockProvider()
    targets = await provider.inventory(new AbortController().signal)
    defaults = provider.defaults ?? []
    initial = restore(targets, defaults)
  })

  test('defaults each checkout to its available history and working state', () => {
    expect(initial).toMatchObject({
      tabs: [0, 1, 3],
      active: 0,
      width: 264,
      height: 0.52,
    })
    expect(initial.pages[0]).toMatchObject({
      view: 'All Commits',
      selected: [0],
      file: 'src/options.ts',
    })
    expect(initial.pages[1]).toMatchObject({
      view: 'All Commits',
      selected: [1],
    })
    expect(initial.pages[4]).toMatchObject({
      view: 'All Commits',
      selected: [],
      expanded: false,
    })
    expect(initial.pages[6]).toMatchObject({
      view: 'All Commits',
      selected: [0],
    })
  })

  test('restores the same active checkout, tabs and pages after inventory reordering', () => {
    const saved: Workspace = {
      ...initial,
      tabs: [0, 2, 1],
      active: 2,
      width: 308,
      height: 0.68,
      split: true,
      hidden: true,
    }
    saved.pages[0] = { ...saved.pages[0], filter: 'options' }
    saved.pages[1] = { ...saved.pages[1], mode: 'Author', search: 'Mira' }
    saved.pages[2] = {
      ...saved.pages[2],
      tab: 'File Tree',
      selected: [2],
      scope: 2,
      pins: ['docs/usage.md'],
    }
    const raw = serialize(targets, saved)
    const reordered = [
      targets[2],
      targets[6],
      targets[1],
      targets[0],
      targets[3],
      targets[4],
      targets[5],
    ]
    const restored = restore(reordered, [3, 2, 4], raw)
    expect(restored).toEqual({
      ...saved,
      tabs: [3, 0, 2],
      active: 0,
      pages: [2, 6, 1, 0, 3, 4, 5].map((index) => saved.pages[index]),
    })
    expect(JSON.parse(raw)).toMatchObject({
      active: identity(targets[2]),
      tabs: [identity(targets[0]), identity(targets[2]), identity(targets[1])],
    })
  })

  test('drops missing tabs, deduplicates survivors and chooses a valid active tab', () => {
    const raw = serialize(targets, {
      ...initial,
      tabs: [2, 0, 0, 1],
      active: 2,
    })
    expect(restore([targets[1], targets[0]], [0], raw)).toMatchObject({
      tabs: [1, 0],
      active: 1,
    })
    expect(restore([targets[6]], [0], raw)).toEqual(restore([targets[6]], [0]))

    const closed = serialize(targets, { ...initial, tabs: [] })
    expect(restore(targets, defaults, closed)).toMatchObject({
      tabs: [],
      active: 0,
    })
  })

  test('resets a changed generation and keeps other saved checkout state', () => {
    initial.pages[0] = { ...initial.pages[0], selected: [2], filter: 'src/' }
    initial.pages[1] = {
      ...initial.pages[1],
      mode: 'Message',
      search: 'client',
    }
    const raw = serialize(targets, initial)
    const updated = [{ ...targets[0], head: 1, generation: '2' }, ...targets.slice(1)]
    const restored = restore(updated, defaults, raw)
    expect(restored.pages[0]).toEqual(restore(updated, defaults).pages[0])
    expect(restored.pages[0].selected).toEqual([1])
    expect(restored.pages[1]).toEqual(initial.pages[1])
  })

  test.each<{ checkout: number; page: Partial<Page> }>([
    { checkout: 1, page: { selected: [0] } },
    { checkout: 0, page: { selected: [99999] } },
    { checkout: 0, page: { selected: [] } },
    { checkout: 0, page: { scope: 22 } },
    { checkout: 4, page: { expanded: true } },
    { checkout: 6, page: { view: 'Local Changes' } },
    { checkout: 6, page: { compareLocal: true } },
  ])('resets invalid page state on checkout $checkout ($page)', ({ checkout, page }) => {
    const pages = initial.pages.map((state, index) =>
      index === checkout ? { ...state, ...page } : state,
    )
    const raw = serialize(targets, { ...initial, width: 300, pages })
    expect(restore(targets, defaults, raw)).toEqual({
      ...initial,
      width: 300,
    })
  })

  test('falls back to defaults for malformed JSON or schema violations', () => {
    const raw = serialize(targets, initial)
    const saved = JSON.parse(raw)
    const page = saved.pages[identity(targets[0])].page
    const malformed = [
      '{',
      'null',
      '[]',
      JSON.stringify({ ...saved, width: 199 }),
      JSON.stringify({ ...saved, height: 1.01 }),
      JSON.stringify({ ...saved, tabs: [0] }),
    ]
    page.selected = [-1]
    malformed.push(JSON.stringify(saved))
    page.selected = [0]
    page.mode = 'Unknown'
    malformed.push(JSON.stringify(saved))
    for (const value of malformed) {
      expect(restore(targets, defaults, value)).toEqual(initial)
    }
  })

  test('supports denied access to workspace storage', () => {
    const getItem = vi.fn(() => {
      throw new Error('Access denied')
    })
    vi.stubGlobal('localStorage', { getItem })
    try {
      expect(initialWorkspace(targets, defaults, 'repoperch')).toEqual(initial)
      expect(getItem).toHaveBeenCalledWith('repoperch')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('migrates validated legacy fixture layouts without writing to storage', () => {
    const state = { ...initial, active: 3, width: 290, tabs: [0, 3] }
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (key.endsWith('.v1') ? JSON.stringify(state) : null),
    })
    try {
      expect(initialWorkspace(targets, defaults, 'repoperch.mock.workspace.v2')).toEqual(state)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
