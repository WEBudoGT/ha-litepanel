import { cpSync } from 'node:fs'
cpSync('public', 'dist/public', { recursive: true })
import { mkdirSync, writeFileSync } from 'node:fs'
import mdi from '@mdi/js'
const names = {
  light: 'LightbulbOutline',
  'light-on': 'LightbulbOn',
  media_player: 'Speaker',
  previous: 'SkipPrevious',
  next: 'SkipNext',
  play: 'Play',
  pause: 'Pause',
  'volume-down': 'Minus',
  'volume-up': 'Plus',
  volume: 'VolumeHigh',
  muted: 'VolumeOff',
  brightness: 'Brightness6',
  fan: 'Fan',
  sensor: 'ChartLine',
  binary_sensor: 'AccessPoint',
  switch: 'ToggleSwitchOffOutline',
  'switch-on': 'ToggleSwitch',
  climate: 'Thermostat',
  cover: 'Blinds',
  button: 'GestureTapButton',
  list: 'FormatListBulleted',
  horizontal: 'ViewColumn',
  vertical: 'ViewStream',
  temperature: 'Thermometer',
  humidity: 'WaterPercent',
  status: 'InformationOutline',
  weather: 'WeatherPartlyCloudy',
  clock: 'ClockOutline',
  date: 'Calendar',
  text: 'Text',
  heading: 'FormatHeader1',
  navigation: 'ArrowRight',
  divider: 'Minus',
  home: 'HomeOutline',
  sofa: 'Sofa',
  door: 'Door',
  power: 'Power',
  lamp: 'Lamp',
  window: 'WindowClosed',
  garage: 'Garage',
  lock: 'LockOutline',
  water: 'Water',
  bed: 'Bed',
  kitchen: 'Stove',
  sun: 'WhiteBalanceSunny',
  moon: 'WeatherNight',
  plug: 'PowerPlug',
  plant: 'Leaf'
}
mkdirSync('dist/public/icons', { recursive: true })
for (const [key, name] of Object.entries(names)) {
  const path = mdi['mdi' + name]
  if (!path) throw Error(name)
  writeFileSync(
    'dist/public/icons/' + key + '.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#172335" d="' +
      path +
      '"/></svg>'
  )
}
