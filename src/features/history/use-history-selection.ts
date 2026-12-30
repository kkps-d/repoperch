import type { GraphRow } from '@repoperch/contracts'
import { useLayoutEffect, useMemo, useRef } from 'react'

export function useHistorySelection(
  rows: GraphRow[],
  oid: string | undefined,
  members: string[],
  canCompare: boolean,
  choose: (oid: string, selection?: string[]) => void,
) {
  const anchor = useRef(oid)
  const selection = useMemo(() => new Set(members), [members])

  useLayoutEffect(() => {
    if (members.length === 1) anchor.current = oid
  }, [members.length, oid])

  function select(next: GraphRow, offset: number, range: boolean, toggle: boolean) {
    if (canCompare && range) {
      const index = rows.findIndex((row) => row.oid === anchor.current)
      if (index >= 0) {
        const from = Math.min(index, offset)
        const to = Math.max(index, offset)
        choose(
          next.oid,
          rows.slice(from, to + 1).map((row) => row.oid),
        )
        return
      }
    }
    anchor.current = next.oid
    if (canCompare && toggle) {
      const ids = new Set(selection)
      if (ids.has(next.oid)) {
        if (ids.size === 1) return
        ids.delete(next.oid)
      } else ids.add(next.oid)
      const ordered = rows.filter((row) => ids.delete(row.oid)).map((row) => row.oid)
      ordered.push(...ids)
      const focused = ordered.includes(next.oid) ? next.oid : ordered[0]
      anchor.current = focused
      choose(focused, ordered)
    } else choose(next.oid)
  }

  return { selection, select }
}
