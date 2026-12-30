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
6. Extract @repoperch/discovery for locations, browsing, scoped handles, inspection, private state and serialized registration changes. Inject a narrow repository interface. Discovery depends on contracts and platform libraries. The server never imports the agent. Update workspace manifests, Docker build inputs and native packaging.
7. Split standalone HTTP setup, validation, middleware, routes, repository registration, snapshots and pagination. Keep the existing Fastify injection path for agent reads, including its validation and abort propagation.
8. Group gateway HTTP routes by sessions, pairing, hosts, discovery, clone groups, reads and events. Keep authentication and storage separate from agent connections and pending work. Separate native connection lifecycle, renewal, request handling, subscriptions and discovery dispatch. Preserve one owner for each connection, timer and cancellation map.
9. Group tests by subsystem with shared disposable repository fixtures. Verify TypeScript, production assets, real Git, two agents through the gateway, browser workflows, packaging and Docker where available. Record limitations in the roadmap.

### Where to make changes after A

| Concern | Entry points and ownership |
| --- | --- |
| API data and protocol validation | [Contract exports](../packages/contracts/index.ts) expose the public schemas. Inside this package import directly from common, checkout, history, comparison, discovery or protocol. |
| Local and remote folder browsing | [Discovery](../packages/discovery/registrations.ts) owns saved registrations and serializes updates. [RepositoryAccess](../packages/discovery/types.ts) supplies inspection, worktree enumeration and registration callbacks. |
| Standalone API | [Server composition](../packages/server/index.ts) wires HTTP routes to per-instance [repositories](../packages/server/service/repositories.ts), [snapshots](../packages/server/service/snapshots.ts) and [pagination](../packages/server/service/pagination.ts). |
| Native Git | [Runner](../packages/server/git/runner.ts) bounds subprocesses. [History](../packages/server/history/reader.ts) owns one cache per reader. [Revision files](../packages/server/files/reader.ts) reuse that reader. [Events](../packages/server/events/index.ts) coordinate watcher lifetimes and replay. |
| Gateway | [Gateway startup](../packages/gateway/index.ts) combines the store, HTTPS routes and agent listener. [Active work](../packages/gateway/http/work.ts) tracks session cancellation. [Agent channels](../packages/gateway/agents/channel.ts) own pending requests and subscriptions. |
| Native agent | [Agent startup](../packages/agent/index.ts) manages reconnects. [Connection](../packages/agent/connection/connect.ts) owns the socket, heartbeat and renewal. [Dispatch](../packages/agent/service.ts) selects discovery or Git reads. |

The [boundary test](../tests/architecture/backend.test.ts) checks package imports including dynamic imports. The [read regression test](../tests/server/agent-reads.test.ts) exercises the same real checkout through HTTP and the native agent reader. The [handle test](../tests/discovery/handles.test.ts) covers expiration and scope isolation.

## Refactor B — shared read service

The [read registry](../packages/contracts/reads.ts) maps every read resource to its path and response schema. Standalone and gateway routes use the same paths. The gateway validates replies against the registry. Browser code continues to import the root contracts entry.

The [HTTP routes](../packages/server/http/reads.ts) and [agent adapter](../packages/server/agent.ts) call the same [read service](../packages/server/service/reads.ts) for all 17 resources. Both adapters pass a validated target, query, optional commit ID, caller scope and cancellation signal. The agent parses query strings with Fastify's parser so duplicate keys and encoded filters retain their HTTP semantics. The internal HTTP injection path and its asynchronous request context have been removed.

| Service module | Operations |
| --- | --- |
| [Changes](../packages/server/service/changes.ts) | Status, changes and diff |
| [History](../packages/server/service/history.ts) | History, commit detail, commit changes, search, avatars and statistics |
| [Comparison](../packages/server/service/compare.ts) | Revision comparison and comparison with tracked working files |
| [Files](../packages/server/service/files.ts) | Tree, blob, file history and blame |
| [Hosts](../packages/server/service/hosts.ts) | Clone observations and caller-scoped navigator links |

The service owns query validation, checkout authorization, generation checks and response envelopes. Both adapters use the same [error mapping](../packages/server/service/response.ts). Discovery and event subscriptions keep their own lifecycles. The network API and storage formats are unchanged.

**Cancellation.** A pre-aborted agent status read returned 200 on a08cc40 and A. It now returns a retryable 409 BUSY before scanning. [Regression tests](../tests/server/agent-reads.test.ts) also check that canceling the last consumer aborts the running scan and that another consumer can finish a shared scan.

**Adding a read.** Add its resource name to the protocol, its path and response schema to the registry, and its operation to the relevant service module. TypeScript checks that the dispatch table covers every resource. Compare successful HTTP and agent responses on the same Git fixture and include invalid input and cancellation cases.

## Acceptance and rollback

- Run pnpm check, pnpm build, pnpm test and pnpm test:e2e. Compare results with the base checkout. Use disposable repositories for index, refs, worktrees, submodules, history, search, comparison, images, statistics and event replay.
- Check saved registrations after restart, path scope, cancellation, session revocation, agent reconnect and two-host isolation. Verify dependency direction and internal contract imports automatically.
- Package and smoke-test the native agent, verify its checksum and build the gateway image when a Docker daemon is available. Physical LAN checks remain in [3F](lan.md).
- Keep changes reviewable with Conventional Commits. Revert a failing extraction before proceeding with a behavior change. No database or registration migration is required.
