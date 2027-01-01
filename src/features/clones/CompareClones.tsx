import { ReadError } from '@/components/ReadState'
import { useState } from 'react'
import {
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitCompareArrows,
  Info,
  Link2,
  Monitor,
  Settings2,
  X,
} from 'lucide-react'
import { compareClones, type CloneCommit } from '@repoperch/contracts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
  DialogTrigger,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { copy } from '@/components/Menu'
import { identity } from '@/data/model'
import type { CloneProps } from './types'
import { age, branchOptions, describe, distinguish, type Comparison, type Side } from './clone-view'
import { Hash, HostIcon, Picker, Pill, Refresh } from './CloneControls'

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
      <DialogTrigger asChild>
        <Button className="clone-button">
          <Settings2 size={15} />
          Edit pair
        </Button>
      </DialogTrigger>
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
            <Button
              title={oid}
              aria-label={'Copy ' + side.host + ' commit ID'}
              onClick={() => copy(oid)}
            >
              <Hash oid={oid} />
              <Copy size={14} />
            </Button>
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
      {props.error && <ReadError>{props.error}</ReadError>}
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
