# Write-enabled client interactions

[Specification index](../README.md)

## Interaction details

These are browser interaction rules. Use the same command definitions for buttons, the keyboard, context menus and the command palette. Resolve the selected object when opening an action. If the user switches tabs, an outstanding operation keeps its original target.

### Selection and navigation

| Surface | Gesture and response | Available actions and limits |
| --- | --- | --- |
| Workspace | Click a tab to restore its view. Middle-click closes it. A dirty indicator opens Review. Show the host and distinguishing path on duplicate names. | Offer Switch host, Open worktree, Copy path, Move to workspace and Close others. Closing a tab preserves the draft and running jobs. |
| Reference tree | Single-click reveals the tip in History. A separate filter control narrows the graph. Double-click a local branch to request checkout. | Local branch actions include Compare with current, Merge into current, Rebase current onto selected, Rename, Set upstream and Delete. Disable deletion for checked-out branches and link to the occupying worktree. |
| Remote branch | Double-click opens a tracking dialog with local name, upstream and checkout choice. | If the local name exists, offer Open existing or choose another name. Changing an existing upstream requires an explicit choice. Offer Create worktree for parallel work. |
| Graph | Arrow keys move selection. Left and Right collapse and expand a merge. Ctrl/Cmd-click a second row opens a comparison with labeled endpoints and Swap. Shift-click selects a range. | One commit offers Copy ID, Inspect tree, Create branch/tag, Cherry-pick, Revert and Reset. A pair offers Compare. For a range, preview the exact ordered IDs. Require a contiguous eligible sequence for squash or reorder. |
| Inspector | Selecting another commit keeps the active detail tab and path where possible. A parent link opens that parent. Back restores selection and scroll. | Offer Copy path, Save version, View history, Blame and Restore. A deleted path opens the parent version. For multiple parents require an explicit source. |
| Change list | Click selects a path and side. Shift-click extends a range and Ctrl/Cmd-click toggles members within that list. Right-clicking outside the selection first selects the clicked item. | Unstaged offers Stage, Stash selection and Discard. Staged offers Unstage. Offer Delete untracked separately. Show selected file count. A directory action expands to a fixed path list before submission. |
| Diff | Drag across changed lines or use Shift+arrows. A hunk header acts on that hunk. A line action displays the number of changed lines it will apply. | Disable line operations for context-only selections, binary files, unresolved conflicts and incomplete previews. Offer whole-file actions and explain the limitation. |
| Stash | Select to inspect base, staged, working and available untracked content. | Offer Apply, Pop, Save patch and Drop. Show the object ID and message in confirmation. A changed stash list requires re-resolution. |

Focus follows the active pane. Tab and Shift+Tab traverse panes and dialog controls. Space previews the focused revision or file. Ctrl+Up/Down navigates changes within a diff. Escape first dismisses a menu, then a preview or idle dialog, restoring focus to the opener. Do not intercept typing, text selection or IME composition in editors. Provide visible alternatives for shortcuts reserved by the browser.

### Review loop

1. On entry select the last valid path and side, otherwise the first unstaged path, then the first staged path. With no changes, show the clean state and a History action. Count distinct paths in the sidebar and entries separately in each list.
2. Label the diff with both endpoints and the current selection scope. Filtering affects visibility. Show hidden staged counts because Commit includes the entire index. The review summary can reveal those files before submission.
3. During a write, keep the preview visible and mark the affected rows busy. Disable duplicate actions. On refresh keep the same side if changes remain, otherwise follow the file to the other side or select the next surviving row. Clear invalid line selections. Ignore late responses belonging to an earlier path, side or tab.
4. Keep subject and description across refresh, failure and tab switches. Recent messages replace a nonempty draft only after confirmation. Amend saves the current draft, loads the tip message and shows the replaced commit. Turning it off restores the draft. Allow message-only amend. Disable amend for an unborn branch or an interrupted operation.
5. For normal commits require a nonblank subject, staged differences, a usable identity and zero unresolved paths. Show the first blocking reason next to the action. Ctrl/Cmd+Enter submits from the composer. Offer Commit and Push separately, with the publication target visible before submission.
6. After success, clear only the submitted draft version, leave any newer typing intact, reveal the resulting ID and keep remaining edits in view. A failed push keeps the completed commit visible with a separate retry action.

### Dialogs and confirmations

| Dialog | Fields and defaults | Submission and recovery |
| --- | --- | --- |
| Create branch | Show source ref and resolved ID, focus name, allow slash groups. Checkout is opt-in. | Validate syntax and name collisions. When switching, offer carry changes if Git permits, stash and restore, or a new worktree. If creation succeeded but checkout failed, show the created branch and retry checkout alone. |
| Fetch / Pull | Choose remote and branch or fetch scope. Show upstream, last fetch time and counts. Pull defaults to fast-forward only. Offer merge or rebase explicitly. | Refresh comparisons after fetch. On divergence show both sides and require a strategy. On integration conflict switch to Resolve. |
| Push | Show local branch and pinned ID, remote, destination, outgoing commits, optional tracking and explicit tags. Default force off. | Show newly created refs and commits that would be displaced. Require a new preview after destination or lease changes. Keep a failed publication separate from tracking setup. |
| Stash | Show selected paths, optional message, include-untracked and keep-index choices. | Explain which files will remain. On restore conflicts retain the stash and show unresolved paths. |
| Reset / Discard | Show host, checkout, current and target IDs, index changes and paths at risk. Default reset to Soft. | Recompute after a mode change. Require an explicit action naming the destructive effect. Escape cancels before submission. Block when the affected set cannot be established. |
| Resolve | Show operation step, file count, input revisions and editable result. Navigate conflicts individually. | Save an edited result before staging. Keep Continue unavailable while any unmerged entries remain. Skip names the omitted commit. Abort previews what Git will restore. |

