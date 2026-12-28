# Forkette

[Roadmap and current progress](ROADMAP.md) · [Specification](SPEC/README.md)

A browser-based Git review workspace. This milestone reads Local Changes from trusted repositories on the computer running Forkette. The service listens on IPv4 loopback only. It has no sign-in or LAN access yet.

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

Use **Open** or **Ctrl K** to switch between registered checkouts. Select an entry under Unstaged or Staged to load its comparison. Choose **Refresh** after an agent edits the checkout. Refresh does not fetch from a remote. For simulated history, graph, blame and scenario controls, open [demo mode](http://127.0.0.1:5173/?demo=1). Demo fixtures do not access the repositories.

## Boundaries

- The live application supports local inspection only. Commit history, automatic file watching, remote operations and Git writes are outside this milestone.
- Use only trusted checkouts. The API has no write routes and disables optional Git writes, but the process inherits your OS permissions. This is a local development setup, without OS-enforced read-only mounts or a worker sandbox. Do not forward the port or expose it to the network. Use the built app when Vite's development file server is unnecessary.
- Register standard repositories and linked worktrees. The service rejects local config includes, clean/process filters, alternate object stores and non-UTF-8 filenames. It skips submodule changes. System and user Git settings are disabled, so ignored paths and line endings may differ from your terminal.
- Binary files are identified without displaying their contents. The default preview limit is 2 MiB per side and 10,000 lines. **Load Diff** raises these limits to 8 MiB and 40,000 lines. Large or slow comparisons can remain unavailable.

## Verify

`pnpm check` type-checks the app, server, scripts and tests. `pnpm test` runs Vitest, including Git integration tests that create disposable repositories. `pnpm test:e2e` runs Playwright with a separate local API and UI. Install Playwright Chromium or set `PLAYWRIGHT_CHANNEL=chrome` for an installed Chrome browser.

See the [architecture](SPEC/frontend.md) for technology choices and provider boundaries.
