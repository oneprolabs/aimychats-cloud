import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'smol-toml'

import { run } from '../bin/aimychats-cloud.js'
import { devifyOrigin } from '../bin/devify.js'

const code = 'test-single-use-connection-code'
const credential = 'private-test-credential'
const origin = 'https://example.test'
const install = ['install', '--url', origin]
const update = ['update']
const original =
  '# keep this comment\n[mcp_servers.aimychats-cloud]\nurl = "https://example.test/api/mcp"\n'

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'aimychats-cloud-test-'))
  t.after(() => rm(home, { recursive: true }))
  const config = join(home, '.codex', 'config.toml')
  const skill = join(home, '.agents', 'skills', 'aimychats-cloud', 'SKILL.md')
  await mkdir(join(home, '.codex'))
  await writeFile(config, original)
  const output = []
  return {
    config,
    skill,
    output,
    options: {
      home,
      readCode: async () => code,
      output: (result) => output.push(result)
    }
  }
}

function mockDevify(t, { denied = false } = {}) {
  return t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(request.redirect, 'error')
    assert.equal(request.method, 'POST')
    const body = JSON.parse(request.body)
    if (url === origin + '/api/v1/agent-access/connections/exchange') {
      assert.deepEqual(body, { code })
      assert.equal(request.headers.Authorization, undefined)
      return Response.json({ data: { access_token: credential } })
    }
    assert.equal(url, origin + '/api/mcp')
    assert.equal(request.headers.Authorization, 'Bearer ' + credential)
    let result
    if (body.method === 'initialize') {
      result = { protocolVersion: '2025-03-26' }
    } else if (body.method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    } else if (body.params.name === 'list_spaces') {
      result = {
        structuredContent: {
          spaces: [{ space_id: 'personal' }],
          scopes: ['events:read']
        }
      }
    } else {
      assert.deepEqual(body.params, {
        name: 'list_events',
        arguments: { space_id: 'personal', page_size: 1 }
      })
      result = denied ? { isError: true } : { structuredContent: { items: [] } }
    }
    return Response.json({ jsonrpc: '2.0', id: body.id, result })
  })
}

test('installs from one-time code, verifies and preserves existing OAuth settings', async (t) => {
  const { config, skill, output, options } = await fixture(t)
  const requests = mockDevify(t)
  await run(install, options)
  const toml = await readFile(config, 'utf8')
  const servers = parse(toml).mcp_servers
  assert.ok(toml.startsWith(original))
  assert.equal(
    servers['aimychats-cloud-direct'].http_headers.Authorization,
    'Bearer ' + credential
  )
  assert.equal((await stat(config)).mode & 0o777, 0o600)
  assert.ok(!toml.includes(code))
  assert.ok(!(await readFile(skill, 'utf8')).includes(credential))
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
  assert.equal(requests.mock.callCount(), 5)

  await run(install, options)
  assert.equal(await readFile(config, 'utf8'), toml)
})

test('refuses to replace manual config before reading or redeeming the code', async (t) => {
  const { config, options } = await fixture(t)
  const existing =
    original +
    '[mcp_servers.aimychats-cloud-direct]\nurl = "https://other.test/api/mcp"\n'
  await writeFile(config, existing)
  options.readCode = () => assert.fail('must not read the code')
  const requests = mockDevify(t)
  await assert.rejects(run(install, options), /existing connection/)
  assert.equal(requests.mock.callCount(), 0)
  assert.equal(await readFile(config, 'utf8'), existing)
})

test('verification failure never saves the returned credential', async (t) => {
  const { config, skill, output, options } = await fixture(t)
  mockDevify(t, { denied: true })
  await assert.rejects(run(install, options), /authorized queries/)
  assert.equal(await readFile(config, 'utf8'), original)
  await assert.rejects(stat(skill), { code: 'ENOENT' })
  assert.deepEqual(output, [])
})

test('updating writes the published Skill without a code, a network call or config edits', async (t) => {
  const { config, skill, output, options } = await fixture(t)
  await mkdir(join(options.home, '.agents', 'skills', 'aimychats-cloud'), {
    recursive: true
  })
  await writeFile(skill, 'old skill')
  options.readCode = () => assert.fail('update must not read a code')
  const requests = mockDevify(t)
  await run(update, options)
  await run(update, options)
  assert.deepEqual(output, [{ updated: true }, { updated: false }])
  assert.equal(await readFile(config, 'utf8'), original)
  assert.equal(requests.mock.callCount(), 0)
  const pkg = JSON.parse(
    await readFile(new URL('../package.json', import.meta.url))
  )
  assert.ok(
    (await readFile(skill, 'utf8')).includes('version: "' + pkg.version + '"')
  )
})

test('rejects unsafe origins and accepts loopback development', () => {
  assert.throws(() => devifyOrigin('http://example.test'))
  assert.throws(() => devifyOrigin('https://example.test/api/mcp'))
  assert.throws(() => devifyOrigin('https://secret@example.test'))
  assert.equal(devifyOrigin('http://127.0.0.1:18080'), 'http://127.0.0.1:18080')
})

test('the short npm command targets the official origin', async (t) => {
  const { options } = await fixture(t)
  const requests = t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(
      url,
      'https://app.aimychats.com/api/v1/agent-access/connections/exchange'
    )
    assert.deepEqual(JSON.parse(request.body), { code })
    return new Response(null, { status: 400 })
  })
  await assert.rejects(run(['install'], options), /invalid or expired/)
  assert.equal(requests.mock.callCount(), 1)
})
