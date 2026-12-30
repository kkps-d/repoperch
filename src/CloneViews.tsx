import { useState, type ReactNode } from 'react'
import { Popover, Dialog as DialogPrimitive } from 'radix-ui'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ArrowDownAZ,
  ArrowDownZA,
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Ellipsis,
  Equal,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  GitFork,
  Info,
  Link2,
  Monitor,
  MonitorOff,
  RefreshCw,
  Settings2,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  compareClones,
  type CloneCommit,
  type CloneGroup,
  type CloneObservation,
} from '@forkette/contracts'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogClose } from './components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu'
import { NativeSelect } from './components/ui/native-select'
import { ScrollArea } from './components/ui/scroll-area'
import { Filter } from './controls'
import { identity, type AnyCheckout } from './data/model'
import { copy } from './Menu'
import type { CloneProps } from './cloneModel'
import './clone-views.css'

type Comparison = ReturnType<typeof compareClones>
type Side = {
  item: AnyCheckout
  data?: CloneObservation
  host: string
  online: boolean
  branch: string
  observedAt?: number
  result?: Comparison
}

function describe(
  props: CloneProps,
  item: AnyCheckout,
  branch: string,
  data?: CloneObservation,
  observedAt?: number,
): Side {
  return {
    item,
    data,
    observedAt,
    host: props.hostName(item.host),
    online: props.online(item.host),
    branch:
      branch || (data?.head.kind === 'detached' ? 'Detached HEAD' : (data?.head.branch ?? 'HEAD')),
  }
}

function distinguish(sides: Side[]) {
  const names = sides.map((s) => s.host)
  sides.forEach((side, i) => {
    if (names.some((name, n) => n !== i && name === names[i])) {
      const repeated = sides.some(
        (other, n) => n !== i && names[n] === names[i] && other.item.name === side.item.name,
      )
      side.host += ' / ' + (repeated ? side.item.path : side.item.name)
    }
  })
}

function groupView(props: CloneProps, group: CloneGroup) {
  const members = props.groupMembers(group.id).map((item) => ({
    item,
    member: group.members.find((m) => m.host === item.host && m.repo === item.repo)!,
  }))
  const reference =
    members.find((m) => m.item.host === props.reference) ??
    members.find((m) => m.item.host === props.current.host) ??
    members[0]
  if (!reference) return null
  const data = props.observations[identity(reference.item)]
  const branch = props.groupBranches[group.id] ?? ''
  const sides = members.map(({ item, member }) => {
    const key = identity(item)
    const side = describe(
      props,
      item,
      member.branch ?? branch,
      props.observations[key],
      props.observedAt[key],
    )
    if (
      item !== reference.item &&
      side.data &&
      data &&
      side.online &&
      props.online(reference.item.host)
    )
      side.result = compareClones(side.data, data)
    return side
  })
  // A machine can contain several independent clones, even with identical folder names.
  distinguish(sides)
  const base = sides.find((side) => side.item === reference.item)!
  const other =
    sides.find((s) => s.result && !['same', 'missing'].includes(s.result.relation)) ??
    sides.find((s) => s !== base && s.online) ??
    sides.find((s) => s !== base)
  return { group, base, sides, other, branch, name: members[0].item.name }
}
type GroupView = NonNullable<ReturnType<typeof groupView>>

function age(time: number, short = false) {
  const elapsed = Date.now() - time
  if (elapsed < 60_000) return short ? '<1m' : 'just now'
  const [unit, duration] =
    elapsed < 3_600_000
      ? (['minute', 60_000] as const)
      : elapsed < 86_400_000
        ? (['hour', 3_600_000] as const)
        : (['day', 86_400_000] as const)
  const value = Math.floor(elapsed / duration)
  return short ? value + unit[0] : value + ' ' + unit + (value === 1 ? '' : 's') + ' ago'
}

function files(side: Side, detailed = false) {
  const count = side.data?.counts?.distinct
  if (side.item.bare) return 'Bare'
  if (count == null) return '—'
  if (!count) return 'Clean'
  return count + (detailed ? ' changed' : '') + (count === 1 ? ' file' : ' files')
}

