import { repository } from './repository.ts'

// The same two 100 × 80 swatches used to check Fork for Windows.
export const red = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAABQCAIAAABga0e4AAAAl0lEQVR4nO3QQQkAMAzAwGqqfwGTNQv7hcFBBISbs6vHJj/4KFiwYOXBggUrDxYsWHmwYMHKgwULVh4sWLDyYMGClQcLFqw8WLBg5cGCBSsPFixYebBgwcqDBQtWHixYsPJgwYKVBwsWrDxYsGDlwYIFKw8WLFh5sGDByoMFC1YeLFiw8mDBgpUHCxasPFiwYOXBggUr7wKXk6Edso0/BgAAAABJRU5ErkJggg==',
  'base64',
)
export const blue = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAABQCAIAAABga0e4AAAAl0lEQVR4nO3QUQkAIBTAwJfEdMY2jBX8G8LBAoybtY8em/zgo2DBgpUHCxasPFiwYOXBggUrDxYsWHmwYMHKgwULVh4sWLDyYMGClQcLFqw8WLBg5cGCBSsPFixYebBgwcqDBQtWHixYsPJgwYKVBwsWrDxYsGDlwYIFKw8WLFh5sGDByoMFC1YeLFiw8mDBgpUHCxasvAs6/bv3Kr/toQAAAABJRU5ErkJggg==',
  'base64',
)

export function reviewFixture() {
  const repo = repository('review')
  repo.write('partial.txt', 'initial\n')
  repo.write('colors.png', red)
  repo.git('add', '.')
  repo.git('commit', '-m', 'First version', '--date=2024-01-01T12:00:00Z')
  repo.write('later.txt', 'second revision\n')
  repo.git('add', '.')
  repo.git(
    'commit',
    '-m',
    'Second version',
    '--author=Robin <robin@example.invalid>',
    '--date=2024-02-15T15:00:00Z',
  )
  repo.write('partial.txt', 'Index text\n')
  repo.write('staged.txt', 'staged only\n')
  repo.git('add', '.')
  repo.write('partial.txt', 'Working text\n')
  repo.write('untracked.txt', 'untracked\n')
  repo.write('colors.png', blue)
  return repo
}
