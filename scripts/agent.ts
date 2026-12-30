import { execFileSync } from 'node:child_process'
import { mkdirSync, lstatSync, readFileSync } from 'node:fs'
import { getAsset, isSea } from 'node:sea'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline'
import { pairAgent, relocateAgent, runAgent } from '../packages/agent/index.ts'

const windows = process.platform === 'win32'
const ps = join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32/WindowsPowerShell/v1.0/powershell.exe',
)
// A parent PowerShell 7 shell may pass modules incompatible with Windows PowerShell.
const systemModules = "$env:PSModulePath = Join-Path $PSHOME 'Modules'\n"
function asset(name: string) {
  return isSea() ? getAsset(name, 'utf8') : readFileSync(resolve('deploy', name), 'utf8')
}

async function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      gateway: { type: 'string' },
      name: { type: 'string' },
      state: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const commands = positionals.join(' ')
  const stateDirectory = resolve(
    values.state || process.env.REPOPERCH_AGENT_DATA || join(homedir(), '.repoperch', 'agent'),
  )
  if (values.help || !commands) {
    console.log(
      'RepoPerch agent\n  pair --gateway https://IP:4317 [--name HOST]\n  relocate --gateway https://IP:4317\n  run\n  service install\nUse --state DIR to select a private state directory.',
    )
    return
  }
  if (commands === 'pair') {
    if (!values.gateway) throw new Error('Supply --gateway https://IP:4317')
    const input = createInterface({ input: process.stdin, terminal: false })
    const lines = input[Symbol.asyncIterator]()
    async function prompt(label: string) {
      process.stderr.write(label)
      const line = await lines.next()
      if (line.done || !line.value.trim()) throw new Error('Pairing canceled')
      return line.value.trim()
    }
    let code: string, fingerprint: string
    try {
      fingerprint = await prompt('CA fingerprint from the gateway: ')
      code = await prompt('Single-use pairing code: ')
    } finally {
      input.close()
    }
    mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })
    if (!lstatSync(stateDirectory).isDirectory()) throw new Error('Use a private state directory')
    if (windows) {
      execFileSync(
        ps,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          systemModules +
            `
        $ErrorActionPreference='Stop'
        $path=$env:REPOPERCH_STATE
        if (Get-ChildItem -LiteralPath $path -Force) { throw 'Choose an empty directory for pairing' }
        $acl = New-Object System.Security.AccessControl.DirectorySecurity
        $acl.SetAccessRuleProtection($true,$false)
        $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
        Set-Acl -LiteralPath $path -AclObject $acl
      `,
        ],
        { env: { ...process.env, REPOPERCH_STATE: stateDirectory } },
      )
    }
    const paired = await pairAgent({
      stateDirectory,
      gateway: values.gateway,
      name: values.name,
      code,
      fingerprint,
    })
    console.log('Paired host', paired.hostId)
  } else if (commands === 'relocate') {
    if (!values.gateway) throw new Error('Supply --gateway https://IP:4317')
    await relocateAgent({ stateDirectory, gateway: values.gateway })
    console.log('Updated the gateway address. Restart the agent.')
  } else if (commands === 'run') {
    const stop = new AbortController()
    process.once('SIGINT', () => stop.abort())
    process.once('SIGTERM', () => stop.abort())
    await runAgent({
      stateDirectory,
      signal: stop.signal,
      log: console.log,
    })
  } else if (commands === 'service install') {
    if (!isSea()) throw new Error('Install using the packaged agent executable')
    const env = {
      ...process.env,
      REPOPERCH_BINARY: process.execPath,
      REPOPERCH_STATE: stateDirectory,
    }
    if (windows)
      execFileSync(
        ps,
        ['-NoProfile', '-NonInteractive', '-Command', systemModules + asset('install.ps1')],
        {
          env,
          stdio: 'inherit',
        },
      )
    else execFileSync('/bin/sh', ['-c', asset('install.sh')], { env, stdio: 'inherit' })
  } else throw new Error('Unknown agent command. See --help.')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Agent failed')
  process.exitCode = 1
})
