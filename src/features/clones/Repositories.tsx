import { useState } from 'react'
import {
  ArrowDownAZ,
  ArrowDownZA,
  ChevronRight,
  Ellipsis,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  Link2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Filter } from '@/components/controls'
import { identity } from '@/data/model'
import type { CloneProps } from './types'
import {
  age,
  branchOptions,
  files,
  groupView,
  relationLabel,
  relations,
  type GroupView,
  type Side,
} from './clone-view'
import { Hash, HostIcon, Picker, Pill, Reference, Refresh, Relation } from './CloneControls'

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
