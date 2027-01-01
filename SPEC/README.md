# RepoPerch specification

See the [roadmap](../ROADMAP.md) for implementation status and the next milestone. P0, P1 and P2 indicate release priority. Phase numbers describe the order of implementation.

RepoPerch lets you review Git checkouts on several headless computers from one browser. A Node.js service reads each host's local Git state. The browser and service share TypeScript contracts.

**First release — read-only review.** Find an agent's checkout, watch edits arrive, inspect the index alongside the working tree and trace changes through history. Git operations that modify a checkout, contact a remote or run project tools belong to later releases. Workspace preferences live outside repositories.

## Running the current milestone

See the [frontend architecture and technology choices](frontend.md) for the implementation boundary. Start with the [UI specification](ui/README.md) and [mock walkthroughs](ui/mock-data.md). The [setup guide](../docs/local.md) covers the loopback service and registered checkouts. Local Changes, All Commits, historical comparisons and automatic refresh use the live service. The demo still includes simulated P1 screens. The [gateway and agent guide](../docs/deployment.md) covers authenticated multi-host review. Physical LAN and platform checks remain open.

See the [backend organization and migration plan](backend-refactor.md) for source boundaries and validation.

## Implementation order

The [Phase 3 LAN design](lan.md) covers authentication, pairing and dynamic repository discovery. [Comparing clones](clone-comparison.md) covers grouping, branch relationships, pending edits and opening exclusive commits on their original hosts.

| Priority | Deliverable | Definition of done |
| --- | --- | --- |
| P0 | [Workspace](workspace.md), [read API](read-api.md), [Git reads](git-reads.md) | Connect to authorized hosts, distinguish clones and linked checkouts, restore tabs and browse local state without side effects. |
| P0 | [Change review and diffs](diffs.md), [live refresh](live-refresh.md) | See both sides of a partially staged file and inspect agent edits without losing the review position. |
| P0 | [History and graph](history.md) | Page through merges, inspect a commit, choose its parent and read changed files. |
| P1 | [Reference and file navigation](history.md#reference-and-file-navigation) | Browse refs, stashes and linked worktrees, search, compare, inspect trees, history and blame. |
| P2 | Additional read views | [Commit to working copy and repository statistics](ui/fork-review.md), plus image comparisons. Reflog browsing is deferred. |

Run the [read-only acceptance checks](acceptance.md) before shipping P0. P1 and P2 features may ship independently when the host advertises support.

## Reference and future work

The [Fork reference](reference/overview.md) records Windows observations, experiments and documentation. It supplies workflow context. The P0 documents above define the current release.

Future work covers [write interactions](future/interactions.md), [Git execution](future/execution.md), [mutation API](future/service.md) and [workflow acceptance tests](future/acceptance.md). These features require a separately enabled write service.
