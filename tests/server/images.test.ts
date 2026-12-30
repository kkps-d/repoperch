import { expect, test } from 'vitest'
import { diffSchema, imagePreviewByteLimit } from '@repoperch/contracts'
import { imagePreview } from '../../packages/server/changes/images'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAACAAAAAQCAYAAAB3AH1ZAAAAJElEQVR4nO3OIQEAAAwEoetf+hdjBoGn1T4lICAgICAgsOfAAdkA/C6VBtp+AAAAAElFTkSuQmCC',
  'base64',
)
const gif = Buffer.from('R0lGODlhAQABAIABAAAAAP///yH5BAEKAAEALAAAAAABAAEAAAICRAEAOw==', 'base64')
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')

test('accepts supported static image formats based on content', () => {
  // A JPEG frame with width 3 and height 2, followed by a scan and end marker.
  const jpeg = Buffer.from('ffd8ffc0000b080002000301011100ffda0008010100003f0000ffd9', 'hex')
  expect(imagePreview('100644', jpeg)).toMatchObject({
    mediaType: 'image/jpeg',
    width: 3,
    height: 2,
  })
  expect(imagePreview('100755', gif)).toMatchObject({ mediaType: 'image/gif', width: 1, height: 1 })
  expect(imagePreview('100644', webp)).toMatchObject({
    mediaType: 'image/webp',
    width: 1,
    height: 1,
  })
})

test('excludes active formats, special objects, animations and over-budget images', () => {
  const huge = Buffer.from(png)
  huge.writeUInt32BE(4096, 16)
  huge.writeUInt32BE(4096, 20)
  const animationChunk = Buffer.alloc(20)
  animationChunk.writeUInt32BE(8)
  animationChunk.write('acTL', 4)
  const apng = Buffer.concat([png.subarray(0, 33), animationChunk, png.subarray(33)])
  const repeatedGifFrame = Buffer.concat([gif.subarray(0, -1), gif.subarray(27)])
  const oversized = Buffer.alloc(imagePreviewByteLimit + 1)
  png.copy(oversized)
  const denied = [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'),
    Buffer.from('version https://git-lfs.github.com/spec/v1\n'),
    png.subarray(0, 33),
    Buffer.from('ffd8ffc0000b080002000301011100', 'hex'),
    huge,
    apng,
    repeatedGifFrame,
    oversized,
  ]
  for (const image of denied) expect(imagePreview('100644', image)).toBeNull()
  expect(imagePreview('120000', png)).toBeNull()
})

test('an image diff must match the supplied endpoints and byte counts', () => {
  const right = { label: 'Working tree', version: 'v1', bytes: png.length }
  const image = imagePreview('100644', png)
  const diff = {
    comparisonId: 'comparison',
    left: null,
    right,
    kind: 'image',
    truncated: false,
    hunks: [],
    before: null,
    after: null,
    images: { left: null, right: image },
  }
  expect(diffSchema.safeParse(diff).success).toBe(true)
  for (const changes of [
    { right: null },
    { right: { ...right, bytes: png.length - 1 } },
    { images: { left: null, right: null } },
    { images: { left: null, right: { ...image, base64: 'abc' } } },
    { kind: 'binary' },
  ]) {
    expect(diffSchema.safeParse({ ...diff, ...changes }).success).toBe(false)
  }
})
