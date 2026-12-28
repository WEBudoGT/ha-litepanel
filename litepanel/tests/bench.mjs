import { fixture } from './fixture.mjs'
import { get } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const f = await fixture()
try {
  const sizes = {}
  for (const path of [
    'd/benchmark',
    'view.js',
    'view.css',
    'icons/sensor.svg',
    'icons/light.svg'
  ]) {
    const req = get(f.viewer + '/' + path, { headers: { 'accept-encoding': 'gzip' } })
    const [res] = await once(req, 'response')
    assert.equal(res.statusCode, 200)
    let size = 0
    for await (const buf of res) size += buf.length
    sizes[path] = size
  }
  const socket = new WebSocket(f.viewer.replace('http', 'ws') + '/d/benchmark/ws?receipts=1', {
    origin: f.viewer
  })
  const [raw] = await once(socket, 'message')
  const confirm = (frame) =>
    socket.send(JSON.stringify({ type: 'receipt', seq: JSON.parse(frame).seq }))
  assert.equal(JSON.parse(raw).receipts, true)
  confirm(raw)
  assert.equal(Object.keys(JSON.parse(raw).entities).length, 30)
  sizes.snapshot = raw.length
  f.m.update('sensor.room_1', '25')
  const [event] = await once(socket, 'message')
  confirm(event)
  const total = Object.values(sizes).reduce((a, b) => a + b)
  const start = process.cpuUsage(),
    t = performance.now()
  await wait(5000)
  const cpu = process.cpuUsage(start)
  console.log({
    runtime: process.version,
    platform: process.platform,
    arch: process.arch,
    sizes,
    total,
    update: event.length,
    sockets: f.m.server.clients.size,
    rssMiB: (process.memoryUsage().rss / 1048576).toFixed(2),
    cpuPercent: ((cpu.user + cpu.system) / 10 / (performance.now() - t)).toFixed(2)
  })
  assert.ok(sizes['view.js'] < 50000 && sizes['view.css'] < 30000 && total < 200000)
  socket.terminate()
} finally {
  f.close()
}
