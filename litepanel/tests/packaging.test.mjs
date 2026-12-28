import { readFileSync, existsSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'yaml'
import { ingressAdmin } from '../dist/server.js'
test('only Supervisor with a verified admin identity', () => {
  assert.equal(ingressAdmin('172.30.32.2', 'system-admin'), true)
  assert.equal(ingressAdmin('::ffff:172.30.32.2', 'system-users,system-admin'), true)
  assert.equal(ingressAdmin('127.0.0.1', 'system-admin'), false)
  assert.equal(ingressAdmin('172.30.32.2', 'system-users'), false)
  assert.equal(ingressAdmin('172.30.32.2'), false)
})
test('source installation and private editor', () => {
  const yaml = (path) => parse(readFileSync(path, 'utf8'))
  const app = yaml('config.yaml')
  assert.deepEqual(app.ports, { '8080/tcp': null })
  assert.equal(app.options.viewer_enabled, false)
  assert.equal(app.options.debug_logging, false)
  assert.equal(app.schema.debug_logging, 'bool')
  assert.equal(app.ingress_port, 8099)
  assert.ok(app.panel_admin && app.homeassistant_api && app.ingress && !app.image)
  assert.deepEqual(app.arch, ['amd64', 'aarch64'])
  assert.equal(app.version, JSON.parse(readFileSync('package.json')).version)
  assert.ok(yaml('../repository.yaml').name)
  for (const path of [
    'icon.png',
    'logo.png',
    'Dockerfile',
    'translations/en.yaml',
    'translations/es.yaml'
  ])
    assert.ok(existsSync(path))
  for (const path of ['../.github/workflows/ci.yml', '../.github/workflows/publish.yml'])
    assert.ok(yaml(path).jobs)
})
