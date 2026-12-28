import { mock } from '../dist/mock.js'
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { once } from 'node:events'
const m = mock(18123)
await once(m.server, 'listening')
const dir = 'data/demo'
mkdirSync(dir + '/dashboards', { recursive: true })
if (!existsSync(dir + '/settings.yaml'))
  for (const id of ['living-room', 'benchmark'])
    copyFileSync('examples/' + id + '.yaml', dir + '/dashboards/' + id + '.yaml')
Object.assign(process.env, {
  SUPERVISOR_TOKEN: '',
  LITE_DEV: 'local',
  HA_URL: 'ws://127.0.0.1:18123/api/websocket',
  HA_TOKEN: '',
  DATA_DIR: dir,
  VIEWER_ENABLED: '1'
})
await import('../dist/main.js')
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => m.close())
console.log('Editor http://127.0.0.1:8099/  •  Viewer http://127.0.0.1:8090/d/living-room')
