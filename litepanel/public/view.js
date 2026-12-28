;(function (window, document) {
  'use strict'
  var builders = {}
  function node(tag, parent, cls, text) {
    var el = document.createElement(tag)
    if (cls) el.className = cls
    if (text !== undefined) el.textContent = text
    parent.appendChild(el)
    return el
  }
  function set(el, text) {
    if (el.textContent !== String(text)) el.textContent = text
  }
  function each(list, fn) {
    for (var i = 0; i < list.length; i++) fn(list[i], i)
  }
  function place(el, c, grid) {
    el.style.left = (100 * c.x) / grid.cols + '%'
    el.style.top = (100 * c.y) / grid.rows + '%'
    el.style.width = (100 * c.w) / grid.cols + '%'
    el.style.height = (100 * c.h) / grid.rows + '%'
  }
  builders.text = builders.heading = function (c, box) {
    node(c.type === 'text' ? 'span' : 'strong', box, 'lp-' + c.type, c.text || c.name || '')
  }
  builders.divider = function (c, box) {
    box.className = 'lp-divider'
    node('hr', box)
  }
  builders.navigation = function (c, box, ctx) {
    node('button', box, '', c.name || 'Next page').onclick = function () {
      ctx.go(c.page || 0)
    }
  }
  builders.clock = builders.date = function (c, box, ctx) {
    if (c.name) node('span', box, 'lp-head', c.name)
    var t = node('strong', box, c.type === 'date' ? 'lp-date' : 'lp-time')
    function pad(n) {
      return (n < 10 ? '0' : '') + n
    }
    ctx.clock(function (now) {
      var h = now.getHours(),
        m = now.getMinutes()
      set(
        t,
        c.type === 'date'
          ? now.toLocaleDateString()
          : pad(c.hour12 ? h % 12 || 12 : h) +
              ':' +
              pad(m) +
              (c.hour12 ? (h >= 12 ? ' PM' : ' AM') : '')
      )
    })
  }
  builders.horizontal =
    builders.vertical =
    builders.list =
      function (c, box, ctx) {
        box.className = 'lp-group lp-' + c.type
        if (c.name) node('strong', box, 'lp-head', c.name)
        each(c.items || [], function (id) {
          if (c.type === 'list') {
            var r = node('div', box, 'lp-list-row')
            node('span', r, '', id.split('.')[1].replace(/_/g, ' '))
            var val = node('b', r)
            ctx.watch(id, function (s) {
              set(val, s.state + (s.unit || ''))
            })
          } else
            ctx.build(
              { type: 'status', entity: id, icon: 'status' },
              node('section', box, 'lp-card')
            )
        })
      }
  function render(root, d, page, send, go, icons) {
    var watchers = {},
      clocks = [],
      timer,
      pending = {},
      cache = {},
      frames = root.children,
      style = d.style || {},
      fitted = [],
      clockCards = [],
      queued = [],
      fitFrame
    root.className = 'lp ' + d.theme + (d.lite ? ' lite' : '')
    root.style.cssText = ''
    for (var k in style)
      if (Object.prototype.hasOwnProperty.call(style, k) && k !== 'image' && k !== 'name')
        root.style.setProperty('--' + k, style[k] + (typeof style[k] === 'number' ? 'px' : ''))
    if (style.image) root.style.backgroundImage = 'url("' + style.image + '")'
    function queueFit(item) {
      if (item.queued) return
      item.queued = true
      queued.push(item)
      if (!fitFrame) fitFrame = window.requestAnimationFrame(fitCards)
    }
    function fitCards() {
      fitFrame = null
      var spacing = parseFloat(window.getComputedStyle(root).getPropertyValue('--spacing'))
      var insets = queued.map(function (item) {
        var frame = item.holder.parentNode
        return Math.min(
          isFinite(spacing) ? spacing / 2 : 6,
          frame.clientWidth / 10,
          frame.clientHeight / 10
        )
      })
      // Reset the changed cards together before reading their natural overflow.
      each(queued, function (item, i) {
        item.holder.style.setProperty('--inset', insets[i] + 'px')
        item.box.style.width = ''
        item.box.style.height = ''
        item.box.style.transform = ''
      })
      var sizes = []
      each(queued, function (item) {
        var width = item.holder.clientWidth,
          height = item.holder.clientHeight,
          contentWidth = item.box.scrollWidth,
          contentHeight = item.box.scrollHeight
        sizes.push({
          width: width,
          height: height,
          scale: Math.min(1, width / Math.max(1, contentWidth), height / Math.max(1, contentHeight))
        })
      })
      each(queued, function (item, i) {
        var size = sizes[i]
        if (size.width && size.height && size.scale < 1) {
          item.box.style.width = Math.ceil(size.width / size.scale) + 'px'
          item.box.style.height = Math.ceil(size.height / size.scale) + 'px'
          item.box.style.transform = 'scale(' + size.scale + ')'
        }
        item.queued = false
      })
      queued = []
    }
    function watch(id, fn) {
      ;(watchers[id] || (watchers[id] = [])).push(fn)
    }
    function bind(c, box) {
      var id = c.entity,
        rule = d.entities[id] || { actions: [] }
      var head = node('div', box, 'lp-head')
      var icon = node('img', head, 'lp-icon')
      icon.alt = ''
      icon.src = icons + (c.icon || c.type) + '.svg'
      node('span', head, '', c.name || id.split('.')[1].replace(/_/g, ' '))
      var value = node('strong', box, 'lp-value', '—')
      var row = node('div', box, 'lp-row'),
        controls = [],
        current = {}
      function action(key, v) {
        if (pending[id] === 'Waiting…' || !send) return
        send(id, key, v)
      }
      function has(key) {
        return rule.actions.indexOf(key) !== -1
      }
      function button(label, key, fn) {
        if (!has(key)) return
        var b = node('button', row, '', label)
        b.disabled = true
        b.onclick =
          fn ||
          function () {
            action(key)
          }
        controls.push({ el: b, key: key })
        return b
      }
      var toggle
      if (has('turn_on') || has('turn_off')) {
        toggle = button('Power', has('turn_on') ? 'turn_on' : 'turn_off', function () {
          action(
            current.state === 'on' && has('turn_off')
              ? 'turn_off'
              : has('turn_on')
                ? 'turn_on'
                : 'turn_off'
          )
        })
      }
      var range,
        rangeKey,
        limits = rule.limits || {}
      if (has('brightness') || has('percentage')) {
        rangeKey = has('brightness') ? 'brightness' : 'percentage'
        range = node('input', row)
        range.disabled = true
        range.type = 'range'
        range.setAttribute('aria-label', rangeKey)
        range.min = limits['min_' + rangeKey] || 1
        range.max = limits['max_' + rangeKey] || (rangeKey === 'brightness' ? 255 : 100)
        range.onchange = function () {
          var n = Number(range.value)
          range.value = current[rangeKey] || range.min
          action(rangeKey, n)
        }
        controls.push({ el: range, key: rangeKey })
      }
      button('Press', 'press')
      button('Open', 'open_cover')
      button('Stop', 'stop_cover')
      button('Close', 'close_cover')
      button('Lock', 'lock')
      button('Unlock', 'unlock')
      function adjust(sign) {
        var step = current.target_temp_step || 1
        action('set_temperature', Math.round((current.temperature + sign * step) * 100) / 100)
      }
      var minus = button('−', 'set_temperature', function () {
        adjust(-1)
      })
      var plus = button('+', 'set_temperature', function () {
        adjust(1)
      })
      var note = node('small', box, 'lp-note')
      watch(id, function (s) {
        current = s
        var on = s.state === 'on',
          busy = pending[id] === 'Waiting…',
          unavailable =
            s.state === 'unavailable' ||
            (s.state === 'unknown' && !/^(button|input_button|scene|script)\./.test(id))
        box.className = 'lp-card' + (on ? ' is-on' : '') + (unavailable ? ' unavailable' : '')
        var v = s.state
        if (c.precision !== undefined && v !== '' && isFinite(v)) v = Number(v).toFixed(c.precision)
        var label = v + (unavailable ? '' : c.unit !== undefined ? c.unit : s.unit || '')
        if (!unavailable && s.brightness != null && on)
          label += ' · ' + Math.round((s.brightness * 100) / 255) + '%'
        if (!unavailable && s.percentage != null && on) label += ' · ' + s.percentage + '%'
        if (!unavailable && s.temperature != null)
          label = v + ' · ' + s.temperature + (s.unit || '°')
        if (s.current_temperature != null) label += ' · Room ' + s.current_temperature + '°'
        if (s.humidity != null) label += ' · ' + s.humidity + '%'
        if (s.current_position != null) label += ' · ' + s.current_position + '%'
        if (c.type === 'binary_sensor' && s.state === 'off') label = 'Inactive'
        if (c.type === 'binary_sensor' && on) label = 'Active'
        set(value, label)
        if (toggle)
          set(toggle, on && has('turn_off') ? 'Turn off' : has('turn_on') ? 'Turn on' : 'Turn off')
        if (range) range.value = s[rangeKey] || range.min
        each(controls, function (o) {
          o.el.disabled =
            !!busy || unavailable || !send || (s.actions && s.actions.indexOf(o.key) === -1)
        })
        if (minus) {
          minus.disabled =
            minus.disabled ||
            s.temperature == null ||
            s.temperature <=
              Math.max(
                s.min_temp == null ? -50 : s.min_temp,
                limits.min_temperature == null ? 18 : limits.min_temperature
              )
          plus.disabled =
            plus.disabled ||
            s.temperature == null ||
            s.temperature >=
              Math.min(
                s.max_temp == null ? 150 : s.max_temp,
                limits.max_temperature == null ? 28 : limits.max_temperature
              )
        }
        set(note, pending[id] || '')
      })
    }
    function build(c, box) {
      if (c.font) box.style.fontSize = c.font + 'px'
      if (c.color) box.style.setProperty('--accent', c.color)
      if (!c.entity && !builders[c.type]) {
        node('span', box, 'lp-head', 'Choose entity')
        return
      }
      var fn = builders[c.type] || bind
      fn(c, box, {
        watch: watch,
        go: go,
        clock: function (f) {
          clocks.push(f)
        },
        build: build,
        bind: bind
      })
    }
    each(d.pages[page].cards, function (c, i) {
      var frame = frames[i] || node('div', root, 'lp-frame')
      place(frame, c, d.grid)
      frame.setAttribute('data-index', i)
      if (c.when) {
        frame.style.visibility = 'hidden'
        watch(c.when.entity, function (s) {
          frame.style.visibility = s.state === c.when.state ? 'visible' : 'hidden'
        })
      }
      var holder = node('div', frame, 'lp-fit'),
        item = { holder: holder, box: node('section', holder, 'lp-card') }
      build(c, item.box)
      var ids = (c.items || []).slice()
      if (c.entity) ids.push(c.entity)
      each(ids, function (id) {
        watch(id, function () {
          queueFit(item)
        })
      })
      fitted.push(item)
      if (c.type === 'clock' || c.type === 'date') clockCards.push(item)
      queueFit(item)
    })
    function tick() {
      var now = new Date()
      each(clocks, function (f) {
        f(now)
      })
      each(clockCards, queueFit)
      timer = setTimeout(tick, 60025 - (now.getTime() % 60000))
    }
    if (clocks.length) tick()
    function update(id, s) {
      cache[id] = s
      each(watchers[id] || [], function (f) {
        f(s)
      })
    }
    return {
      update: update,
      refit: function (i) {
        if (i === undefined) each(fitted, queueFit)
        else if (fitted[i]) queueFit(fitted[i])
      },
      mark: function (id, msg) {
        pending[id] = msg
        if (cache[id]) update(id, cache[id])
      },
      destroy: function () {
        clearTimeout(timer)
        if (fitFrame) window.cancelAnimationFrame(fitFrame)
        root.textContent = ''
      }
    }
  }
  window.Lite = { render: render, builders: builders, node: node, place: place }
  var root = document.getElementById('panel')
  if (!root) return
  var d = JSON.parse(root.getAttribute('data-config')),
    status = document.getElementById('connection'),
    bar = document.getElementById('bar'),
    showHeader = document.getElementById('show-header'),
    tabs = document.getElementById('tabs'),
    currentPage = 0,
    gesture,
    socket,
    display,
    states = {},
    requests = {},
    serial = 0,
    retry = 500,
    online = false,
    stopped = false
  function fit() {
    if (!d.grid.responsive) {
      var scale = Math.min(
        window.innerWidth / d.grid.width,
        Math.max(0, window.innerHeight - bar.offsetHeight) / d.grid.height
      )
      root.style.width = d.grid.width + 'px'
      root.style.height = d.grid.height + 'px'
      root.style.transformOrigin = '0 0'
      root.style.transform = 'scale(' + scale + ')'
      root.style.marginLeft = (window.innerWidth - d.grid.width * scale) / 2 + 'px'
    }
    if (display) display.refit()
  }
  window.addEventListener('resize', fit)
  function page(n) {
    if (n < 0 || n >= d.pages.length || (display && n === currentPage)) return
    currentPage = n
    if (display) display.destroy()
    display = render(root, d, n, send, page, '../icons/')
    fit()
    for (var id in states) display.update(id, states[id])
    for (var key in requests) display.mark(requests[key].id, 'Waiting…')
    each(tabs.children, function (el, i) {
      el.className = i === n ? 'current' : ''
      if (i === n) {
        el.setAttribute('aria-current', 'page')
        if (el.offsetLeft < tabs.scrollLeft) tabs.scrollLeft = el.offsetLeft
        else if (el.offsetLeft + el.offsetWidth > tabs.scrollLeft + tabs.clientWidth)
          tabs.scrollLeft = el.offsetLeft + el.offsetWidth - tabs.clientWidth
      } else el.removeAttribute('aria-current')
      el.onclick = function () {
        page(i)
      }
    })
  }
  function setHeader(hidden) {
    bar.hidden = hidden
    showHeader.hidden = !hidden
    document.body.classList.toggle('header-hidden', hidden)
    fit()
  }
  document.getElementById('hide-header').onclick = function () {
    setHeader(true)
    showHeader.focus()
  }
  showHeader.onclick = function () {
    setHeader(false)
    document.getElementById('hide-header').focus()
  }
  // Track one finger. Let native inputs keep their own drag gestures.
  root.addEventListener('touchstart', function (event) {
    gesture = null
    if (event.touches.length !== 1 || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return
    var touch = event.touches[0]
    gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
  })
  root.addEventListener('touchcancel', function () {
    gesture = null
  })
  root.addEventListener(
    'touchend',
    function (event) {
      var start = gesture
      gesture = null
      if (!start || event.touches.length || event.changedTouches.length !== 1) return
      var touch = event.changedTouches[0]
      if (touch.identifier !== start.id) return
      var dx = touch.clientX - start.x,
        dy = touch.clientY - start.y
      if (bar.hidden && dy >= 45 && dy > Math.abs(dx) * 1.4) {
        event.preventDefault()
        setHeader(false)
      } else if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        event.preventDefault()
        page(currentPage + (dx < 0 ? 1 : -1))
      }
    },
    { passive: false }
  )
  function finish(key, msg) {
    var r = requests[key]
    if (!r) return
    clearTimeout(r.timer)
    delete requests[key]
    display.mark(r.id, msg)
    if (msg) status.textContent = msg
  }
  function send(id, action, value) {
    if (!online || !socket || socket.readyState !== 1) {
      status.textContent = 'Offline'
      return
    }
    if (action === 'set_temperature' && states[id].temperature === value) return
    var key = ++serial
    requests[key] = {
      id: id,
      action: action,
      value: value,
      timer: setTimeout(function () {
        finish(key, 'No confirmation')
      }, 15000)
    }
    display.mark(id, 'Waiting…')
    socket.send(
      JSON.stringify({ type: 'action', id: id, requestId: key, action: action, value: value })
    )
  }
  function update(id, s) {
    states[id] = s
    display.update(id, s)
    for (var key in requests) {
      var r = requests[key]
      if (r.id !== id) continue
      if (s.state === 'unavailable' || s.state === 'unknown' || s.state === 'restricted') continue
      var expected = {
        turn_on: 'on',
        turn_off: 'off',
        open_cover: 'open',
        close_cover: 'closed',
        lock: 'locked',
        unlock: 'unlocked'
      }[r.action]
      if (id.indexOf('scene.') === 0 && r.action === 'turn_on') expected = null
      r.confirmed =
        r.value !== undefined
          ? s[r.action === 'set_temperature' ? 'temperature' : r.action] === r.value
          : expected
            ? s.state === expected
            : true
      if (r.confirmed && r.ack) {
        finish(key, '')
        health(true)
      }
    }
  }
  function health(ok) {
    online = ok
    status.textContent = ok ? 'Live' : 'Offline'
    status.className = ok ? 'online' : ''
    if (!ok) for (var key in requests) finish(key, 'Disconnected')
    document.body.classList.toggle('disconnected', !ok)
  }
  function receive(event) {
    var m = JSON.parse(event.data),
      id
    if (m.type === 'snapshot') {
      if (m.revision !== d.revision) {
        stopped = true
        window.location.reload()
        return
      }
      retry = 500
      health(m.online)
      for (id in m.entities) update(id, m.entities[id])
    } else if (m.type === 'state') update(m.id, m)
    else if (m.type === 'ack') {
      var r = requests[m.requestId]
      if (!r) return
      r.ack = true
      if (!m.ok) finish(m.requestId, 'Command failed')
      else if (r.confirmed) {
        finish(m.requestId, '')
        health(true)
      }
    } else if (m.type === 'changed') {
      stopped = true
      window.location.reload()
    } else if (m.type === 'offline') health(false)
  }
  function connect() {
    socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        location.pathname +
        '/ws?v=0.2.0'
    )
    socket.onmessage = receive
    socket.onclose = function (e) {
      health(false)
      if (!stopped && e.code === 4003) {
        stopped = true
        window.location.reload()
      }
      if (!stopped) {
        setTimeout(connect, retry + Math.random() * 300)
        retry = Math.min(30000, retry * 2)
      }
    }
  }
  window.addEventListener('load', function () {
    page(0)
    connect()
  })
  window.addEventListener('pagehide', function () {
    stopped = true
    if (socket) socket.close()
  })
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) window.location.reload()
  })
})(window, document)
