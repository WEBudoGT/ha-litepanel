import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { isIP } from 'node:net'
export function normalize(ip: string) {
  if (!isIP(ip)) throw Error('Invalid IP address')
  return ipaddr.process(ip).toString()
}
export function includes(ip: string, net: string) {
  try {
    const a = ipaddr.parse(normalize(ip))
    if (!net.includes('/')) return normalize(net) === a.toString()
    const [b, bits] = ipaddr.parseCIDR(net)
    return a.kind() === b.kind() && a.match(b, bits)
  } catch {
    return false
  }
}
export const network = z
  .string()
  .max(64)
  .refine((s) => {
    const [addr, prefix] = s.split('/')
    return (
      !!isIP(addr) &&
      !s.includes('%') &&
      (!s.includes('/') ||
        (/^\d+$/.test(prefix) &&
          ipaddr.isValidCIDR(s) &&
          !(addr.includes(':') && ipaddr.process(addr).kind() === 'ipv4')))
    )
  }, 'Invalid IP or CIDR')
export function peer(address: string, forwarded: string | undefined, trust: string[]) {
  let current = normalize(address)
  for (const item of (forwarded || '').split(',').reverse()) {
    if (!forwarded || !trust.some((n) => includes(current, n))) break
    current = normalize(item.trim())
  }
  return current
}
const toggles = ['turn_on', 'turn_off']
const coverFeatures: Record<string, number> = {
  open_cover: 1,
  stop_cover: 8,
  close_cover: 2,
  set_cover_position: 4
}
// HA MediaPlayerEntityFeature masks. Volume steps also work with VOLUME_SET.
const mediaFeatures: Record<string, number> = {
  media_play: 16384,
  media_pause: 1,
  media_previous_track: 16,
  media_next_track: 32,
  volume_down: 1024 | 4,
  volume_mute: 8,
  volume_up: 1024 | 4
}
export const controls: Record<string, string[]> = {
  light: [...toggles, 'brightness'],
  media_player: Object.keys(mediaFeatures),
  switch: toggles,
  fan: [...toggles, 'percentage'],
  climate: ['set_temperature'],
  cover: Object.keys(coverFeatures),
  button: ['press'],
  input_button: ['press'],
  input_boolean: toggles,
  lock: ['lock', 'unlock'],
  scene: ['turn_on'],
  script: ['turn_on'],
  automation: toggles,
  group: toggles
}
export const themes = [
  'ha-dark',
  'daylight',
  'glass',
  'hearth',
  'ink',
  'sage',
  'soft',
  'bauhaus',
  'terminal'
] as const
export const types = [
  'light',
  'brightness',
  'media_player',
  'switch',
  'fan',
  'sensor',
  'binary_sensor',
  'temperature',
  'humidity',
  'climate',
  'cover',
  'button',
  'list',
  'status',
  'clock',
  'date',
  'weather',
  'text',
  'heading',
  'divider',
  'navigation',
  'horizontal',
  'vertical'
] as const
const fixed = ['clock', 'date', 'text', 'heading', 'divider', 'navigation']
const many = ['horizontal', 'vertical', 'list']
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/)
export const slug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
  .refine((s) => !['constructor', 'prototype'].includes(s))
const entity = z
  .string()
  .regex(/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/)
  .max(255)
