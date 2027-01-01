import { CircleCheck } from 'lucide-react'
import { EmptyState } from '@/components/ReadState'
import { Button } from '@/components/ui/button'
import type { Change } from '@/data/model'
import { Diff } from '@/features/diff/Diff'
import { RemoteDiff } from '@/features/diff/RemoteDiff'
import { FileList } from './FileList'
import type { ReviewProps } from './types'

const endpoints: Record<string, string> = {
  Staged: 'HEAD → Index',
  Unstaged: 'Index → Working tree',
  Conflicts: 'Ours → Working tree',
}

export function Review(
  props: ReviewProps & {
    files: Record<string, Change[]>
    snapshot?: string
    history: () => void
  },
) {
  const { files, state, update, history } = props
  const fileId = (file: Change) => file.remote?.pathId ?? file.path
  const selected = (file: Change) => fileId(file) === state.file
  const side = files[state.side]?.some(selected)
    ? state.side
    : (Object.keys(files).find((name) => files[name].some(selected)) ??
      Object.keys(files).find((name) => files[name].length) ??
      '')
  const chosen = files[side]?.find(selected) ?? files[side]?.[0]
  if (!chosen)
    return (
      <EmptyState
        icon={CircleCheck}
        actions={!props.target.live && <Button onClick={history}>All Commits</Button>}
      >
        Working tree clean
      </EmptyState>
    )
  return (
    <FileList
      root={props.target.path}
      sections={files}
      chosen={chosen}
      review
      choose={(file, side) => update({ file: fileId(file), side })}
      preview={props.preview}
      show={() => props.setPreview(true)}
    >
      {(chosen, side) =>
        props.target.live && chosen.remote && props.snapshot ? (
          <RemoteDiff
            {...props}
            key={side + chosen.remote.pathId}
            target={props.target}
            file={chosen.remote}
            side={side}
            snapshot={props.snapshot}
          />
        ) : (
          <Diff
            {...props}
            key={side + chosen.path}
            file={chosen}
            caption={chosen.status === '?' ? 'Untracked' : endpoints[side]}
          />
        )
      }
    </FileList>
  )
}
