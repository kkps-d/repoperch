import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useState } from 'react'
import { Icon } from '@/components/controls'
import type { Change } from '@/data/model'
import type { ParentChange, ParentChoice } from './parent-changes'

export function ParentMenu({
  parents,
  value,
  choose,
  variants,
}: {
  parents: string[]
  value: ParentChoice
  choose: (parent: ParentChoice) => void
  variants?: ParentChange[]
}) {
  const label = (index: number) => 'Parent ' + (index + 1) + ' · ' + parents[index].slice(0, 12)
  const options = variants?.map(({ index }) => index) ?? parents.map((_, index) => index)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          className="parent-menu"
          variant="outline"
          aria-label={variants ? 'File parent' : 'Parent'}
        >
          {value === 'all' ? 'All' : label(value)}
          <Icon name="down" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={String(value)}>
          {!variants && (
            <DropdownMenuRadioItem value="all" onSelect={() => choose('all')}>
              All
            </DropdownMenuRadioItem>
          )}
          {options.map((index) => (
            <DropdownMenuRadioItem key={index} value={String(index)} onSelect={() => choose(index)}>
              {label(index)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ParentPatch({
  parents,
  variants,
  showBasis,
  children,
}: {
  parents: string[]
  variants: ParentChange[]
  showBasis: boolean
  children: (file: Change, index: number) => React.ReactNode
}) {
  const [selected, setSelected] = useState(variants[0].index)
  const current = variants.find(({ index }) => index === selected) ?? variants[0]
  return (
    <>
      {variants.length > 1 ? (
        <div className="file-parent">
          <ParentMenu
            parents={parents}
            variants={variants}
            value={current.index}
            choose={(index) => {
              if (index !== 'all') setSelected(index)
            }}
          />
        </div>
      ) : showBasis ? (
        <div className="file-parent">Parent {current.index + 1}</div>
      ) : null}
      {children(current.file, current.index)}
    </>
  )
}
