# History and graph

[Specification index](README.md)

## P0 graph traversal

Start from locally available branch, remote-tracking and tag tips plus HEAD and the tips of linked worktrees, including detached checkouts. Peel tags to commits, ignore noncommit targets and label detached HEAD explicitly. Deduplicate identical tips while retaining all labels. Show the current branch and its local tracking counts. Keep stash history out of the default graph.

Resolve roots once per traversal and retain the graph generation. Use `git rev-list --date-order --parents <resolved-tips>` to interleave recent activity by committer time while keeping children above parents. Feed large root sets via standard input. Preserve Git's parent order. Load author, timestamp, subject and decorations in batches. Do not sort a page independently by date. A parent with a newer timestamp still belongs below its children.

### Lane assignment

Maintain an ordered list of pending commit IDs across rows. Each pending ID occupies one column and owns a color chosen from a contrast-tested palette.

1. If the row ID is pending, use its lane. Otherwise append a lane for a new tip. Snapshot the incoming column positions.
2. Consume that lane. Insert the first unseen first parent at the consumed position with its color. Insert additional unseen parents immediately to its right in parent order with new colors. If a parent is already pending, connect to its existing lane without duplicating it.
3. Draw through-lines for unrelated pending IDs from their incoming to outgoing columns. Draw one edge per parent, joining existing lanes where applicable. Compact columns only across the row boundary. Roots end their lane. Show a shallow boundary or missing parent as a labeled stub.
4. Record the outgoing lane list, colors and traversal position for the next row. Commit IDs identify nodes. Colors can repeat and have no semantic meaning. Expose parents as keyboard-accessible links.

For a merge M with parents A and B that both point to R, a valid sequence is M, A, B, R. The pending lanes after each row are [A, B], [R, B], [R], then []. Paging after A must reproduce the same joins and colors as one uninterrupted traversal.

### Paging and display

Use 100 rows by default. A cursor retains the frozen roots, traversal position, pending lanes and filter identity. Reuse one traversal or replay the same frozen ordering to a checkpoint. Expire idle traversal state after five minutes. On expiry reload around the selected ID and show a visible gap if the commit is no longer reachable. Never splice rows from different generations.

Virtualize fixed-height single-line rows with 20 rows of overscan above and below the viewport. Draw edges using the incoming and outgoing positions even when neighboring rows are outside the rendered window. Keep author, date, ID and subject aligned during horizontal graph scrolling. Offer a full subject on focus. New commits show a refresh affordance while the user is reading older history.

Show the author timestamp in the browser’s local time zone in the All Commits Date column. Keep the UTC timestamp available on hover and show the original Git offsets in the commit inspector.

For opt-in Gravatar pictures, batch author lookups around visible rows and the selected commit. The Git service trims and lowercases the author email and returns its SHA-256 hash. Only the browser requests the image, using HTTPS, no credentials or referrer, and a 404 fallback. Keep hashes out of persisted workspace state. See [workspace preferences](ui/workspace.md#toolbar-and-tabs).

### Commit inspector

Click or arrow to select. Update metadata first, then changed paths and the selected diff. Ignore late results after a different selection. Show full message, author and committer, time zones, full copyable ID, labels and ordered parents. A root compares against the empty tree. Default merges to All and keep the chosen parent visible. Combine paths from each parent comparison, keeping each path once. Changing parent updates paths and the [diff](diffs.md). Back restores row, scroll and inspector state.

## Reference and file navigation

P1 adds these workflows.

- Filter the navigator by local branch, remote, tag or worktree name. Selecting a ref reveals its tip. A separate filter scopes traversal to reachable history. A branch checked out elsewhere links to its registered checkout. Show stash entries by object ID and compare their saved tree with their base.
- Select two commits to compare endpoint trees. Swap reverses paths, counts and diff direction. A separate branch review compares the merge base to the selected tip. Show all candidate bases if ambiguous and request a choice. Explain missing common history.
- Use [Search Commits](ui/sidebar.md#searching) against a frozen graph. Repository uses the traversal's roots. Current Branch follows every parent reachable from the checkout HEAD, including merged history. An unborn HEAD has no branch results. Preserve graph order and select by full object ID.
- Match message subject or body, object ID prefix, author name or email, changed path (including a previous name) or added and deleted text. Use literal, case-insensitive matching with ASCII case folding for diff text. Context alone never qualifies. Return each commit once with matching paths where applicable. See the [search API](read-api.md#commit-search).
- [File Tree](ui/commit-inspector.md#revision-tree) lists one directory at a time at a pinned revision. Preserve a selected path across revisions, showing absence explicitly. Restore it by paging its ancestor directories after a server restart.
- [File history and blame](ui/commit-inspector.md#history-and-line-attribution) follow detected renames and identify the source revision and original line for each requested line range. Use [pinned Git reads](git-reads.md#revision-files) for both standalone and LAN targets. A working-copy edit arriving during inspection does not advance the pin.

[Git history options](https://git-scm.com/docs/git-log) · [Revision traversal](https://git-scm.com/docs/git-rev-list)
