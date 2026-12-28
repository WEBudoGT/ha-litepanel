'use strict'
const $ = (id) => document.getElementById(id),
  el = (parent, tag, text, cls) => {
    const n = document.createElement(tag)
    if (text !== undefined) n.textContent = text
    if (cls) n.className = cls
    parent.append(n)
    return n
  }
const btn = (p, s, fn, cls = 'block') => {
  const b = el(p, 'button', s, cls)
  b.onclick = fn
  return b
}
const line = (p) => el(p, 'div', '', 'line'),
  hint = (p, s) => el(p, 'p', s, 'hint')
const clone = (v) => JSON.parse(JSON.stringify(v)),
  cards = () => d.pages[page].cards
let config,
  rows,
  d,
  original,
  page = 0,
  selected = -1,
  mode = 'layout',
  library = 'entities',
  catalog = {},
  historyBack = [],
  historyNext = [],
  zoom = 0,
  scale = 1,
  display,
  preview,
  dirty = false,
  drag,
  filters = {},
  live
const fixed = ['clock', 'date', 'text', 'heading', 'divider', 'navigation'],
  many = ['list', 'horizontal', 'vertical']
const prettify = (s) => s.replaceAll('_', ' ').replace(/^./, (x) => x.toUpperCase())
function notify(s) {
  if ($('dialog').open) return alert(s)
  $('toast').hidden = false
  $('toast').textContent = s
  clearTimeout(notify.timer)
  notify.timer = setTimeout(() => ($('toast').hidden = true), 4000)
}
window.addEventListener('unhandledrejection', (e) => notify(e.reason.message))
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = ''
  }
})
async function api(path, body) {
  const r = await fetch(
    'api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Panel': config.csrf },
          body: JSON.stringify(body)
        }
      : {}
  )
  if (!r.headers.get('content-type')?.includes('json'))
    throw Error('Session expired. Reload the editor.')
  const result = await r.json()
  if (!r.ok) throw Object.assign(Error(result.error), { path: result.path, issue: result.message })
  return result
}
function close() {
  if (preview) {
    preview.destroy()
    preview = null
  }
  $('dialog').close()
}
$('close').onclick = close
$('dialog').oncancel = close
function modal(title, full = false) {
  close()
  const dialog = $('dialog')
  dialog.className = full ? 'full' : ''
  dialog.querySelector('h2').textContent = title
  $('content').replaceChildren()
  dialog.showModal()
  return $('content')
}
function field(p, title, value, change, type = 'text', opts = {}) {
  const l = el(p, 'label', title),
    list = Array.isArray(type)
  const n = el(l, list ? 'select' : type === 'textarea' ? 'textarea' : 'input')
  if (list)
    for (const v of type) {
      const [id, name] = Array.isArray(v) ? v : [v, v]
      n.add(new Option(name, id))
    }
  else if (type !== 'textarea') n.type = type
  Object.assign(n, opts)
  if (type === 'checkbox') {
    n.checked = !!value
    l.prepend(n)
  } else n.value = value ?? ''
  n.onchange = () =>
    change(type === 'checkbox' ? n.checked : type === 'number' ? Number(n.value) : n.value)
  return n
}
function checkpoint() {
  historyBack.push(clone(d))
  if (historyBack.length > 40) historyBack.shift()
  historyNext = []
  dirty = true
}
function change(fn) {
  checkpoint()
  fn()
  refresh()
}
function undo(from, to) {
  if (!from.length) return
  to.push(d)
  d = from.pop()
  page = 0
  selected = -1
  dirty = true
  refresh()
}
$('undo').onclick = () => undo(historyBack, historyNext)
$('redo').onclick = () => undo(historyNext, historyBack)
function blank(name = 'My home', id = 'my-home') {
  return {
    version: 1,
    name,
    id,
    theme: 'ha-dark',
    style: {},
    lite: true,
    enabled: false,
    access: { allowed_ips: [], allowed_networks: [], require_device: false, devices: {} },
    entities: {},
    grid: { width: 1280, height: 800, cols: 6, rows: 4, responsive: true },
    pages: [{ name: 'Home', cards: [] }]
  }
}
function openDoc(row, doc) {
  close()
  original = row
  d = clone(doc || row.doc)
  dirty = !!doc
  page = 0
  zoom = 0
  selected = -1
  historyBack = []
  historyNext = []
  mode = 'layout'
  refresh()
}
function leave() {
  return !dirty || confirm('Discard unsaved changes?')
}
function uniqueSlug(base) {
  let candidate = base
  for (let n = 2; rows.some((row) => row.doc.id === candidate); n++) {
    const suffix = '-' + n
    candidate = base.slice(0, 63 - suffix.length) + suffix
  }
  return candidate
}
function newDashboard() {
  if (!leave()) return
  const p = modal('Create dashboard')
  const form = el(p, 'form')
  const name = field(form, 'Name', 'My home', () => {}, 'text', { required: true, maxLength: 100 })
  const slug = field(form, 'URL slug', uniqueSlug('my-home'), () => {}, 'text', {
    required: true,
    maxLength: 63,
    pattern: '[a-z0-9][a-z0-9\\-]*'
  })
  let customSlug = false
  name.oninput = () => {
    name.setCustomValidity('')
    if (customSlug) return
    const base = name.value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    const safe = !base || ['constructor', 'prototype'].includes(base) ? 'dashboard' : base
    slug.value = uniqueSlug(safe.slice(0, 63))
    slug.setCustomValidity('')
  }
  slug.oninput = () => {
    customSlug = true
    slug.setCustomValidity('')
  }
  hint(form, 'The viewer uses /d/ followed by this slug. Save the dashboard when it is ready.')
  const submit = el(form, 'button', 'Create dashboard', 'block primary')
  submit.type = 'submit'
  form.onsubmit = (event) => {
    event.preventDefault()
    if (!name.value.trim()) {
      name.setCustomValidity('Enter a dashboard name.')
      return name.reportValidity()
    }
    if (
      ['constructor', 'prototype'].includes(slug.value) ||
      uniqueSlug(slug.value) !== slug.value
    ) {
      slug.setCustomValidity('Choose an available URL slug.')
      return slug.reportValidity()
    }
    openDoc(null, blank(name.value.trim(), slug.value))
  }
  name.select()
}
$('manage').onclick = () => {
  const p = modal('Dashboards')
  for (const row of rows) {
    const r = line(p)
    btn(
      r,
      row.doc.name,
      () => {
        if (leave()) openDoc(row)
      },
      ''
    )
    el(r, 'small', '/d/' + row.doc.id + ' · ' + (row.doc.enabled ? 'Enabled' : 'Disabled'))
    btn(
      r,
      'Duplicate',
      () => {
        if (!leave()) return
        const x = clone(row.doc)
        x.name = x.name.slice(0, 95) + ' copy'
        x.id = uniqueSlug(x.id.slice(0, 58) + '-copy')
        x.enabled = false
        x.access.devices = {}
        openDoc(null, x)
      },
      'right'
    )
    btn(
      r,
      'Delete',
      async () => {
        if (!confirm('Delete ' + row.doc.name + ' and disconnect all viewers?')) return
        await api('delete', { id: row.doc.id, rev: row.rev })
        rows = rows.filter((x) => x !== row)
        if (original === row) openDoc(rows[0], rows.length ? null : blank())
        else $('manage').click()
      },
      'danger'
    )
  }
  btn(p, '＋ Create dashboard', newDashboard, 'block primary')
  const file = field(
    p,
    'Import dashboard YAML',
    '',
    async () => {
      const f = file.files[0]
      if (!f || !leave()) return
      const { doc } = await api('import', { yaml: await f.text() })
      doc.enabled = false
      openDoc(null, doc)
    },
    'file',
    { accept: '.yml,.yaml' }
  )
  hint(p, 'Imports and copies start disabled. Choose a unique URL before saving.')
}
$('yaml').onclick = async () => {
  const { yaml } = await api('export', { doc: d })
  const p = modal('Edit YAML', true),
    n = el(p, 'textarea')
  n.value = yaml
  n.spellcheck = false
  const r = line(p)
  btn(
    r,
    'Validate and apply',
    async () => {
      const { doc } = await api('import', { yaml: n.value })
      close()
      change(() => {
        d = doc
        page = 0
        selected = -1
      })
    },
    'primary'
  )
  const a = el(r, 'a', 'Export YAML', 'download')
  a.download = d.id + '.yaml'
  a.onclick = () => {
    a.href = 'data:text/yaml;charset=utf-8,' + encodeURIComponent(n.value)
  }
}
$('share').onclick = () => {
  const p = modal('Viewer link')
  let url = (config.viewerOrigin || 'http://' + location.hostname + ':8090') + '/d/' + d.id
  if (!config.enabled || !d.enabled || dirty)
    el(p, 'p', 'Save and enable the dashboard and viewer port before connecting.', 'warning')
  const qr = el(p, 'img', '', 'qr')
  qr.alt = 'Dashboard QR code'
  const draw = async (v) => {
    url = v
    qr.src = (await api('qr', { url })).data
  }
  const input = field(p, 'Viewer URL · adjust the external host and port', url, draw)
  draw(url)
  btn(
    p,
    'Copy URL',
    async () => {
      input.select()
      if (navigator.clipboard) await navigator.clipboard.writeText(input.value)
      else if (!document.execCommand('copy')) return
      close()
      notify('Link copied')
    },
    'block primary'
  )
}
$('diagnostics').onclick = async () => {
  const x = await api('diagnostics', {}),
    p = modal('Diagnostics'),
    time = (n) => (n ? new Date(n).toLocaleString() : 'Never')
  el(p, 'h3', 'Home Assistant · ' + (x.online ? 'Connected' : 'Offline'))
  hint(p, 'Last activity ' + time(x.last) + ' ' + x.error)
  for (const w of x.warnings) el(p, 'p', w, 'warning')
  el(p, 'h3', x.viewers.length + ' connected viewers')
  for (const v of x.viewers) {
    const delivery = v.delivery
    el(p, 'hr')
    el(p, 'strong', v.dashboard + ' · ' + v.ip + ' · v' + v.version)
    hint(p, 'Socket activity · ' + time(v.last))
    if (delivery) {
      const pending = delivery.sent - delivery.processed
      const status = delivery.missedHeartbeat
        ? 'Viewer reply overdue'
        : delivery.syncing
          ? 'Resyncing'
          : pending
            ? pending + ' pending'
            : 'Up to date'
      el(p, 'p', status + ' · Processed ' + delivery.processed + ' of ' + delivery.sent)
      hint(p, 'Last processed update · ' + time(delivery.processedAt))
      hint(p, 'Last viewer heartbeat reply · ' + time(delivery.repliedAt))
      hint(p, 'Recovery snapshots this connection · ' + delivery.resyncs)
    } else hint(p, 'Delivery tracking unavailable. Reload this viewer to update it.')
    if (v.error) el(p, 'p', v.error, 'warning')
  }
  btn(p, 'Refresh', $('diagnostics').onclick)
}
function showSaveError(error) {
  const [section, index, part, item, field, detail] = error.path || []
  if (!section) return notify(error.message)
  const reason = error.issue || error.message
  close()
  let key, permission
  if (section === 'pages' && d.pages[index]) {
    page = index
    selected = part === 'cards' && cards()[item] ? item : -1
    mode = 'card'
    key = field === 'when' && detail === 'state' ? 'state' : field
    if (field === 'items' && typeof detail === 'number') key = 'member-' + detail
  } else if (section === 'entities') {
    permission = index
    key = part === 'limits' ? item : part
    const owner = d.pages.findIndex((p) => p.cards.some((c) => linked(c).includes(index)))
    if (owner >= 0) {
      page = owner
      selected = cards().findIndex((c) => linked(c).includes(index))
    } else selected = -1
    mode = selected < 0 ? 'access' : 'card'
  } else {
    mode = section === 'access' ? 'access' : section === 'style' ? 'theme' : 'layout'
    key = index || section
    selected = -1
  }
  refresh()
  const card = $('canvas').querySelector('.picked')
  if (card) {
    card.classList.add('invalid-card')
    card.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const fields = [...$('fields').querySelectorAll('[data-field]')]
  const input = fields.find((n) => n.dataset.field === key && n.dataset.permission === permission)
  const message = (card ? d.pages[page].name + ' · Card ' + (selected + 1) + ' · ' : '') + reason
  notify(message)
  if (!input) return
  const note = el($('fields'), 'div', reason, 'field-error')
  note.id = 'save-error'
  note.setAttribute('role', 'alert')
  const group = input.closest('.entity-picker, .line') || input.closest('label')
  group.before(note)
  input.setAttribute('aria-invalid', 'true')
  input.setAttribute('aria-describedby', note.id)
  group.scrollIntoView({ block: 'center', inline: 'nearest' })
  input.focus({ preventScroll: true })
  input.addEventListener(
    'change',
    () => {
      input.removeAttribute('aria-invalid')
      input.removeAttribute('aria-describedby')
      note.remove()
      card?.classList.remove('invalid-card')
    },
    { once: true }
  )
}
function actionLabel(action, limits) {
  switch (action) {
    case 'brightness':
      return 'Brightness ' + (limits.min_brightness ?? 1) + '–' + (limits.max_brightness ?? 255)
    case 'percentage':
      return 'Speed ' + (limits.min_percentage ?? 1) + '–' + (limits.max_percentage ?? 100) + '%'
    case 'set_cover_position':
      return 'Position 0–100%'
    case 'set_temperature':
      return (
        'Temperature ' + (limits.min_temperature ?? 18) + '–' + (limits.max_temperature ?? 28) + '°'
      )
    default:
      return prettify(action.replace(/^media_/, '').replace(/_cover$/, ''))
  }
}
function reviewAccess(parent) {
  const summary = el(parent, 'section', '', 'review-summary')
  const top = line(summary)
  el(top, 'strong', d.name)
  el(top, 'span', d.enabled ? 'Enabled' : 'Disabled', d.enabled ? 'enabled' : '')
  btn(
    top,
    'Edit access',
    () => {
      close()
      mode = 'access'
      inspect()
      $('inspector').scrollTop = 0
      $('fields').querySelector('textarea').focus()
    },
    'review-link right'
  )
  el(summary, 'small', '/d/' + d.id)
  const access = el(summary, 'div', '', 'review-access')
  const addresses = [...d.access.allowed_ips, ...d.access.allowed_networks]
  const devices = Object.keys(d.access.devices)
  const network = el(access, 'div')
  el(network, 'small', 'Allowed addresses and networks')
  el(network, 'div', addresses.join(', ') || 'No addresses allowed')
  const keys = el(access, 'div')
  el(keys, 'small', 'Device key')
  el(keys, 'div', d.access.require_device ? 'Required' : 'Not required')
  if (devices.length) el(keys, 'small', 'Registered devices · ' + devices.join(', '))
  if (
    d.enabled &&
    (!addresses.length || (d.access.require_device && !devices.length) || !config.enabled)
  )
    el(
      summary,
      'div',
      !config.enabled
        ? 'The viewer is disabled in app settings.'
        : !addresses.length
          ? 'Add an address or network to let viewers connect.'
          : 'Generate a device key to let viewers connect.',
      'review-notice'
    )
}
function reviewEntities(parent) {
  const entries = Object.entries(d.entities)
    .map(([id, grant]) => {
      const info = catalog[id]
      const name =
        info?.name && info.name !== id ? info.name : id.split('.')[1].replaceAll('_', ' ')
      const needsReview = !grant.sensitive && (info?.risky ?? true)
      const control = grant.actions.length > 0
      return {
        id,
        name,
        grant,
        control,
        needsReview,
        priority: needsReview ? 0 : grant.sensitive ? 1 : control ? 2 : 3
      }
    })
    .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
  if (!entries.length) {
    hint(parent, 'This dashboard has no entity permissions.')
    return
  }
  if (entries.length > 4) $('dialog').classList.add('long-review')
  const pending = entries.filter((e) => e.needsReview).length
  if (pending)
    el(
      parent,
      'p',
      d.enabled
        ? 'Review sensitive or unclassified access before saving.'
        : 'Review sensitive or unclassified access before enabling this dashboard.',
      'warning'
    )
  const toolbar = el(parent, 'div', '', 'review-tools')
  const filters = el(toolbar, 'div', '', 'review-filters')
  const search = el(toolbar, 'input')
  search.type = 'search'
  search.placeholder = 'Search name or entity ID'
  search.setAttribute('aria-label', 'Search permissions')
  const list = el(parent, 'ul', '', 'review-list')
  list.setAttribute('aria-labelledby', 'review-entities')
  const empty = el(parent, 'p', 'No matching entities. Try another search or filter.', 'hint')
  empty.setAttribute('role', 'status')
  const rows = entries.map(({ id, name, grant, control, needsReview }) => {
    const row = el(list, 'li')
    const icon = el(row, 'img')
    icon.src = 'icons/' + auto(id) + '.svg'
    icon.alt = ''
    const entity = el(row, 'div')
    el(entity, 'strong', name)
    el(entity, 'small', id)
    const details = el(row, 'div', '', 'review-grants')
    if (needsReview) el(details, 'span', 'Needs review', 'attention')
    else if (grant.sensitive) el(details, 'span', 'Sensitive access approved', 'approved')
    if (control) {
      for (const action of grant.actions)
        el(details, 'span', actionLabel(action, grant.limits || {}))
    } else el(details, 'span', 'Read only', 'read-only')
    if (needsReview) {
      const review = btn(
        row,
        'Review',
        () =>
          showSaveError({
            path: ['entities', id, 'sensitive'],
            message: 'Review sensitive access for ' + id
          }),
        'review-link'
      )
      review.setAttribute('aria-label', 'Review sensitive access for ' + id)
    }
    return row
  })
  let selectedFilter
  function filter() {
    const words = search.value.trim().toLowerCase().split(/\s+/)
    let visible = 0
    entries.forEach((entry, i) => {
      const text = (entry.id + ' ' + entry.name).toLowerCase()
      rows[i].hidden = !selectedFilter(entry) || !words.every((word) => text.includes(word))
      if (!rows[i].hidden) visible++
    })
    empty.hidden = visible > 0
    if (parent.scrollTop > list.offsetTop - toolbar.offsetHeight)
      parent.scrollTop = list.offsetTop - toolbar.offsetHeight
  }
  function addFilter(label, matches) {
    const count = entries.filter(matches).length
    const button = btn(
      filters,
      label + ' ' + count,
      () => {
        for (const b of filters.children) b.setAttribute('aria-pressed', String(b === button))
        selectedFilter = matches
        filter()
      },
      ''
    )
    button.setAttribute('aria-pressed', String(!selectedFilter))
    if (!selectedFilter) selectedFilter = matches
  }
  addFilter('All', () => true)
  addFilter('Control', (e) => e.control)
  addFilter('Read only', (e) => !e.control)
  if (pending) addFilter('Needs review', (e) => e.needsReview)
  search.oninput = filter
  filter()
}
$('save').onclick = async () => {
  try {
    await api('export', { doc: d })
  } catch (error) {
    return showSaveError(error)
  }
  const p = modal('Review permissions')
  $('dialog').className = 'review'
  const body = el(p, 'div', '', 'review-body')
  reviewAccess(body)
  const title = el(body, 'h3', 'Entity permissions')
  title.id = 'review-entities'
  if (Object.keys(d.entities).length)
    hint(
      body,
      'Viewers can read hidden cards too. Controls may trigger automations or affect other devices.'
    )
  reviewEntities(body)
  const footer = el(p, 'div', '', 'review-actions')
  btn(footer, 'Back to editor', close, '')
  btn(
    footer,
    'Save dashboard',
    async (e) => {
      e.target.disabled = true
      try {
        const row = await api('save', { doc: d, previous: original?.doc.id, rev: original?.rev })
        rows = rows.filter((x) => x !== original)
        rows.push(row)
        original = row
        d = clone(row.doc)
        dirty = false
        close()
        refresh()
        notify('Dashboard saved')
      } catch (error) {
        showSaveError(error)
      } finally {
        e.target.disabled = false
      }
    },
    'primary'
  )
}
function grant(id) {
  if (id && !d.entities[id]) d.entities[id] = { actions: [], limits: {}, sensitive: false }
}
function linked(c) {
  return [c.entity, ...(c.items || []), c.when?.entity].filter(Boolean)
}
function clean() {
  const used = new Set(d.pages.flatMap((p) => p.cards.flatMap(linked)))
  for (const id of Object.keys(d.entities)) if (!used.has(id)) delete d.entities[id]
}
function auto(id) {
  const domain = id.split('.')[0]
  if (domain === 'input_boolean') return 'switch'
  if (domain === 'input_button') return 'button'
  return [
    'light',
    'media_player',
    'switch',
    'sensor',
    'climate',
    'cover',
    'button',
    'weather',
    'fan',
    'binary_sensor'
  ].includes(domain)
    ? domain
    : 'status'
}
// Only the primary entity has to match the card. Conditions and group
// members can refer to any entity, including one temporarily offline.
function fitsCard(card, id) {
  const type = card.type
  if (type === 'status') return true
  const domain = id.split('.')[0]
  const info = catalog[id]
  if (type === 'switch') return domain === 'switch' || domain === 'input_boolean'
  if (type === 'button') return domain === 'button' || domain === 'input_button'
  if (type === 'brightness') return domain === 'light' && !!info?.dimmable
  if (type === 'cover' && card.w === 1 && card.h >= 2)
    return (
      domain === 'cover' &&
      (info?.actions?.includes('set_cover_position') || info?.current_position != null)
    )
  if (type === 'temperature' || type === 'humidity') {
    if (domain !== 'sensor') return false
    if (info?.className) return info.className === type
    // A percentage alone could just as easily be a battery reading.
    if (/^(°[CF]|K)$/i.test(info?.unit)) return type === 'temperature'
    if (info?.unit && info.unit !== '%') return false
    const name = (id + ' ' + (info?.name || '')).replaceAll('_', ' ')
    return type === 'temperature'
      ? !info?.unit && /\btemp(erature|eratura)?\b/i.test(name)
      : /\b(humidity|humedad)\b/i.test(name)
  }
  return domain === type
}
function add(type, id, x, y) {
  const g = d.grid,
    compact = type === 'media_player' || (type === 'light' && !catalog[id]?.dimmable),
    w = Math.min(compact ? 1 : 2, g.cols),
    h = Math.min(['climate', 'fan'].includes(type) ? 2 : 1, g.rows)
  const c = { type, w, h, x: 0, y: 0 }
  if (many.includes(type)) c.items = id ? [id] : []
  else if (!fixed.includes(type) && id) c.entity = id
  if (type === 'navigation') c.page = 0
  if (type === 'heading' || type === 'text') c.text = prettify(type)
  if (x === undefined) {
    let found = false
    for (let j = 0; j <= g.rows - h && !found; j++)
      for (let i = 0; i <= g.cols - w; i++) {
        if (
          cards().every((a) => a.x + a.w <= i || a.y + a.h <= j || a.x >= i + w || a.y >= j + h)
        ) {
          x = i
          y = j
          found = true
          break
        }
      }
    if (!found) return notify('No free space. Resize a card or add a page.')
  }
  c.x = Math.max(0, Math.min(g.cols - w, x))
  c.y = Math.max(0, Math.min(g.rows - h, y))
  change(() => {
    grant(id)
    cards().push(c)
    selected = cards().length - 1
    mode = 'card'
  })
}
function results() {
  const p = $('results')
  p.replaceChildren()
  const query = $('search').value.toLowerCase()
  const items =
    library === 'entities'
      ? Object.values(catalog)
      : config.types.map((type) => ({ type, name: prettify(type) }))
  for (const item of items) {
    const { id, name } = item,
      type = id ? auto(id) : item.type
    const alias = !id && type === 'cover' ? ' blinds shades' : ''
    if (!(name + ' ' + (id || '') + alias).toLowerCase().includes(query)) continue
    if (id && Object.keys(filters).some((k) => filters[k] && filters[k] !== item[k])) continue
    const b = btn(p, '', () => add(type, id), 'entry')
    const img = el(b, 'img')
    img.src = 'icons/' + type + '.svg'
    img.alt = ''
    img.draggable = false
    const t = el(b, 'div', name)
    if (id) el(t, 'small', id)
    b.title = id || name
    b.onpointerdown = (e) => {
      if (e.pointerType === 'touch' && e.target !== img) return
      begin(e, { type, id, name, source: b })
    }
  }
  if (!p.children.length) hint(p, 'No matches. Try another filter or check Diagnostics.')
}
function filterFields() {
  const p = $('filterFields')
  p.replaceChildren()
  for (const k of ['area', 'domain', 'device', 'availability']) {
    const opts = [
      ...new Set(
        Object.values(catalog)
          .map((v) => v[k])
          .filter(Boolean)
      )
    ].sort()
    field(
      p,
      prettify(k),
      filters[k] || '',
      (v) => {
        filters[k] = v
        results()
      },
      [['', 'All'], ...opts]
    )
  }
}
for (const key of ['entities', 'cards'])
  $(key).onclick = () => {
    library = key
    $('filters').hidden = key === 'cards'
    for (const k of ['entities', 'cards']) $(k).classList.toggle('selected', k === key)
    results()
  }
$('search').oninput = results
function begin(e, data) {
  if (e.button !== 0) return
  drag = { ...data, startX: e.clientX, startY: e.clientY, pointer: e.pointerId }
  e.currentTarget.setPointerCapture(e.pointerId)
}
function point(e) {
  const box = $('canvas').getBoundingClientRect()
  return [
    ((e.clientX - box.left) * d.grid.cols) / box.width,
    ((e.clientY - box.top) * d.grid.rows) / box.height
  ]
}
document.addEventListener('pointermove', (e) => {
  if (!drag || drag.pointer !== e.pointerId) return
  const dx = e.clientX - drag.startX,
    dy = e.clientY - drag.startY
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return
  const a = drag
  if (!a.moved) {
    a.moved = true
    if (a.source) a.ghost = el(document.body, 'div', a.name, 'ghost')
    else checkpoint()
  }
  if (a.ghost) {
    a.ghost.style.left = e.clientX + 'px'
    a.ghost.style.top = e.clientY + 'px'
    return
  }
  const g = d.grid,
    mx = Math.round((dx * g.cols) / (scale * g.width)),
    my = Math.round((dy * g.rows) / (scale * g.height)),
    c = cards()[a.i]
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  if (a.resize) {
    c.w = clamp(a.c.w + mx, 1, g.cols - c.x)
    c.h = clamp(a.c.h + my, 1, g.rows - c.y)
  } else {
    c.x = clamp(a.c.x + mx, 0, g.cols - c.w)
    c.y = clamp(a.c.y + my, 0, g.rows - c.h)
  }
  Lite.place(a.frame, c, g)
  display.refit(a.i)
})
document.addEventListener('pointerup', (e) => {
  const a = drag
  if (!a || a.pointer !== e.pointerId) return
  drag = null
  if (a.source) {
    if (!a.moved) return
    a.ghost.remove()
    a.source.addEventListener('click', (e) => e.stopImmediatePropagation(), {
      capture: true,
      once: true
    })
    setTimeout(() => results(), 50)
    const [x, y] = point(e)
    if (x >= 0 && x < d.grid.cols && y >= 0 && y < d.grid.rows)
      add(a.type, a.id, Math.floor(x), Math.floor(y))
  } else {
    selected = a.i
    mode = 'card'
    refresh()
  }
})
document.addEventListener('pointercancel', () => {
  drag?.ghost?.remove()
  drag = null
  refresh()
})
function size() {
  if (!d) return
  const g = d.grid,
    v = $('viewport')
  scale =
    zoom ||
    Math.max(0.1, Math.min((v.clientWidth - 48) / g.width, (v.clientHeight - 48) / g.height))
  Object.assign($('holder').style, {
    width: g.width * scale + 'px',
    height: g.height * scale + 'px'
  })
  Object.assign($('canvas').style, {
    width: g.width + 'px',
    height: g.height + 'px',
    transform: 'scale(' + scale + ')'
  })
  $('zoom').textContent = Math.round(scale * 100) + '%'
  $('size').textContent = g.width + ' × ' + g.height
}
new ResizeObserver(size).observe($('viewport'))
for (const k of ['less', 'zoom', 'more'])
  $(k).onclick = () => {
    zoom = k === 'zoom' ? 0 : Math.max(0.1, Math.min(3, scale + (k === 'less' ? -0.1 : 0.1)))
    size()
  }
function hydrate(view) {
  for (const id of Object.keys(d.entities)) view.update(id, catalog[id] || { state: 'unavailable' })
}
function draw() {
  display?.destroy()
  const canvas = $('canvas')
  display = Lite.render(
    canvas,
    d,
    page,
    null,
    (n) => {
      page = n
      refresh()
    },
    'icons/'
  )
  hydrate(display)
  for (const [i, f] of [...canvas.children].entries()) {
    f.style.visibility = 'visible'
    if (i === selected) {
      f.classList.add('picked')
      el(f, 'span', '↘', 'grip')
    }
    f.onpointerdown = (e) =>
      begin(e, { i, c: clone(cards()[i]), frame: f, resize: e.target.className === 'grip' })
  }
  if (!cards().length) el(canvas, 'div', 'Drop an entity here or choose a card', 'empty')
  size()
}
function syncHistory() {
  $('title').textContent = d.name + (dirty ? ' *' : '')
  $('undo').disabled = !historyBack.length
  $('redo').disabled = !historyNext.length
}
function renameTab(tab, current) {
  const input = document.createElement('input')
  input.setAttribute('aria-label', 'Page name')
  input.maxLength = 100
  input.value = current.name
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape') input.value = current.name
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      input.blur()
      tab.focus()
    }
  }
  input.onblur = () => {
    const name = input.value.trim()
    if (!name) notify('A page needs a name. Kept the previous name.')
    else if (name !== current.name) {
      checkpoint()
      current.name = name
      tab.textContent = name
      syncHistory()
      if (mode === 'card' && cards()[selected]?.type === 'navigation') inspect()
    }
    // Keep the other tabs in place so a click that finished editing still lands.
    input.replaceWith(tab)
  }
  tab.replaceWith(input)
  input.select()
}
function refresh() {
  syncHistory()
  $('pages').replaceChildren()
  d.pages.forEach((p, i) => {
    const tab = btn(
      $('pages'),
      p.name,
      () => {
        if (i === page) return renameTab(tab, p)
        selected = -1
        page = i
        refresh()
      },
      i === page ? 'selected' : ''
    )
    if (i === page) {
      tab.title = 'Rename page'
      tab.setAttribute('aria-current', 'page')
    }
  })
  draw()
  inspect()
}
$('addPage').onclick = () => {
  const name = prompt('Page name', 'Page ' + (d.pages.length + 1))?.trim()
  if (name && name.length > 100) return notify('Use up to 100 characters for the page name.')
  if (name)
    change(() => {
      page = d.pages.push({ name, cards: [] }) - 1
      selected = -1
    })
}
$('editPage').onclick = () => {
  const p = modal('Page settings')
  const name = field(
    p,
    'Page name',
    d.pages[page].name,
    (v) => {
      name.value = v.trim() || d.pages[page].name
      if (name.value !== d.pages[page].name) change(() => (d.pages[page].name = name.value))
    },
    'text',
    { maxLength: 100 }
  )
  name.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      name.blur()
      close()
    }
  }
  btn(p, 'Done', close, 'block primary')
  name.select()
  if (d.pages.length > 1)
    btn(
      p,
      'Delete page',
      () => {
        if (confirm('Remove this page and all its cards?')) {
          close()
          change(() => {
            d.pages.splice(page, 1)
            for (const c of d.pages.flatMap((v) => v.cards))
              if (c.page >= page) c.page = Math.max(0, c.page - 1)
            clean()
            page = 0
            selected = -1
          })
        }
      },
      'block danger'
    )
}
$('preview').onclick = () => {
  const p = modal(d.name + ' · Read-only preview', true),
    tabs = line(p),
    box = el(p, 'div')
  function show(n) {
    preview?.destroy()
    preview = Lite.render(box, d, n, null, show, 'icons/')
    const g = d.grid
    box.style.width = '100%'
    box.style.height = g.responsive ? '72vh' : (box.clientWidth * g.height) / g.width + 'px'
    hydrate(preview)
  }
  d.pages.forEach((v, i) => btn(tabs, v.name, () => show(i), ''))
  show(page)
}
for (const k of ['layout', 'theme', 'card', 'access'])
  $(k).onclick = () => {
    mode = k
    inspect()
  }
