import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import sirv from 'sirv'
import { mlynarExample } from './configs'
import { createCalculatorMcp } from './mcp'

const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '127.0.0.1'
const staticDir = fileURLToPath(new URL('../dist/', import.meta.url))
const site = existsSync(staticDir) ? sirv(staticDir) : undefined
const example = JSON.stringify(mlynarExample, null, 2) + '\n'
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
/** MCP 返回的网页配置链接指向这里；网页另行部署时用 SITE_URL 指定。 */
const siteUrl = process.env.SITE_URL ?? `http://127.0.0.1:${port}/`
const mcpHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`])

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const path = req.url?.split('?', 1)[0]
  if (path === '/mcp') {
    if (!loopback.has(req.socket.remoteAddress ?? '') || !mcpHosts.has(req.headers.host ?? '') || req.headers.origin) {
      res.writeHead(403).end()
      return
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const mcp = createCalculatorMcp({ siteUrl })
    res.once('close', () => { void mcp.close() })
    try {
      await mcp.connect(transport)
      await transport.handleRequest(req, res)
    } catch (error) {
      console.error('MCP request failed', error)
      if (!res.headersSent) res.writeHead(500).end()
      else res.end()
    }
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  if (path === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('ok\n')
    return
  }
  if (path === '/examples/mlynar.json') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="mlynar-compare.json"' })
      .end(req.method === 'HEAD' ? undefined : example)
    return
  }
  const notFound = () => { res.writeHead(404).end() }
  if (site) site(req, res, notFound)
  else notFound()
}).listen(port, host, () => console.log(`Stronghold calculator listening on ${host}:${port}`))
