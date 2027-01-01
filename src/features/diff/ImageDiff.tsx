import { ReadError } from '@/components/ReadState'
import { useMemo, useState, type PointerEvent } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Slider } from '@/components/ui/slider'
import { ChevronsLeftRight } from 'lucide-react'
import type { Diff, DiffImage } from '@repoperch/contracts'
import { Action } from '@/components/controls'

const modes = ['Side-by-Side', 'Swipe', 'Onion Skin'] as const
type Mode = (typeof modes)[number]

function imageUrl(image: DiffImage) {
  return 'data:' + image.mediaType + ';base64,' + image.base64
}

function ImageSize({ endpoint, image }: { endpoint: Diff['left']; image: DiffImage | null }) {
  return (
    <span className="image-diff-size">
      {image ? (
        <>
          {image.width} × {image.height} px
          {endpoint?.bytes != null && ' · ' + endpoint.bytes.toLocaleString() + ' bytes'}
        </>
      ) : (
        'No image'
      )}
    </span>
  )
}

export function ImageDiff({
  data,
  images,
  openPreview,
}: {
  data: Diff
  images: NonNullable<Diff['images']>
  openPreview?: () => void
}) {
  const [mode, setMode] = useState<Mode>('Side-by-Side')
  const [position, setPosition] = useState(50)
  const [opacity, setOpacity] = useState(100)
  const [failed, setFailed] = useState<string | null>(null)
  const { left, right } = images
  const leftUrl = useMemo(() => left && imageUrl(left), [left])
  const rightUrl = useMemo(() => right && imageUrl(right), [right])
  const leftLabel = data.left?.label ?? 'Before'
  const rightLabel = data.right?.label ?? 'After'
  const before = <strong className="image-diff-before">{leftLabel}</strong>
  const after = <strong className="image-diff-after">{rightLabel}</strong>
  const oldSize = <ImageSize endpoint={data.left} image={left} />
  const newSize = <ImageSize endpoint={data.right} image={right} />
  const canOverlay = left && right
  const view = canOverlay ? mode : 'Side-by-Side'
  if (failed !== null && (failed === leftUrl || failed === rightUrl)) {
    return (
      <div className="image-diff scroll">
        <ReadError>Image preview unavailable</ReadError>
        <div className="image-diff-pair">
          <div>
            {before}
            {oldSize}
          </div>
          <div>
            {after}
            {newSize}
          </div>
        </div>
      </div>
    )
  }

  const width = Math.max(left?.width ?? 0, right?.width ?? 0)
  const height = Math.max(left?.height ?? 0, right?.height ?? 0)
  const swipe = view === 'Swipe'
  const sliderLabel = swipe ? 'Swipe position' : 'Overlay opacity'
  const sliderValue = swipe ? position : opacity
  function moveDivider(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (bounds.width > 0)
      setPosition(
        Math.round(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * 100),
      )
  }
  function show(image: DiffImage | null, url: string | null, label: string) {
    if (!image || !url) return null
    return (
      <img
        src={url}
        width={image.width}
        height={image.height}
        alt={label + ' image'}
        className={view === 'Side-by-Side' ? 'image-diff-checkerboard' : undefined}
        draggable={false}
        onError={() => setFailed(url)}
        style={
          view === 'Side-by-Side'
            ? undefined
            : {
                width: (image.width / width) * 100 + '%',
                height: (image.height / height) * 100 + '%',
              }
        }
      />
    )
  }

  return (
    <div className="image-diff">
      <div className="scroll image-diff-content">
        {view === 'Side-by-Side' ? (
          <div className="image-diff-pair">
            <div className="image-diff-frame">
              {before}
              {show(left, leftUrl, leftLabel)}
              {oldSize}
            </div>
            <div className="image-diff-frame">
              {after}
              {show(right, rightUrl, rightLabel)}
              {newSize}
            </div>
          </div>
        ) : (
          <>
            <div className="image-diff-pair">
              {before}
              {after}
            </div>
            <div
              className={
                'image-diff-overlay image-diff-checkerboard ' + (swipe ? 'image-diff-swipe' : '')
              }
              style={{
                aspectRatio: width / height,
                width: 'min(100%, ' + (width / height) * 22 + 'rem, ' + width + 'px)',
              }}
              onPointerDown={(event) => {
                if (!swipe || event.button !== 0 || !event.isPrimary) return
                event.currentTarget.setPointerCapture(event.pointerId)
                moveDivider(event)
              }}
              onPointerMove={(event) => {
                if (swipe && event.currentTarget.hasPointerCapture(event.pointerId))
                  moveDivider(event)
              }}
            >
              {show(
                swipe ? right : left,
                swipe ? rightUrl : leftUrl,
                swipe ? rightLabel : leftLabel,
              )}
              <div
                className={'image-diff-overlay-layer ' + (swipe ? 'image-diff-checkerboard' : '')}
                style={
                  swipe
                    ? { clipPath: 'inset(0 ' + (100 - position) + '% 0 0)' }
                    : { opacity: opacity / 100 }
                }
              >
                {show(
                  swipe ? left : right,
                  swipe ? leftUrl : rightUrl,
                  swipe ? leftLabel : rightLabel,
                )}
              </div>
              {swipe && (
                <span className="image-diff-divider" style={{ left: position + '%' }}>
                  {width >= 64 && height >= 48 && <ChevronsLeftRight aria-hidden="true" />}
                </span>
              )}
            </div>
            <div className="image-diff-pair">
              {oldSize}
              {newSize}
            </div>
          </>
        )}
      </div>
      {(canOverlay || openPreview) && (
        <div className="image-diff-controls">
          {view !== 'Side-by-Side' && (
            <div className="image-diff-range">
              <span>{swipe ? 'Position' : 'Opacity'}</span>
              <Slider
                aria-label={sliderLabel}
                value={[sliderValue]}
                onValueChange={([value]) => (swipe ? setPosition : setOpacity)(value)}
              />
              <span className="text-right text-foreground tabular-nums">{sliderValue}%</span>
            </div>
          )}
          <div className="image-diff-modes">
            {canOverlay && (
              <ToggleGroup
                type="single"
                aria-label="Image comparison mode"
                value={view}
                onValueChange={(value) => {
                  const next = modes.find((item) => item === value)
                  if (next) setMode(next)
                }}
              >
                {modes.map((item) => (
                  <ToggleGroupItem key={item} value={item}>
                    {item}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            {openPreview && <Action icon="expand" label="Open preview" click={openPreview} />}
          </div>
        </div>
      )}
    </div>
  )
}
