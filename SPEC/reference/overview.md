# Fork for Windows reference

[Specification index](../README.md)

Fork is a desktop Git client for Windows and macOS. Its central workflow is to keep a repository open, inspect a change in context, choose exactly what goes into the index, commit, and review the resulting history. The same window also supports branch management, synchronization, history editing, conflict resolution and recovery.

This specification uses **Fork for Windows** as the reference. It describes the interaction and Git effects to support in a new Node.js and TypeScript client with its own visual design. The intended operator uses one browser to manage several independent checkouts on LAN-connected computers, including worktrees that coding agents may be editing.

**Observed** marks direct inspection of the installed Windows UI or accessibility labels. Other product capabilities come from linked documentation.

- [Repositories, staging, diffs and commits](review.md)
- [Graph, search, branches and synchronization](history.md)
- [History editing, conflicts, recovery and integrations](operations.md)

I inspected two existing checkouts read-only. In a separate disposable Windows repository I observed empty history, staged a new file, edited it externally, and inspected the Create Branch and Push dialogs. I canceled both dialogs. Windows release notes describe features across releases. Saved preferences, installed tools and provider support can change the controls shown. Signing, account integration and conflict dialogs were not exercised.

## What the lab established

| Experiment | Result |
| --- | --- |
| Open an empty repository with Ctrl+O | Fork opened All Commits with an empty graph and displayed “detached HEAD”. Git reported `branch.oid (initial)` and `branch.head main`. The browser should show **main · first commit**. |
| Create a text file externally | The tab gained a change indicator, Local Changes counted one path, and Fork offered to add a .gitignore. Selecting Local Changes showed the new file as an addition. |
| Click Stage, then edit the same file externally | The file moved to Staged and stayed selected. With a blank subject the disabled action read **Commit 1 File**. After the edit, the same path also appeared in Unstaged, marked modified. The sidebar count stayed at one and the staged preview retained the first version. Git reported `AM`. |
| Open Branch on a dirty checkout | The dialog showed the base branch, focused the empty name field, explained slash grouping and disabled Create. Checkout after creation was unchecked in this session. |
| Open Push with no upstream configured | Fork offered main → origin/main, with tracking enabled, all tags and force disabled. Accessibility labels associated Alt+T with tracking, Alt+G with all tags and Alt+F with `--force-with-lease`. The exact lease expectation was not visible. |

Separate Git for Windows 2.56.0 experiments verified that a commit built from a saved tree excluded a later staged edit, an update with a stale expected branch tip failed, and a local bare remote accepted a pinned earlier commit while the source branch was ahead. An explicit lease with a mismatched expected OID rejected even a fast-forward push as stale. A hard reset replaced a colliding untracked file and retained an unrelated one. These tests exercised Git primitives. The [browser scenarios](../acceptance.md) are acceptance criteria for future implementation.
