export function Skeleton() {
  return (
    <span
      data-slot="skeleton"
      aria-hidden
      className="rounded-sm bg-muted motion-safe:animate-pulse"
    />
  )
}
