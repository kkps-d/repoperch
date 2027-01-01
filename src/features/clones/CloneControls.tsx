import { ReadError, useDelayedPending } from '@/components/ReadState'
import { Badge } from '@/components/ui/badge'
import type { ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  Equal,
  GitFork,
  Monitor,
  MonitorOff,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import type { CloneProps } from './types'
import { age, relationLabel, type Side } from './clone-view'

const icons = {
  same: Equal,
  behind: ArrowDown,
  ahead: ArrowUp,
  diverged: GitFork,
}

export function Pill({
  tone = '',
  icon: Glyph,
  children,
}: {
  tone?: string
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <Badge className={'clone-pill ' + tone}>
      {Glyph && <Glyph size={14} />}
      {children}
    </Badge>
  )
}

export function Relation({
  side,
  base,
  compact = false,
}: {
  side: Side
  base: Side
  compact?: boolean
}) {
  if (!side.online)
    return (
      <Pill icon={compact ? undefined : Clock}>
        {compact || !side.observedAt
          ? 'Offline'
          : 'Last seen ' + age(side.observedAt, true) + ' ago'}
      </Pill>
    )
  if (!side.data) return <Pill>Unavailable</Pill>
  if (!side.data.tip) return <Pill>No tip</Pill>
  if (side === base) return compact ? <Pill>Reference</Pill> : <Hash oid={side.data.tip} />
  if (!side.result) return <Pill>Unknown</Pill>
  const { relation } = side.result
  return (
    <Pill tone={relation} icon={icons[relation as keyof typeof icons]}>
      {relationLabel(side.result)}
    </Pill>
  )
}

export function Hash({ oid }: { oid?: string | null }) {
  return <code title={oid ?? undefined}>{oid?.slice(0, 7) ?? '—'}</code>
}

export function HostIcon({ online }: { online: boolean }) {
  return online ? <Monitor size={17} /> : <MonitorOff size={17} />
}

type Option = { value: string; label: string }

export function Picker({
  label,
  value,
  options,
  change,
  icon: Glyph,
}: {
  label: string
  value: string
  options: Option[]
  change: (value: string) => void
  icon?: LucideIcon
}) {
  const selected = options.find((o) => o.value === value)
  return (
    <label className="clone-picker" title={selected?.label ?? value}>
      {Glyph && <Glyph size={15} />}
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(event) => change(event.target.value)}
      >
        {!selected && <option value={value}>{value || 'HEAD'}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
      <ChevronDown size={13} />
    </label>
  )
}

export function Reference({
  props,
  sides,
  value,
}: {
  props: CloneProps
  sides: Side[]
  value: string
}) {
  const options = Array.from(new Set(sides.map((side) => side.item.host))).map((host) => ({
    value: host,
    label: props.hostName(host),
  }))
  return (
    <Picker
      icon={Monitor}
      label="Reference host"
      value={value}
      options={options}
      change={props.setReference}
    />
  )
}

export function CloneStatus({ props }: { props: CloneProps }) {
  return (
    <div className="clone-status">
      {props.error && (
        <ReadError actions={<Button onClick={props.refresh}>Retry</Button>}>
          {props.error}
        </ReadError>
      )}
    </div>
  )
}

export function Refresh({ props, times }: { props: CloneProps; times: number[] }) {
  const checking = useDelayedPending(props.loading || props.refreshing)
  return (
    <div className="clone-line">
      <span role="status">
        {checking
          ? 'Checking…'
          : props.error && times.length
            ? 'Stale data'
            : times.length
              ? 'Checked ' + age(Math.min(...times))
              : ''}
      </span>
      <Button
        className="clone-button clone-refresh"
        disabled={props.loading || props.refreshing}
        onClick={props.refresh}
      >
        <RefreshCw size={14} />
        Refresh
      </Button>
    </div>
  )
}
