import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mock } from '../dist/mock.js'
import { HA, project } from '../dist/ha.js'
import { includes, peer, allowed, command, service } from '../dist/policy.js'
test('IP chains and default deny', () => {
  assert.ok(includes('::ffff:10.0.1.2', '10.0.1.0/24'))
  assert.ok(includes('2001:db8::123', '2001:db8::/32'))
  assert.equal(peer('10.1.1.1', '1.2.3.4', []), '10.1.1.1')
  assert.equal(peer('::1', '1.2.3.4, 10.0.1.2', ['::1']), '10.0.1.2')
  assert.ok(
    !allowed({ enabled: true, access: { allowed_ips: [], allowed_networks: [] } }, '127.0.0.1')
  )
})
test('only supported bounded actions, no raw attributes', () => {
  const id = 'light.a',
    s = project({ entity_id: id, state: 'on', attributes: { brightness: 44, secret: 1 } })
  assert.equal(s.secret, undefined)
  const d = { entities: { [id]: { actions: ['brightness'], limits: { max_brightness: 150 } } } }
  const m = { type: 'action', id, action: 'brightness', value: 80, requestId: 1 }
  const meta = { platform: 'test' }
  assert.equal(service(d, m, s, meta).service, 'turn_on')
  for (const value of [-1, 1.5, 151, 256]) assert.throws(() => service(d, { ...m, value }, s, meta))
  assert.throws(() => service(d, m, s, { platform: 'template' }))
  assert.throws(() => command.parse({ ...m, target: 'all' }))
  assert.throws(() => command.parse({ ...m, value: '100' }))
})
test('HA reconnect restores subscription and snapshot', { timeout: 5000 }, async (t) => {
  const m = mock()
  await once(m.server, 'listening')
  const ha = new HA('ws://127.0.0.1:' + m.server.address().port + '/api/websocket', '')
  t.after(() => {
    ha.stop()
    m.close()
  })
  ha.start()
  assert.deepEqual(await once(ha, 'status'), [true])
  assert.equal(ha.info.get('light.pendant').area, 'Main floor')
  for (const socket of m.server.clients) socket.terminate()
  await once(ha, 'status')
  m.update('switch.coffee', 'on')
  await once(ha, 'status')
  assert.equal(ha.states.get('switch.coffee').state, 'on')
  m.update('switch.coffee', 'off')
  assert.equal((await once(ha, 'state'))[1].state, 'off')
  assert.equal(m.server.clients.size, 1)
})
test('sensitive decisions and climate, cover and fan capabilities', () => {
  const check = (id, action, value, s, approved = false) =>
    service(
      { entities: { [id]: { sensitive: approved, actions: [action], limits: {} } } },
      { id, action, value },
      { state: 'on', ...s },
      { platform: 'demo' }
    )
  assert.throws(() => check('cover.garage', 'open_cover', undefined, { supported_features: 1 }))
  assert.equal(
    check('cover.garage', 'open_cover', undefined, { supported_features: 1 }, true).service,
    'open_cover'
  )
  assert.throws(() => check('cover.blinds', 'close_cover', undefined, { supported_features: 1 }))
  assert.throws(() => check('fan.room', 'percentage', 50, { supported_features: 0 }))
  assert.equal(
    check('fan.room', 'percentage', 50, { supported_features: 1 }).service,
    'set_percentage'
  )
  assert.throws(() => check('climate.hall', 'set_temperature', 29, { supported_features: 1 }))
  assert.throws(() =>
    check('climate.hall', 'set_temperature', 19, { supported_features: 1, min_temp: 20 })
  )
  assert.throws(() => check('switch.coffee', 'turn_on', undefined, { state: 'unavailable' }))
})
