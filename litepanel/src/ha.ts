import { WebSocket } from 'ws'
import { EventEmitter } from 'node:events'
import { available, risky, type Info, type State } from './policy.js'
import type { Logger } from './log.js'
export function project(entity: any): State {
  const a = entity?.attributes || {},
    s: State = { state: String(entity?.state ?? 'unavailable').slice(0, 255) }
  const domain = entity?.entity_id?.split('.')[0]
  const keys: Record<string, string[]> = {
    light: ['brightness'],
    fan: ['percentage'],
    climate: ['temperature', 'current_temperature', 'min_temp', 'max_temp', 'target_temp_step'],
    weather: ['temperature', 'humidity'],
    cover: ['current_position']
  }
  for (const k of [...(keys[domain] || []), 'supported_features'])
    if (Number.isFinite(a[k])) s[k] = a[k]
  if (domain === 'cover' && (s.current_position < 0 || s.current_position > 100))
    delete s.current_position
  if (domain === 'media_player') {
    if (typeof a.is_volume_muted === 'boolean') s.is_volume_muted = a.is_volume_muted
    if (Number.isFinite(a.volume_level) && a.volume_level >= 0 && a.volume_level <= 1)
      s.volume_level = a.volume_level
    for (const k of ['media_title', 'media_artist', 'media_album_name'])
      if (typeof a[k] === 'string') s[k] = a[k].slice(0, 160)
    for (const k of ['media_duration', 'media_position'])
      if (Number.isFinite(a[k]) && a[k] >= 0) s[k] = Math.floor(a[k])
    if (s.media_position != null && typeof a.media_position_updated_at === 'string') {
      const at = Date.parse(a.media_position_updated_at)
      if (Number.isFinite(at)) s.media_position_updated_at = at
    }
  }
  if (domain === 'light')
    s.dimmable = Array.isArray(a.supported_color_modes)
      ? a.supported_color_modes.some((v: string) => !['unknown', 'onoff'].includes(v))
      : !!(s.supported_features & 1 || s.brightness != null)
  const unit = a.unit_of_measurement || a.temperature_unit
  if (typeof unit === 'string') s.unit = unit.slice(0, 20)
  return s
}
export class HA extends EventEmitter {
  states = new Map<string, State>()
  info = new Map<string, Info>()
  online = false
  lastError = ''
  lastActivity = 0
  private serial = 0
  private stopped = false
  private socket?: WebSocket
  private retry?: NodeJS.Timeout
  private pending = new Map<number, { resolve: (value: any) => void; reject: () => void }>()
  constructor(
    private url: string,
    private token: string,
    private timeout = 12000,
    private log?: Logger
  ) {
    super()
  }
  private send(body: object) {
    const id = ++this.serial
    return new Promise<any>((resolve, reject) => {
      if (this.socket?.readyState !== WebSocket.OPEN) return reject(Error('Offline'))
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.lastError = 'Request timed out'
        reject(Error('HA timeout'))
        this.socket?.terminate()
      }, this.timeout)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: () => {
          clearTimeout(timer)
          reject(Error('HA rejected request'))
        }
      })
      this.socket.send(JSON.stringify({ ...body, id }))
    })
  }
  call(body: object) {
    if (!this.online) throw Error('Offline')
    return this.send(body)
  }
  private store(id: string, entity: any) {
    const prev = this.info.get(id),
      a = entity?.attributes || {}
    const meta = {
      area: prev?.area || '',
      device: prev?.device || '',
      platform: prev?.platform || '',
      name: String(a.friendly_name || prev?.name || id).slice(0, 128),
      className: String(a.device_class || ''),
      group: !!a.entity_id
    }
    this.info.set(id, meta)
    const s = project(entity)
    if (
      this.online &&
      JSON.stringify(this.states.get(id)) === JSON.stringify(s) &&
      JSON.stringify(prev) === JSON.stringify(meta)
    )
      return
    this.states.set(id, s)
    if (this.online) this.emit('state', id, s)
  }
  catalog() {
    return [...this.info].map(([id, m]) => ({
      id,
      ...m,
      ...this.states.get(id),
      risky: risky(id, m),
      actions: available(id, this.states.get(id)!)
    }))
  }
  start(attempt = 0) {
    if (this.stopped || this.socket) return
    this.lastError = ''
    this.log?.debug(`Connecting to Home Assistant (attempt ${attempt + 1})`)
    const socket = (this.socket = new WebSocket(this.url, {
      perMessageDeflate: false,
      handshakeTimeout: this.timeout,
      maxPayload: 64 * 1024 * 1024
    }))
    let alive = true,
      auth = false
    const deadline = setTimeout(() => {
      this.lastError = 'Connection setup timed out'
      socket.terminate()
    }, this.timeout * 2)
    const heartbeat = setInterval(() => {
      if (!alive) {
        this.lastError = 'Heartbeat timed out'
        return socket.terminate()
      }
      if (socket.readyState === WebSocket.OPEN) {
        alive = false
        socket.ping()
      }
    }, 20000)
    socket.on('pong', () => {
      alive = true
      this.lastActivity = Date.now()
    })
    socket.on('error', () => {
      this.lastError ||= 'Connection error'
    })
    socket.on('close', () => {
      clearTimeout(deadline)
      clearInterval(heartbeat)
      this.socket = undefined
      this.online = false
      for (const p of this.pending.values()) p.reject()
      this.pending.clear()
      this.emit('status', false)
      if (!this.stopped) {
        this.log?.warn(`Home Assistant disconnected (${this.lastError || 'socket closed'})`)
        const delay = Math.round(
          Math.min(30000, 400 * 2 ** Math.min(7, attempt)) * (0.75 + Math.random() / 2)
        )
        this.log?.debug(`Retrying Home Assistant in ${delay} ms`)
        this.retry = setTimeout(() => this.start(attempt + 1), delay)
      }
    })
    // Subscribe before taking the snapshot. Replay changes that arrive during discovery.
    const buffer = new Map<string, any>()
    const sync = async () => {
      await this.send({ type: 'subscribe_events', event_type: 'state_changed' })
      const [states, areas, devices, entities] = await Promise.all([
        this.send({ type: 'get_states' }),
        ...['area', 'device', 'entity'].map((k) =>
          this.send({ type: 'config/' + k + '_registry/list' }).catch(() => [])
        )
      ])
      if (socket.readyState !== WebSocket.OPEN) return
      const map = (arr: any[], key: string) => new Map(arr.map((v) => [v[key], v]))
      const aa = map(areas, 'area_id'),
        dd = map(devices, 'id'),
        ee = map(entities, 'entity_id')
      this.info.clear()
      this.states.clear()
      for (const item of states) {
        const id = item.entity_id,
          e = ee.get(id),
          d = dd.get(e?.device_id)
        this.info.set(id, {
          platform: e?.platform || '',
          area: aa.get(e?.area_id || d?.area_id)?.name || '',
          device: d?.name_by_user || d?.name || '',
          name: e?.name || id,
          className: '',
          group: false
        })
        this.store(id, item)
      }
      for (const [id, item] of buffer) this.store(id, item)
      buffer.clear()
      clearTimeout(deadline)
      attempt = 0
      this.lastError = ''
      this.online = true
      this.log?.info('Home Assistant connected')
      this.log?.debug(`State synchronized (${this.states.size} entities)`)
      this.emit('status', true)
    }
    socket.on('message', (raw) => {
      this.lastActivity = Date.now()
      try {
        const msg = JSON.parse(raw.toString())
        if (msg.type === 'auth_required' && !auth)
          socket.send(JSON.stringify({ type: 'auth', access_token: this.token }))
        else if (msg.type === 'auth_invalid') {
          this.lastError = 'Authentication failed'
          socket.terminate()
        } else if (msg.type === 'auth_ok' && !auth) {
          auth = true
          sync().catch(() => {
            this.lastError ||= 'Synchronization failed'
            socket.terminate()
          })
        } else if (msg.type === 'result') {
          const p = this.pending.get(msg.id)
          if (!p) return
          this.pending.delete(msg.id)
          msg.success ? p.resolve(msg.result) : p.reject()
        } else if (msg.type === 'event' && msg.event?.event_type === 'state_changed') {
          const { entity_id: id, new_state: state } = msg.event.data
          if (!this.online) buffer.set(id, state)
          else this.store(id, state)
        }
      } catch {
        this.lastError = 'Invalid Home Assistant message'
        socket.terminate()
      }
    })
  }
  stop() {
    this.stopped = true
    clearTimeout(this.retry)
    this.socket?.terminate()
  }
}
