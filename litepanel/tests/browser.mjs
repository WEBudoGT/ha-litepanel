import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {})
const f = await fixture()
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    hasTouch: true
  })
  context.setDefaultTimeout(5000)
  const errors = [],
    external = [],
    hosts = [new URL(f.admin).host, new URL(f.viewer).host]
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (!hosts.includes(u.host)) {
      external.push(u.host)
      return route.abort()
    }
    return route.continue()
  })
  context.on('page', (p) => {
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    p.on('websocket', (ws) => {
      if (!hosts.includes(new URL(ws.url()).host)) external.push(ws.url())
    })
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(String(r.status()) + ' ' + r.url())
    })
  })
  const editor = await context.newPage(),
    view = await context.newPage()
  // Emulate prefix removal performed by Ingress on both HTTP and upgrades.
  const prefix = '/api/hassio_ingress/per-session-test/'
  for (const type of ['request', 'upgrade']) {
    f.app.admin.prependListener(type, (req) => {
      if (!req.url.startsWith(prefix)) errors.push('Escaped Ingress prefix ' + req.url)
      else req.url = req.url.slice(prefix.length - 1)
    })
  }
  await editor.goto(f.admin + prefix)
  await editor.locator('#health.live').waitFor()
  await editor.locator('#results .entry').first().waitFor()
  await view.goto(f.viewer + '/d/living-room')
  await view.locator('#connection.online').waitFor()
  await view.screenshot({ path: 'test-results/view.png' })
  await editor.screenshot({ path: 'test-results/editor.png' })
  const climate = view.locator('.lp-card').filter({ hasText: 'Hall thermostat' })
  await climate.getByRole('button', { name: '+' }).click()
  await climate.getByText(/22°/).waitFor()
  assert.equal(f.m.calls.at(-1).service_data.temperature, 22)
  const pendant = view.locator('.lp-card').filter({ hasText: 'Pendant' })
  await pendant.getByText('Turn off').tap()
  await pendant.getByText('Turn on').waitFor()
  assert.equal(f.m.calls.at(-1).service, 'turn_off')
  f.m.states.get('light.pendant').fail = true
  await pendant.getByText('Turn on').click()
  await pendant.getByText('Command failed').waitFor()
  assert.equal(await pendant.locator('strong').textContent(), 'off')
  f.m.states.get('light.pendant').fail = false
  await pendant.getByText('Turn on').click()
  await pendant.getByText('Turn off').waitFor()
  f.m.update('sensor.humidity', '42')
  await view.getByText('42%').waitFor()
  for (const s of f.m.server.clients) s.terminate()
  await view.getByText('Offline').waitFor()
  f.m.update('sensor.humidity', '43')
  await view.getByText('43%').waitFor()
  await view.evaluate(() => {
    window.reconnectMarker = true
  })
  const reconnected = view.waitForEvent('websocket')
  // Interrupt TCP without navigating or reloading.
  f.app.viewer.emit('test-disconnect')
  await reconnected
  assert.ok(await view.evaluate(() => window.reconnectMarker))
  await view.locator('#connection.online').waitFor()
  await editor.click('#preview')
  await editor.locator('#content .lp-card').first().waitFor()
  await editor.click('#close')
  await editor.click('#share')
  await editor.waitForFunction(() => document.querySelector('img.qr')?.naturalWidth > 0)
  await editor.click('#close')
  await editor.click('#manage')
  await editor.getByText('＋ Create dashboard').click()
  await editor.locator('#search').fill('light.pendant')
  await editor
    .locator('#results .entry')
    .first()
    .dragTo(editor.locator('#canvas'), { targetPosition: { x: 50, y: 40 } })
  await editor.locator('#canvas .lp-frame').waitFor()
  await editor.getByText('Turn on', { exact: true }).last().click()
  await editor.click('#undo')
  await editor.click('#redo')
  await editor.click('#theme')
  await editor.locator('.swatch.sage').tap()
  await editor.click('#save')
  await editor.getByText('Save dashboard', { exact: true }).click()
  await editor.getByText('Dashboard saved').waitFor()
  assert.equal(f.app.store.rows.get('my-home').doc.theme, 'sage')
  assert.deepEqual(f.app.store.rows.get('my-home').doc.entities['light.pendant'].actions, [
    'turn_on'
  ])
  // Exercise every card builder without exposing admin data to the viewer.
  const count = await editor.evaluate(() => {
    const base = document.createElement('div')
    const all = config.types.map((type) => ({
      type,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      entity: 'sensor.humidity',
      items: ['sensor.humidity'],
      text: '<img src=x>',
      page: 0
    }))
    const testDoc = {
      ...d,
      pages: [{ cards: all }],
      entities: { 'sensor.humidity': { actions: [] } }
    }
    for (const theme of config.themes) {
      const part = Lite.render(base, { ...testDoc, theme }, 0, null, () => {}, 'icons/')
      part.update('sensor.humidity', { state: '50', unit: '%' })
      if (base.children.length !== all.length || base.querySelector('img[src=x]'))
        throw Error('Invalid card rendering')
      part.destroy()
    }
    return all.length
  })
  assert.equal(count, 22)
  const bench = await context.newPage()
  await bench.goto(f.viewer + '/d/benchmark')
  await bench.locator('#connection.online').waitFor()
  assert.equal(await bench.locator('.lp-card').count(), 30)
  const cdp = await context.newCDPSession(bench)
  await cdp.send('Performance.enable')
  const metrics = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])
    )
  await bench.waitForTimeout(500)
  const start = await metrics()
  await bench.waitForTimeout(5000)
  const end = await metrics()
  console.log({
    chrome: browser.version(),
    idleTaskMs: ((end.TaskDuration - start.TaskDuration) * 1000).toFixed(3),
    idleScriptMs: ((end.ScriptDuration - start.ScriptDuration) * 1000).toFixed(3),
    heapMiB: (end.JSHeapUsedSize / 1048576).toFixed(2)
  })
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'Browser passed: offline-only assets, preview, QR, drag, undo, save, state confirmation, rejection, HA and viewer reconnects'
  )
} finally {
  await browser.close()
  f.close()
}
