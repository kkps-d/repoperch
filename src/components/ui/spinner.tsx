import { LoaderCircle } from 'lucide-react'

export function Spinner() {
  return (
    <LoaderCircle data-slot="spinner" size={16} aria-hidden className="motion-safe:animate-spin" />
  )
}
