import { WebSocketServer, WebSocket } from 'ws'
import { pathToFileURL } from 'node:url'
export function mock(port = 0, host = '127.0.0.1') {
  const server = new WebSocketServer({ port, host, path: '/api/websocket' })
  const states = new Map<string, any>(),
    subscribers = new Map<WebSocket, number>()
  function add(entity_id: string, state: string, attributes: object = {}) {
    states.set(entity_id, {
      entity_id,
      state,
      attributes: { friendly_name: entity_id.split('.')[1].replaceAll('_', ' '), ...attributes }
    })
  }
  add('light.pendant', 'on', {
    brightness: 170,
    supported_color_modes: ['brightness'],
    secret: 'never-send'
  })
  add('light.corner', 'off', { supported_color_modes: ['onoff'] })
  add('light.read_only', 'off', { supported_color_modes: ['onoff'] })
  add('media_player.estudio', 'playing', {
    supported_features: 16384 | 1 | 16 | 32 | 1024 | 8,
    volume_level: 0.35,
    is_volume_muted: false,
    media_title: 'Luz de tarde',
    media_artist: 'Río Claro',
    media_album_name: 'Horizonte',
    media_position: 76,
    media_duration: 223,
    media_content_id: 'never-send'
  })
  add('switch.coffee', 'off')
  add('fan.ceiling', 'on', { supported_features: 49, percentage: 50 })
  add('climate.hall', 'heat', {
    temperature: 21,
    current_temperature: 20,
    min_temp: 15,
    max_temp: 30,
    supported_features: 1
  })
  add('cover.shades', 'open', { supported_features: 15, current_position: 65 })
  add('cover.garage', 'closed', { device_class: 'garage', supported_features: 11 })
  add('sensor.temperature', '22.5', { unit_of_measurement: '°C' })
  add('sensor.humidity', '54', { unit_of_measurement: '%' })
  add('weather.home', 'sunny', { temperature: 24, temperature_unit: '°C', humidity: 61 })
  add('binary_sensor.window', 'off')
  add('button.chime', 'unknown')
  add('switch.virtual', 'off')
  for (let i = 1; i <= 30; i++)
    add('sensor.room_' + i, String(17 + i / 4), { unit_of_measurement: '°C' })
  const calls: any[] = []
  function update(id: string, state: string, attrs: object = {}) {
    const item = states.get(id)
    item.state = state
    Object.assign(item.attributes, attrs)
    for (const [socket, sub] of subscribers)
      socket.send(
        JSON.stringify({
          type: 'event',
          id: sub,
          event: { event_type: 'state_changed', data: { entity_id: id, new_state: item } }
        })
      )
  }
  server.on('connection', (socket) => {
    const send = (m: object) => socket.send(JSON.stringify(m))
    send({ type: 'auth_required' })
    socket.on('error', () => {})
    socket.on('close', () => subscribers.delete(socket))
    socket.on('message', (raw) => {
      let msg
      try {
        msg = JSON.parse(raw.toString())
      } catch {
        return socket.close()
      }
      if (!msg) return socket.close()
      const { type, id, service, service_data: d, target } = msg
      const reply = (result: any = null, success = true) =>
        send({ type: 'result', id, result, success })
      switch (type) {
        case 'auth':
          return send({ type: 'auth_ok' })
        case 'get_states':
          return reply([...states.values()])
        case 'subscribe_events':
          subscribers.set(socket, id)
          return reply()
        case 'config/area_registry/list':
          return reply([{ area_id: 'main', name: 'Main floor' }])
        case 'config/device_registry/list':
          return reply([{ id: 'hub', name: 'Demo bridge', area_id: 'main' }])
        case 'config/entity_registry/list':
          return reply(
            [...states.keys()].map((entity_id) => ({
              entity_id,
              device_id: 'hub',
              platform: entity_id === 'switch.virtual' ? 'template' : 'mock'
            }))
          )
        case 'call_service': {
          calls.push(msg)
          const key = target?.entity_id,
            item = states.get(key)
          if (!item || item.fail) return reply(null, false)
          reply()
          if (item.silent) return
          if (
            service === 'set_cover_position' ||
            service === 'open_cover' ||
            service === 'close_cover'
          ) {
            const position =
              service === 'set_cover_position' ? d.position : service === 'open_cover' ? 100 : 0
            return update(key, position ? 'open' : 'closed', { current_position: position })
          }
          if (service === 'volume_up' || service === 'volume_down') {
            const level = item.attributes.volume_level + (service === 'volume_up' ? 0.05 : -0.05)
            return update(key, item.state, { volume_level: Math.max(0, Math.min(1, level)) })
          }
          if (service === 'media_next_track' || service === 'media_previous_track')
            return update(key, 'playing', {
              media_title: service === 'media_next_track' ? 'Niebla azul' : 'Luz de tarde',
              media_position: 0
            })
          const statesByService: Record<string, string> = {
            media_play: 'playing',
            media_pause: 'paused',
            turn_on: 'on',
            turn_off: 'off',
            open_cover: 'open',
            close_cover: 'closed',
            press: new Date().toISOString(),
            set_percentage: 'on'
          }
          update(key, statesByService[service] || item.state, d)
          return
        }
        default:
          reply(null, false)
      }
    })
  })
  return {
    server,
    states,
    calls,
    update,
    close() {
      for (const s of server.clients) s.terminate()
      server.close()
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  mock(8123, '0.0.0.0')
