# Advanced Git workflows

[Specification index](../README.md)

## Merge, rebase and commit operations

The graph, branch sidebar and revision context menus provide entry points. Dragging one branch onto another can offer merge or rebase. The direction of the operation matters.

| Operation | Git effect and choices |
| --- | --- |
| Merge | Integrate a source into the checked-out branch. Fast-forward when eligible, allow a merge commit, or use squash or no-commit options. A squash prepares a combined change for a subsequent commit. |
| Rebase | Replay the current branch's commits on a selected base. Rewritten commits get new IDs. Options include stashing and restoring local changes and updating dependent refs. |
| Interactive rebase | Show an editable sequence of commits. Reorder, reword, edit, squash, fix up or drop commits. Select multiple commits, pause for amendment, then continue. Fork also supports direct reorder and squash gestures on the active branch. |
| Cherry-pick | Apply selected commits to the current branch. Multiple commits and merge commits are supported. An optional origin reference records where a change came from. |
| Revert | Create a new change that reverses the selected commit. A merge revert requires a mainline choice. This preserves the original commit in history. |
| Reset | Soft moves HEAD and preserves the index and working files. Mixed also replaces the index. Hard also replaces tracked working content and may overwrite untracked files or directories that obstruct the target. A path restore is a separate action. |

Fork can preview likely conflicts for selected operations, including rebase, cherry-pick and revert. A preview is based on the state at inspection time. The operation can still stop for a conflict.

[Interactive rebase and conflict overview](https://git-fork.com/) · [Windows history editing](https://git-fork.com/releasenoteswin) · [Branch gestures](https://git-fork.com/blog/posts/forkwin-1.48/)

## Conflict resolution

1. Identify the interrupted operation and list conflicted files. Fork offers a conflict helper, a built-in resolver and external merge tools.
2. Inspect both sides and the proposed result. The resolver supports alternative layouts, branch labels and conflict markers on the scrollbar. During rebase, revision links help identify the change being replayed.
3. Resolve a file or individual conflict blocks, inspect the result, and mark the file resolved. Fork supports multi-file resolution, revisiting a mistaken resolution and reviewing a file resolved externally. Images, LFS files and submodules have specialized handling.
4. Return to the interrupted operation. A merge can finish with a commit. A sequence can continue to another commit and encounter more conflicts. The operation determines whether skip or abort is available.

[Windows merge resolver and operation states](https://git-fork.com/releasenoteswin)

## Stashes, patches and recovery

| Tool | Workflow |
| --- | --- |
| Stash | Save pending work, including a selection of files. See recent stashes in the toolbar, inspect entries in the sidebar or graph, rename, apply, pop or drop them. Applying can attempt to restore the staged state. |
| Snapshot | Save a snapshot to a stash for later recovery. This is useful before a risky change when the user wants to keep working. |
| Patch | Copy a diff as a patch or save working changes, a commit range or a stash. Apply a patch from a file, drag and drop or clipboard. Review applicability before applying. |
| Reflog | Reveal former ref positions, inspect commits after a reset or rewrite and recover a reachable object by creating a branch at it. Availability depends on the local reflog and object retention. |
| Bisect | Supply a known good and bad revision, test the selected checkout, then mark it good, bad or skipped. Fork marks the tested commits in the graph and advances the search. Finish by recording the result and ending the bisect session. |

[Windows stash, patch, reflog and bisect features](https://git-fork.com/releasenoteswin) · [File-specific stash](https://git-fork.com/blog/posts/forkwin-1.48/)

## Submodules, LFS and repository integrations

- **Submodules.** Add, initialize, update, move and remove submodules. Inspect their status, open one as a repository, return to the parent and synchronize URLs. Checkout can update submodules. Fork treats modified submodules specially and can warn about unpushed submodule commits.
- **Git LFS.** Show status and transfer progress, preview and download content, warn about large files outside LFS, inspect locks, lock or unlock paths and prune local LFS storage.
- **Hosting services.** Account and repository integration includes GitHub, GitLab, Bitbucket and other providers. Windows release notes document pull request creation for GitHub, Bitbucket, GitLab and Azure DevOps, support for private servers, Gitea integration, GitHub notifications and filters for pull requests and issues. Provider capabilities differ.
- **Issue links.** Recognize configured ticket patterns in commit messages. Choose an issue tracker or pull request service in repositories with multiple remotes.
- **External tools.** Open a project, file, terminal, file explorer or hosting website. Configure external editors, diff and merge tools. Custom commands can target branches, files, history or submodules, accept form inputs and open URLs. Shared command definitions can be distributed with a team.
- **Agent assistance.** Windows releases describe Claude Code integration for branch review and commit message generation when the local installation is available. These are optional integrations with an external tool.
- **Statistics.** Inspect activity by time range, weekday and hour, view a repository activity treemap and run a repository benchmark.

[Windows integrations, statistics and tooling](https://git-fork.com/releasenoteswin) · [Hosting and LFS walkthrough](https://git-fork.com/blog/posts/forkwin-1.48/)
