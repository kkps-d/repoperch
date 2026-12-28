# Frontend architecture

[Specification index](README.md) · [Read API](read-api.md) · [Mock walkthroughs](ui/mock-data.md)

## Technology decisions

| Layer | Technology | Current scope |
| --- | --- | --- |
| Monorepo | pnpm workspaces | Vite app at the root and shared TypeScript contracts in `packages/contracts` |
| Backend | Node.js, TypeScript, Fastify | Loopback-only read API and event streams in `packages/server` |
| Git integration | Native Git CLI through `child_process.spawn` | Status, worktrees, refs, history, trees and tracked blobs |
| Frontend | React, Vite, TanStack Router | Checkout links, browser history and workspace |
| Data fetching | TanStack Query | Cached and cancellable provider reads |
| Styling | Tailwind CSS, shadcn/ui | Shared components, Radix UI interactions, Lucide icons and [semantic tokens](ui/design-system.md). Tailwind preflight is omitted to preserve desktop sizing. |
| Virtualization | TanStack Virtual | Large file lists. The graph uses a fixed-height window. |
| Live updates | Server-Sent Events | Active checkout invalidations, reconnect and periodic reconciliation |
| Validation | Zod | Shared API and event schemas, checkout route and saved workspace |
| Testing | Vitest, Playwright | Provider and workspace tests plus browser workflows |

## Data boundary

The application entry point passes one provider into `mount`, which owns a router and QueryClient for that session. Both builds use the local API by default. Add ?demo=1 to load the mock provider with a separate workspace and no API requests. Scenario controls are visible in development only. A future authenticated session must get its own client and user-scoped persistence namespace.

The UI consumes `src/data/model.ts`. Live inventory supplies checkout metadata. Only the demo provider supplies an in-memory history index. Synchronous graph geometry and revision summaries are pure lookups. Working files, search, inspection and file history are asynchronous and receive an AbortSignal. Fixture-specific ordering, generated file trees, comparisons and line ownership stay behind the mock provider. Keep imports of raw fixture data outside React views.

Live status reads supply a snapshot ID. Paginate the change lists for nonempty sides of that snapshot, then fetch a diff only for the selected comparison. Each response must match the checkout and snapshot. Retry an expired comparison by fetching a new snapshot and matching the selected path ID and side. The API returns bounded before and after strings for Whole file alongside positioned hunks for normal display. The demo provider computes changes in memory.

Live history uses an infinite query over frozen graph pages. `src/History.tsx` windows the loaded rows, tracks selection by full OID and probes the latest generation separately. `src/Review.tsx` keys the changed files by generation, commit and parent. Historical and working comparisons share the diff viewer.

`src/data/events.ts` consumes SSE through fetch so it can send the local API header and resume cursor. One subscription follows the selected checkout. Inactive workspace tabs poll status every 60 seconds for dirty indicators and reconcile on selection. The hidden browser document uses a slower timer. The demo never opens a stream.

## Navigation and state

A link such as `/?demo=1&host=forge&repo=atlas&worktree=docs` identifies a checkout. Back and Forward follow checkout changes. Missing or stale targets fall back to the saved workspace, and an unavailable target opens the picker. Only a target returned by inventory can be opened.

React owns panel state, keyboard focus, selections and layout. The saved workspace uses host, repository and worktree IDs, with history generation attached to each page. Restore only valid handles, drop missing tabs and reject invalid layout data. A generation change resets that checkout's page. Read valid v1 mock layouts once and save in v2 format. No Git content or query results go into local storage.

TanStack Query owns read results. Keys include target identity, generation and operation inputs. A different key cannot display the previous checkout's results. Manual refresh invalidates active reads for that checkout. A failed background read retains the last successful result with an error and Retry. First-load failures offer Retry without reporting a clean tree or empty search. Search and other inactive data expire after 10 and 60 seconds respectively. Simulated edits invalidate only the working files.

## Verification

Run `pnpm install` at the workspace root. Use `pnpm dev` for the loopback-only development server, `pnpm check` for TypeScript, `pnpm test` for Vitest and `pnpm build` for production assets. Run `pnpm test:e2e` with Playwright Chromium installed, or set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. The browser suite creates and closes a separate local Vite server. Failure tests replace the entry point with an instrumented provider, leaving production components unchanged.
