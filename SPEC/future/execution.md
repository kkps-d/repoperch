# Git write execution

[Specification index](../README.md)

Run Git on the selected host. The examples describe argument vectors and standard input. Resolve placeholders from server-side records. The browser supplies opaque selection IDs, choices and validated form fields. It cannot supply executable names, arbitrary flags, environment overrides or a working directory.

Start with the [read model](../git-reads.md) and verify the registered target again before writing.

## Apply a reviewed selection

1. Record the expected path, index mode and blob or absence, working content digest, relevant HEAD, original patch and selected lines. Bind the token to the user, target and expiry. Reject an expired token or an index with conflicts.
2. Reconstruct the patch from the stored diff. Context lines remain context. When staging a subset, omit unselected additions and preserve unselected removals as context. For unstaging, derive the inverse diff first. Recompute hunk offsets, counts and terminal newline markers. Reject ambiguous or overlapping selections.
3. Compute the proposed index in a private temporary index using `GIT_INDEX_FILE`. For a regular whole file, apply the repository's clean conversion to the reviewed bytes and retain the resulting blob and mode. For a deletion remove the entry. For unstage restore the HEAD entry or remove it if absent. Require both paths for a rename.
4. For partial changes check and apply the patch with `git apply --cached --check` and `git apply --cached` against the private index. Never use partial success through reject files. Return a fresh diff on failure.
5. Publish only under exclusive access to the real index. For a supported ordinary index, acquire Git's index lock by exclusive creation, recheck the captured index bytes or expected absence, and install the prepared complete index using the lockfile and atomic rename. Preserve permissions. Clean up only locks owned by this operation. A busy lock, changed baseline or unsupported split/sparse index stops publication. Use a tested Git-compatible index implementation or disable this path on unsupported platforms.
6. Reread status and both diffs. An external working edit can occur after the last check. Staging must only install the reviewed blob and leave any newer working bytes available as unstaged changes. Never write a stale copy of the working file during Stage or Unstage.

[Git status records](https://git-scm.com/docs/git-status) · [Patch checks](https://git-scm.com/docs/git-apply) · [Worktree discovery](https://git-scm.com/docs/git-worktree)

## Commit exactly the reviewed tree

Scope this procedure to ordinary commits and supported amendments on named branches. Use Git's native continuation commands for sequenced operations. For detached work offer creation of a branch before committing. A comparison before and after an ordinary live-index commit cannot prevent a concurrent stage from entering it.

1. **Preview.** Capture the full branch ref, its old OID or expected absence, proposed parents, effective identity, message, signing policy and tree T from `git write-tree`. Build the review summary from T against the captured base. A root has no parents. An ordinary commit has the old tip as parent. An amendment retains the old tip's ordered parents and original author unless explicitly changed.
2. **Revalidate.** After acquiring the repository queue, recheck branch identity, old tip, operation state and index tree. Reject drift before execution. An unrelated working edit alone leaves T valid. Never silently stage additional paths.
3. **Honor policy.** Determine effective hooks, including configured hooks paths, and signing requirements. Low-level `commit-tree` does not run the normal commit hook sequence. For required hooks support a Git-compatible workflow in an isolated checkout with its own HEAD and index, or block with an actionable explanation. Require fresh review if hooks change the proposed tree or message. Do not bypass required checks or silently downgrade signing. Report post-commit hook failures separately after publication.
4. **Construct.** For the supported plumbing path use `git commit-tree T` with one `-p` per parent in order, the approved message on stdin, explicit author information and signing when required. Verify candidate C's tree, parents, author, message and required signature. Journal C before moving a branch. Retain the object for the operation's lifetime.
5. **Publish locally.** Recheck the active symbolic branch and operation state. Use `git update-ref --no-deref -m <reason> <full-branch-ref> <C> <expected-old>` with an empty old-value argument for creation. This conditional update protects the named branch from a competing tip change. Never retarget to whatever HEAD happens to name. On failure preserve the draft, expose C for recovery and stop before pushing.
6. **Reconcile.** Inspect the named ref, current checkout and live index without resetting them. Report later staged edits and a checkout switch explicitly. A branch update cannot atomically guarantee that an external process kept the same checkout active. Use a dedicated worktree with coordinated writers when that guarantee is required. On an uncertain outcome, inspect the journal, ref and reflog before retrying. If the branch advanced beyond C, show that fact and avoid creating another candidate automatically.

[Git write-tree](https://git-scm.com/docs/git-write-tree) · [Commit construction](https://git-scm.com/docs/git-commit-tree) · [Conditional ref updates](https://git-scm.com/docs/git-update-ref) · [Hook behavior](https://git-scm.com/docs/githooks)

## Publish and retry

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

## Reset, discard and interrupted operations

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
