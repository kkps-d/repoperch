# Local Git reads

[Specification index](README.md)

## Read and prepare

| Need | Git operation and interpretation |
| --- | --- |
| Identify the target | Resolve the Git directory, common directory and checkout root with rev-parse. Check bare status first. Enumerate linked checkouts with `git worktree list --porcelain -z`. Verify the registered path still resolves to the expected checkout before each request. |
| Distinguish HEAD states | Read `git status --porcelain=v2 --branch -z --untracked-files=all` and `git symbolic-ref -q HEAD`. A named branch with initial OID is unborn. A direct HEAD with a valid commit is detached. Treat missing or corrupt objects as errors. |
| Build change lists | Parse records 1, 2, u, ? and optional !. X identifies index changes and Y working changes. Consume both NUL-separated paths for renames. Keep unmerged entries in the conflict group. Include ignored entries only on demand. |
| Resolve comparisons | Use `git diff --cached` for staged changes, `git diff` for unstaged tracked changes and `git diff A B` for two committed trees. An unborn index compares against the empty tree. Load untracked files separately. Disable external diff and text conversion for applicable patches. |
| Inspect history | Use full commit and parent IDs from a bounded log traversal. Read tree entries with `ls-tree -z` and blobs by ID with `cat-file`. For branch review label the chosen merge base. A missing common ancestor requires explicit endpoint comparison. |
| Detect interruptions | Resolve state paths with `rev-parse --git-path` for merge, cherry-pick, revert, rebase, sequencer and bisect state. Combine with unmerged index entries. A conflicted stash apply can have no sequencer. Show the detected operation as read-only status. |

Set `GIT_OPTIONAL_LOCKS=0` for background reads. Use literal pathspecs for file selections and NUL-separated input where supported. Keep raw path identity separate from display text. Validate ref names with Git and accept only server-resolved object IDs for revisions. Check exit status by command, since a missing symbolic HEAD and a failed Git invocation have different meanings.

## Read-only review

For status and working-tree comparisons, query `core.autocrlf` with `git config --no-includes --get` so checkout settings take precedence over user and system defaults. Pass only the validated value into the isolated Git read. Keep host filters disabled.

1. Expose a finite set of typed queries through the [read API](read-api.md). Reject unknown options, arbitrary ref expressions, executable paths, shell commands and raw filesystem paths. Spawn a pinned Git executable directly with an argument array, controlled working directory, bounded output and closed stdin.
2. Run Git with the agent account's permissions. Accept trusted writable checkouts, including linked worktrees. Keep application state, logs and temporary files outside repositories. The agent passes the exact checkout path to Git as `safe.directory` for that command. Never set a wildcard or change global Git configuration.
3. Scrub inherited Git overrides and disable interactive prompts, pagers, optional locks, automatic maintenance, filesystem monitor hooks, lazy fetch and network transports. Use supported flags such as `--no-optional-locks`, `--no-lazy-fetch`, `--no-pager`, `-c core.fsmonitor=false` and `-c maintenance.auto=false`. Require a Git version that supports the read flags.
4. A read can invoke repository-configured programs. Disable external diff and textconv with `--no-ext-diff --no-textconv`. Exclude submodule recursion, signature verification helpers, LFS downloads and user-defined filters from automatic reads. Reject local configuration includes and clean or process filters. Report unsupported comparisons as unavailable. Restrict reads to trusted registered repositories.
5. Resolve checkout paths, gitfiles, common directories and alternate stores against approved roots. Reject paths escaping through links or junctions. Read symlink targets as text, never follow them to load working content. Authorize submodules independently. Read blobs via tree entries reachable from approved revisions. A supplied object ID alone grants no access.
6. Report local tracking refs as last-known information. Count outgoing and incoming commits from local tips only. Distinguish no upstream, missing tracking ref and unavailable ancestry from zero divergence. Refresh rereads disk. A missing partial-clone object stays unavailable until another tool supplies it.

## Commit search execution

Use the selected traversal's ordered commit IDs. For Current Branch, retain commits reachable through HEAD's parent edges. Feed only validated IDs on stdin. Read at most 1,024 commits per metadata batch using `git log --no-walk=unsorted --stdin -z` with full messages or author email added to the summary fields. Compare the query as literal text. Never resolve it as a revision expression.

For path and diff scans, feed up to 256 or 64 IDs respectively to `git diff-tree --stdin --root -r -m --first-parent --raw -z`. Compare merge commits to the first parent. Keep rename detection bounded, match either path and disable external diff and text conversion. For changed text, escape the literal operand of Git's `-G` and fold ASCII letters. Parse NUL-delimited filenames separately from object IDs. Skip unavailable first parents, flag incomplete coverage and never present a shallow boundary as a new file.

## Revision files

Validate the checkout, frozen generation and reachable commit before reading. Resolve opaque path IDs to raw bytes issued for this checkout. Walk directory segments by exact byte equality in the output of `git ls-tree -z --full-tree`, starting at the pinned commit and descending only through tree objects. Page the directory with folders first. Read the selected object's size with `cat-file -s` before requesting its blob. Never turn a display path into a filesystem read. Bound text previews to 1 MiB. Preserve BOM and line endings in downloads.

For file history, walk backward from the pin in bounded batches of commits. Parse recursive NUL-delimited raw diffs with rename detection enabled. Compare the destination path to the current raw name. At a rename, continue from the previous name. Stop at creation to avoid joining unrelated files with the same name. At a clean merge, follow a parent that already contains the merged file. For a resolution, compare against the first parent. A shallow boundary ends the scan with an incomplete flag. Use existing comparison handles for the viewer.

For blame, request a bounded line range with `git blame --line-porcelain --no-textconv` at the full commit ID. Pass the validated UTF-8 path as one argument after `--`. Parse escaped original filenames, original line numbers, author timestamps and boundary metadata. Check the output against the pinned blob and the authorized traversal. Report unsupported paths and binary content explicitly. Neither blame nor file history reads unstaged source.

## Bounded execution

Use one active status scan per checkout and share in-flight immutable reads within the same authorization scope. Start with four Git workers per host. Give interactive reads priority over background scans. Cancel obsolete work when the final subscriber leaves. Apply a 10-second deadline per Git invocation, including each bounded search read, then terminate the worker tree and report a retryable timeout. Never convert an interrupted stream into an empty result.

[Git global options](https://git-scm.com/docs/git) · [Status behavior](https://git-scm.com/docs/git-status) · [Git configuration](https://git-scm.com/docs/git-config) · [Object reads](https://git-scm.com/docs/git-cat-file)
