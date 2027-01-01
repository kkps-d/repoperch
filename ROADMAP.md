# RepoPerch roadmap

**4E, 4F and 4H implemented. 4G deferred. 3F platform and LAN verification remains open.**

RepoPerch lets one person review work by coding agents across headless computers from a browser on their LAN. The first release is read-only. A typical review starts with an agent's checkout, follows edits as they arrive, then traces a changed line back through Git history.

[Visual roadmap](roadmap.html) · [Run locally](docs/local.md) · [Requirements](SPEC/README.md) · [Release checks](SPEC/acceptance.md)

## Where to resume

**Repository tabs.** Mouse and touch drag reorder open checkouts with sliding tabs and edge scrolling. The context menu and Alt+Shift+Left/Right provide equivalent commands. Real Git checkouts and demo fixtures share browser-local tab order and preserve the selected checkout.

**Tab verification.** Chrome passed 17 workspace checks covering mouse and touch drag, cancellation, reload, reduced motion and live Git move commands. All 15 workspace unit checks passed. Two Git tests that timed out in the full run passed in isolation. The Windows sandbox blocked the submodule fixture. The production bundle built with the existing size warning. TypeScript passed with a concurrent layout-audit file excluded. Checked the offline roadmap at 390 and 1440 pixels. Next, continue 3F on a second physical device.

**Large histories.** Compared the 86,839-commit Git checkout with Fork on Windows. All Commits now uses Git date order with children before parents. The first 15 rows matched Fork. A slider pans wide graphs while subjects stay visible. Tags start collapsed and the inspector lists every ref. Status and working-tree comparisons honor Git's line-ending policy. RepoPerch now reports the clean checkout correctly after previously showing 292 changes. The demo uses its fixture graph.

**Verification.** TypeScript, 25 Git service tests and 21 Chrome tests passed across runs. The Windows sandbox blocked the submodule fixture, which passed outside it. Verified the live graph at 390 and 1440 pixels, including Reveal HEAD on row 111. Next, continue 3F on a second physical device.

