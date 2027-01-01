# Read API v1

[Specification index](README.md)

All endpoints use authenticated GET requests under `/api/v1`. Authorize before resolving object IDs, cursors or file handles. Route host requests through the same origin. A target prefix **T** expands to `/hosts/{host}/repositories/{repo}/worktrees/{worktree}`. Bare repositories use a reserved history-only target returned by inventory. Every target response carries its target identity and generation. Dates use ISO 8601 UTC. OIDs are full hexadecimal strings in the repository's object format.

## Implemented local subset

`GET T/navigator` reads the registered checkout's local branches, remote names and tracking refs, tags, stash identities, worktrees and indexed submodule gitlinks. Use the same endpoint through the gateway. Only eligible directories carry a host- and session-scoped handle for the existing registration flow. Recheck directory identity and Git configuration when opening. No remote URLs or commands are accepted. Missing or unsupported locations remain unavailable.

`GET T/history?stash=<oid>` verifies membership in the current stash list before including the selected stash as an extra traversal root. Use the returned generation for first-parent changes and diffs. Use only the cursor on subsequent pages. Default history excludes stash-only commits.

Directory entries can include UTC `modifiedAt` and regular files can include `size` in bytes. A file's opaque selection ID is only a client-side selection key. It grants no access to file contents and cannot be used in place of a directory handle. Repository inspection can include `branch` and `remote` (a configured name, never a URL). Older hosts may omit this metadata.

The standalone service supports folder discovery, dynamic registration, inventory, status, changes, history, clone comparisons, commit details, parent comparisons, diffs and events on IPv4 loopback. Use the same origin and send the X-RepoPerch header with value 1. The service checks the Host and Origin headers. These checks do not authenticate a user. Keep the service private until the deployment requirements in [Git reads](git-reads.md) and [workspace](workspace.md) are met.

