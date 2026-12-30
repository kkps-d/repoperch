import {
  imagePreviewByteLimit,
  imagePreviewEdgeLimit,
  imagePreviewPixelLimit,
  type DiffImage,
} from '@repoperch/contracts'

type Dimensions = { width: number; height: number }

function fourCC(data: Buffer, offset: number) {
  return data.toString('latin1', offset, offset + 4)
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function png(data: Buffer): Dimensions | undefined {
  if (data.length < 33 || data.readUInt32BE(8) !== 13 || fourCC(data, 12) !== 'IHDR') return
  const width = data.readUInt32BE(16)
  const height = data.readUInt32BE(20)
  let pixels = false
  for (let offset = 33; offset + 12 <= data.length;) {
    const size = data.readUInt32BE(offset)
    const type = fourCC(data, offset + 4)
    offset += size + 12
    if (offset > data.length || ['acTL', 'fcTL', 'fdAT', 'IHDR'].includes(type)) return
    if (type === 'IDAT') pixels ||= size > 0
    if (type === 'IEND' && pixels && size === 0 && offset === data.length) return { width, height }
  }
}

function jpeg(data: Buffer): Dimensions | undefined {
  // Only frames with dimensions known before the image data are previewed.
  let frame: Dimensions | undefined
  for (let offset = 2; offset + 4 <= data.length;) {
    if (data[offset++] !== 0xff) return
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (offset + 2 > data.length || marker === 0xd9 || !marker) return
    const size = data.readUInt16BE(offset)
    if (size < 2 || offset + size > data.length) return
    if (marker === 0xda) {
      if (size >= 8 && data.lastIndexOf('\xff\xd9', undefined, 'latin1') > offset + size)
        return frame
      return
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame || size < 11 || size !== 8 + 3 * data[offset + 7]) return
      frame = { width: data.readUInt16BE(offset + 5), height: data.readUInt16BE(offset + 3) }
    }
    offset += size
  }
}

function gif(data: Buffer): Dimensions | undefined {
  if (data.length < 14) return
  const width = data.readUInt16LE(6)
  const height = data.readUInt16LE(8)
  const paletteSize = (flags: number) => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0)
  let offset = 13 + paletteSize(data[10])
  let frame = false
  while (offset < data.length) {
    const block = data[offset++]
    if (block === 0x3b) {
      if (frame && offset === data.length) return { width, height }
      return
    }
    if (block === 0x2c) {
      if (frame || offset + 9 > data.length) return
      const x = data.readUInt16LE(offset)
      const y = data.readUInt16LE(offset + 2)
      const frameWidth = data.readUInt16LE(offset + 4)
      const frameHeight = data.readUInt16LE(offset + 6)
      if (!frameWidth || !frameHeight || x + frameWidth > width || y + frameHeight > height) return
      offset += 10 + paletteSize(data[offset + 8])
      frame = true
    } else if (block === 0x21) {
      offset += 1 // Extension label
    } else return
    // Each extension and the image data end with a zero-length sub-block.
    while (offset < data.length && data[offset] !== 0) offset += 1 + data[offset]
    offset++
  }
}

function webp(data: Buffer): Dimensions | undefined {
  if (data.length < 20 || data.readUInt32LE(4) !== data.length - 8) return
  let canvas: Dimensions | undefined
  let frame: Dimensions | undefined
  let offset = 12
  while (offset + 8 <= data.length) {
    const type = fourCC(data, offset)
    const size = data.readUInt32LE(offset + 4)
    const start = offset + 8
    offset = start + size + (size % 2)
    if (offset > data.length || type === 'ANIM' || type === 'ANMF') return
    if (type === 'VP8X') {
      if (size !== 10 || start !== 20 || data[start] & 2) return
      canvas = {
        width: data.readUIntLE(start + 4, 3) + 1,
        height: data.readUIntLE(start + 7, 3) + 1,
      }
    }
    if (type === 'VP8 ') {
      if (frame || size < 10 || data.readUIntBE(start + 3, 3) !== 0x9d012a) return
      frame = {
        width: data.readUInt16LE(start + 6) & 0x3fff,
        height: data.readUInt16LE(start + 8) & 0x3fff,
      }
    }
    if (type === 'VP8L') {
      if (frame || size < 5 || data[start] !== 0x2f) return
      const dimensions = data.readUInt32LE(start + 1)
      frame = { width: (dimensions & 0x3fff) + 1, height: ((dimensions >>> 14) & 0x3fff) + 1 }
    }
  }
  if (
    offset === data.length &&
    frame &&
    (!canvas || (canvas.width === frame.width && canvas.height === frame.height))
  )
    return frame
}

function raster(data: Buffer): { mediaType: DiffImage['mediaType']; size?: Dimensions } | null {
  if (data.subarray(0, 8).equals(pngSignature)) return { mediaType: 'image/png', size: png(data) }
  if (data[0] === 0xff && data[1] === 0xd8) return { mediaType: 'image/jpeg', size: jpeg(data) }
  if (['GIF87a', 'GIF89a'].includes(data.toString('latin1', 0, 6)))
    return { mediaType: 'image/gif', size: gif(data) }
  if (fourCC(data, 0) === 'RIFF' && fourCC(data, 8) === 'WEBP')
    return { mediaType: 'image/webp', size: webp(data) }
  return null
}

export function imagePreview(mode: string, data: Buffer): DiffImage | null {
  if (!mode.startsWith('100') || data.length > imagePreviewByteLimit) return null
  const image = raster(data)
  if (!image?.size) return null
  const { width, height } = image.size
  if (
    width === 0 ||
    height === 0 ||
    width > imagePreviewEdgeLimit ||
    height > imagePreviewEdgeLimit ||
    width * height > imagePreviewPixelLimit
  )
    return null
  return { mediaType: image.mediaType, width, height, base64: data.toString('base64') }
}
