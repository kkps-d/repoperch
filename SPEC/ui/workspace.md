# Repository workspace

[UI specification](README.md)

The screen labels **Local Changes** and **All Commits** map to the Review and History routes in the [workspace contract](../workspace.md). Keep the two routes mounted logically so switching views preserves each selection.

## Toolbar and tabs

- Open and Ctrl/Cmd+K invoke Quick Launch. The tab strip’s plus button lists up to ten recently opened checkouts, newest first, and Browse folders. Show the host and path for each entry. Exclude forgotten checkouts. Refresh rereads the active target. Ctrl/Cmd+F and Find in Quick Launch open the relevant search input. Narrow screens also offer Find in More. The central context shows host, repository and branch, with the full worktree path on expansion. Hosts lists reachability and observation time. More contains Reset layout. Choose Unified or Split in the diff viewer.
- The left panel button before Repositories toggles the navigator on desktop and opens its drawer on narrow screens. The bottom panel button in the inspector collapses or restores commit details.
- **More → Gravatar** is off by default. Explain that enabling it sends author email hashes to Gravatar from the browser. Save only the setting per browser workspace and sync it across tabs. Show initials in the Author column and Commit details while loading, offline, in demo mode, on unsupported hosts or when a picture is missing. Disable lookups immediately when the setting is turned off.
- A tab represents one host, repository and worktree tuple. Show host, repository, optional distinguishing worktree segment, dirty indicator and close button. Expose the full path and change counts in its accessible name. Keep the current tab visible during overflow. Offer overflow search and previous/next scroll buttons.
- Click activates. Middle-click or Close removes only the workspace tab. Select the most recently active surviving tab, otherwise show Repositories, including after a reload. When no clones are linked, list registered checkouts there for direct opening. A close action never deletes a checkout. Keep recently closed targets available until sign-out.
- Drag a repository tab by its label with a pointer or by its grip on a touch screen. Nearby tabs slide aside and the strip scrolls when the pointer reaches an edge. Drop to save the order or press Escape to cancel. Repositories stays first and the current checkout stays selected. The tab menu offers Move left and Move right. On a focused tab, Alt+Shift+Left/Right does the same. Respect reduced motion when shifting tabs and settling the drop.
- A dirty indicator opens Local Changes. An ordinary activation restores the last view. Deep links override stored view state. New tabs default to All Commits, including dirty, unborn and bare checkouts. Restore explicit view choices per worktree. A detached revision shows its abbreviated ID and the word Detached.

## File and folder picker

Use the same [picker](../../src/features/picker/FilePicker.tsx) for file, folder and repository selection. The caller supplies a host-specific source, a confirmation callback and the dialog title. Only repository mode calls Git. File and folder mode are component capabilities for future callers. Production opens the picker in repository mode.

- Open from **+ → Browse folders**, Quick Launch, the empty workspace or a machine’s management screen. Prefer the active online host and a registered checkout’s parent. A change of host clears selection, preview and navigation history. Never reuse a handle across hosts.
- List favorites and drives separately. Offer recent directories from this session. Navigate with Back, Forward, Parent, the path bar and folders. Keep the host and path accessible on narrow screens.
- In list view, click to select and double-click to enter a folder. Column view retains browsed ancestors. Sort by name, date modified or kind. Filter the loaded entries of the current folder. Offer another page when available, including when there are no matches. Hidden items start off.
- Use arrow keys to move through entries, Enter to open a selection, and Ctrl/Cmd+F to focus folder search. Cancel leaves the inventory untouched. Preserve the ability to navigate away from inaccessible or expired directories.
- Show selection metadata in the preview. Inspect Git candidates on selection and allow inspection of the current folder. Show the resolved repository, branch, remote name and linked worktrees when available. Enable **Add and open** only for a successfully inspected selection. Registration must still revalidate the handle. Ignore responses for stale selections.
- File mode returns a regular file selection and folder mode returns a directory selection. Displaying a file’s metadata does not read its contents. Links and unsupported entries cannot be confirmed.

## Quick Launch

Place repositories on the left and commands on the right, with independent scrolling below the search field. Stack the lists on narrow screens. Left and Right switch lists at the same row, using the last result if the destination is shorter. With search text, allow the caret to reach the corresponding edge before switching.

Focus the search field. With an empty query show Recent repositories and Commands. Rank exact name, name prefix, then fuzzy matches across host and path. Show matching segments and a stable secondary sort by recent use. Separate group headings from selectable results. Up and Down skip headings. Enter activates a result, Escape restores focus. Opening an already active tuple focuses its tab. Unavailable results display their reason and allow retry.

## State ownership

Persist layout, tab order and last active target per user and workspace. Persist graph anchor, inspector tab, selected OID, tree expansion, file side, path, scrolling and filters per target. Keep transient dialogs and in-flight requests in memory. Do not persist repository payloads in browser storage. Recheck permissions before restoring selections. Ignore late requests after closing a tab. If a host disappears keep its cached view visibly stale and other tabs interactive.
