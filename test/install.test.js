import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'smol-toml'

import { run } from '../bin/aimychats-cloud.js'
import { devifyOrigin, verify } from '../bin/devify.js'

const code = 'test-single-use-connection-code'
const credential = 'private-test-credential'
const origin = 'https://example.test'
const install = ['install', '--url', origin, '--connection-code']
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
      readTarget: async (prompt) =>
        ({
          'Client Skill directory: ': join(home, '.agents', 'skills'),
          'Private MCP configuration file: ': config,
          'MCP format (toml, json-http, json-streamable, json-url): ': 'toml'
        })[prompt],
      readCode: async () => code,
      output: (result) => output.push(result)
    }
  }
}

function mockDevify(t, { denied = false, direct = false } = {}) {
  return t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(request.redirect, 'error')
    assert.equal(request.method, 'POST')
    const body = JSON.parse(request.body)
    if (url === origin + '/api/v1/agent-access/connections/exchange') {
      assert.equal(direct, false)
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
  await assert.rejects(
    run(['install', '--connection-code'], options),
    /invalid or expired/
  )
  assert.equal(requests.mock.callCount(), 1)
})

test('the common install command shows native setup without reading the code or writing settings', async (t) => {
  const { config, skill, options } = await fixture(t)
  const requests = mockDevify(t)
  options.readCode = () => assert.fail('guide must not read the code')
  options.readToken = () => assert.fail('guide must not read a token')
  let guide
  options.showGuide = (text) => {
    guide = text
  }
  await run(['install', '--guide'], options)
  assert.match(guide, /https:\/\/app\.aimychats\.com/)
  await run(['install', '--guide', '--url', 'http://127.0.0.1:18080'], options)
  assert.match(guide, /http:\/\/127\.0\.0\.1:18080/)
  assert.match(guide, /WorkBuddy/)
  assert.match(guide, /--api-key/)
  assert.equal(requests.mock.callCount(), 0)
  assert.equal(await readFile(config, 'utf8'), original)
  await assert.rejects(stat(skill), { code: 'ENOENT' })
})

test('client presets are no longer accepted', async (t) => {
  const { config, options } = await fixture(t)
  options.readCode = () => assert.fail('must not read the code')
  const requests = mockDevify(t)
  await assert.rejects(
    run(['install', '--agent', 'unsupported'], options),
    /Unknown option '--agent'/
  )
  assert.equal(await readFile(config, 'utf8'), original)
  assert.equal(requests.mock.callCount(), 0)
})

test('writes streamable JSON without changing other connections', async (t) => {
  const { config, options, output } = await fixture(t)
  const directory = join(options.home, '.workbuddy')
  const target = join(directory, 'mcp.json')
  const existing = { mcpServers: { existing: { url: origin + '/api/mcp' } } }
  await mkdir(directory)
  await writeFile(target, JSON.stringify(existing))
  const requests = mockDevify(t)
  await run(['install', '--url', origin, '--connection-code'], {
    ...options,
    readTarget: async (prompt) =>
      ({
        'Client Skill directory: ': join(directory, 'skills'),
        'Private MCP configuration file: ': target,
        'MCP format (toml, json-http, json-streamable, json-url): ':
          'json-streamable'
      })[prompt]
  })
  const settings = JSON.parse(await readFile(target, 'utf8'))
  assert.deepEqual(settings.mcpServers.existing, existing.mcpServers.existing)
  assert.deepEqual(settings.mcpServers['aimychats-cloud-direct'], {
    type: 'streamableHttp',
    url: origin + '/api/mcp',
    headers: { Authorization: 'Bearer ' + credential }
  })
  assert.equal((await stat(target)).mode & 0o777, 0o600)
  assert.equal(await readFile(config, 'utf8'), original)
  const skill = await readFile(
    join(directory, 'skills', 'aimychats-cloud', 'SKILL.md'),
    'utf8'
  )
  assert.ok(skill.includes('name: aimychats-cloud'))
  assert.ok(!skill.includes(credential))
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
  assert.equal(requests.mock.callCount(), 5)
})

