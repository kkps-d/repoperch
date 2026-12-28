# Write-enabled service

[Specification index](../README.md)

Use typed requests with a finite set of operations. The following TypeScript sketch defines the boundary for a partial staging request and the operation tracker. Other mutations use the same target and request envelope with operation-specific inputs.

```ts
type Target = {
  hostId: string;
  repositoryId: string;
  worktreeId: string;
};

type StageSelection = {
  requestId: string;
  target: Target;
  action: "stage" | "unstage";
  snapshotId: string;
  diffId: string;
  selectedLineIds: string[];
};

type ReviewedAction = {
  requestId: string;
  target: Target;
  previewId: string;
  action: "commit" | "push" | "reset" | "discard";
};

type RetryPush = {
  requestId: string;
  target: Target;
  publicationId: string;
  action: "retryPush";
};

type OperationEvent = {
  requestId: string;
  target: Target;
  sequence: number;
  state: "queued" | "running" | "needsInput" | "reconciling"
    | "succeeded" | "failed" | "cancelled";
  step: string;
  message: string;
  snapshotId?: string;
};
```

A preview ID refers to an immutable server-side record scoped to actor, action and target. Validate authorization again at execution. Return 409 for stale state with a refreshed comparison, 422 for invalid selections and 403 for denied access. Return 202 and an operation ID for accepted work. Reusing a request ID with the same payload returns the existing operation. A deliberate retry uses a new request ID linked to the original publication. Persist step results before emitting completion. On disconnect resume by operation ID and last event sequence.

| Interface | Contract |
| --- | --- |
| Inventory | List permitted hosts, repositories, worktrees, capabilities and availability. Register, initialize or clone only under permitted roots. |
| Snapshot, graph and search | Return state, refs, paged history, scoped search and cursor information. Limit expensive searches and support cancellation. |
| Tree, content and diff | Resolve explicit revisions or reviewed local versions. Return typed entries, binary metadata or bounded text and selectable diff lines. |
| Mutation | Validate authorization and target, deduplicate request IDs, check expected state, run the action and refresh the affected snapshots. Reject reuse of a request ID with different inputs. |
| Event stream | Publish progress, state invalidation and operation results with monotonically increasing sequence numbers per stream. Resume after interruption or obtain a new snapshot if the gap is unavailable. |

Queue writes by common Git directory so linked worktrees cannot issue competing service mutations. Keep queues independent across hosts and repositories. Revalidate the target after queueing. If an external process holds a Git lock, report the busy state and allow a fresh attempt. Never remove a lock automatically. Keep the operation journal across restarts and reconcile uncertain outcomes before offering a retry. A lost HTTP response must not trigger a duplicate commit or push.

Run Git with argument arrays and controlled environment, using explicit path boundaries. Resolve revisions and paths against the permitted repository. Use Git's own locking and object format. Stream large results with bounded buffers. Cancellation can leave a partial operation, so refresh before reporting its final state. Disable interactive terminal prompts and return actionable authentication or signing errors.
