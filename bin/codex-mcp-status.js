import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const scopesByTool = {
  list_todos: 'todos:read',
  list_reports: 'reports:read',
  list_events: 'events:read'
}

export function verifyCodexTools(name, { cwd, env }) {
  const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
    cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true
  })
  const lines = createInterface({ input: child.stdout })
  const send = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  const result = new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Codex could not verify the AIMyChats MCP tools.'))
    child.once('error', fail)
    child.stdin.once('error', fail)
    child.once('exit', fail)
    const timer = setTimeout(fail, 25_000)
    child.once('close', () => clearTimeout(timer))
    lines.on('line', line => {
      let response
      try {
        response = JSON.parse(line)
      } catch {
        return
      }
      if (response.id === 1 && response.result) {
        send({ method: 'initialized' })
        send({ id: 2, method: 'mcpServerStatus/list', params: { serverName: name, detail: 'toolsAndAuthOnly' } })
      } else if (response.id === 2 && response.result) {
        const server = response.result.data?.find(server => server.name === name)
        const scopes = Object.values(server?.tools ?? {}).flatMap(tool =>
          Object.hasOwn(scopesByTool, tool?.name) ? [scopesByTool[tool.name]] : []
        )
        if (server?.authStatus === 'oAuth' && scopes.length) resolve([...new Set(scopes)])
        else fail()
      } else if ((response.id === 1 || response.id === 2) && response.error) {
        fail()
      }
    })
    send({
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'aimychats-cloud-installer', version: '0.1.1' } }
    })
  })
  return result.finally(() => {
    lines.close()
    child.stdin.destroy()
    child.kill()
  })
}
