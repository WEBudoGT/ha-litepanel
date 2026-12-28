import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mock } from '../dist/mock.js'
import { HA, project } from '../dist/ha.js'
import { includes, peer, allowed, command, service, available } from '../dist/policy.js'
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
test('media projection limits text and drops content IDs, artwork and invalid readings', () => {
  const state = project({
    entity_id: 'media_player.desk',
    state: 'playing',
    attributes: {
      media_title: 'x'.repeat(200),
      media_artist: 'Artist',
      media_album_name: 'Album',
      media_duration: 72.5,
      media_position: -1,
      volume_level: 1.2,
      is_volume_muted: 'false',
      entity_picture: '/private',
      media_content_id: 'secret',
      source_list: ['secret']
    }
  })
  assert.deepEqual(state, {
    state: 'playing',
    media_title: 'x'.repeat(160),
    media_artist: 'Artist',
    media_album_name: 'Album',
    media_duration: 72
  })
})
test('media timestamps are normalized to milliseconds only for valid positions', () => {
  const projectAt = (at, position = 30) =>
    project({
      entity_id: 'media_player.demo',
      state: 'playing',
      attributes: { media_position: position, media_position_updated_at: at }
    })
  const at = '2026-12-28T10:23:45.678900+00:00'
  assert.equal(projectAt(at).media_position_updated_at, Date.UTC(2026, 11, 28, 10, 23, 45, 678))
  assert.equal(projectAt(at, -1).media_position_updated_at, undefined)
  assert.equal(projectAt('invalid').media_position_updated_at, undefined)
  assert.equal(projectAt(123).media_position_updated_at, undefined)
})
test('media commands require a grant and current HA feature, with server-derived mute state', () => {
  const id = 'media_player.desk',
    meta = { platform: 'test' }
  const check = (action, features, grants = [action], extra = {}, value) =>
    service(
      { entities: { [id]: { actions: grants } } },
      { id, action, value },
      { state: 'playing', supported_features: features, ...extra },
      meta
    )
  assert.deepEqual(available(id, { state: 'on', supported_features: 4 }), [
    'volume_down',
    'volume_up'
  ])
  for (const [action, bit] of Object.entries({
    media_play: 16384,
    media_pause: 1,
    media_previous_track: 16,
    media_next_track: 32,
    volume_down: 1024,
    volume_up: 1024,
    volume_mute: 8
  })) {
    const extra = { is_volume_muted: false }
    assert.equal(check(action, bit, undefined, extra).service, action)
    assert.throws(() => check(action, 0, undefined, extra))
    assert.throws(() => check(action, bit, [], extra))
    assert.throws(() => check(action, bit, undefined, extra, 1))
  }
  assert.throws(() => check('play_media', 512))
  assert.throws(() => check('volume_mute', 8))
  assert.deepEqual(check('volume_mute', 8, undefined, { is_volume_muted: true }).service_data, {
    is_volume_muted: false
  })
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
  assert.throws(() => check('cover.blinds', 'stop_cover', undefined, { supported_features: 4 }))
  assert.equal(
    check('cover.blinds', 'stop_cover', undefined, { supported_features: 8 }).service,
    'stop_cover'
  )
  assert.throws(() => check('cover.blinds', 'set_cover_position', 0, { supported_features: 8 }))
  assert.throws(() => check('cover.garage', 'set_cover_position', 50, { supported_features: 4 }))
  for (const value of [undefined, -1, 101, 25.5])
    assert.throws(() =>
      check('cover.blinds', 'set_cover_position', value, { supported_features: 4 })
    )
  for (const position of [0, 55, 100])
    assert.deepEqual(
      check('cover.blinds', 'set_cover_position', position, { supported_features: 4 }).service_data,
      { position }
    )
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
