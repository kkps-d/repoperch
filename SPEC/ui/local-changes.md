# Local Changes

[UI specification](README.md)

The full-height file column contains a shared filter and view selector, then Unstaged above Staged. The selected path opens a full-height [diff](diff-viewer.md) to the right. The read-only release uses the available height for review. A compact heading above the preview always identifies the chosen side.

## Status badges

Observed in Fork for Windows with a working tree containing new, modified and removed files. A compact square precedes the file type icon. Keep the Git status code in the data and use a separate display label for the tooltip and screen reader.

| Git state | Display | Review |
| --- | --- | --- |
| Untracked | Green + | Unstaged. Preview all content as additions. Hide Untracked Files applies here. |
| Added | Green + | Staged or historical. Keep visible when untracked files are hidden. |
| Modified | Yellow M | Compare the selected side to its own baseline. |
| Deleted | Red − | Show old content as removals. |

A missing side is empty. Avoid an extra blank line for a trailing newline. Keep an empty file selectable.

## Lists

- Fork’s View as Tree shows expandable directories before files. View as List shows full relative paths. View as Combined List shows Name and Location columns and keeps Staged and Unstaged separate. Preserve the selected side and path when switching. Remember each view’s presentation. Keep folder expansion independent between lists.
- Count distinct changed paths in the sidebar. Count entries independently in each section. A staged addition edited again appears as a green + below and a yellow M above. Select by target, side and path ID. Keep only one active preview. Switching sides for the same path changes its endpoints.
- Filter both lists together. Show visible and total counts and retain counts when folded. An explicit Hide untracked option remains visible while active. Filtering temporarily reveals matching folder descendants. Preview a visible result while the previous selection is hidden. Clearing a filter restores the previous selection if still valid.
- Handle unmerged paths once in a Conflicts section above the ordinary lists. Show operation and available inputs. Selecting a path opens a pair picker for base, ours, theirs or working content as available. Label rebase roles precisely when known. Missing inputs remain distinguishable from empty files.
- Dragging across filenames never stages or moves them. Copy path and Open history are available from a row's menu when supported.

## Refresh decisions

| Event | Result |
| --- | --- |
| First open | Restore a valid side and path, otherwise first conflict, first unstaged path, then first staged path. |
| Agent modifies the active working file | Retain the path and line anchor. Fetch a new version. If it keeps changing, show Updating beside the last observation time. |
| Agent edits the working copy while viewing staged content | Update the other list and preserve the staged preview if its inputs match. |
| Selected entry disappears | Follow the path to the other side if present, then next surviving neighbor, previous neighbor or first available path. |
| No visible rows | Offer Clear filters when hidden changes exist. For a clean checkout offer All Commits. For an unborn checkout explain that no commits exist yet. |

See [change comparisons](../diffs.md) for the exact endpoint mapping.
