import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { test } from 'node:test'

import { codexClient } from '../bin/native-codex.js'

const url = 'https://example.test/api/mcp'
const server = {
  name: 'aimychats-cloud',
  transport: { type: 'streamable_http', url },
  enabled: true,
  auth_status: 'oauth'
}
const scopes = ['events:read']

test('reuses OAuth on the same origin and verifies the native MCP tools', async () => {
  const client = codexClient(homedir(), (args) => {
    assert.deepEqual(args, ['mcp', 'list', '--json'])
    return [server]
  }, async (name) => {
    assert.equal(name, server.name)
    return scopes
  })
  assert.deepEqual(await client.connect(url), { authorization: 'native-oauth', scopes })
})

test('adds the public OAuth client, then verifies the resulting connection', async () => {
  const calls = []
  const client = codexClient(homedir(), (args, options) => {
    calls.push(args)
    if (calls.length === 1) return []
    if (calls.length === 2) assert.equal(options.interactive, true)
    else return [server]
  }, async () => scopes)
  assert.deepEqual(await client.connect(url), { authorization: 'native-oauth', scopes })
  assert.deepEqual(calls, [
    ['mcp', 'list', '--json'],
    ['mcp', 'add', 'aimychats-cloud', '--url', url, '--oauth-client-id', 'devify-codex'],
    ['mcp', 'list', '--json']
  ])
})

test('preserves unrelated connections with the same name', async () => {
  const client = codexClient(homedir(), (args) => {
    assert.deepEqual(args, ['mcp', 'list', '--json'])
    return [server]
  })
  await assert.rejects(client.connect('https://other.test/api/mcp'), /already configured/)
})