**GitHub builds.** Pull requests and `main` run the build and tests. The [release branch](docs/deployment.md#github-builds-and-releases) adds the real Git Compose check and five agent packages. Version tags must match the release tip. Local YAML and shell checks passed for branch filters, tag matching and prerelease flags. Next, verify a GitHub run on `release` and use its artifacts for the second-device LAN test. The first planned prerelease is `v0.1.0-alpha.1`.

**Commit review.** Single-parent commits show the parent ID once in Commit. Find is available through Quick Launch and Ctrl/Cmd+F, with a mobile shortcut in More. Verified live Git history at 390 and 1440 pixels. TypeScript and 31 Chrome tests passed across live and demo workflows. Next, continue 3F on a second physical device.

**RepoPerch branding.** The workspace, sign-in screen and browser tabs use the chickadee head crop. The installed app uses the full Git merge illustration. Real Git review and demo mode share the new labels. TypeScript, the production build and five targeted Chrome tests passed. Checked the desktop workspace, sign-in and offline roadmap, including the latter two at 390 pixels. Next, continue 3F on a second physical device.

**Frontend organization.** The [app shell and feature folders](SPEC/frontend.md#source-organization) share page types, controls and diff rendering. Real Git reads and the demo provider retain their existing scope. TypeScript, the production build, 80 Vitest tests and 50 Chrome tests passed. The build retains its chunk-size warning. Compared history, Quick Launch and Local Changes with main at 390 and 1440 pixels. Next, continue 3F on a second physical device.

**Author pictures.** More → Gravatar is optional and off by default. Standalone and supported LAN agents return author email hashes for selected Git commits. The browser requests images from Gravatar. Older agents, offline views and the demo use initials. Update the gateway and agents together to enable the lookup on LAN. TypeScript, the production build, 15 history and gateway tests and 36 Chrome tests passed. The Git submodule test needed a rerun outside the Windows sandbox. Verified the inspector and offline roadmap at 390 and 1440 pixels. Chrome used simulated avatar responses. Next, resume 3F on a second physical device.

**Backend organization.** [Refactor A](SPEC/backend-refactor.md) separates Git readers, shared discovery, HTTP routes and agent connections. [Refactor B](SPEC/backend-refactor.md#refactor-b--shared-read-service) routes all 17 standalone and native agent reads through the same real Git service. Agents no longer issue internal HTTP requests. Canceling an agent status read stops the scan when its last consumer leaves. Demo coverage and the wire protocol are unchanged. Next, verify 3F on a second physical device.

**Backend verification.** Refactor A matched a08cc40 on a partially staged checkout with unchanged index bytes, refs and working content. For B, TypeScript, the production build, all 50 Chrome tests, Windows x64 agent startup and checksum verification passed. All 86 Vitest tests passed serially after eight timeouts and one navigator 422 during a concurrent Docker build and test run. A local Docker gateway and two packaged Linux agents passed pairing, discovery, real Git reads, cross-host inspection, saved clone groups after reload and revocation checks. The existing bundle warning remains.

**Merge review.** Commit and Changes now default to All for merges. RepoPerch combines real Git parent comparisons by path and lets reviewers switch the baseline for a shared file. The demo also supports the selector, including three-parent merges. See [commit inspector](SPEC/ui/commit-inspector.md). TypeScript and the production build passed with the existing bundle-size warning. All 49 Chrome tests passed across runs. Two picker tests needed a rerun with temporary repositories inside the workspace. Checked the offline roadmap and merge inspector at 390 and 1440 pixels. The next milestone remains 3F.

**4E, 4F and 4H implemented.** [Review workflows](SPEC/ui/fork-review.md) now use real Git. Right-click one commit to compare with tracked local changes, inspect supported raster diffs or open Repository Statistics from the checkout header. The gateway and native agent need updating together. The demo retains its simulated local comparison. Reflog remains deferred.

**4E, 4F and 4H verification.** All 76 Vitest and 46 Chrome tests passed, including two local agents through the gateway, live edits on a partially staged path, image controls and inclusive date filtering. The four affected Chrome tests passed again after the image layout fix. Checked the offline roadmap at 390 and 1440 pixels. The production build passed with a bundle-size warning. Rebuilt the Windows x64 agent and verified its checksum and startup. No services were installed.

**4D implemented.** Compare two commits or branch tips in one checkout on standalone and compare-capable LAN agents. Swap reverses the direct diff. Merge-base review shows what one side introduced and asks for a choice when several bases qualify. This is separate from comparing clones across machines.

**4D verification.** The production build passed with a bundle-size warning. All 68 Vitest and 42 Chrome tests passed across runs. Three native tests and two browser tests needed isolated reruns after timeouts. Coverage includes two agents through the gateway, selection and reload, reversed renames, paging, shallow history and multiple best bases. The two-agent test now allows 60 seconds for the additional Git reads. Verified the offline roadmap at 390 and 1440 pixels.

**Next step.** Resume 3F by connecting a second physical device to the gateway over HTTPS by IP and checking discovery, comparison and reconnect. Keep writes deferred.

**4B and 4C implemented.** Browse a commit's File Tree, reveal a changed path, inspect an earlier file version and follow line attribution back to its commit. Reads use native Git in standalone mode and on agents advertising file support. The browser restores the selected path through paged directories. Source and blame previews are limited to 1 MiB. The tree identifies symlinks, submodules and LFS pointers without fetching external content.

**4B and 4C verification.** The production build and 65 Vitest tests passed, including two native agents on one machine. All 40 Chrome checks passed across runs. A working-copy diff timed out during overlapping suites and passed in isolation alongside the three new file workflows. Verified rename tracking across a clean merge, pinned attribution after HEAD advances and restoring a nested snapshot after an API restart. Rebuilt the Windows x64 agent, verified its checksum and startup, and checked the production File Tree on loopback. The offline roadmap fits both desktop and mobile widths.

**4A implemented.** The sidebar searches real Git history on standalone and search-capable LAN agents. Enter reveals the first match in the full graph. The Commit tab loads unified patches as they come into view, with a separate button for each path in Changes. The summary lists up to 100 paths. Changed-text searches compare merges to their first parent and use ASCII case folding.

The 4A production build, 62 Vitest tests and 37 Chrome tests passed. Coverage includes two local agents through the gateway, branch scope, shallow boundaries, deep results with UTC timestamps and changing merge parents. The References and Search icons now use the same tab component as the inspector.

| Phase | State | What works |
| --- | --- | --- |
| 1 · Frontend and workflow | Complete through `1481939` | Fork-style workspace, tabs, panes, keyboard navigation, context menus, file icons and diff review. The demo exercises history, search, blame and simulated edits. |
| 2A · Backend foundation | Implemented | Loopback Fastify service, shared Zod contracts, native Git runner, registered repositories and explicitly registered linked worktrees. |
| 2B · Local Changes | Implemented | Live staged, unstaged, untracked and conflicted paths, including partial staging. Snapshot-based comparisons, unified, split and Whole file views, manual refresh and stale comparison recovery. |
| 2C · History and graph | Implemented | Real paged history, branch and tag decorations, parent navigation, commit details, merge files across all parents and historical diffs. |
| 2D · Automatic refresh | Implemented | Active checkout SSE, coalesced filesystem events, linked-worktree invalidation, reconnect, polling fallback and separate prompts for new history. |

**Handoff.** The 2A/2B foundation is committed as `a5e3c9b` and 2C/2D as `31e8f47`. The 2C/2D implementation passed type checking, production build, 47 Vitest tests and 21 Playwright tests in Chrome. Tests use disposable repositories, including linked worktrees, a three-parent merge, a bare SHA-256 repository and a graph spanning multiple pages. See [verification commands](docs/development.md#verify).

**Standalone repository discovery.** Open → Browse folders uses the shared agent discovery code directly on this computer. Inspect, register and forget trusted checkouts and linked worktrees without restarting. The loopback server remembers registrations across launches. Git review remains read-only. The [shared picker](SPEC/ui/workspace.md#file-and-folder-picker) previews repository metadata and linked worktrees in standalone and LAN mode. File and folder selection are tested separately for future callers. The production build, 60 Vitest tests and 32 Chrome tests passed, including a real linked worktree, cross-tab removal and simulated host switching. Verified preview and cancellation on the restarted Windows loopback server. The tab strip plus menu lists recent checkouts and offers folder browsing. Closing the last tab returns to Repositories, which lists registered checkouts when no clones are linked. Docker was stopped, so the Compose checks below predate this change.

Standalone mode serves trusted checkouts on loopback. Keep its unauthenticated ports private. History is capped at 250,000 reachable commits. Deep selections load details by OID while the graph pages toward the row. See [current limitations](docs/review.md#boundaries).

## 2C · Real history and graph checklist

See [history traversal](SPEC/history.md), [read contracts](SPEC/read-api.md) and [Git execution](SPEC/git-reads.md).

**Live sidebar.** New checkouts start in All Commits. The [navigator](SPEC/ui/sidebar.md) reads Git worktrees, branches, remotes, tags, stashes and submodule gitlinks. Click a worktree to reveal its tip, then double-click or use Open for a separate tab. Stash comparisons use a separate traversal. Worktree creation and deletion remain outside read-only review. The production build, 61 Vitest tests and 33 Chrome tests passed, including detached worktrees, two native agents, cross-session handle rejection and submodule path validation. Verified the restarted loopback app and offline roadmap. Next, exercise large groups of linked checkouts on the two physical hosts during 3F.

- [x] Add typed, paged history reads across `packages/contracts`, `packages/server` and `src/data/live.ts`. Adapt `src/data/model.ts` and `src/data/queries.ts` so the live UI can load pages without a complete in-memory demo index.
- [x] Resolve HEAD, local branches, remote-tracking refs and tags from local objects. Freeze roots per traversal, preserve full object IDs and ordered parents, and return the first 100 rows in topological order. Cover unborn and detached HEAD.
- [x] Connect `src/features/history/History.tsx` to paged rows. Preserve graph lanes, colors and joins across pages. Keep selection anchored by object ID and offer new history separately when refs move.
- [x] Show commit details, parent links and changed files. Compare roots against the empty tree. Let the reviewer select a merge parent and load the corresponding historical diff in the existing viewer.
- [x] Verify with disposable Git repositories and Playwright. Compare one-row and 100-row pages, advance a ref mid-scroll, inspect root and multi-parent commits, and switch checkouts during a slow read. Retest live Local Changes and demo mode.

## 2D · Automatic refresh checklist

- [x] Coalesce filesystem events and signal affected checkouts through [SSE](SPEC/read-api.md). Keep index updates local to each worktree and share common ref changes.
- [x] Retry unstable HEAD and index scans, revalidate visible content and preserve selection and scroll during same-length edits.
- [x] Reconcile on focus, reconnect and timer. Test replay, missed edits, delayed responses, host checks and stream cleanup.
- [x] Offer new refs separately and preserve the selected commit when the user accepts the update.

## Phase 3 · Authenticated review

**3A–3E implemented and tested on loopback and a LAN IP on one computer.** The [Docker gateway and native agents](docs/deployment.md) use a single owner, HTTPS by IP, outbound mutual TLS and SQLite. The original local server stays separate. Hosts supports pairing, folder browsing and registration. Local Changes, diffs, history and refresh use real Git. The original service and the gateway both support linked clone comparisons.

**3F in progress.** The production build, 50 Vitest tests and 23 Chrome tests passed. A disposable Compose run paired two packaged Linux x64 agents, opened the workspace in Chrome and verified real status, diff, history, forget, revoke and logout. The Linux fixtures were writable. Their file, index, HEAD and refs stayed unchanged.

The packaged Windows x64 agent paired with a Docker gateway using the same computer’s LAN IP. Chrome displayed a real diff and refreshed after a fixture edit. The gateway and agent recovered both the writable fixture and RepoPerch checkout after separate restarts. The session survived and both indexes, HEAD files and refs stayed unchanged. Chrome used a temporary key pin after API certificate validation. No Windows trust changes, service installation or publication. Windows packaging still warns about an invalidated signature.

**3G implemented.** [Compare clones](SPEC/clone-comparison.md) from the header, the sidebar or the Repositories tab. The production build, 56 Vitest tests and 27 Chrome tests passed, including mobile navigation and same-host branch mappings. The Windows agent package started with the existing signature warning. A two-agent Compose run verified suggested links, group persistence, divergent histories and opening a non-tip commit on its source host. Native Git supplies bounded graphs. The browser can report unknown relationships when an exclusive history exceeds 1,024 commits. No fetches or Git writes.

**Next check.** Verify inbound connectivity and browser CA trust from a second device, then use two physical machines with DNS disabled and a disposable, writable checkout. Verify the CA, sign in by IP, test agent restarts and reconnection, then run the remaining [release checks](SPEC/lan.md#3f--release-checks) including optional service installation, upgrades and performance.

| Phase | Deliverable | Exit check |
| --- | --- | --- |
| 3A · Foundation | Docker Compose gateway, native agent interface, SQLite and stable IDs | Two hosts route independently across restarts. |
| 3B · Owner access | IP-based HTTPS, local setup, username/password and sessions | Sign in from a second device with DNS disabled. Reset the password and invalidate sessions. |
| 3C · Pairing | Versioned outbound WebSocket with mutual TLS, renewal and revocation | Pair using the gateway IP. Reconnect after an agent address change. A revoked agent cannot reconnect. |
| 3D · Discovery and routing | Browse host folders, add and forget checkouts dynamically, route Git reads and SSE | Register a linked worktree without editing config or restarting. Forget it without touching disk. |
| 3E · Workspace | Header Hosts control, Quick Launch and cross-host tabs | One offline host leaves the other usable. Reconnect preserves selection. |
| 3F · [P0 release checks](SPEC/acceptance.md#p0) | Standalone native agents, optional service installation, CI releases and performance | Test signed-in LAN access and P0 scenarios. Verify packages and upgrades on target platforms. |
| 3G · [Compare clones](SPEC/clone-comparison.md) | Suggest associations from remotes, confirm groups and compare named branches | Distinguish equal, ahead, behind, diverged and insufficient history. Report working changes separately. |
| 4A · [Commit search](SPEC/ui/sidebar.md#searching) | Implemented | Search real history by message, ID, author, path or diff. Expand inline changes or jump directly to a file in Changes. |
| 4B · [File history and blame](SPEC/ui/commit-inspector.md#history-and-line-attribution) | Implemented | Follow detected renames and trace a line to its original revision. |
| 4C · [Revision trees](SPEC/ui/commit-inspector.md#revision-tree) | Implemented | Browse files at a selected commit. |
| 4D · [Revision comparisons](SPEC/ui/commit-inspector.md#two-revisions) | Implemented | Select commits or branches, swap endpoints and inspect a merge-base diff. |
| 4E · Compare to Local Changes | Implemented | Compare one selected commit to the current working copy in Changes. |
| 4F · Image comparisons | Implemented | Compare static rasters side by side, with Swipe or with Onion Skin. |
| 4H · Repository Statistics | Implemented | Filter commit activity and contributor totals by date range. |
| 4G · Reflog | Deferred | Revisit if lost-commit review becomes a common workflow. |

**Writes are deferred.** Staging, committing, branch changes, remote operations and running project tools require a separate decision and an explicitly enabled write service. Keep the [interaction design](SPEC/future/interactions.md), [execution rules](SPEC/future/execution.md), [API](SPEC/future/service.md) and [acceptance tests](SPEC/future/acceptance.md) for that work.

## Decisions to preserve

- Follow [Fork's desktop workflows](SPEC/reference/overview.md) for layout, selection, menus and keyboard behavior. Use the [shadcn design system](SPEC/ui/design-system.md) for visuals. Extend the existing frontend as each live capability arrives.
- Keep the [agreed stack](SPEC/frontend.md#technology-decisions) — pnpm workspaces, Node.js, TypeScript, Fastify, native Git via `child_process.spawn`, Zod, React, Vite, TanStack Router, Query and Virtual, Tailwind CSS, shadcn/ui, SSE, Vitest and Playwright.
- Run the native agent under your regular account and register only trusted repositories. The review UI and API provide read-only Git operations on ordinary writable checkouts.
- Scope reads to the registered host, repository and worktree. Keep Git arguments server-controlled. Refresh reads local state only. Preserve explicit unsupported, stale and error states.
- Use disposable Git repositories to verify real behavior and demo fixtures to reproduce UI scenarios. Review changes against both before marking a milestone complete.
