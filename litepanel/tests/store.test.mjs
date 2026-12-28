import { Store, decode } from '../dist/store.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const draft = {
  version: 0,
  id: 'home',
  name: 'House',
  theme: 'ink',
  enabled: true,
  access: { allowed_ips: [], allowed_networks: [] },
  grid: { cols: 6, rows: 4, width: 800, height: 480, responsive: true },
  entities: {},
  cards: []
}
test('migrate, reject stale edits, recover disabled, rename and delete', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lite-store-'))
  t.after(() => rmSync(dir, { recursive: true }))
  let store = new Store(dir)
  const { doc, rev } = store.save(draft)
  assert.equal(doc.version, 1)
  store.save({ ...doc, name: 'New' }, doc.id, rev)
  assert.throws(() => store.remove(doc.id, rev))
  assert.throws(() => store.save({ ...doc, id: '../x' }))
  assert.equal(new Store(dir).rows.get('home').doc.name, 'New')
  writeFileSync(join(dir, 'dashboards/home.yaml'), '[')
  store = new Store(dir)
  const saved = store.rows.get('home')
  assert.equal(saved.doc.enabled, false)
  const next = store.save({ ...doc, id: 'new' }, doc.id, saved.rev)
  assert.equal(store.rows.size, 1)
  store.remove('new', next.rev)
  assert.equal(new Store(dir).rows.size, 0)
})
test('reject unsafe or ambiguous YAML', () => {
  for (const x of ['a: &a [42]\nb: *a', 'a: !!js/function foo', 'a: 1\na: 2', '---\n{}\n---\n{}'])
    assert.throws(() => decode(x))
})
