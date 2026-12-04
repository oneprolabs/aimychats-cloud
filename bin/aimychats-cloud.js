#!/usr/bin/env node

import { realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { atomicWrite, configureCodex, prepareFile } from './codex.js'
import { devifyOrigin, exchange, verify } from './devify.js'

export async function run(
  args,
  { home = homedir(), codexHome, readCode, output } = {}
) {
  const [command, ...flags] = args
  const { values } = parseArgs({
    args: flags,
    options: { url: { type: 'string' }, agent: { type: 'string' } }
  })
  if (
    !['install', 'update'].includes(command) ||
    (values.agent ?? 'codex') !== 'codex'
  ) {
    throw new Error(
      'Use install [--url ORIGIN] or update. The npm installer supports Codex.'
    )
  }
  const origin =
    command === 'install'
      ? devifyOrigin(values.url ?? 'https://app.aimychats.com')
      : null
  const skillPath = join(
    home,
    '.agents',
    'skills',
    'aimychats-cloud',
    'SKILL.md'
  )
  const skill = await readFile(new URL('../SKILL.md', import.meta.url), 'utf8')

  const existingSkill = await prepareFile(skillPath)
  if (command === 'update' && existingSkill === null) {
    throw new Error('Install aimychats-cloud before updating.')
  }
  let scopes
  if (origin) {
    const configPath = join(codexHome || join(home, '.codex'), 'config.toml')
    const original = await prepareFile(configPath)
    const url = origin + '/api/mcp'
    configureCodex(original, url, 'preflight')
    const code = (await readCode()).trim()
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(code)) {
      throw new Error(
        'Provide the Devify connection code through standard input.'
      )
    }
    const token = await exchange(origin, code)
    scopes = await verify(url, token)
    await atomicWrite(
      configPath,
      configureCodex(original, url, token),
      original
    )
  }

  if (existingSkill !== skill)
    await atomicWrite(skillPath, skill, existingSkill)
  output(
    command === 'install'
      ? { installed: true, scopes }
      : { updated: existingSkill !== skill }
  )
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  run(process.argv.slice(2), {
    codexHome: process.env.CODEX_HOME,
    readCode: async () => {
      if (process.stdin.isTTY) {
        throw new Error(
          'Pass the connection code through private standard input.'
        )
      }
      let value = ''
      for await (const chunk of process.stdin) {
        value += chunk.toString('utf8')
        if (value.length > 256)
          throw new Error('Invalid connection code input.')
      }
      return value
    },
    output: (result) => console.log(JSON.stringify(result))
  }).catch((error) => {
    // Only installer-authored errors are safe to display. Never print raw input or responses.
    console.error(
      error.constructor === Error
        ? error.message
        : 'AIMyChats setup could not finish.'
    )
    process.exitCode = 1
  })
}
