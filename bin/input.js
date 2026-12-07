import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

async function prompt(question, hideInput = false) {
  const { stdin, stderr } = process
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!hideInput) stderr.write(chunk, encoding)
      callback()
    }
  })
  const terminal = createInterface({ input: stdin, output, terminal: true })
  const cancel = new AbortController()
  terminal.once('SIGINT', () => cancel.abort())
  terminal.once('close', () => cancel.abort())
  try {
    const answer = terminal.question(hideInput ? '' : question, {
      signal: cancel.signal
    })
    if (hideInput) stderr.write(question)
    return await answer
  } finally {
    terminal.close()
    if (hideInput) stderr.write('\n')
  }
}

export async function readSetting(question) {
  if (!process.stdin.isTTY) return undefined
  return (await prompt(question)).trim()
}

export function readConnectionCode() {
  return readSecret('One-time connection code (hidden): ')
}

export function readAccessToken() {
  return readSecret('Access token (hidden): ')
}

async function readSecret(question) {
  if (process.stdin.isTTY) {
    return prompt(question, true)
  }
  let value = ''
  for await (const chunk of process.stdin) {
    value += chunk.toString('utf8')
    if (value.length > 256) throw new Error('Invalid credential input.')
  }
  return value
}
