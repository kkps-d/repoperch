# Commit inspector

[UI specification](README.md)

The lower History pane has Commit, Changes and File Tree tabs plus an expand-to-workspace action and collapse toggle. Collapse hides the body and keeps the tab strip. Selecting a tab restores the previous height. Expanded mode temporarily fills the main area. Escape restores the split and the previous focus. Preserve the inspector tab while moving through single revisions.

## Single revision

In **Commit**, each changed path has a disclosure arrow, Git status and file type icon. Clicking the path or arrow toggles a unified diff immediately below it. Keep other expanded paths open. Expand All and Collapse All apply to the displayed list. Defer offscreen loads and keep binary, truncated and failed responses local to the affected file. Reset expansion on revision or comparison parent changes.

Give each row a separate icon button named for its file that opens **Changes** with that exact path selected against the same parent. Activating the button must not also toggle the inline diff. Both actions must be keyboard accessible. The Commit summary lists up to 100 paths. When more exist, offer View all changes to reach the full list. Show the parent selector beside the file count only for merges. For a single parent, show its ID once in the Parents row.

| Tab | Contents | Interaction |
| --- | --- | --- |
| Commit | Author, committer if different, timestamps and offsets, refs, full ID, ordered parents, subject, body and paths | Copy ID, activate a parent, expand a file inline or expand all visible paths with bounded lazy loading |
| Changes | Revision strip with chosen parent, searchable path tree on the left, diff on the right | Default to All for merges. Choose a parent to filter the tree and diff. Preserve a surviving path. |
| File Tree | Entire selected snapshot with directory tree and read-only content | Load directories on demand. Keep the selected path when stepping through history. Show a missing-path state if absent. |

Select a root commit against the empty tree. The parent link navigates, while the comparison selector changes the baseline in place. In Commit and Changes, use a shadcn dropdown with All and numbered parent IDs. All shows the union of changed paths in parent order. A path changed against several parents appears once. Its diff starts with the first applicable parent and offers a file-specific selector for the other comparisons. A deleted file can open its parent version. The file menu offers History and Blame when available. History lists revisions touching the selected path. Blame aligns line text with the responsible revision and links to it. Back restores the previously read line.

## Two revisions

**Observed in Fork for Windows.** Extending a selection with Shift+Down from File Tree highlights both rows and activates Changes. The two stacked revision summaries use contrasting red and green IDs. The vertical arrow swaps revisions while keeping the selected file visible. Three selected rows disable all inspector tabs and show the count with “Select two commits to see difference between them”. Returning to one row keeps Changes active.

**RepoPerch behavior.** Ctrl/Cmd-click toggles individual rows. Shift extends a contiguous selection. Only compare commits from the same checkout and history generation. Branch shortcuts resolve to full commit IDs. Compare with HEAD uses committed trees and excludes local modifications. These branch shortcuts and the explicit mode control are RepoPerch additions.

Show Changes with stacked **From** and **To** headers containing author, short ID, date and subject. Disable Commit and File Tree with a single-selection explanation. Default to ancestor → descendant where known. For unrelated tips place the earlier commit timestamp first, breaking ties by full ID. Compute the endpoint tree comparison. Swap reverses the two IDs, file status, path direction and line signs as one update. Preserve the path when possible.

Returning to a single selection keeps Changes active, restores its parent baseline and removes Swap. Clear any pair-specific filter when switching target. A failed comparison retains both headers with Retry and the error reason. A late diff can populate only the matching ordered pair, parent and path.

Direct mode compares From to To. Merge-base mode keeps both endpoint headers and compares their best common ancestor to To. Identify the effective base. Request a choice when there are multiple best bases. If history is shallow or unrelated, explain why and let the user switch back to Direct. Never silently change modes. Swapping in merge-base mode reviews the other side of the divergence.

## History and line attribution

**Observed in Fork for Windows.** History opens in a separate window with the file path, branch, a dated strip of changes, a chronological list with the newest revision first and a diff to the right. Rows include author, date, short ID, subject, status and path. Large changes offered Load Diff. The Blame window opened during inspection but the capture failed. The following attribution interactions are RepoPerch design decisions.

In the browser, open a dialog over the original workspace. History shows one revision against its parent. File shows the snapshot. Blame links each line to its origin. Move with Up/Down or use a timeline marker. Follow an attribution and use Alt+Left to restore the previous attribution and scroll offset. Reveal in RepoPerch returns to the graph with the correct commit selected. Escape dismisses the top layer. Stack revisions over the reader at narrow widths.

The demo fixture follows the parent with matching content at merges, otherwise the first parent. It follows the current path for up to 200 changes. Live history uses native Git to track detected renames and attribute lines at the pinned revision. Use the historical path belonging to the selected revision when opening a diff, source or blame. A local tracked file starts from committed HEAD. An untracked file has no committed history.

## Revision tree

Show File Tree alongside Commit and Changes when the host supports revision files. **Show File Tree** on a graph row selects that revision. **Show in File Tree** on a changed file opens its containing folders and reveals the exact file at the selected commit. Omit this action for deletions.

Keep directories collapsed until expanded or required to reveal a path. Retain file icons, fit long names with a full-path tooltip and display a read-only viewer beside the tree. On a narrow screen provide a route back to the tree. Keep the file selection scoped to the checkout as the revision changes. If the selected path is absent, explain that it is missing and keep the previous path available for a return visit. Discard obsolete responses on a revision or checkout change.
