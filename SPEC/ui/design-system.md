# Visual design and accessibility

[UI specification](README.md)

Use graphite surfaces, mint focus accents and compact text. The horizontal tab strip and thin separators establish hierarchy. Reserve elevation for menus and previews. Use Lucide icons, one consistent stroke weight and a restrained corner radius of 4 px for controls.

| Role | Initial value | Usage |
| --- | --- | --- |
| Canvas / panel / raised | #15191F / #1C222B / #262F3B | Graph and code / navigation and inspector / overlays |
| Primary / secondary text | #EFF3F8 / #B0BDCD | Subjects and labels / metadata |
| Separator / hover | #35404C / #28313C | Pane boundaries / pointer feedback |
| Active / inactive selection | #174D49 / #343D4A | Selected row in focused or background pane |
| Accent / focus | #78E3C1 / #A2F6DA | Current tab underline / 2 px inset keyboard ring |
| Added / removed | #8DE0AE on #19382F / #FFB4AF on #43272E | Signs and line washes |
| Modified / conflict | #FFD084 / #FFABDC | M and ! markers |
| Graph lanes | #70B7FF, #FFA86A, #B99CFF, #68D8B3, #F29AC4, #D4D879 | Topology only |

Use the OS UI sans at 13 px with an 18 px line height. Use a system monospace at 13/20 px for code and 12/16 px for IDs. Allow browser zoom and font fallback for mixed scripts. Use tabular numbers for times, counts and gutters. Standard list rows are 26 px, tree rows 24 px, headers 32 px. Use a 4 px spacing scale, 8 px row insets and 16 px icons with at least 24 px interactive targets. On coarse pointers use 40 px rows and 44 px toolbar targets.

## shadcn/ui integration

Shared components live in `src/components/ui`. Keep the compact desktop sizing when adopting a new component. The app uses the New York style with a custom dark palette. Use `src/theme.css` as the source of truth for semantic colors, radii and spacing. The Tailwind theme exposes the same values to utility classes. Use background and foreground for the workspace, card and sidebar for panes, popover for menus, primary for mint accents, accent for hover and ring for keyboard focus. Keep selection, file status, diff washes, syntax and graph lane colors independent. Changing the destructive action color should not change a Git deletion marker.

| Interaction | Shared components |
| --- | --- |
| Toolbar, search and file filters | Button, Tooltip, Input and NativeSelect |
| Navigator and inspector | Tabs, Badge and Sheet on small screens |
| Quick Launch | Dialog and Command with cmdk. Filter the available commands and authorized checkout list. Arrow keys select a result, Enter opens it and Escape restores focus. |
| File, graph and revision menus | DropdownMenu. Use a shared pointer anchor for virtualized rows, radio items for file layout and a checkbox for untracked visibility. |
| Preview and history | Dialog, Toggle and ToggleGroup. Escape dismisses the innermost menu or search first. |
| Refresh | Sonner for transient feedback. Keep persistent failure and retry controls in the affected pane. |

Keep graph lanes, virtualized tree rows, keyboard-resizable dividers and diff gutters specialized. Retain Material Icon Theme for paths. When adding utility classes outside the component directory, declare the source in `src/style.css` so the production build includes them.

## State combinations

- Distinguish focus, selection, current HEAD and hover independently. A selected commit keeps its backing when focus moves to the diff. An active branch has a check and accessible current-state text. Never recolor the entire selected row with its lane color.
- Preserve [file status badges](local-changes.md#status-badges) and line signs under selection. Pair connection state with text and last observation time. When names truncate expose full text on focus and hover. Long paths shorten in the middle while preserving filenames.
- Verify text contrast of at least 4.5 to 1 and essential control outlines at least 3 to 1 against neighboring surfaces. Supply system-color focus and selection in forced colors. Honor reduced motion. Keep keyboard focus visible during virtual scrolling.
- Delay progress indicators for 150 ms to avoid flicker. Use stable row placeholders on initial load. Keep existing results during same-target refresh with an updating indicator. Clear old content immediately when the target changes.
