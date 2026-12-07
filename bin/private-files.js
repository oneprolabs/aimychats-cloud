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
