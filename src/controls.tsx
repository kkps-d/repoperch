import { useRef, useState, type ReactNode } from 'react'

const paths = {
  eye: 'M1 10Q10 -2 19 10Q10 22 1 10ZM13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  open: 'M2 5h5l2 2h8v3M2 5v12h14l2-7H5l-3 7',
  refresh: 'M17 8a7 7 0 1 0-1 6M17 3v5h-5',
  find: 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0M12 12l6 6',
  branch:
    'M5 7v6M15 7q0 3-5 3t-5 3M7 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0M7 15a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  host: 'M2 3h16v11H2zM6 17h8M10 14v3',
  view: 'M2 3h16v14H2zM7 3v14M7 10h11',
  down: 'M5 8l5 5 5-5',
  right: 'M8 5l5 5-5 5',
  left: 'M12 5l-5 5 5 5',
  up: 'M5 12l5-5 5 5',
  plus: 'M4 10h12M10 4v12',
  close: 'M5 5l10 10M5 15L15 5',
  check: 'M3 10l5 5 9-10',
  folder: 'M2 5h5l2 2h9v10H2z',
  file: 'M4 2h7l5 5v11H4zM11 2v5h5',
  changes: 'M4 2h8l4 4v12H4zM7 8h5M9.5 5.5v5M7 14h5',
  history: 'M4 6a7 7 0 1 1-1 6M3 2v5h5M10 6v4l3 2',
  tag: 'M2 3h8l8 8-7 7-9-9zM6 7h.1',
  stash: 'M2 3h16v4H2zM4 7v10h12V7M8 11h4',
  remote: 'M6 15a4 4 0 1 1 0-8 5 5 0 0 1 10 1 3.5 3.5 0 0 1-1 7z',
  copy: 'M7 7h10v11H7zM4 14H3V2h10v2',
  expand: 'M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5',
  collapse: 'M3 8h5V3M12 3v5h5M17 12h-5v5M8 17v-5H3',
  split: 'M2 3h16v14H2zM10 3v14',
  list: 'M3 5h14M3 10h14M3 15h14',
  tree: 'M4 3v12h4M4 7h4M10 5h7v4h-7zM10 13h7v4h-7z',
  swap: 'M3 6h14l-3-3M17 6l-3 3M17 14H3l3-3M3 14l3 3',
  more: 'M4 10h.1M10 10h.1M16 10h.1',
  filter: 'M3 5h14M6 10h8M8 15h4',
  commit: 'M2 10h4M14 10h4M14 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  menu: 'M3 5h14M3 10h14M3 15h14',
}
export type Symbol = keyof typeof paths
export function Icon({ name }: { name: Symbol }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function Action({
  icon,
  label,
  click,
  children,
  active,
  disabled,
}: {
  icon: Symbol
  label: string
  click: () => void
  children?: ReactNode
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={click}>
      <Icon name={icon} />
      {children}
    </button>
  )
}
export function Filter({
  value,
  update,
  placeholder,
}: {
  value: string
  update: (value: string) => void
  placeholder: string
}) {
  return (
    <label className="filter">
      <Icon name="find" />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(event) => update(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') update('')
        }}
      />
      {value && <Action icon="close" label="Clear filter" click={() => update('')} />}
    </label>
  )
}
export function Divider({
  axis,
  size,
  min,
  max,
  update,
  reset,
}: {
  axis: 'x' | 'y'
  size: number
  min: number
  max: number
  update: (value: number) => void
  reset: () => void
}) {
  const start = useRef({ pointer: 0, size })
  const [dragging, setDragging] = useState(false)
  const clamp = (value: number) => update(Math.max(min, Math.min(max, value)))
  return (
    <div
      className={'divider ' + axis}
      role="separator"
      tabIndex={0}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      onPointerDown={(event) => {
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { pointer: axis === 'x' ? event.clientX : event.clientY, size }
        setDragging(true)
      }}
      onPointerMove={(event) => {
        if (dragging)
          clamp(
            start.current.size + (axis === 'x' ? event.clientX : event.clientY) - start.current.pointer,
          )
      }}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={reset}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && dragging) {
          update(start.current.size)
          setDragging(false)
        }
        const step = event.shiftKey ? 32 : 8
        if (event.key === (axis === 'x' ? 'ArrowRight' : 'ArrowDown')) clamp(size + step)
        if (event.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowUp')) clamp(size - step)
      }}
    />
  )
}
