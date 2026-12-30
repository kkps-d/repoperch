# Diff viewer

[UI specification](README.md)

Use one viewer across Local Changes, commit inspection, comparison and stash review. The caller supplies the ordered comparison handle, path and return focus. Key scroll positions by target, ordered versions, side and path.

## Toolbar

Pin the path and endpoint names above content. Keep previous/next change and layout switch immediately available. Offer find, context size, ignore whitespace, visible whitespace, wrapping and whole-file view when supported. Collapse secondary controls into Options in narrow panes. Toggles expose pressed state and a text label. Preserve the selected logical line across changes.

## Reading code

Start unified with three context lines. Show right-aligned old and new line gutters sized for the largest visible number, then a sign and code. Use a 20 px line box and four-column tab stops. Draw a sticky hunk label with old and new ranges. Clicking a gutter selects a line anchor for copying its link. Text selection copies only code and real line breaks.

Split mode uses equal width columns, aligned change blocks and synchronized vertical scrolling. Padding cells have no line numbers. Toggle word wrap independently of whitespace comparison. Show missing final newline information on its affected side. Render token highlights above the line wash. Navigation steps between actual hunk starts, shows position such as **2 of 5** and disables unavailable directions. Follow the [rendering and size rules](../diffs.md).

Space on a changed file or the expand button in the diff header opens a large side-by-side preview when space allows. Hatch empty padding cells. Fork’s preview advertises Space to close and Up/Down to move the file selection. In RepoPerch, follow the visible row order, skip folded and filtered paths and stop at either end. Keep the selected side explicit when crossing sections. The X button, Escape or Space from the viewer returns to the current file without changing the embedded layout. Keep normal text entry in Find. Below 720 px viewer width default to unified and expose the full-width preview. Find searches loaded text, indicates incomplete coverage and preserves the current hit across layout changes.

## Exceptional states

Represent a binary with sizes, a submodule with commit IDs, a link with its target text and a mode change with both modes. Show rename paths even for identical content. For whitespace-only changes hidden by filtering, provide Show exact diff. A truncated preview names the limit and offers expansion only within the supported cap. A failed or stale request keeps the correct path visible and cannot show another path's code.
