# Frontend architecture

[Specification index](README.md) · [Read API](read-api.md) · [Mock walkthroughs](ui/mock-data.md)

## Technology decisions

| Layer | Technology | Current scope |
| --- | --- | --- |
| Monorepo | pnpm workspaces | Vite app at the root and shared TypeScript contracts in `packages/contracts` |
| Backend | Node.js, TypeScript, Fastify | Planned read service |
| Git integration | Native Git CLI through `child_process.spawn` | Service only, planned |
| Frontend | React, Vite, TanStack Router | Checkout links, browser history and workspace |
| Data fetching | TanStack Query | Cached and cancellable provider reads |
| Styling | Tailwind CSS, shadcn/ui | Shared components, Radix UI interactions, Lucide icons and [semantic tokens](ui/design-system.md). Tailwind preflight is omitted to preserve desktop sizing. |
| Virtualization | TanStack Virtual | Large file lists. The graph uses a fixed-height window. |
| Live updates | Server-Sent Events | Planned invalidations. Development scenarios currently simulate changes. |
| Validation | Zod | Shared target, checkout route and saved workspace |
| Testing | Vitest, Playwright | Provider and workspace tests plus browser workflows |

## Data boundary

The application entry point passes one provider into `mount`, which owns a router and QueryClient for that session. The current entry point uses the mock provider in all builds. Scenario controls are visible in development only. A future authenticated session must get its own client and user-scoped persistence namespace.

The UI consumes `src/data/model.ts`. Inventory supplies checkout metadata and an in-memory history index. Synchronous graph geometry and revision summaries are pure lookups. Working files, search, inspection and file history are asynchronous and receive an AbortSignal. Fixture-specific ordering, generated file trees, comparisons and line ownership stay behind the mock provider. Keep imports of raw fixture data outside React views.

These are UI models. Do not send the fixture history or full trees to the browser as an inventory payload. When connecting the service, introduce paged history reads and lazy diff content following the read API. Map generation-local handles to full OIDs. Use the server's snapshot ID for working comparisons in place of the current query update time.

## Navigation and state

A link such as `/?host=forge&repo=atlas&worktree=docs` identifies a checkout. Back and Forward follow checkout changes. Missing or stale targets fall back to the saved workspace, and an unavailable target opens the picker. Only a target returned by inventory can be opened.

React owns panel state, keyboard focus, selections and layout. The saved workspace uses host, repository and worktree IDs, with history generation attached to each page. Restore only valid handles, drop missing tabs and reject invalid layout data. A generation change resets that checkout's page. Read valid v1 mock layouts once and save in v2 format. No Git content or query results go into local storage.

TanStack Query owns read results. Keys include target identity, generation and operation inputs. A different key cannot display the previous checkout's results. Manual refresh invalidates active reads for that checkout. A failed background read retains the last successful result with an error and Retry. First-load failures offer Retry without reporting a clean tree or empty search. Search and other inactive data expire after 10 and 60 seconds respectively. Simulated edits invalidate only the working files.

## Verification

Run `pnpm install` at the workspace root. Use `pnpm dev` for the loopback-only development server, `pnpm check` for TypeScript, `pnpm test` for Vitest and `pnpm build` for production assets. Run `pnpm test:e2e` with Playwright Chromium installed, or set `PLAYWRIGHT_CHANNEL=chrome` to use installed Chrome. The browser suite creates and closes a separate local Vite server. Failure tests replace the entry point with an instrumented provider, leaving production components unchanged.
