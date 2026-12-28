# Fork capabilities and browser Git client specification

Fork is a desktop Git client for Windows and macOS. Its central workflow is to keep a repository open, inspect a change in context, choose exactly what goes into the index, commit, and review the resulting history. The same window also supports branch management, synchronization, history editing, conflict resolution and recovery.

This specification uses **Fork for Windows** as the reference. It describes the interaction and Git effects to support in a new Node.js and TypeScript client with its own visual design. The intended operator uses one browser to manage several independent checkouts on LAN-connected computers, including worktrees that coding agents may be editing.

## Reading the specification

- [Fork workflows](#fork-workflows) describes the reference product. **Observed** means I inspected the installed Windows UI or its accessibility labels. Other capabilities come from Fork's public documentation. Each section links to the relevant source.
- [Interaction details](#interaction-details) and [Git execution](#git-execution) define proposed browser behavior and the Node service's responsibilities. These extend the [browser client requirements](#browser-client-requirements).
- [Acceptance scenarios](#acceptance-scenarios) gives reproducible checks. [Delivery order](#delivery-order) groups the work by usable workflows.

I inspected two existing checkouts read-only. In a separate disposable Windows repository I observed empty history, staged a new file, edited it externally, and inspected the Create Branch and Push dialogs. I canceled both dialogs. Windows release notes describe features across releases. Saved preferences, installed tools and provider support can change the controls shown. Signing, account integration and conflict dialogs were not exercised.

### What the lab established

| Experiment | Result |
| --- | --- |
| Open an empty repository with Ctrl+O | Fork opened All Commits with an empty graph and displayed “detached HEAD”. Git reported `branch.oid (initial)` and `branch.head main`. The browser should show **main · first commit**. |
| Create a text file externally | The tab gained a change indicator, Local Changes counted one path, and Fork offered to add a .gitignore. Selecting Local Changes showed the new file as an addition. |
| Click Stage, then edit the same file externally | The file moved to Staged and stayed selected. With a blank subject the disabled action read **Commit 1 File**. After the edit, the same path also appeared in Unstaged, marked modified. The sidebar count stayed at one and the staged preview retained the first version. Git reported `AM`. |
| Open Branch on a dirty checkout | The dialog showed the base branch, focused the empty name field, explained slash grouping and disabled Create. Checkout after creation was unchecked in this session. |
| Open Push with no upstream configured | Fork offered main → origin/main, with tracking enabled, all tags and force disabled. Accessibility labels associated Alt+T with tracking, Alt+G with all tags and Alt+F with `--force-with-lease`. The exact lease expectation was not visible. |

Separate Git for Windows 2.56.0 experiments verified that a commit built from a saved tree excluded a later staged edit, an update with a stale expected branch tip failed, and a local bare remote accepted a pinned earlier commit while the source branch was ahead. An explicit lease with a mismatched expected OID rejected even a fast-forward push as stale. A hard reset replaced a colliding untracked file and retained an unrelated one. These tests exercised Git primitives. The browser scenarios below are acceptance criteria for future implementation.

## Fork workflows

### Repository management and navigation

**Observed.** A toolbar identifies the current repository and branch. Quick Launch, Fetch, Pull, Push, Stash and Branch sit within reach of the repository tabs. The opposite end offers Open in, Console, Appearance and workspace controls. Tabs can indicate uncommitted changes. Switching tabs changes the repository, branch, sidebar and content together. The sidebar offers Local Changes with a count, All Commits, a reference tree and a commit search mode.

| User goal | Reference behavior |
| --- | --- |
| Start a repository | Initialize a directory, clone from a URL or an account's repository list, or register an existing checkout. Offer initialization for a folder without Git. Test a connection before cloning, display progress and open the completed clone in a tab. |
| Find an existing checkout | Use Repository Manager, recent repositories or Quick Launch. Scan configured source directories and rescan while retaining organization. Flag missing or invalid entries. |
| Organize work | Group repositories into folders and workspaces, including nested workspaces. Move tabs between workspaces, add color identifiers and give a repository a display name. Disambiguate duplicate names with a distinguishing path component. |
| Navigate quickly | Fuzzy-search names and paths, open file history by name, switch workspace and invoke commands such as creating a worktree or pull request. Close one tab, other tabs or all tabs. Reopen the last closed tab. |
| Adapt the layout | Use horizontal or vertical tabs, resize panes, hide commit details, adjust UI zoom, code font size and tab width, and switch appearance. Remember layout and expansion preferences. |

[Feature overview](https://git-fork.com/) · [Windows release notes, repository manager, workspaces and Quick Launch](https://git-fork.com/releasenoteswin)

### Local Changes and selective staging

**Observed.** Local Changes has a file pane with **Unstaged** above **Staged**, a large diff next to it, and a commit form below the diff. The file pane has a filter, expandable directories, file status symbols, Stage and Unstage controls, and a separate Stage All action. The selected file supplies the diff. A new text file appeared as an addition with line numbers. The empty index disabled Commit.

The three versions of a path matter throughout this workflow.

| View | Compared versions | Action and effect |
| --- | --- | --- |
| Unstaged | Index → working file | Stage copies selected changes into the index. Remaining edits stay available for review. |
| Staged | HEAD → index | Unstage removes the selected changes from the proposed commit while retaining the working file. |
| Commit | Index → new commit | A normal commit records the staged snapshot. A file with further edits can remain in Unstaged after committing. |

A path can appear in both lists. For example, stage a new function, then edit its error handling. The staged diff shows the function as first staged. The unstaged diff shows the subsequent edit. This is the core workflow for splitting an agent's large change into reviewable commits.

- Select files individually or together, stage or unstage by dragging between lists, or act on all files. Switch between tree, list and combined file presentations. Filter paths and show or hide untracked and ignored files. Fork indicates when untracked files are hidden.
- Select a diff hunk or individual lines to stage or unstage part of a file. Discard selected working changes separately from unstaging. Review the resulting diff after each action. Whitespace filtering can affect patch applicability.
- Identify additions, modifications, removals, renames, mode changes, conflicts and submodule changes. Show both paths for a rename. Use file actions to copy a relative path, open the file, reveal it, view history or open an external diff.
- Add ignore patterns or use an ignore template. Ignoring a tracked file can involve removing it from the index. This affects what a subsequent commit records.
- Save working changes as a patch. Stash selected files from their context menu when only part of the work needs to move aside.

[Feature overview](https://git-fork.com/) · [Windows staging and file actions](https://git-fork.com/releasenoteswin) · [Partial stash workflow](https://git-fork.com/blog/posts/forkwin-1.48/)

### Diff viewer

**Observed.** The text viewer shows a path, hunk headers, old and new line numbers and highlighted changes. Controls exposed previous and next change, whitespace filtering, hidden symbols, wrapping, context size, full-file display and side-by-side layout. Space opens a larger side-by-side preview from the file list. Pixel highlighting is available for images.

| Content | Review behavior |
| --- | --- |
| Text | Unified or aligned side-by-side presentation, syntax coloring, inline token differences, search within the diff, change navigation, adjustable context, whole-file mode, optional whitespace marks and explicit plus/minus indicators. A scrolling overview locates changes in long files. |
| Images | Compare old and new images side by side, drag a divider across them, overlay them using onion skin, or highlight differing pixels. Transparency can be displayed on a checkerboard. |
| Binary and large files | Show change metadata and byte size where text comparison is unavailable. Allow deliberate loading of large content and provide external tool options. |
| Git LFS | Recognize a pointer, preview available content, and offer download. Distinguish the actual large object from its small pointer file. |
| Submodule | Show the old and new referenced commits and the intervening commits when available. Fall back to a textual reference change if objects are missing. |
| Selected code | Open history for a selected region of code, or navigate to a specific line in an editor. |

The same comparison vocabulary applies to local changes, committed changes, history and comparisons. The source and destination of the diff determine which actions are meaningful.

[Diff and image features](https://git-fork.com/) · [Windows diff controls and content support](https://git-fork.com/releasenoteswin)

### Commit composition

**Observed.** The composer uses a subject, an expandable description, recent messages, an Amend checkbox, a primary Commit button and a settings dropdown. The installed UI recommends a 50-character subject. The recommendation is configurable.

1. Review the Staged list. Compose a subject and optional body. A recent message can supply both. Fork supports templates, drafts, spellchecking, wrapping and co-author completion.
2. Use the configured Git identity. Fork can display hook output, initialize a draft through prepare-commit-msg and offer a hook-skip option. Fork lists GPG among its product features. A dedicated Windows signing interface and key management remain unverified.
3. Commit in the background. The action stays disabled while it runs. A detached HEAD warrants a warning because a branch may need to be created to retain the new commit.
4. **Amend** replaces the tip commit. It can change the message, incorporate additional staged changes or both. Fork warns when amending an already pushed commit.
5. **Commit and Push** combines local commit and publication. A successful local commit can exist even if the subsequent push fails.

[Commit features](https://git-fork.com/) · [Windows commit form, hooks and amend behavior](https://git-fork.com/releasenoteswin)

### History graph and commit inspection

**Observed.** All Commits uses a compact graph above a detail pane. Rows show graph connections, ref labels, subject, author, abbreviated object ID and date. The active branch has a checkmark. Selecting a row updates the detail pane. A splitter separates the list and details.

| Detail tab | What the user can inspect |
| --- | --- |
| Commit | Author, timestamp, references, full object ID, parent links, message and changed paths. Expand individual changes or all changes inline. Follow a parent, copy identifiers or open a supported hosted commit. |
| Changes | A changed-file tree and a diff for the selected path. The tree focuses on the delta introduced by the revision. |
| File Tree | The complete repository snapshot at that revision, including files untouched by the commit. Browse directories, inspect file content and save a historical file. |

- Follow graph lanes through branch tips, merges and shared ancestors. Collapse a merge to hide its integrated history, expand it again, or collapse and expand all. This allows a reviewer to isolate one feature in a dense graph.
- Filter to the active branch, another ref, a folder of branches or a remote. Hide individual refs, tags, remote branches or stashes from the display. Pin frequently used branches and reveal HEAD. Visibility controls affect the view.
- Identify commits pending push or pull, distinguish authors by color and use mailmap identities. Open a commit in a separate window for review.
- Select two commits for a comparison, initially older to newer, and reverse the direction. Compare branches from the sidebar or compare a revision with local changes. The endpoints of a comparison need not be adjacent.

[Collapsible graph walkthrough](https://git-fork.com/blog/posts/collapsible-graph/) · [Windows history, comparisons and file tree](https://git-fork.com/releasenoteswin)

### Search, file history and blame

**Observed.** The sidebar switches from the reference tree to Search Commits. Its default criterion is Commit Message. Reference filtering and commit search are separate controls.

- Search the current branch or all repository history by message, author, file path or diff content. Review matched paths for file and diff searches and revisit recent queries. Use in-list find to locate a visible commit and in-diff find to locate text.
- Open **File History** for a file, directory or selected code. Follow the relevant revision timeline, inspect each change and compare two versions. A historical file can be saved separately or restored into the working directory.
- Open **Blame** to identify the commit responsible for each line in a particular version. Jump to a line, inspect the commit and navigate backward and forward through versions. Use the timeline to locate earlier changes.
- A typical investigation starts with a suspicious line, follows blame to its introducing commit, reads the surrounding changes and then opens the complete tree at that point.

[History and blame overview](https://git-fork.com/) · [Windows search and history features](https://git-fork.com/releasenoteswin)

### Branches, tags and worktrees

**Observed.** The sidebar groups Branches, Remotes, Tags, Stashes and Submodules. Local branch controls expose pinning, filtering and hiding. The branch tooltip identifies its tracked remote branch. The toolbar has a Branch action and a dropdown.

| Operation | Reference workflow |
| --- | --- |
| Create or check out | Choose a starting revision, enter a validated name, optionally switch to the branch and handle pending local changes. Check out a specific revision for detached inspection. Double-click a graph branch label for checkout. |
| Track a remote branch | Create a local branch from a remote-tracking ref or change the upstream of an existing branch. Show upstream status, including missing upstreams. Offer fast-forward where possible and explicit choices for divergent tips. |
| Manage branches | Rename, move into slash-delimited groups, pin, copy names, select stale local branches, delete multiple branches and fast-forward eligible branches without checking each out. |
| Tag | Create a tag at a chosen revision, inspect annotated tag details, delete tags and optionally publish a tag. Tags can act as comparison, merge or rebase targets. |
| Worktrees | List linked checkouts and indicate branches active elsewhere. Create a worktree for a branch, including a remote branch, open it in its own tab and remove a worktree. Selecting a branch already open in another worktree can lead to that checkout. |
| Branching conventions | Git Flow supports configured branch lifecycles, including feature completion. Fork also offers Lean Branching with a target branch, synchronization and merge options. |

Worktree-specific view settings include draft messages, ref filters, hidden tags and stashes, and collapsed graph state. New worktrees can inherit view settings. Repository settings are shared across linked worktrees.

[Windows worktrees, branching and tags](https://git-fork.com/releasenoteswin)

### Remotes and synchronization

| Action | Inputs and observable effect |
| --- | --- |
| Configure remotes | Add, edit or remove a remote, test the connection and set a tracking relationship. These actions manage the local repository's configuration. Verify provider-specific repository provisioning separately. |
| Fetch | Update remote-tracking refs and optionally tags. Prune stale remote-tracking refs. Automatic fetch can refresh availability in the background. Fetch leaves the current checkout's files alone. |
| Pull | Select remote and branch, then integrate with the current branch using the selected strategy. Options include temporarily stashing changes and reapplying them. A conflict may arise during integration or during restoration. |
| Push | Select local source, remote and destination branch. The destination may have a different name. Establish upstream tracking, publish tags or select multiple branches. Fork supports atomic multi-branch pushes. |
| Inspect progress | Pull and Push can show behind and ahead counts. Activity Manager provides command output, results, progress and cancellation. Automatic fetch activity can be separated from user operations. |

**Observed.** Fetch, Pull and Push expose Ctrl-modified quick actions. The visible repository and branch give these commands their context. Fork also supports selecting a Git installation, managing SSH keys, using account credentials and testing remote access.

[Windows network operations and Activity Manager](https://git-fork.com/releasenoteswin)

### Merge, rebase and commit operations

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

### Conflict resolution

1. Identify the interrupted operation and list conflicted files. Fork offers a conflict helper, a built-in resolver and external merge tools.
2. Inspect both sides and the proposed result. The resolver supports alternative layouts, branch labels and conflict markers on the scrollbar. During rebase, revision links help identify the change being replayed.
3. Resolve a file or individual conflict blocks, inspect the result, and mark the file resolved. Fork supports multi-file resolution, revisiting a mistaken resolution and reviewing a file resolved externally. Images, LFS files and submodules have specialized handling.
4. Return to the interrupted operation. A merge can finish with a commit. A sequence can continue to another commit and encounter more conflicts. The operation determines whether skip or abort is available.

[Windows merge resolver and operation states](https://git-fork.com/releasenoteswin)

### Stashes, patches and recovery

| Tool | Workflow |
| --- | --- |
| Stash | Save pending work, including a selection of files. See recent stashes in the toolbar, inspect entries in the sidebar or graph, rename, apply, pop or drop them. Applying can attempt to restore the staged state. |
| Snapshot | Save a snapshot to a stash for later recovery. This is useful before a risky change when the user wants to keep working. |
| Patch | Copy a diff as a patch or save working changes, a commit range or a stash. Apply a patch from a file, drag and drop or clipboard. Review applicability before applying. |
| Reflog | Reveal former ref positions, inspect commits after a reset or rewrite and recover a reachable object by creating a branch at it. Availability depends on the local reflog and object retention. |
| Bisect | Supply a known good and bad revision, test the selected checkout, then mark it good, bad or skipped. Fork marks the tested commits in the graph and advances the search. Finish by recording the result and ending the bisect session. |

[Windows stash, patch, reflog and bisect features](https://git-fork.com/releasenoteswin) · [File-specific stash](https://git-fork.com/blog/posts/forkwin-1.48/)

### Submodules, LFS and repository integrations

- **Submodules.** Add, initialize, update, move and remove submodules. Inspect their status, open one as a repository, return to the parent and synchronize URLs. Checkout can update submodules. Fork treats modified submodules specially and can warn about unpushed submodule commits.
- **Git LFS.** Show status and transfer progress, preview and download content, warn about large files outside LFS, inspect locks, lock or unlock paths and prune local LFS storage.
- **Hosting services.** Account and repository integration includes GitHub, GitLab, Bitbucket and other providers. Windows release notes document pull request creation for GitHub, Bitbucket, GitLab and Azure DevOps, support for private servers, Gitea integration, GitHub notifications and filters for pull requests and issues. Provider capabilities differ.
- **Issue links.** Recognize configured ticket patterns in commit messages. Choose an issue tracker or pull request service in repositories with multiple remotes.
- **External tools.** Open a project, file, terminal, file explorer or hosting website. Configure external editors, diff and merge tools. Custom commands can target branches, files, history or submodules, accept form inputs and open URLs. Shared command definitions can be distributed with a team.
- **Agent assistance.** Windows releases describe Claude Code integration for branch review and commit message generation when the local installation is available. These are optional integrations with an external tool.
- **Statistics.** Inspect activity by time range, weekday and hour, view a repository activity treemap and run a repository benchmark.

[Windows integrations, statistics and tooling](https://git-fork.com/releasenoteswin) · [Hosting and LFS walkthrough](https://git-fork.com/blog/posts/forkwin-1.48/)

## Browser client requirements

The following requirements are design choices for this project. They translate the reference workflows to headless hosts and specify behavior when a browser, Git process or coding agent changes state independently.

### Deployment and identity

Run a Node.js service on each computer under the OS account that owns the checkouts. The service invokes the host's Git installation. Use TypeScript for the service, browser and shared request and event types. One browser workspace can address several services. A same-origin gateway can provide a single LAN address and route requests to registered hosts. A single-host installation can serve the UI directly.

| Entity | Identity and scope |
| --- | --- |
| Host | Stable service ID, display name, connection state, Git version and installed capabilities. A renamed host retains its identity. |
| Repository | Host ID plus a persistent ID for the common Git directory. Linked worktrees share refs, remotes, configuration and object storage. Separate clones remain independent even when their remote URLs match. |
| Worktree | Repository ID plus a persistent checkout ID. Each has its own root, HEAD, index, working files and operation state. A submodule has its own repository identity and a link to the parent path. |
| Workspace | User-owned collection of tabs and groups. A tab targets one worktree. Store its selection, layout, filters, draft and scroll position under the user and worktree IDs. |
| Operation | Unique request ID, actor, target IDs, expected state, action, progress and outcome. Keep an operation addressable after tab closure or reconnect. |

Use the host's Git discovery commands to resolve the checkout root, Git directory and common directory. Support a linked worktree whose `.git` is a file. Expose repository discovery only inside configured roots. A bare repository can support history and refs with worktree actions disabled. An empty repository opens to Local Changes with an unborn branch and a first-commit workflow.

[Git worktree semantics](https://git-scm.com/docs/git-worktree) · [Git status and branch state](https://git-scm.com/docs/git-status)

### Workspace and navigation contract

- A host switcher lists connected and offline machines with their available repositories. Quick Launch searches across authorized hosts and includes the host and distinguishing path in each result. A user can group different hosts' tabs into one workspace.
- Every tab has a visible host identifier. The active context displays host, repository, worktree, branch or detached revision, upstream state and pending operation. A mutation dialog repeats the target and affected refs or paths.
- Provide two primary views. **Review** combines the two change lists, diff and commit composer. **History** combines a graph, reference navigator and revision inspector. Preserve the selected commit and file when moving between views, provided they still exist.
- Use browser-addressable routes for repositories, worktrees, commit IDs and file locations. Back and Forward navigate selections. A link to a historical file resolves against its immutable commit ID. A link to a working file opens the latest available state.
- Preserve keyboard navigation, focus order and visible selection. Offer configurable shortcuts with an accessible command palette. For example, provide actions for next change, previous change, open diff, reveal HEAD and focus the subject. Provide an equivalent command for every drag gesture. Browser-reserved shortcuts require alternatives.
- On a narrow screen, switch between the file list and detail view with a persistent target header. Keep staged counts and the path visible when reviewing. Use text or icons alongside colors for change type, branch state and conflicts.

### Interaction details

These are browser interaction rules. Use the same command definitions for buttons, the keyboard, context menus and the command palette. Resolve the selected object when opening an action. If the user switches tabs, an outstanding operation keeps its original target.

#### Selection and navigation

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

#### Review loop

1. On entry select the last valid path and side, otherwise the first unstaged path, then the first staged path. With no changes, show the clean state and a History action. Count distinct paths in the sidebar and entries separately in each list.
2. Label the diff with both endpoints and the current selection scope. Filtering affects visibility. Show hidden staged counts because Commit includes the entire index. The review summary can reveal those files before submission.
3. During a write, keep the preview visible and mark the affected rows busy. Disable duplicate actions. On refresh keep the same side if changes remain, otherwise follow the file to the other side or select the next surviving row. Clear invalid line selections. Ignore late responses belonging to an earlier path, side or tab.
4. Keep subject and description across refresh, failure and tab switches. Recent messages replace a nonempty draft only after confirmation. Amend saves the current draft, loads the tip message and shows the replaced commit. Turning it off restores the draft. Allow message-only amend. Disable amend for an unborn branch or an interrupted operation.
5. For normal commits require a nonblank subject, staged differences, a usable identity and zero unresolved paths. Show the first blocking reason next to the action. Ctrl/Cmd+Enter submits from the composer. Offer Commit and Push separately, with the publication target visible before submission.
6. After success, clear only the submitted draft version, leave any newer typing intact, reveal the resulting ID and keep remaining edits in view. A failed push keeps the completed commit visible with a separate retry action.

#### Dialogs and confirmations

| Dialog | Fields and defaults | Submission and recovery |
| --- | --- | --- |
| Create branch | Show source ref and resolved ID, focus name, allow slash groups. Checkout is opt-in. | Validate syntax and name collisions. When switching, offer carry changes if Git permits, stash and restore, or a new worktree. If creation succeeded but checkout failed, show the created branch and retry checkout alone. |
| Fetch / Pull | Choose remote and branch or fetch scope. Show upstream, last fetch time and counts. Pull defaults to fast-forward only. Offer merge or rebase explicitly. | Refresh comparisons after fetch. On divergence show both sides and require a strategy. On integration conflict switch to Resolve. |
| Push | Show local branch and pinned ID, remote, destination, outgoing commits, optional tracking and explicit tags. Default force off. | Show newly created refs and commits that would be displaced. Require a new preview after destination or lease changes. Keep a failed publication separate from tracking setup. |
| Stash | Show selected paths, optional message, include-untracked and keep-index choices. | Explain which files will remain. On restore conflicts retain the stash and show unresolved paths. |
| Reset / Discard | Show host, checkout, current and target IDs, index changes and paths at risk. Default reset to Soft. | Recompute after a mode change. Require an explicit action naming the destructive effect. Escape cancels before submission. Block when the affected set cannot be established. |
| Resolve | Show operation step, file count, input revisions and editable result. Navigate conflicts individually. | Save an edited result before staging. Keep Continue unavailable while any unmerged entries remain. Skip names the omitted commit. Abort previews what Git will restore. |

For long operations let the user dismiss progress and return from Activity. Cancel sends a stop request. Acknowledge cancellation only after inspecting the resulting Git state. An interrupted sequence exposes Continue or Abort even after reconnect.

### Read model and live refresh

Use the local Git process as the authority. Read status using porcelain v2 with NUL-delimited paths and branch information. Read refs, worktrees and graph parents using structured output. Preserve full object IDs internally, including SHA-256 repositories. Use unambiguous abbreviations for display.

Return a coherent snapshot containing HEAD, branch, upstream, ahead/behind counts, staged and unstaged paths, unmerged entries, operation state and a revision token. Include original and destination paths for renames, file modes, and submodule state. Avoid interpreting filenames as shell text or splitting them on whitespace. Preserve raw path identity for filenames the browser cannot represent losslessly.

Watch the checkout and Git metadata. Coalesce event bursts, rescan on focus and reconnect, and periodically reconcile missed events. A shared-ref change invalidates relevant linked worktrees. A working-file change only invalidates affected checkouts. An offline host retains a visibly stale last view with its last successful refresh time. Disable writes until a fresh snapshot is available.

For history, page by stable cursor bound to a ref snapshot and filter. Carry graph lane information across pages. A refresh can announce new commits while keeping the user's current selection anchored to its object ID. Preserve parent links under filtering. Render merge commits with a selectable parent and clearly label the diff basis. Compare two commits as endpoint trees by default. Offer a separately labeled merge-base comparison for branch review.

[Git status formats](https://git-scm.com/docs/git-status) · [Git diff comparison forms](https://git-scm.com/docs/git-diff)

### Review and staging contract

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

### Commit and synchronization contract

The composer shows the target branch, effective author, signing availability, staged count, subject, body and amend state. Drafts are private to the user and worktree. Include template and recent-message support. A generated message is an editable suggestion. Sending a diff to an external model requires an explicit integration with a stated destination and scope.

A commit preview freezes the reviewed tree and parents. Revalidate them after queueing. If the index changed before execution, return to review. If an external writer stages content during execution, the frozen tree keeps it out of the commit. Preserve the live index and refresh it against the resulting HEAD.

A publication preview identifies the exact source object and remote destination. Preserve these values through retries and reconcile the remote after a lost response. A rewritten branch requires a separate force-with-lease decision.

Commit and Push records two outcomes. Once the commit succeeds, **Retry push** can only resume publication of that commit. If pull or rebase temporarily stashes work, record the stash ID and report restoration separately. Retain a conflicted stash and open Resolve.

[Git push and lease semantics](https://git-scm.com/docs/git-push) · [Git stash](https://git-scm.com/docs/git-stash)

### History editing, conflicts and recovery

For branch changes, show the source and target, dirty paths, branch occupancy in other worktrees and the integration strategy. Offer existing-worktree navigation when a branch is already checked out. A destructive reset, branch deletion, worktree removal, stash drop or rewrite requires an explicit preview of affected refs and files. A recovery branch can protect committed history. Uncommitted content needs its own backup or stash.

For interactive rebase, load an ordered plan bound to the original tip and base. Show affected commits and dependent refs. Validate that a squash or fixup has a preceding commit. Explain how merge commits will be handled before execution. Use a noninteractive sequence editor controlled by the service. Persist the plan and surface pauses for editing or conflict resolution. Reconstruct the actual operation from Git state after restart.

A conflict view must identify the active operation, current step and affected paths. Display the base where available, both inputs and an editable result. Label the sides with their actual revision and role. During rebase, Git's ours side is the history being rebased onto and theirs is the replayed change. Handle add/add, modify/delete, renames, binaries and submodule pointers without assuming three text versions exist.

Saving the result and staging it marks the path resolved. Show unresolved counts and recheck Git state before offering Continue. Provide Skip only for operations that support it. Explain the effect of Abort and rescan afterward. A browser disconnect must leave the session resumable by another authorized browser.

Expose reflog entries with ref, time, action and object ID. Offer **Create recovery branch** for a surviving object. For bisect, show the current test revision, known good and bad bounds, progress and skip history. The user can mark a test result manually and reset the bisect when finished.

[Git rebase](https://git-scm.com/docs/git-rebase) · [Git merge](https://git-scm.com/docs/git-merge) · [Git reset](https://git-scm.com/docs/git-reset) · [Git reflog](https://git-scm.com/docs/git-reflog) · [Git bisect](https://git-scm.com/docs/git-bisect)

### Git execution

Run Git on the selected host. The examples describe argument vectors and standard input. Resolve placeholders from server-side records. The browser supplies opaque selection IDs, choices and validated form fields. It cannot supply executable names, arbitrary flags, environment overrides or a working directory.

#### Read and prepare

| Need | Git operation and interpretation |
| --- | --- |
| Identify the target | Resolve the Git directory, common directory and checkout root with rev-parse. Check bare status first. Enumerate linked checkouts with `git worktree list --porcelain -z`. Verify the registered path still resolves to the expected checkout before writing. |
| Distinguish HEAD states | Read `git status --porcelain=v2 --branch -z --untracked-files=all` and `git symbolic-ref -q HEAD`. A named branch with initial OID is unborn. A direct HEAD with a valid commit is detached. Treat missing or corrupt objects as errors. |
| Build change lists | Parse records 1, 2, u, ? and optional !. X identifies index changes and Y working changes. Consume both NUL-separated paths for renames. Keep unmerged entries in Resolve. Include ignored entries only on demand or for destructive previews. |
| Resolve comparisons | Use `git diff --cached` for staged changes, `git diff` for unstaged tracked changes and `git diff A B` for two committed trees. An unborn index compares against the empty tree. Load untracked files separately. Disable external diff and text conversion for applicable patches. |
| Inspect history | Use full commit and parent IDs from a bounded log traversal. Read tree entries with `ls-tree -z` and blobs by ID with `cat-file`. For branch review label the chosen merge base. A missing common ancestor requires explicit endpoint comparison. |
| Detect interruptions | Resolve state paths with `rev-parse --git-path` for merge, cherry-pick, revert, rebase, sequencer and bisect state. Combine with unmerged index entries. A conflicted stash apply can have no sequencer. Disable unrelated history writes until the state is understood. |

Set `GIT_OPTIONAL_LOCKS=0` for background reads. Use literal pathspecs for file selections and NUL-separated input where supported. Keep raw bytes for patch application. Validate ref names with Git and accept only server-resolved object IDs for revisions. Check exit status by command, since a missing symbolic HEAD and a failed Git invocation have different meanings.

#### Apply a reviewed selection

1. Record the expected path, index mode and blob or absence, working content digest, relevant HEAD, original patch and selected lines. Bind the token to the user, target and expiry. Reject an expired token or an index with conflicts.
2. Reconstruct the patch from the stored diff. Context lines remain context. When staging a subset, omit unselected additions and preserve unselected removals as context. For unstaging, derive the inverse diff first. Recompute hunk offsets, counts and terminal newline markers. Reject ambiguous or overlapping selections.
3. Compute the proposed index in a private temporary index using `GIT_INDEX_FILE`. For a regular whole file, apply the repository's clean conversion to the reviewed bytes and retain the resulting blob and mode. For a deletion remove the entry. For unstage restore the HEAD entry or remove it if absent. Require both paths for a rename.
4. For partial changes check and apply the patch with `git apply --cached --check` and `git apply --cached` against the private index. Never use partial success through reject files. Return a fresh diff on failure.
5. Publish only under exclusive access to the real index. For a supported ordinary index, acquire Git's index lock by exclusive creation, recheck the captured index bytes or expected absence, and install the prepared complete index using the lockfile and atomic rename. Preserve permissions. Clean up only locks owned by this operation. A busy lock, changed baseline or unsupported split/sparse index stops publication. Use a tested Git-compatible index implementation or disable this path on unsupported platforms.
6. Reread status and both diffs. An external working edit can occur after the last check. Staging must only install the reviewed blob and leave any newer working bytes available as unstaged changes. Never write a stale copy of the working file during Stage or Unstage.

[Git status records](https://git-scm.com/docs/git-status) · [Patch checks](https://git-scm.com/docs/git-apply) · [Worktree discovery](https://git-scm.com/docs/git-worktree)

#### Commit exactly the reviewed tree

Scope this procedure to ordinary commits and supported amendments on named branches. Use Git's native continuation commands for sequenced operations. For detached work offer creation of a branch before committing. A comparison before and after an ordinary live-index commit cannot prevent a concurrent stage from entering it.

1. **Preview.** Capture the full branch ref, its old OID or expected absence, proposed parents, effective identity, message, signing policy and tree T from `git write-tree`. Build the review summary from T against the captured base. A root has no parents. An ordinary commit has the old tip as parent. An amendment retains the old tip's ordered parents and original author unless explicitly changed.
2. **Revalidate.** After acquiring the repository queue, recheck branch identity, old tip, operation state and index tree. Reject drift before execution. An unrelated working edit alone leaves T valid. Never silently stage additional paths.
3. **Honor policy.** Determine effective hooks, including configured hooks paths, and signing requirements. Low-level `commit-tree` does not run the normal commit hook sequence. For required hooks support a Git-compatible workflow in an isolated checkout with its own HEAD and index, or block with an actionable explanation. Require fresh review if hooks change the proposed tree or message. Do not bypass required checks or silently downgrade signing. Report post-commit hook failures separately after publication.
4. **Construct.** For the supported plumbing path use `git commit-tree T` with one `-p` per parent in order, the approved message on stdin, explicit author information and signing when required. Verify candidate C's tree, parents, author, message and required signature. Journal C before moving a branch. Retain the object for the operation's lifetime.
5. **Publish locally.** Recheck the active symbolic branch and operation state. Use `git update-ref --no-deref -m <reason> <full-branch-ref> <C> <expected-old>` with an empty old-value argument for creation. This conditional update protects the named branch from a competing tip change. Never retarget to whatever HEAD happens to name. On failure preserve the draft, expose C for recovery and stop before pushing.
6. **Reconcile.** Inspect the named ref, current checkout and live index without resetting them. Report later staged edits and a checkout switch explicitly. A branch update cannot atomically guarantee that an external process kept the same checkout active. Use a dedicated worktree with coordinated writers when that guarantee is required. On an uncertain outcome, inspect the journal, ref and reflog before retrying. If the branch advanced beyond C, show that fact and avoid creating another candidate automatically.

[Git write-tree](https://git-scm.com/docs/git-write-tree) · [Commit construction](https://git-scm.com/docs/git-commit-tree) · [Conditional ref updates](https://git-scm.com/docs/git-update-ref) · [Hook behavior](https://git-scm.com/docs/githooks)

#### Publish and retry

Store a publication record containing C, the resolved push endpoint identity, remote name, full destination D, observed remote OID R or confirmed absence, publication mode, selected tag IDs and tracking choice. Resolve the push URL separately from the fetch URL. Require a single explicit endpoint per attempt. Pin pending objects with service-owned refs until completed or explicitly abandoned. Exclude those refs from normal history and never mirror them.

| Observed state | Action |
| --- | --- |
| Normal publication | Verify that R is an ancestor of C when R exists. Fetch missing objects before deciding. Push an explicit `<C>:refs/heads/<name>` refspec with `--porcelain` and automatic tag following disabled. Use normal Git fast-forward enforcement. |
| New destination | Require confirmed absence and an explicit empty expectation `--force-with-lease=<D>:` to prevent overwriting a newly created ref. A network or authorization error cannot establish absence. |
| Approved rewrite | Display displaced commits and use `--force-with-lease=<D>:<R>` with the pinned source. A background fetch cannot change this saved expectation. A lease failure requires another review. |
| Lost response or retry | Query the exact destination on the saved push endpoint. If D equals C, record success. If D still equals R, retry the original payload. If it differs, stop and display a comparison. If unavailable, keep the outcome unknown. |
| Local branch advances | Keep C as the retry source. Show the newer local tip separately. Publishing the newer tip starts a new review. A changed remote URL or missing C blocks replay. |
| Multiple refs | Freeze each source and destination. Request atomic publication for an all-or-nothing batch. If unsupported, require separate approval for independent pushes. Record results per ref. |

Apply upstream configuration only after publication succeeds and the intended local branch still exists with the expected identity. A tracking failure offers **Retry tracking**. Never repeat the push merely to repair local configuration.

[Git push refspecs and leases](https://git-scm.com/docs/git-push)

#### Reset, discard and interrupted operations

| Mode | Preview | Execution |
| --- | --- | --- |
| Soft | Show commits leaving the branch and the new staged comparison. | Move the tip and preserve index and working files. |
| Mixed | Also show staged changes that will lose their staged state, including index-only content. | Replace the index from the target and preserve working files. |
| Hard | Also enumerate tracked replacements, removals, untracked and ignored obstructions, including file/directory swaps. | Replace index and tracked working content. Block on any untracked or ignored obstruction until the user relocates it and previews again. |
| Discard tracked edits | Compare working bytes to the index for the selected paths or hunks. | Restore only that selection. Preserve staged changes. Untracked deletion has its own path-specific confirmation. |

Build the hard-reset preview from current and target trees, index entries and an on-disk walk of affected paths. Include ancestor files, descendants of replaced directories, case collisions and symlink boundaries. Do not traverse links or recurse into other repositories. Block on unreadable or ambiguous paths. Offer a recovery ref for the old tip and a separate backup of index-only and working content. A reflog cannot restore arbitrary uncommitted bytes.

Require exclusive writer coordination for destructive working-tree updates. A browser queue cannot stop an editor or agent from writing after preview. Where coordination is unavailable, disable destructive execution and offer a fresh worktree at the target. Under coordination, revalidate the complete preview, run the chosen reset against the frozen target and refresh even after errors. Never append a clean operation.

For pull, fetch first and pin the integrated commit. Use fast-forward-only merge by default. Record the starting tip, operation kind, selected source IDs, current step and any automatic stash. For a merge commit cherry-pick or revert, require the chosen mainline parent number. On failure inspect state before reporting an ordinary error.

| Detected state | Permitted next actions |
| --- | --- |
| Merge | Resolve, stage and continue or abort. No skip. |
| Rebase | Resolve or amend at the requested stop, continue, skip an eligible stopped commit or abort. |
| Cherry-pick / revert | Continue, skip or abort using the matching Git command when supported by the current state. |
| Stash apply conflict | Resolve and stage. Keep the saved stash until separately dropped. There is no generic stash continuation command. |
| Bisect | Mark good, bad or skipped, inspect the result and end with bisect reset. |

[Reset modes](https://git-scm.com/docs/git-reset) · [Git stash](https://git-scm.com/docs/git-stash) · [Rebase recovery](https://git-scm.com/docs/git-rebase)

### Headless service interface

Use typed requests with a finite set of operations. The following TypeScript sketch defines the boundary for a partial staging request and the operation tracker. Other mutations use the same target and request envelope with operation-specific inputs.

```ts
type Target = {
  hostId: string;
  repositoryId: string;
  worktreeId: string;
};

type StageSelection = {
  requestId: string;
  target: Target;
  action: "stage" | "unstage";
  snapshotId: string;
  diffId: string;
  selectedLineIds: string[];
};

type ReviewedAction = {
  requestId: string;
  target: Target;
  previewId: string;
  action: "commit" | "push" | "reset" | "discard";
};

type RetryPush = {
  requestId: string;
  target: Target;
  publicationId: string;
  action: "retryPush";
};

type OperationEvent = {
  requestId: string;
  target: Target;
  sequence: number;
  state: "queued" | "running" | "needsInput" | "reconciling"
    | "succeeded" | "failed" | "cancelled";
  step: string;
  message: string;
  snapshotId?: string;
};
```

A preview ID refers to an immutable server-side record scoped to actor, action and target. Validate authorization again at execution. Return 409 for stale state with a refreshed comparison, 422 for invalid selections and 403 for denied access. Return 202 and an operation ID for accepted work. Reusing a request ID with the same payload returns the existing operation. A deliberate retry uses a new request ID linked to the original publication. Persist step results before emitting completion. On disconnect resume by operation ID and last event sequence.

| Interface | Contract |
| --- | --- |
| Inventory | List permitted hosts, repositories, worktrees, capabilities and availability. Register, initialize or clone only under permitted roots. |
| Snapshot, graph and search | Return state, refs, paged history, scoped search and cursor information. Limit expensive searches and support cancellation. |
| Tree, content and diff | Resolve explicit revisions or reviewed local versions. Return typed entries, binary metadata or bounded text and selectable diff lines. |
| Mutation | Validate authorization and target, deduplicate request IDs, check expected state, run the action and refresh the affected snapshots. Reject reuse of a request ID with different inputs. |
| Event stream | Publish progress, state invalidation and operation results with monotonically increasing sequence numbers per stream. Resume after interruption or obtain a new snapshot if the gap is unavailable. |

Queue writes by common Git directory so linked worktrees cannot issue competing service mutations. Keep queues independent across hosts and repositories. Revalidate the target after queueing. If an external process holds a Git lock, report the busy state and allow a fresh attempt. Never remove a lock automatically. Keep the operation journal across restarts and reconcile uncertain outcomes before offering a retry. A lost HTTP response must not trigger a duplicate commit or push.

Run Git with argument arrays and controlled environment, using explicit path boundaries. Resolve revisions and paths against the permitted repository. Use Git's own locking and object format. Stream large results with bounded buffers. Cancellation can leave a partial operation, so refresh before reporting its final state. Disable interactive terminal prompts and return actionable authentication or signing errors.

### LAN access and trust

- Bind to loopback by default. For LAN use, configure a trusted HTTPS endpoint, authenticate users and authorize each host and repository. Enforce permission checks on reads, mutations, downloads and event streams. Separate read-only review from write access.
- Keep Git credentials, SSH agents and signing keys on their host. Use configured credential helpers and known-host settings. Redact secrets from remote URLs, activity output and errors. A missing credential produces a recoverable host-specific error.
- Treat repository text, filenames, commit messages, patches and images as untrusted input. Render text as text and isolate previews. Validate path traversal, symlink targets, repository boundaries and clone destinations. Require same-origin protections for browser mutations and event connections.
- Git hooks, filters, credential helpers and external tools can execute programs under the service account. Restrict writable repositories to trusted checkouts and run with limited OS privileges. Expose only reviewed, host-configured integrations. A repository-supplied custom command must never run solely because the repository was opened.
- Replace desktop file-opening actions with a browser preview, authorized download, copyable host path or a configured remote-editor link. Keep console output read-only. A general remote shell is outside this project's scope.

### Performance and failure handling

Use virtualized commit and file lists, lazy tree expansion, cancellable diff reads and bounded previews. A user should be able to switch hosts while a clone or fetch runs. For large files, show size and an explicit load action. Never treat a truncated diff as a complete review.

Proposed test targets on a wired LAN with a warm service and a local SSD are a first history page of 100 commits within one second and a refreshed status within two seconds for a checkout with 1,000 changed paths. Measure Git subprocess time separately from transfer and rendering. For slower operations, show progress or a waiting state and allow the user to continue navigating.

## Acceptance scenarios

Use disposable local clones and a local bare remote for these checks. Verify Git outcomes independently of the UI, including the index, working bytes, refs and operation state.

| Scenario | Expected result |
| --- | --- |
| Same names on two hosts | Open two clones with the same name and branch. Stage a file on host A. Only A's index changes. Switching tabs restores the correct draft and host label. |
| Two linked worktrees | Open the main checkout and a feature worktree. A new branch appears in both. A draft and staged file appear only in the relevant checkout. Selecting an occupied branch offers the existing checkout. |
| First commit | Initialize an empty directory, stage a new file, unstage it and stage it again. The file survives unstaging and the first commit has no parents. |
| Split a change | Stage one of two hunks in a file, then unstage one selected line. Compare the staged diff with the requested subset. Commit it and verify all remaining edits are still present. |
| Agent rewrites a file | Change bytes after the browser displays a diff while keeping the same status letter. The old selection is rejected and the new diff appears. |
| Index changes during review | Stage another path from a second process before Commit. The service requires review of the new index. An unstaged-only change does not enter the commit. |
| File edge cases | Review a rename, deleted path, executable-bit change, binary, CRLF file, missing final newline and a path containing a tab or leading dash. Verify each operation affects the intended path. |
| History inspection | Open a merge commit, compare both parents, collapse and reopen its history, then inspect an unchanged file in File Tree. The checked-out branch and working copy stay intact. |
| Failed push | Reject a push after a successful commit. The browser shows the local commit and offers retry. Retry publishes the same object ID without creating a second commit. |
| Remote advances | Advance the remote after previewing a rewritten push. The lease fails and the remote's new commit survives. |
| Conflict and reconnect | Interrupt a multi-commit rebase on a conflict, close the browser and reconnect. Show the correct sides and operation step. Resolve, stage and continue or abort. Verify the final branch and file contents. |
| Stash and recovery | Stash one file, leave another in place and reapply the stash. Force an apply conflict and verify the entry survives. Recover a former commit through a new branch from the reflog. |
| Duplicate request | Drop the connection after accepting a commit and resend the same request ID. The operation resolves to the original result and history acquires exactly one new commit. |
| Offline host | Disconnect one machine during review. Its cached view becomes stale and writes are disabled. Another host remains usable. Reconnect and verify a fresh snapshot before enabling writes. |
| Permissions | Attempt a write from a review-only account, a file read outside a registered root and a request for another user's repository. Each is rejected by the service. |
| Large history | Scroll through a graph with 100,000 commits and merges across page boundaries. Verify stable selection, continuous graph lanes and bounded rendering work. |
| Stage during commit construction | Pause after validating tree T, stage another file externally, then finish. The commit tree equals T and the added file stays staged. |
| Branch moves during commit | Advance the intended ref before publication. The conditional update fails, preserves the competing tip and never triggers push. |
| Hook or signing failure | Install a required hook that changes content or make signing unavailable. Require re-review or block. No unapproved candidate reaches the branch. |
| Retry after local advance | Reject publication of C, advance the local branch to N, then retry. The remote receives C and N remains outgoing. |
| Lost push acknowledgement | Let the remote accept C and drop the response. Reconnect and reconcile as successful without a second write. |
| Hard reset collision | Put an untracked file, ignored directory and unrelated path in the checkout. Target a tree obstructed by the first two. Preview names both and blocks execution. All three survive. |
| Destructive preview becomes stale | Edit an affected path after approval. Invalidate the preview. With no exclusive writer coordination, offer a separate checkout. |
| Dialog scope | Filter out one staged path, select another and open Commit. The summary includes both. Escape returns to the original selection with the draft preserved. |

## Delivery order

1. **Review across hosts.** Ship authenticated host connections, repository discovery, workspace tabs, live status, history graph, commit inspection, file tree, search and text diffs. A user can inspect an agent's work from another computer.
2. **Commit and publish.** Add selective staging, draft persistence, commit and amend, branch checkout and creation, remotes, fetch, pull, push, activity tracking and stale-state validation. Include conflict detection and a safe route to resume or abort supported operations.
3. **Parallel development and recovery.** Add worktree creation and removal, full conflict resolution, stash, patch exchange, comparisons, file history, blame, reflog, cherry-pick, revert, reset, interactive rebase and bisect.
4. **Specialized workflows.** Add submodules, LFS, image comparison, hosting integrations, signing management, branching conventions, statistics and approved external tools. Gate each integration on host capabilities.

The initial release should let a user find an agent's checkout, inspect the exact changes, commit a selected subset and publish it from a browser. The decisive test is that the resulting commit contains exactly the reviewed content on the intended computer, even when other checkouts share its name.
