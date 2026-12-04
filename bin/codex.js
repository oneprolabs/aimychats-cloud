import {
  access,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  unlink
} from 'node:fs/promises'
import { constants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, stringify } from 'smol-toml'

const key = 'aimychats-cloud-direct'
const start = '# BEGIN AIMyChats Cloud installer'
const end = '# END AIMyChats Cloud installer'

async function readLocal(path) {
  try {
    if (!(await lstat(path)).isFile()) {
      throw new Error('Use a regular private configuration file.')
    }
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export async function atomicWrite(path, text, original) {
  const tmp = join(dirname(path), '.' + randomUUID() + '.tmp')
  const file = await open(tmp, 'wx', 0o600)
  try {
    try {
      await file.writeFile(text)
    } finally {
      await file.close()
    }
    if ((await readLocal(path)) !== original) {
      throw new Error('Local files changed during installation. Retry.')
    }
    await rename(tmp, path)
  } finally {
    await unlink(tmp).catch(() => {})
  }
}

export async function prepareFile(path) {
  const parent = dirname(path)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  await access(parent, constants.W_OK)
  return readLocal(path)
}

export function configureCodex(text, url, token) {
  const original = text ?? ''
  let config
  try {
    config = parse(original)
  } catch {
    throw new Error(
      'Codex configuration could not be parsed. Correct it before installing.'
    )
  }

  const current = config.mcp_servers?.[key]
  const begin = original.indexOf(start)
  const finish = original.indexOf(end)
  if (current && (current.url !== url || begin < 0 || finish < begin)) {
    throw new Error(
      'An existing connection requires the native setup instructions.'
    )
  }
  if (!current && (begin !== -1 || finish !== -1)) {
    throw new Error('The managed connection block could not be read.')
  }
  const entry = {
    ...current,
    url,
    http_headers: { ...current?.http_headers, Authorization: 'Bearer ' + token }
  }
  const block =
    start +
    '\n' +
    stringify({ mcp_servers: { [key]: entry } }).trimEnd() +
    '\n' +
    end
  const updated = current
    ? original.slice(0, begin) + block + original.slice(finish + end.length)
    : original + (original ? '\n\n' : '') + block + '\n'

  const expected = {
    ...config,
    mcp_servers: { ...config.mcp_servers, [key]: entry }
  }
  try {
    if (isDeepStrictEqual(parse(updated), expected)) return updated
  } catch {
    // A valid edit must preserve the rest of the parsed configuration.
  }
  throw new Error(
    'Use the native setup instructions to preserve existing Codex settings.'
  )
}
