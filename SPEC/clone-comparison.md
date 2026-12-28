# Proposed 3G · Compare clones across machines

[Roadmap](../ROADMAP.md) · [LAN design](lan.md) · [Git reads](git-reads.md)

Answer two separate questions. Which checkouts belong to the same project? How do the selected local branch tips and pending edits differ right now?

## Associate repositories

- Keep independent host, repository and worktree IDs. Persist an owner-scoped group of repository IDs and explicit branch mappings. Never key tabs, caches, authorization or persistent identity by a remote URL.
- Suggest a match from the fetch URL of `origin`. Consider other named fetch remotes when origin is absent or the owner selects one. Inspect local config without contacting the remote. Fetch and push URLs can differ, and one remote can have several URLs. [Git remote URL semantics](https://git-scm.com/docs/git-remote#Documentation/git-remote.txt-get-url)
- Strip credentials, query strings and fragments on the agent before transport or logging. Normalize hostname case. For known providers, match equivalent SSH and HTTPS forms, for example `git@github.com:org/app.git` and `https://github.com/org/app.git`. Preserve path case and nonstandard ports. Treat custom SSH aliases, local paths, URL rewrites and ambiguous provider paths conservatively.
- Show possible matches and why they matched. Require owner confirmation. Allow manual linking, unlinking and dismissing suggestions. Forks can share an upstream or ancestor while intentionally tracking different projects. A remote change prompts review and never silently moves a repository.

## Compare two observed tips

Default to matching full local branch names. Allow an explicit pair such as desktop `main` and server `release`. Show host, checkout, branch or detached HEAD, abbreviated tip, observation time and working changes for each side. An unborn branch or absent counterpart has no comparable tip.

1. Read both full OIDs, object formats and ref generations from their respective agents. Equal IDs in the same format mean the selected commits match. Different IDs prove a mismatch even if neither host has the other's objects.
2. If one agent already has both tips in the same authorized repository's reachable history with sufficient ancestry, compare there. Use server-resolved OIDs with [Git revision counts](https://git-scm.com/docs/git-rev-list) via `git rev-list --left-right --count A...B`. Verify a common ancestor before reporting divergence. Never accept arbitrary object lookups from the browser.
3. If neither clone has both tips, the gateway can compare bounded commit-parent graphs from both agents using [ancestry](https://git-scm.com/docs/git-merge-base). A verified parent path proves direction. Report exact counts only when the unique reachable sets are proven. If a shallow boundary, timeout, missing object, incompatible format or traversal limit prevents a conclusion, state the limitation. Never fetch or transfer Git objects to fill gaps.
4. Bind the result to both observations. Recheck generations before publishing and invalidate it on ref changes. When offline, show the last observation with a stale label. Update pending-edit counts independently on local events.

| Evidence | Display from machine A |
| --- | --- |
| Same tip | Same commit |
| B is an ancestor of A | A ahead, with count if known |
| A is an ancestor of B | A behind, with count if known |
| Shared ancestry and unique commits on both sides | Diverged, with both counts if known |
| Complete histories with no common ancestor | Unrelated histories |
| Different tips, insufficient ancestry | Different tips · relationship unknown |

Show staged, unstaged, untracked and conflicted counts per checkout beside the branch comparison. Equal commits can still have different local files. Do not infer identical worktrees from equal change counts. A remote-tracking ref is only that clone's last local observation. Keep upstream status separate from the machine-to-machine comparison.

Test equivalent URLs, forks sharing upstream, missing remotes, renamed remotes, different local branch names, identical tips with dirty files, independent unpushed commits, a force-push, shallow clones and a host disconnect during comparison.
