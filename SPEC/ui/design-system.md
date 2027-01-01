# Visual design and accessibility

[UI specification](README.md)

Use a neutral dark shadcn workspace. Keep the Fork pane arrangement and keyboard workflows. Use an off-white primary, subtle borders, an 8 px default radius and a restrained violet highlight for the current branch and hunk. Selected rows have neutral fills. Use segmented tabs for switching views, ghost buttons for actions and Lucide icons. Use color to distinguish Git states and graph lanes.

| Role | Initial value | Usage |
| --- | --- | --- |
| Canvas / card / popover | #0C0C0E / #131315 / #1B1B1E | Graph and code / inspector and files / overlays |
| Primary / muted text | #F4F4F5 / #A1A1AA | Subjects and labels / metadata |
| Separator / hover | #2A2A2E / #252529 | Pane boundaries / pointer feedback |
| Active / inactive selection | #303035 / #26262A | Focused and background panes |
| Highlight / ring | #C4B5FD / #A1A1AA | Branch and hunk / keyboard focus |
| Added / removed | #80E7AF on #10251E / #FDA4AF on #30181F | Signs and line washes |
| Modified / conflict | #FCD079 / #F0ABFC | M and ! markers |

Bundle Geist and Geist Mono locally. Use 14/20 px UI text, 13 px tree labels, 13/22 px code and 12/18 px IDs. Preserve font fallback, browser zoom and tabular numbers. Use 32 px commit rows and 30 px file rows, including their virtualized counterparts. The toolbar and checkout strip occupy 100 px together. Keep the resizable split and compact navigator on narrow screens.

## shadcn/ui integration

Shared components live in `src/components/ui`. Keep the compact desktop sizing when adopting a new component. The app uses the New York style with a custom dark palette. Use `src/styles/theme.css` as the source of truth for semantic colors, radii and spacing. The Tailwind theme exposes the same values to utility classes. Use background and foreground for the workspace, card and sidebar for panes, popover for menus, primary for high-emphasis controls, accent for hover and ring for keyboard focus. Keep selection, file status, diff washes, syntax and graph lane colors independent. Changing the destructive action color should not change a Git deletion marker.

| Interaction | Shared components |
| --- | --- |
| Toolbar, search and file filters | Button, Tooltip, Input and NativeSelect |
| Navigator and inspector | Tabs, Badge and Sheet on small screens |
| Quick Launch | Dialog and Command with cmdk. Filter the available commands and authorized checkout list. Arrow keys select a result, Enter opens it and Escape restores focus. |
| File, graph and revision menus | DropdownMenu. Use a shared pointer anchor for virtualized rows, radio items for file layout and a checkbox for untracked visibility. |
| Preview and history | Dialog, Toggle and ToggleGroup. Escape dismisses the innermost menu or search first. |
| Refresh | Sonner for transient feedback. Keep persistent failure and retry controls in the affected pane. |

Keep graph lanes, virtualized tree rows, keyboard-resizable dividers and diff gutters specialized. Retain Material Icon Theme for paths. When adding utility classes outside the scanned sources, declare the source in `src/styles/global.css` so the production build includes them.

## State combinations

- Distinguish focus, selection, current HEAD and hover independently. A selected commit keeps its backing when focus moves to the diff. An active branch has a check and accessible current-state text. Never recolor the entire selected row with its lane color.
- Preserve [file status badges](local-changes.md#status-badges) and line signs under selection. Pair connection state with text and last observation time. When names truncate expose full text on focus and hover. Long paths shorten in the middle while preserving filenames.
- Verify text contrast of at least 4.5 to 1 and essential control outlines at least 3 to 1 against neighboring surfaces. Supply system-color focus and selection in forced colors. Honor reduced motion. Keep keyboard focus visible during virtual scrolling.
- Delay progress indicators for 150 ms to avoid flicker. Show a spinner and status text during initial loads. Keep existing results during same-target refresh with an updating indicator. Clear old content immediately when the target changes.
