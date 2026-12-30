import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Action, Icon } from '@/components/controls'
import { FileIcon } from '@/components/FileIcon'

const views = ['History', 'Blame', 'File'] as const
export type TimelineMode = (typeof views)[number]

export function TimelineHeader({
  mode,
  setMode,
  path,
  branch,
  back,
}: {
  mode: TimelineMode
  setMode: (mode: TimelineMode) => void
  path: string
  branch: string
  back?: () => void
}) {
  return (
    <div className="timeline-head">
      <Action
        icon="left"
        label="Back to previous attribution"
        disabled={!back}
        click={() => back?.()}
      />
      <ToggleGroup
        type="single"
        aria-label="Revision view"
        value={mode}
        onValueChange={(value) => {
          const view = views.find((view) => view === value)
          if (view) setMode(view)
        }}
      >
        {views.map((view) => (
          <ToggleGroupItem key={view} value={view}>
            {view}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FileIcon path={path} />
      <strong className="truncate" title={path}>
        {path}
      </strong>
      <div className="actions">
        <Icon name="branch" />
        {branch}
        <DialogClose asChild>
          <Button title="Close history" aria-label="Close history">
            <Icon name="close" />
          </Button>
        </DialogClose>
      </div>
    </div>
  )
}
