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

## Context menus

Use the [target and command matrix](context-menus.md) for menu groups, selection rules, clipboard formats, focus and acceptance checks. Keep native menus in editable controls and selectable code. Hide unavailable actions and explain temporary restrictions such as a disconnected host.

## Navigation history

Push a browser history entry for explicit target changes, view switches, parent links and opening a revision from search. Replace the current selection entry for repeated arrow navigation. Preserve scroll anchors per entry. A refresh never creates a navigation entry. A dialog traps focus only while modal. Report updated results through a polite status region without moving focus.
