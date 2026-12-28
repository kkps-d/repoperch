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

## Enforcing read-only behavior

1. Expose a finite set of typed queries through the [read API](read-api.md). Reject unknown options, arbitrary ref expressions, executable paths, shell commands and raw filesystem paths. Spawn a pinned Git executable directly with an argument array, controlled working directory, bounded output and closed stdin.
2. Use an OS identity or read-only mounts denying writes to the checkout, Git directories and object stores. Keep application state, logs and temporary files outside these paths. Check permissions on linked worktrees and common directories separately. Do not grant a blanket safe.directory exception. If isolation is unavailable, report the host as unready for read-only service.
3. Scrub inherited Git overrides and disable interactive prompts, pagers, optional locks, automatic maintenance, filesystem monitor hooks, lazy fetch and network transports. Use supported flags such as `--no-optional-locks`, `--no-lazy-fetch`, `--no-pager`, `-c core.fsmonitor=false` and `-c maintenance.auto=false`. Block network egress for Git workers. Probe capabilities at startup and fail closed for missing protections.
4. A read can invoke repository-configured programs. Disable external diff and textconv with `--no-ext-diff --no-textconv`. Exclude submodule recursion, signature verification helpers, LFS downloads and user-defined filters from automatic reads. Enforce a subprocess policy that prevents arbitrary helpers. If required transformations cannot run safely, report the affected comparison as unavailable. Restrict reads to trusted registered repositories.
5. Resolve checkout paths, gitfiles, common directories and alternate stores against approved roots. Reject paths escaping through links or junctions. Read symlink targets as text, never follow them to load working content. Authorize submodules independently. Read blobs via tree entries reachable from approved revisions. A supplied object ID alone grants no access.
6. Report local tracking refs as last-known information. Count outgoing and incoming commits from local tips only. Distinguish no upstream, missing tracking ref and unavailable ancestry from zero divergence. Refresh rereads disk. A missing partial-clone object stays unavailable until another tool supplies it.

## Bounded execution

Use one active status scan per checkout and share in-flight immutable reads within the same authorization scope. Start with four Git workers per host. Give interactive reads priority over background scans. Cancel obsolete work when the final subscriber leaves. Apply a 10-second interactive deadline and 30-second search deadline, then terminate the worker tree and report a retryable timeout. Never convert an interrupted stream into an empty result.

[Git global options](https://git-scm.com/docs/git) · [Status behavior](https://git-scm.com/docs/git-status) · [Git configuration](https://git-scm.com/docs/git-config) · [Object reads](https://git-scm.com/docs/git-cat-file)