function entityPicker(parent, label, current, options, commit) {
  const box = el(parent, 'div', '', 'entity-picker')
  const input = el(el(box, 'label', label), 'input')
  const list = el(box, 'div', '', 'entity-options')
  list.id = 'entities-' + label.replaceAll(' ', '-')
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', label)
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-controls', list.id)
  input.setAttribute('aria-autocomplete', 'list')
  input.autocomplete = 'off'
  input.spellcheck = false
  let matches, active
  function close() {
    list.hidden = true
    list.replaceChildren()
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    input.value = current
    input.placeholder = 'Search name or entity ID'
  }
  function select(id) {
    input.blur()
    if (current !== id) commit(id)
  }
  function appendPage() {
    const start = list.childElementCount
    for (const id of matches.slice(start, start + 50)) {
      const item = el(list, 'div', id ? catalog[id]?.name || id : 'None')
      item.id = list.id + '-' + list.childElementCount
      item.setAttribute('role', 'option')
      item.setAttribute('aria-selected', String(id === current))
      if (catalog[id]?.name && catalog[id].name !== id) el(item, 'small', id)
      item.onclick = () => select(id)
    }
  }
  function highlight(i) {
    list.children[active]?.classList.remove('highlight')
    active = i
    if (i >= list.childElementCount) appendPage()
    const item = list.children[i]
    if (!item) return input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-activedescendant', item.id)
    item.classList.add('highlight')
    item.scrollIntoView({ block: 'nearest' })
  }
  function filter() {
    const words = input.value.toLowerCase().trim().split(/\s+/)
    matches = options.filter((id) => {
      const text = (id + ' ' + (catalog[id]?.name || '')).toLowerCase()
      return words.every((word) => text.includes(word))
    })
    if (!words[0] && current) matches.unshift('')
    list.replaceChildren()
    list.scrollTop = 0
    appendPage()
    if (!matches.length) hint(list, 'No matching entities')
    highlight(words[0] && matches.length ? 0 : -1)
  }
  list.onmousedown = (event) => event.preventDefault()
  list.onscroll = () => {
    if (!list.hidden && list.scrollTop + list.clientHeight >= list.scrollHeight - 50) appendPage()
  }
  input.onfocus = () => {
    input.value = ''
    input.setAttribute('aria-expanded', 'true')
    const bounds = input.getBoundingClientRect()
    const panel = $('inspector').getBoundingClientRect()
    const below = Math.min(panel.bottom, window.innerHeight) - bounds.bottom
    list.classList.toggle('above', below < 216 && below < bounds.top - Math.max(0, panel.top))
    list.hidden = false
    filter()
  }
  input.oninput = filter
  input.onblur = close
  input.onkeydown = (event) => {
    if (event.isComposing) return
    if (event.key === 'Escape') input.blur()
    else if (event.key === 'Enter' && active >= 0) select(matches[active])
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (matches.length)
        highlight(
          Math.max(0, Math.min(matches.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)))
        )
    } else return
    event.preventDefault()
  }
  close()
  return input
}
function inspect() {
  const p = $('fields')
  p.replaceChildren()
  for (const b of $('inspectorTabs').children) b.classList.toggle('selected', b.id === mode)
  function prop(parent, obj, key, label, type = 'text', fallback = '', optional = false) {
    const n = field(
      parent,
      label,
      obj[key] ?? fallback,
      (v) => {
        if (
          type === 'number' &&
          (!Number.isFinite(v) ||
            v < 0 ||
            (['width', 'height', 'cols', 'rows', 'w', 'h'].includes(key) && v === 0))
        ) {
          n.value = obj[key] ?? fallback
          return
        }
        const edit = () => {
          if (optional && (v === '' || v === 0)) delete obj[key]
          else obj[key] = v
        }
        if (['number', 'text', 'textarea', 'color'].includes(type)) {
          checkpoint()
          edit()
          draw()
          syncHistory()
          if (['cols', 'rows', 'w', 'h'].includes(key)) inspect()
        } else change(edit)
      },
      type
    )
    n.dataset.field = key
    return n
  }
  const g = d.grid,
    c = cards()[selected],
    s = d.style
  const choices = [...new Set([...Object.keys(catalog), ...Object.keys(d.entities)])].sort()
  const choose = (parent, label, id, fn, options = choices) =>
    entityPicker(parent, label, id || '', options, (v) =>
      change(() => {
        fn(v)
        grant(v)
        clean()
      })
    )
  function permissions(id) {
    const r = d.entities[id],
      info = catalog[id]
    if (!r) return
    el(p, 'h3', id)
    if (info?.risky ?? true) {
      el(
        p,
        'p',
        'Sensitive or unclassified. Check indirect effects, including automations.',
        'warning'
      )
      prop(p, r, 'sensitive', 'I approve access to this entity', 'checkbox').dataset.permission = id
    }
    hint(p, 'Applies to this entity across every page.')
    const actions = info?.actions || []
    if (!actions.length && !r.actions.length) return hint(p, 'Read only')
    const readOnly = field(
      p,
      'Read only',
      !r.actions.length,
      (v) =>
        change(() => {
          r.actions = v ? [] : actions.slice(0, 1)
        }),
      'checkbox'
    )
    readOnly.dataset.field = 'actions'
    readOnly.dataset.permission = id
    for (const a of new Set([...actions, ...r.actions])) {
      field(
        p,
        prettify(a),
        r.actions.includes(a),
        (v) =>
          change(() => {
            r.actions = v ? [...r.actions, a] : r.actions.filter((x) => x !== a)
          }),
        'checkbox'
      )
      if (r.actions.includes(a) && ['set_temperature', 'brightness', 'percentage'].includes(a)) {
        const key = a.replace('set_', ''),
          l = line(p)
        prop(
          l,
          r.limits,
          'min_' + key,
          'Minimum',
          'number',
          key === 'temperature' ? 18 : 1
        ).dataset.permission = id
        prop(
          l,
          r.limits,
          'max_' + key,
          'Maximum',
          'number',
          key === 'temperature' ? 28 : key === 'percentage' ? 100 : 255
        ).dataset.permission = id
      }
    }
  }
  if (mode === 'layout') {
    el(p, 'h2', 'Dashboard')
    prop(p, d, 'name', 'Name')
    prop(p, d, 'id', 'URL slug')
    prop(p, d, 'enabled', 'Enable dashboard', 'checkbox')
    el(p, 'hr')
    el(p, 'h3', 'Canvas')
    const presets = ['480x480', '800x480', '1024x600', '1280x800', '1920x1080'],
      v = g.width + 'x' + g.height
    field(
      p,
      'Resolution',
      presets.includes(v) ? v : 'Custom',
      (v) => {
        if (v !== 'Custom')
          change(() => {
            ;[g.width, g.height] = v.split('x').map(Number)
            zoom = 0
          })
        else $('fields').querySelector('input[type=number]').focus()
      },
      [...presets, 'Custom']
    )
    const dim = line(p)
    prop(dim, g, 'width', 'Width', 'number')
    prop(dim, g, 'height', 'Height', 'number')
    btn(p, 'Rotate portrait / landscape', () =>
      change(() => {
        ;[g.width, g.height] = [g.height, g.width]
      })
    )
    const cells = line(p)
    prop(cells, g, 'cols', 'Columns', 'number')
    prop(cells, g, 'rows', 'Rows', 'number')
    prop(p, g, 'responsive', 'Stretch to fit viewer', 'checkbox')
    hint(
      p,
      'Drag an icon or tap a library item to add it. Select a card and drag its bottom corner to resize.'
    )
    if (d.pages.some((p) => p.cards.some((c) => c.x + c.w > g.cols || c.y + c.h > g.rows)))
      btn(p, 'Fit cards inside grid', () =>
        change(() => {
          for (const c of d.pages.flatMap((a) => a.cards)) {
            c.w = Math.min(g.cols, c.w)
            c.h = Math.min(g.rows, c.h)
            c.x = Math.min(c.x, g.cols - c.w)
            c.y = Math.min(c.y, g.rows - c.h)
          }
        })
      )
  } else if (mode === 'access') {
    const a = d.access
    el(p, 'h2', 'Viewer access')
    if (!config.enabled)
      el(p, 'p', 'Viewer listener disabled. Enable it in app configuration.', 'warning')
    for (const [key, label] of [
      ['allowed_ips', 'IPv4 / IPv6 addresses'],
      ['allowed_networks', 'CIDR networks']
    ]) {
      field(
        p,
        label,
        a[key].join('\n'),
        (v) => change(() => (a[key] = v.split(/[\s,]+/).filter(Boolean))),
        'textarea',
        { rows: 3 }
      ).dataset.field = key
    }
    hint(p, 'Empty lists deny all devices. Assign one address or network per line.')
    prop(p, a, 'require_device', 'Also require a device key', 'checkbox')
    for (const name of Object.keys(a.devices))
      btn(p, 'Revoke ' + name, () => change(() => delete a.devices[name]))
    btn(p, 'Generate device key', async () => {
      const name = prompt('Device ID (lowercase letters, numbers and hyphens)')
      if (!name || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(name) || name in a.devices)
        return notify('Choose a unique device ID.')
      const key = await api('key', {})
      change(() => {
        a.devices[name] = key.hash
        a.require_device = true
      })
      prompt('Copy now. Save the dashboard and enter this key on the device.', key.key)
    })
    el(p, 'hr')
    el(p, 'h2', 'Entity grants')
    for (const id of Object.keys(d.entities)) permissions(id)
    btn(p, 'Remove unused grants', () => change(clean))
  } else if (mode === 'card') {
    if (!c) return hint(p, 'Select a card to adjust its appearance and controls.')
    el(p, 'h2', prettify(c.type))
    const media = c.type === 'media_player'
    const light = c.type === 'light' || c.type === 'brightness'
    const isSwitch = c.type === 'switch' || /^(switch|input_boolean)\./.test(c.entity)
    const cover = c.type === 'cover'
    if (media || light || cover) {
      const presets = cover
        ? [
            ['2x1', 'Wide · 2 × 1'],
            ['1x2', 'Vertical · 1 × 2']
          ]
        : [['1x1', 'Compact · 1 × 1'], media ? ['2x2', 'Large · 2 × 2'] : ['2x1', 'Wide · 2 × 1']]
      const size = c.w + 'x' + c.h
      if (!presets.some(([key]) => key === size))
        presets.unshift([size, 'Custom · ' + c.w + ' × ' + c.h])
      const layout = field(
        p,
        'Card size',
        size,
        (v) => {
          const [w, h] = v.split('x').map(Number)
          if (c.x + w > g.cols || c.y + h > g.rows) {
            layout.value = size
            return notify('Move the card to make room for this size.')
          }
          change(() => Object.assign(c, { w, h }))
        },
        presets
      )
      if (media) hint(p, 'Use 2 × 2 for track details.')
      else if (cover) {
        if (c.w !== 1 || c.h < 2) hint(p, 'Open, Stop and Close appear when granted.')
        else if (c.entity && !catalog[c.entity]?.actions?.includes('set_cover_position'))
          hint(p, 'Position control is unavailable for this cover. Use Wide for button controls.')
        else hint(p, 'Grant Set cover position to use the slider. Choose Wide for button controls.')
      } else if (c.w === 1) {
        prop(p, c, 'compact_dimmer', 'Show vertical dimmer', 'checkbox', true)
        hint(
          p,
          'Applies to this card only. Requires a dimmable light and the Brightness permission.'
        )
      } else hint(p, 'Grant Brightness to show the horizontal dimmer on a dimmable light.')
    }
    if (many.includes(c.type)) {
      for (const [i, id] of c.items.entries())
        choose(p, 'Member ' + (i + 1), id, (v) => {
          if (v) c.items[i] = v
          else c.items.splice(i, 1)
        }).dataset.field = 'member-' + i
      choose(p, 'Add member', '', (v) => {
        if (v) c.items.push(v)
      }).dataset.field = 'items'
    } else if (!fixed.includes(c.type))
      choose(
        p,
        'Entity',
        c.entity,
        (v) => {
          if (v) c.entity = v
          else delete c.entity
        },
        choices.filter((id) => fitsCard(c, id))
      ).dataset.field = 'entity'
    if (!['divider', 'text', 'heading'].includes(c.type))
      prop(p, c, 'name', 'Display name', 'text', '', true)
    if (['heading', 'text'].includes(c.type)) prop(p, c, 'text', 'Text', 'textarea')
    if (c.type === 'navigation')
      field(
        p,
        'Destination',
        c.page,
        (v) => change(() => (c.page = Number(v))),
        d.pages.map((v, i) => [String(i), v.name])
      ).dataset.field = 'page'
    if (c.type === 'clock') prop(p, c, 'hour12', '12 hour time', 'checkbox')
    if (c.entity && (!media || (c.w >= 2 && c.h >= 2)))
      prop(p, c, 'icon', 'Icon', [['', 'Automatic'], ...config.icons], '', true)
    if (c.entity && !media && !light && !isSwitch && !cover) {
      prop(p, c, 'unit', 'Unit override', 'text', '', true)
      field(
        p,
        'Decimal places',
        c.precision ?? '',
        (v) =>
          change(() => {
            if (v === '') delete c.precision
            else c.precision = Number(v)
          }),
        [['', 'Automatic'], '0', '1', '2', '3', '4']
      )
    }
    const style = line(p)
    prop(style, c, 'color', 'Accent', 'color', '#57caff')
    prop(style, c, 'font', 'Text size', 'number', s.font || 20, true)
    const dimensions = line(p)
    prop(dimensions, c, 'w', 'Columns', 'number')
    prop(dimensions, c, 'h', 'Rows', 'number')
    choose(p, 'Visible when', c.when?.entity, (v) => {
      if (v) c.when = { entity: v, state: 'on' }
      else delete c.when
    }).dataset.field = 'when'
    if (c.when) prop(p, c.when, 'state', 'State equals')
    btn(
      p,
      'Remove card',
      () =>
        change(() => {
          cards().splice(selected, 1)
          selected = -1
          clean()
        }),
      'block danger'
    )
    for (const id of new Set(linked(c))) permissions(id)
  } else {
    el(p, 'h2', 'Theme')
    for (const t of config.themes) {
      const sample = el(p, 'div', prettify(t), 'lp swatch ' + t)
      sample.tabIndex = 0
      el(sample, 'b', d.theme === t ? '✓' : 'Aa')
      sample.onclick = () =>
        change(() => {
          d.theme = t
          d.style = {}
        })
      sample.onkeydown = (e) => {
        if (e.key === 'Enter') sample.click()
      }
    }
    prop(p, d, 'lite', 'Lightweight mode', 'checkbox')
    prop(p, s, 'name', 'Custom theme name', 'text', '', true)
    const css = getComputedStyle($('canvas'))
    for (const pair of [
      ['background', 'card'],
      ['accent', 'text'],
      ['active', 'inactive']
    ]) {
      const r = line(p)
      for (const k of pair)
        prop(
          r,
          s,
          k,
          prettify(k),
          'color',
          css
            .getPropertyValue('--' + k)
            .trim()
            .slice(0, 7)
        )
    }
    for (const k of ['font', 'radius', 'spacing'])
      prop(p, s, k, prettify(k) + ' (px)', 'number', parseInt(css.getPropertyValue('--' + k)))
    const image = field(
      p,
      'Background image',
      '',
      () => {
        const file = image.files[0]
        if (!file || file.size > 370000) return notify('Choose a PNG, JPEG or WebP below 370 KB.')
        const reader = new FileReader()
        reader.onload = () => change(() => (s.image = reader.result))
        reader.readAsDataURL(file)
      },
      'file',
      { accept: 'image/png,image/jpeg,image/webp' }
    )
    if (s.image) btn(p, 'Remove background', () => change(() => delete s.image))
    for (const row of rows)
      if (row.doc.style.name)
        btn(p, 'Use ' + row.doc.style.name, () =>
          change(() => {
            d.theme = row.doc.theme
            d.style = clone(row.doc.style)
          })
        )
  }
}
function health(ok) {
  $('health').className = ok ? 'live' : ''
  $('health').textContent = ok ? 'Connected' : 'Offline'
}
function connect() {
  const url = new URL('live', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  live = new WebSocket(url, config.csrf)
  live.onclose = () => {
    health(false)
    setTimeout(connect, 3000)
  }
  live.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.type === 'offline') health(false)
    if (m.type === 'catalog') {
      health(m.online)
      catalog = {}
      for (const item of m.items)
        catalog[item.id] = {
          ...item,
          domain: item.id.split('.')[0],
          availability: ['unknown', 'unavailable'].includes(item.state) ? item.state : 'Available'
        }
      filterFields()
      results()
      refresh()
    }
    if (m.type === 'state') {
      const before = catalog[m.id]
      const s = (catalog[m.id] = {
        ...m,
        domain: m.id.split('.')[0],
        availability: ['unknown', 'unavailable'].includes(m.state) ? m.state : 'Available'
      })
      if (!before || before.availability !== s.availability || before.name !== s.name) results()
      if (d.entities[m.id]) {
        display.update(m.id, s)
        preview?.update(m.id, s)
      }
    }
  }
}
async function start() {
  config = await api('init')
  rows = config.rows
  openDoc(rows[0], rows.length ? null : blank())
  dirty = false
  refresh()
  $('entities').click()
  connect()
  if (config.warnings.length) notify(config.warnings.join(' · '))
}
start()
