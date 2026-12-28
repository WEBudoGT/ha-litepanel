import { createServer, type IncomingMessage } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { z } from 'zod'
import QR from 'qrcode'
import { HA } from './ha.js'
import { Delivery } from './delivery.js'
import type { Logger } from './log.js'
import { Store, validate, encode, decode, hash } from './store.js'
import {
  allowed,
  peer,
  normalize,
  command,
  service,
  themes,
  types,
  risky,
  available,
  type Dashboard,
  type State
} from './policy.js'
type Options = {
  root: string
  dev?: string
  enabled: boolean
  trusted: string[]
  viewerOrigin?: string
  log?: Logger
}
const base = new URL('./public/', import.meta.url)
const icons = readdirSync(new URL('icons/', base)).map((s) => s.slice(0, -4))
const assets = new Map<string, Buffer>()
for (const f of [
  ...readdirSync(base).filter((f) => /\.(css|js|html|svg)$/.test(f)),
  ...icons.map((i) => 'icons/' + i + '.svg')
])
  assets.set('/' + f, readFileSync(new URL(f, base)))
const html = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function view(d: Dashboard, revision: string) {
  const { access, enabled, version, ...layout } = d
  const entities = Object.fromEntries(
    Object.entries(d.entities).map(([id, r]) => [id, { actions: r.actions, limits: r.limits }])
  )
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${html(d.name)}</title><link rel="icon" href="../icons/light.svg"><link rel="stylesheet" href="../view.css"><body class="viewer ${d.theme}"><header id="bar"><strong>${html(d.name)}</strong><nav id="tabs">${d.pages.map((p) => '<button>' + html(p.name) + '</button>').join('')}</nav><span id="connection">Connecting…</span><button id="hide-header" type="button" aria-controls="bar" aria-label="Hide header" title="Hide header"></button></header><button id="show-header" type="button" aria-controls="bar" aria-label="Show header" title="Show header"></button><main id="panel" data-config="${html(JSON.stringify({ ...layout, entities, revision }))}">${d.pages[0].cards.map(() => '<div class="lp-frame"></div>').join('')}</main><script src="../view.js"></script></body></html>`
}
function origin(req: IncomingMessage, admin: boolean, opts: Options) {
  const o = req.headers.origin
  if (!o) return false
  if (!admin && opts.viewerOrigin) return o === opts.viewerOrigin
  const host = (admin && !opts.dev && req.headers['x-forwarded-host']) || req.headers.host
  return o === 'http://' + host || o === 'https://' + host
}
async function body(req: IncomingMessage, max = 1100000) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    if ((size += chunk.length) > max) throw Error('Body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}
function fixedWindow(limit: number, period: number) {
  const buckets = new Map<string, { n: number; until: number }>()
  return (key: string) => {
    const now = Date.now()
    let b = buckets.get(key)
    if (!b || now > b.until) {
      if (buckets.size >= 4096) {
        for (const [k, v] of buckets) if (v.until < now) buckets.delete(k)
        if (buckets.size >= 4096) return false
      }
      b = { n: 0, until: now + period }
      buckets.set(key, b)
    }
    return ++b.n <= limit
  }
}
function validKey(d: Dashboard, key: string) {
  return !!key && Object.values(d.access.devices).includes(hash(key))
}
function session(d: Dashboard, req: IncomingMessage) {
  return (
    !d.access.require_device ||
    validKey(
      d,
      (req.headers.cookie || '')
        .split(';')
        .map((x) => x.trim())
        .find((x) => x.startsWith('lp_' + d.id + '='))
        ?.split('=')[1] || ''
    )
  )
}
export function ingressAdmin(addr: string, groups?: string | string[]) {
  return (
    normalize(addr) === '172.30.32.2' &&
    String(groups || '')
      .split(',')
      .includes('system-admin')
  )
}
export function panel(ha: HA, opts: Options) {
  const store = new Store(opts.root),
    wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false })
  const csrf = randomBytes(24).toString('hex')
  const loginChallenge = randomBytes(24).toString('hex')
  opts.log?.debug(
    `Loaded ${store.rows.size} dashboards with ${store.warnings.length} storage warnings`
  )
  if (store.warnings.length)
    opts.log?.warn('Dashboard recovery reported warnings. See editor Diagnostics.')
  type Client = {
    ws: WebSocket
    ip: string
    doc?: Dashboard
    last: number
    version: string
    error: string
    alive: boolean
    seq: number
    delivery?: Delivery
  }
  const clients = new Set<Client>(),
    index = new Map<string, Set<Client>>(),
    admins = new Set<Client>()
  const traffic = fixedWindow(200, 60000),
    messages = fixedWindow(60, 10000),
    login = fixedWindow(10, 60000)
  function send(c: Client, data: any) {
    if (c.ws.readyState !== WebSocket.OPEN) return
    if (c.ws.bufferedAmount > 1024 * 1024) return c.ws.terminate()
    c.ws.send(JSON.stringify(data))
  }
  function sendUpdate(c: Client, data: object) {
    send(c, { ...data, seq: ++c.seq })
    c.delivery?.track(c.seq)
  }
  function revoke(id: string) {
    for (const c of clients)
      if (c.doc?.id === id) {
        send(c, { type: 'changed' })
        c.ws.close(4003, 'Permissions changed')
      }
  }
  function stateFor(doc: Dashboard, id: string, s: State) {
    const r = doc.entities[id]
    if (!r.sensitive && risky(id, ha.info.get(id))) return { state: 'restricted', actions: [] }
    const state: State = { ...s, actions: available(id, s).filter((a) => r.actions.includes(a)) }
    // A tablet's wall clock may differ from the Home Assistant host.
    if (s.media_position_updated_at != null)
      state.media_position_age_ms = Math.max(0, Date.now() - s.media_position_updated_at)
    return state
  }
  function snapshot(c: Client) {
    if (!c.doc) return send(c, { type: 'catalog', online: ha.online, items: ha.catalog() })
    const d = c.doc,
      entities = Object.fromEntries(
        Object.keys(d.entities).map((id) => [
          id,
          stateFor(d, id, ha.states.get(id) || { state: 'unavailable' })
        ])
      )
    sendUpdate(c, {
      type: 'snapshot',
      receipts: c.delivery ? true : undefined,
      online: ha.online,
      entities,
      revision: store.rows.get(d.id)?.rev
    })
  }
  ha.on('status', (ok) => {
    for (const c of clients)
      if (ok) snapshot(c)
      else if (c.doc) sendUpdate(c, { type: 'offline' })
      else send(c, { type: 'offline' })
  })
  ha.on('state', (id: string, s: State) => {
    if (admins.size) {
      const meta = ha.info.get(id)
      for (const c of admins)
        send(c, {
          type: 'state',
          id,
          ...s,
          ...meta,
          risky: risky(id, meta),
          actions: available(id, s)
        })
    }
    for (const c of index.get(id) || [])
      if (c.doc) sendUpdate(c, { type: 'state', id, ...stateFor(c.doc, id, s) })
  })
  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.alive) {
        opts.log?.debug('WebSocket heartbeat timed out')
        c.ws.terminate()
      } else {
        c.alive = false
        c.ws.ping()
        if (c.doc && !c.delivery) send(c, { type: 'heartbeat', seq: c.seq })
      }
    }
  }, 30000)
  function connected(
    ws: WebSocket,
    ip: string,
    version: string,
    receipts: boolean,
    doc?: Dashboard
  ) {
    const c: Client = { ws, doc, ip, version, last: Date.now(), error: '', alive: true, seq: 0 }
    const receiptRate = fixedWindow(40, 10000)
    if (doc && receipts) {
      c.delivery = new Delivery(
        (beat) => send(c, { type: 'heartbeat', seq: c.seq, beat }),
        () => {
          if (ws.readyState !== WebSocket.OPEN || store.rows.get(doc.id)?.doc !== doc) return
          opts.log?.debug('Viewer delivery behind, sending fresh snapshot')
          snapshot(c)
        },
        () => {
          opts.log?.debug('Viewer application heartbeat timed out')
          ws.terminate()
        }
      )
    }
    clients.add(c)
    opts.log?.debug(doc ? 'Viewer connected' : 'Editor connected')
    const ids = Object.keys(doc?.entities || {})
    if (!doc) admins.add(c)
    for (const id of ids) {
      if (!index.has(id)) index.set(id, new Set())
      index.get(id)!.add(c)
    }
    ws.on('error', () => {
      c.error = 'Socket error'
    })
    ws.on('pong', () => {
      c.alive = true
      c.last = Date.now()
    })
    ws.on('close', () => {
      c.delivery?.close()
      clients.delete(c)
      opts.log?.debug(doc ? 'Viewer disconnected' : 'Editor disconnected')
      admins.delete(c)
      for (const id of ids) {
        const set = index.get(id)!
        set.delete(c)
        if (!set.size) index.delete(id)
      }
    })
    ws.on('message', async (raw, binary) => {
      if (!doc || binary || ws.readyState !== WebSocket.OPEN || store.rows.get(doc.id)?.doc !== doc)
        return ws.close(1008)
      let frame
      try {
        frame = JSON.parse(raw.toString())
      } catch {
        frame = null
      }
      c.last = Date.now()
      if (frame?.type === 'receipt') {
        if (!receiptRate(ip) || !c.delivery?.accept(frame)) ws.close(1008)
        return
      }
      if (!messages(ip)) return ws.close(1008)
      let requestId = 0
      try {
        const msg = command.parse(frame)
        requestId = msg.requestId
        const action = service(doc, msg, ha.states.get(msg.id), ha.info.get(msg.id))
        await ha.call(action)
        opts.log?.debug('Viewer action acknowledged by Home Assistant')
        send(c, { type: 'ack', requestId, ok: true })
      } catch {
        c.error = 'Action rejected or failed'
        opts.log?.debug('Viewer action rejected or failed')
        send(c, { type: 'ack', requestId, ok: false })
      }
    })
    snapshot(c)
  }
  async function api(path: string, b: any) {
    switch (path) {
      case '/api/save': {
        const doc = validate(b.doc)
        for (const [page, p] of doc.pages.entries())
          for (const [index, c] of p.cards.entries())
            if (c.icon && !icons.includes(c.icon))
              throw new z.ZodError([
                {
                  code: 'custom',
                  path: ['pages', page, 'cards', index, 'icon'],
                  message: 'Unknown icon ' + c.icon
                }
              ])
        for (const [id, r] of Object.entries(doc.entities))
          if (doc.enabled && !r.sensitive && risky(id, ha.info.get(id)))
            throw new z.ZodError([
              {
                code: 'custom',
                path: ['entities', id, 'sensitive'],
                message: 'Review sensitive or unclassified entity ' + id
              }
            ])
        const row = store.save(doc, b.previous, b.rev)
        if (b.previous) revoke(b.previous)
        opts.log?.debug(b.previous ? 'Dashboard updated' : 'Dashboard created')
        return row
      }
      case '/api/delete':
        store.remove(b.id, b.rev)
        revoke(b.id)
        opts.log?.debug('Dashboard deleted')
        return {}
      case '/api/export':
        return { yaml: encode(validate(b.doc)) }
      case '/api/import':
        return { doc: validate(decode(b.yaml)) }
      case '/api/key': {
        const key = randomBytes(24).toString('hex')
        return { key, hash: hash(key) }
      }
      case '/api/qr':
        return { data: await QR.toDataURL(z.string().max(500).parse(b.url), { width: 260 }) }
      case '/api/diagnostics':
        return {
          online: ha.online,
          last: ha.lastActivity,
          error: ha.lastError,
          warnings: store.warnings,
          viewers: [...clients]
            .filter((c) => c.doc)
            .map((c) => ({
              dashboard: c.doc!.id,
              ip: c.ip,
              version: c.version,
              last: c.last,
              delivery: c.delivery?.diagnostics(),
              error: c.error
            }))
        }
      default:
        throw Error('Unknown operation')
    }
  }
  function listener(admin: boolean) {
    function identify(req: IncomingMessage) {
      const addr = normalize(req.socket.remoteAddress!)
      if (admin) {
        if (!opts.dev) {
          if (!ingressAdmin(addr, req.headers['x-remote-user-groups'])) throw Error()
        } else if (
          (opts.dev !== 'compose' && !['127.0.0.1', '::1'].includes(addr)) ||
          !/^((localhost|127\.0\.0\.1)|\[::1\])(:\d+)?$/.test(req.headers.host || '')
        )
          throw Error()
        return addr
      }
      if (!opts.enabled) throw Error()
      return peer(addr, String(req.headers['x-forwarded-for'] || ''), opts.trusted)
    }
    const server = createServer(async (req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; base-uri 'none'; form-action 'self'; frame-ancestors ${admin ? "'self'" : "'none'"}`
      )
      function reply(status: number, data: string | Buffer, type = 'text/plain') {
        res.statusCode = status
        res.setHeader('Content-Type', type + '; charset=utf-8')
        if (data.length > 800 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
          res.setHeader('Content-Encoding', 'gzip')
          res.end(gzipSync(data))
        } else res.end(data)
      }
      const json = (x: unknown) => reply(200, JSON.stringify(x), 'application/json')
      const deny = () => reply(404, 'Not found')
      let ip
      try {
        ip = identify(req)
      } catch {
        return deny()
      }
      if (!traffic(ip)) return reply(429, 'Slow down')
      const path = req.url!.split('?')[0],
        get = req.method === 'GET'
      try {
        if (admin && get && path === '/api/init')
          return json({
            csrf,
            rows: [...store.rows.values()],
            themes,
            types,
            icons,
            enabled: opts.enabled,
            viewerOrigin: opts.viewerOrigin,
            warnings: store.warnings
          })
        if (
          admin &&
          req.method === 'POST' &&
          path.startsWith('/api/') &&
          req.headers['x-panel'] === csrf &&
          origin(req, true, opts)
        )
          return json(await api(path, JSON.parse(await body(req))))
        const asset = admin && path === '/' ? '/index.html' : path
        if (
          get &&
          assets.has(asset) &&
          (admin || ['/view.js', '/view.css'].includes(asset) || asset.startsWith('/icons/'))
        ) {
          const mime = asset.endsWith('.html')
            ? 'text/html'
            : asset.endsWith('.js')
              ? 'application/javascript'
              : asset.endsWith('.svg')
                ? 'image/svg+xml'
                : 'text/css'
          return reply(200, assets.get(asset)!, mime)
        }
        const id = !admin && /^\/d\/([a-z0-9-]+)$/.exec(path)?.[1]
        const d = id && store.rows.get(id)?.doc
        if (!d || !allowed(d, ip)) return deny()
        if (req.method === 'POST' && d.access.require_device && login(ip)) {
          const fields = new URLSearchParams(await body(req, 512))
          // Old Firefox form posts can omit Origin. Require the local challenge in that case.
          if (
            req.headers.origin ? !origin(req, false, opts) : fields.get('nonce') !== loginChallenge
          )
            return deny()
          const key = fields.get('key') || ''
          if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key) || !validKey(d, key))
            return reply(403, 'Invalid device key')
          res.setHeader(
            'Set-Cookie',
            'lp_' +
              d.id +
              '=' +
              key +
              '; Path=' +
              path +
              '; HttpOnly; SameSite=Strict; Max-Age=31536000' +
              ((opts.viewerOrigin || req.headers.origin)?.startsWith('https:') ? '; Secure' : '')
          )
          res.writeHead(303, { Location: path })
          return res.end()
        }
        if (!get) return deny()
        if (!session(d, req))
          return reply(
            200,
            '<!doctype html><meta name="viewport" content="width=device-width"><title>Device authorization</title><form method="post"><input type="hidden" name="nonce" value="' +
              loginChallenge +
              '"><label>Device key <input type="password" required name="key"></label><button>Connect</button></form>',
            'text/html'
          )
        return reply(200, view(d, store.rows.get(d.id)!.rev), 'text/html')
      } catch (e) {
        if (!admin) return deny()
        const error =
          e instanceof z.ZodError
            ? e.issues
                .slice(0, 4)
                .map((x) => x.path.join('.') + ' ' + x.message)
                .join(' · ')
            : e instanceof Error
              ? e.message
              : 'Invalid request'
        const issue = e instanceof z.ZodError ? e.issues[0] : undefined
        return reply(
          400,
          JSON.stringify({ error, path: issue?.path, message: issue?.message }),
          'application/json'
        )
      }
    })
    server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy())
      try {
        const ip = identify(req),
          path = req.url!.split('?')[0]
        if (!traffic(ip) || !origin(req, admin, opts) || clients.size >= 256) throw Error()
        const doc = store.rows.get(/^\/d\/([a-z0-9-]+)\/ws$/.exec(path)?.[1] || '')?.doc
        if (
          admin
            ? path !== '/live' || req.headers['sec-websocket-protocol'] !== csrf
            : !doc || !allowed(doc, ip) || !session(doc, req)
        )
          throw Error()
        const query = new URLSearchParams(req.url!.split('?')[1])
        const version = query.get('v')?.slice(0, 30) || 'unknown'
        wss.handleUpgrade(req, socket, head, (ws) =>
          connected(ws, ip, version, query.get('receipts') === '1', doc)
        )
      } catch {
        socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
      }
    })
    return server
  }
  const admin = listener(true),
    viewer = listener(false)
  return {
    store,
    admin,
    viewer,
    close() {
      clearInterval(heartbeat)
      ha.stop()
      for (const c of clients) c.ws.terminate()
      wss.close()
      admin.close()
      viewer.close()
    }
  }
}
