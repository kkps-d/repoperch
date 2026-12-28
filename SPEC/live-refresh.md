# Live refresh and caching

[Specification index](README.md)

Use the local Git process as the authority. Read status using porcelain v2 with NUL-delimited paths and branch information. Read refs, worktrees and graph parents using structured output. Preserve full object IDs internally, including SHA-256 repositories. Use unambiguous abbreviations for display.

Return a coherent snapshot containing HEAD, branch, upstream, ahead/behind counts, staged and unstaged paths, unmerged entries, operation state and a revision token. Include original and destination paths for renames, file modes, and submodule state. Avoid interpreting filenames as shell text or splitting them on whitespace. Preserve raw path identity for filenames the browser cannot represent losslessly.

Watch the checkout and Git metadata. Coalesce event bursts, rescan on focus and reconnect, and periodically reconcile missed events. A shared-ref change invalidates relevant linked worktrees. A working-file change only invalidates affected checkouts. An offline host retains a visibly stale last view with its last successful refresh time. Disable writes until a fresh snapshot is available.

For history, page by stable cursor bound to a ref snapshot and filter. Carry graph lane information across pages. A refresh can announce new commits while keeping the user's current selection anchored to its object ID. Preserve parent links under filtering. Render merge commits with a selectable parent and clearly label the diff basis. Compare two commits as endpoint trees by default. Offer a separately labeled merge-base comparison for branch review.

## Refresh policy

- Watch active worktrees, their actual Git directories and shared metadata. Include HEAD, index replacement, loose and packed refs, reftables, stash changes, config and operation markers. A linked checkout may have a .git file. Watch parent directories so atomic replacements remain visible.
- Treat events as invalidations. Coalesce for 150 ms, with a maximum wait of one second during continuous edits. Permit one scan per checkout. If another event arrives while scanning, mark it dirty and rerun once after completion. Rescan on focus, manual refresh, browser reconnect and watcher overflow.
- Reconcile active tabs every 15 seconds, background tabs every 60 seconds. If native watching fails, show polling status and poll active tabs every three seconds. Stop background polling when no clients remain. These intervals are initial tuning values.
- Read HEAD and index identity around the scan. Retry an unstable scan twice, then keep the previous snapshot labeled **Updating**. Preserve distinct generations for refs and local status. Working files can change without altering status letters. Revalidate visible content by digest on relevant events and periodic reconciliation.
- Deliver ordered server-sent events using the [read API](read-api.md). On loss of contact show the observation time, retain already visible data in memory, and reconnect with jittered backoff from one to 30 seconds. A sequence gap or server restart triggers a full resync. Purge cached data immediately on sign-out or revoked access.

## Invalidation rules

| Change | Refresh | Preserve |
| --- | --- | --- |
| Agent edits an already modified path | Working comparison, path metadata and status | Staged preview if its index entry and base match |
| Index replaced | Both lists and affected previews | Selected path and side if still present |
| Branch moves or switches | HEAD, refs, counts, graph roots and staged comparisons | Pinned historical commit by full ID |
| Shared refs change | Related worktrees' refs and upstream counts | Other worktrees' local working content |
| Repository removed or replaced | Recheck registration, stop stale subscriptions | Other hosts and tabs |

Key immutable blobs by authorized repository, object format and ID. Key comparisons by both endpoints, path identity, renderer options and relevant attribute state. Bound caches by bytes and use least-recently-used eviction. Never cache a working preview solely by path. Apply a response only when its target, generation and request selection still match. Keep a scrolled review anchored to the nearest surviving unchanged line. If that anchor vanishes, show **Content changed** and a jump to the first new hunk.

## Performance and failure handling

Use virtualized commit and file lists, lazy tree expansion, cancellable diff reads and bounded previews. A user should be able to switch hosts while a long history query runs. For large files, show size and an explicit load action. Never treat a truncated diff as a complete review.

Proposed test targets on a wired LAN with a warm service and a local SSD are a first history page of 100 commits within one second and a refreshed status within two seconds for a checkout with 1,000 changed paths. Measure Git subprocess time separately from transfer and rendering. For slower operations, show progress or a waiting state and allow the user to continue navigating.

[Git status formats](https://git-scm.com/docs/git-status) · [Git diff comparison forms](https://git-scm.com/docs/git-diff)
