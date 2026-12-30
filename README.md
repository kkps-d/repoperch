# RepoPerch

[Visual roadmap](roadmap.html) · [Detailed progress](ROADMAP.md) · [Specification](SPEC/README.md)

A browser-based Git review workspace. Inspect Local Changes and history on this computer or try the [authenticated Docker gateway and native agents](DEPLOYMENT.md). The gateway defaults to loopback while platform and LAN verification is in progress. The local commands below run a separate, unauthenticated loopback service.

## Run locally

Use Node.js 24.12 or newer with built-in TypeScript support, pnpm 12.31.0 and a recent native Git installation supporting `--no-lazy-fetch`. Tested on Windows with Git 2.56. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite, normally [the workspace on port 5173](http://127.0.0.1:5173/). On first launch, RepoPerch tries to register the current checkout. You can also pass repository directories as separate arguments. Quote names with spaces.

```sh
pnpm dev "../project" "../project-docs"
```

For a built UI served by Fastify, run `pnpm build`, then `pnpm start` with the same optional directories. Open [the built workspace](http://127.0.0.1:4317/). You can add and forget checkouts while the app runs.

### Open a repository on this computer

1. Click **Open** or press **Ctrl K**, then choose **Browse folders**. From an empty workspace, choose **Browse folders** directly.
2. Pick a drive or folder shortcut. In list view, double-click a folder to enter it or click a repository once to preview it. **Inspect this folder** checks the current directory. Search filters the entries loaded so far.
3. Check the path, choose a linked worktree if needed, then select **Add and open**. RepoPerch remembers the checkout on this computer.
4. Use **Local repositories** to reopen a checkout or **Forget** it. Closing a tab leaves the registration in place. Forgetting a checkout removes it from RepoPerch without changing the working files, Git data or other worktrees.

New checkouts start in **All Commits**. Select **Local Changes** to review working files. RepoPerch remembers your choice for each checkout.

When Git reports linked checkouts, **Worktrees** appears above **Branches**. Click a worktree to reveal its tip in the current graph. Double-click it or right-click and choose **Open** to review it in a separate tab. You can also use **Open Worktree** on a branch checked out elsewhere. Opening a worktree registers it locally on its host and leaves Git's branch and files untouched.

Standalone mode uses your account’s local filesystem permissions. Keep the unauthenticated service on loopback. The folder browser can show names and paths anywhere the account can browse on supported local volumes. Register only trusted checkouts. No Docker, agent installation or sign-in is required.

Explicit startup paths add to saved registrations each time you supply them. With no paths, a saved empty list stays empty. Use separate data directories if you run multiple independent instances.

| Setting | Meaning |
| --- | --- |
| `REPOPERCH_REPOSITORIES` | JSON array of directory strings, for example `["../app","../docs"]`. Command-line directories take precedence. |
| `REPOPERCH_LOCAL_DATA` | Standalone registration directory, default `~/.repoperch/local`. Use a private location outside your repositories. |
| `REPOPERCH_PORT` | Browser port, default 5173 for development and 4317 for the built app |
| `REPOPERCH_GIT` | Optional absolute path to the Git executable. Otherwise the service resolves Git on PATH at startup. |

## Review a checkout

1. Use **Open** or **Ctrl K** to switch between registered checkouts. In **Local Changes**, select an entry under Unstaged or Staged to load its comparison. A partially staged path appears on both sides.
2. Open **All Commits** and select a graph row. **Commit** shows metadata, the message and parent links. **Changes** shows file comparisons. On a merge, use **Parent** to change the comparison base.
3. Keep reviewing while another process edits files. The active checkout refreshes automatically. **Show new history** adopts updated refs while keeping the selected commit when possible. **Refresh** rescans local state without fetching from a remote.

The browser uses a server-sent event stream and periodically checks for missed edits. **Polling** means native watching is unavailable. After a disconnect, visible results may be stale until the service reconnects. Switching checkouts starts a subscription for the newly active checkout.

In **All Commits**, select the sidebar magnifier, choose a search mode and press Enter. Commit Message also accepts a commit ID prefix. Search the whole repository or just the current branch. Click a changed path on **Commit** to expand its diff, or use its adjacent icon to open the same file in **Changes**.

Select **File Tree** to browse a commit's snapshot. Right-click a changed file and choose **Show in File Tree** to open its containing folders. Select another commit to see the same path at that revision.

Right-click a tracked file and choose **History…** or **Blame/Timeline…**. Switch between the revision diff, source and attribution. Click a line's attribution to follow its origin, press **Alt+Left** to go back, or choose **Reveal in RepoPerch** to select the commit in the graph. From Local Changes, history starts at committed HEAD. Update both the gateway and native agents to use these reads on the LAN.

To compare revisions in **All Commits**, Ctrl-click (Cmd-click on macOS) a second commit. Use Swap to reverse the diff. Switch to merge-base review to see only changes on the destination side since the branches diverged. Both revisions must belong to one checkout. On the LAN, update the gateway and agent to enable comparisons.

Right-click a commit and select **Compare to Local Changes** to see the cumulative diff against tracked files on disk. This includes staged additions and the final contents of partially staged files. Untracked files remain in **Local Changes**.

For supported images, switch between **Side-by-Side**, **Swipe** and **Onion Skin** in the diff viewer. To see commit activity, click the active repository name in the header, then **Repository Statistics**. Dates use UTC. Update the gateway and native agents together for these features.

For simulated edits and scenario controls, open [demo mode](http://127.0.0.1:5173/?demo=1). Demo fixtures do not access the repositories.

## Compare clones

1. Register both checkouts, then open **Repositories → Link clones**. Confirm a suggested fetch URL match or pick the two repositories manually. Linking changes RepoPerch settings only.
2. Choose a reference host. The matrix compares the selected local branches against that host. Changed-file counts describe each checkout’s actual working tree, even when its selected branch differs from HEAD.
3. Use **Clones** in the header to check the current repository without leaving the diff. Choose **Compare branches** or open **Compare clones** in the sidebar. Pick branches independently, swap sides or select an exclusive commit to inspect it on its own host.
4. To start with the overview, enable **Open Repositories on startup**. Direct checkout links still take priority. Use the demo URL with `?demo=1` for a prelinked atlas pair.

The [comparison rules](SPEC/clone-comparison.md) use local Git data only. The gateway stores owner links in SQLite. Standalone and demo links are separate browser preferences. A disconnected host or insufficient history can leave the relationship unknown.

## Boundaries

- Each host reads its own local objects. Git network operations and Git writes are outside this milestone. The graph uses locally available objects, including remote-tracking refs. It never downloads missing objects.
- History currently supports up to 250,000 reachable commits. The server freezes their order and returns graph pages of 100 rows. Idle traversals expire after five minutes. Refresh history if a comparison has expired.
- Use trusted repositories in both modes. RepoPerch offers read-only review through its UI and API. The local service, native agent and Git run with your account's permissions and support ordinary writable checkouts. Keep the unauthenticated local ports private.
- Register standard repositories, linked worktrees and initialized submodules using the standard .git/modules layout. The service rejects local config includes, clean/process filters, alternate object stores and non-UTF-8 filenames. It skips submodule changes. System and user Git settings are disabled, so ignored paths and line endings may differ from your terminal.
- Static PNG, JPEG, GIF and WebP previews are limited to 2 MiB per side, 4096 pixels per edge and 8,388,608 pixels per image. Other binary files show metadata. The default preview limit is 2 MiB per side and 10,000 lines. **Load Diff** raises these limits to 8 MiB and 40,000 lines. Large or slow comparisons can remain unavailable.
- Snapshot text and blame are limited to 1 MiB per file. Blame requires a UTF-8 path and UTF-8 text. File history follows renames detected by Git. A shallow clone may only contain part of a file's history.

## Verify

`pnpm check` type-checks the app, server, scripts and tests. `pnpm test` runs Vitest, including Git integration tests that create disposable repositories. `pnpm test:e2e` runs Playwright with a separate local API and UI. Install Playwright Chromium or set `PLAYWRIGHT_CHANNEL=chrome` for an installed Chrome browser.

See the [architecture](SPEC/frontend.md) for technology choices and provider boundaries.
