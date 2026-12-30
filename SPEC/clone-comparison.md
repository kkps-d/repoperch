# 3G · Compare clones across machines

[Roadmap](../ROADMAP.md) · [LAN design](lan.md) · [Git reads](git-reads.md)

Answer two separate questions. Which checkouts belong to the same project? How do the selected local branch tips and pending edits differ right now?

## Three entry points

- **Clones** in the header shows the current group while keeping the diff visible. The badge counts known tip mismatches against the reference. Choose the host or branch, open a checkout, manage links or compare the pair.
- **Compare clones** in the sidebar shows two branch tips, working tree counts, exclusive commits and a common ancestor where known. The divergence diagram summarizes the two sides and displays at most three commit markers per side. It is not a full topology graph. Swap sides, edit the pair or select a commit to open All Commits → Changes using the source checkout and full OID.
- **Repositories** in the tab strip shows linked groups by host. Filter by repository, status and branch. Select a row for details. Different clones can share one host. Multiple linked Git worktrees of one repository count as a single member. Choose a specific worktree in the pair editor. The optional startup preference is local to the browser and yields to a direct checkout URL.

## Associate repositories

- Keep independent host, repository and worktree IDs. Persist an owner-scoped group of repository IDs and explicit branch mappings. Never key tabs, caches, authorization or persistent identity by a remote URL.
- Suggest a match from the fetch URL of `origin`. Consider other named fetch remotes when origin is absent or the owner selects one. Inspect local config without contacting the remote. Fetch and push URLs can differ, and one remote can have several URLs. [Git remote URL semantics](https://git-scm.com/docs/git-remote#Documentation/git-remote.txt-get-url)
- Strip credentials, query strings and fragments on the agent before transport or logging. Normalize hostname case. For known providers, match equivalent SSH and HTTPS forms, for example `git@github.com:org/app.git` and `https://github.com/org/app.git`. Preserve path case and nonstandard ports. Treat custom SSH aliases, local paths, URL rewrites and ambiguous provider paths conservatively.
- Show possible matches and why they matched. Require owner confirmation. Allow manual linking, unlinking and dismissing suggestions. Forks can share an upstream or ancestor while intentionally tracking different projects. A remote change prompts review and never silently moves a repository.

## Compare two observed tips

Default to matching full local branch names. Allow an explicit pair such as desktop `main` and server `release`. Show host, checkout, branch or detached HEAD, abbreviated tip, observation time and working changes for each side. An unborn branch or absent counterpart has no comparable tip.

1. Read both full OIDs, object formats and ref generations from their respective agents. Equal IDs in the same format mean the selected commits match. Different IDs prove a mismatch even if neither host has the other's objects.
2. Read each selected branch using the checkout-scoped `GET /clones?branch=<short-local-name>` resource. An empty value selects HEAD. Omitting the parameter requests metadata only. Resolve names through local refs on the agent. Never accept an arbitrary revision argument. Each response carries the target and generation. Verify the generation again after reading the graph.
3. Return bounded commit summaries from native Git, up to 1,024 per tip. The browser combines the two parent graphs by full OID, then walks from each tip. A path proves direction. Compute exact unique counts only if each omitted parent or shallow boundary is shared or resolved by the other graph. An incomplete exclusive path leaves counts unknown. Never fetch missing history or transfer Git objects.
4. Invalidate the active checkout on SSE events. Refresh comparison observations every 15 seconds while a comparison surface is open and every minute for the background header badge. Manual refresh rechecks immediately. The two observations can be taken at different times. Mark offline data as stale and withhold fresh relationship claims. Discard session data on sign-out.

## Group storage and agent compatibility

The gateway exposes authenticated `GET /api/v1/clone-groups` and CSRF-protected `PUT /api/v1/clone-groups`. Store the confirmed groups, per-member branch overrides and dismissed suggestions per owner. Verify registered host and repository IDs. Use the previous revision to reject stale updates with HTTP 409. Prune missing repositories when their final worktree is forgotten or the host is revoked. An agent advertises the optional read with `X-RepoPerch-Reads: clones` on the authenticated WebSocket upgrade. Reject unsupported comparisons without interrupting its existing streams.

## Relationship labels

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
