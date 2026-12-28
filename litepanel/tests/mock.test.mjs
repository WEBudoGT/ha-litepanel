import test from 'node:test'
import assert from 'node:assert/strict'
import { mock } from '../dist/mock.js'
import { once } from 'node:events'
import { WebSocket } from 'ws'
test('mock speaks HA auth and discovery', async (t) => {
  const m = mock()
  t.after(() => m.close())
  await once(m.server, 'listening')
  const s = new WebSocket('ws://127.0.0.1:' + m.server.address().port + '/api/websocket')
  const read = async () => JSON.parse((await once(s, 'message'))[0])
  assert.equal((await read()).type, 'auth_required')
  s.send('{"type":"auth"}')
  assert.equal((await read()).type, 'auth_ok')
  s.send('{"type":"get_states","id":1}')
  assert.ok((await read()).result.length >= 30)
})