test('install without authorization saves only the chosen Skill', async (t) => {
  const { config, options, output } = await fixture(t)
  const requests = mockDevify(t)
  options.readCode = () => assert.fail('must not read the code')
  await run(
    [
      'install',
      '--no-auth',
      '--skill-dir',
      join(options.home, '.workbuddy', 'skills')
    ],
    options
  )
  assert.equal(await readFile(config, 'utf8'), original)
  const directory = join(options.home, '.workbuddy')
  await stat(join(directory, 'skills', 'aimychats-cloud', 'SKILL.md'))
  await assert.rejects(stat(join(directory, 'mcp.json')), { code: 'ENOENT' })
  assert.deepEqual(output, [{ installed: true }])
  assert.equal(requests.mock.callCount(), 0)
})

test('install without paths never reads or exchanges the code', async (t) => {
  const { options } = await fixture(t)
  const requests = mockDevify(t)
  options.readCode = () => assert.fail('must not read the code')
  await assert.rejects(
    run(['install'], { ...options, readTarget: undefined }),
    /--skill-dir/
  )
  assert.equal(requests.mock.callCount(), 0)
})

test('JSON setup refuses to replace a connector on a different server before exchange', async (t) => {
  const { options } = await fixture(t)
  const directory = join(options.home, '.workbuddy')
  const target = join(directory, 'mcp.json')
  await mkdir(directory)
  const settings = JSON.stringify({
    mcpServers: {
      'aimychats-cloud-direct': {
        type: 'streamableHttp',
        url: 'https://other.test/api/mcp',
        headers: { Authorization: 'Bearer existing' }
      }
    }
  })
  await writeFile(target, settings)
  options.readCode = () => assert.fail('must not read the code')
  const requests = mockDevify(t)
  await assert.rejects(
    run(
      [
        'install',
        '--url',
        origin,
        '--skill-dir',
        join(directory, 'skills'),
        '--mcp-config',
        target,
        '--mcp-format',
        'json-streamable'
      ],
      options
    ),
    /existing MCP connection/
  )
  assert.equal(await readFile(target, 'utf8'), settings)
  assert.equal(requests.mock.callCount(), 0)
})

test('direct access token skips exchange and verifies before saving', async (t) => {
  const { config, options, output } = await fixture(t)
  const requests = mockDevify(t, { direct: true })
  options.readToken = async () => credential
  options.readCode = () => assert.fail('must not read a connection code')
  await run(
    [...install.filter((arg) => arg !== '--connection-code'), '--direct'],
    options
  )
  const servers = parse(await readFile(config, 'utf8')).mcp_servers
  assert.equal(
    servers['aimychats-cloud-direct'].http_headers.Authorization,
    'Bearer ' + credential
  )
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
  assert.equal(requests.mock.callCount(), 4)
})

test('API key installs without terminal input or an exchange request', async (t) => {
  const { config, options, output } = await fixture(t)
  const requests = mockDevify(t, { direct: true })
  options.readToken = () => assert.fail('must not prompt for the API key')
  options.readCode = () => assert.fail('must not read a connection code')
  await run(
    [
      ...install.filter((arg) => arg !== '--connection-code'),
      '--api-key',
      credential
    ],
    options
  )
  const servers = parse(await readFile(config, 'utf8')).mcp_servers
  assert.equal(
    servers['aimychats-cloud-direct'].http_headers.Authorization,
    'Bearer ' + credential
  )
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
  assert.equal(requests.mock.callCount(), 4)
})

test('rejects a malformed API key without printing it or calling Devify', async (t) => {
  const { config, options, output } = await fixture(t)
  const requests = mockDevify(t, { direct: true })
  await assert.rejects(
    run(
      [
        ...install.filter((arg) => arg !== '--connection-code'),
        '--api-key',
        'bad-secret'
      ],
      options
    ),
    {
      message: 'Invalid AIMyChats access token.'
    }
  )
  assert.equal(await readFile(config, 'utf8'), original)
  assert.deepEqual(output, [])
  assert.equal(requests.mock.callCount(), 0)
})

