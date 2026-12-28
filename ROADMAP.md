# Forkette roadmap

**Current milestone → 2B implemented locally. Next → 2C real commit history.**

Forkette lets one person review work by coding agents across headless computers from a browser on their LAN. The first release is read-only. A typical review starts with an agent's checkout, follows edits as they arrive, then traces a changed line back through Git history.

[Run locally](README.md) · [Requirements](SPEC/README.md) · [Release checks](SPEC/acceptance.md)

## Where to resume

| Phase | State | What works |
| --- | --- | --- |
| 1 · Frontend and workflow | Complete through `9f8b813` | Fork-style workspace, tabs, panes, keyboard navigation, context menus, file icons and diff review. The demo exercises history, search, blame and simulated edits. |
| 2A · Backend foundation | Implemented | Loopback Fastify service, shared Zod contracts, native Git runner, registered repositories and explicitly registered linked worktrees. |
| 2B · Local Changes | Implemented | Live staged, unstaged, untracked and conflicted paths, including partial staging. Snapshot-based comparisons, unified, split and Whole file views, manual refresh and stale comparison recovery. |
| 2C · History and graph | Next | Connect the existing History UI to real Git, starting with the first page of commits and ref labels. |

**Handoff.** The 2A/2B changes are in the working tree at this checkpoint. Check for the server, contracts, startup scripts and live tests before building on them. The last implementation pass passed type checking, production build, 39 Vitest tests and 15 Playwright tests. See [verification commands](README.md#verify) to reproduce the checks.

Live mode currently serves trusted local checkouts on loopback. It has manual Refresh, no authentication, no OS isolation and no automatic updates. Keep it off the LAN until the deployment work below is verified. See [current limitations](README.md#boundaries). Use `?demo=1` for fixture-only workflows. Live views must never silently substitute demo data.

## 2C · Real history and graph

Start with [history traversal](SPEC/history.md), [read contracts](SPEC/read-api.md) and [Git execution](SPEC/git-reads.md). Work through these steps in order.

- [ ] Add typed, paged history reads across `packages/contracts`, `packages/server` and `src/data/live.ts`. Adapt `src/data/model.ts` and `src/data/queries.ts` so the live UI can load pages without a complete in-memory demo index.
- [ ] Resolve HEAD, local branches, remote-tracking refs and tags from local objects. Freeze roots per traversal, preserve full object IDs and ordered parents, and return the first 100 rows in topological order. Cover unborn and detached HEAD.
- [ ] Connect `src/Timeline.tsx` to paged rows. Preserve graph lanes, colors and joins across pages. Keep selection anchored by object ID and offer new history separately when refs move.
- [ ] Show commit details, parent links and changed files. Compare roots against the empty tree. Let the reviewer select a merge parent and load the corresponding historical diff in the existing viewer.
- [ ] Verify with disposable Git repositories and Playwright. Compare one-row and 100-row pages, advance a ref mid-scroll, inspect root and multi-parent commits, and switch checkouts during a slow read. Retest live Local Changes and demo mode.

**Done when** a reviewer can open a real checkout, follow a branch label through a merge, switch parents, inspect the resulting file diff and return to Local Changes without losing position or changing the repository.

## Proposed sequence after 2C

| Phase | Deliverable | Exit check |
| --- | --- | --- |
| 2D · [Automatic refresh](SPEC/live-refresh.md) | Watch working files and Git metadata, coalesce bursts, send SSE invalidations and reconcile after reconnect. | Same-length edits refresh the selected preview. Shared refs update across linked worktrees while indexes remain independent. Selection and scroll survive. |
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
