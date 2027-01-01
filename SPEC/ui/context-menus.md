# Context menus and file icons

[UI specification](README.md) · [Keyboard and navigation](interactions.md)

## Fork for Windows observations

Direct inspection on 2026-12-28. The table records visible commands in order. A slash between groups denotes a divider and › indicates a submenu. Names of repositories and branches are generalized. Commands were inspected without executing them.

| Target and state | Desktop command groups |
| --- | --- |
| Active repository tab with other tabs open | Close All, Close All But This / Open In Console, Open In File Explorer / Rename / Move to Workspace › / Copy Repository Path / six color swatches and clear |
| Local branch checked out in another worktree | Open worktree / Push to remote / Merge into current branch, Rebase current onto selected, Interactively Rebase current onto selected / New Branch, New Tag / Tracking ›, Rename, Delete / Copy Branch Name |
| Single ordinary ancestor below HEAD | New Branch, New Tag / Interactively Rebase current to Here / Reset current to Here / Checkout Commit, Cherry-pick Commit, Revert Commit, Save as Patch / Compare to Local Changes / Copy Commit SHA, Copy Commit Info |
| Modified file under Commit | Open, External Diff ›, Show in File Explorer / Reset File To › / Blame/Timeline, History, Show in File Tree / Save as / Copy Path, Copy Full Path |
| Untracked file in Unstaged | Open, External Diff ›, Show in File Explorer / Blame/Timeline, History / Stage, Discard changes / Stage All / Ignore › / Stash 1 File / Save as Patch / Copy Path, Copy Full Path |
| File History revision | Open in Separate Window, Reveal in Fork / Open, Show in File Explorer / Reset File to State at Commit / Save as / Copy Commit SHA, Copy Commit Info |
| Regular file in File Tree | Open, Show in File Explorer / Blame/Timeline, History / Save as / Copy Path, Copy Full Path |

Right-clicking a different commit selected it and refreshed the inspector. Right-clicking a sidebar branch revealed its tip. Right-clicking a snapshot file displayed its contents alongside the menu. Menus opened beside the pointer and flipped upward near the bottom edge. File Tree initially showed collapsed folders above root files. Changed files had separate status and type symbols.

Desktop shortcuts varied by focus. Ctrl+C appeared beside Copy Branch Name, Copy Commit SHA or Copy Path. Ctrl+Shift+C appeared beside Copy Commit Info or Copy Full Path. These labels are observations only. Keep native browser copy for selected text.

The inspection did not establish submenu contents, clipboard formatting, or exact menus for HEAD, merge commits, multi-selection, remote refs, tags, stashes, directories, conflicts, staged files or tracked unstaged files. Avoid extrapolating the branch example to all refs.

## RepoPerch read-only commands

On a live checkout advertising `compare`, right-click a branch to compare HEAD to that tip, compare the selected graph commit to the tip, or review the branch from its merge base with HEAD. Hide choices with identical endpoints. On a single graph commit, Compare with HEAD instead shows what changed from that commit to HEAD. Right-click inside a pair to swap or copy the IDs without changing the selection. For three or more rows copy IDs in graph order. On non-bare checkouts with `compare-working`, Compare to Local Changes shows the selected revision against tracked working content.

Groups below define the browser prototype. Only show actions that can run on the target. Never launch host programs or offer repository mutations. In particular, comparison with HEAD and comparison with local changes have different endpoints. Compare to Local Changes overlays staged and then unstaged content on HEAD and compares that working snapshot against the selected commit. Hide it for bare repositories.

| Target | Menu order and result |
| --- | --- |
| Repository tab | Close, Close All, Close All But This / Move left, Move right, Copy Repository Path. Show move commands only when there is a repository tab in that direction. Suppress bulk actions for one tab. Opening a menu on a background tab preserves the active tab. Closing the last tab shows Repositories. |
| Worktree | Open / Reveal in All Commits / Copy Path. Resolve the linked worktree on its own host. Fork also offers Show in File Explorer and Delete. Omit these in the read-only browser. |
| Sidebar ref or graph badge | Reveal tip, Scope history, Compare with HEAD, Pin or Unpin / Copy Branch Name or Copy Name. Use the complete displayed ref including any folder prefix. Defer navigation until the command runs. Pinning affects only the browser workspace. |
| One commit | Open Commit, Show Changes, Compare to Local Changes, Show File Tree, Compare with HEAD / Copy Subject, Copy Commit SHA, Copy Commit Info. Restore the requested inspector tab even if collapsed. Omit Compare with HEAD for HEAD itself or an unborn HEAD. Compare from the selected revision to HEAD and clear any incompatible scope. |
| Two commits | Swap, Copy Commit SHAs. The Changes comparison is already active. Swap reverses endpoints. |
| Larger selection | Copy Commit SHAs, one full ID per line in selection order. |
| Commit summary or Changes file | Open, Blame/Timeline, History, Show in File Tree / Save as, Copy Path, Copy Full Path. Open expands the inline diff or displays the selected change. Reveal uses the same revision and path. Omit reveal for deletions and two-revision comparisons. |
| File Tree file | Open, Blame/Timeline, History / Save as, Copy Path, Copy Full Path. Open displays the selected snapshot in the viewer. |
| Local Changes file | Open, Blame/Timeline, History / Save as, Copy Path, Copy Full Path. Keep the exact list and path together so selecting a staged file cannot open the unstaged diff. |
| History revision | Reveal in RepoPerch, Open, Save as / Copy Commit SHA, Copy Commit Info |
| Blame origin | Reveal in RepoPerch, Copy Commit SHA, Copy Line |
| Directory | Expand or Collapse / Copy Path, Copy Full Path |
| Search match | Reveal in RepoPerch / Copy Commit SHA, Copy Subject |

Copy Commit Info uses full object ID, author, date, blank line, subject and optional body. Copy Path is repository-relative. Copy Full Path uses the selected host's worktree root and separators. For a historical file it identifies a location without promising the file still exists. The mock hosts use POSIX paths. If clipboard access is unavailable, provide selectable text for manual copying.

### Interaction and acceptance

- Right-click a graph row outside the selection to replace it. Inside a group retain its membership and direction. A badge targets its ref. Preserve the browser menu on inputs and selectable code.
- Support Shift+F10 or the context-menu key on focused targets. Place one menu within the viewport, above splitters and drawers. Up/Down wrap, Home/End jump, Enter activates, Escape returns focus. Outside press, blur or resize dismisses. Never run a command just by opening the menu.
- Recheck target identity before invoking an action. Dismiss stale menus on target removal. For live data, bind repository, worktree, revision, path and source side to the original snapshot.
- Test a background tab, a branch with a slash, two selected commits, the same path in both local lists and a file at the bottom edge. Verify clipboard values and focus restoration. Reopen a changed path in File Tree and verify the path and revision together.
- Use committed content for History and Blame/Timeline. Omit both for untracked files. Save as downloads the displayed version. Deletions offer Save Parent Version. Offer a visible menu trigger on touch layouts in a later pass. Keep platform-specific desktop shortcuts out of browser menus until implemented.

## File type indicators

Use the locally bundled [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) and retain the [MIT notice](../../public/material-icon-theme-license.txt). Match by basename including special names and compound extensions. Unknown files use the theme default. Switch between open and closed folder icons with each disclosure. Reserve a separate slot for Git status in change lists. Icons are decorative, never the only indication of a file name or change. Render the same file icon in Local Changes, Commit, Changes, File Tree and the snapshot header. Never send file names to an icon service.
