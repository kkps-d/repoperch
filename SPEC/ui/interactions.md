# Input and command behavior

[UI specification](README.md)

Commands are shared by toolbar, palette, context menus and keyboard handlers. Each resolves against the active target, pane, selection and capability set. Recheck those values when invoking an open menu. Suppress the action if the original selection is stale.

## Browser defaults

| Focus | Input | Result |
| --- | --- | --- |
| Workspace | Ctrl/Cmd+K or visible Open | Quick Launch where the browser delivers the shortcut |
| Pane | Tab / Shift+Tab | Move through toolbar, tab strip, navigator, main list and inspector controls in visual order |
| Tab strip | Left/Right, Home/End, Enter | Move focus and activate the chosen tab |
| Tree | Up/Down, Right/Left | Move, expand or enter a group, collapse or return to its parent |
| Graph | Up/Down, Shift+Up/Down, Ctrl/Cmd-click | Select, extend or toggle revisions |
| Graph or file list | Space | Open a large preview for the focused item |
| Diff | Ctrl+Up/Down, / | Previous or next hunk, or focus Find |
| Selected row | Shift+F10 or menu button | Open its context menu |
| Overlays | Escape | Close one layer, restore the invoking control or nearest surviving neighbor |

Keep browser print, bookmark, tab-close and reload shortcuts available. Fork's Ctrl+P and Ctrl+Shift+D are desktop observations. Provide Open and Collapse details controls in the browser. Shortcut labels reflect the actual platform. Avoid global interception inside text inputs, IME composition and text selection. An unmodified Enter activates the focused command.

## Proposed context menus

| Target | Actions in order |
| --- | --- |
| Tab | Copy host path, Pin, Move left, Move right, Close others, Close |
| Ref | Reveal tip, Scope history, Compare with HEAD, Pin, Copy name |
| One revision | Copy ID, Copy subject, Open detail, Compare with HEAD, Reveal in tree |
| Two revisions | Compare, Swap, Copy IDs |
| File | Copy relative path, Open preview, History, Blame, Show in tree |
| Code selection | Copy, Copy line link, Find selection |

Right-click outside a selection first selects its target. Within a selection preserve the group. Use a keyboard-accessible menu button as an alternative. Keep native text menus in editable fields. Position overlays inside the viewport. Up/Down move among entries, Enter activates, Escape closes. Restore focus after closure. Hide unavailable capabilities. Explain temporary restrictions such as missing HEAD or an offline host.

## Navigation history

Push a browser history entry for explicit target changes, view switches, parent links and opening a revision from search. Replace the current selection entry for repeated arrow navigation. Preserve scroll anchors per entry. A refresh never creates a navigation entry. A dialog traps focus only while modal. Report updated results through a polite status region without moving focus.
