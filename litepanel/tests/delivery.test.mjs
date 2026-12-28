import test from 'node:test'
import assert from 'node:assert/strict'
import { Delivery } from '../dist/delivery.js'

function session(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1000 })
  const events = []
  const d = new Delivery(
    (beat) => events.push(beat),
    () => {
      events.push('snapshot')
      d.track(d.diagnostics().sent + 1)
    },
    () => events.push('timeout')
  )
  t.after(() => d.close())
  return { d, events, tick: (ms) => t.mock.timers.tick(ms) }
}
test('no delivery deadline extension from state receipts or native socket activity alone', (t) => {
  const { d, events, tick } = session(t)
  d.track(1)
  assert.ok(d.accept({ type: 'receipt', seq: 1 }))
  tick(10000)
  tick(10000)
  assert.ok(d.diagnostics().missedHeartbeat)
  d.track(2)
  assert.ok(d.accept({ type: 'receipt', seq: 2 }))
  tick(4999)
  assert.deepEqual(events, [1, 2])
  tick(1)
  assert.deepEqual(events, [1, 2, 'timeout'])
})
test('one outstanding recovery snapshot, even while more state changes arrive', (t) => {
  const { d, events, tick } = session(t)
  d.track(1)
  tick(2500)
  d.track(2)
  tick(500)
  assert.deepEqual(events, ['snapshot'])
  assert.ok(d.diagnostics().syncing)
  d.track(4)
  tick(6500)
  assert.deepEqual(events, ['snapshot'])
  assert.ok(d.accept({ type: 'receipt', seq: 4 }))
  assert.equal(d.diagnostics().syncing, false)
  tick(500)
  const reply = { type: 'receipt', seq: 4, beat: 1 }
  assert.ok(d.accept(reply))
  assert.equal(d.accept(reply), false)
  assert.equal(d.accept({ ...reply, beat: 2 }), false)
  assert.equal(d.accept({ type: 'receipt', seq: 3 }), false)
  assert.equal(d.accept({ type: 'receipt', seq: 5 }), false)
  assert.equal(d.diagnostics().processedAt, 10500)
  assert.equal(d.diagnostics().repliedAt, 11000)
  tick(10000)
  tick(5000)
  assert.deepEqual(events, ['snapshot', 1, 2])
  d.close()
  tick(30000)
  assert.deepEqual(events, ['snapshot', 1, 2])
})
test('updates sent during a resync are tracked once the snapshot is confirmed', (t) => {
  const { d, events, tick } = session(t)
  d.track(1)
  tick(3000)
  d.track(3)
  assert.ok(d.accept({ type: 'receipt', seq: 2 }))
  tick(3000)
  assert.deepEqual(events, ['snapshot', 'snapshot'])
  assert.ok(d.accept({ type: 'receipt', seq: 4 }))
  assert.equal(d.diagnostics().syncing, false)
})
test('a heartbeat that never confirms the recovery snapshot cannot prevent timeout', (t) => {
  const { d, events, tick } = session(t)
  d.track(1)
  d.accept({ type: 'receipt', seq: 1 })
  d.track(2)
  tick(3000)
  tick(7000)
  d.accept({ type: 'receipt', seq: 1, beat: 1 })
  tick(10000)
  d.accept({ type: 'receipt', seq: 1, beat: 2 })
  tick(5000)
  assert.deepEqual(events, ['snapshot', 1, 2, 'timeout'])
})