The standalone host is `local`. Under `/api/v1/hosts/local`, use `GET /locations` and the same typed `POST /browse`, `POST /inspect`, `POST /register` and `POST /forget` contracts as the [gateway](lan.md#3d--runtime-discovery-and-routing). Perform discovery with opaque, expiring folder handles. The server rechecks the directory identity and volume before trusting a selection. Registration and forgetting update RepoPerch state only. No endpoint accepts Git commands or writes to the checkout.

Register explicit startup paths and allow changes through the folder browser. IDs derive from canonical Git directories and can change when a checkout moves. Status creates a frozen change list for that target. Page through that list with its snapshot ID. Working comparison handles are valid only within the issuing target and snapshot. The service rescans before and after reading endpoints and returns 409 on detected changes. Status uses metadata including size, identity, modification and change timestamps. Revalidate visible working content even when the snapshot is unchanged. Materialized working endpoints include a content digest in their version.

History pages carry a separate generation derived from checkout identity, HEAD, tracking state, refs and shallow boundaries. Pass that generation on commit and commit-change requests to inspect the frozen graph. A historical comparison handle binds the target, traversal, commit, parent and path. A new refs probe can run alongside an older traversal. On expiry, reload the first page and locate the selected full OID again. The current service keeps up to 12 traversals, each with five minutes of idle time and up to 250,000 commit IDs. Only page metadata and graph rows go to the browser.

Subscribe to T/events with the same API header. The stream emits a `watch` frame containing `live` or `polling`, followed by `invalidation` frames. Resume with Last-Event-ID while the monitor is retained. The last subscriber leaving closes the monitor. A later connection receives a fresh epoch and resync. See [live refresh](live-refresh.md) and the [review guide](../docs/review.md#boundaries) for limits.

## P0 endpoints

| Path | Input | Response data |
| --- | --- | --- |
| /hosts | None | Host[] with last contact time and capabilities |
| /hosts/{host}/repositories | Optional cursor, limit | Page of Checkout records, one per permitted target |
| T/status | Optional If-None-Match | Status including counts and snapshot ID. Return 304 only for an unchanged authorized representation. |
| T/changes | snapshot, side, optional filter and cursor | Page of Change records. Side is staged, unstaged or conflict. |
| T/history | Optional cursor and limit | Page of GraphRow records. First response binds the roots and ref generation. |
| T/avatars | History generation and comma-separated oids, up to 40 | Map of reachable commit IDs to Gravatar SHA-256 hashes. Omit missing emails. Requires the avatars capability. |
| T/compare-working | generation, from, optional cursor and limit | Commit to tracked working copy. Returns from, snapshot, items and nextCursor. |
| T/statistics | Optional start and end dates in YYYY-MM-DD | Full date bounds, shallow flag, total, contributors and monthly, weekday and hourly counts. |
| T/compare | generation, from, to, mode, optional auto, base, limit and cursor | Ordered endpoints, merge bases, status and page of Change records. |
| T/search | History generation, mode, scope, query, optional cursor and limit | Matching commits with up to ten paths each, nextCursor, scanned and total. |
| T/tree | generation, oid, optional pathId, cursor and limit | One directory of TreeEntry records at a pinned revision. Omit pathId for the root. |
| T/blob | generation, oid, pathId | RevisionBlob with object ID, mode, size when known, content classification and optional text. |
| T/file-history | generation, oid, pathId, optional cursor and limit | FileRevision records, nextCursor and incomplete flag. |
| T/blame | generation, oid, pathId, optional cursor and limit | BlameLine records and nextCursor, in current file line order. |
| T/commits/{oid} | Reachable commit ID | CommitDetail with ordered parents, decorations and message |
| T/commits/{oid}/changes | Optional one-based parent number and cursor | Page of Change records for this parent. Omit parent for a root. |
| T/diff | comparisonId, optional context, whitespace and size | Diff with versioned endpoints. Context is 0–100 lines, whitespace is exact or ignore, size is normal or expanded. |
| T/events | Optional Last-Event-ID header | Server-sent stream of Invalidation records scoped to this target |

Every JSON success uses `{ data, observedAt, target?, generation? }`. Collection cursors are opaque, bound to principal, target, sort, filter and snapshot. Limit defaults to 100 and accepts 1–250. A null nextCursor marks the last page. A repeat cursor returns the same page until expiry. Comparison handles bind authorized paths, side and endpoint versions. Recheck changed local inputs before returning a diff. Do not silently substitute a newer version.

## Shared TypeScript model

```ts
type Target = { host: string; repo: string; worktree: string };
type Page<T> = { items: T[]; nextCursor: string | null };
type Host = {
  id: string;
  name: string;
  online: boolean;
  lastContact: string | null;
  capabilities: string[];
};
type Checkout = {
  target: Target;
  name: string;
  displayPath: string;
  bare: boolean;
  objectFormat: "sha1" | "sha256";
};
type Head =
  | { kind: "unborn"; branch: string }
  | { kind: "branch"; branch: string; oid: string }
  | { kind: "detached"; oid: string };
type Status = {
  snapshot: string;
  head: Head;
  upstream: { ref: string; ahead: number | null; behind: number | null;
              state: "available" | "missing" | "unknown" } | null;
  counts: { distinct: number; staged: number; unstaged: number; conflicts: number };
  operation: string | null;
};
type Change = {
  pathId: string;
  displayPath: string;
  previousPath?: string;
  kind: "add" | "modify" | "delete" | "rename" | "copy" | "type" | "conflict" | "untracked";
  oldMode: string | null;
  newMode: string | null;
  comparisonId: string;
  conflictPairs?: { left: string; right: string; comparisonId: string }[];
};
type Commit = {
  oid: string;
  parents: string[];
  subject: string;
  author: string;
  authoredAt: string;
  refs: string[];
};
type GraphRow = Commit & {
  lane: number;
  edges: { from: number; to: number; color: number; boundary?: boolean }[];
};
type CommitDetail = Commit & {
  message: string;
  committer: string;
  committedAt: string;
  authorOffsetMinutes: number;
  committerOffsetMinutes: number;
};
type DiffLine = {
  kind: "context" | "add" | "delete";
  oldLine: number | null;
  newLine: number | null;
  text: string;
  ending: "lf" | "crlf" | "none";
};
type Endpoint = { label: string; version: string; bytes: number | null };
type Raster = { mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp"; base64: string; width: number; height: number };
type Diff = {
  comparisonId: string;
  left: Endpoint | null;
  right: Endpoint | null;
  images?: { left: Raster | null; right: Raster | null };
  kind: "text" | "image" | "binary" | "large" | "symlink" | "submodule" | "lfs" | "mode";
  truncated: boolean;
  before: string | null;
  after: string | null;
  hunks: { oldStart: number; newStart: number; lines: DiffLine[] }[];
};
type Invalidation = {
  target: Target;
  epoch: string;
  sequence: number;
  areas: ("status" | "refs" | "paths" | "operation" | "resync")[];
  pathIds?: string[];
};
```

For conflicts include available input labels and a comparison handle per input pair on the Change record. A missing side is null. A path ID encodes an opaque, stable lookup for the checkout and raw filename. Escape control characters in display names. Never parse a display label back into a path.

## Refresh and errors

The stream sends an initial resync, then invalidations with event IDs formed from epoch and sequence. Send heartbeat comments every 15 seconds. Retain the last 256 events per active target. Resume from a matching retained ID or send resync. The client refetches affected resources according to [live refresh](live-refresh.md). Mark content responses private and prevent persistent intermediary caching.

Return `{ error: { code, message, retryable, requestId } }`. Avoid leaking host paths and raw command arguments.

| HTTP | Example code | Client action |
| --- | --- | --- |
| 400 | INVALID_QUERY | Correct a malformed parameter. |
| 401 / 403 | AUTH_REQUIRED / FORBIDDEN | Clear unauthorized data and reauthenticate if appropriate. |
| 404 | TARGET_MISSING / REVISION_MISSING | Return to inventory or refresh history. |
| 405 | READ_ONLY | Reject mutation methods before invoking Git. |
| 409 | SNAPSHOT_CHANGED / BUSY | Refresh the affected list or retry the unstable read with backoff. |
| 410 | CURSOR_EXPIRED | Restart from a fresh snapshot, preserving the selected ID. |
| 422 | OBJECT_UNAVAILABLE / UNSUPPORTED | Explain a missing local object, unsupported conversion or bare checkout limitation. |
| 503 / 504 | HOST_OFFLINE / READ_TIMEOUT | Keep the last view visibly stale and offer Retry. |

## Revision comparisons

Require the host's `compare` capability. Resolve both full OIDs in the same authorized history generation. Use `mode=direct` for endpoint trees. With `auto=1` put a known ancestor first, then use commit time and full ID for independent tips. Omit auto for an explicit order, including Swap. The response reports the resolved from and to. Direct mode leaves base null.

For `mode=merge-base`, use `git merge-base --all` and validate candidates against the traversal. Return `multiple` and all best bases until the user supplies a candidate as base. Distinguish `none` from `shallow` when missing ancestry could affect the result. Only `ready` has reviewable files. Compare the effective left tree with to using the existing raw change reader. Paginate with the same request and opaque cursor, at most 100 paths per page. Read patches with the issued comparison IDs through T/diff. The gateway forwards only to the target agent. Older agents keep existing reads.

## Working-copy comparisons and statistics

Require the matching agent capability for each route. For `compare-working`, pin the selected full OID to the authorized traversal and exclude bare repositories. Compare the commit with current tracked content using Git's raw and numstat output. Resolve submodule pointers from the index. Do not descend into submodule checkouts. A page carries the history generation and a separate working snapshot. Bind pagination to that snapshot. Recheck it around each diff read and return the snapshot as the diff generation. Reload the comparison when the snapshot expires.

For `statistics`, traverse the All Commits roots once per request, excluding stash-only history. Group by exact author name and email, with inclusive UTC author dates. Preserve overall bounds while filtering. Report shallow history and reject invalid ranges. Limit input to 250,000 commits and 32 MiB of Git output, with an 8 MiB response budget for the aggregate. See [review behavior](ui/fork-review.md).

## Commit search

Require the search capability. Send the selected history generation, `mode=message|author|path|diff`, `scope=repository|branch` and a single-line literal query of 1–256 characters. Reject NUL. The page limit is 1–100. Reuse the same target, generation, criteria and limit with each opaque cursor. An expired or mismatched cursor requires a fresh search. Keep query text out of logs and browser navigation history.

Scanned and total count commits examined and available in scope. An empty page can still have a next cursor. Only a null cursor establishes completion. Abort superseded requests through to the Git process and retain a visible retry path for failed scans. The incomplete flag means the batch skipped unavailable parent comparisons. Accumulate that warning across pages. Report the count as a lower bound until the last page. A native agent advertises support with `X-RepoPerch-Search: 1` at connection time. Older agents retain their other read capabilities.

## Revision files

An agent advertises `X-RepoPerch-Files: 1` on its outbound connection. The gateway exposes the `files` capability for that host and checks support again when routing a request. Standalone exposes the same four reads. A host without this capability keeps the existing Commit and Changes views.

- Pin all four requests to the authorized checkout's history generation and a full reachable commit ID. Never accept a raw filesystem path, tree expression or blob ID as a substitute. Bind cursors to the same read, path and revision. Reject expired handles and cross-target pins.
- A tree entry names its kind, mode, object ID, display path, opaque path ID and ordered ancestor directory IDs. Use the IDs to reveal a selection through lazily loaded pages. Only a user-selected file should trigger a content read.
- A file revision gives the path and path ID at that point in history, author, date, subject and change kind. When available, include the parent ID, previous path and comparison details so the ordinary diff reader can show the change.
- Each attributed line includes the displayed and original line numbers, original revision and path ID, readable path, author, date, subject, text and boundary flag. Keep unknown ancestry explicit. Preserve text as data, including lines containing markup.
- A blob may be text, binary, large, a symlink, a submodule or an LFS pointer. Read only objects already present locally. Never execute content, follow a link into the working tree, initialize a submodule or download missing data.

## Further reads

Compare accepts two authorized revisions and an explicit endpoint or merge-base mode. Reuse Change and Diff for the result.
