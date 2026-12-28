import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch(existsSync(chrome) ? { executablePath: chrome } : {})
const f = await fixture()
const livingRoom = f.app.store.rows.get('living-room')
const dashboard = structuredClone(livingRoom.doc)
dashboard.pages[1].cards.push(
  { type: 'light', x: 1, y: 1, w: 1, h: 1, entity: 'light.pendant', name: 'Pendant' },
  { type: 'media_player', x: 1, y: 2, w: 1, h: 1, entity: 'media_player.estudio' },
  { type: 'light', x: 2, y: 0, w: 2, h: 1, entity: 'light.pendant', name: 'Estudio' },
  { type: 'light', x: 1, y: 0, w: 1, h: 1, entity: 'light.read_only', name: 'Corredor' }
)
dashboard.entities['light.read_only'] = { actions: [] }
dashboard.pages.push({
  name: 'More',
  cards: [
    { type: 'cover', x: 1, y: 0, w: 2, h: 1, entity: 'cover.shades', name: 'Blinds' },
    { type: 'cover', x: 4, y: 0, w: 1, h: 2, entity: 'cover.shades', name: 'Blinds' },
    { type: 'navigation', page: 1, x: 1, y: 1, w: 2, h: 1, name: 'Back to music' },
    {
      type: 'switch',
      x: 3,
      y: 0,
      w: 1,
      h: 1,
      entity: 'switch.virtual',
      icon: 'plug',
      name: 'Plug'
    },
    { type: 'light', x: 0, y: 0, w: 1, h: 1, entity: 'light.pendant', compact_dimmer: false }
  ]
})
dashboard.entities['switch.virtual'] = { actions: [], sensitive: true }
dashboard.entities['cover.shades'] = {
  actions: ['open_cover', 'stop_cover', 'close_cover', 'set_cover_position']
}
f.app.store.save(dashboard, livingRoom.doc.id, livingRoom.rev)
try {
  const errors = [],
    external = [],
    hosts = [new URL(f.admin).host, new URL(f.viewer).host]
  let expectedFailure
  async function deviceContext() {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      hasTouch: true
    })
    context.setDefaultTimeout(5000)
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
        if (expectedFailure && r.status() === 400 && r.url().endsWith('/api/' + expectedFailure)) {
          expectedFailure = null
          return
        }
        if (r.status() >= 400) errors.push(String(r.status()) + ' ' + r.url())
      })
    })
    return context
  }
  const context = await deviceContext()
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
  const strip = view.locator('.lp-page-strip')
  const expand = view.getByRole('button', { name: 'Show header' })
  assert.equal(await strip.isVisible(), false)
  assert.equal(await expand.isVisible(), false)
  const coffee = view.locator('.lp-switch')
  const coffeePower = coffee.getByRole('button', { name: 'Power for Coffee machine' })
  assert.equal(await coffee.innerText(), 'Coffee machine')
  await coffee.locator('[aria-pressed="false"] img[src$="/switch.svg"]').waitFor()
  await coffeePower.tap()
  await coffee.locator('[aria-pressed="true"]:enabled img[src$="/switch-on.svg"]').waitFor()
  assert.equal(await coffee.innerText(), 'Coffee machine')
  assert.equal(f.m.calls.at(-1).service, 'turn_on')
  await coffeePower.tap()
  await coffee.locator('[aria-pressed="false"]:enabled img[src$="/switch.svg"]').waitFor()
  assert.equal(f.m.calls.at(-1).service, 'turn_off')
  f.m.update('switch.coffee', 'unavailable')
  await coffee.getByText('unavailable').waitFor()
  assert.ok(await coffeePower.isDisabled())
  f.m.update('switch.coffee', 'off')
  await coffee.locator('button:enabled').waitFor()
  await view.screenshot({ path: 'test-results/view.png' })
  await editor.screenshot({ path: 'test-results/editor.png' })
  const review = editor.getByRole('dialog', { name: 'Review permissions' })
  const grants = review.locator('.review-list li:visible')
  const findGrant = review.getByRole('searchbox', { name: 'Search permissions' })
  const saveDashboard = review.getByRole('button', { name: 'Save dashboard' })
  await editor.click('#save')
  await review.waitFor()
  const allGrants = Object.values(dashboard.entities)
  const writable = allGrants.filter((r) => r.actions.length).length
  assert.equal(await grants.count(), allGrants.length)
  assert.ok((await review.innerText()).includes('127.0.0.1'))
  await review.getByText('Sensitive access approved').waitFor()
  await review.screenshot({ path: 'test-results/review.png' })
  await review.getByRole('button', { name: 'Control ' + writable, exact: true }).click()
  assert.equal(await grants.count(), writable)
  await findGrant.fill('LIGHT.pen')
  assert.equal(await grants.count(), 1)
  await grants.getByText('Brightness 1–255').waitFor()
  await review.getByRole('button', { name: /^Read only/ }).click()
  await review.getByText(/No matching entities/).waitFor()
  await findGrant.fill('')
  assert.equal(await grants.count(), allGrants.length - writable)
  await review.getByRole('button', { name: /^All / }).click()
  await findGrant.fill('shades')
  await grants.getByText('Position 0–100%').waitFor()
  await findGrant.fill('')
  await editor.setViewportSize({ width: 375, height: 667 })
  await review.screenshot({ path: 'test-results/review-small.png' })
  assert.ok(
    await review.evaluate(
      (n) =>
        n.scrollWidth <= n.clientWidth &&
        n.querySelector('.review-body').scrollWidth <= n.querySelector('.review-body').clientWidth
    )
  )
  const saveBefore = await saveDashboard.boundingBox()
  await grants.last().scrollIntoViewIfNeeded()
  assert.deepEqual(await saveDashboard.boundingBox(), saveBefore)
  await review.getByRole('button', { name: 'Back to editor' }).tap()
  await editor.setViewportSize({ width: 1280, height: 800 })
  await editor.click('#save')
  await review.getByRole('button', { name: 'Edit access' }).click()
  assert.equal(await editor.locator('#fields :focus').getAttribute('data-field'), 'allowed_ips')
  await editor.click('#layout')
  const climate = view.locator('.lp-card').filter({ hasText: 'Hall thermostat' })
  await climate.getByRole('button', { name: '+' }).click()
  await climate.getByText(/22°/).waitFor()
  assert.equal(f.m.calls.at(-1).service_data.temperature, 22)
  const pendant = view.locator('.lp-card').filter({ hasText: 'Pendant' })
  const power = pendant.getByRole('button', { name: 'Power for Pendant' })
  const range = pendant.getByRole('slider')
  const corner = view.locator('.lp-compact')
  assert.equal(await corner.getByRole('slider').count(), 0)
  assert.equal(await corner.innerText(), 'Corner')
  await corner.getByRole('button').tap()
  await corner.locator('[aria-pressed="true"]:enabled img[src$="light-on.svg"]').waitFor()
  assert.equal(await corner.innerText(), 'Corner')
  const mini = view.locator('.lp-player')
  assert.equal(await mini.getByRole('button').count(), 6)
  assert.equal(await mini.innerText(), '')
  await mini.getByRole('button', { name: 'Pause for Estudio' }).tap()
  await mini.getByRole('button', { name: 'Play for Estudio' }).waitFor()
  assert.equal(f.m.calls.at(-1).service, 'media_pause')
  const lamp = f.m.states.get('light.pendant')
  assert.equal(await view.getByText(/^Turn (on|off)$/i).count(), 0)
  assert.equal(await range.count(), 1)
  const initial = await power.boundingBox()
  await power.tap()
  await pendant.locator('[aria-pressed="false"]:enabled').waitFor()
  assert.equal(f.m.calls.at(-1).service, 'turn_off')
  lamp.fail = true
  await power.click()
  await pendant.getByText('Command failed').waitFor()
  assert.equal(await pendant.locator('strong').textContent(), '')
  lamp.fail = false
  await power.click()
  await pendant.locator('[aria-pressed="true"]:enabled').waitFor()
  await range.waitFor()
  assert.equal((await power.boundingBox()).height, initial.height)
  assert.equal((await range.boundingBox()).height, 48)
  assert.equal((await pendant.locator('.lp-thumb').boundingBox()).width, 30)
  await view.screenshot({ path: 'test-results/dimmer.png' })
  async function setLevel(level) {
    await range.evaluate((input, value) => {
      input.value = value
      input.dispatchEvent(new Event('input'))
      input.dispatchEvent(new Event('change'))
    }, level)
  }
  const calls = f.m.calls.length
  await setLevel(170)
  await setLevel(130)
  await pendant.getByText('51%', { exact: true }).waitFor()
  assert.equal(f.m.calls.length, calls + 1)
  assert.equal(f.m.calls.at(-1).service_data.brightness, 130)
  lamp.silent = true
  await setLevel(178)
  await pendant.locator('input:disabled').waitFor()
  assert.equal(await pendant.locator('strong').textContent(), '51%')
  f.m.update('light.pendant', 'on', { brightness: 176 })
  await pendant.locator('input:enabled').waitFor()
  assert.equal(await range.inputValue(), '176')
  assert.equal(await pendant.locator('strong').textContent(), '69%')
  await setLevel(82)
  await pendant.locator('input:disabled').waitFor()
  f.m.update('light.pendant', 'on', { brightness: 76 })
  await pendant.locator('input:enabled').waitFor()
  assert.equal(await range.inputValue(), '76')
  await setLevel(95)
  await pendant.getByText('No level update').waitFor({ timeout: 6000 })
  assert.equal(await range.inputValue(), '76')
  f.m.update('light.pendant', 'on', { brightness: 95 })
  await pendant.getByText('No level update').waitFor({ state: 'hidden' })
  lamp.silent = false
  lamp.fail = true
  await setLevel(160)
  await pendant.getByText('Command failed').waitFor()
  assert.equal(await range.inputValue(), '95')
  lamp.fail = false
  await range.waitFor()
  // A second device can stop delivering data to JS while native pongs still work.
  // The simulated clock affects every page in its context. Only advance the tablet.
  const tabletContext = await deviceContext()
  const tablet = await tabletContext.newPage()
  let otherReconnects = 0
  view.on('websocket', () => otherReconnects++)
  await tablet.clock.install()
  await tablet.addInitScript(() => {
    window.connections = 0
    window.replies = []
    window.snapshots = 0
    window.WebSocket = class extends WebSocket {
      send(data) {
        const frame = JSON.parse(data)
        if (frame.type === 'receipt') window.replies.push(frame)
        super.send(data)
      }
      constructor(url) {
        super(url)
        window.connections++
        this.addEventListener('message', (event) => {
          const frame = JSON.parse(event.data)
          if (frame.type === 'snapshot') window.snapshots++
          if (window.dropOne && frame.type === 'state') {
            window.dropOne = false
            event.stopImmediatePropagation()
          } else if (window.stall) event.stopImmediatePropagation()
        })
      }
    }
  })
  await tablet.goto(f.viewer + '/d/living-room')
  await tablet.locator('#connection.online').waitFor()
  await tablet.getByRole('button', { name: 'Music' }).click()
  await tablet.getByRole('button', { name: 'Hide header' }).click()
  const mirrored = tablet.locator('.lp-side-dimmer')
  for (let i = 0; i < 12; i++) f.m.update('light.pendant', 'on', { brightness: 110 + i })
  await tablet.waitForFunction(() => window.replies.some((r) => r.seq === 13))
  assert.deepEqual(await tablet.evaluate(() => window.replies.map((r) => r.seq)), [1, 13])
  await setLevel(153)
  await mirrored.getByText('60%').waitFor()
  assert.equal(await tablet.evaluate(() => window.connections), 1)
  // Drop just the last state. Only this viewer should get a recovery snapshot.
  await tablet.evaluate(() => {
    window.dropOne = true
  })
  await setLevel(204)
  await mirrored.getByText('80%').waitFor({ timeout: 8000 })
  assert.equal(await tablet.evaluate(() => window.connections), 1)
  assert.equal(await tablet.evaluate(() => window.snapshots), 2)
  await tablet.waitForFunction(() => window.replies.some((r) => r.beat === 1), null, {
    timeout: 12000
  })
  await editor.click('#diagnostics')
  await editor.getByText('Recovery snapshots this connection · 1').waitFor()
  assert.equal(await editor.getByText('Recovery snapshots this connection · 0').count(), 1)
  assert.equal(await editor.getByText(/Last processed update/).count(), 2)
  await editor.click('#close')
  // Lose all data, including heartbeats, without closing the socket.
  await tablet.evaluate(() => {
    window.stall = true
  })
  await setLevel(102)
  await pendant.getByText('40%').waitFor()
  await tablet.clock.fastForward(26000)
  await tablet.locator('#connection').filter({ hasText: 'Offline' }).waitFor({ state: 'attached' })
  await tablet.evaluate(() => {
    window.stall = false
  })
  await mirrored.getByText('40%').waitFor()
  assert.equal(await tablet.evaluate(() => window.connections), 2)
  // Waking the page should refresh state without waiting for the timeout.
  await tablet.evaluate(() => {
    const slider = document.querySelector('.lp-side-dimmer input')
    slider.value = 1
    slider.dispatchEvent(new Event('input'))
    window.stall = true
  })
  await setLevel(51)
  await pendant.getByText('20%').waitFor()
  await tablet.evaluate(() => {
    window.stall = false
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await mirrored.getByText('20%').waitFor()
  assert.equal(await tablet.evaluate(() => window.connections), 3)
  // A network return also replaces a silent connection without reloading.
  await tablet.evaluate(() => window.dispatchEvent(new Event('online')))
  await tablet.locator('#connection.online').waitFor({ state: 'attached' })
  assert.equal(await tablet.evaluate(() => window.connections), 4)
  assert.equal(await tablet.locator('#bar').isVisible(), false)
  assert.equal(
    await tablet.locator('.lp-page-strip').getAttribute('aria-label'),
    'Page 2 of 3, Music'
  )
  assert.equal(otherReconnects, 0)
  // Only the tablet clock jumps. No polling or extra service calls should
  // be needed to advance the timeline between HA samples.
  const mediaId = 'media_player.estudio'
  const media = tablet.locator('.lp-large')
  const elapsed = media.locator('.lp-times span').first()
  const countBeforePlayback = f.m.calls.length
  f.m.update(mediaId, 'playing', { media_position: 60, media_duration: 100 })
  await elapsed.getByText('1:00').waitFor()
  await tablet.clock.fastForward(1000)
  assert.equal(await elapsed.textContent(), '1:01')
  await tablet.clock.fastForward(3000)
  assert.equal(await elapsed.textContent(), '1:04')
  assert.ok(
    parseFloat(await media.locator('.lp-progress > div').evaluate((n) => n.style.width)) >= 64
  )
  f.m.update(mediaId, 'playing', { volume_level: 0.49 })
  await media.getByText('49%').waitFor()
  assert.equal(await elapsed.textContent(), '1:04')
  f.m.update(mediaId, 'paused', { media_position: 70 })
  await media.getByText('paused', { exact: true }).waitFor()
  await tablet.clock.fastForward(2000)
  assert.equal(await elapsed.textContent(), '1:10')
  f.m.update(mediaId, 'buffering')
  await media.getByText('buffering', { exact: true }).waitFor()
  await tablet.clock.fastForward(1000)
  assert.equal(await elapsed.textContent(), '1:10')
  f.m.update(mediaId, 'playing')
  await media.getByText('playing', { exact: true }).waitFor()
  await tablet.clock.fastForward(1000)
  assert.equal(await elapsed.textContent(), '1:11')
  f.m.update(mediaId, 'playing', {
    media_position: 20,
    media_position_updated_at: new Date(Date.now() - 5000).toISOString()
  })
  await elapsed.getByText('0:25').waitFor()
  f.m.update(mediaId, 'playing', { media_position_updated_at: new Date().toISOString() })
  await elapsed.getByText('0:20').waitFor()
  f.m.update(mediaId, 'playing', { media_position: 99, media_position_updated_at: null })
  await elapsed.getByText('1:39').waitFor()
  await tablet.clock.fastForward(3000)
  assert.equal(await elapsed.textContent(), '1:40')
  f.m.update(mediaId, 'playing', { media_title: 'New track', media_position: 0 })
  await media.getByText('New track').waitFor()
  assert.equal(await elapsed.textContent(), '0:00')
  assert.equal(f.m.calls.length, countBeforePlayback)
  f.m.update(mediaId, 'paused', {
    media_title: 'Luz de tarde',
    media_position: 76,
    media_duration: 223,
    volume_level: 0.35
  })
  await elapsed.getByText('1:16').waitFor()
  await tabletContext.close()
  await setLevel(95)
  await pendant.getByText('37%').waitFor()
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
  const touch = await context.newCDPSession(view)
  async function swipe(x, y, dx, dy) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const fraction of [0.3, 0.6, 1])
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + dx * fraction, y: y + dy * fraction }]
      })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const slider = await range.boundingBox()
  const priorCalls = f.m.calls.length
  await swipe(slider.x + slider.width * 0.37, slider.y + slider.height / 2, slider.width * 0.4, 0)
  await pendant.locator('input:enabled').waitFor()
  assert.equal(f.m.calls.length, priorCalls + 1)
  assert.ok(f.m.calls.at(-1).service_data.brightness > 140)
  await view.getByRole('button', { name: 'Hide header' }).tap()
  await view.locator('#bar').waitFor({ state: 'hidden' })
  await expand.waitFor()
  const compactPanel = await view.locator('#panel').boundingBox()
  assert.ok(compactPanel.y >= 16)
  assert.equal(compactPanel.y + compactPanel.height, 800)
  assert.ok((await expand.boundingBox()).height <= compactPanel.y)
  await view.screenshot({ path: 'test-results/compact-header.png' })
  await expand.tap()
  await view.locator('#bar').waitFor()
  await view.getByRole('button', { name: 'Hide header' }).tap()
  assert.deepEqual(await strip.boundingBox(), { x: 0, y: 0, width: 1280, height: 4 })
  const segments = strip.locator('span')
  assert.equal(await segments.count(), 3)
  const widths = await segments.evaluateAll((items) =>
    items.map((el) => el.getBoundingClientRect().width)
  )
  assert.ok(Math.max(...widths) - Math.min(...widths) < 1)
  assert.equal(await segments.nth(0).getAttribute('class'), 'current')
  await swipe(360, 90, -210, 0)
  const player = view.locator('.lp-large')
  const small = view.locator('.lp-player:not(.lp-large)')
  await player.getByText('Luz de tarde').waitFor()
  assert.equal(await player.locator('.lp-times').innerText(), '1:16\n3:43')
  assert.equal(await strip.getAttribute('aria-label'), 'Page 2 of 3, Music')
  assert.equal(await segments.nth(1).getAttribute('class'), 'current')
  assert.equal(await strip.locator('.current').count(), 1)
  assert.equal(await view.locator('.lp-compact input').count(), 1)
  assert.equal(await view.locator('.lp-compact .lp-power').count(), 1)
  const compact = view.locator('.lp-compact').filter({ hasText: 'Pendant' })
  const vertical = compact.getByRole('slider')
  assert.equal(await vertical.getAttribute('aria-orientation'), 'vertical')
  const side = await vertical.boundingBox()
  assert.equal(side.width, 48)
  assert.ok(side.height > 100)
  const control = await compact.getByRole('button').boundingBox()
  assert.ok(control.x + control.width <= side.x)
  const beforeDrag = f.m.calls.length
  async function dragVertical(dy) {
    const thumb = await compact.locator('.lp-thumb').boundingBox()
    await swipe(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2, 0, dy)
    await compact.locator('input:enabled').waitFor()
    assert.equal(await strip.isVisible(), true)
    assert.equal(await view.locator('#bar').isVisible(), false)
    assert.equal(await vertical.inputValue(), await view.locator('.lp-wide input').inputValue())
    return Number(await vertical.inputValue())
  }
  const dim = await dragVertical(52)
  assert.ok(dim < 100, 'Brightness after downward drag: ' + dim)
  assert.ok((await dragVertical(-52)) > dim)
  assert.equal(f.m.calls.length, beforeDrag + 2)
  assert.equal(f.m.calls.at(-1).target.entity_id, 'light.pendant')
  await swipe(900, 100, -220, 0)
  assert.equal(await segments.nth(2).getAttribute('class'), 'current')
  const readOnly = view.locator('.lp-switch')
  assert.equal(await readOnly.locator('button').count(), 0)
  await readOnly.locator('img[src$="plug.svg"][alt="off"]').waitFor()
  f.m.update('switch.virtual', 'on')
  await readOnly.locator('.lp-switch-position[src$="switch-on.svg"]').waitFor()
  assert.equal(await readOnly.innerText(), 'Plug')
  const blinds = view.locator('.lp-cover.lp-tall')
  const wideBlinds = view.locator('.lp-cover:not(.lp-tall)')
  const position = blinds.getByRole('slider', { name: 'Position for Blinds' })
  assert.deepEqual(await wideBlinds.getByRole('button').allTextContents(), [
    'Open',
    'Stop',
    'Close'
  ])
  assert.equal(await blinds.locator('button').count(), 0)
  assert.ok((await position.boundingBox()).height > 200)
  assert.equal(await position.getAttribute('aria-orientation'), 'vertical')
  assert.equal(await position.inputValue(), '65')
  await blinds.getByText('65%').waitFor()
  await view.screenshot({ path: 'test-results/blinds.png' })
  // Firefox variants may emit change while the user is still holding the thumb.
  const motion = blinds.locator('.lp-motion')
  const coverCalls = f.m.calls.length
  const legacyDrag = () =>
    position.evaluate((input) => {
      input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      for (const n of [70, 80, 90]) {
        input.value = n
        input.dispatchEvent(new Event('input'))
        input.dispatchEvent(new Event('change'))
      }
    })
  await legacyDrag()
  await blinds.getByText('90%').waitFor()
  await view.waitForTimeout(300)
  assert.equal(f.m.calls.length, coverCalls)
  assert.equal(await motion.isVisible(), false)
  await position.dispatchEvent('touchcancel')
  await blinds.getByText('65%').waitFor()
  await view.mouse.up()
  assert.equal(f.m.calls.length, coverCalls)
  f.m.states.get('cover.shades').silent = true
  await legacyDrag()
  f.m.update('cover.shades', 'open', { current_position: 69 })
  await wideBlinds.getByText('open · 69%').waitFor()
  assert.equal(await position.inputValue(), '90')
  assert.equal(f.m.calls.length, coverCalls)
  await view.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup')))
  await motion.waitFor()
  await blinds.locator('input:enabled').waitFor()
  assert.equal(f.m.calls.length, coverCalls + 1)
  assert.deepEqual(f.m.calls.at(-1).service_data, { position: 90 })
  assert.equal(await motion.getAttribute('aria-label'), 'Opening')
  assert.equal(await motion.evaluate((n) => getComputedStyle(n).animationName), 'blind-direction')
  f.m.states.get('cover.shades').silent = false
  f.m.update('cover.shades', 'opening', { current_position: 74 })
  await blinds.getByText('74%').waitFor()
  await view.screenshot({ path: 'test-results/blinds-moving.png' })
  f.m.update('cover.shades', 'closing', { current_position: 72 })
  await blinds.getByText('72%').waitFor()
  assert.equal(await motion.getAttribute('aria-label'), 'Closing')
  f.m.update('cover.shades', 'open', { current_position: 65 })
  await motion.waitFor({ state: 'hidden' })
  const knob = await blinds.locator('.lp-thumb').boundingBox()
  const callsBefore = f.m.calls.length
  await swipe(knob.x + knob.width / 2, knob.y + knob.height / 2, 0, 50)
  await view.waitForFunction(
    () => document.querySelector('.lp-cover:not(.lp-tall) .lp-value').textContent !== 'open · 65%'
  )
  assert.equal(f.m.calls.length, callsBefore + 1)
  assert.equal(f.m.calls.at(-1).service, 'set_cover_position')
  const level = Number(await position.inputValue())
  assert.ok(level < 65)
  assert.deepEqual(f.m.calls.at(-1).service_data, { position: level })
  await wideBlinds.getByText('open · ' + level + '%').waitFor()
  assert.equal(await view.locator('#bar').isVisible(), false)
  await position.press('Home')
  await blinds.getByText('0%', { exact: true }).waitFor()
  await wideBlinds.getByRole('button', { name: 'Open' }).tap()
  await blinds.getByText('100%').waitFor()
  await wideBlinds.getByRole('button', { name: 'Stop' }).tap()
  await wideBlinds.locator('button:enabled').first().waitFor()
  assert.equal(f.m.calls.at(-1).service, 'stop_cover')
  f.m.update('cover.shades', 'open', { supported_features: 11, current_position: 37 })
  await blinds.getByText('37%').waitFor()
  assert.ok(await position.isDisabled())
  f.m.update('cover.shades', 'open', { supported_features: 15 })
  await view.locator('.lp-compact .lp-power').waitFor()
  assert.equal(await view.locator('.lp-compact input').count(), 0)
  await view.getByRole('button', { name: 'Back to music' }).tap()
  await vertical.waitFor()
  assert.equal(await segments.nth(1).getAttribute('class'), 'current')
  await player.getByRole('button', { name: 'Play for Estudio' }).tap()
  await player.getByText('playing', { exact: true }).waitFor()
  await view.screenshot({ path: 'test-results/players.png' })
  await small.getByRole('button', { name: 'Next for Estudio' }).tap()
  await player.getByText('Niebla azul').waitFor()
  await player.getByRole('button', { name: 'Previous for Estudio' }).tap()
  await player.getByText('Luz de tarde').waitFor()
  await small.getByRole('button', { name: 'Volume up for Estudio' }).tap()
  await player.getByText('40%').waitFor()
  await player.getByRole('button', { name: 'Mute for Estudio' }).tap()
  await player.getByText('0%', { exact: true }).waitFor()
  assert.deepEqual(f.m.calls.at(-1).service_data, { is_volume_muted: true })
  await small.getByRole('button', { name: 'Unmute for Estudio' }).tap()
  await player.getByText('40%').waitFor()
  await player.getByRole('button', { name: 'Volume down for Estudio' }).tap()
  await player.getByText('35%').waitFor()
  const beforeMedia = { ...f.m.states.get('media_player.estudio').attributes }
  f.m.update('media_player.estudio', 'playing', {
    media_title: '<img src=x>',
    media_duration: null,
    supported_features: 1
  })
  await player.getByText('<img src=x>').waitFor()
  assert.equal(await player.locator('.lp-timeline').isVisible(), false)
  assert.equal(await small.locator('button:enabled').count(), 1)
  f.m.update('media_player.estudio', 'idle', { media_title: null })
  await player.getByText('No media').waitFor()
  f.m.update('media_player.estudio', 'playing', beforeMedia)
  await player.getByText('Luz de tarde').waitFor()
  await swipe(140, 90, 210, 0)
  await pendant.waitFor()
  await range.waitFor()
  await swipe(140, 90, 0, 150)
  await view.locator('#bar').waitFor()
  assert.equal(await strip.isVisible(), false)
  assert.equal((await view.locator('#panel').boundingBox()).height, 742)
  await view.getByRole('button', { name: 'Hide header' }).click()
  await view.mouse.move(150, 90)
  await view.mouse.down()
  await view.mouse.move(150, 220)
  await view.mouse.up()
  await view.locator('#bar').waitFor()
  await view.setViewportSize({ width: 480, height: 330 })
  await view.getByRole('button', { name: 'Hide header' }).tap()
  await expand.tap()
  await view.locator('#bar').waitFor()
  // Header changes schedule a fresh card fit on the next animation frame.
  await view.evaluate(() => new Promise(requestAnimationFrame))
  await view.screenshot({ path: 'test-results/small-view.png' })
  assert.ok(await coffee.locator('.lp-name').evaluate((n) => n.scrollWidth <= n.clientWidth))
  await view.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.lp-card')].find((card) =>
      card.textContent.includes('Hall thermostat')
    )
    return tile?.style.transform.startsWith('scale')
  })
  assert.ok(
    await view.locator('.lp-fit > section').evaluateAll((tiles) =>
      tiles.every((tile) => {
        const bounds = tile.parentElement.getBoundingClientRect()
        return (
          getComputedStyle(tile).overflowY !== 'auto' &&
          [...tile.children].every((child) => {
            const content = child.getBoundingClientRect()
            return (
              !content.height ||
              (content.bottom <= bounds.bottom + 2 && content.right <= bounds.right + 2)
            )
          })
        )
      })
    )
  )
  await view.setViewportSize({ width: 1280, height: 800 })
  await editor.click('#preview')
  await editor.locator('#content .lp-card').first().waitFor()
  await editor.click('#close')
  await editor.click('#share')
  await editor.waitForFunction(() => document.querySelector('img.qr')?.naturalWidth > 0)
  await editor.click('#close')
  await editor.click('#manage')
  await editor.getByText('＋ Create dashboard').click()
  await editor.getByRole('button', { name: 'Create dashboard', exact: true }).click()
  const activePage = editor.locator('#pages .selected')
  const pageName = editor.getByLabel('Page name', { exact: true })
  await activePage.click()
  await pageName.fill('  Sala  ')
  await pageName.press('Enter')
  assert.equal(await activePage.textContent(), 'Sala')
  await editor.click('#undo')
  assert.equal(await activePage.textContent(), 'Home')
  await editor.click('#redo')
  await activePage.click()
  await pageName.fill('Discard')
  await pageName.press('Escape')
  assert.equal(await activePage.textContent(), 'Sala')
  await editor.click('#editPage')
  await pageName.fill('Salon')
  await pageName.press('Enter')
  await editor.locator('#dialog').waitFor({ state: 'hidden' })
  assert.equal(await activePage.textContent(), 'Salon')
  await editor.locator('#search').fill('light.pendant')
  await editor
    .locator('#results .entry')
    .first()
    .dragTo(editor.locator('#canvas'), { targetPosition: { x: 50, y: 40 } })
  await editor.locator('#canvas .lp-frame').waitFor()
  const picker = editor.getByRole('combobox', { name: 'Entity', exact: true })
  const options = editor.getByRole('listbox').getByRole('option')
  await picker.click()
  await editor.locator('#inspector').screenshot({ path: 'test-results/search.png' })
  assert.deepEqual(await options.locator('small').allTextContents(), [
    'light.corner',
    'light.pendant',
    'light.read_only'
  ])
  await picker.fill('switch')
  await editor.getByText('No matching entities').waitFor()
  await picker.press('Escape')
  assert.equal(await picker.inputValue(), 'light.pendant')
  await picker.fill('READ ONLY')
  await picker.press('Enter')
  assert.equal(await picker.inputValue(), 'light.read_only')
  await editor.setViewportSize({ width: 740, height: 720 })
  await picker.tap()
  await picker.fill('light.pen')
  await options.first().tap()
  assert.equal(await picker.inputValue(), 'light.pendant')
  await editor.setViewportSize({ width: 1280, height: 800 })
  const visibility = editor.getByRole('combobox', { name: 'Visible when' })
  await visibility.fill('switch.coffee')
  await visibility.press('Enter')
  assert.equal(await visibility.inputValue(), 'switch.coffee')
  await visibility.click()
  await options.filter({ hasText: /^None$/ }).click()
  assert.equal(await visibility.inputValue(), '')
  assert.equal(await editor.getByLabel('Card size').inputValue(), '2x1')
  const showDimmer = editor.getByLabel('Show vertical dimmer')
  assert.equal(await showDimmer.count(), 0)
  await editor.getByLabel('Card size').selectOption('1x1')
  await editor.locator('#canvas .lp-compact').waitFor()
  assert.ok(await showDimmer.isChecked())
  await editor.getByLabel('Brightness', { exact: true }).check()
  await editor.locator('#canvas .lp-side-dimmer').waitFor()
  await showDimmer.uncheck()
  assert.equal(await editor.locator('#canvas .lp-side-dimmer').count(), 0)
  await editor.getByLabel('Card size').selectOption('2x1')
  await editor.locator('#canvas .lp-wide .lp-rail').waitFor()
  await editor.getByLabel('Card size').selectOption('1x1')
  assert.equal(await showDimmer.isChecked(), false)
  await editor.getByText('Turn on', { exact: true }).last().click()
  await editor.click('#undo')
  await editor.click('#redo')
  await editor.locator('#search').fill('media_player.estudio')
  await editor.locator('#results .entry').first().click()
  await picker.click()
  assert.deepEqual(await options.locator('small').allTextContents(), ['media_player.estudio'])
  await picker.press('Escape')
  assert.equal(await editor.getByLabel('Card size').inputValue(), '1x1')
  await editor.getByLabel('Card size').selectOption('2x2')
  await editor.locator('#canvas .lp-large').waitFor()
  await editor.getByText('Media play', { exact: true }).last().click()
  await editor.click('#theme')
  await editor.locator('.swatch.sage').tap()
  await editor.click('#save')
  await editor.getByText('Save dashboard', { exact: true }).click()
  await editor.getByText('Dashboard saved').waitFor()
  assert.equal(f.app.store.rows.get('my-home').doc.theme, 'sage')
  assert.equal(f.app.store.rows.get('my-home').doc.pages[0].name, 'Salon')
  assert.equal(f.app.store.rows.get('my-home').doc.pages[0].cards[0].type, 'light')
  assert.equal(f.app.store.rows.get('my-home').doc.pages[0].cards[0].compact_dimmer, false)
  assert.equal(f.app.store.rows.get('my-home').doc.pages[0].cards[1].type, 'media_player')
  assert.deepEqual(f.app.store.rows.get('my-home').doc.entities['media_player.estudio'].actions, [
    'media_play'
  ])
  assert.deepEqual(f.app.store.rows.get('my-home').doc.entities['light.pendant'].actions, [
    'brightness',
    'turn_on'
  ])
  await editor.click('#manage')
  await editor.getByText('＋ Create dashboard').click()
  assert.equal(await editor.getByLabel('URL slug').inputValue(), 'my-home-2')
  await editor.getByLabel('Name', { exact: true }).fill('Kitchen')
  assert.equal(await editor.getByLabel('URL slug').inputValue(), 'kitchen')
  await editor.getByRole('button', { name: 'Create dashboard', exact: true }).click()
  await editor.click('#save')
  await review.getByText('This dashboard has no entity permissions.').waitFor()
  await editor.getByText('Save dashboard', { exact: true }).click()
  await editor.getByText('Dashboard saved').waitFor()
  await editor.reload()
  await editor.locator('#health.live').waitFor()
  await editor.click('#manage')
  await editor.getByRole('button', { name: 'Kitchen', exact: true }).click()
  await editor.locator('#title').getByText('Kitchen', { exact: true }).waitFor()
  assert.equal(f.app.store.rows.size, 4)
  await editor.click('#cards')
  // Device class takes precedence over a misleading name or unit.
  f.m.update('sensor.room_1', '54', { device_class: 'humidity', unit_of_measurement: '%' })
  f.m.update('sensor.room_2', '80', {
    device_class: 'battery',
    friendly_name: 'Humidity sensor battery',
    unit_of_measurement: '%'
  })
  await editor.waitForFunction(() => catalog['sensor.room_2']?.className === 'battery')
  for (const [type, expected] of [
    ['Brightness', ['light.pendant']],
    ['Humidity', ['sensor.humidity', 'sensor.room_1']],
    ['Switch', ['switch.coffee', 'switch.virtual']],
    ['Button', ['button.chime']],
    ['Climate', ['climate.hall']],
    ['Binary sensor', ['binary_sensor.window']]
  ]) {
    await editor.locator('#search').fill(type)
    await editor.locator('#results .entry').first().click()
    await picker.click()
    assert.deepEqual(await options.locator('small').allTextContents(), expected)
    await picker.press('ArrowDown')
    await picker.press('Enter')
    assert.equal(await picker.inputValue(), expected[0])
    await editor.getByRole('button', { name: 'Remove card' }).click()
  }
  await editor.locator('#search').fill('Temperature')
  await editor.locator('#results .entry').first().click()
  await picker.click()
  assert.equal(await options.count(), 29)
  await picker.press('Escape')
  await editor.getByRole('button', { name: 'Remove card' }).click()
  await editor.locator('#search').fill('List')
  await editor.locator('#results .entry').first().click()
  const member = editor.getByRole('combobox', { name: 'Add member' })
  expectedFailure = 'export'
  await editor.click('#save')
  await editor.locator('#save-error').waitFor()
  assert.ok(await member.evaluate((n) => n === document.activeElement))
  await member.fill('switch.virtual')
  await member.press('Enter')
  assert.equal(
    await editor.getByRole('combobox', { name: 'Member 1' }).inputValue(),
    'switch.virtual'
  )
  await editor.getByRole('button', { name: 'Remove card' }).click()
  editor.once('dialog', (dialog) => dialog.accept('Windows'))
  await editor.click('#addPage')
  await editor.locator('#search').fill('Blinds')
  await editor.locator('#results .entry').first().click()
  assert.equal(await editor.getByLabel('Card size').inputValue(), '2x1')
  await picker.click()
  assert.deepEqual(await options.locator('small').allTextContents(), [
    'cover.garage',
    'cover.shades'
  ])
  await picker.fill('shades')
  await picker.press('Enter')
  await editor.locator('#results .entry').first().click()
  await editor.getByLabel('Card size').selectOption('1x2')
  await editor.locator('#pages button').first().click()
  await editor.click('#theme')
  expectedFailure = 'export'
  await editor.click('#save')
  await editor.locator('#save-error').filter({ hasText: 'Select an entity for cover' }).waitFor()
  assert.equal(await activePage.textContent(), 'Windows')
  assert.equal(await editor.locator('#canvas .picked').getAttribute('data-index'), '1')
  assert.equal(await picker.getAttribute('aria-invalid'), 'true')
  assert.deepEqual(await options.locator('small').allTextContents(), ['cover.shades'])
  assert.ok(await picker.evaluate((n) => n === document.activeElement))
  await editor.screenshot({ path: 'test-results/save-error.png' })
  await picker.fill('cover.shades')
  await picker.press('Enter')
  assert.equal(await editor.locator('#save-error').count(), 0)
  assert.ok(await editor.locator('#canvas .lp-tall input').isDisabled())
  await editor.getByLabel('Set cover position').check()
  await editor.getByLabel('Columns', { exact: true }).fill('40')
  await editor.getByLabel('Columns', { exact: true }).press('Tab')
  expectedFailure = 'export'
  await editor.click('#save')
  await editor.locator('#save-error').waitFor()
  assert.equal(await editor.locator('#fields :focus').getAttribute('data-field'), 'w')
  await editor.getByLabel('Columns', { exact: true }).fill('1')
  await editor.getByLabel('Columns', { exact: true }).press('Tab')
  await editor.click('#save')
  await editor.getByText('Save dashboard', { exact: true }).click()
  await editor.getByText('Dashboard saved').waitFor()
  const saved = f.app.store.rows.get('kitchen').doc
  assert.deepEqual(saved.entities['cover.shades'].actions, ['set_cover_position'])
  assert.equal(saved.pages[1].cards[1].h, 2)
  assert.equal(saved.pages[1].cards[1].w, 1)
  // Errors at the final save step also leave the dialog and reveal the field.
  await editor.locator('#results .entry').first().click()
  await picker.fill('cover.garage')
  await picker.press('Enter')
  await editor.click('#layout')
  await editor.getByLabel('Enable dashboard').check()
  await editor.locator('#pages button').first().click()
  await editor.click('#save')
  await review.getByRole('button', { name: 'Needs review 1' }).click()
  assert.equal(await grants.count(), 1)
  await grants.getByRole('button', { name: 'Review sensitive access for cover.garage' }).click()
  assert.equal(await editor.locator('#fields :focus').getAttribute('data-field'), 'sensitive')
  await editor.locator('#pages button').first().click()
  await editor.click('#save')
  expectedFailure = 'save'
  await editor.getByText('Save dashboard', { exact: true }).click()
  await review.waitFor({ state: 'hidden' })
  await editor
    .locator('#save-error')
    .filter({ hasText: 'Review sensitive or unclassified entity cover.garage' })
    .waitFor()
  assert.equal(await activePage.textContent(), 'Windows')
  assert.equal(await editor.locator('#canvas .picked').getAttribute('data-index'), '2')
  assert.equal(await editor.locator('#fields :focus').getAttribute('data-field'), 'sensitive')
  assert.equal(f.app.store.rows.get('kitchen').doc.enabled, false)
  assert.equal(expectedFailure, null)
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
  assert.equal(count, 23)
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
    'Browser passed: blinds layouts, save error focus, entity search, card filters, switch states, compact header, local assets, editor, dimmer settings, multi-viewer sync, missed updates, silent socket recovery, wake, reconnects and controls'
  )
} finally {
  await browser.close()
  f.close()
}
