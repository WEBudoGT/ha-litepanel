import { parse } from 'acorn'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('production viewer is ES5 and avoids modern dependencies', () => {
  const s = readFileSync('dist/public/view.js', 'utf8')
  parse(s, { ecmaVersion: 5 })
  assert.doesNotMatch(
    s,
    /\.flat(Map)?\(|replaceAll\(|getRootNode|fromEntries|fetch\(|\.includes\(|\.closest\(|\.append\(/
  )
  assert.doesNotMatch(
    readFileSync('dist/public/view.css', 'utf8'),
    /color-mix|\bgap:|backdrop-filter/
  )
})
