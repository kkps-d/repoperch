# Phase 3 · One gateway on the LAN

[Roadmap](../ROADMAP.md) · [Workspace](workspace.md) · [Git worker rules](git-reads.md)

The [deployment guide](../docs/deployment.md) covers the current implementation. 3A–3E have been exercised on loopback and on one computer using its LAN IP. The 3F checks below remain release criteria. The deployment assumes one owner, a trusted gateway and several headless machines on the same LAN. No directory service, public internet, local DNS or port forwarding is required.

## 3A · Process boundaries

Ship the gateway as a single Linux container with a Compose example. Bundle the React production build, Fastify and SQLite. Persist the database, signing material and certificates under `/data` on a named volume. Bind the browser and enrollment endpoint on 4317 and the mutually authenticated agent channel on 4318 to an explicit host IP. Default Compose publishing to loopback. Run unprivileged, without the Docker socket, host repository mounts or host networking. Provide a health check and a backup and upgrade procedure.

Install agents directly on Windows, Linux and macOS, including the gateway machine if its files should be available. Run the native agent in the foreground under the owner's usual account with the host's Git. Target a standalone executable and optional service installation for each supported OS. Publish versioned artifacts with checksums and Linux images for amd64 and arm64 via CI. Version the gateway-agent protocol independently and reject incompatible peers with a clear error.

| Mode | Responsibility |
| --- | --- |
| `pnpm start` | Serve the UI and unauthenticated loopback API directly. Keep the local development workflow. |
| `pnpm gateway start` | Serve the built UI, sessions, host registry, discovery, routing and browser event streams. |
| `pnpm agent run` | Connect outbound to the gateway. Browse local directories, discover checkouts and execute typed Git reads. |

Use the same TypeScript and Zod interface for local and remote agents. Extract inventory, discovery, status, changes, diff, history, commit and subscriptions from the loopback server. Replace the hardcoded host ID `local` with a persisted agent ID before combining inventories. Resolve identity from the authenticated connection. Reject requests and replies naming another host.

Use Node SQLite with direct SQL, Fastify, ws, Node TLS and Argon2id. Configure the gateway through environment variables and Compose. Keep identities, settings, sessions, pairings, registrations and workspace preferences outside repositories. Store agent private keys locally with restricted access. Keep Git content transient.

## 3B · IP address and owner login

