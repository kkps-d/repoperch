# Application layout

[UI specification](README.md)

**Observed.** Fork placed a toolbar above a repository tab strip. The left navigator spanned the body. All Commits split the remaining space vertically between graph and inspector. Local Changes used a file column beside the diff.

## Desktop arrangement

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Open   Refresh              forge / atlas  ·  main        Hosts   More  │
├─────────────────────────────────────────────────────────────────────────┤
│ ◧  Repositories   forge / atlas ●    studio / atlas   forge / tools  +  │
├─────────────────┬───────────────────────────────────────────────────────┤
│ Local Changes 3 │ Graph   Refs and subject          Author   ID   Date  │
│ All Commits     │                                                       │
│                 │                                                       │
│ Refs   Search   ├───────────────────────────────────────────────────────┤
│ Filter          │ Commit   Changes   File Tree                 Expand   │
│ Branches        ├───────────────────────────────────────────────────────┤
│ Remotes         │ Selected revision                                     │
│ Tags            │                                                       │
│ Stashes         │                                                       │
└─────────────────┴───────────────────────────────────────────────────────┘
```

In Local Changes replace the entire graph and inspector region with this arrangement. Keep the repository context, tabs and sidebar fixed.

```text
┌─────────────────────┬─────────────────────────────────────────┐
│ Filter files        │ Path · Index → Working tree     Options │
│ Unstaged         2  ├─────────────────────────────────────────┤
│                     │ Old  New   Code                         │
├─────────────────────┤                                         │
│ Staged           2  │                                         │
│                     │                                         │
└─────────────────────┴─────────────────────────────────────────┘
```

## Sizing contract

Fill the viewport with a 56 px toolbar, 44 px tab strip and remaining body. Use independent pane scroll containers. The document never scrolls horizontally. At 1440 × 900 the body is 800 px high. A 264 px sidebar leaves 1176 px for history. Allocate 416 px to the graph and 384 px to the inspector including its strip. Divider strokes overlay pane boundaries.

| Pane | Initial | Constraints |
| --- | --- | --- |
| Navigator | 264 px | 200–400 px. Preserve 720 px for the main view where possible. |
| Graph | 52% of body height | Minimum 180 px, expanded inspector minimum 200 px. Collapsed inspector retains a 52 px strip on desktop. |
| Review files | 30% of main width | 240–420 px, leave 440 px for the diff. |
| Inspector files | 25% of main width | 200–360 px, leave 400 px for content. |
| Unstaged | Half the file area below the filter | Minimum 96 px per list. Empty sections can fold to their header. |

Splitters have a 1 px visible line and 8 px hit area. Capture the pointer, update at most once per frame, double-click to restore defaults and Escape to cancel a drag. Focusable separators expose orientation, value and limits. Arrow keys move by 8 px, Shift by 32 px. Save on release or keyboard adjustment. Temporary clamping never overwrites the preferred size.

## Constrained viewports

- Below 1000 px width, turn the navigator into a dismissible drawer. Keep the active host and branch visible. Move lower-priority toolbar actions into More.
- Below 720 px main width, use list → detail navigation for files. Retain the file list's scroll and focus on Back. Below 380 px body height use the same pattern for graph → inspector.
- At 390 px width show host, repository, view switch and overflow. Use one active pane, a compact tab picker and a visible return path. Test at 200% browser zoom. Never lose access to Refresh, branch context or the file list.
