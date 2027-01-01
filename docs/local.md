# Local setup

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

Next, [review a checkout](review.md) or [compare clones](review.md#compare-clones).
