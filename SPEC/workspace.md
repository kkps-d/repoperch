# Workspace and navigation

[Specification index](README.md)

## Deployment and identity

Standalone mode serves a single local host on loopback. **Open → Browse folders** navigates that computer’s filesystem using the shared folder browser. Inspect a candidate, choose a worktree and select **Add and open**. Offer the same path from the empty workspace. Show registered checkouts under **Local repositories**. Omit host pairing, owner and remote management actions in this mode.

Persist local registrations outside Git. Seed from the current directory on first launch only. Add explicitly supplied directories without replacing the saved inventory. Registration is idempotent for the same checkout. Forgetting one worktree closes its subscriptions and removes its tabs, including in other open windows. Preserve comparisons with that repository until its last registered worktree is gone. Closing a tab alone leaves the registration intact.

For LAN access, run one [same-origin gateway](lan.md) and a Node.js agent on each computer. The gateway can also run its own agent. Agents invoke the host's Git installation through restricted read workers. Use TypeScript for the service, browser and shared request and event types. An optional [clone group](clone-comparison.md) associates repositories for comparison while preserving their independent identities.

| Entity | Identity and scope |
| --- | --- |
| Host | Stable service ID, display name, connection state, Git version and installed capabilities. A renamed host retains its identity. |
| Repository | Host ID plus a persistent ID for the common Git directory. Linked worktrees share refs, remotes, configuration and object storage. Separate clones remain independent even when their remote URLs match. |
| Worktree | Repository ID plus a persistent checkout ID. Each has its own root, HEAD, index, working files and operation state. A submodule has its own repository identity and a link to the parent path. |
| Workspace | User-owned collection of tabs and groups. A tab targets one worktree. Store its selection, layout, filters and scroll position under the user and worktree IDs. |
| Operation | Unique request ID, actor, target IDs, expected state, action, progress and outcome. Keep an operation addressable after tab closure or reconnect. |

Use the host's Git discovery commands to resolve the checkout root, Git directory and common directory. Support a linked worktree whose `.git` is a file. The owner can browse local volumes readable by the agent and register repositories on demand. A bare repository can support history and refs with worktree actions disabled. An empty repository opens to All Commits with an unborn branch and an empty history. Local Changes remains available.

[Git worktree semantics](https://git-scm.com/docs/git-worktree) · [Git status and branch state](https://git-scm.com/docs/git-status)

## Workspace and navigation contract

- A host switcher lists connected and offline machines with their available repositories. Quick Launch searches across authorized hosts and includes the host and distinguishing path in each result. A user can group different hosts' tabs into one workspace.
- Every tab has a visible host identifier. The active context displays host, repository, worktree, branch or detached revision, upstream state and pending operation.
- Provide two primary views. **Review** combines the two change lists and a diff. **History** combines a graph, reference navigator and revision inspector. Preserve the selected commit and file when moving between views, provided they still exist.
- Use browser-addressable routes for repositories, worktrees, commit IDs and file locations. Back and Forward navigate selections. A link to a historical file resolves against its immutable commit ID. A link to a working file opens the latest available state.
- Preserve keyboard navigation, focus order and visible selection. Offer configurable shortcuts with an accessible command palette. For example, provide actions for next change, previous change, open diff, reveal HEAD and focus the file filter. Provide an equivalent command for every drag gesture. Browser-reserved shortcuts require alternatives.
- On a narrow screen, switch between the file list and detail view with a persistent target header. Keep staged counts and the path visible when reviewing. Use text or icons alongside colors for change type, branch state and conflicts.

## Opening a checkout

1. Load the host list. Resolve inventories independently so an unavailable host cannot delay another. The header **Hosts** control opens each host's inventory and folder browser. Display registered checkouts, branch or detached ID, worktree path and last observation time. A new tab can select an existing checkout or add one from a paired host.
2. Quick Launch matches host, repository name and path. Arrow keys select, Enter opens or focuses the matching tab, Escape restores focus. Show the host and distinguishing path on every duplicate result.
3. Open dirty and unborn checkouts in Review, clean and bare repositories in History. Explicit deep links take precedence, followed by remembered state. Show a missing checkout message if a prior ID no longer resolves. Never substitute a same-named repository.
4. Store tab order, pinned tabs, pane widths, filters, selected side and path, comparison mode, commit ID and scroll anchor by user and target. Closing a tab stops its live subscription when the last viewer leaves. Reopening restores valid selections.
5. Use routes such as `/h/:host/r/:repo/w/:worktree/history/:oid` and `/h/:host/r/:repo/w/:worktree/review?side=staged&path=:pathId`. Validate target access on every navigation. A missing revision offers Return to history. A vanished local change offers the current list.

## Controls

Offer Refresh, Find, Copy, Compare and Open in new tab when applicable. All read actions are also available without a mouse. Keyboard focus stays visible, pane headings identify their target and screen readers receive status changes without reading the whole diff. In read-only mode omit staging, editing, checkout, remote synchronization and shell commands from all menus, shortcuts and drag targets.

## LAN access and trust

- Bind to loopback by default. For LAN use, configure a trusted HTTPS endpoint, authenticate users and authorize each host and repository. Enforce permission checks on reads, mutations, downloads and event streams. The review service accepts only authorized reads.
- Keep Git credentials, SSH agents and signing keys on their host. Use configured credential helpers and known-host settings. Redact secrets from remote URLs, activity output and errors. A missing credential produces a recoverable host-specific error.
- Treat repository text, filenames, commit messages, patches and images as untrusted input. Render text as text and isolate previews. Validate path traversal, symlink targets, repository boundaries and linked worktree paths. Require same-origin protections for browser mutations and event connections.
- Git hooks, filters, credential helpers and external tools can execute programs with the agent account's permissions. Register only trusted checkouts. Expose only reviewed, host-configured integrations. A repository-supplied custom command must never run solely because the repository was opened.
- Replace desktop file-opening actions with a browser preview, authorized download, copyable host path or a configured remote-editor link. Keep console output read-only. A general remote shell is outside this project's scope.
