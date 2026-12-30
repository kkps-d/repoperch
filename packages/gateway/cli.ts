import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { Writable } from 'node:stream'
import { z } from 'zod'
import { hashPassword, passwordSchema, usernameSchema } from './auth/password.ts'
import { gatewayCertificates, publicAddress } from './auth/certificates.ts'
import { createGateway } from './index.ts'
import { openStore } from './storage/store.ts'

const directory = resolve(process.env.REPOPERCH_DATA ?? '.repoperch/gateway')
const publicUrl = process.env.REPOPERCH_PUBLIC_URL ?? 'https://127.0.0.1:4317'
const command = process.argv[2] ?? 'start'
const port = z.coerce.number().int().min(1).max(65535)

async function credentials(withUsername: boolean) {
  let muted = false
  const terminal = !!stdin.isTTY && !!stdout.isTTY
  const output = new Writable({
    write(chunk: Buffer, _encoding, done) {
      if (muted) done()
      else stdout.write(chunk, done)
    },
  })
  const input = createInterface({ input: stdin, output, terminal })
  input.on('SIGINT', () => input.close())
  const lines = terminal ? undefined : input[Symbol.asyncIterator]()
  async function ask(prompt: string, secret = false) {
    if (lines) {
      const value = await lines.next()
      if (value.done) throw new Error('Owner setup input ended early.')
      return value.value
    }
    if (!secret) return input.question(prompt + ' ')
    stdout.write(prompt + ' ')
    muted = true
    try {
      return await input.question('')
    } finally {
      muted = false
      stdout.write('\n')
    }
  }
  try {
    const username = withUsername ? usernameSchema.parse(await ask('Username')) : undefined
    const password = passwordSchema.parse(await ask('Password', true))
    if ((await ask('Confirm password', true)) !== password) throw new Error('The passwords differ.')
    return { username, password }
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(
        'Use a username of up to 64 letters, digits, dots, hyphens or underscores, and a password of 12–1024 characters.',
      )
    }
    throw error
  } finally {
    input.close()
  }
}

async function run() {
  // All gateway state is private by default. The public CA can be exported with ca-info.
  process.umask(0o077)
  switch (command) {
    case 'owner-init':
    case 'password-reset': {
      const store = openStore(directory)
      try {
        const create = command === 'owner-init'
        const owner = store.owner()
        if (create && owner) throw new Error('The owner already exists.')
        if (!create && !owner) throw new Error('Create the owner first with owner-init.')
        const { username, password } = await credentials(create)
        const hash = await hashPassword(password)
        if (username) {
          if (!store.createOwner(username, hash)) throw new Error('The owner already exists.')
          console.log('Created RepoPerch owner', username)
        } else {
          if (!store.resetPassword(hash)) throw new Error('The RepoPerch owner does not exist.')
          console.log('Updated the password and revoked existing sessions and pairing codes.')
        }
      } finally {
        store.close()
      }
      return
    }
    case 'ca-info': {
      const address = publicAddress(publicUrl)
      const store = openStore(directory)
      try {
        const certificates = store.startup(() => gatewayCertificates(directory, address))
        console.log('Gateway', address.url.origin)
        console.log('CA SHA-256 fingerprint', certificates.fingerprint)
        console.log('Public CA file', certificates.caPath)
      } finally {
        store.close()
      }
      return
    }
    case 'start': {
      const frontend = resolve('dist')
      if (!existsSync(join(frontend, 'index.html')))
        throw new Error('Build the UI with pnpm build before starting the gateway.')
      const gateway = createGateway({
        directory,
        publicUrl,
        bind: process.env.REPOPERCH_BIND,
        webPort: process.env.REPOPERCH_PORT ? port.parse(process.env.REPOPERCH_PORT) : undefined,
        agentPort: port.parse(process.env.REPOPERCH_AGENT_PORT ?? 4318),
        frontend,
      })
      try {
        const listening = await gateway.listen()
        console.log('RepoPerch gateway', listening.url)
        console.log('Agent listener', listening.agentUrl)
        console.log('CA SHA-256 fingerprint', gateway.fingerprint)
        console.log('Public CA file', gateway.caPath)
      } catch (error) {
        await gateway.close()
        throw error
      }
      process.once('SIGINT', () => void gateway.close())
      process.once('SIGTERM', () => void gateway.close())
      return
    }
    default:
      throw new Error('Expected start, owner-init, password-reset or ca-info.')
  }
}

try {
  await run()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'RepoPerch gateway command failed.')
  process.exitCode = 1
}
