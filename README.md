<p align="center">
  <img src="public/repoperch-192.png" width="96" alt="">
</p>

<h1 align="center">RepoPerch</h1>

<p align="center">
  <strong>Review your coding agents’ Git changes from one browser.</strong>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/review.md">Review guide</a> ·
  <a href="docs/deployment.md">LAN setup</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="ROADMAP.md">Roadmap</a>
</p>

![RepoPerch demo showing the commit graph and a side-by-side diff of a change to the pagination limit](docs/images/workspace.png)

RepoPerch gives you a read-only view of Git checkouts on your computer and across your LAN. Open an agent’s worktree while it’s still editing, see what it staged, and trace a changed line back to the commit that introduced it.

- **Watch edits arrive.** Local Changes refreshes automatically and shows staged and unstaged edits separately, even within the same file.
- **Follow the history.** Search commits by message, author, path or changed text. Browse a revision’s file tree and follow blame through renames.
- **Compare versions.** Pick two commits, switch merge parents or compare a commit with the working tree. For images, drag a slider across the two versions.
- **Compare machines.** Link clones to see where branches diverged and open a commit on the host that has it.

## Quick start

Clone this repo and open a terminal in its root. You’ll need Node.js 24.12 or newer, pnpm 12.31.0 and [Git with support for `--no-lazy-fetch`](docs/local.md#run-locally).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite, usually [127.0.0.1:5173](http://127.0.0.1:5173/). On first launch, RepoPerch tries to register its own checkout. To review another project, choose **Open → Browse folders**.

To explore the workspace with sample data, add `?demo=1` to the URL or [open the demo on port 5173](http://127.0.0.1:5173/?demo=1).

**Keep the local service on loopback.** It runs with your account’s filesystem permissions and has no sign-in. Register only trusted repositories.

## Across machines

For a LAN trial, run the [Docker gateway and native agents](docs/deployment.md). Sign in over HTTPS and pair each machine from **Hosts**. The gateway defaults to loopback while [physical LAN and platform testing](SPEC/lan.md#3f--release-checks) continues.