const label = z.string().trim().min(1).max(100)
const int = (a: number, b: number) => z.number().int().min(a).max(b)
const limits = z.strictObject({
  min_temperature: z.number().min(-50).max(150).optional(),
  max_temperature: z.number().min(-50).max(150).optional(),
  min_brightness: int(1, 255).optional(),
  max_brightness: int(1, 255).optional(),
  min_percentage: int(1, 100).optional(),
  max_percentage: int(1, 100).optional()
})
const rule = z.strictObject({
  actions: z.array(z.string()).max(8),
  limits: limits.default({}),
  sensitive: z.boolean().default(false)
})
const card = z.strictObject({
  type: z.enum(types),
  x: int(0, 47),
  y: int(0, 47),
  w: int(1, 48),
  h: int(1, 48),
  entity: entity.optional(),
  items: z.array(entity).min(1, 'Select at least one member').max(32).optional(),
  name: label.optional(),
  icon: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/)
    .optional(),
  color: color.optional(),
  font: int(10, 120).optional(),
  when: z.strictObject({ entity, state: z.string().max(255) }).optional(),
  text: z.string().max(1024).optional(),
  page: int(0, 19).optional(),
  hour12: z.boolean().optional(),
  compact_dimmer: z.boolean().optional(),
  precision: int(0, 4).optional(),
  unit: z.string().max(20).optional()
})
export const schema = z
  .strictObject({
    version: z.literal(1),
    id: slug,
    name: label,
    enabled: z.boolean().default(false),
    theme: z.enum(themes),
    style: z
      .strictObject({
        background: color.optional(),
        card: color.optional(),
        text: color.optional(),
        accent: color.optional(),
        active: color.optional(),
        inactive: color.optional(),
        radius: int(0, 60).optional(),
        font: int(10, 60).optional(),
        spacing: int(0, 60).optional(),
        image: z
          .string()
          .max(500000)
          .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/)
          .optional(),
        name: label.optional()
      })
      .default({}),
    lite: z.boolean().default(true),
    access: z.strictObject({
      allowed_ips: z.array(network.refine((s) => !s.includes('/'))).max(128),
      allowed_networks: z.array(network.refine((s) => s.includes('/'))).max(128),
      devices: z.record(slug, z.string().regex(/^[a-f0-9]{64}$/)).default({}),
      require_device: z.boolean().default(false)
    }),
    entities: z.record(entity, rule),
    grid: z.strictObject({
      cols: int(1, 48),
      rows: int(1, 48),
      width: int(240, 4096),
      height: int(240, 4096),
      responsive: z.boolean()
    }),
    pages: z
      .array(z.strictObject({ name: label, cards: z.array(card).max(150) }))
      .min(1)
      .max(20)
  })
  .superRefine((d, ctx) => {
    const err = (message: string, path: (string | number)[] = []) =>
      ctx.addIssue({ code: 'custom', message, path })
    if (Object.keys(d.entities).length > 300) err('Maximum 300 entities')
    for (const [id, r] of Object.entries(d.entities)) {
      const domain = id.split('.')[0]
      if (r.actions.some((a) => !Object.hasOwn(controls, domain) || !controls[domain].includes(a)))
        err('Invalid action for ' + id, ['entities', id, 'actions'])
      for (const kind of ['temperature', 'brightness', 'percentage'] as const) {
        const [lo, hi] = bounds(kind, r.limits)
        if (lo > hi) err('Reversed limits for ' + id, ['entities', id, 'limits', 'min_' + kind])
      }
    }
    for (const [page, p] of d.pages.entries())
      for (const [index, c] of p.cards.entries()) {
        const at = (key: string) => ['pages', page, 'cards', index, key]
        if (c.x + c.w > d.grid.cols || c.y + c.h > d.grid.rows)
          err('Card outside grid on ' + p.name, at(c.x + c.w > d.grid.cols ? 'w' : 'h'))
        if (many.includes(c.type)) {
          if (!c.items) err('Select members for ' + c.type, at('items'))
        } else if (!fixed.includes(c.type) && !c.entity)
          err('Select an entity for ' + c.type.replaceAll('_', ' '), at('entity'))
        else if (c.type === 'media_player' && !c.entity?.startsWith('media_player.'))
          err('Select a media player entity', at('entity'))
        if (c.entity && !d.entities[c.entity])
          err('Missing read permission for ' + c.entity, at('entity'))
        if (c.when && !d.entities[c.when.entity])
          err('Missing read permission for ' + c.when.entity, at('when'))
        c.items?.forEach((id, i) => {
          if (!d.entities[id]) err('Missing read permission for ' + id, [...at('items'), i])
        })
        if (c.type === 'navigation' && (c.page === undefined || !d.pages[c.page]))
          err('Choose a navigation page', at('page'))
      }
  })
