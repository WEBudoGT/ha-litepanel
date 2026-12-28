import { once } from 'node:events'
import { WebSocket } from 'ws'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { hash } from '../dist/store.js'
import { createLogger } from '../dist/log.js'
async function connect(url, origin, headers = {}, query = '') {
  const ws = new WebSocket(url.replace('http', 'ws') + '/ws' + query, { origin, headers })
  const queue = [],
    waiting = []
  ws.on('message', (raw) => {
    const x = JSON.parse(raw.toString())
    if (waiting.length) waiting.shift()(x)
    else queue.push(x)
  })
  await once(ws, 'open')
  return {
    ws,
    read: () => (queue.length ? queue.shift() : new Promise((resolve) => waiting.push(resolve)))
  }
}
test(
  'heartbeats report only the updates authorized for each viewer',
  { timeout: 5000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] })
    const f = await fixture()
    t.after(f.close)
    const first = await connect(f.viewer + '/d/living-room', f.viewer)
    const second = await connect(f.viewer + '/d/living-room', f.viewer)
    const other = await connect(f.viewer + '/d/benchmark', f.viewer)
    for (const client of [first, second, other]) assert.equal((await client.read()).seq, 1)
    f.m.update('light.pendant', 'on', { brightness: 25 })
    for (const client of [first, second]) {
      const state = await client.read()
      assert.equal(state.type, 'state')
      assert.equal(state.seq, 2)
      assert.equal(state.brightness, 25)
    }
    t.mock.timers.tick(30000)
    for (const client of [first, second])
      assert.deepEqual(await client.read(), { type: 'heartbeat', seq: 2 })
    assert.deepEqual(await other.read(), { type: 'heartbeat', seq: 1 })
    assert.equal(f.m.calls.length, 0)
  }
)
test(
  'receipts cannot carry actions, acknowledge unsent data or flood a socket',
  { timeout: 5000 },
  async (t) => {
    const f = await fixture()
    t.after(f.close)
    for (const bad of [
      { seq: 2 },
      { seq: 1, action: 'turn_on', id: 'light.pendant' },
      { seq: 1, beat: 1 },
      { seq: '1' },
      null
    ]) {
      const { ws, read } = await connect(f.viewer + '/d/living-room', f.viewer, {}, '?receipts=1')
      assert.equal((await read()).receipts, true)
      const closing = once(ws, 'close')
      if (bad) ws.send(JSON.stringify({ type: 'receipt', ...bad }))
      else for (let i = 0; i < 41; i++) ws.send(JSON.stringify({ type: 'receipt', seq: 1 }))
      assert.equal((await closing)[0], 1008)
    }
    assert.equal(f.m.calls.length, 0)
  }
)
test('cover position requires its own grant and current device support', async (t) => {
  const f = await fixture()
  t.after(f.close)
  const row = f.app.store.rows.get('living-room')
  const doc = structuredClone(row.doc)
  const id = 'cover.shades'
  doc.entities[id] = { actions: ['open_cover', 'close_cover', 'stop_cover'] }
  const wide = f.app.store.save(doc, doc.id, row.rev)
  const open = () => connect(f.viewer + '/d/living-room', f.viewer)
  const first = await open()
  assert.equal((await first.read()).entities[id].current_position, 65)
  const request = JSON.stringify({
    type: 'action',
    id,
    action: 'set_cover_position',
    value: 0,
    requestId: 1
  })
  first.ws.send(request)
  assert.equal((await first.read()).ok, false)
  first.ws.close()
  doc.entities[id].actions.push('set_cover_position')
  f.app.store.save(doc, doc.id, wide.rev)
  const { ws, read } = await open()
  await read()
  ws.send(request)
  const updates = [await read(), await read()]
  assert.equal(updates.find((m) => m.type === 'state').current_position, 0)
  assert.equal(updates.find((m) => m.type === 'ack').ok, true)
  assert.deepEqual(f.m.calls[0].service_data, { position: 0 })
  f.m.update(id, 'open', { supported_features: 11, current_position: 120 })
  const state = await read()
  assert.equal(state.current_position, undefined)
  assert.deepEqual(state.actions, ['open_cover', 'stop_cover', 'close_cover'])
  ws.send(request)
  assert.equal((await read()).ok, false)
  assert.equal(f.m.calls.length, 1)
})
test('media capabilities narrow grants on the live socket and never relay arbitrary media', async (t) => {
  const f = await fixture()
  t.after(f.close)
  const row = f.app.store.rows.get('living-room')
  const doc = structuredClone(row.doc)
  const id = 'media_player.estudio'
  doc.entities[id].actions = ['media_pause', 'volume_mute']
  f.app.store.save(doc, doc.id, row.rev)
  const { ws, read } = await connect(f.viewer + '/d/living-room', f.viewer)
  const player = (await read()).entities[id]
  assert.equal(player.media_title, 'Luz de tarde')
  assert.equal(player.media_content_id, undefined)
  assert.deepEqual(player.actions, ['media_pause', 'volume_mute'])
  const send = (action) => ws.send(JSON.stringify({ type: 'action', requestId: 3, id, action }))
  send('media_next_track')
  assert.equal((await read()).ok, false)
  f.m.update(id, 'playing', { supported_features: 8 })
  assert.deepEqual((await read()).actions, ['volume_mute'])
  send('media_pause')
  assert.equal((await read()).ok, false)
  assert.equal(f.m.calls.length, 0)
  send('volume_mute')
  const messages = [await read(), await read()]
  assert.equal(messages.find((m) => m.type === 'state').is_volume_muted, true)
  assert.equal(messages.find((m) => m.type === 'ack').ok, true)
  assert.deepEqual(f.m.calls[0].service_data, { is_volume_muted: true })
})
test('debug mode reports app activity without logging viewer payloads', async (t) => {
  const lines = []
  createLogger(false, (line) => lines.push(line)).debug('Disabled')
  assert.deepEqual(lines, [])
  const f = await fixture({ log: createLogger(true, (line) => lines.push(line)) })
  t.after(f.close)
  assert.ok(lines.some((line) => line.includes('[INFO] Home Assistant connected')))
  assert.ok(lines.some((line) => line.includes('[DEBUG] State synchronized')))
  const { ws, read } = await connect(f.viewer + '/d/living-room', f.viewer)
  await read()
  ws.send(JSON.stringify({ type: 'action', secret: 'private-test-marker' }))
  assert.equal((await read()).ok, false)
  assert.ok(lines.some((line) => line.includes('[DEBUG] Viewer connected')))
  assert.ok(lines.some((line) => line.includes('[DEBUG] Viewer action rejected')))
  assert.ok(!lines.join('\n').includes('private-test-marker'))
})
test(
  'listener isolation, upgrade policy, command relay, redaction, revocation',
  { timeout: 8000 },
  async (t) => {
    const { admin, viewer, app, m, close } = await fixture()
    t.after(close)
    const url = viewer + '/d/living-room'
    for (const path of [
      '/',
      '/api/init',
      '/api/save',
      '/index.html',
      '/admin.js',
      '/d/foo',
      '/d/%2e%2e/admin.js'
    ])
      assert.equal((await fetch(viewer + path)).status, 404)
    const html = await (await fetch(url)).text()
    for (const secret of ['allowed_ips', 'secret', '127.0.0.1', 'switch.virtual', 'sensor.room_1'])
      assert.ok(!html.includes(secret))
    const row = app.store.rows.get('living-room')
    const locked = structuredClone(row.doc)
    locked.id = 'other'
    locked.access.allowed_ips = ['10.0.0.1']
    app.store.save(locked)
    assert.equal(
      (await fetch(viewer + '/d/other', { headers: { 'x-forwarded-for': '10.0.0.1' } })).status,
      404
    )
    await assert.rejects(connect(viewer + '/d/other', viewer))
    await assert.rejects(connect(url, 'https://wrong.invalid'))
    const { ws, read } = await connect(url, viewer)
    const snapshot = await read()
    assert.equal(snapshot.type, 'snapshot')
    assert.deepEqual(Object.keys(snapshot.entities), Object.keys(row.doc.entities))
    assert.ok(!JSON.stringify(snapshot).includes('never-send'))
    const action = {
      type: 'action',
      requestId: 10,
      id: 'light.pendant',
      action: 'brightness',
      value: 150
    }
    for (const bad of [
      { value: 256 },
      { value: '150' },
      { target: 'all' },
      { id: 'sensor.humidity' },
      { id: 'light.corner' },
      { action: 'toggle' }
    ]) {
      ws.send(JSON.stringify({ ...action, ...bad }))
      assert.equal((await read()).ok, false)
    }
    assert.equal(m.calls.length, 0)
    m.update('sensor.room_1', '876')
    ws.send(JSON.stringify(action))
    const both = [await read(), await read()]
    assert.ok(both.find((x) => x.type === 'ack').ok)
    assert.equal(both.find((x) => x.type === 'state').brightness, 150)
    assert.deepEqual(m.calls[0].target, { entity_id: 'light.pendant' })
    assert.equal(m.calls[0].service_data.brightness, 150)
    m.states.get(action.id).fail = true
    ws.send(JSON.stringify(action))
    assert.equal((await read()).ok, false)
    const init = await (await fetch(admin + '/api/init')).json()
    row.doc.access.allowed_ips = []
    const closed = once(ws, 'close')
    const resp = await fetch(admin + '/api/save', {
      method: 'POST',
      headers: { origin: admin, 'x-panel': init.csrf },
      body: JSON.stringify({ previous: row.doc.id, rev: row.rev, doc: row.doc })
    })
    assert.equal(resp.status, 200, await resp.text())
    assert.equal((await closed)[0], 4003)
    await assert.rejects(connect(url, viewer))
  }
)
test(
  'device binding, no unauthorized upgrades or oversized messages',
  { timeout: 5000 },
  async (t) => {
    const { viewer, app, close } = await fixture()
    t.after(close)
    const d = app.store.rows.get('living-room').doc
    d.access.require_device = true
    d.access.devices.panel = hash('local-test-only')
    const url = viewer + '/d/living-room'
    await assert.rejects(connect(url, viewer))
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: viewer },
      body: 'key=local-test-only'
    })
    assert.equal(res.status, 303)
    const { ws } = await connect(url, viewer, {
      cookie: res.headers.get('set-cookie').split(';')[0]
    })
    ws.send('x'.repeat(1025))
    assert.equal((await once(ws, 'close'))[0], 1009)
  }
)
test('Supervisor mode rejects local admin and disabled viewer', async (t) => {
  const f = await fixture({ dev: undefined, enabled: false })
  t.after(f.close)
  assert.equal(
    (await fetch(f.admin + '/api/init', { headers: { 'x-forwarded-for': '172.30.32.2' } })).status,
    404
  )
  assert.equal((await fetch(f.viewer + '/d/living-room')).status, 404)
})
test(
  'reject untrusted origins, limit bursts and escape dashboard text',
  { timeout: 5000 },
  async (t) => {
    const f = await fixture()
    t.after(f.close)
    const row = f.app.store.rows.get('living-room')
    row.doc.name = '"><script>alert(1)</script>'
    const html = await (await fetch(f.viewer + '/d/living-room')).text()
    assert.ok(!html.includes(row.doc.name))
    const { csrf } = await (await fetch(f.admin + '/api/init')).json()
    const bad = await fetch(f.admin + '/api/delete', {
      method: 'POST',
      headers: { origin: 'http://example.invalid', 'x-panel': csrf },
      body: '{}'
    })
    assert.equal(bad.status, 404)
    const { ws } = await connect(f.viewer + '/d/living-room', f.viewer)
    const closed = once(ws, 'close')
    for (let i = 0; i < 62; i++) ws.send('{}')
    assert.equal((await closed)[0], 1008)
  }
)
test('trusted proxies select the first untrusted hop and respect public origin', async (t) => {
  const f = await fixture({ trusted: ['127.0.0.1'], viewerOrigin: 'https://tablet.home' })
  t.after(f.close)
  const url = f.viewer + '/d/living-room'
  const headers = { 'x-forwarded-for': '127.0.0.1, 192.0.2.2' }
  assert.equal((await fetch(url, { headers })).status, 404)
  await assert.rejects(connect(url, 'https://tablet.home', headers))
  await assert.rejects(connect(url, f.viewer))
  const { ws } = await connect(url, 'https://tablet.home')
  ws.close()
})
