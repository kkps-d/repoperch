import { useRef, useState, type ReactNode } from 'react'

import { Button } from './ui/button'
import { Toggle } from './ui/toggle'
import { Input } from './ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import {
  FolderOpen,
  RefreshCw,
  Search,
  GitBranch,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  PanelBottomClose,
  PanelBottomOpen,
  PanelRight,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Plus,
  X,
  Check,
  Folder,
  File,
  FileDiff,
  History,
  Tag,
  Archive,
  Cloud,
  Copy,
  Maximize,
  Minimize,
  Columns2,
  List,
  ListTree,
  ArrowLeftRight,
  Ellipsis,
  ListFilter,
  GitCommitHorizontal,
} from 'lucide-react'

const icons = {
  open: FolderOpen,
  refresh: RefreshCw,
  find: Search,
  branch: GitBranch,
  host: Monitor,
  closeLeft: PanelLeftClose,
  openLeft: PanelLeftOpen,
  closeBottom: PanelBottomClose,
  openBottom: PanelBottomOpen,
  down: ChevronDown,
  right: ChevronRight,
  left: ChevronLeft,
  up: ChevronUp,
  plus: Plus,
  close: X,
  check: Check,
  folder: Folder,
  file: File,
  changes: FileDiff,
  history: History,
  tag: Tag,
  stash: Archive,
  remote: Cloud,
  copy: Copy,
  expand: Maximize,
  collapse: Minimize,
  split: Columns2,
  preview: PanelRight,
  list: List,
  tree: ListTree,
  swap: ArrowLeftRight,
  more: Ellipsis,
  filter: ListFilter,
  commit: GitCommitHorizontal,
}
export type Symbol = keyof typeof icons
export function Icon({ name }: { name: Symbol }) {
  const Glyph = icons[name]
  return <Glyph size={16} strokeWidth={1.8} aria-hidden="true" />
}
export function IconTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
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
  const content = (
    <>
      <Icon name={icon} />
      {children}
    </>
  )
  const control =
    active === undefined ? (
      <Button aria-label={label} disabled={disabled} onClick={click}>
        {content}
      </Button>
    ) : (
      <Toggle aria-label={label} pressed={active} disabled={disabled} onPressedChange={click}>
        {content}
      </Toggle>
    )
  return children || disabled ? control : <IconTooltip label={label}>{control}</IconTooltip>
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
      <Input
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
            start.current.size +
              (axis === 'x' ? event.clientX : event.clientY) -
              start.current.pointer,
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
