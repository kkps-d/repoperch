# Development

[Set up the local workspace](local.md) before running the checks.

## Verify

`pnpm check` type-checks the app, server, scripts and tests. `pnpm test` runs Vitest, including Git integration tests that create disposable repositories. `pnpm test:e2e` runs Playwright with a separate local API and UI. Install Playwright Chromium or set `PLAYWRIGHT_CHANNEL=chrome` for an installed Chrome browser.

See the [architecture](../SPEC/frontend.md) for technology choices and provider boundaries.
