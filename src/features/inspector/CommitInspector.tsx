import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { AuthorAvatar } from '@/components/AuthorAvatar'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { PaneStatus, ReadState } from '@/components/ReadState'
import { FileIcon } from '@/components/FileIcon'
import { Action, Icon } from '@/components/controls'
import type { Change, Checkout } from '@/data/model'
import { inspectionQuery } from '@/data/queries'
import { inspectorTabs } from '@/lib/page'
import { Diff } from '@/features/diff/Diff'
import { lines, sourceLine } from '@/features/diff/lines'
import type { ReviewProps } from '@/features/changes/types'
import { FileList } from '@/features/changes/FileList'
import { CommitFiles } from './CommitFiles'
import { ParentMenu, ParentPatch } from './Parents'
import { groupChanges, parentIndices, parentSelection } from './parent-changes'

export function Inspector(
  props: ReviewProps & {
    target: Checkout
    version: number
    working: Record<string, Change[]>
    select: (indices: number[]) => void
  },
) {
  const { state, update, target, select } = props
  const pair = state.selected.length === 2
  const [to, from] = state.selected
  const commit = useMemo(() => target.revision(to), [target, to])
  const parent = pair ? target.revision(from) : undefined
  const localComparison = state.compareLocal && !pair && state.tab === 'Changes'
  const snapshot = state.tab === 'File Tree'
  const count = state.selected.length
  const parents = commit.parents.map((index) => target.revision(index).id)
  const choice = parentSelection(parents, state.parent)
  const comparingParents = !pair && !snapshot && !localComparison
  const indices = comparingParents ? parentIndices(parents, choice) : [0]
  const results = useQueries({
    queries: indices.map((index) => ({
      ...inspectionQuery(
        target,
        {
          to,
          from: pair ? from : commit.parents[index],
          kind: snapshot ? 'tree' : localComparison ? 'working' : 'changes',
        },
        props.working,
        props.version,
      ),
      enabled: !state.collapsed && count <= 2,
    })),
  })
  const result = results.find((item) => item.isError) ?? results.find((item) => !item.data)
  const { files, variants } = groupChanges(results, indices)
  const chosen = files.find((file) => file.path === state.path) ?? files[0]
  const comparison = comparingParents && parents.length > 1 && (
    <ParentMenu
      parents={parents}
      value={choice}
      choose={(next) => update({ parent: next, path: chosen?.path ?? '' })}
    />
  )
  function renderDiff(file: Change, inline = false, preview = props.preview) {
    return (
      <ParentPatch
        key={commit.id + ':' + file.path}
        parents={parents}
        variants={variants(file)}
        showBasis={inline && choice === 'all'}
      >
        {(change, index) => (
          <Diff
            {...props}
            key={index}
            inline={inline}
            preview={preview}
            file={change}
            caption={
              localComparison
                ? 'Commit → Working tree'
                : pair
                  ? 'From → To'
                  : parents.length > 1
                    ? 'Parent ' + (index + 1) + ' → Commit'
                    : 'Parent → Commit'
            }
          />
        )}
      </ParentPatch>
    )
  }
  return (
    <section className={'inspector ' + (state.collapsed ? 'collapsed' : '')}>
      <Tabs
        value={state.tab}
        onValueChange={(tab) => {
          const next = inspectorTabs.find((name) => name === tab)
          if (next) update({ tab: next, compareLocal: false, collapsed: false })
        }}
      >
        <div className="tabs">
          <TabsList aria-label="Commit inspector" className="h-full">
            {inspectorTabs.map((name) => (
              <TabsTrigger key={name} value={name} disabled={count > 1 && name !== 'Changes'}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="actions">
            <Action
              icon={state.expanded ? 'collapse' : 'expand'}
              label={state.expanded ? 'Restore split' : 'Expand inspector'}
              click={() => update({ expanded: !state.expanded, collapsed: false })}
            />
            <Action
              icon={state.collapsed ? 'openBottom' : 'closeBottom'}
              label={state.collapsed ? 'Show details' : 'Collapse details'}
              click={() => update({ collapsed: !state.collapsed, expanded: false })}
            />
          </div>
        </div>
        <TabsContent value={state.tab} className="inspector-tab-content">
          {!state.collapsed &&
            (count > 2 ? (
              <div className="empty">
                {count} commits selected
                <Button
                  onClick={() =>
                    navigator.clipboard.writeText(
                      [...state.selected]
                        .sort((a, b) => a - b)
                        .map((index) => target.revision(index).id)
                        .join('\n'),
                    )
                  }
                >
                  Copy IDs
                </Button>
              </div>
            ) : result ? (
              <>
                {comparison}
                <PaneStatus>
                  <ReadState result={result} label="commit files" />
                </PaneStatus>
              </>
            ) : state.tab === 'Commit' ? (
              <div className="commit-detail scroll">
                <div className="metadata">
                  <span>Author</span>
                  <div className="commit-author">
                    <AuthorAvatar name={commit.author} />
                    <strong>{commit.author}</strong>
                    <span>{commit.date} UTC</span>
                  </div>
                  <span>Commit</span>
                  <code>{commit.id}</code>
                  <Action
                    icon="copy"
                    label="Copy ID"
                    click={() => navigator.clipboard.writeText(commit.id)}
                  />
                  <span>Parents</span>
                  <div>
                    {commit.parents.map((index) => (
                      <Button
                        key={index}
                        title={target.revision(index).subject}
                        onClick={() => select([index])}
                      >
                        <code>{target.revision(index).id.slice(0, 7)}</code>
                      </Button>
                    ))}
                    {!commit.parents.length && 'Empty tree'}
                  </div>
                  <span>Refs</span>
                  <div>
                    {target.refs
                      .filter((ref) => ref.tip === to && ref.group !== 'Stashes')
                      .map((ref) => (
                        <Badge className={'label ' + ref.group} key={ref.name}>
                          {ref.name}
                        </Badge>
                      ))}
                  </div>
                </div>
                <h2>{commit.subject}</h2>
                {commit.body && <p>{commit.body}</p>}
                <CommitFiles
                  {...props}
                  key={commit.id + ':' + choice}
                  files={files}
                  comparison={comparison}
                  open={(file) => update({ tab: 'Changes', path: file.path })}
                  reveal={(file) => update({ tab: 'File Tree', path: file.path })}
                  render={(file, preview) => renderDiff(file, true, preview)}
                />
              </div>
            ) : (
              <>
                <div className="revisions">
                  {pair && parent && (
                    <div>
                      <span>From</span>
                      <code>{parent.id.slice(0, 7)}</code>
                      <strong className="truncate">{parent.subject}</strong>
                      <span>{parent.author}</span>
                      <span>{parent.date}</span>
                      <Action
                        icon="swap"
                        label="Swap"
                        click={() => update({ selected: [from, to] })}
                      >
                        Swap
                      </Action>
                    </div>
                  )}
                  <div>
                    <span>{localComparison ? 'From' : pair ? 'To' : 'Commit'}</span>
                    <code>{commit.id.slice(0, 7)}</code>
                    <strong className="truncate">{commit.subject}</strong>
                    <span>{commit.author}</span>
                    <span>{commit.date}</span>
                    {localComparison && (
                      <Button onClick={() => update({ compareLocal: false })}>
                        → Working tree <Icon name="close" />
                      </Button>
                    )}
                    {comparison}
                    {comparingParents && !parents.length && <span>Empty tree</span>}
                  </div>
                </div>
                <FileList
                  key={state.tab}
                  root={target.path}
                  reveal={
                    snapshot || pair || localComparison
                      ? undefined
                      : (file) => update({ tab: 'File Tree', path: file.path })
                  }
                  sections={{ [snapshot ? 'File Tree' : 'Changes']: files }}
                  chosen={chosen}
                  choose={(file) => update({ path: file.path })}
                  preview={props.preview}
                  show={() => props.setPreview(true)}
                >
                  {(chosen) =>
                    snapshot ? (
                      <section className="diff">
                        <div className="diff-head">
                          <FileIcon path={chosen.path} />
                          {chosen.path}
                        </div>
                        <div className="code scroll">
                          {lines(chosen.after).map((line, index) => (
                            <div className="line" key={index}>
                              <span className="gutter">{index + 1}</span>
                              <code>{sourceLine(chosen.path, line)}</code>
                            </div>
                          ))}
                        </div>
                      </section>
                    ) : (
                      renderDiff(chosen)
                    )
                  }
                </FileList>
              </>
            ))}
        </TabsContent>
      </Tabs>
    </section>
  )
}
