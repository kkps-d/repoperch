# Trying RepoPerch across machines

Phase 3 is in testing. Start with disposable, trusted checkouts. The [release checklist](../SPEC/lan.md#3f--release-checks) still needs physical LAN and platform tests. The original `pnpm start` and `pnpm dev` commands serve an unauthenticated local workspace. Keep those ports private.

## 1. Start one gateway

From the project root with Docker Desktop or Docker Engine and Compose, run the following for a loopback trial. For a controlled LAN trial, first set `REPOPERCH_IP=192.168.1.50` in the project’s ignored `.env`, substituting the gateway’s actual reserved IPv4 address. Restrict inbound TCP 4317 to browsers and enrolling agents, and 4318 to agents on your LAN. No local DNS or router port forwarding is needed.

```sh
docker compose up -d --build
docker compose ps
docker compose exec gateway node packages/gateway/cli.ts owner-init
docker compose exec gateway node packages/gateway/cli.ts ca-info
docker compose cp gateway:/data/tls/ca.crt ./repoperch-ca.crt
```

Choose one username and a unique password of 12–1024 characters. Keep credentials out of shell arguments. The named data volume holds the owner, sessions, registrations and private signing material. The gateway needs no repository mounts. Run an agent on the gateway computer too if you want to browse its files.

Transfer only the public certificate to each browser device through a trusted channel. Compare the certificate’s SHA-256 fingerprint with the gateway console output, for example using `openssl x509 -in repoperch-ca.crt -noout -fingerprint -sha256`. Trust the verified CA in a dedicated browser profile where available. A trusted CA can sign other certificates, so protect its private key and remove trust after testing. Stop if the browser reports a certificate error.

Open the exact HTTPS address printed by `ca-info` and sign in. The default is `https://127.0.0.1:4317`. Other machines must use the configured LAN IP.

## 2. Prepare each agent

Run the agent in a terminal under your usual account. Install native Git on PATH and check `git --no-lazy-fetch --version`. Use only repositories you trust, including their Git configuration. You can review the same writable checkout that your coding tools use.

**The owner can browse names and metadata throughout the agent account’s accessible filesystem.** Registered repositories expose Git content and local changes. RepoPerch offers read-only review through its UI and API. The agent and Git inherit your account's filesystem permissions.

Build on the target platform using the [project prerequisites](local.md#run-locally) and `pnpm package:agent`. Use the executable under `release/` by its full path or place it on PATH as `repoperch-agent` (`.exe` on Windows). These development builds have no verified publisher signature. Windows packaging reported an invalidated signature. For foreground source testing, use `pnpm agent` in place of `repoperch-agent`.

In **Hosts → Add host**, compare the issuer fingerprint with the gateway console and copy the displayed command. For example, on the agent machine run

```sh
repoperch-agent pair --gateway https://192.168.1.50:4317 --name workstation
repoperch-agent run
```

Enter the fingerprint and single-use code when prompted. Pair once per machine. The agent initiates outbound connections. Keep the terminal open during review. Stop the agent with Ctrl+C and restart it with `repoperch-agent run` using the same state. Keep `~/.repoperch/agent` private, or pass the same `--state DIR` on every command using a dedicated empty directory for initial pairing. Never share an identity between computers.

## 3. Review a checkout

Open **Hosts**, select a connected machine, choose **Browse folders**, inspect a checkout and choose **Add and open**. Register linked worktrees separately. Quick Launch finds registered checkouts across machines. Check the machine name and path when names coincide. **Forget** removes a registration without deleting files. **Revoke host** disconnects that agent and invalidates its access. To compare machines, use [Repositories → Link clones](review.md#compare-clones). Upgrade the gateway and both agents for this feature. Earlier agents can continue serving their original reads. Gateway startup migrates the SQLite schema from version 1 to 2. Back up the data volume before upgrading. Git writes and fetching remain deferred.

## 4. Optional service trial

After foreground testing, stop the agent and run `repoperch-agent service install` from a stable packaged executable location. Test in a disposable environment first. Installers have yet to pass full platform acceptance.

- Linux installs a systemd user service called `repoperch-agent.service`. Check `systemctl --user status repoperch-agent.service`. Verify user service availability after logout and reboot, including lingering where appropriate.
- macOS installs a per-user LaunchAgent named `dev.repoperch.agent`. It requires a signed-in graphical session.
- Windows requires elevation for installation. The installer copies the paired state into `%ProgramFiles%\RepoPerchAgent\state` and uses the virtual account `NT SERVICE\RepoPerchAgent`. Check permissions as that identity. Protect the original pairing files and keep the original agent stopped. Subsequent service operations must use the service’s current state.

## Recovery and upgrades

- **Lost password** — Run `docker compose exec gateway node packages/gateway/cli.ts password-reset` locally. This revokes sessions and pending pairing codes. Revoke a compromised host separately.
- **Changed gateway IP** — Update `REPOPERCH_IP`, run `docker compose up -d` and check `ca-info` again. Verify the same issuer and the new address. Stop each agent, run `repoperch-agent relocate --gateway https://NEW_IP:4317` against its current state and restart it. Sign in at the new origin. Changes to an agent’s own IP need no relocation.
- **Backup** — Stop the gateway with `docker compose stop gateway`. Snapshot the entire Compose data volume including SQLite sidecars and TLS files, preserving ownership and permissions. Encrypt backups. Back up each stopped agent’s state separately. Restart with `docker compose start gateway`. Avoid `docker compose down -v` on a persistent deployment.
- **Upgrade or restore** — Record the old version and configuration. Back up first, rebuild with `docker compose up -d --build`, then check health, fingerprint, login, reconnect and a real diff. For rollback, stop the gateway, restore the matching full volume snapshot and previous version, then restart. A restored snapshot may revive old sessions and host authorizations. Reset the password and review revocations before reopening access.

## Reproduce the container check

Use free loopback ports 4317 and 4318, installed project dependencies, Playwright Chromium or `PLAYWRIGHT_CHANNEL=chrome`, and Compose supporting `!reset`. Keep the default loopback settings for this check.

```sh
docker compose -f compose.yaml -f deploy/verify.yaml build gateway first
node scripts/verify-compose.mjs
```

The test creates a temporary Compose project with two packaged Linux agents and writable Git fixtures, then removes its containers and volume. It uses browser trust scoped to the test process.

## GitHub builds and releases

The [test workflow](../.github/workflows/ci.yml) runs the production build, Vitest and Playwright on pull requests and pushes to `main`. The [release workflow](../.github/workflows/release.yml) repeats those checks on `release`, runs the two-agent Compose test and builds five native agents with SHA-256 checksums.

1. Choose a tested commit on `main` and push it to `release` with `git push origin <commit>:refs/heads/release`. This creates the branch on the first push. Use a regular fast-forward push for subsequent builds.
2. Check the [Actions run](https://github.com/kkps-d/repoperch/actions) and download the agent artifacts for testing. A branch push stops after packaging.
3. To publish the first alpha, tag the exact commit at the tip of `release` and push the tag separately. Use the commit ID from the successful Actions run.

```sh
git tag -a v0.1.0-alpha.1 <commit> -m "RepoPerch 0.1.0 alpha 1"
git push origin refs/tags/v0.1.0-alpha.1
```

The tag run rebuilds and retests before publishing the gateway image to GHCR and the agents to GitHub Releases. The tag sets the distribution version. GitHub marks the alpha as a prerelease and keeps it out of Latest.

For the next alpha, advance `release` to the next tested commit and use `v0.1.0-alpha.2`. Keep incrementing the alpha number for each preview. Use `v0.1.0` for the stable release after the [release checks](../SPEC/lan.md#3f--release-checks) pass.
