import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'

// Run on each target OS and architecture with the matching Node 24 runtime.
const require = createRequire(import.meta.url)
const work = mkdtempSync(join(tmpdir(), 'forkette-sea-'))
const mac = process.platform === 'darwin'
const win = process.platform === 'win32'
const name = 'forkette-agent-' + process.platform + '-' + process.arch + (win ? '.exe' : '')
const output = resolve('release', name)
const main = join(work, 'agent.cjs')
const blob = join(work, 'agent.blob')
const config = join(work, 'sea.json')
const assets = Object.fromEntries(
  ['install.ps1', 'install.sh', 'access.ps1'].map((file) => [file, resolve('deploy', file)]),
)
try {
  mkdirSync(dirname(output), { recursive: true })
  await build({
    entryPoints: ['scripts/agent.ts'],
    bundle: true,
    outfile: main,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    external: ['bufferutil', 'utf-8-validate'],
    define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' },
  })
  writeFileSync(
    config,
    JSON.stringify({ main, output: blob, assets, disableExperimentalSEAWarning: true }),
  )
  execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' })
  copyFileSync(process.execPath, output)
  if (mac) execFileSync('codesign', ['--remove-signature', output])
  const inject = join(dirname(require.resolve('postject')), 'cli.js')
  execFileSync(
    process.execPath,
    [
      inject,
      output,
      'NODE_SEA_BLOB',
      blob,
      '--sentinel-fuse',
      'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
      ...(mac ? ['--macho-segment-name', 'NODE_SEA'] : []),
    ],
    { stdio: 'inherit' },
  )
  if (mac) execFileSync('codesign', ['--sign', '-', output])
  // No-argument startup also detects a stray executable path in the CLI parser.
  execFileSync(output, [], { stdio: 'inherit', cwd: work })
  const digest = createHash('sha256').update(readFileSync(output)).digest('hex')
  writeFileSync(output + '.sha256', digest + '  ' + name + '\n')
  console.log(output)
} finally {
  rmSync(work, { recursive: true, force: true })
}
