import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { z } from 'zod'
import { HA } from './ha.js'
import { panel } from './server.js'
import { network } from './policy.js'
import { atomic } from './store.js'
import { createLogger } from './log.js'
const env = process.env,
  supervised = !!env.SUPERVISOR_TOKEN
const root = env.DATA_DIR || '/data'
const dev = supervised ? undefined : env.LITE_DEV
if (!supervised && !['local', 'compose'].includes(dev || ''))
  throw Error('Supervisor credentials missing. Use the documented development entry point.')
mkdirSync(root, { recursive: true, mode: 0o700 })
const options = z
  .object({
    debug_logging: z.boolean().default(false),
    viewer_enabled: z.boolean().default(false),
    trusted_proxies: z.array(network).default([]),
    viewer_origin: z
      .string()
      .refine((s) => !s || (/^https?:\/\//.test(s) && new URL(s).origin === s))
      .nullish()
  })
  .parse(
    supervised
      ? JSON.parse(readFileSync(join(root, 'options.json'), 'utf8'))
      : {
          debug_logging: env.DEBUG_LOGGING === '1',
          viewer_enabled: env.VIEWER_ENABLED === '1',
          trusted_proxies: env.TRUSTED_PROXIES?.split(',').filter(Boolean),
          viewer_origin: env.VIEWER_ORIGIN
        }
  )
const settings = join(root, 'settings.yaml'),
  data = stringify({ version: 1, ...options })
if (existsSync(settings) && readFileSync(settings, 'utf8') !== data)
  atomic(settings + '.bak', readFileSync(settings, 'utf8'))
atomic(settings, data)
const token = supervised ? env.SUPERVISOR_TOKEN : env.HA_TOKEN
const url = supervised ? 'ws://supervisor/core/websocket' : env.HA_URL
if (
  !url ||
  (!token && !['ws://mock:8123/api/websocket', 'ws://127.0.0.1:18123/api/websocket'].includes(url))
)
  throw Error('Provide HA_URL and HA_TOKEN')
const endpoint = new URL(url)
if (endpoint.protocol === 'http:') endpoint.protocol = 'ws:'
if (endpoint.protocol === 'https:') endpoint.protocol = 'wss:'
if (endpoint.pathname === '/') endpoint.pathname = '/api/websocket'
const log = createLogger(options.debug_logging)
const ha = new HA(endpoint.href, endpoint.hostname === 'mock' ? '' : token || '', undefined, log)
const app = panel(ha, {
  log,
  dev,
  root,
  enabled: options.viewer_enabled,
  trusted: options.trusted_proxies,
  viewerOrigin: options.viewer_origin || undefined
})
const bindAddress = dev === 'local' ? '127.0.0.1' : '::'
app.admin.listen(8099, bindAddress, () => log.info('Admin listener ready on port 8099'))
if (options.viewer_enabled) {
  const port = dev === 'local' ? 8090 : 8080
  app.viewer.listen(port, bindAddress, () => log.info(`Viewer listener ready on port ${port}`))
} else log.info('Viewer listener disabled')
ha.start()
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    log.info('Stopping HA-LitePanel')
    app.close()
    setTimeout(() => process.exit(0), 2000).unref()
  })
