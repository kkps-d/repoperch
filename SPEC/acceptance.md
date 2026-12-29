# Read-only acceptance checks

[Specification index](README.md)

Use disposable, writable fixtures. Run the agent under the account that owns the checkout and edit the fixture with a separate Git process. The P0 gate is every P0 row below. Record OS, Git version, fixture size, storage, latency and browser for performance runs.

## P0

| Fixture and action | Expected result |
| --- | --- |
| Open two hosts with a clone named app and branch main. Switch tabs while a slow diff loads. | Every response stays associated with its host. A late response never replaces the active file. |
| Open unborn, detached, bare and missing checkouts. | First-commit label, detached ID, history-only view and missing-target state are distinct. |
| Stage one hunk externally and then edit the same path. | One distinct path appears on both sides. Each preview uses the correct endpoints. |
| Edit the same line repeatedly without changing the status letter or file length. | The current working preview refreshes. The staged preview stays stable. A burst schedules bounded rescans. |
| Rename a file, change its mode, delete another and add a path containing spaces, Unicode or a leading dash. Include tabs where supported. | Path identity survives parsing and navigation. Both rename paths and mode changes remain visible. |
| Inspect a CRLF file, a missing final newline, a binary, a very long line, an LFS pointer and a symlink outside the root. | Correct line positions, bounded previews and no traversal or downloads. |
| Compare a replacement with unequal line counts in both layouts, then toggle wrapping and whitespace. | Blank padding has no number. Hunk navigation and the reading position survive layout changes. |
| Load a root, a merge and an octopus merge. Switch parent selection. | Roots use the empty tree. All shows each changed path once. Verify each applicable parent diff on a shared path. Each parent produces its own file list. Parent links preserve order. |
| Page a graph one row at a time and again in pages of 100. Advance a branch midway. | For the same frozen roots, node IDs, colors and edges match. New history is offered separately. |
| Open linked worktrees. Change a common ref and edit a file in only one checkout. | Shared labels refresh in both tabs. Each checkout keeps its own index and file data. |
| Disconnect one host, reconnect after an event gap, then revoke authorization. | Stale data is labeled, other hosts work, a full resync follows the gap and revoked data is purged. |
| Ctrl/Cmd-click a second graph row, swap, reload and extend a selection to three rows. | Changes shows the ordered pair and reverses the patch. Reload preserves direction. Three selections show a count with inspector tabs disabled. |
| Compare divergent branches directly and from their merge base. | Show both sides in direct mode and only destination changes in merge-base mode. Distinguish unrelated, shallow and ambiguous histories. Reject foreign generation, cursor and base values. |
| Request a foreign target, forged path ID, arbitrary object, traversal path and a write method. | Reject before exposing content or running unauthorized commands. |
| Register a writable checkout and run all read routes against it under filesystem and process monitoring. | Registration succeeds. Review creates no repository writes, lockfiles, ref changes, hooks, external diff helpers, network Git operations or lazy object downloads. Compare index bytes, refs, working bytes and Git metadata before and after. |
| Trigger a busy index, missing object, canceled diff and Git timeout. | Bounded retries, visible errors and no fabricated clean state. Other tabs stay usable. |
| Scroll 100,000 commits and load a checkout with 1,000 changed paths. | Bounded rendered rows and cache usage. Measure the warm first page and refresh against [performance targets](live-refresh.md#performance-and-failure-handling). |

## P1 and P2

- From a changed path, open history for a file that was renamed after its first commit. Confirm that an earlier revision displays its old name and content. Edit the working copy during review and verify that the pinned source stays unchanged. Open blame, inspect an unchanged line's original author and commit, then reveal it in the graph.
- In File Tree, open a nested folder at an older commit. Check that unopened folders have no content requests. Reveal the path from Changes, step to a revision where the file is absent, then return. Check binary content, a symlink and a gitlink without reading external targets. Verify that a limited host hides unsupported actions.
- Register two agents with the same checkout name and a different version of the same file. Verify tree, content, history and attribution on each. Reject a request that combines the other checkout's history generation and revision with this target.

- In real history, open Search Commits, type a mixed-case message and verify no search before Enter. Check first-result selection, highlighting, navigation beyond the first page, clearing and recovery after no matches. Check author, hash, path and changed-line matches. A commit reachable only from a different branch must disappear under Current Branch.
- Expand a changed file on Commit and verify the diff against the selected parent. Switch merge parents, then use the file icon action to open that path on Changes. Also check a non-first file, independent expansion and Collapse All.

Verify that selecting a ref never switches branches, a stash preview never applies it, and reversing a comparison exchanges both endpoints. Follow a renamed file, inspect blame at a pinned revision and cancel a long changed-text search. For the additional review views, check the following cases.

- Compare a commit with staged, unstaged, partially staged and untracked paths. Verify cumulative tracked content and exclude untracked files. Edit the selected path on disk and verify its comparison refreshes. Return to a normal commit and confirm the parent diff is restored.
- Open a static image addition from an inline Commit diff. On a two-sided image diff drag the Swipe divider and adjust Onion Skin with the keyboard. Confirm unsupported binaries, oversized images and malformed content fail safely.
- Check all five statistics sections and an inclusive author-date range with two contributors. Reset to all dates, test an empty range and ensure the dialog scrolls on narrow screens. Verify shallow history is labeled.

See [future acceptance scenarios](future/acceptance.md) for the original 24 end-to-end checks.
