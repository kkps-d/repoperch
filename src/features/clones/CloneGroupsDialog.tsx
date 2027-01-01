import { PendingState, ReadError } from '@/components/ReadState'
import { useRef, useState } from 'react'
import {
  cloneRepoKey,
  type CloneGroup,
  type CloneGroups,
  type CloneMember,
  type CloneObservation,
} from '@repoperch/contracts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/native-select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Icon } from '@/components/controls'
import { identity, type AnyCheckout } from '@/data/model'
import {
  canLink,
  link,
  member,
  remoteChanged,
  remoteChoices,
  repositories,
  suggestions,
  unlink,
  type CloneRepository,
} from './associations'

type Props = {
  checkouts: AnyCheckout[]
  groups: CloneGroups
  save: (next: CloneGroups) => Promise<void>
  close: () => void
  compare: (left: AnyCheckout, right: AnyCheckout) => void
  hostName: (host: string) => string
  observations: Record<string, CloneObservation | undefined>
  loading: boolean
  error: string
}

export function CloneGroupsDialog({
  checkouts,
  groups,
  save,
  close,
  compare,
  hostName,
  observations,
  loading,
  error: readError,
}: Props) {
  const opener = useRef(document.activeElement)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [remoteNames, setRemoteNames] = useState<Record<string, string>>({})
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const repos = repositories(checkouts, observations)
  const list = [...repos.values()]
  const proposed = suggestions(repos, groups, remoteNames)
  const left = repos.get(first)
  const right = repos.get(second)
  const canConnect = left && right && canLink(groups, left.checkouts[0], right.checkouts[0])
  const label = (repo: CloneRepository) => {
    const item = repo.checkouts[0]
    return hostName(item.host) + ' / ' + item.name + ' · ' + item.path
  }
  const describe = (item: CloneMember) => {
    const repo = repos.get(cloneRepoKey(item))
    return repo ? label(repo) : hostName(item.host) + ' / ' + item.repo
  }
  async function submit(next: CloneGroups) {
    setBusy(true)
    setError('')
    try {
      await save(next)
      setFirst('')
      setSecond('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Unable to save clone groups.')
    } finally {
      setBusy(false)
    }
  }
  function manualLink() {
    if (!left || !right || !canConnect) return
    const selection = (repo: CloneRepository) =>
      member(repo, remoteChoices(repo, remoteNames[repo.key])[0])
    void submit(link(groups, [selection(left), selection(right)]))
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        className="popup lan-popup clone-groups"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (opener.current instanceof HTMLElement && opener.current.isConnected)
            opener.current.focus()
        }}
      >
        <div className="lan-heading">
          <DialogTitle className="lan-title">Clone groups</DialogTitle>
          {(busy || loading) && (
            <PendingState inline>{busy ? 'Saving…' : 'Checking…'}</PendingState>
          )}
          <DialogClose asChild>
            <Button size="icon" aria-label="Close">
              <Icon name="close" />
            </Button>
          </DialogClose>
        </div>
        <div className="clone-status">
          {(error || readError) && <ReadError>{error || readError}</ReadError>}
        </div>
        <ScrollArea>
          <fieldset className="lan-panel" disabled={busy || loading}>
            {groups.groups.length > 0 && <h3>Linked repositories</h3>}
            {groups.groups.map((group) => (
              <LinkedGroup
                key={group.id}
                {...{ group, repos, observations, describe, compare }}
                update={(item, changes) =>
                  void submit({
                    ...groups,
                    groups: groups.groups.map((candidate) =>
                      candidate === group
                        ? {
                            ...group,
                            members: group.members.map((current) =>
                              current === item ? { ...current, ...changes } : current,
                            ),
                          }
                        : candidate,
                    ),
                  })
                }
                remove={(item) => void submit(unlink(groups, item))}
              />
            ))}
            {proposed.length > 0 && (
              <section>
                <h3>Suggested matches</h3>
                <p>Check that both clones track the same project before linking them.</p>
                {proposed.map((pair) => (
                  <div key={JSON.stringify(pair)} className="clone-card">
                    <div className="clone-actions">
                      <strong>{describe(pair[0])}</strong>
                      <Icon name="swap" />
                      <strong>{describe(pair[1])}</strong>
                    </div>
                    <div className="clone-actions">
                      <small>
                        {pair[0].remote} · {pair[0].match}
                      </small>
                      <Button
                        onClick={() =>
                          void submit({ ...groups, dismissed: [...groups.dismissed, pair] })
                        }
                      >
                        Dismiss
                      </Button>
                      <Button variant="outline" onClick={() => void submit(link(groups, pair))}>
                        Link
                      </Button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            <section>
              <h3>Link manually</h3>
              {list.length < 2 ? (
                <p>Register two repositories to link their clones.</p>
              ) : (
                <>
                  <div className="clone-actions">
                    <NativeSelect
                      aria-label="First repository"
                      value={first}
                      onChange={(event) => setFirst(event.target.value)}
                    >
                      <option value="">First repository</option>
                      {list.map((repo) => (
                        <option key={repo.key} value={repo.key}>
                          {label(repo)}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      aria-label="Second repository"
                      value={second}
                      onChange={(event) => setSecond(event.target.value)}
                    >
                      <option value="">Second repository</option>
                      {list.map((repo) => (
                        <option
                          key={repo.key}
                          value={repo.key}
                          disabled={
                            !!left && !canLink(groups, left.checkouts[0], repo.checkouts[0])
                          }
                        >
                          {label(repo)}
                        </option>
                      ))}
                    </NativeSelect>
                    <Button variant="outline" disabled={!canConnect} onClick={manualLink}>
                      Link repositories
                    </Button>
                  </div>
                  {left && right && !canConnect && (
                    <p>Select a different repository outside the linked group.</p>
                  )}
                  {list.some(
                    (repo) => new Set(repo.observation?.remotes.map(({ name }) => name)).size > 1,
                  ) && (
                    <details>
                      <summary>Choose fetch remotes for suggestions</summary>
                      {list.map((repo) => {
                        const names = [
                          ...new Set(repo.observation?.remotes.map(({ name }) => name)),
                        ]
                        if (names.length < 2) return null
                        return (
                          <label key={repo.key} className="clone-actions">
                            <span>{label(repo)}</span>
                            <NativeSelect
                              value={remoteNames[repo.key] ?? ''}
                              onChange={(event) =>
                                setRemoteNames({ ...remoteNames, [repo.key]: event.target.value })
                              }
                            >
                              <option value="">Automatic</option>
                              {names.map((name) => (
                                <option key={name}>{name}</option>
                              ))}
                            </NativeSelect>
                          </label>
                        )
                      })}
                    </details>
                  )}
                </>
              )}
            </section>
          </fieldset>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}

function LinkedGroup({
  group,
  repos,
  observations,
  describe,
  compare,
  update,
  remove,
}: {
  group: CloneGroup
  repos: Map<string, CloneRepository>
  observations: Props['observations']
  describe: (member: CloneMember) => string
  compare: Props['compare']
  update: (item: CloneMember, changes: Partial<CloneMember>) => void
  remove: (item: CloneMember) => void
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const checkout = (key: string) => {
    const choices = repos.get(key)?.checkouts
    return choices?.find((item) => identity(item) === chosen[key]) ?? choices?.[0]
  }
  const keys = group.members.map(cloneRepoKey)
  const left = checkout(keys.includes(first) ? first : keys[0])
  const right = checkout(keys.includes(second) ? second : keys[1])
  const firstMember = group.members[0]
  const sharedRemote =
    firstMember.match &&
    group.members.every(
      (item) => item.match === firstMember.match && item.remote === firstMember.remote,
    )
  return (
    <section className="clone-card">
      {group.members.map((item) => {
        const key = cloneRepoKey(item)
        const repo = repos.get(key)
        const target = checkout(key)
        const observation = target && observations[identity(target)]
        const branches = observation?.branches ?? []
        const changed = repo && remoteChanged(repo, item)
        const current = repo && (remoteChoices(repo, item.remote)[0] ?? remoteChoices(repo)[0])
        return (
          <div className="clone-member" key={key}>
            <div className="clone-actions">
              <Icon name="host" />
              <strong>{describe(item)}</strong>
              <Button onClick={() => remove(item)} aria-label={'Unlink ' + describe(item)}>
                Unlink
              </Button>
            </div>
            <div className="clone-actions">
              {target && repo && repo.checkouts.length > 1 && (
                <NativeSelect
                  aria-label={'Worktree for ' + describe(item)}
                  value={identity(target)}
                  onChange={(event) => setChosen({ ...chosen, [key]: event.target.value })}
                >
                  {repo.checkouts.map((entry) => (
                    <option key={identity(entry)} value={identity(entry)}>
                      {entry.path}
                    </option>
                  ))}
                </NativeSelect>
              )}
              <NativeSelect
                aria-label={'Branch for ' + describe(item)}
                value={item.branch ?? ''}
                onChange={(event) => update(item, { branch: event.target.value || null })}
              >
                <option value="">Match branch name</option>
                {item.branch && !branches.includes(item.branch) && (
                  <option value={item.branch}>{item.branch} · unavailable</option>
                )}
                {branches.map((branch) => (
                  <option key={branch}>{branch}</option>
                ))}
              </NativeSelect>
              {!sharedRemote && (
                <small>{item.match ? item.remote + ' · ' + item.match : 'Manual link'}</small>
              )}
            </div>
            {changed && (
              <div className="clone-actions">
                <p role="status">
                  Remote changed ·{' '}
                  {current ? current.name + ' · ' + current.url : 'No matching fetch remote'}
                </p>
                <Button
                  variant="outline"
                  onClick={() =>
                    update(item, {
                      remote: current?.name ?? null,
                      match: current?.url ?? null,
                    })
                  }
                >
                  Keep link
                </Button>
              </div>
            )}
          </div>
        )
      })}
      <div className="clone-actions clone-compare-actions">
        {sharedRemote && (
          <small>
            {firstMember.remote} · {firstMember.match}
          </small>
        )}
        {group.members.length > 2 && (
          <>
            <NativeSelect
              aria-label="Compare from"
              value={left ? cloneRepoKey(left) : ''}
              onChange={(event) => setFirst(event.target.value)}
            >
              {group.members.map((item) => (
                <option key={cloneRepoKey(item)} value={cloneRepoKey(item)}>
                  {describe(item)}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect
              aria-label="Compare with"
              value={right ? cloneRepoKey(right) : ''}
              onChange={(event) => setSecond(event.target.value)}
            >
              {group.members.map((item) => (
                <option key={cloneRepoKey(item)} value={cloneRepoKey(item)}>
                  {describe(item)}
                </option>
              ))}
            </NativeSelect>
          </>
        )}
        <Button
          variant="default"
          disabled={!left || !right || cloneRepoKey(left) === cloneRepoKey(right)}
          onClick={() => left && right && compare(left, right)}
        >
          <Icon name="swap" /> Compare
        </Button>
      </div>
    </section>
  )
}
