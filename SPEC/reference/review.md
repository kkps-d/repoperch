# Repository and change review

[Specification index](../README.md)

## Repository management and navigation

**Observed.** A toolbar identifies the current repository and branch. Quick Launch, Fetch, Pull, Push, Stash and Branch sit within reach of the repository tabs. The opposite end offers Open in, Console, Appearance and workspace controls. Tabs can indicate uncommitted changes. Switching tabs changes the repository, branch, sidebar and content together. The sidebar offers Local Changes with a count, All Commits, a reference tree and a commit search mode.

| User goal | Reference behavior |
| --- | --- |
| Start a repository | Initialize a directory, clone from a URL or an account's repository list, or register an existing checkout. Offer initialization for a folder without Git. Test a connection before cloning, display progress and open the completed clone in a tab. |
| Find an existing checkout | Use Repository Manager, recent repositories or Quick Launch. Scan configured source directories and rescan while retaining organization. Flag missing or invalid entries. |
| Organize work | Group repositories into folders and workspaces, including nested workspaces. Move tabs between workspaces, add color identifiers and give a repository a display name. Disambiguate duplicate names with a distinguishing path component. |
| Navigate quickly | Fuzzy-search names and paths, open file history by name, switch workspace and invoke commands such as creating a worktree or pull request. Close one tab, other tabs or all tabs. Reopen the last closed tab. |
| Adapt the layout | Use horizontal or vertical tabs, resize panes, hide commit details, adjust UI zoom, code font size and tab width, and switch appearance. Remember layout and expansion preferences. |

[Feature overview](https://git-fork.com/) · [Windows release notes, repository manager, workspaces and Quick Launch](https://git-fork.com/releasenoteswin)

## Local Changes and selective staging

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

## Diff viewer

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

## Commit composition

**Observed.** The composer uses a subject, an expandable description, recent messages, an Amend checkbox, a primary Commit button and a settings dropdown. The installed UI recommends a 50-character subject. The recommendation is configurable.

1. Review the Staged list. Compose a subject and optional body. A recent message can supply both. Fork supports templates, drafts, spellchecking, wrapping and co-author completion.
2. Use the configured Git identity. Fork can display hook output, initialize a draft through prepare-commit-msg and offer a hook-skip option. Fork lists GPG among its product features. A dedicated Windows signing interface and key management remain unverified.
3. Commit in the background. The action stays disabled while it runs. A detached HEAD warrants a warning because a branch may need to be created to retain the new commit.
4. **Amend** replaces the tip commit. It can change the message, incorporate additional staged changes or both. Fork warns when amending an already pushed commit.
5. **Commit and Push** combines local commit and publication. A successful local commit can exist even if the subsequent push fails.

[Commit features](https://git-fork.com/) · [Windows commit form, hooks and amend behavior](https://git-fork.com/releasenoteswin)
