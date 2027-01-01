# Navigator and search

[UI specification](README.md)

Keep Local Changes with a distinct-path count and All Commits above the navigator. An operation such as Rebase in progress appears as a readable status with a link to conflicted files. A bare target explains why Local Changes is unavailable.

## References

Start with Tags collapsed. Filtering opens matching groups and clearing the filter restores their previous expansion.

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

The tree filter matches names and paths case-insensitively and preserves matching ancestors. Clear restores prior expansion. Use an icon tab list for References (branch) and Search Commits (magnifier) below the top navigation. Give both tabs accessible names and support arrow navigation. Search Commits replaces the tree and focuses its own input. Keep the top navigation and full graph visible.

In Fork for Windows, typing edits a draft. **Enter** submits and reveals the first result. The input's magnifier opens Recent Queries and Clear Recents. The trailing × clears the query. The menu below the field selects Commit Message (default), Author, Path or Diff Content, then Repository (default) or Current Branch. Escape dismisses an open menu first. RepoPerch also accepts an abbreviated or full commit ID in Commit Message.

Show a count beside the menu and compact rows with author initial, truncated subject and date. Highlight matching text in amber and mark matching graph rows at the right edge. Selecting another result reveals that commit and its inspector without hiding the list or filtering out intervening commits. Load beyond the first page as needed. Show relevant paths when available.

Cancel superseded reads. Ignore late responses after a query, checkout or history generation changes. Keep recent queries local to the workspace session. Distinguish an empty result from an unfinished scan, timeout, offline host or unsupported operation. See [history requirements](../history.md).