For long operations let the user dismiss progress and return from Activity. Cancel sends a stop request. Acknowledge cancellation only after inspecting the resulting Git state. An interrupted sequence exposes Continue or Abort even after reconnect.

See [live refresh](../live-refresh.md) for the shared snapshot model.

## Review and staging contract

The browser obtains a diff with the precise versions used to produce it. For an unstaged file, bind the preview to the index entry and the working content. For a staged file, bind it to HEAD and the index entry. Include path identity, mode and rename information in the preview. A timestamp or a status letter alone cannot identify the reviewed content.

| Action | Required effect |
| --- | --- |
| Stage file or selection | Apply the reviewed changes to the index. Keep the working file intact. Recompute both lists, counts and diff. |
| Unstage file or selection | Restore the selected index content toward HEAD. Handle the first commit by removing newly staged entries from the index. Keep working copies. |
| Stage all | Show the scope and count, including untracked files. With an active filter, distinguish all visible items from all eligible items. Exclude ignored paths unless individually selected through an explicit action. |
| Discard unstaged changes | Preview affected paths and the content to be lost. Restore selected tracked content from the index. Require a separate explicit deletion action for untracked files. |
| Restore a historical file | Choose the source revision and destination. Show an overwrite preview. Default to restoring the working copy, with staging as a separate choice. |

For partial staging, use server-generated hunks and line identifiers. Construct a patch from the original unfiltered diff and apply it to the index. Unstage with the inverse operation. Verify the result against the intended selected content. Preserve line endings, missing final newlines and file modes. A whitespace-ignored view is a display option. If the selected lines cannot form an unambiguous patch, request a fresh full diff. Use whole-file actions for binary changes and unsupported partial operations.

When an agent changes the file after preview, return a stale-state response and show the new diff alongside the previous selection. Require review of the changed lines before applying. Preserve unrelated selection and drafts where possible. Check the index and relevant bytes immediately before applying a patch, and verify the resulting index afterward. A service lock coordinates browser requests only. External Git processes and writers can still race with the service.

[Git apply and index behavior](https://git-scm.com/docs/git-apply) · [Git diff](https://git-scm.com/docs/git-diff)

## Commit and synchronization contract

The composer shows the target branch, effective author, signing availability, staged count, subject, body and amend state. Drafts are private to the user and worktree. Include template and recent-message support. A generated message is an editable suggestion. Sending a diff to an external model requires an explicit integration with a stated destination and scope.

A commit preview freezes the reviewed tree and parents. Revalidate them after queueing. If the index changed before execution, return to review. If an external writer stages content during execution, the frozen tree keeps it out of the commit. Preserve the live index and refresh it against the resulting HEAD.

A publication preview identifies the exact source object and remote destination. Preserve these values through retries and reconcile the remote after a lost response. A rewritten branch requires a separate force-with-lease decision.

Commit and Push records two outcomes. Once the commit succeeds, **Retry push** can only resume publication of that commit. If pull or rebase temporarily stashes work, record the stash ID and report restoration separately. Retain a conflicted stash and open Resolve.

[Git push and lease semantics](https://git-scm.com/docs/git-push) · [Git stash](https://git-scm.com/docs/git-stash)

## History editing, conflicts and recovery

For branch changes, show the source and target, dirty paths, branch occupancy in other worktrees and the integration strategy. Offer existing-worktree navigation when a branch is already checked out. A destructive reset, branch deletion, worktree removal, stash drop or rewrite requires an explicit preview of affected refs and files. A recovery branch can protect committed history. Uncommitted content needs its own backup or stash.

For interactive rebase, load an ordered plan bound to the original tip and base. Show affected commits and dependent refs. Validate that a squash or fixup has a preceding commit. Explain how merge commits will be handled before execution. Use a noninteractive sequence editor controlled by the service. Persist the plan and surface pauses for editing or conflict resolution. Reconstruct the actual operation from Git state after restart.

A conflict view must identify the active operation, current step and affected paths. Display the base where available, both inputs and an editable result. Label the sides with their actual revision and role. During rebase, Git's ours side is the history being rebased onto and theirs is the replayed change. Handle add/add, modify/delete, renames, binaries and submodule pointers without assuming three text versions exist.

Saving the result and staging it marks the path resolved. Show unresolved counts and recheck Git state before offering Continue. Provide Skip only for operations that support it. Explain the effect of Abort and rescan afterward. A browser disconnect must leave the session resumable by another authorized browser.

Expose reflog entries with ref, time, action and object ID. Offer **Create recovery branch** for a surviving object. For bisect, show the current test revision, known good and bad bounds, progress and skip history. The user can mark a test result manually and reset the bisect when finished.

[Git rebase](https://git-scm.com/docs/git-rebase) · [Git merge](https://git-scm.com/docs/git-merge) · [Git reset](https://git-scm.com/docs/git-reset) · [Git reflog](https://git-scm.com/docs/git-reflog) · [Git bisect](https://git-scm.com/docs/git-bisect)
