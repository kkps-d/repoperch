# Forkette roadmap

**Current milestone → 2D implemented. Next → Phase 3 authenticated LAN review.**

Forkette lets one person review work by coding agents across headless computers from a browser on their LAN. The first release is read-only. A typical review starts with an agent's checkout, follows edits as they arrive, then traces a changed line back through Git history.

[Visual roadmap](roadmap.html) · [Run locally](README.md) · [Requirements](SPEC/README.md) · [Release checks](SPEC/acceptance.md)

## Where to resume

| Phase | State | What works |
| --- | --- | --- |
| 1 · Frontend and workflow | Complete through `1481939` | Fork-style workspace, tabs, panes, keyboard navigation, context menus, file icons and diff review. The demo exercises history, search, blame and simulated edits. |
| 2A · Backend foundation | Implemented | Loopback Fastify service, shared Zod contracts, native Git runner, registered repositories and explicitly registered linked worktrees. |
| 2B · Local Changes | Implemented | Live staged, unstaged, untracked and conflicted paths, including partial staging. Snapshot-based comparisons, unified, split and Whole file views, manual refresh and stale comparison recovery. |
| 2C · History and graph | Implemented | Real paged history, branch and tag decorations, parent navigation, commit details, root and merge comparisons and historical diffs. |
| 2D · Automatic refresh | Implemented | Active checkout SSE, coalesced filesystem events, linked-worktree invalidation, reconnect, polling fallback and separate prompts for new history. |

**Handoff.** The 2A/2B foundation is committed as `a5e3c9b` and 2C/2D as `31e8f47`. The 2C/2D implementation passed type checking, production build, 47 Vitest tests and 21 Playwright tests in Chrome. Tests use disposable repositories, including linked worktrees, a three-parent merge, a bare SHA-256 repository and a graph spanning multiple pages. See [verification commands](README.md#verify).

Live mode serves trusted local checkouts on loopback. It has no authentication or OS isolation. Keep it off the LAN until Phase 3 is verified. History is capped at 250,000 reachable commits. Deep selections load details by OID while the graph pages toward the row. Search, file history, blame and revision trees remain demo-only under `?demo=1`. See [current limitations](README.md#boundaries).

## 2C · Real history and graph checklist

See [history traversal](SPEC/history.md), [read contracts](SPEC/read-api.md) and [Git execution](SPEC/git-reads.md).

- [x] Add typed, paged history reads across `packages/contracts`, `packages/server` and `src/data/live.ts`. Adapt `src/data/model.ts` and `src/data/queries.ts` so the live UI can load pages without a complete in-memory demo index.
- [x] Resolve HEAD, local branches, remote-tracking refs and tags from local objects. Freeze roots per traversal, preserve full object IDs and ordered parents, and return the first 100 rows in topological order. Cover unborn and detached HEAD.
- [x] Connect `src/History.tsx` to paged rows. Preserve graph lanes, colors and joins across pages. Keep selection anchored by object ID and offer new history separately when refs move.
- [x] Show commit details, parent links and changed files. Compare roots against the empty tree. Let the reviewer select a merge parent and load the corresponding historical diff in the existing viewer.
- [x] Verify with disposable Git repositories and Playwright. Compare one-row and 100-row pages, advance a ref mid-scroll, inspect root and multi-parent commits, and switch checkouts during a slow read. Retest live Local Changes and demo mode.

## 2D · Automatic refresh checklist

- [x] Coalesce filesystem events and signal affected checkouts through [SSE](SPEC/read-api.md). Keep index updates local to each worktree and share common ref changes.
- [x] Retry unstable HEAD and index scans, revalidate visible content and preserve selection and scroll during same-length edits.
- [x] Reconcile on focus, reconnect and timer. Test replay, missed edits, delayed responses, host checks and stream cleanup.
- [x] Offer new refs separately and preserve the selected commit when the user accepts the update.

## Next · Phase 3 and later

**Phase 3 is designed, implementation pending.** Use [one gateway and outbound agents](SPEC/lan.md) on the same LAN. Connect by IP over HTTPS without local DNS. One owner signs in with a username and password. The gateway can browse agent-readable directories and register repositories at runtime. Keep Git read-only.

**Start with 3A.** Extract the current Git service behind a typed agent interface. Run it in-process through the gateway on loopback first. Prove two agents can both expose an `app` checkout, survive a restart and route reads and events independently. Preserve the existing local startup and demo workflows.

| Phase | Deliverable | Exit check |
| --- | --- | --- |
| 3A · Foundation | Docker Compose gateway, native agent interface, SQLite and stable IDs | Two hosts route independently across restarts. |
| 3B · Owner access | IP-based HTTPS, local setup, username/password and sessions | Sign in from a second device with DNS disabled. Reset the password and invalidate sessions. |
| 3C · Pairing | Versioned outbound WebSocket with mutual TLS, renewal and revocation | Pair using the gateway IP. Reconnect after an agent address change. A revoked agent cannot reconnect. |
| 3D · Discovery and routing | Browse host folders, add and forget checkouts dynamically, route Git reads and SSE | Register a linked worktree without editing config or restarting. Forget it without touching disk. |
| 3E · Workspace | Header Hosts control, Quick Launch and cross-host tabs | One offline host leaves the other usable. Reconnect preserves selection. |
| 3F · [P0 release checks](SPEC/acceptance.md#p0) | Standalone native agents, service installation, CI releases, isolation and performance | Test signed-in LAN access and P0 scenarios. Verify packages and upgrades on target platforms. |
| Proposed 3G · [Compare clones](SPEC/clone-comparison.md) | Suggest associations from remotes, confirm groups and compare named branches | Distinguish equal, ahead, behind, diverged and insufficient history. Report working changes separately. |
| 4 · [Extended reads](SPEC/history.md#reference-and-file-navigation) | P1 ref, stash and worktree browsing, search, comparisons, revision trees, file history and blame. | Each live capability passes its acceptance checks and is exposed only on supporting hosts. |
| Later · P2 | Image comparisons, statistics and reflog browsing. | Prioritize independently based on actual review workflows. |

**Writes are deferred.** Staging, committing, branch changes, remote operations and running project tools require a separate decision and an explicitly enabled write service. Keep the [interaction design](SPEC/future/interactions.md), [execution rules](SPEC/future/execution.md), [API](SPEC/future/service.md) and [acceptance tests](SPEC/future/acceptance.md) for that work.

## Decisions to preserve

- Follow [Fork's desktop workflows](SPEC/reference/overview.md) for layout, selection, menus and keyboard behavior. Use the [shadcn design system](SPEC/ui/design-system.md) for visuals. Extend the existing frontend as each live capability arrives.
- Keep the [agreed stack](SPEC/frontend.md#technology-decisions) — pnpm workspaces, Node.js, TypeScript, Fastify, native Git via `child_process.spawn`, Zod, React, Vite, TanStack Router, Query and Virtual, Tailwind CSS, shadcn/ui, SSE, Vitest and Playwright.
- Scope reads to the registered host, repository and worktree. Keep Git arguments server-controlled. Refresh reads local state only. Preserve explicit unsupported, stale and error states.
- Use disposable Git repositories to verify real behavior and demo fixtures to reproduce UI scenarios. Review changes against both before marking a milestone complete.