export type Dashboard = z.infer<typeof schema>
export type State = { state: string; [k: string]: any }
export type Info = {
  name: string
  area: string
  device: string
  platform: string
  className: string
  group: boolean
}
export function risky(id: string, meta?: Info) {
  return (
    !meta ||
    !meta.platform ||
    meta.group ||
    /^(lock|alarm_control_panel|camera|automation|script|scene|group)\./.test(id) ||
    /garage|gate|door|lock|alarm|template|group/i.test(
      [id, meta.name, meta.className, meta.platform].join(' ')
    )
  )
}
export function allowed(d: Dashboard, ip: string) {
  return (
    d.enabled &&
    [...d.access.allowed_ips, ...d.access.allowed_networks].some((n) => includes(ip, n))
  )
}
function bounds(kind: 'temperature' | 'percentage' | 'brightness', l: z.infer<typeof limits>) {
  return [
    l[`min_${kind}`] ?? (kind === 'temperature' ? 18 : 1),
    l[`max_${kind}`] ?? (kind === 'temperature' ? 28 : kind === 'percentage' ? 100 : 255)
  ]
}
export function available(id: string, s: State) {
  const domain = id.split('.')[0],
    f = s.supported_features || 0
  return (Object.hasOwn(controls, domain) ? controls[domain] : []).filter((a) => {
    if (domain === 'media_player') return !!(f & mediaFeatures[a])
    if (domain === 'fan' && f & 48) {
      if (a === 'turn_on') return !!(f & 32)
      if (a === 'turn_off') return !!(f & 16)
    }
    if (a === 'brightness') return !!s.dimmable
    if (a === 'percentage' || a === 'set_temperature') return !!(f & 1)
    if (domain === 'cover') return !!(f & coverFeatures[a])
    return true
  })
}
export const command = z.strictObject({
  type: z.literal('action'),
  requestId: int(1, 2147483647),
  id: entity,
  action: z.string().max(32),
  value: z.number().optional()
})
export function service(d: Dashboard, m: z.infer<typeof command>, s?: State, meta?: Info) {
  const { id, action, value } = m,
    r = d.entities[id],
    domain = id.split('.')[0]
  if (
    !r ||
    !s ||
    !r.actions.includes(action) ||
    !available(id, s).includes(action) ||
    (!r.sensitive && risky(id, meta)) ||
    s.state === 'unavailable' ||
    (s.state === 'unknown' && !['button', 'input_button', 'scene', 'script'].includes(domain))
  )
    throw Error('Denied')
  const data: Record<string, number | boolean> = {}
  if (action === 'set_cover_position') {
    if (value === undefined || !Number.isInteger(value) || value < 0 || value > 100)
      throw Error('Invalid cover position')
    data.position = value
  } else if (['set_temperature', 'percentage', 'brightness'].includes(action)) {
    const key =
      action === 'set_temperature' ? 'temperature' : (action as 'percentage' | 'brightness')
    const [lo, hi] = bounds(key, r.limits)
    if (
      value === undefined ||
      value < lo ||
      value > hi ||
      (key !== 'temperature' && !Number.isInteger(value)) ||
      (key === 'temperature' && (value < (s.min_temp ?? -50) || value > (s.max_temp ?? 150)))
    )
      throw Error('Outside limits')
    data[key] = value
  } else if (value !== undefined) throw Error('Unexpected value')
  if (action === 'volume_mute') {
    if (typeof s.is_volume_muted !== 'boolean') throw Error('Unknown mute state')
    data.is_volume_muted = !s.is_volume_muted
  }
  return {
    type: 'call_service',
    domain,
    service:
      action === 'brightness' ? 'turn_on' : action === 'percentage' ? 'set_percentage' : action,
    target: { entity_id: id },
    service_data: data
  }
}
