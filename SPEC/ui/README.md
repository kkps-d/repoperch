# RepoPerch frontend specification

[Specification index](../README.md)

Build a desktop-first browser prototype with a fixture-backed data source. The first screen should let someone inspect a repository immediately. Use Fork's familiar arrangement of tabs, reference navigation, history and change inspection. Give RepoPerch its own typography, colors, icons and host-aware toolbar.

## Implementation sequence

| Pass | Deliverable | Review task |
| --- | --- | --- |
| 1 | [Layout](layout.md), [design system](design-system.md), [fixtures](mock-data.md) | Open a populated workspace, resize it and verify density at laptop width. |
| 2 | [Workspace](workspace.md) and [sidebar](sidebar.md) | Switch between two same-named clones and reveal a branch tip. |
| 3 | [Commit graph](commit-graph.md) and [inspector](commit-inspector.md) | Inspect a merge, change parent, compare two commits and swap them. |
| 4 | [Local Changes](local-changes.md) and [diff viewer](diff-viewer.md) | Review both versions of a partially staged path while an agent edits it. |
| 5 | [Interaction rules](interactions.md) and [walkthroughs](mock-data.md#review-walkthroughs) | Repeat with the keyboard, delayed responses and a disconnected host. |

The prototype exercises selected P1 views with fixtures, including comparisons, refs, search, file snapshots and blame. Keep the [backend delivery priorities](../README.md) intact. Hide unsupported actions when using a limited adapter. All prototype workflows are read-only. Keep write controls out of the toolbar, menus, shortcuts and empty states.

## Evidence and interpretation

**Observed** identifies behavior seen in Fork for Windows during the desktop inspections. The [reference inventory](../reference/overview.md) also covers documented capabilities. All dimensions, colors, responsive rules, menu contents and browser key assignments below are RepoPerch design decisions unless explicitly identified as observations.

| Windows audit | Result |
| --- | --- |
| Navigate a two-commit graph | Right-clicking the second row selected it and updated its detail pane. Up selected the first row. Focused selection was bright, while selection in an inactive pane was muted. |
| Extend selection with Shift+Down | Changes became active. Commit and File Tree were dimmed. Two revision headers appeared with the older revision first. |
| Swap, then click one row | The revision headers exchanged places and additions became deletions. Returning to one row retained Changes with one header. |
| Press Ctrl+Shift+D, then click Commit | The inspector collapsed to its tab strip. Clicking the tab restored its former height and showed Commit. |
| Press Ctrl+P | Quick Launch exposed a search input, recent repositories and commands. |
| Inspect local files and commit details | An edited staged file appeared on both sides with a single sidebar count. The three inspector tabs offered summary, changed paths and a whole revision tree. |

The [context menu audit](context-menus.md) records seven observed menus and the corresponding read-only commands. Splitter persistence, narrow layouts and multi-host behavior are browser design decisions. Review against the [mock scenarios](mock-data.md) using synthetic data only.
