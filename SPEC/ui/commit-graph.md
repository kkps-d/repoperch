# Graph and commit list

[UI specification](README.md)

Render the graph and row metadata in one vertically scrolling virtual list. A row contains lanes, refs, a single-line subject, author, abbreviated OID and time. A disclosure marker indicates a body. Keep subject space flexible. Reduce date to a short form first, then hide author and date as space shrinks. Keep full metadata in the inspector.

## Geometry

In live history, size the graph from the visible rows. When the lanes exceed 35% of the list, use the Graph lanes slider to pan the connectors independently. Revealing a commit brings its node into view. Show up to two ref labels. For larger groups, show the current branch or first ref and a count of the others. The Commit inspector lists all refs.

Apply the [history traversal rules](../history.md) across the whole frozen result. Use a 32 px row, 14 px lane pitch, 10 px left inset and 2 px connectors. Node center is at x = 10 + 14 × lane, y = row top + 16. Use a filled 3 px radius dot for ordinary commits, a 5 px hollow ring for merges and an outer current marker for HEAD. Use a short capped line for a shallow boundary.

Draw continuous lanes vertically. For a branch transition draw a smooth curve between lane centers, with vertical tangents at the endpoints. Place joins behind the node. Clip to the graph column. Reserve a common width for visible lanes, capped at 35% of the list, with independent horizontal graph scrolling beyond it. Preserve the selected node in view. Do not let page boundaries reset colors or move an existing node.

Render current branch first, then local refs, remote-tracking refs and tags. Collapse excess labels into a count with a keyboard-accessible list. Ref click reveals the corresponding navigator item. The rest of the row selects the commit. Expose parent count and refs in the row's accessible name and hide connector artwork from assistive technology.

## Selection and scrolling

Single selection follows pointer or arrows. Shift+Up/Down extends a contiguous selection. Ctrl/Cmd-click toggles membership. Exactly two selected revisions enter [comparison](commit-inspector.md). For three or more, show a selection summary and Copy IDs in graph order. Reducing the selection to two restores the pair view. Show the focused row as the active descendant even during virtualization.

A header action reveals HEAD and explains when a scope excludes it. Page in additional rows before reaching the viewport boundary. While reading older history display **New commits** when roots change. Activating it refreshes the graph and moves to the latest tip. Retain the old anchor for Back. Refreshing a filtered graph preserves the scope. Never join a fresh page to expired traversal state.