1. On the gateway, select a LAN interface and port, for example `https://192.168.1.50:4317`. Recommend a DHCP reservation. Bind only the configured interface. Print the URL and certificate fingerprint locally.
2. Issue a server certificate with that exact address in an IP subject alternative name. Use an existing trusted issuer or a private RepoPerch CA. Transfer the public CA certificate to each client through a trusted channel and verify its fingerprint before installing trust. Keep the signing key private. Never train users to bypass browser warnings. [RFC 9525](https://www.rfc-editor.org/rfc/rfc9525.html#section-6.4)
3. When the gateway IP changes, update the configured endpoint, reissue the server certificate, reconnect agents using the new address and sign in at the new origin. Preserve host IDs and registrations. Agent address changes need no configuration.
4. Create the single owner through an interactive local CLI prompt. No default password, public registration, passkeys or email recovery. Use a unique salt and Argon2id with versioned parameters meeting [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Rate-limit login attempts and return a uniform failure. Local CLI password reset revokes all sessions.
5. Issue an opaque random session ID after login. Store its digest, owner ID, creation, expiry and revocation times in SQLite. Set a host-only `__Host-repoperch` cookie with Secure, HttpOnly, SameSite=Strict and Path=/. Rotate on authentication. Enforce idle and absolute expiry. Background events and polling must not extend idle time. [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
6. Validate configured authority and browser origin, require CSRF protection on state changes and authorize all reads and subscriptions. On logout, expiry or revocation cancel requests, close streams and clear cached content across tabs. Separate temporary network loss from revocation.

Use a stable user ID from day one. Scope sessions, saved workspace, host grants and clone groups to it. Resolve the actor from the session and use a single authorization function. The owner has all paired hosts. Defer invitations, roles, organizations and user management.

## 3C · Pairing

**Hosts → Add host** shows the gateway IP, trusted issuer fingerprint and a short-lived, single-use pairing code. On the node run `repoperch-agent pair --gateway https://192.168.1.50:4317`. Prompt for the fingerprint and code outside shell history. Verify the server certificate against the pinned issuer and IP before sending the code. Consume the code atomically and bind a locally generated key to a new host ID. Log enrollment without secrets.

Use a separate agent listener with mutual TLS for persistent outbound WebSockets. Browsers connect only to the UI listener. Agents need no inbound LAN port. Renew certificates before expiry, reject unknown or revoked devices, replace obsolete connections and reconnect with backoff. Revocation closes the channel, stops outstanding reads, removes subscriptions and purges that host's cached content. A compromised gateway can see the readable inventory and Git content of every paired host. Treat gateway access as administrative access.

## 3D · Runtime discovery and routing

The owner can browse the node's local filesystem through the gateway without first configuring repository paths or allowed project folders. The agent account's OS permissions define the available scope. Show drives or filesystem roots, breadcrumbs, parent navigation, hidden entries on request, folder and file names, access errors, pagination and Git candidates. Load one directory at a time. Do not recursively scan the machine on startup.

| Gateway operation | Agent or gateway behavior |
| --- | --- |
| List locations and directory entries | Agent returns display names, types and opaque, expiring handles scoped to the host and session. Exclude network volumes and special devices by default. |
| Inspect selected folder | Revalidate the directory identity and permissions. Resolve Git root, common directory, worktree, bare status and linked checkouts. Show the actual target before adding it. |
| Add and open | Register the selected trusted checkout, including writable working trees. Persist the canonical identity, deduplicate concurrent requests and refresh inventory. Linked worktrees share the repository ID and keep distinct checkout IDs. |
| Forget | Remove the registration, stop watchers and close related tabs. Never delete local files. Reopening an inaccessible or replaced directory requires fresh discovery. |

Handle permission changes, expired handles, renamed directories, symlinks and junctions explicitly. Recheck resolved destinations before use. Do not implicitly traverse links to network shares. The browser can inspect names and metadata to find repositories. Arbitrary file downloads, shell execution and filesystem writes are outside this phase. Registration updates RepoPerch state only. The [Git worker restrictions](git-reads.md) apply to each registered target.

Keep authenticated Git GET routes stable. Separate account, pairing and inventory changes into CSRF-protected management endpoints. Validate the user, host, repository and checkout before routing. Use request IDs, deadlines, cancellation, bounded queues and response limits. Forward target-specific invalidations to the existing browser SSE stream. Resync on reconnect or sequence gaps. A slow or disconnected node must not block another node.

## 3E · Header and workspace

Use the existing **Hosts** header control for connected and offline nodes, last contact, repository counts, pairing, browsing, renaming and revocation. **Hosts → machine → Browse folders → Add and open** starts review in a new tab. Quick Launch searches registered checkouts across hosts and offers Browse folders. Include host and distinguishing path when names collide. Preserve each tab's branch, selected commit, file and scroll position. Keep disconnected results visibly stale until refreshed.

## 3F · Release checks

The Compose smoke test uses two writable Linux fixtures sharing a loopback network. It exercises the packaged CLI and production UI. The Windows x64 binary passed pairing, discovery, Git reads, live refresh and restart checks against Docker on the same computer’s LAN IP. CI targets Linux x64/arm64, Windows x64 and macOS Intel/Apple silicon. Verify foreground operation, restart, upgrade and rollback on each target before advertising support. Check optional service installation and removal separately. Run the read checks on a writable checkout and verify that review leaves its files and Git state intact.

Test on two machines with DNS disabled. Verify first login by IP, untrusted certificate rejection, password reset during an active stream, pairing replay rejection, certificate renewal, host revocation and restart persistence. Exercise an agent address change, two identical clone names, permission denial, a replaced folder, linked worktrees, offline recovery and forgetting a dirty checkout. Confirm no changes to Git or working files. Complete the [P0 checks](acceptance.md#p0) before normal LAN deployment.
