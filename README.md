# Forkette

[Visual roadmap](roadmap.html) · [Detailed progress](ROADMAP.md) · [Specification](SPEC/README.md)

A browser-based Git review workspace. Inspect Local Changes and history on this computer or try the [authenticated Docker gateway and native agents](DEPLOYMENT.md). The gateway defaults to loopback while platform and LAN verification is in progress. The local commands below run a separate, unauthenticated loopback service.

## Run locally

Use Node.js 24.12 or newer with built-in TypeScript support, pnpm 12.31.0 and a recent native Git installation supporting `--no-lazy-fetch`. Tested on Windows with Git 2.56. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite, normally [the workspace on port 5173](http://127.0.0.1:5173/). With no arguments, Forkette opens its own checkout. To review other repositories, pass their directories as separate arguments. Quote names with spaces.

```sh
pnpm dev "../project" "../project-docs"
```

For a built UI served by Fastify, run `pnpm build`, then `pnpm start` with the same optional directories. Open [the built workspace](http://127.0.0.1:4317/). Restart the service to change the registered list. A directory inside a checkout resolves to the checkout root. Register linked worktrees separately.

| Setting | Meaning |
| --- | --- |
| `FORKETTE_REPOSITORIES` | JSON array of directory strings, for example `["../app","../docs"]`. Command-line directories take precedence. |
| `FORKETTE_PORT` | Browser port, default 5173 for development and 4317 for the built app |
| `FORKETTE_GIT` | Optional absolute path to the Git executable. Otherwise the service resolves Git on PATH at startup. |

## Review a checkout

1. Use **Open** or **Ctrl K** to switch between registered checkouts. In **Local Changes**, select an entry under Unstaged or Staged to load its comparison. A partially staged path appears on both sides.
2. Open **All Commits** and select a graph row. **Commit** shows metadata, the message and parent links. **Changes** shows file comparisons. On a merge, use **Parent** to change the comparison base.
3. Keep reviewing while another process edits files. The active checkout refreshes automatically. **Show new history** adopts updated refs while keeping the selected commit when possible. **Refresh** rescans local state without fetching from a remote.

The browser uses a server-sent event stream and periodically checks for missed edits. **Polling** means native watching is unavailable. After a disconnect, visible results may be stale until the service reconnects. Switching checkouts starts a subscription for the newly active checkout.

For simulated search, blame, file history and scenario controls, open [demo mode](http://127.0.0.1:5173/?demo=1). Demo fixtures do not access the repositories.

## Boundaries

- Each host reads its own local objects. Git network operations and Git writes are outside this milestone. The graph uses locally available objects, including remote-tracking refs. It never downloads missing objects.
- History currently supports up to 250,000 reachable commits. The server freezes their order and returns graph pages of 100 rows. Idle traversals expire after five minutes. Refresh history if a comparison has expired.
- In local mode, use only trusted checkouts. The API has no write routes and disables optional Git writes, but the process inherits your OS permissions. This is a local development setup, without OS-enforced read-only mounts or a worker sandbox. Do not forward the port or expose it to the network. Use the built app when Vite's development file server is unnecessary.
- Register standard repositories and linked worktrees. The service rejects local config includes, clean/process filters, alternate object stores and non-UTF-8 filenames. It skips submodule changes. System and user Git settings are disabled, so ignored paths and line endings may differ from your terminal.
- Binary files are identified without displaying their contents. The default preview limit is 2 MiB per side and 10,000 lines. **Load Diff** raises these limits to 8 MiB and 40,000 lines. Large or slow comparisons can remain unavailable.

## Verify

`pnpm check` type-checks the app, server, scripts and tests. `pnpm test` runs Vitest, including Git integration tests that create disposable repositories. `pnpm test:e2e` runs Playwright with a separate local API and UI. Install Playwright Chromium or set `PLAYWRIGHT_CHANNEL=chrome` for an installed Chrome browser.

See the [architecture](SPEC/frontend.md) for technology choices and provider boundaries.
