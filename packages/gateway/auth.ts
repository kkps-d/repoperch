import { argon2, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/)
export const passwordSchema = z.string().min(12).max(1024)
export const credentialsSchema = z.strictObject({
  username: z.string().max(64),
  password: z.string().max(1024),
})
const parameters = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }
const version = 'argon2id-v1'
const dummySalt = randomBytes(16)
const dummyTag = randomBytes(parameters.tagLength)

function derive(password: string, nonce: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2('argon2id', { ...parameters, message: password, nonce }, (error, tag) => {
      if (error) reject(error)
      else resolve(tag)
    })
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const tag = await derive(password, salt)
  return [version, salt.toString('base64url'), tag.toString('base64url')].join(':')
}

export async function verifyPassword(password: string, stored?: string) {
  const [algorithm, salt, tag] = stored?.split(':') ?? []
  const nonce = salt ? Buffer.from(salt, 'base64url') : dummySalt
  const expected = tag ? Buffer.from(tag, 'base64url') : dummyTag
  if (
    stored &&
    (algorithm !== version || nonce.length !== 16 || expected.length !== parameters.tagLength)
  )
    throw new Error('Unsupported owner password record.')
  return timingSafeEqual(await derive(password, nonce), expected) && !!stored
}

export function equalSecret(a: string, b: string) {
  const first = Buffer.from(a)
  const second = Buffer.from(b)
  return first.length === second.length && timingSafeEqual(first, second)
}

export function attemptLimit(perAddress: number, total: number, window: number) {
  const attempts = new Map<string, number[]>()
  let all: number[] = []
  return (address: string) => {
    const now = Date.now()
    const since = now - window
    all = all.filter((time) => time > since)
    if (all.length >= total) return false
    for (const [key, times] of attempts) {
      if (times.at(-1)! <= since) attempts.delete(key)
    }
    const recent = (attempts.get(address) ?? []).filter((time) => time > since)
    if (recent.length >= perAddress) return false
    recent.push(now)
    attempts.set(address, recent)
    all.push(now)
    return true
  }
}
