# Mock data and prototype review

[UI specification](README.md)

Use a deterministic in-memory implementation of the [read API](../read-api.md). The same components consume asynchronous fixture and host responses. Inject a clock, controllable delays, cancellation, ordered events and failures. Keep fixture controls in a development-only scenario picker. Reset restores the specified data, preferences and clock. Use invented repository names, paths, authors and file contents.

## Fixture catalogue

| Target | Initial condition | Purpose |
| --- | --- | --- |
| forge / atlas / main | Three paths, two staged entries and two unstaged entries. HEAD at merge M. | Opening screen for review and live updates |
| studio / atlas / main | Clean checkout at A, identical display name and path suffix | Host isolation and delayed responses |
| forge / atlas / docs | Linked checkout on docs with a conflicted rebase and a missing input | Shared refs, independent status and conflict inspection |
| forge / archive | 100,000 commits, multiple roots, tags and octopus merges | Paging, search and rendering |
| studio / scratch | Unborn main, one untracked file | Empty history |
| studio / release | Detached HEAD, missing tracking data and an unavailable blob | Exceptional states |
| forge / mirror | Bare repository | History-only navigation |

Treat the linked docs scenario as a separate fixture state with its own additional ref. Use a fixed seed and generated full OIDs. The aliases M, A, B and R identify revisions only in this document. M has ordered parents A and B, both descending directly from R. Put main and origin/main on M, topic on B and v1 on R. Make A older than B. Give each parent a unique changed file plus a shared path. Include an unchanged file in all trees. Serve the same topology with page sizes one, two and 100.

For the primary working copy, HEAD contains `limit = 5`, the index contains `limit = 10` and the working file contains `limit = 12` in src/options.ts. Stage a new docs/usage.md and add an untracked notes.txt. The staged count is two, unstaged count two and distinct count three. Include additional historical samples for CRLF, no final newline, a rename, spaces and Unicode, binary changes, a long minified line and mode-only changes.

## Review walkthroughs

1. **Compare.** Open forge / atlas, choose All Commits, select M and inspect both parents. Extend to A. Expect Changes with A → M. Swap and verify signs reverse. Select M alone, collapse details and reopen Commit. Verify the original height and highlighted row.
2. **Watch an agent.** Open the staged options file. Advance the fixture clock to emit an edit from 12 to 14. The staged diff stays 5 → 10. Select Unstaged to see 10 → 14. Emit a second event moving 14 into the index. The selected path follows to Staged and the distinct count remains three.
3. **Race two tabs.** Delay a forge preview by two seconds and switch to studio. Resolve the old request. Only studio data can appear. Return to forge and verify the selected side and scroll position.
4. **Exercise navigation.** Use only the keyboard to open a repository, filter refs, inspect a parent, open File Tree, invoke blame, follow a revision and return. Check focus restoration. Repeat the same journey by pointer.
5. **Stress the graph.** Scroll across a page boundary while new commits arrive. Compare lane joins with an uninterrupted run. Expire the cursor and recover around the selected ID. Verify bounded rows and a stable viewport.
6. **Lose connectivity.** Disconnect studio, keep forge usable and reconnect with a sequence gap. Require full refresh. Simulate access revocation and verify cached code disappears.
7. **Check layouts.** Repeat the first two tasks at 1440 × 900, 1024 × 768 and 390 × 844, and at 200% zoom. Check for clipped controls, obscured focus, orphaned menu surfaces and unintended page scrolling.

## Adapter boundaries

P0 fixtures return the existing status, changes, graph, commit, diff and invalidation types. Use an optional read interface for P1 views. It must support listing typed refs and targets, comparing an ordered pair, listing a tree by revision and directory, reading a file by revision and path, and paging search, history and blame. Keep endpoint choices inside the adapter. Disable P1 controls when support is absent. Simulated agent writes happen in the scenario driver only.

A UI pass succeeds when each walkthrough works without invoking Git or contacting a real host. Record the scenario, viewport, focused control and failed transition for every discrepancy. The [service checks](../acceptance.md) remain a separate release gate.

## Repeatable review checks

- In View → Mock scenarios, choose Simulate live agent edits. The foreground forge/atlas working copy changes every five seconds. Hide the tab to pause polling. Returning to it catches up once. Click the live timestamp to pause. Verify a folded folder, the active side and scroll position survive the edit. The staged side remains unchanged. Reset scenarios stops the timer.
- Use the unstaged options file to compare separated hunks. Ignore whitespace removes the indentation-only change. Ctrl+Down and Ctrl+Up navigate hunks. Find with / and use Enter and Shift+Enter for matches. In split view both columns share a scroll viewport.
- In forge/archive, navigate Home and End in 100,000 commits. The generated graph repeats a 20-row branch pattern and terminates at two roots. Filter 5,001 snapshot files for component-4999.ts, select it and clear the filter. The file must remain in view. Search all revisions by path and reveal the oldest result.
