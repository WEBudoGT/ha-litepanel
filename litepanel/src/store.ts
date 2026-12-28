import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync
} from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { parseDocument, stringify } from 'yaml'
import { schema, slug, type Dashboard } from './policy.js'
export function hash(s: string) {
  return createHash('sha256').update(s).digest('hex')
}
export function decode(s: string) {
  if (typeof s !== 'string' || Buffer.byteLength(s) > 900000) throw Error('Document too large')
  const doc = parseDocument(s, { schema: 'core', uniqueKeys: true, stringKeys: true })
  if (doc.errors.length || doc.warnings.length) throw Error('Invalid YAML or unsupported tag')
  return doc.toJS({ maxAliasCount: 0 })
}
export function validate(input: any) {
  // Version 0 used a single top-level array of cards.
  if (input?.version === 0 && Array.isArray(input.cards)) {
    const { cards, ...rest } = input
    input = { ...rest, version: 1, pages: [{ name: 'Home', cards }] }
  }
  const doc = schema.parse(input)
  if (Buffer.byteLength(JSON.stringify(doc)) > 750000) throw Error('Dashboard too large')
  return doc
}
export function encode(doc: Dashboard) {
  return stringify(doc, { lineWidth: 0, aliasDuplicateObjects: false })
}
export function atomic(file: string, data: string) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, data, { mode: 0o600, flush: true, flag: 'wx' })
  renameSync(tmp, file)
}
export class Store {
  rows = new Map<string, { doc: Dashboard; rev: string }>()
  warnings: string[] = []
  private dir: string
  constructor(root: string) {
    this.dir = join(root, 'dashboards')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    for (const file of readdirSync(this.dir)) {
      if (!file.endsWith('.yaml')) continue
      const id = file.slice(0, -5)
      if (!slug.safeParse(id).success) continue
      for (const ext of ['', '.bak'])
        try {
          const doc = validate(decode(readFileSync(join(this.dir, file + ext), 'utf8')))
          if (doc.id !== id) throw Error()
          if (ext) doc.enabled = false
          this.rows.set(id, { doc, rev: randomUUID() })
          break
        } catch {
          this.warnings.push(
            ext ? 'No valid backup for ' + id : 'Invalid ' + file + ' · recovery disables access'
          )
        }
    }
  }
  private check(id: string, rev: string) {
    slug.parse(id)
    if (this.rows.get(id)?.rev !== rev || !rev) throw Error('Stale edit. Reload before saving.')
  }
  save(input: unknown, previous?: string, rev?: string) {
    const doc = validate(input)
    if (previous) this.check(previous, rev!)
    const file = join(this.dir, doc.id + '.yaml')
    if (previous !== doc.id && existsSync(file)) throw Error('URL already in use')
    const data = encode(doc)
    if (Buffer.byteLength(data) > 900000) throw Error('YAML too large')
    if (previous && previous !== doc.id) this.remove(previous, rev!)
    if (previous === doc.id) atomic(file + '.bak', encode(this.rows.get(previous)!.doc))
    try {
      atomic(file, data)
    } catch (e) {
      if (previous && previous !== doc.id) {
        const old = join(this.dir, previous + '.yaml')
        atomic(old, readFileSync(old + '.bak', 'utf8'))
        this.rows.set(previous, {
          doc: validate(decode(readFileSync(old, 'utf8'))),
          rev: randomUUID()
        })
      }
      throw e
    }
    const row = { doc, rev: randomUUID() }
    this.rows.set(doc.id, row)
    return row
  }
  remove(id: string, rev: string) {
    this.check(id, rev)
    const file = join(this.dir, id + '.yaml')
    atomic(file + '.bak', encode(this.rows.get(id)!.doc))
    unlinkSync(file)
    this.rows.delete(id)
  }
}
