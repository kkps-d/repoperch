# Navigator and search

[UI specification](README.md)

Keep Local Changes with a distinct-path count and All Commits above the navigator. An operation such as Rebase in progress appears as a readable status with a link to conflicted files. A bare target explains why Local Changes is unavailable.

## References

Use a single scrollable tree. Show Worktrees first when linked checkouts exist, then Branches, Remotes, Tags, Stashes and Submodules. Group slash-separated branch names and group remote branches by remote. Sort folders first, then names using a stable numeric-aware order. Keep an accessible heading for empty groups. Indent by about 14 px per level. A chevron expands only the group.

| Target | Activation | Additional context |
| --- | --- | --- |
| Local or remote branch | Reveal tip in All Commits and select it | Current checkmark, upstream, incoming/outgoing counts and worktree occupancy |
| Tag | Reveal peeled commit when available | Tag name and annotation if available |
| Stash | Open its saved change comparison | Message, object ID and base |
| Worktree | Single-click to reveal its tip. Double-click, Enter or Open to focus or open the checkout | Directory, location, branch or detached revision, lock state and Copy Path |
| Submodule | Open an initialized, accessible checkout | Gitlink path, recorded revision and availability |

### Worktree behavior observed in Fork

The main checkout lists its siblings under Worktrees. In a linked checkout, the main checkout sits above the indented linked rows. Emphasize the active worktree and checked-out branch independently of graph selection. Distinguish identical checkout names using their parent folders. Opening a sibling keeps the original tab and inserts the new tab beside it. Returning to a checkout restores its own file, history and view state.

Use the output of Git worktree discovery even for unregistered siblings. A selection must never switch HEAD. Explicit Open registers the selected checkout on the same host using a session-scoped directory handle. Reuse existing registrations and focus matching tabs. Branches occupied by another worktree offer Open Worktree. Show unavailable entries without offering destructive actions. Hide native Explorer and deletion actions in the browser.

Keep branch selection distinct from the checked-out branch. Double-clicking a ref only reveals it. Pinning changes navigation preferences. A dedicated Scope action limits the graph to reachable commits and shows a removable filter above the graph. A ref outside the current scope offers Clear scope and reveal. Missing upstream data displays Unknown. Never represent an unknown count as zero.

## Searching

The tree filter matches names and paths case-insensitively and preserves matching ancestors. Clear restores prior expansion. The Search mode replaces the tree with criteria, retaining the top navigation and graph. Support message, author, path and changed text with current branch or all refs scope. Default to message. Enter submits, Escape dismisses suggestions before leaving search. Cancel stale requests.

Show search results with subject, abbreviated ID and matching paths if available. Selecting a result opens the commit inspector and reveals its position in full history. Keep results and scroll available on Back. Distinguish no matches, unsupported scope, missing objects and an incomplete timed-out search. See [history requirements](../history.md).
