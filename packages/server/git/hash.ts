import { createHash } from 'node:crypto'
export function hash(...values: (string | Buffer)[]) {
  const digest = createHash('sha256')
  for (const value of values)
    digest
      .update(String(Buffer.byteLength(value)))
      .update(':')
      .update(value)
  return digest.digest('hex')
}
