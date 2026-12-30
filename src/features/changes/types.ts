import type { AnyCheckout } from '@/data/model'
import type { DiffControls } from '@/features/diff/types'
import type { Page } from '@/lib/page'

export type ReviewProps = DiffControls & {
  state: Page
  update: (patch: Partial<Page>) => void
  target: AnyCheckout
}
