import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const scan = fileURLToPath(new URL('../scripts/scan.mjs', import.meta.url))
const example = '# Public options\r\nADMIN_KEY=\r\nEVAL_ENABLED=true\r\nSYNTHETIC_WRITES=0\r\n'
const placeholder = 'private-fixture-value'

// Use an isolated index. The negative cases never touch the checkout.
function check(path: string, staged: string, working = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'rescueos-scan-'))
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' }
  try {
    execFileSync('git', ['init', '--quiet'], { cwd, env })
    const target = join(cwd, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, staged)
    execFileSync('git', ['add', '--', path], { cwd, env })
    writeFileSync(target, working)
    const { status, stderr, stdout } = spawnSync(process.execPath, [scan], {
      cwd,
      env,
      encoding: 'utf8',
    })
    expect(stdout + stderr).not.toContain(placeholder)
    return { status, stderr }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

it('allows the blank staged template even with local edits', () => {
  expect(check('.env.example', example, 'ADMIN_KEY=' + placeholder).status).toBe(0)
})

it.each(['ADMIN_KEY', 'NEW_SERVICE', 'SYNTHETIC_WRITES'])(
  'rejects an unexpected staged value for %s without echoing it',
  (key) => {
    const result = check('.env.example', key + '=' + placeholder, example)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Check for secrets in .env.example')
  },
)

it.each(['example/.env.local', 'mcp/.dev.vars.production', 'credentials.secret'])(
  'rejects the private input file %s',
  (path) => {
    const result = check(path, placeholder)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Forbidden file')
  },
)
