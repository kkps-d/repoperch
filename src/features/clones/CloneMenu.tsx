import { useState } from 'react'
import { Popover } from 'radix-ui'
import {
  ChevronDown,
  ChevronRight,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  Link2,
  Monitor,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { identity } from '@/data/model'
import type { CloneProps } from './types'
import { age, branchOptions, files, groupView } from './clone-view'
import { HostIcon, Picker, Pill, Reference, Relation } from './CloneControls'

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
