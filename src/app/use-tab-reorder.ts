import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'

const tabSelector = '[data-repo-tab]'

type Drag = {
  button: HTMLButtonElement
  tab: HTMLElement
  pointer: number
  startX: number
  startScroll: number
  x: number
  from: number
  to: number
  frame?: number
}

export function useTabReorder(
  tabs: number[],
  setTabs: (tabs: number[]) => void,
  orderKey: string,
) {
  const bar = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag>(null)
  const blockClick = useRef(false)
  const [settle, setSettle] = useState<{
    positions: Map<HTMLElement, number>
    focus: HTMLElement | null
    reveal?: HTMLElement
  }>()
  const elements = () => Array.from(bar.current!.querySelectorAll<HTMLElement>(tabSelector))

  function move(from: number, to: number, reveal?: HTMLElement) {
    if (to < 0 || to >= tabs.length) return
    // Capture the displayed positions before React commits the new DOM order.
    const positions = new Map(elements().map((tab) => [tab, tab.getBoundingClientRect().left]))
    const focus = document.activeElement
    setSettle({
      positions,
      focus: focus instanceof HTMLElement ? focus : null,
      reveal,
    })
    if (from === to) return
    const next = [...tabs]
    const [tab] = next.splice(from, 1)
    next.splice(to, 0, tab)
    setTabs(next)
  }

  useLayoutEffect(() => {
    if (!settle) return
    for (const tab of settle.positions.keys()) {
      tab
        .getAnimations()
        .find((animation) => animation.id === 'repo-tab-move')
        ?.cancel()
    }
    const strip = bar.current!
    const scroll = strip.scrollLeft
    settle.reveal?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (settle.focus?.isConnected && strip.contains(settle.focus)) {
      settle.focus.focus({ preventScroll: true })
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const [tab, left] of settle.positions) {
      if (!tab.isConnected) continue
      const distance = left + scroll - strip.scrollLeft - tab.getBoundingClientRect().left
      if (Math.abs(distance) < 1) continue
      const animation = tab.animate([{ translate: `${distance}px` }, { translate: '0px' }], {
        duration: 170,
        easing: 'ease-out',
      })
      animation.id = 'repo-tab-move'
    }
  }, [settle])

  function finish(commit: boolean, animate = true) {
    const current = drag.current
    if (!current) return
    drag.current = null
    if (current.frame !== undefined) {
      cancelAnimationFrame(current.frame)
      if (animate) move(current.from, commit ? current.to : current.from)
      for (const tab of bar.current ? elements() : []) {
        delete tab.dataset.dragging
        delete tab.dataset.shifting
        tab.style.removeProperty('translate')
      }
    }
    if (current.button.hasPointerCapture(current.pointer)) {
      current.button.releasePointerCapture(current.pointer)
    }
  }

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || drag.current?.frame === undefined) return
      event.preventDefault()
      finish(false)
    }
    const blur = () => finish(false)
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('blur', blur)
      finish(false, false)
    }
  }, [orderKey])

  function update(current: Drag) {
    const strip = bar.current!
    const ordered = elements()
    if (ordered[current.from] !== current.tab || ordered.length !== tabs.length) {
      finish(false)
      return
    }
    const { left, right } = strip.getBoundingClientRect()
    const edge = 28
    if (current.x < left + edge) strip.scrollLeft -= Math.min(14, (left + edge - current.x) / 2)
    if (current.x > right - edge)
      strip.scrollLeft += Math.min(14, (current.x - right + edge) / 2)

    const { tab } = current
    const first = ordered[0]
    const last = ordered[ordered.length - 1]
    const start = tab.offsetLeft
    const width = tab.offsetWidth
    const delta = current.x - current.startX + strip.scrollLeft - current.startScroll
    const offset = Math.max(
      first.offsetLeft - start,
      Math.min(delta, last.offsetLeft + last.offsetWidth - start - width),
    )
    const gap = parseFloat(getComputedStyle(strip).columnGap)
    let destination = current.from
    // Layout offsets stay fixed while the CSS translations preview the new order.
    ordered.forEach((other, index) => {
      if (index === current.from) return
      const midpoint = other.offsetLeft + other.offsetWidth / 2
      if (index < current.from && start + offset < midpoint) {
        destination = Math.min(destination, index)
      }
      if (index > current.from && start + offset + width > midpoint) destination = index
    })
    current.to = destination
    ordered.forEach((other, index) => {
      const shift =
        index === current.from
          ? offset
          : index >= destination && index < current.from
            ? width + gap
            : index <= destination && index > current.from
              ? -(width + gap)
              : 0
      other.style.translate = `${shift}px`
    })
    current.frame = requestAnimationFrame(() => update(current))
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    blockClick.current = false
    if (tabs.length < 2) return
    if (event.pointerType === 'touch' && !(event.target as Element).closest('[data-tab-grip]'))
      return
    const button = event.currentTarget
    const tab = button.closest<HTMLElement>(tabSelector)!
    drag.current = {
      button,
      tab,
      pointer: event.pointerId,
      startX: event.clientX,
      startScroll: bar.current!.scrollLeft,
      x: event.clientX,
      from,
      to: from,
    }
    button.setPointerCapture(event.pointerId)
  }

  return {
    bar,
    move,
    pointerDown,
    pointerMove(event: PointerEvent) {
      const current = drag.current
      if (!current || event.pointerId !== current.pointer) return
      current.x = event.clientX
      if (current.frame !== undefined) {
        cancelAnimationFrame(current.frame)
      } else {
        if (Math.abs(current.x - current.startX) < 5) return
        blockClick.current = true
        current.tab.dataset.dragging = ''
        for (const tab of elements()) {
          tab
            .getAnimations()
            .find((animation) => animation.id === 'repo-tab-move')
            ?.cancel()
          if (tab !== current.tab) tab.dataset.shifting = ''
        }
      }
      update(current)
    },
    pointerEnd(event: PointerEvent, commit = false) {
      const current = drag.current
      if (current?.pointer !== event.pointerId) return
      if (commit && current.frame === undefined) {
        const bounds = current.button.getBoundingClientRect()
        blockClick.current =
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
      }
      finish(commit)
    },
    suppressClick: (detail: number) => detail > 0 && blockClick.current,
  }
}
