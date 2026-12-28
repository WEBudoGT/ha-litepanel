import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
const mark = readFileSync('public/brand.svg', 'utf8')
const logo =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><rect width="300" height="100" rx="22" fill="#f1f0fc"/><g transform="translate(12 12) scale(.76)">' +
  mark.slice(mark.indexOf('<rect'), mark.indexOf('</svg>')) +
  '</g><text x="100" y="64" font-family="Arial" fill="#2a2353" font-weight="bold" font-size="40">LitePanel</text></svg>'
for (const [name, svg, width] of [
  ['icon', mark, 128],
  ['logo', logo, 300]
])
  writeFileSync(
    name + '.png',
    new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  )
