#!/usr/bin/env node

import { realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { configureToml } from './mcp-toml.js'
import { configureJson } from './mcp-json.js'
import { atomicWrite, prepareFile } from './private-files.js'
import { readAccessToken, readConnectionCode, readSetting } from './input.js'
import { codexClient } from './native-codex.js'
import { devifyOrigin, exchange, verify } from './devify.js'

export async function run(
  args,
  {
    home = homedir(),
    readTarget,
    readCode,
    readToken,
    output,
    detectClient,
    showGuide = console.log
  } = {}
) {
  const [command, ...flags] = args
  const { values } = parseArgs({
    args: flags,
    options: {
      url: { type: 'string' },
      'skill-dir': { type: 'string' },
      'mcp-config': { type: 'string' },
      'mcp-format': { type: 'string' },
      guide: { type: 'boolean' },
      direct: { type: 'boolean' },
      'connection-code': { type: 'boolean' },
      'api-key': { type: 'string' },
      'no-auth': { type: 'boolean' }
    }
  })
  if (!['install', 'update'].includes(command)) {
    throw new Error(
      'Use install or update. Run install --guide for configuration options.'
    )
  }
  const apiKey = values['api-key']
  const suppliedToken = values.direct || apiKey !== undefined
  const suppliedCode = values['connection-code']
  const skipAuthorization =
    command !== 'install' || values.guide || values['no-auth']
  if (
    (suppliedCode && suppliedToken) ||
    (skipAuthorization && (suppliedCode || suppliedToken))
  ) {
    throw new Error('Select one authorization mode for install.')
  }
  const origin =
    command === 'install'
      ? devifyOrigin(values.url ?? 'https://app.aimychats.com')
      : null
  if (origin && values.guide) {
    const guide = await readFile(
      new URL('../SETUP.md', import.meta.url),
      'utf8'
    )
    showGuide(`Devify origin: ${origin}\n\n${guide.trimEnd()}`)
    return
  }
  const nativeSetup = origin && !skipAuthorization && !suppliedToken &&
    !suppliedCode && !values['skill-dir'] && !values['mcp-config'] &&
    !values['mcp-format']
  const native = nativeSetup ? await detectClient?.(home) : null
  const skillRoot = native?.skillDir ?? await targetPath(
    'skill-dir',
    'Client Skill directory: ',
    values,
    readTarget,
    home
  )
  const skillPath = join(skillRoot, 'aimychats-cloud', 'SKILL.md')
  const authorize = origin && !values['no-auth']
  let configPath
  let configure
  if (authorize && !native) {
    configPath = await targetPath(
      'mcp-config',
      'Private MCP configuration file: ',
      values,
      readTarget,
      home
    )
    if (configPath === skillPath) {
      throw new Error('Use separate paths for the MCP configuration and Skill.')
    }
    const format =
      values['mcp-format'] ??
      (await readTarget?.(
        'MCP format (toml, json-http, json-streamable, json-url): '
      ))
    configure = configWriter(format)
  }
  const skill = await readFile(new URL('../SKILL.md', import.meta.url), 'utf8')

  const existingSkill = await prepareFile(skillPath)
  if (command === 'update' && existingSkill === null) {
    throw new Error('Install aimychats-cloud before updating.')
  }
  let connection
  if (native) {
    connection = await native.connect(origin + '/api/mcp', verify)
  } else if (authorize) {
    const original = await prepareFile(configPath)
    const url = origin + '/api/mcp'
    configure(original, url, 'preflight')
    const secret = (
      apiKey ?? (await (suppliedCode ? readCode() : readToken()))
    ).trim()
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(secret)) {
      throw new Error(
        suppliedCode
          ? 'Invalid connection code.'
          : 'Invalid AIMyChats access token.'
      )
    }
    const token = suppliedCode ? await exchange(origin, secret) : secret
    const scopes = await verify(url, token)
    connection = { scopes }
    await atomicWrite(configPath, configure(original, url, token), original)
  }

  if (existingSkill !== skill)
    await atomicWrite(skillPath, skill, existingSkill)
  output(
    command === 'install'
      ? { installed: true, ...connection }
      : { updated: existingSkill !== skill }
  )
}

const jsonTypes = {
  'json-http': 'http',
  'json-streamable': 'streamableHttp',
  'json-url': undefined
}

function configWriter(format) {
  if (format === 'toml') return configureToml
  if (!Object.hasOwn(jsonTypes, format)) {
    throw new Error(
      'Choose --mcp-format toml, json-http, json-streamable, or json-url.'
    )
  }
  return (text, url, token) =>
    configureJson(text, url, token, jsonTypes[format])
}

async function targetPath(flag, question, options, readTarget, home) {
  const value = options[flag] ?? (await readTarget?.(question))
  const path = value?.startsWith('~/') ? join(home, value.slice(2)) : value
  if (!path || !isAbsolute(path)) {
    throw new Error(
      `Specify --${flag} with an absolute path or a path starting with ~/.`
    )
  }
  return normalize(path)
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === realpathSync(process.argv[1])
) {
  run(process.argv.slice(2), {
    readTarget: readSetting,
    detectClient: codexClient,
    readCode: readConnectionCode,
    readToken: readAccessToken,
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