const relations = {
  same: 'Same tip',
  ahead: 'Ahead',
  behind: 'Behind',
  diverged: 'Diverged',
  unrelated: 'Unrelated',
  missing: 'No tip',
  incompatible: 'Incompatible',
  unknown: 'Unknown',
}
const icons = {
  same: Equal,
  behind: ArrowDown,
  ahead: ArrowUp,
  diverged: GitFork,
}
function relationLabel(result: Comparison, detail = false) {
  if (
    result.relation === 'diverged' &&
    detail &&
    result.leftCount != null &&
    result.rightCount != null
  )
    return result.rightCount + ' behind, ' + result.leftCount + ' ahead'
  if (result.leftCount != null && result.relation === 'ahead') return result.leftCount + ' ahead'
  if (result.rightCount != null && result.relation === 'behind')
    return result.rightCount + ' behind'
  return relations[result.relation]
}

function Pill({
  tone = '',
  icon: Glyph,
  children,
}: {
  tone?: string
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <span className={'clone-pill ' + tone}>
      {Glyph && <Glyph size={14} />}
      {children}
    </span>
  )
}

function Relation({ side, base, compact = false }: { side: Side; base: Side; compact?: boolean }) {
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

function Hash({ oid }: { oid?: string | null }) {
  return <code title={oid ?? undefined}>{oid?.slice(0, 7) ?? '—'}</code>
}

function HostIcon({ online }: { online: boolean }) {
  return online ? <Monitor size={17} /> : <MonitorOff size={17} />
}

type Option = { value: string; label: string }
function Picker({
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

function branchOptions(sides: Side[]) {
  const names = new Set(sides.flatMap((s) => s.data?.branches ?? []))
  return [
    { value: '', label: 'HEAD' },
    ...Array.from(names)
      .sort()
      .map((name) => ({ value: name, label: name })),
  ]
}

function Reference({ props, sides, value }: { props: CloneProps; sides: Side[]; value: string }) {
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

function Refresh({ props, times }: { props: CloneProps; times: number[] }) {
  return (
    <div className="clone-line">
      <span role="status">
        {props.loading ? 'Checking…' : times.length ? 'Checked ' + age(Math.min(...times)) : ''}
      </span>
      <Button
        className="clone-button clone-refresh"
        disabled={props.loading}
        onClick={props.refresh}
      >
        <RefreshCw size={14} />
        Refresh
      </Button>
    </div>
  )
}

function CompareButton({ props, view }: { props: CloneProps; view: GroupView }) {
  return (
    <Button
      className="clone-button primary"
      disabled={!view.other}
      onClick={() => view.other && props.compare(view.base.item, view.other.item)}
    >
      <GitCompareArrows size={15} />
      Compare branches
    </Button>
  )
}

export function CloneMenu(props: CloneProps) {
  const [open, setOpen] = useState(false)
  const group = props.groups.groups.find((g) =>
    g.members.some((m) => m.host === props.current.host && m.repo === props.current.repo),
  )
  const view = group && groupView(props, group)
  const differences = view?.sides.filter(
    (s) => s.result && !['missing', 'same', 'incompatible'].includes(s.result.relation),
  ).length
  const close = (action: () => void) => {
    setOpen(false)
    props.onMenuOpen(false)
    action()
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(visible) => {
        setOpen(visible)
        props.onMenuOpen(visible)
      }}
    >
      <Popover.Trigger asChild>
        <Button className="clone-trigger" aria-label="Clones">
          <GitCompareArrows size={16} />
          <span>Clones</span>
          {!!differences && <Pill tone="diverged">{differences}</Pill>}
          <ChevronDown size={14} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="clone-ui clone-menu scroll"
          align="end"
          sideOffset={7}
          collisionPadding={8}
        >
          <div className="clone-line clone-heading">
            <Monitor size={18} />
            <h2 className="truncate">Clones of {props.current.name}</h2>
            <Button
              aria-label="Refresh clones"
              title="Refresh clones"
              onClick={props.refresh}
              disabled={props.loading}
            >
              <RefreshCw size={14} />
            </Button>
          </div>
          {props.error && <p role="alert">{props.error}</p>}
          {view ? (
            <>
              <div className="clone-line clone-controls">
                Compare with{' '}
                <Reference props={props} sides={view.sides} value={view.base.item.host} />
                <Picker
                  icon={GitBranch}
                  label="Compare branch"
                  value={view.branch}
                  options={branchOptions(view.sides)}
                  change={(value) => props.setGroupBranch(view.group.id, value)}
                />
              </div>
              {view.sides.map((side) => (
                <button
                  key={identity(side.item)}
                  className="clone-line clone-entry"
                  title={side.item.path}
                  onClick={() => close(() => props.open(side.item))}
                >
                  <span className="clone-host">
                    <HostIcon online={side.online} />
                  </span>
                  <span className="truncate">
                    <strong>{side.host}</strong>
                    <small className="truncate">
                      {side.branch} ·{' '}
                      {side.online
                        ? (side.data?.tip?.slice(0, 7) ?? '—')
                        : side.observedAt
                          ? 'last seen ' + age(side.observedAt)
                          : 'offline'}
                    </small>
                  </span>
                  {side.online && <span>{files(side)}</span>}
                  <Relation side={side} base={view.base} compact />
                  <ChevronRight size={14} />
                </button>
              ))}
            </>
          ) : (
            <p>
              {props.loading ? 'Checking for clones…' : 'Link checkouts to compare their branches.'}
            </p>
          )}
          <div className="clone-line clone-footer">
            <Button onClick={() => close(props.manage)}>
              <Link2 size={14} />
              {view ? 'Manage clones' : 'Link clones'}
            </Button>
            <Button onClick={() => close(props.overview)}>
              <FolderGit2 size={15} />
              Repositories
            </Button>
            {view && (
              <Button
                className="clone-button primary"
                disabled={!view.other}
                onClick={() =>
                  close(() => view.other && props.compare(view.base.item, view.other.item))
                }
              >
                Compare branches
                <ChevronRight size={14} />
              </Button>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function OverviewCell({ side, base, multiple }: { side: Side; base: Side; multiple: boolean }) {
  return (
    <span className="clone-line" title={side.item.path}>
      {multiple && <span className="clone-checkout-name truncate">{side.item.name}</span>}
      <Relation side={side} base={base} />
      {side.online && files(side)}
    </span>
  )
}

function OverviewDetail({ props, view }: { props: CloneProps; view: GroupView }) {
  return (
    <section className="clone-detail clone-panel">
      <div className="clone-line clone-heading">
        <FolderGit2 size={17} />
        <h2 className="truncate">{view.name}</h2>
        <Picker
          label="Group branch"
          icon={GitBranch}
          options={branchOptions(view.sides)}
          value={view.branch}
          change={(value) => props.setGroupBranch(view.group.id, value)}
        />
        <Button className="clone-button" onClick={props.manage}>
          <Link2 size={14} />
          Manage group
        </Button>
        <CompareButton props={props} view={view} />
      </div>
      <div className="clone-summary">
        {view.sides.map((side) => (
          <div key={identity(side.item)}>
            <div className="clone-line">
              <HostIcon online={side.online} />
              <button
                className="truncate"
                title={side.item.path}
                onClick={() => props.open(side.item)}
              >
                {side.host}
              </button>
              <Hash oid={side.data?.tip} />
            </div>
            <div className="clone-description">
              {side.branch !== view.base.branch && <span>{side.branch} · </span>}
              {side.online ? (
                <>
                  {side === view.base
                    ? 'Reference'
                    : side.result
                      ? relationLabel(side.result, true)
                      : 'Unknown'}{' '}
                  · {files(side, true)}
                </>
              ) : (
                <>
                  Offline
                  {side.observedAt && ' · last seen ' + age(side.observedAt)}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

const all = { value: '*', label: 'All branches' }
export function Repositories(props: CloneProps) {
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const [status, setStatus] = useState('')
  const [branch, setBranch] = useState(all.value)
  const [ascending, setAscending] = useState(true)
  const views = props.groups.groups
    .map((group) => groupView(props, group))
    .filter((view) => view !== null)
  const sides = views.flatMap((view) => view.sides)
  const hosts = Array.from(new Set(sides.map((s) => s.item.host)))
  const reference = hosts.includes(props.reference)
    ? props.reference
    : hosts.includes(props.current.host)
      ? props.current.host
      : hosts[0]
  const branches = Array.from(new Set(views.map((v) => v.base.branch)))
    .sort()
    .map((name) => ({ value: name, label: name }))
  const rows = views
    .filter((view) => {
      if (branch !== all.value && view.base.branch !== branch) return false
      if (filter && !view.name.toLowerCase().includes(filter.toLowerCase())) return false
      if (!status) return true
      return view.sides.some((side) => {
        if (status === 'offline') return !side.online
        if (status === 'dirty') return side.online && !!side.data?.counts?.distinct
        if (status === 'different')
          return side.result && !['missing', 'same', 'incompatible'].includes(side.result.relation)
        return side.result?.relation === status
      })
    })
    .sort((a, b) => a.name.localeCompare(b.name) * (ascending ? 1 : -1))
  const current = rows.find((view) => view.group.id === selected) ?? rows[0]
  const times = sides
    .filter((side) => side.online && side.observedAt)
    .map((side) => side.observedAt!)
  const Sort = ascending ? ArrowDownAZ : ArrowDownZA
  return (
    <section className="clone-ui clone-overview scroll">
      <div className="clone-line clone-heading">
        <h1>Repositories</h1>
        <Pill>
          {views.length} {views.length === 1 ? 'group' : 'groups'}
        </Pill>
        <Refresh props={props} times={times} />
        <Button className="clone-button primary" onClick={props.manage}>
          <Link2 size={14} />
          Link clones
        </Button>
      </div>
      {props.error && <p role="alert">{props.error}</p>}
      {views.length ? (
        <>
          <div className="clone-line clone-controls">
            <Filter value={filter} update={setFilter} placeholder="Filter repositories" />
            <Picker
              label="Status"
              value={status}
              change={setStatus}
              options={[
                { value: '', label: 'All statuses' },
                { value: 'different', label: 'Different tips' },
                { value: 'dirty', label: 'Local changes' },
                { value: 'offline', label: 'Offline' },
                ...Object.entries(relations).map(([value, label]) => ({
                  value,
                  label,
                })),
              ]}
            />
            <Picker label="Branch" value={branch} change={setBranch} options={[all, ...branches]} />
            <span className="clone-reference">Compare branches against</span>
            <Reference props={props} sides={sides} value={reference} />
          </div>
          {current ? (
            <>
              <div className="clone-panel clone-table">
                <table>
                  <thead>
                    <tr>
                      <th aria-sort={ascending ? 'ascending' : 'descending'}>
                        <button onClick={() => setAscending(!ascending)}>
                          Repository
                          <Sort size={14} />
                        </button>
                      </th>
                      {hosts.map((host) => (
                        <th key={host}>
                          <div className="clone-line">
                            <HostIcon online={props.online(host)} />
                            {props.hostName(host)}
                            {props.online(host) ? (
                              <span className="clone-online" aria-label="Online" />
                            ) : (
                              'Offline'
                            )}
                          </div>
                        </th>
                      ))}
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((view) => (
                      <tr
                        key={view.group.id}
                        className={current === view ? 'selected' : ''}
                        onClick={() => setSelected(view.group.id)}
                      >
                        <th scope="row">
                          <button
                            aria-pressed={current === view}
                            onClick={() => setSelected(view.group.id)}
                          >
                            <FolderGit2 size={17} />
                            <strong>{view.name}</strong>
                            <span>{view.base.branch}</span>
                          </button>
                        </th>
                        {hosts.map((host) => (
                          <td key={host}>
                            {view.sides.some((side) => side.item.host === host)
                              ? view.sides
                                  .filter((side) => side.item.host === host)
                                  .map((side) => (
                                    <OverviewCell
                                      multiple={
                                        view.sides.filter((s) => s.item.host === host).length > 1
                                      }
                                      key={identity(side.item)}
                                      side={side}
                                      base={view.base}
                                    />
                                  ))
                              : '—'}
                          </td>
                        ))}
                        <td>
                          <DropdownMenu modal={false}>
                            <DropdownMenuTrigger asChild>
                              <Button aria-label={'Actions for ' + view.name}>
                                <Ellipsis size={16} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={props.manage}>
                                Manage group
                              </DropdownMenuItem>
                              {view.sides.map((side) => (
                                <DropdownMenuItem
                                  key={identity(side.item)}
                                  onSelect={() => props.open(side.item)}
                                >
                                  Open {side.host}
                                </DropdownMenuItem>
                              ))}
                              {view.sides
                                .filter((side) => side !== view.base)
                                .map((side) => (
                                  <DropdownMenuItem
                                    key={identity(side.item)}
                                    onSelect={() => props.compare(view.base.item, side.item)}
                                  >
                                    Compare with {side.host}
                                  </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <OverviewDetail props={props} view={current} />
            </>
          ) : (
            <p>No matching repositories.</p>
          )}
        </>
      ) : (
        <>
          <p>
            {props.loading
              ? 'Checking repositories…'
              : 'Open a checkout to review it, or link clones to compare branches and local changes across hosts.'}
          </p>
          <div className="overflow-hidden rounded-lg border border-solid border-border">
            {props.checkouts.map((item) => (
              <button
                key={identity(item)}
                onClick={() => props.open(item)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-accent"
              >
                <FolderGit2 size={17} aria-hidden className="shrink-0" />
                <span className="min-w-0">
                  <strong className="block truncate">
                    {props.hostName(item.host)} / {item.name}
                  </strong>
                  <span className="block truncate text-xs text-muted-foreground">{item.path}</span>
                </span>
                <ChevronRight size={15} className="ml-auto shrink-0" aria-hidden />
              </button>
            ))}
          </div>
        </>
      )}
      <label className="clone-line clone-startup">
        <input
          type="checkbox"
          checked={props.startup}
          onChange={(event) => props.setStartup(event.target.checked)}
        />
        Open Repositories on startup
      </label>
    </section>
  )
}

function PairEditor({ props, sides }: { props: CloneProps; sides: Side[] }) {
  const group = props.groups.groups.find((g) =>
    g.members.some((m) => m.repo === sides[0].item.repo && m.host === sides[0].item.host),
  )
  const choices = group
    ? props.checkouts.filter((item) =>
        group.members.some((m) => m.repo === item.repo && m.host === item.host),
      )
    : props.checkouts
  const [pair, setPair] = useState(sides.map((s) => s.item))
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) setPair(sides.map((s) => s.item))
      }}
    >
      <DialogPrimitive.Trigger asChild>
        <Button className="clone-button">
          <Settings2 size={15} />
          Edit pair
        </Button>
      </DialogPrimitive.Trigger>
      <DialogContent className="clone-ui clone-editor" aria-describedby={undefined}>
        <div className="clone-line clone-heading">
          <DialogTitle>Edit pair</DialogTitle>
          <DialogClose asChild>
            <Button aria-label="Close">
              <X size={16} />
            </Button>
          </DialogClose>
        </div>
        <ScrollArea className="clone-pair-fields">
          {pair.map((item, index) => (
            <div className="clone-line" key={index}>
              {index ? 'Right checkout' : 'Left checkout'}
              <Picker
                value={identity(item)}
                label={index ? 'Right checkout' : 'Left checkout'}
                icon={Monitor}
                options={choices.map((choice) => ({
                  value: identity(choice),
                  label: props.hostName(choice.host) + ' / ' + choice.name + ' · ' + choice.path,
                }))}
                change={(value) => {
                  const choice = choices.find((c) => identity(c) === value)
                  if (choice) setPair(index ? [pair[0], choice] : [choice, pair[1]])
                }}
              />
            </div>
          ))}
        </ScrollArea>
        <div className="clone-line clone-footer">
          <DialogClose asChild>
            <Button onClick={props.manage}>
              <Link2 size={14} />
              Manage group
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button
              className="clone-button primary"
              disabled={pair[0].host === pair[1].host && pair[0].repo === pair[1].repo}
              onClick={() => props.compare(pair[0], pair[1])}
            >
              Compare branches
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function WorkingTree({ side }: { side: Side }) {
  const counts = side.data?.counts
  if (side.item.bare) return <Pill>Bare</Pill>
  if (!counts) return <Pill>Unavailable</Pill>
  if (!counts.distinct)
    return (
      <Pill tone="same" icon={Check}>
        Clean
      </Pill>
    )
  return (
    <>
      {!!counts.staged && <Pill tone="behind">{counts.staged} staged</Pill>}
      {!!counts.unstaged && <Pill tone="diverged">{counts.unstaged} unstaged</Pill>}
      {!!counts.untracked && <Pill tone="same">{counts.untracked} untracked</Pill>}
      {!!counts.conflicts && <Pill tone="conflict">{counts.conflicts} conflicted</Pill>}
    </>
  )
}

function SideCard({ side, props, index }: { side: Side; props: CloneProps; index: number }) {
  const oid = side.data?.tip
  return (
    <section className="clone-panel">
      <div className="clone-line clone-heading">
        <HostIcon online={side.online} />
        <h2 className="truncate" title={side.item.path}>
          {side.host}
        </h2>
        <ChevronRight size={14} />
        <Picker
          label={index ? 'Right branch' : 'Left branch'}
          value={props.branches[index]}
          icon={GitBranch}
          options={branchOptions([side])}
          change={(branch) =>
            props.setBranches(index ? [props.branches[0], branch] : [branch, props.branches[1]])
          }
        />
        <span className="clone-tip">
          {oid ? (
            <button
              title={oid}
              aria-label={'Copy ' + side.host + ' commit ID'}
              onClick={() => copy(oid)}
            >
              <Hash oid={oid} />
              <Copy size={14} />
            </button>
          ) : (
            'No tip'
          )}
        </span>
      </div>
      <div className="clone-line clone-working">
        <span>
          Working tree
          {side.data &&
            (side.data.head.kind === 'detached'
              ? ' · Detached HEAD'
              : side.data.head.branch !== side.branch
                ? ' · ' + side.data.head.branch
                : '')}
        </span>
        <WorkingTree side={side} />
      </div>
      {(!side.online ||
        side.item.name !== props.current.name ||
        props.pair?.[0].host === props.pair?.[1].host ||
        side.item.tabSuffix) && (
        <div className="clone-line clone-working">
          <span className="truncate" title={side.item.path}>
            {side.item.path}
          </span>
          {!side.online && (
            <span>
              Offline
              {side.observedAt && ' · stale observation from ' + age(side.observedAt)}
            </span>
          )}
        </div>
      )}
    </section>
  )
}

function CommitList({
  side,
  commits,
  open,
}: {
  side: Side
  commits: CloneCommit[]
  open: CloneProps['open']
}) {
  return (
    <section>
      <div className="clone-line clone-list-title">
        <strong className="truncate">Only on {side.host}</strong>
        <Pill>{commits.length}</Pill>
        {!!commits.length && <span>Newest first</span>}
      </div>
      {!!commits.length && (
        <div className="clone-panel">
          {commits.map((commit) => (
            <button
              className="clone-line clone-commit"
              key={commit.oid}
              onClick={() => open(side.item, commit.oid)}
            >
              <GitCommitHorizontal size={17} />
              <strong title={commit.subject} className="truncate">
                {commit.subject || '(no subject)'}
              </strong>
              <Hash oid={commit.oid} />
              <span title={commit.authoredAt}>{age(Date.parse(commit.authoredAt), true)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function Lanes({ sides, result }: { sides: Side[]; result: Comparison }) {
  return (
    <div className="clone-panel clone-lanes">
      <div className="clone-ancestor">
        Common ancestor
        <Hash oid={result.common} />
      </div>
      <div className="clone-lines">
        {sides.map((side, index) => {
          const commits = index ? result.right : result.left
          const nodes = commits.slice(0, 3).reverse()
          return (
            <div key={index} className="clone-lane">
              <svg
                className="clone-curve"
                viewBox="0 0 100 38"
                preserveAspectRatio="none"
                aria-hidden
              >
                <path
                  d="M0 38 C32 38 28 1 100 1"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <div className="clone-nodes">
                {nodes.map((commit) => (
                  <span key={commit.oid}>
                    <Hash oid={commit.oid} />
                  </span>
                ))}
              </div>
              <Pill>
                <span className="truncate">
                  {side.host} / {side.branch}
                </span>{' '}
                · +{commits.length}
              </Pill>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const limitations = {
  shallow: 'Shallow history',
  missing: 'Missing commit objects',
  timeout: 'History read timed out',
  limit: 'History limit reached',
}
function ComparisonBody({ props, sides }: { props: CloneProps; sides: Side[] }) {
  const [left, right] = sides
  const result =
    left.online && right.online && left.data && right.data
      ? compareClones(left.data, right.data)
      : undefined
  const relation = result?.relation
  const complete = result && result.leftCount != null && result.rightCount != null
  const ahead = relation === 'ahead' ? left : right
  const titles = {
    same: 'Same commit',
    diverged: 'Branches have diverged',
    unrelated: 'Unrelated histories',
    incompatible: 'Incompatible object formats',
    missing: 'No comparable tip',
    unknown: 'Different tips · relationship unknown',
    ahead: ahead.host + ' is ahead',
    behind: ahead.host + ' is ahead',
  }
  const limits = Array.from(
    new Set(sides.flatMap((s) => (s.data?.limitation ? [limitations[s.data.limitation]] : []))),
  )
  const title = relation
    ? titles[relation]
    : sides.some((s) => !s.online)
      ? 'Host offline'
      : props.loading
        ? 'Checking branches…'
        : 'Comparison unavailable'
  return (
    <div className="clone-content">
      <div className="clone-line clone-heading">
        <h1>{title}</h1>
        <Button className="clone-button" onClick={props.swap}>
          <ArrowLeftRight size={14} />
          Swap sides
        </Button>
        <PairEditor props={props} sides={sides} key={sides.map((s) => identity(s.item)).join()} />
      </div>
      <div className="clone-columns">
        {sides.map((side, index) => (
          <SideCard side={side} props={props} index={index} key={index} />
        ))}
      </div>
      {relation === 'missing' && (
        <p>
          {sides
            .filter((s) => !s.data?.tip)
            .map(
              (s) =>
                s.host +
                ' · ' +
                s.branch +
                (s.data?.head.kind === 'unborn' && s.data.head.branch === s.branch
                  ? ' has no commits'
                  : ' is unavailable'),
            )
            .join(' / ')}
        </p>
      )}
      {result && !complete && limits.length > 0 && (
        <p>{limits.join(' · ')}. Commit counts are unavailable.</p>
      )}
      {complete && relation !== 'same' && (
        <>
          {relation === 'diverged' && <Lanes sides={sides} result={result} />}
          <div className="clone-columns">
            <CommitList side={left} commits={result.left} open={props.open} />
            <CommitList side={right} commits={result.right} open={props.open} />
          </div>
        </>
      )}
      <div className="clone-line clone-footer">
        <span className="clone-line">
          <Info size={15} />
          Local changes are separate from commit differences.
        </span>
        {sides.map((side, index) => (
          <Button
            key={index}
            className={'clone-button ' + (index ? 'primary' : '')}
            onClick={() => props.open(side.item)}
          >
            Open {side.host}
            <ArrowUpRight size={14} />
          </Button>
        ))}
      </div>
    </div>
  )
}

export function CompareClones(props: CloneProps) {
  const sides = props.pair?.map((item, index) =>
    describe(
      props,
      item,
      props.branches[index],
      props.pairData[index],
      props.pairObservedAt[index],
    ),
  )
  if (sides) distinguish(sides)
  const times = sides?.flatMap((s) => (s.online && s.observedAt ? [s.observedAt] : [])) ?? []
  return (
    <section className="clone-ui clone-compare scroll">
      <div className="clone-line clone-heading">
        <GitCompareArrows size={16} />
        <h2>Compare clones</h2> / <strong className="truncate">{props.current.name}</strong>
        <Refresh props={props} times={times} />
      </div>
      {props.error && <p role="alert">{props.error}</p>}
      {sides ? (
        <ComparisonBody props={props} sides={sides} />
      ) : (
        <div className="clone-content">
          <p>Choose two linked checkouts to compare their branches.</p>
          <div className="clone-line">
            <Button className="clone-button" onClick={props.overview}>
              Repositories
            </Button>
            <Button className="clone-button primary" onClick={props.manage}>
              <Link2 size={14} />
              Link clones
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
