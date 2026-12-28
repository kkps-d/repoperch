# History and synchronization

[Specification index](../README.md)

## History graph and commit inspection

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

## Search, file history and blame

**Observed.** The sidebar switches from the reference tree to Search Commits. Its default criterion is Commit Message. Reference filtering and commit search are separate controls.

- Search the current branch or all repository history by message, author, file path or diff content. Review matched paths for file and diff searches and revisit recent queries. Use in-list find to locate a visible commit and in-diff find to locate text.
- Open **File History** for a file, directory or selected code. Follow the relevant revision timeline, inspect each change and compare two versions. A historical file can be saved separately or restored into the working directory.
- Open **Blame** to identify the commit responsible for each line in a particular version. Jump to a line, inspect the commit and navigate backward and forward through versions. Use the timeline to locate earlier changes.
- A typical investigation starts with a suspicious line, follows blame to its introducing commit, reads the surrounding changes and then opens the complete tree at that point.

[History and blame overview](https://git-fork.com/) · [Windows search and history features](https://git-fork.com/releasenoteswin)

## Branches, tags and worktrees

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

## Remotes and synchronization

| Action | Inputs and observable effect |
| --- | --- |
| Configure remotes | Add, edit or remove a remote, test the connection and set a tracking relationship. These actions manage the local repository's configuration. Verify provider-specific repository provisioning separately. |
| Fetch | Update remote-tracking refs and optionally tags. Prune stale remote-tracking refs. Automatic fetch can refresh availability in the background. Fetch leaves the current checkout's files alone. |
| Pull | Select remote and branch, then integrate with the current branch using the selected strategy. Options include temporarily stashing changes and reapplying them. A conflict may arise during integration or during restoration. |
| Push | Select local source, remote and destination branch. The destination may have a different name. Establish upstream tracking, publish tags or select multiple branches. Fork supports atomic multi-branch pushes. |
| Inspect progress | Pull and Push can show behind and ahead counts. Activity Manager provides command output, results, progress and cancellation. Automatic fetch activity can be separated from user operations. |

**Observed.** Fetch, Pull and Push expose Ctrl-modified quick actions. The visible repository and branch give these commands their context. Fork also supports selecting a Git installation, managing SSH keys, using account credentials and testing remote access.

[Windows network operations and Activity Manager](https://git-fork.com/releasenoteswin)
