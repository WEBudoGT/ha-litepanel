import { writeFileSync } from 'node:fs'
import { encode, validate } from '../dist/store.js'
const base = {
  version: 1,
  name: 'Living room',
  id: 'living-room',
  theme: 'ha-dark',
  enabled: true,
  grid: { width: 1280, height: 800, cols: 6, rows: 4, responsive: true },
  access: { allowed_ips: ['127.0.0.1', '::1'], allowed_networks: [] },
  entities: {},
  pages: [{ name: 'Overview', cards: [] }]
}
function card(type, x, y, w, h, name, entity, actions = [], other = {}) {
  base.pages[0].cards.push({ type, x, y, w, h, name, entity, ...other })
  if (entity) base.entities[entity] = { actions }
}
function write() {
  writeFileSync('examples/' + base.id + '.yaml', encode(validate(base)))
}
card('clock', 0, 0, 2, 1, 'Local time')
card('temperature', 2, 0, 2, 1, 'Temperature', 'sensor.temperature')
card('humidity', 4, 0, 2, 1, 'Humidity', 'sensor.humidity')
card('light', 0, 1, 2, 1, 'Pendant', 'light.pendant', ['turn_on', 'turn_off', 'brightness'])
card('light', 0, 2, 1, 1, 'Corner', 'light.corner', ['turn_on', 'turn_off'])
card('media_player', 1, 2, 1, 1, 'Estudio', 'media_player.estudio', [
  'media_play',
  'media_pause',
  'media_previous_track',
  'media_next_track',
  'volume_down',
  'volume_mute',
  'volume_up'
])
card('climate', 2, 1, 2, 2, 'Hall thermostat', 'climate.hall', ['set_temperature'])
card('fan', 4, 1, 2, 2, 'Ceiling fan', 'fan.ceiling', ['turn_on', 'turn_off', 'percentage'])
card('switch', 0, 3, 2, 1, 'Coffee machine', 'switch.coffee', ['turn_on', 'turn_off'])
card('binary_sensor', 2, 3, 2, 1, 'Window', 'binary_sensor.window')
card('weather', 4, 3, 2, 1, 'Outdoors', 'weather.home')
base.pages.push({
  name: 'Music',
  cards: [
    {
      type: 'media_player',
      x: 2,
      y: 1,
      w: 2,
      h: 2,
      name: 'Estudio',
      entity: 'media_player.estudio'
    }
  ]
})
write()
base.name = 'Room temperatures'
base.id = 'benchmark'
base.grid.rows = 5
base.entities = {}
base.pages = [{ name: 'Overview', cards: [] }]
for (let i = 0; i < 30; i++)
  card('sensor', i % 6, Math.floor(i / 6), 1, 1, 'Room ' + (i + 1), 'sensor.room_' + (i + 1))
write()
