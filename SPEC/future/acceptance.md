# Full workflow acceptance scenarios

[Specification index](../README.md)

Use disposable local clones and a local bare remote for these checks. Verify Git outcomes independently of the UI, including the index, working bytes, refs and operation state.

| Scenario | Expected result |
| --- | --- |
| Same names on two hosts | Open two clones with the same name and branch. Stage a file on host A. Only A's index changes. Switching tabs restores the correct draft and host label. |
| Two linked worktrees | Open the main checkout and a feature worktree. A new branch appears in both. A draft and staged file appear only in the relevant checkout. Selecting an occupied branch offers the existing checkout. |
| First commit | Initialize an empty directory, stage a new file, unstage it and stage it again. The file survives unstaging and the first commit has no parents. |
| Split a change | Stage one of two hunks in a file, then unstage one selected line. Compare the staged diff with the requested subset. Commit it and verify all remaining edits are still present. |
| Agent rewrites a file | Change bytes after the browser displays a diff while keeping the same status letter. The old selection is rejected and the new diff appears. |
| Index changes during review | Stage another path from a second process before Commit. The service requires review of the new index. An unstaged-only change does not enter the commit. |
| File edge cases | Review a rename, deleted path, executable-bit change, binary, CRLF file, missing final newline and a path containing a tab or leading dash. Verify each operation affects the intended path. |
| History inspection | Open a merge commit, compare both parents, collapse and reopen its history, then inspect an unchanged file in File Tree. The checked-out branch and working copy stay intact. |
| Failed push | Reject a push after a successful commit. The browser shows the local commit and offers retry. Retry publishes the same object ID without creating a second commit. |
| Remote advances | Advance the remote after previewing a rewritten push. The lease fails and the remote's new commit survives. |
| Conflict and reconnect | Interrupt a multi-commit rebase on a conflict, close the browser and reconnect. Show the correct sides and operation step. Resolve, stage and continue or abort. Verify the final branch and file contents. |
| Stash and recovery | Stash one file, leave another in place and reapply the stash. Force an apply conflict and verify the entry survives. Recover a former commit through a new branch from the reflog. |
| Duplicate request | Drop the connection after accepting a commit and resend the same request ID. The operation resolves to the original result and history acquires exactly one new commit. |
| Offline host | Disconnect one machine during review. Its cached view becomes stale and writes are disabled. Another host remains usable. Reconnect and verify a fresh snapshot before enabling writes. |
| Permissions | Attempt a write from a review-only account, a file read outside a registered root and a request for another user's repository. Each is rejected by the service. |
| Large history | Scroll through a graph with 100,000 commits and merges across page boundaries. Verify stable selection, continuous graph lanes and bounded rendering work. |
| Stage during commit construction | Pause after validating tree T, stage another file externally, then finish. The commit tree equals T and the added file stays staged. |
| Branch moves during commit | Advance the intended ref before publication. The conditional update fails, preserves the competing tip and never triggers push. |
| Hook or signing failure | Install a required hook that changes content or make signing unavailable. Require re-review or block. No unapproved candidate reaches the branch. |
| Retry after local advance | Reject publication of C, advance the local branch to N, then retry. The remote receives C and N remains outgoing. |
| Lost push acknowledgement | Let the remote accept C and drop the response. Reconnect and reconcile as successful without a second write. |
| Hard reset collision | Put an untracked file, ignored directory and unrelated path in the checkout. Target a tree obstructed by the first two. Preview names both and blocks execution. All three survive. |
| Destructive preview becomes stale | Edit an affected path after approval. Invalidate the preview. With no exclusive writer coordination, offer a separate checkout. |
| Dialog scope | Filter out one staged path, select another and open Commit. The summary includes both. Escape returns to the original selection with the draft preserved. |

## Delivery order

1. **Review across hosts.** Ship authenticated host connections, repository discovery, workspace tabs, live status, history graph, commit inspection, file tree, search and text diffs. A user can inspect an agent's work from another computer.
2. **Commit and publish.** Add selective staging, draft persistence, commit and amend, branch checkout and creation, remotes, fetch, pull, push, activity tracking and stale-state validation. Include conflict detection and a safe route to resume or abort supported operations.
3. **Parallel development and recovery.** Add worktree creation and removal, full conflict resolution, stash, patch exchange, comparisons, file history, blame, reflog, cherry-pick, revert, reset, interactive rebase and bisect.
4. **Specialized workflows.** Add submodules, LFS, image comparison, hosting integrations, signing management, branching conventions, statistics and approved external tools. Gate each integration on host capabilities.

The first write-enabled release must publish exactly the reviewed content on the intended computer even when checkouts share a name.
