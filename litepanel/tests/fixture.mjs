import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HA } from '../dist/ha.js'
import { panel } from '../dist/server.js'
import { mock } from '../dist/mock.js'
import { decode } from '../dist/store.js'
export async function fixture(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lite-'))
  const m = mock()
  await once(m.server, 'listening')
  const ha = new HA(
    'ws://127.0.0.1:' + m.server.address().port + '/api/websocket',
    '',
    1000,
    options.log
  )
  const app = panel(ha, { dev: 'local', root, enabled: true, trusted: [], ...options })
  for (const id of ['living-room', 'benchmark'])
    app.store.save(decode(readFileSync('examples/' + id + '.yaml', 'utf8')))
  const sockets = new Set()
  app.viewer.on('connection', (s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
  })
  app.viewer.on('test-disconnect', () => {
    for (const s of sockets) s.destroy()
  })
  for (const server of [app.admin, app.viewer]) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  ha.start()
  await once(ha, 'status')
  const admin = 'http://127.0.0.1:' + app.admin.address().port,
    viewer = 'http://127.0.0.1:' + app.viewer.address().port
  return {
    m,
    ha,
    app,
    admin,
    viewer,
    close() {
      app.close()
      m.close()
      rmSync(root, { recursive: true })
    }
  }
}
