# Change review and diffs

[Specification index](README.md)

## File selection

Show Unstaged and Staged lists beside a shared preview. A partially staged path appears in both and counts once in the sidebar. Maintain selection by checkout, raw path identity and side. On initial entry restore the last valid selection or choose the first unstaged path, then the first staged path. On removal select the next surviving neighbor or follow the path to its other side. A clean checkout and a filter with zero matches have separate messages.

| Selection | Left side | Right side |
| --- | --- | --- |
| Unstaged tracked file | Index entry | Working content |
| Staged path | HEAD tree or empty tree | Index entry |
| Untracked file | Empty | Working content |
| Committed path | Chosen parent or empty tree | Selected revision |
| Conflict | User-selected base, ours or theirs | Another available stage or working content |

Keep the revision and path above the diff. Always show the active side, including in a narrow layout. Display renames with both names and mode-only changes with their old and new modes. A conflict can lack one or more stages. Label missing inputs and show the Git operation without offering resolution in P0.

## Text rendering

1. Request a structured diff from the [read API](read-api.md). Default to three context lines, exact whitespace and unified view. Exclude external diff tools and text conversion. Parse hunk headers including omitted counts, empty ranges and end-of-file markers. Preserve tabs, trailing spaces, CRLF information and missing terminal newlines. Show decoding problems explicitly.
2. Unified rows have old and new line numbers. Context increments both counters, a deletion increments only old and an addition increments only new. A missing-newline marker belongs to the previous line and advances neither counter.
3. In split view align context exactly. Within each contiguous change block, pair similar removed and added lines in order using a bounded sequence alignment. Show unmatched lines opposite a blank cell. For blocks above 200 lines or 40,000 candidate pairs fall back to ordinal pairing. Never manufacture line numbers for padding.
4. Highlight changed tokens within paired lines using a bounded word and punctuation diff. Skip token comparison for lines above 4 KiB. Apply syntax highlighting in a worker after first paint. Render repository content as escaped text. Unsupported languages fall back to plain text.
5. Synchronize vertical scrolling by logical row. When wrapping, measure both cells and use the taller height. Preserve the first visible file line on layout changes. Next and Previous navigate hunk starts. Search indicates the number of loaded matches and whether additional content is omitted.
6. Whitespace filtering changes only the preview. When it hides all differences display **Only whitespace changes** and an action to restore the exact view. Keep the path in the change list. Provide visible plus and minus markers alongside color.

## Cost and exceptional content

Start with a 2 MiB input limit per side and 10,000 rendered lines per preview. Return bounded metadata before decoding larger blobs. Explicit expansion can request up to 8 MiB and 40,000 lines. Beyond that show an omission notice and a bounded range where supported. Keep the request cancellable and virtualize rows. The server must bound subprocess output before buffering it.

For binary content show sizes and change type. A submodule displays two commit IDs. A symlink displays link text. A Git LFS pointer displays object identity and declared size. Preview static PNG, JPEG, GIF and WebP regular files with validated dimensions. Limit each side to 2 MiB, 4096 pixels per edge and 8,388,608 pixels in total. Keep unsupported binaries in the metadata view. Never embed SVG or load external image sources. If browser decoding fails, report the unavailable preview. Never fetch missing content during review. A file rewritten during a read must be retried or labeled unstable. A failed preview must not leave another path's content under the new header.

[Git diff formats and controls](https://git-scm.com/docs/git-diff)
