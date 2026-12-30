# Backend organization and migration

[Specification index](README.md) · [Read API](read-api.md) · [Git execution](git-reads.md) · [LAN design](lan.md)

## Goals and constraints

Keep standalone and LAN review on the same native Git implementation. Keep Fastify, Zod, the current wire protocol and deployment model. The gateway authenticates and forwards requests. Only standalone and the native agent read checkouts. Preserve read-only behavior, scope checks, deadlines, cancellation, response envelopes, opaque handles and cache invalidation. Do not change storage formats or enable writes.

At main commit a08cc40, server/history.ts spans 1,149 lines, server/index.ts 754 and gateway/index.ts 705. The server imports discovery from the agent, which imports the server to run reads. Several Git readers import low-level parsing from history. Contracts import their own public entry point. These dependencies make unrelated changes harder to isolate.

## Refactor A — source organization

Complete each step with the relevant existing tests. Keep public entry points stable and group files by responsibility. A small, cohesive implementation can stay in one file.

1. Capture the baseline and add regression checks for package boundaries, discovery and real Git reads.
2. Make contracts/index.ts a public export surface. Move common, checkout, comparison, session, discovery and protocol schemas to their owners. Import specific modules internally to avoid cycles.
3. Separate server/git execution, repository inspection, refs, metadata and raw change parsing. Keep a single ReadError identity across discovery, server and agent.
4. Split server/history into traversal, graph geometry, commits, search, comparison and cache ownership. Preserve frozen generations, bounded caches and eviction of handles on forget.
5. Group changes, images, revision files, file history, blame and live event handling by domain. Keep shared reader state scoped to the service instance.
6. Extract @forkette/discovery for locations, browsing, scoped handles, inspection, private state and serialized registration changes. Inject a narrow repository interface. Discovery depends on contracts and platform libraries. The server never imports the agent. Update workspace manifests, Docker build inputs and native packaging.
7. Split standalone HTTP setup, validation, middleware, routes, repository registration, snapshots and pagination. Keep the existing Fastify injection path for agent reads, including its validation and abort propagation.
8. Group gateway HTTP routes by sessions, pairing, hosts, discovery, clone groups, reads and events. Keep authentication and storage separate from agent connections and pending work. Separate native connection lifecycle, renewal, request handling, subscriptions and discovery dispatch. Preserve one owner for each connection, timer and cancellation map.
9. Group tests by subsystem with shared disposable repository fixtures. Verify TypeScript, production assets, real Git, two agents through the gateway, browser workflows, packaging and Docker where available. Record limitations in the roadmap.

## Refactor B — service architecture, deferred

Start only after A is validated. Introduce transport-independent read operations accepting a validated target, input, scope and AbortSignal. Both Fastify and agent dispatch should call the same operation. Keep checkout authorization, error translation, generation checks and resource bounds identical. Centralize resource names, paths and response schemas in a typed registry with a server-only export when appropriate.

First compare HTTP and agent responses for each resource using the same fixtures. Include malformed input, stale handles, missing targets, cancellation and session expiry. Migrate one resource family at a time, retaining the injection path until parity is established. Then retire internal HTTP injection and consolidate request lifecycle handling. Do not change the network API as part of this migration.

## Acceptance and rollback

- Run pnpm check, pnpm build, pnpm test and pnpm test:e2e. Compare results with the base checkout. Use disposable repositories for index, refs, worktrees, submodules, history, search, comparison, images, statistics and event replay.
- Check saved registrations after restart, path scope, cancellation, session revocation, agent reconnect and two-host isolation. Verify dependency direction and internal contract imports automatically.
- Package and smoke-test the native agent, verify its checksum and build the gateway image when a Docker daemon is available. Physical LAN checks remain in [3F](lan.md).
- Keep changes reviewable with Conventional Commits. Revert a failing extraction before proceeding with a behavior change. No database or registration migration is required.
