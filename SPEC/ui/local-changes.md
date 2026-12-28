# Local Changes

[UI specification](README.md)

The full-height file column contains a shared filter and view selector, then Unstaged above Staged. The selected path opens a full-height [diff](diff-viewer.md) to the right. The read-only release uses the available height for review. A compact heading above the preview always identifies the chosen side.

## Lists

- Offer tree and flat path views. Retain file identity and selection when changing presentation. Folder expansion can differ between lists. Sort by directory and filename. Show status letters, filename and parent path where needed to disambiguate duplicates.
- Count distinct changed paths in the sidebar. Count entries independently in each section. A staged addition edited again appears as A below and M above. Select by target, side and path ID. Keep only one active preview. Switching sides for the same path changes its endpoints.
- Filter both lists together. Show visible and total counts and retain counts when folded. An explicit Hide untracked option remains visible while active. Clearing a filter restores the previous selection if still valid.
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
