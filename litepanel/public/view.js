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
  function brightnessPercent(level) {
    return Math.max(1, Math.round((level * 100) / 255))
  }
  function mediaTime(seconds) {
    var minutes = Math.floor(seconds / 60),
      rest = seconds % 60
    return minutes + ':' + (rest < 10 ? '0' : '') + rest
  }
  function positionAt(s, now) {
    var delta = s.state === 'playing' ? Math.max(0, now - s.sampleTime) : 0
    return Math.min(s.media_duration, s.samplePosition + delta / 1000)
  }
  // Anchor the clock when a real playback sample arrives, even on another
  // page. A repaint, a volume change or a late timer must not rewind it.
  function syncPlayback(s, old) {
    if (s.sampleTime != null || s.media_position == null || !(s.media_duration > 0)) return
    var now = Date.now(),
      sameTrack =
        old &&
        old.sampleTime != null &&
        old.media_title === s.media_title &&
        old.media_artist === s.media_artist &&
        old.media_album_name === s.media_album_name &&
        old.media_duration === s.media_duration,
      sameTime = sameTrack && old.media_position_updated_at === s.media_position_updated_at,
      age = s.media_position_age_ms
    s.samplePosition = s.media_position
    s.sampleTime = now
    if (
      sameTime &&
      old.media_position === s.media_position &&
      /^(playing|paused|buffering)$/.test(old.state)
    ) {
      if (old.state === s.state) {
        s.samplePosition = old.samplePosition
        s.sampleTime = old.sampleTime
      } else s.samplePosition = positionAt(old, now)
    } else if (
      s.state === 'playing' &&
      s.media_position_updated_at != null &&
      (!old || old.media_position_updated_at !== s.media_position_updated_at)
    ) {
      s.sampleTime -= Math.max(0, age == null ? now - s.media_position_updated_at : age)
    }
  }
  function each(list, fn) {
    for (var i = 0; i < list.length; i++) fn(list[i], i)
  }
  // Some legacy range controls emit change for every step during a drag.
  // Wait for release, including when the mouse leaves the input.
  function coverDrag(input, commit, reset) {
    var held = false,
      timer
    function listen(add) {
      var method = add ? 'addEventListener' : 'removeEventListener'
      each(['mouseup', 'touchend', 'pointerup'], function (type) {
        window[method](type, release, true)
      })
      each(['touchcancel', 'pointercancel', 'blur'], function (type) {
        window[method](type, cancel)
      })
    }
    function cancel() {
      clearTimeout(timer)
      if (held) listen(false)
      held = false
      reset()
    }
    function release() {
      if (held) listen(false)
      held = false
      clearTimeout(timer)
      // Native input/change may finish after the release event.
      timer = setTimeout(commit, 0)
    }
    input.onmousedown =
      input.ontouchstart =
      input.onpointerdown =
        function () {
          if (held || input.disabled) return
          clearTimeout(timer)
          held = true
          listen(true)
        }
    input.onblur = input.ontouchcancel = cancel
    input.onchange = function () {
      input.oninput()
      if (!held) release()
    }
    return cancel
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
              { type: id.indexOf('light.') === 0 ? 'light' : 'status', entity: id },
              node('section', box, 'lp-card')
            )
        })
      }
  function render(root, d, page, send, go, icons) {
    var watchers = {},
      clocks = [],
      progress = [],
      cleanup = [],
      coverCommands = {},
      progressTimer,
      connected = true,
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
    function tickProgress() {
      clearTimeout(progressTimer)
      if (!connected || document.hidden) return
      var now = Date.now(),
        delay = Infinity
      each(progress, function (draw) {
        delay = Math.min(delay, draw(now))
      })
      if (delay < Infinity) progressTimer = setTimeout(tickProgress, delay)
    }
    function coverMotion(id, label) {
      var arrow = node('span', label, 'lp-motion'),
        target,
        direction,
        expiry
      arrow.setAttribute('role', 'img')
      function show(state) {
        arrow.hidden = !state
        if (!state) return
        arrow.setAttribute('aria-label', state === 'opening' ? 'Opening' : 'Closing')
        set(arrow, state === 'opening' ? '↑' : '↓')
      }
      function clear() {
        clearTimeout(expiry)
        target = null
        show(null)
      }
      cleanup.push(clear)
      // A requested direction bridges the delay before the first movement
      // report. Never let an unanswered request leave a blinking arrow.
      ;(coverCommands[id] || (coverCommands[id] = [])).push(function (action, n) {
        clear()
        var position = cache[id].current_position
        if (action === 'open_cover') n = 100
        if (action === 'close_cover') n = 0
        if (n == null || position == null || position === n) return
        target = n
        direction = n > position ? 'opening' : 'closing'
        expiry = setTimeout(clear, 30000)
      })
      watch(id, function (s) {
        if (!connected || /^(unavailable|unknown|restricted)$/.test(s.state)) return clear()
        if (s.state === 'opening' || s.state === 'closing') {
          clearTimeout(expiry)
          target = null
          show(s.state)
        } else if (
          target != null &&
          !pendingError() &&
          s.current_position != null &&
          (direction === 'opening' ? s.current_position < target : s.current_position > target)
        )
          show(direction)
        else clear()
      })
      function pendingError() {
        return pending[id] && pending[id] !== true
      }
    }
    function bindMedia(c, box) {
      var id = c.entity,
        grants = (d.entities[id] || { actions: [] }).actions,
        name = c.name || id.split('.')[1].replace(/_/g, ' '),
        large = c.w >= 2 && c.h >= 2,
        buttons = [],
        status,
        title,
        artist,
        timeline,
        fill,
        elapsed,
        duration,
        volume
      box.className = 'lp-card lp-player' + (large ? ' lp-large' : '')
      if (!c.color && style.accent) box.style.setProperty('--accent', style.accent)
      box.setAttribute('aria-label', name)
      if (large) {
        var head = node('div', box, 'lp-head'),
          speaker = node('img', head, 'lp-icon')
        speaker.src = icons + (c.icon || 'media_player') + '.svg'
        speaker.alt = ''
        node('span', head, 'lp-name', name)
        status = node('span', head, 'lp-play-state')
        var info = node('div', box, 'lp-track-info')
        title = node('strong', info)
        artist = node('span', info)
        timeline = node('div', box, 'lp-timeline')
        fill = node('div', node('div', timeline, 'lp-progress'))
        var times = node('div', timeline, 'lp-times')
        elapsed = node('span', times)
        duration = node('span', times)
        progress.push(function (now) {
          var s = cache[id]
          if (!s || timeline.hidden || box.parentNode.parentNode.style.visibility === 'hidden')
            return Infinity
          var position = positionAt(s, now)
          fill.style.width = (position * 100) / s.media_duration + '%'
          set(elapsed, mediaTime(Math.floor(position)))
          if (s.state !== 'playing' || position >= s.media_duration) return Infinity
          return 1000 - ((now - s.sampleTime + Math.round(s.samplePosition * 1000)) % 1000)
        })
      }
      function key(row, action, label, icon) {
        var b = node('button', row),
          image = node('img', b)
        b.disabled = true
        image.alt = ''
        b.onclick = function () {
          if (send && !b.disabled && pending[id] !== true) send(id, action)
        }
        function configure(next, text, glyph) {
          action = next
          b.setAttribute('aria-label', text + ' for ' + name)
          if (image.getAttribute('src') !== icons + glyph + '.svg')
            image.src = icons + glyph + '.svg'
        }
        configure(action, label, icon)
        buttons.push(function (s, disabled) {
          b.disabled =
            disabled ||
            grants.indexOf(action) < 0 ||
            !!(s.actions && s.actions.indexOf(action) < 0) ||
            (action === 'volume_mute' && typeof s.is_volume_muted !== 'boolean')
        })
        return configure
      }
      var transport = node('div', box, 'lp-row lp-transport'),
        sound = node('div', box, 'lp-row lp-sound')
      key(transport, 'media_previous_track', 'Previous', 'previous')
      var playback = key(transport, 'media_play', 'Play', 'play')
      key(transport, 'media_next_track', 'Next', 'next')
      key(sound, 'volume_down', 'Volume down', 'volume-down')
      var mute = key(sound, 'volume_mute', 'Mute', 'volume')
      if (large) volume = node('span', sound, 'lp-volume')
      key(sound, 'volume_up', 'Volume up', 'volume-up')
      var note = node('small', box, 'lp-note')
      note.setAttribute('role', 'status')
      watch(id, function (s) {
        var busy = pending[id] === true,
          unavailable = /^(unavailable|unknown|restricted)$/.test(s.state),
          playing = s.state === 'playing' || s.state === 'buffering',
          active = playing || s.state === 'paused'
        box.setAttribute('aria-busy', String(busy))
        box.classList.toggle('unavailable', unavailable)
        if (playing) playback('media_pause', 'Pause', 'pause')
        else playback('media_play', 'Play', 'play')
        mute(
          'volume_mute',
          s.is_volume_muted ? 'Unmute' : 'Mute',
          s.is_volume_muted ? 'muted' : 'volume'
        )
        each(buttons, function (sync) {
          sync(s, !send || busy || unavailable)
        })
        set(note, busy ? '' : pending[id] || (!large && unavailable ? s.state : ''))
        if (!large) return
        set(status, s.state)
        set(title, active ? s.media_title || 'Unknown title' : 'No media')
        set(artist, active ? [s.media_artist, s.media_album_name].filter(Boolean).join(' · ') : '')
        set(
          volume,
          s.is_volume_muted
            ? '0%'
            : s.volume_level == null
              ? '—'
              : Math.round(s.volume_level * 100) + '%'
        )
        timeline.hidden = !(active && s.media_duration > 0 && s.media_position != null)
        if (!timeline.hidden) set(duration, mediaTime(s.media_duration))
        tickProgress()
      })
    }
    function bind(c, box) {
      if (c.type === 'media_player') return bindMedia(c, box)
      var id = c.entity,
        rule = d.entities[id] || { actions: [] },
        name = c.name || id.split('.')[1].replace(/_/g, ' '),
        light = id.indexOf('light.') === 0,
        isSwitch = /^(switch|input_boolean)\./.test(id),
        cover = c.type === 'cover' && id.indexOf('cover.') === 0,
        tall = cover && c.w === 1 && c.h >= 2,
        simple = light || isSwitch,
        wide = simple && c.w >= 2,
        vertical = light && c.w === 1 && c.compact_dimmer !== false && has('brightness'),
        head = node('div', box, 'lp-head'),
        toggle,
        powerAction
      if (has('turn_on') || has('turn_off')) {
        toggle = node('button', head, 'lp-power')
        toggle.disabled = true
        toggle.onclick = function () {
          if (powerAction) action(powerAction)
        }
      }
      var icon = node('img', toggle || head, 'lp-icon')
      icon.alt = ''
      var iconName = c.icon || (light ? 'light' : isSwitch ? 'switch' : c.type)
      icon.src = icons + iconName + '.svg'
      node('span', head, 'lp-name', name)
      // Keep a custom device icon and show the switch position alongside it.
      var indicator = icon
      if (isSwitch && iconName !== 'switch' && iconName !== 'switch-on') {
        indicator = node('img', head, 'lp-switch-position')
        indicator.alt = ''
      }
      var value = node(
        'strong',
        simple ? head : box,
        simple ? 'lp-level' : 'lp-value',
        simple ? '' : '—'
      )
      if (tall) {
        value.textContent = ''
        coverMotion(id, value)
        value = node('span', value)
      }
      var row = node('div', box, 'lp-row'),
        controls = [],
        current = {}
      function action(key, v) {
        if (pending[id] === true || !send) return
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
      var range,
        rangeKey,
        cancelDrag,
        confirmedLabel,
        adjusting = false,
        limits = rule.limits || {}
      function showLevel() {
        var n = Number(range.value)
        var percent = (light ? brightnessPercent(n) : n) + '%'
        var span = Number(range.max) - Number(range.min)
        row.style.setProperty('--fill', (span ? ((n - range.min) * 100) / span : 100) + '%')
        var unknown = tall && current.current_position == null && !adjusting
        if (tall) row.classList.toggle('unknown-position', unknown)
        if (light) row.classList.toggle('adjusting', adjusting)
        range.setAttribute('aria-valuetext', unknown ? 'Position unknown' : percent)
        set(value, adjusting ? (light || tall ? '' : 'Set to ') + percent : confirmedLabel)
      }
      function resetRange() {
        adjusting = false
        range.value = light && current.state !== 'on' ? range.min : current[rangeKey] || range.min
        showLevel()
      }
      if (tall || vertical || (light && wide && has('brightness')) || has('percentage')) {
        rangeKey = tall ? 'current_position' : light ? 'brightness' : 'percentage'
        var rangeAction = tall ? 'set_cover_position' : rangeKey
        range = node('input', row)
        if (light || tall) {
          row.className += ' lp-rail'
          if (vertical || tall) {
            row.className += ' lp-vertical-rail'
            range.setAttribute('orient', 'vertical')
            range.setAttribute('aria-orientation', 'vertical')
          }
          var track = node('div', row, 'lp-track')
          node('div', track, 'lp-fill')
          node('div', track, 'lp-thumb')
        }
        range.disabled = true
        range.type = 'range'
        range.setAttribute(
          'aria-label',
          (tall ? 'Position' : light ? 'Brightness' : 'Speed') + ' for ' + name
        )
        range.min = tall ? 0 : limits['min_' + rangeKey] || 1
        range.max = limits['max_' + rangeKey] || (rangeKey === 'brightness' ? 255 : 100)
        range.oninput = function () {
          adjusting = true
          showLevel()
        }
        range.onblur = range.ontouchcancel = resetRange
        var commit = function () {
          if (tall && !adjusting) return
          var n = Number(range.value)
          resetRange()
          if (!range.disabled && (!tall || n !== current.current_position)) action(rangeAction, n)
        }
        if (tall) {
          cancelDrag = coverDrag(range, commit, resetRange)
          cleanup.push(cancelDrag)
        } else range.onchange = commit
        controls.push({ el: range, key: rangeAction })
      }
      button('Press', 'press')
      if (!tall) {
        button('Open', 'open_cover')
        button('Stop', 'stop_cover')
        button('Close', 'close_cover')
      }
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
      note.setAttribute('role', 'status')
      watch(id, function (s) {
        current = s
        var on = s.state === 'on',
          busy = pending[id] === true,
          unavailable =
            s.state === 'unavailable' ||
            s.state === 'restricted' ||
            (s.state === 'unknown' && !/^(button|input_button|scene|script)\./.test(id))
        box.className =
          'lp-card' +
          (simple ? ' lp-toggle' + (wide ? ' lp-wide' : ' lp-compact') : '') +
          (light ? ' lp-light' : isSwitch ? ' lp-switch' : '') +
          (cover ? (tall ? ' lp-cover lp-tall' : ' lp-cover') : '') +
          (vertical && s.dimmable ? ' lp-side-dimmer' : '') +
          (on ? ' is-on' : '') +
          (unavailable ? ' unavailable' : '')
        box.setAttribute('aria-busy', String(busy))
        var v = s.state
        if (c.precision !== undefined && v !== '' && isFinite(v)) v = Number(v).toFixed(c.precision)
        var label = v + (unavailable ? '' : c.unit !== undefined ? c.unit : s.unit || '')
        if (simple) {
          label =
            light && (wide || vertical) && on && s.brightness != null && s.dimmable
              ? brightnessPercent(s.brightness) + '%'
              : ''
          var glyph = isSwitch
            ? on
              ? 'switch-on'
              : 'switch'
            : on && iconName === 'light'
              ? 'light-on'
              : iconName
          var src = icons + glyph + '.svg'
          if (indicator.getAttribute('src') !== src) indicator.src = src
          if (!toggle) icon.alt = s.state
          if (range) row.hidden = !s.dimmable
        }
        if (!unavailable && s.percentage != null && on) label += ' · ' + s.percentage + '%'
        if (!unavailable && s.temperature != null)
          label = v + ' · ' + s.temperature + (s.unit || '°')
        if (s.current_temperature != null) label += ' · Room ' + s.current_temperature + '°'
        if (s.humidity != null) label += ' · ' + s.humidity + '%'
        if (s.current_position != null && !unavailable)
          label = (tall ? '' : label + ' · ') + s.current_position + '%'
        if (c.type === 'binary_sensor' && s.state === 'off') label = 'Inactive'
        if (c.type === 'binary_sensor' && on) label = 'Active'
        confirmedLabel = label
        if (!range) set(value, label)
        if (toggle) {
          powerAction = on ? 'turn_off' : 'turn_on'
          toggle.disabled =
            !send ||
            busy ||
            unavailable ||
            !has(powerAction) ||
            !!(s.actions && s.actions.indexOf(powerAction) === -1)
          toggle.setAttribute('aria-pressed', String(on))
          toggle.setAttribute('aria-label', 'Power for ' + name)
          toggle.title = on ? 'Switch off' : 'Switch on'
        }
        // A snapshot after sleep supersedes an interrupted drag.
        if (cancelDrag && (unavailable || (s.actions && s.actions.indexOf(rangeAction) === -1)))
          cancelDrag()
        else if (range && (!adjusting || unavailable || s.type !== 'state')) resetRange()
        each(controls, function (o) {
          o.el.disabled =
            !!busy ||
            unavailable ||
            !send ||
            !has(o.key) ||
            (s.actions && s.actions.indexOf(o.key) === -1)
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
        set(note, busy ? '' : pending[id] || (simple && unavailable ? s.state : ''))
      })
    }
    function build(c, box, item) {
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
        build: function (child, target) {
          build(child, target, item)
        }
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
          if (progress.length) tickProgress()
        })
      }
      var holder = node('div', frame, 'lp-fit'),
        item = { holder: holder, box: node('section', holder, 'lp-card') }
      build(c, item.box, item)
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
    if (progress.length) document.addEventListener('visibilitychange', tickProgress)
    function update(id, s) {
      if (s.media_position != null) syncPlayback(s, cache[id])
      cache[id] = s
      if (pending[id] !== true) delete pending[id]
      paint(id)
    }
    function paint(id) {
      each(watchers[id] || [], function (f) {
        f(cache[id])
      })
    }
    return {
      update: update,
      connection: function (ok) {
        connected = ok
        if (!ok)
          each(cleanup, function (cancel) {
            cancel()
          })
        if (progress.length) tickProgress()
      },
      refit: function (i) {
        if (i === undefined) each(fitted, queueFit)
        else if (fitted[i]) queueFit(fitted[i])
      },
      mark: function (id, msg, action, value) {
        pending[id] = msg
        if (action)
          each(coverCommands[id] || [], function (fn) {
            fn(action, value)
          })
        if (cache[id]) paint(id)
      },
      destroy: function () {
        clearTimeout(timer)
        clearTimeout(progressTimer)
        document.removeEventListener('visibilitychange', tickProgress)
        each(cleanup, function (cancel) {
          cancel()
        })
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
    strip = node('div', document.body, 'lp-page-strip'),
    currentPage = 0,
    gesture,
    socket,
    sequence,
    receipts = false,
    receiptTimer,
    syncing = false,
    watchdog,
    reconnectTimer,
    display,
    states = {},
    requests = {},
    serial = 0,
    retry = 500,
    online = false,
    stopped = false
  strip.setAttribute('role', 'img')
  each(d.pages, function () {
    node('span', strip)
  })
  function revealTab(el) {
    if (el.offsetLeft < tabs.scrollLeft) tabs.scrollLeft = el.offsetLeft
    else if (el.offsetLeft + el.offsetWidth > tabs.scrollLeft + tabs.clientWidth)
      tabs.scrollLeft = el.offsetLeft + el.offsetWidth - tabs.clientWidth
  }
  function fit() {
    if (!d.grid.responsive) {
      var scale = Math.min(
        window.innerWidth / d.grid.width,
        Math.max(0, window.innerHeight - bar.offsetHeight - showHeader.offsetHeight) / d.grid.height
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
    display.connection(online)
    fit()
    for (var id in states) display.update(id, states[id])
    for (var key in requests) display.mark(requests[key].id, true)
    strip.setAttribute(
      'aria-label',
      'Page ' + (n + 1) + ' of ' + d.pages.length + ', ' + d.pages[n].name
    )
    each(tabs.children, function (el, i) {
      el.className = i === n ? 'current' : ''
      strip.children[i].className = el.className
      if (i === n) {
        el.setAttribute('aria-current', 'page')
        if (!bar.hidden) revealTab(el)
      } else el.removeAttribute('aria-current')
      el.onclick = function () {
        page(i)
      }
    })
  }
  function setHeader(hidden) {
    bar.hidden = hidden
    document.body.classList.toggle('header-hidden', hidden)
    if (!hidden) revealTab(tabs.children[currentPage])
    fit()
  }
  document.getElementById('hide-header').onclick = function () {
    setHeader(true)
  }
  showHeader.onclick = function () {
    setHeader(false)
  }
  // Desktop users can make the same downward swipe with a mouse.
  var mouseStart
  root.addEventListener('mousedown', function (event) {
    if (bar.hidden && event.button === 0 && event.target.tagName !== 'INPUT')
      mouseStart = { x: event.clientX, y: event.clientY }
  })
  window.addEventListener('mouseup', function (event) {
    if (!mouseStart) return
    var start = mouseStart
    mouseStart = null
    if (bar.hidden && isDownSwipe(event.clientX - start.x, event.clientY - start.y))
      setHeader(false)
  })
  function isDownSwipe(dx, dy) {
    return dy >= 45 && dy > Math.abs(dx) * 1.4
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
      if (bar.hidden && isDownSwipe(dx, dy)) {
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
    clearTimeout(r.settle)
    delete requests[key]
    display.mark(r.id, msg)
  }
  function send(id, action, value) {
    if (!online || !socket || socket.readyState !== 1) {
      status.textContent = 'Offline'
      return
    }
    if (action === 'set_temperature' && states[id].temperature === value) return
    var previous = states[id]
    if (action === 'brightness' && previous.state === 'on' && previous.brightness === value) return
    var key = ++serial
    requests[key] = {
      id: id,
      action: action,
      value: value,
      previous: previous,
      timer: setTimeout(function () {
        finish(key, 'No confirmation')
      }, 15000)
    }
    display.mark(id, true, action, value)
    socket.send(
      JSON.stringify({ type: 'action', id: id, requestId: key, action: action, value: value })
    )
  }
  function checkBrightness(key, r, s) {
    clearTimeout(r.settle)
    r.confirmed = false
    if (s.state !== 'on' || typeof s.brightness !== 'number') return
    // Percentage-based hardware can round a requested 0–255 level.
    var distance = Math.abs(s.brightness - r.value)
    if (distance <= 2) {
      r.confirmed = true
      return
    }
    // Coarser dimmers and fades may emit several levels. Keep the actual
    // device reading when it settles closer to the target.
    var before = r.previous.state === 'on' ? r.previous.brightness : 0
    if (typeof before === 'number' && distance <= 13 && distance < Math.abs(before - r.value)) {
      r.settle = setTimeout(function () {
        r.confirmed = true
        if (r.ack) finish(key, '')
      }, 500)
    }
  }
  function update(id, s) {
    if (s.media_position != null) syncPlayback(s, states[id])
    states[id] = s
    display.update(id, s)
    for (var key in requests) {
      var r = requests[key]
      if (r.id !== id) continue
      if (r.action === 'brightness') {
        checkBrightness(key, r, s)
        if (r.confirmed && r.ack) finish(key, '')
        continue
      }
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
      if (r.confirmed && r.ack) finish(key, '')
    }
  }
  function health(ok) {
    online = ok
    if (display) display.connection(ok)
    status.textContent = ok ? 'Live' : 'Offline'
    status.className = ok ? 'online' : ''
    if (!ok) for (var key in requests) finish(key, 'Disconnected')
    document.body.classList.toggle('disconnected', !ok)
  }
  function confirmDelivery(beat) {
    clearTimeout(receiptTimer)
    receiptTimer = null
    if (!receipts || !socket || socket.readyState !== 1) return
    socket.send(JSON.stringify({ type: 'receipt', seq: sequence, beat: beat }))
  }
  function waitForSnapshot() {
    if (!receipts) return retryConnection()
    if (syncing) return
    syncing = true
    health(false)
    status.textContent = 'Syncing…'
  }
  function receive(event) {
    var m = JSON.parse(event.data),
      id
    if (m.type === 'heartbeat') {
      if (sequence === null) return
      if (receipts) confirmDelivery(m.beat)
      if (m.seq !== sequence) return waitForSnapshot()
      if (!syncing) armWatchdog(receipts ? 25000 : 70000)
      return
    }
    if (m.type === 'state' || m.type === 'offline') {
      if (syncing || sequence === null) return
      if (m.seq !== sequence + 1) return waitForSnapshot()
    }
    if (m.type === 'snapshot') {
      if (m.revision !== d.revision) {
        stopped = true
        window.location.reload()
        return
      }
      retry = 500
      receipts = m.receipts === true
      syncing = false
      health(m.online)
      for (id in m.entities) update(id, m.entities[id])
      armWatchdog(receipts ? 25000 : 70000)
    } else if (m.type === 'state') update(m.id, m)
    else if (m.type === 'ack') {
      var r = requests[m.requestId]
      if (!r) return
      r.ack = true
      if (!m.ok) finish(m.requestId, 'Command failed')
      // Allow Stop during long cover travel. As with media, only HA state
      // changes the display, even when the command succeeds immediately.
      else if (r.confirmed || /^(media_player|cover)\./.test(r.id)) finish(m.requestId, '')
      else if (r.action === 'brightness') {
        clearTimeout(r.timer)
        r.timer = setTimeout(function () {
          var last = states[r.id]
          var changed =
            last.state === 'on' &&
            typeof last.brightness === 'number' &&
            last.brightness !== r.previous.brightness
          finish(m.requestId, changed ? 'Level differs from request' : 'No level update')
        }, 4000)
      }
    } else if (m.type === 'changed') {
      stopped = true
      window.location.reload()
    } else if (m.type === 'offline') health(false)
    if (m.seq !== undefined) {
      // Confirm only after applying the frame. A burst needs one cumulative receipt.
      sequence = m.seq
      if (receipts) {
        if (m.type === 'snapshot') confirmDelivery()
        else if (!receiptTimer) receiptTimer = setTimeout(confirmDelivery, 500)
      }
    }
  }
  function armWatchdog(ms) {
    clearTimeout(watchdog)
    watchdog = setTimeout(retryConnection, ms)
  }
  function disconnect() {
    clearTimeout(watchdog)
    clearTimeout(reconnectTimer)
    clearTimeout(receiptTimer)
    receiptTimer = null
    receipts = false
    syncing = false
    if (socket) {
      // A stalled socket may deliver a late close or stale data after replacement.
      socket.onmessage = socket.onclose = null
      if (socket.readyState < 2) socket.close()
      socket = null
    }
    health(false)
  }
  function retryConnection() {
    disconnect()
    if (stopped) return
    reconnectTimer = setTimeout(connect, retry + Math.random() * 300)
    retry = Math.min(30000, retry * 2)
  }
  function connect() {
    if (stopped || socket) return
    sequence = null
    try {
      socket = new WebSocket(
        (location.protocol === 'https:' ? 'wss://' : 'ws://') +
          location.host +
          location.pathname +
          '/ws?v=0.5.6&receipts=1'
      )
    } catch (e) {
      retryConnection()
      return
    }
    armWatchdog(20000)
    socket.onmessage = receive
    socket.onclose = function (e) {
      if (e.code === 4003) {
        stopped = true
        window.location.reload()
      } else retryConnection()
    }
  }
  function resume() {
    if (!display || stopped) return
    disconnect()
    connect()
  }
  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) resume()
  })
  window.addEventListener('load', function () {
    page(0)
    connect()
  })
  window.addEventListener('pagehide', function () {
    stopped = true
    disconnect()
  })
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) {
      stopped = false
      connect()
    }
  })
})(window, document)
