import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { configureCodexOAuth } from '../bin/codex-oauth-config.js'

const url = 'http://127.0.0.1:18080/api/mcp'
const entry = '[mcp_servers.aimychats-cloud] # existing connection\r\n'
const other = '\r\n[mcp_servers.other]\r\ncommand = "example"\r\n'

test('adds the registered client ID in place and keeps other settings', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'aimychats-native-oauth-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'config.toml')
  const before = entry + `oauth_client_id = "devify-codex"\r\nurl = "${url}"\r\n` + other
  await writeFile(path, before)

  await assert.rejects(configureCodexOAuth(path, 'https://other.test/api/mcp'))
  assert.equal(await readFile(path, 'utf8'), before)
  await configureCodexOAuth(path, url)
  const repaired = entry + 'oauth.client_id = "devify-codex"\r\n' +
    `url = "${url}"\r\n` + other
  assert.equal(await readFile(path, 'utf8'), repaired)
  await configureCodexOAuth(path, url)
  assert.equal(await readFile(path, 'utf8'), repaired)
})
