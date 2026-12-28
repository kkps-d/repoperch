# Forkette roadmap

**Current milestone → 2D implemented. Next → Phase 3 authenticated LAN review.**

Forkette lets one person review work by coding agents across headless computers from a browser on their LAN. The first release is read-only. A typical review starts with an agent's checkout, follows edits as they arrive, then traces a changed line back through Git history.

[Run locally](README.md) · [Requirements](SPEC/README.md) · [Release checks](SPEC/acceptance.md)

## Where to resume

| Phase | State | What works |
| --- | --- | --- |
| 1 · Frontend and workflow | Complete through `9f8b813` | Fork-style workspace, tabs, panes, keyboard navigation, context menus, file icons and diff review. The demo exercises history, search, blame and simulated edits. |
| 2A · Backend foundation | Implemented | Loopback Fastify service, shared Zod contracts, native Git runner, registered repositories and explicitly registered linked worktrees. |
| 2B · Local Changes | Implemented | Live staged, unstaged, untracked and conflicted paths, including partial staging. Snapshot-based comparisons, unified, split and Whole file views, manual refresh and stale comparison recovery. |
| 2C · History and graph | Implemented | Real paged history, branch and tag decorations, parent navigation, commit details, root and merge comparisons and historical diffs. |
| 2D · Automatic refresh | Implemented | Active checkout SSE, coalesced filesystem events, linked-worktree invalidation, reconnect, polling fallback and separate prompts for new history. |

**Handoff.** The 2A/2B foundation is committed as `f890ebe`. The 2C/2D implementation passed type checking, production build, 47 Vitest tests and 21 Playwright tests in Chrome. Tests use disposable repositories, including linked worktrees, a three-parent merge, a bare SHA-256 repository and a graph spanning multiple pages. See [verification commands](README.md#verify).

Live mode serves trusted local checkouts on loopback. It has no authentication or OS isolation. Keep it off the LAN until Phase 3 is verified. History is capped at 250,000 reachable commits. Deep selections load details by OID while the graph pages toward the row. Search, file history, blame and revision trees remain demo-only under `?demo=1`. See [current limitations](README.md#boundaries).

## 2C · Real history and graph checklist

Start with [history traversal](SPEC/history.md), [read contracts](SPEC/read-api.md) and [Git execution](SPEC/git-reads.md). Work through these steps in order.

- [x] Add typed, paged history reads across `packages/contracts`, `packages/server` and `src/data/live.ts`. Adapt `src/data/model.ts` and `src/data/queries.ts` so the live UI can load pages without a complete in-memory demo index.
- [x] Resolve HEAD, local branches, remote-tracking refs and tags from local objects. Freeze roots per traversal, preserve full object IDs and ordered parents, and return the first 100 rows in topological order. Cover unborn and detached HEAD.
- [x] Connect `src/Timeline.tsx` to paged rows. Preserve graph lanes, colors and joins across pages. Keep selection anchored by object ID and offer new history separately when refs move.
- [x] Show commit details, parent links and changed files. Compare roots against the empty tree. Let the reviewer select a merge parent and load the corresponding historical diff in the existing viewer.
- [x] Verify with disposable Git repositories and Playwright. Compare one-row and 100-row pages, advance a ref mid-scroll, inspect root and multi-parent commits, and switch checkouts during a slow read. Retest live Local Changes and demo mode.

## 2D · Automatic refresh checklist

- [x] Coalesce filesystem events and signal affected checkouts through [SSE](SPEC/read-api.md). Keep index updates local to each worktree and share common ref changes.
- [x] Retry unstable HEAD and index scans, revalidate visible content and preserve selection and scroll during same-length edits.
- [x] Reconcile on focus, reconnect and timer. Test replay, missed edits, delayed responses, host checks and stream cleanup.
- [x] Offer new refs separately and preserve the selected commit when the user accepts the update.

## Next · Phase 3 and later

Start by deciding how browsers reach headless hosts and where identity and permissions are checked. Document the trust boundary in [workspace](SPEC/workspace.md) and [Git reads](SPEC/git-reads.md). Build and test authenticated, revocable checkout access under a restricted service identity before enabling a LAN listener.

| Phase | Deliverable | Exit check |
| --- | --- | --- |
| 3 · [Multi-host LAN review](SPEC/workspace.md) | Authenticate users, authorize checkout access, isolate read workers, protect transport and scope caches to each user and host. Decide between direct services and a gateway before deployment. | Two hosts with identically named repositories remain distinct. Disconnect, reconnect and revoke access without leaking data or disrupting the other host. |
| 3 · [P0 release checks](SPEC/acceptance.md#p0) | Close remaining compatibility, failure handling, read isolation and performance gaps. | Pass every P0 row, including read side-effect checks and the 100,000-commit and 1,000-change workloads. Record the test environment and measurements. |
| 4 · [Extended reads](SPEC/history.md#reference-and-file-navigation) | P1 ref, stash and worktree browsing, search, comparisons, revision trees, file history and blame. | Each live capability passes its acceptance checks and is exposed only on supporting hosts. |
| Later · P2 | Image comparisons, statistics and reflog browsing. | Prioritize independently based on actual review workflows. |

**Writes are deferred.** Staging, committing, branch changes, remote operations and running project tools require a separate decision and an explicitly enabled write service. Keep the [interaction design](SPEC/future/interactions.md), [execution rules](SPEC/future/execution.md), [API](SPEC/future/service.md) and [acceptance tests](SPEC/future/acceptance.md) for that work.

## Decisions to preserve

- Follow [Fork's desktop workflows](SPEC/reference/overview.md) for layout, selection, menus and keyboard behavior. Use the [shadcn design system](SPEC/ui/design-system.md) for visuals. Extend the existing frontend as each live capability arrives.
- Keep the [agreed stack](SPEC/frontend.md#technology-decisions) — pnpm workspaces, Node.js, TypeScript, Fastify, native Git via `child_process.spawn`, Zod, React, Vite, TanStack Router, Query and Virtual, Tailwind CSS, shadcn/ui, SSE, Vitest and Playwright.
- Scope reads to the registered host, repository and worktree. Keep Git arguments server-controlled. Refresh reads local state only. Preserve explicit unsupported, stale and error states.
- Use disposable Git repositories to verify real behavior and demo fixtures to reproduce UI scenarios. Review changes against both before marking a milestone complete.