test('installs a custom JSON MCP client by path without selecting a preset', async (t) => {
  const { config, options, output } = await fixture(t)
  const requests = mockDevify(t, { direct: true })
  const directory = join(options.home, '.custom-agent')
  const settings = join(directory, 'mcp.json')
  const skills = join(directory, 'skills')
  await mkdir(directory)
  const existing = { mcpServers: { existing: { command: 'private-cli' } } }
  await writeFile(settings, JSON.stringify(existing))
  await run(
    [
      'install',
      '--url',
      origin,
      '--api-key',
      credential,
      '--mcp-config',
      settings,
      '--skill-dir',
      skills,
      '--mcp-format',
      'json-http'
    ],
    options
  )
  const saved = JSON.parse(await readFile(settings, 'utf8'))
  assert.deepEqual(saved.mcpServers.existing, existing.mcpServers.existing)
  assert.deepEqual(saved.mcpServers['aimychats-cloud-direct'], {
    type: 'http',
    url: origin + '/api/mcp',
    headers: { Authorization: 'Bearer ' + credential }
  })
  assert.equal(await readFile(config, 'utf8'), original)
  await stat(join(skills, 'aimychats-cloud', 'SKILL.md'))
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
  assert.equal(requests.mock.callCount(), 4)
})

test('custom MCP paths must be complete before any credential is read', async (t) => {
  const { options } = await fixture(t)
  const requests = mockDevify(t)
  options.readToken = () => assert.fail('must not read the token')
  await assert.rejects(
    run(['install', '--direct', '--skill-dir', join(options.home, 'skills')], {
      ...options,
      readTarget: undefined
    }),
    /--mcp-config/
  )
  assert.equal(requests.mock.callCount(), 0)
})

test('plain install uses the existing API key without opening a browser or exchanging a code', async (t) => {
  const { options, output } = await fixture(t)
  const requests = mockDevify(t, { direct: true })
  await run(['install', '--url', origin], {
    ...options,
    readToken: async () => credential,
    readCode: () => assert.fail('must not request a connection code')
  })
  assert.equal(requests.mock.callCount(), 4)
  assert.deepEqual(output, [{ installed: true, scopes: ['events:read'] }])
})

test('automatic installation completes native authorization before saving the Skill', async (t) => {
  const { skill, config, options, output } = await fixture(t)
  await run(['install', '--url', origin], {
    ...options,
    readTarget: () => assert.fail('automatic setup must not prompt for settings'),
    readToken: () => assert.fail('automatic setup must not prompt for credentials'),
    detectClient: async (home) => {
      assert.equal(home, options.home)
      return {
        skillDir: join(home, '.agents', 'skills'),
        async connect(url) {
          assert.equal(url, origin + '/api/mcp')
          await assert.rejects(stat(skill), { code: 'ENOENT' })
          return { authorization: 'native-oauth' }
        }
      }
    }
  })
  assert.deepEqual(output, [{ installed: true, authorization: 'native-oauth' }])
  assert.match(await readFile(skill, 'utf8'), /name: aimychats-cloud/)
  assert.equal(await readFile(config, 'utf8'), original)
})

test('only a confirmed expired credential gets a reauthorization message', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: 'invalid_token', reason: 'credential_expired' }, { status: 401 })
  )
  await assert.rejects(verify(origin + '/api/mcp', credential), /authorization has expired/)
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: 'invalid_token' }, { status: 401 })
  )
  await assert.rejects(verify(origin + '/api/mcp', credential), /could not verify/)
  fetch.mock.mockImplementation(async () => { throw new Error('network unavailable') })
  await assert.rejects(verify(origin + '/api/mcp', credential), /network unavailable/)
})
