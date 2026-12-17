/* ClosePoints Production Screens – screen app.
   Reads the device state from the local agent (/api/state) and draws the payload that
   Business Central built. All numbers, texts and colors arrive ready-made; this file
   only lays them out. Without an agent or without a hub it runs the built-in demo.
   The same file runs inside Business Central (page Screen Viewer, "Show Here"): there
   window.ClosePointsEmbedded is set, nothing is fetched, and Business Central hands the
   payload in through window.ClosePointsScreen.show(). */
(function () {
  'use strict';

  var embedded = !!window.ClosePointsEmbedded;
  var stage = embedded ? null : document.getElementById('stage');
  // ?demo=0..4 pins one demo view (0 one line, 1 rows, 2 plant, 3 and 4 other lines)
  var pinnedDemo = parseInt(new URLSearchParams(location.search).get('demo'), 10);
  // ?light=1 shows the demo on a white background
  var pinnedLight = new URLSearchParams(location.search).get('light') === '1';
  var app = { state: null, bootVersion: null, reloadToken: null, demo: false, demoStart: Date.now(),
              planReached: {}, celebrateUntil: 0, celebrateText: '', lastPayloadKey: '', light: false };

  // ---------- helpers ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined && text !== null) { e.textContent = String(text); }
    return e;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clock(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function hhmm(iso) { var d = new Date(iso); return isNaN(d) ? '' : clock(d); }
  function dayOrTime(iso) {
    var d = new Date(iso); if (isNaN(d)) { return ''; }
    var now = new Date();
    if (d.toDateString() === now.toDateString()) { return clock(d); }
    return d.toLocaleDateString(undefined, { weekday: 'short' });
  }
  function colorVar(c) { return 'var(--' + (c || 'neutral') + ')'; }

  // Scale the 1920 x 1080 stage to whatever the TV reports.
  function fit() {
    if (!stage) { return; }
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    stage.style.transform = 'translate(' + ((window.innerWidth - 1920 * s) / 2) + 'px,' +
      ((window.innerHeight - 1080 * s) / 2) + 'px) scale(' + s + ')';
  }
  window.addEventListener('resize', fit);
  fit();

  // Biggest font size at which the text fits the box (numbers are condensed).
  function fitSize(text, width, height, ratio) {
    var len = Math.max(1, String(text || '').length);
    return Math.max(18, Math.floor(Math.min(height, width / (len * (ratio || 0.5)))));
  }

  // ---------- widgets ----------
  function tile(w) {
    var t = el('div', 'tile ' + (w.style || 'fill') + ' ' + (w.color || 'neutral'));
    t.style.gridColumn = w.col + ' / span ' + w.colSpan;
    t.style.gridRow = w.row + ' / span ' + w.rowSpan;
    return t;
  }

  function numberWidget(w, t, box) {
    var compact = box.h < 200 || box.w < 300;
    if (compact) { t.classList.add('compact'); }
    if (w.label) { t.appendChild(el('div', 'lbl', w.label)); }
    var secCount = (w.secondary || []).length + (w.word ? 1 : 0);
    var labelH = compact ? 28 : 40;
    var secH = compact ? 30 : 38;
    var avail = box.h - 32 - labelH - Math.min(secCount, compact ? 1 : 3) * secH;
    var mainText = (w.main || '') + (w.symbol ? ' ' : '');
    var size = fitSize(mainText + (w.symbol || ''), box.w - (compact ? 24 : 40), Math.max(36, avail / 0.92), 0.56);
    var row = el('div', 'main-row');
    if (w.symbol && w.type !== 'OutputVsPace') { row.appendChild(el('span', 'sym', w.symbol)); }
    var main = el('div', 'n main', w.main);
    main.style.fontSize = size + 'px';
    row.style.fontSize = size + 'px';
    row.appendChild(main);
    t.appendChild(row);
    var foot = el('div', 'foot');
    if (w.word) {
      var word = el('div', 'word', (w.type === 'OutputVsPace' && w.symbol ? w.symbol + ' ' : '') + w.word);
      foot.appendChild(word);
    }
    var max = compact ? 1 : 3;
    (w.secondary || []).slice(0, max).forEach(function (s) { foot.appendChild(el('div', 'sec fill-muted', s)); });
    t.appendChild(foot);
  }

  function bandWidget(w, t, line, box) {
    t.className = 'tile band fill ' + (line.stateColor || 'neutral');
    t.style.gridColumn = w.col + ' / span ' + w.colSpan;
    t.style.gridRow = w.row + ' / span ' + w.rowSpan;
    var nameSize = Math.min(box.h * 0.6, 112, (box.w * 0.58) / (Math.max(4, (line.name || '').length) * 0.48));
    var nm = el('div', 'n bname', line.name);
    nm.style.whiteSpace = 'nowrap';
    nm.style.fontSize = nameSize + 'px';
    t.appendChild(nm);
    var narrow = box.w < 700;
    var st = el('div', 'bstate', narrow && line.state === 'running' ? (line.stateSymbol || '') :
      (line.stateSymbol ? line.stateSymbol + ' ' : '') + (narrow && line.state === 'changeover' ? 'C/O' : (narrow && line.state === 'stopped' ? 'STOP' : (line.stateText || ''))));
    if (narrow) { st.style.fontSize = '28px'; st.style.padding = '6px 14px'; }
    t.appendChild(st);
    if (box.w > 700) {
      var item = el('div', 'bitem');
      var d = el('div', null, (line.order && line.order.description) || '');
      d.style.fontSize = Math.min(42, box.h * 0.32) + 'px'; d.style.fontWeight = 700;
      item.appendChild(d);
      if (box.h > 110 && line.order && line.order.no) {
        item.appendChild(el('div', 'fill-muted', line.order.no + ' · ' + Math.round(line.order.done || 0).toLocaleString() +
          ' / ' + Math.round(line.order.quantity || 0).toLocaleString() + ' on order')).style.fontSize = '30px';
      }
      t.appendChild(item);
    }
    if (box.w > 1100) {
      var c = el('div', 'n live-clock', clock(new Date()));
      c.style.fontSize = Math.min(112, box.h * 0.62) + 'px';
      t.appendChild(c);
    }
  }

  function hoursWidget(w, t, series) {
    t.appendChild(el('div', 'lbl muted', w.label || 'Hour by hour'));
    var h = el('div', 'hours');
    var bars = el('div', 'bars');
    var axis = el('div', 'axis');
    var max = 1;
    (series || []).forEach(function (s) { max = Math.max(max, s.plan || 0, s.actual || 0); });
    var planAvg = 0, n = 0;
    (series || []).forEach(function (s) { if (s.plan > 0) { planAvg += s.plan; n++; } });
    planAvg = n ? planAvg / n : 0;
    (series || []).forEach(function (s) {
      var b = el('div', 'b ' + (s.future ? 'neutral' : (s.color || 'neutral')) + (s.current ? ' current' : ''));
      b.style.height = (s.future ? 2 : Math.max(2, (s.actual || 0) / max * 100)) + '%';
      bars.appendChild(b);
      axis.appendChild(el('span', s.current ? 'now' : '', s.label));
    });
    if (planAvg) {
      var p = el('div', 'plan'); p.style.bottom = (planAvg / max * 100) + '%'; bars.appendChild(p);
    }
    h.appendChild(bars); h.appendChild(axis); t.appendChild(h);
  }

  // Hourly and cumulative output against plan in one chart: per hour a plan bar (outline) and an
  // actual bar (colored by the pace rule), on the left axis; the running totals of plan (dashed)
  // and actual (solid, up to now) as lines on the right axis.
  function comboWidget(w, t, box) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.classList.add('combo');
    var series = w.series || [];
    // Standard hours get one decimal and the unit on the axes; pieces and weights are whole numbers,
    // and a weight unit (lbs, kg) is shown with the current value.
    var unit = w.unit === 'h' ? ' h' : '';
    var valueUnit = (w.unit && w.unit !== 'h' && w.unit !== 'pcs') ? ' ' + w.unit : unit;
    var head = el('div', 'combo-head');
    head.appendChild(el('div', 'lbl muted', w.label || 'Hourly and cumulative output'));
    var legend = el('div', 'combo-legend');
    [['sw-actual', 'Actual'], ['sw-plan', 'Plan'], ['sw-cum', 'Total'], ['sw-cumplan', 'Total plan']].forEach(function (l) {
      var item = el('span'); item.appendChild(el('i', l[0])); item.appendChild(document.createTextNode(l[1])); legend.appendChild(item);
    });
    head.appendChild(legend);
    t.appendChild(head);
    if (!series.length) { t.appendChild(el('div', 'muted', 'No shift')); return; }

    var W = Math.max(300, box.w - 40), H = Math.max(160, box.h - 32 - 52);
    var font = Math.max(18, Math.min(28, H / 9));
    var padL = font * 2.6, padR = font * 3.2, padT = font * 0.9, padB = font * 1.6;
    var cw = W - padL - padR, ch = H - padT - padB;
    var maxHour = 1, maxTotal = 1;
    series.forEach(function (h) {
      maxHour = Math.max(maxHour, h.planValue || 0, h.actualValue || 0);
      maxTotal = Math.max(maxTotal, h.planTotal || 0, h.actualTotal || 0);
    });
    // Round axis tops (10, 20, 25, 50 ... x 10^n), so the scale reads 0 / 35 / 70, not 31.5
    var nice = function (v) {
      var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), n = v / p;
      return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
    };
    maxHour = nice(maxHour * 1.05); maxTotal = nice(maxTotal * 1.02);
    var slot = cw / series.length, barW = Math.max(4, slot * 0.32);
    var yH = function (v) { return padT + ch - (v / maxHour) * ch; };
    var yT = function (v) { return padT + ch - (v / maxTotal) * ch; };
    var cx = function (i) { return padL + slot * i + slot / 2; };
    var fmt = function (v) {
      var r = unit ? Math.round(v * 10) / 10 : Math.round(v);
      return r.toLocaleString('en-US') + unit;
    };
    var colors = { green: 'var(--green)', amber: 'var(--amber)', red: 'var(--red)', neutral: 'var(--line)' };
    var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-size="' + font + '">';

    // grid and axes
    [0, 0.5, 1].forEach(function (f) {
      var y = padT + ch - f * ch;
      svg += '<line x1="' + padL + '" x2="' + (padL + cw) + '" y1="' + y + '" y2="' + y + '" class="cg"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (y + font * 0.35) + '" text-anchor="end" class="ca">' + fmt(maxHour * f) + '</text>';
      svg += '<text x="' + (padL + cw + 8) + '" y="' + (y + font * 0.35) + '" class="ca">' + fmt(maxTotal * f) + '</text>';
    });

    // bars: plan outline, actual filled
    series.forEach(function (h, i) {
      var x = cx(i);
      if (h.current) {
        svg += '<rect x="' + (x - slot / 2) + '" y="' + padT + '" width="' + slot + '" height="' + ch + '" class="cnow"/>';
      }
      if (h.planValue > 0) {
        var py = yH(h.planValue);
        svg += '<rect x="' + (x - barW - 2) + '" y="' + py + '" width="' + barW + '" height="' + (padT + ch - py) + '" rx="4" class="cplan"/>';
      }
      if (!h.future && h.actualValue > 0) {
        var ay = yH(h.actualValue);
        svg += '<rect x="' + (x + 2) + '" y="' + ay + '" width="' + barW + '" height="' + (padT + ch - ay) + '" rx="4" fill="' + (colors[h.color] || colors.neutral) + '"/>';
      }
      svg += '<text x="' + x + '" y="' + (H - font * 0.35) + '" text-anchor="middle" class="ca' + (h.current ? ' cnowt' : '') + '">' + (h.label || '') + '</text>';
    });

    // running totals: plan for the whole shift, actual up to now
    var line = function (key, cls, upTo) {
      var pts = [];
      series.forEach(function (h, i) { if (h[key] !== undefined && (upTo === undefined || i <= upTo)) { pts.push(cx(i) + ',' + yT(h[key])); } });
      return pts.length ? '<polyline points="' + pts.join(' ') + '" class="' + cls + '"/>' : '';
    };
    svg += line('planTotal', 'cline cline-plan');
    var lastActual = -1;
    series.forEach(function (h, i) { if (h.actualTotal !== undefined) { lastActual = i; } });
    svg += line('actualTotal', 'cline cline-actual', lastActual);
    if (lastActual >= 0) {
      var la = series[lastActual], lx = cx(lastActual), ly = yT(la.actualTotal);
      svg += '<circle cx="' + lx + '" cy="' + ly + '" r="' + (font * 0.3) + '" class="cdot"/>';
      var planNow = la.planTotal || 0;
      svg += '<text x="' + lx + '" y="' + Math.max(font, ly - font * 0.6) + '" text-anchor="middle" class="cval">' + fmt(la.actualTotal) +
        (planNow ? ' / ' + fmt(planNow) : '') + (valueUnit !== unit ? valueUnit : '') + '</text>';
    }
    svg += '</svg>';
    var chart = el('div', 'combo-chart');
    chart.innerHTML = svg;
    t.appendChild(chart);
  }

  function twoBarsWidget(w, t) {
    t.appendChild(el('div', 'lbl', w.label || 'Time vs output'));
    var g = el('div', 'twobars');
    [['Time', w.timePct, '#111'], ['Output', w.outputPct, 'var(--hi)']].forEach(function (r) {
      g.appendChild(el('span', null, r[0]));
      var tr = el('div', 't'); var f = el('div'); f.style.width = Math.min(100, r[1] || 0) + '%'; f.style.background = r[2];
      tr.appendChild(f); g.appendChild(tr);
      g.appendChild(el('span', null, Math.round(r[1] || 0) + '%'));
    });
    t.appendChild(g);
  }

  function listWidget(w, t, items, kind) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.appendChild(el('div', 'lbl muted', w.label));
    var l = el('div', 'list');
    (items || []).slice(0, 5).forEach(function (it) {
      var li = el('div', 'li');
      if (kind === 'next') {
        li.appendChild(el('span', 'k', dayOrTime(it.start)));
        li.appendChild(el('span', 'd', it.description));
        li.appendChild(el('span', 'q', Math.round(it.quantity).toLocaleString()));
      } else if (kind === 'stops') {
        li.appendChild(el('span', 'd', it.description));
        li.appendChild(el('span', 'q', it.minutes + ' min'));
      } else {
        li.appendChild(el('span', 'd', it.name || it.text));
        li.appendChild(el('span', 'q', it.main || ''));
      }
      l.appendChild(li);
    });
    if (!items || !items.length) { l.appendChild(el('div', 'li muted', '—')); }
    t.appendChild(l);
  }

  function shiftsWidget(w, t) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.appendChild(el('div', 'lbl muted', w.label || 'Shift vs shift'));
    var g = el('div', 'sbars');
    (w.items || []).forEach(function (s) {
      g.appendChild(el('span', null, s.shift));
      var tr = el('div', 't'); var f = el('div');
      f.style.width = Math.min(100, s.pct || 0) + '%'; f.style.background = colorVar(s.color);
      tr.appendChild(f); g.appendChild(tr);
      g.appendChild(el('span', null, Math.round(s.pct || 0) + '%'));
    });
    t.appendChild(g);
  }

  function lineGridWidget(w, t, box) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.style.padding = '0'; t.style.background = 'transparent';
    var items = w.items || [];
    var cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(items.length * box.w / box.h))));
    var g = el('div', 'lgrid');
    g.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    g.style.gridAutoRows = 'minmax(0, 1fr)';
    var rowsN = Math.max(1, Math.ceil(items.length / cols));
    var th = (box.h - 12 * (rowsN - 1)) / rowsN;
    var tw = (box.w - 12 * (cols - 1)) / cols;
    items.forEach(function (it) {
      var c = it.state === 'stopped' ? 'red' : (it.state === 'changeover' ? 'blue' : (it.state === 'offShift' || it.state === 'noOrder' ? 'neutral' : it.color));
      var lt = el('div', 'lt');
      lt.style.background = colorVar(c);
      lt.style.color = (c === 'amber' || (c === 'neutral' && app.light)) ? '#111' : '#fff';
      var top = el('div', 'top');
      var nm = el('span', 'n nm', it.name); nm.style.fontSize = Math.min(44, th * 0.24, tw / (Math.max(4, it.name.length) * 0.5)) + 'px';
      top.appendChild(nm);
      var stTxt = it.state === 'stopped' ? '■ STOP' : (it.state === 'changeover' ? '⟳ C/O' : (it.stateSymbol || ''));
      var stn = el('span', 'st', stTxt); stn.style.fontSize = Math.min(26, th * 0.16) + 'px';
      top.appendChild(stn);
      lt.appendChild(top);
      var pcn = el('div', 'n pc', it.main); pcn.style.fontSize = Math.min(96, th * 0.46, tw / 3.2) + 'px';
      lt.appendChild(pcn);
      var dln = el('div', 'dl', (it.symbol || '') + ' ' + it.delta); dln.style.fontSize = Math.min(28, th * 0.17) + 'px';
      lt.appendChild(dln);
      g.appendChild(lt);
    });
    t.appendChild(g);
  }

  function heatWidget(w, t) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.appendChild(el('div', 'lbl muted', w.label || 'Hour by hour'));
    var items = w.items || [];
    var hours = (items[0] && items[0].hours) || [];
    var cols = '210px repeat(' + Math.max(1, hours.length) + ', minmax(0, 1fr))';
    var heat = el('div', 'heat');
    var head = el('div', 'hr'); head.style.gridTemplateColumns = cols; head.style.flex = '0 0 36px';
    head.appendChild(el('span'));
    hours.forEach(function (h) { head.appendChild(el('span', 'muted', h.label)); });
    heat.appendChild(head);
    items.forEach(function (it) {
      var r = el('div', 'hr'); r.style.gridTemplateColumns = cols;
      r.appendChild(el('span', 'nm', it.name));
      (it.hours || []).forEach(function (h) {
        r.appendChild(el('span', h.future ? 'neutral' : (h.color || 'neutral')));
      });
      heat.appendChild(r);
    });
    t.appendChild(heat);
  }

  // Management week table: per line the last seven days and today, a row of rolling totals, in weight.
  // Business Central sends the columns, the values (v), their share in % (p) and the efficiency color (c).
  function weekNumber(v) {
    var r = Math.round(v || 0);
    if (!r) { return '-'; }
    var s = Math.abs(r).toLocaleString('en-US');
    return r < 0 ? '(' + s + ')' : s;
  }
  function weekPct(p) {
    var r = Math.round(p || 0);
    return r < 0 ? '(' + Math.abs(r) + '%)' : r + '%';
  }
  function weekTableWidget(w, t, line, box) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    t.classList.add('wk');
    var cols = w.columns || [];
    var rows = (w.rows || []).slice();
    if (w.totals) { rows.push(Object.assign({ total: true }, w.totals)); }
    var plain = { standard: true, actual: true, efficiency: true };
    var bodyRows = rows.length + 1.6; // header takes about 1.6 rows (two-line titles)
    var fs = Math.max(11, Math.min(26, Math.floor((box.h - 8) / bodyRows / 1.45)));

    var wrap = el('div', 'wk-wrap');
    var side = el('div', 'wk-side n');
    side.appendChild(el('span', null, (line && line.name) || w.label || ''));
    side.style.fontSize = Math.min(48, Math.max(18, box.h / 8)) + 'px';
    wrap.appendChild(side);

    var table = el('table', 'wk-table');
    table.style.fontSize = fs + 'px';
    var head = el('tr');
    head.appendChild(el('th', 'wk-day', 'Day'));
    cols.forEach(function (c) {
      var th = el('th', 'wk-h' + (c.group ? ' wk-g-' + c.group : ''), c.title);
      if (!plain[c.key]) { th.colSpan = 2; }
      head.appendChild(th);
    });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);

    var tbody = el('tbody');
    rows.forEach(function (r) {
      var tr = el('tr', r.total ? 'wk-total' : (r.today ? 'wk-today' : ''));
      tr.appendChild(el('td', 'wk-day', r.label));
      (r.cells || []).forEach(function (cell, i) {
        var c = cols[i] || {};
        var cls = 'wk-v' + (c.group ? ' wk-g-' + c.group : '') + (c.key === 'netRemelt' ? ' wk-net' : '');
        if (c.key === 'efficiency') {
          var td = el('td', cls + ' wk-eff', cell.v ? Math.round(cell.v) + '%' : '-');
          if (cell.c && cell.c !== 'neutral') { td.style.color = colorVar(cell.c); }
          tr.appendChild(td);
        } else {
          tr.appendChild(el('td', cls, weekNumber(cell.v)));
          if (!plain[c.key]) { tr.appendChild(el('td', 'wk-p' + (c.group ? ' wk-g-' + c.group : ''), cell.v ? weekPct(cell.p) : '')); }
        }
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    t.appendChild(wrap);
    if (w.unit) { t.appendChild(el('div', 'wk-unit muted', 'All quantities in ' + w.unit)); }
  }

  function tickerWidget(w, t, messages) {
    t.classList.remove('fill', 'green', 'amber', 'red', 'blue');
    var msgs = (w.items && w.items.length ? w.items : messages) || [];
    var pinned = msgs.filter(function (m) { return m.pinned; });
    var box = el('div', 'ticker');
    var label = el('b', null, 'SUPERVISOR'); label.style.color = '#4f8cff'; label.style.marginRight = '24px';
    box.appendChild(label);
    if (pinned.length) {
      box.appendChild(el('span', null, pinned[0].text));
    } else {
      var run = el('span', 'run', msgs.map(function (m) { return m.text; }).join('   ·   ') || '—');
      box.appendChild(run);
    }
    t.appendChild(box);
  }

  function renderWidget(w, line, ctx, box) {
    if (ctx.rows && w.type !== 'LineStatus') { w = Object.assign({}, w, { label: '' }); }
    var t = tile(w);
    switch (w.type) {
      case 'LineStatus': bandWidget(w, t, line, box); break;
      case 'HourByHour': hoursWidget(w, t, w.series || line.hours); break;
      case 'TimeVsOutput': twoBarsWidget(w, t); break;
      case 'UpNext': listWidget(w, t, w.items, 'next'); break;
      case 'TopStopReasons': listWidget(w, t, w.items, 'stops'); break;
      case 'LinesNeedingHelp': listWidget(w, t, w.items, 'lines'); break;
      case 'ShiftVsShift': shiftsWidget(w, t); break;
      case 'LineGrid': lineGridWidget(w, t, box); break;
      case 'HourHeatmap': heatWidget(w, t); break;
      case 'HourlyCumulative': comboWidget(w, t, box); break;
      case 'WeekTable': weekTableWidget(w, t, line, box); break;
      case 'MessageTicker': tickerWidget(w, t, ctx.messages); break;
      case 'ClockShift':
        w = Object.assign({}, w, { main: clock(new Date()) });
        numberWidget(w, t, box); t.querySelector('.main').classList.add('live-clock'); break;
      case 'StopTimer':
        numberWidget(w, t, box);
        if (w.countUpFrom) { t.querySelector('.main').dataset.since = w.countUpFrom; }
        break;
      default: numberWidget(w, t, box);
    }
    return t;
  }

  // ---------- layouts ----------
  function gridFor(layout, widgets, line, ctx, width, height) {
    var g = el('div', 'grid');
    var cols = layout.columns || 12, rows = layout.rows || 6, gap = 16, padding = 18;
    g.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    g.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0, 1fr))';
    g.style.height = height + 'px';
    var cw = (width - padding * 2 - gap * (cols - 1)) / cols;
    var ch = (height - padding * 2 - gap * (rows - 1)) / rows;
    (widgets || []).forEach(function (w) {
      var box = { w: cw * w.colSpan + gap * (w.colSpan - 1), h: ch * w.rowSpan + gap * (w.rowSpan - 1) };
      g.appendChild(renderWidget(w, line, ctx, box));
    });
    return g;
  }

  function header(title, line) {
    var h = el('div', 'hdr');
    h.appendChild(el('div', 'n title', title));
    if (line && line.shift && line.shift.code) {
      h.appendChild(el('div', 'shift', 'Shift ' + line.shift.code + ' · ' + hhmm(line.shift.start) + '–' + hhmm(line.shift.end)));
      var bar = el('div', 'bar'); var f = el('div'); f.style.width = Math.min(100, line.shift.elapsedPct || 0) + '%';
      bar.appendChild(f); h.appendChild(bar);
      h.appendChild(el('div', 'shift', Math.round(line.shift.elapsedPct || 0) + '% of shift'));
    } else {
      h.appendChild(el('div', 'bar'));
    }
    h.appendChild(el('div', 'n clock live-clock', clock(new Date())));
    return h;
  }

  function renderPayload(p) {
    var root = el('div');
    var type = (p.layout && p.layout.type) || 'single';
    var ctx = { messages: p.messages || [] };
    var lines = p.lines || [];
    if (type === 'single') {
      var line = lines[0] || p.aggregate || {};
      root.appendChild(gridFor(p.layout, line.widgets, line, ctx, 1920, 1080));
      if (p.screen && p.screen.takeovers) { takeovers(root, line, p); }
    } else if (type === 'rows') {
      root.appendChild(header(p.screen ? p.screen.name : '', lines[0]));
      var first = (lines[0] && lines[0].widgets) || [];
      var cols = p.layout.columns || 12;
      // Tables carry their own column titles, so a layout of week tables needs no heading row
      var ownHeads = first.length > 0 && first.every(function (w) { return w.type === 'WeekTable'; });
      if (!ownHeads) {
        var hd = el('div', 'rowsHead');
        hd.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
        first.forEach(function (w) {
          var c = el('div', null, w.type === 'LineStatus' ? 'Line · order' : w.label);
          c.style.gridColumn = w.col + ' / span ' + w.colSpan; c.style.textAlign = w.type === 'LineStatus' ? 'left' : 'center';
          hd.appendChild(c);
        });
        root.appendChild(hd);
      }
      var body = el('div', 'rowsBody');
      var availH = 1080 - 96 - (ownHeads ? 0 : 56) - 30;
      body.style.height = (availH + 30) + 'px';
      var rowH = (availH - 12 * Math.max(0, lines.length - 1)) / Math.max(1, lines.length);
      lines.forEach(function (ln) {
        var g = gridFor(p.layout, ln.widgets, ln, Object.assign({ rows: true }, ctx), 1920 + 36, rowH + 36);
        g.style.height = rowH + 'px'; g.style.flex = '0 0 ' + rowH + 'px';
        body.appendChild(g);
      });
      root.appendChild(body);
    } else {
      var agg = p.aggregate || {};
      root.appendChild(header(p.screen ? p.screen.name : 'PLANT', agg));
      root.appendChild(gridFor(p.layout, agg.widgets, agg, ctx, 1920, 1080 - 96));
    }
    return root;
  }

  // Line stopped for screen.takeoverStopMinutes (default 2; 0 = off): the whole screen turns red.
  // Plan reached: 60 s celebration, unless screen.celebratePlan is false. Both are set in Business Central.
  function takeovers(root, line, p) {
    var now = Date.now();
    var stopMin = (p.screen && typeof p.screen.takeoverStopMinutes === 'number') ? p.screen.takeoverStopMinutes : 2;
    var celebrate = !(p.screen && p.screen.celebratePlan === false);
    if (stopMin > 0 && line.state === 'stopped' && line.stateSince && now - Date.parse(line.stateSince) >= stopMin * 60000) {
      var f = el('div', 'full red');
      f.appendChild(el('div', 'n', '■ ' + line.name + ' STOPPED')).style.fontSize = '130px';
      var m = el('div', 'n', ''); m.style.fontSize = '240px'; m.dataset.since = line.stateSince; f.appendChild(m);
      if (line.stopCode) { f.appendChild(el('div', null, line.stopCode)).style.fontSize = '44px'; }
      root.appendChild(f);
      return;
    }
    var key = (p.screen && p.screen.code) + '|' + line.workCenter + '|' + (line.shift && line.shift.start);
    var planPct = line.kpi ? line.kpi.planPct : 0;
    if (celebrate && planPct >= 100 && !app.planReached[key]) {
      app.planReached[key] = true;
      app.celebrateUntil = now + 60000;
      app.celebrateText = Math.round(line.kpi.output || 0).toLocaleString() + ' made · ' + line.name;
    }
    if (now < app.celebrateUntil) {
      var c = el('div', 'full green');
      c.appendChild(el('div', 'confetti'));
      c.appendChild(el('div', 'n', '★ 100% OF PLAN')).style.fontSize = '190px';
      c.appendChild(el('div', null, app.celebrateText)).style.fontSize = '54px';
      root.appendChild(c);
    }
  }

  // ---------- device states ----------
  function pairingScreen(s) {
    var p = el('div', 'pairing');
    var top = el('div', 'top');
    top.appendChild(el('div', null, 'ClosePoints Production Screens'));
    top.appendChild(el('div', null, 'Waiting to be paired')).style.color = '#f2b705';
    p.appendChild(top);
    var mid = el('div', 'mid');
    mid.appendChild(el('div', 'muted', 'Access code')).style.fontSize = '40px';
    var code = (s.accessCode || '').replace(/^(.{3})(.+)$/, '$1·$2');
    mid.appendChild(el('div', 'n code', code));
    var left = Math.max(0, Math.round((s.codeExpiresAt - s.now)));
    mid.appendChild(el('div', 'muted', 'Expires in ' + Math.floor(left / 60) + ':' + pad(left % 60) +
      ' — a new code appears automatically')).style.fontSize = '32px';
    var steps = el('div', 'steps');
    ['In Business Central, open Production Screens and choose Pair with Screen',
      'Enter the code above',
      'The layout appears here within a minute'].forEach(function (t, i) {
      var d = el('div'); d.appendChild(el('b', null, i + 1)); d.appendChild(document.createTextNode(t)); steps.appendChild(d);
    });
    mid.appendChild(steps);
    p.appendChild(mid);
    p.appendChild(footer(s));
    return p;
  }

  function footer(s) {
    var f = el('div', 'foot');
    f.appendChild(el('span', null, 'Device ' + (s.deviceId || '—')));
    f.appendChild(el('span', null, (s.hostname || '') + ' ' + (s.ip || '')));
    f.appendChild(el('span', null, 'App ' + (s.version || '')));
    var hub = el('span'); var dot = el('span', 'dot'); dot.style.background = s.hubReachable ? 'var(--green)' : 'var(--red)';
    hub.appendChild(dot); hub.appendChild(document.createTextNode(s.hubReachable ? 'Hub reachable' : 'Hub not reachable'));
    f.appendChild(hub);
    return f;
  }

  function messageScreen(title, sub, s) {
    var p = el('div', 'pairing');
    var mid = el('div', 'mid');
    mid.appendChild(el('div', 'n', title)).style.fontSize = '120px';
    mid.appendChild(el('div', 'muted', sub)).style.fontSize = '38px';
    p.appendChild(mid);
    if (s) { p.appendChild(footer(s)); }
    return p;
  }

  // ---------- layouts in turn ----------
  // A screen with several layouts (Business Central: Layout Code 2 and 3) shows them in turn, each for
  // secondsPerPage, so no picture stays long enough to burn into the display. The page follows the
  // clock, so screens next to each other change at the same moment.
  function pageIndex(p) {
    var pages = (p && p.pages) || [];
    if (pages.length < 2) { return 0; }
    var seconds = Math.max(5, p.secondsPerPage || 30);
    return Math.floor(Date.now() / 1000 / seconds) % pages.length;
  }

  function currentPage(p) {
    var pages = (p && p.pages) || [];
    if (pages.length < 2) { return p; }
    var page = pages[pageIndex(p)];
    return Object.assign({}, p, { layout: page.layout, lines: page.lines, aggregate: page.aggregate });
  }

  // ---------- main loop ----------
  function draw() {
    var s = app.state || {};
    var view;
    var payload = null;
    if (app.demo || s.mode === 'demo' || s.mode === 'noHub') {
      payload = window.ClosePointsDemo.payload(new Date(), app.demoStart, isNaN(pinnedDemo) ? -1 : pinnedDemo);
      if (pinnedLight && payload.screen) { payload.screen.background = 'white'; }
    } else if (s.mode === 'pairing') {
      view = pairingScreen(s);
    } else if (s.payload) {
      payload = s.payload;
    } else if (s.mode === 'paired') {
      view = messageScreen('Paired', 'Waiting for the first data from Business Central…', s);
    } else if (embedded) {
      view = messageScreen('Loading…', 'Calculating the figures in Business Central');
    } else {
      view = messageScreen('Starting…', 'Connecting to the ClosePoints hub', s);
    }

    stage.innerHTML = '';
    // White background (Business Central: screen field Background), for example for a meeting room
    app.light = !!(payload && payload.screen && payload.screen.background === 'white');
    stage.classList.toggle('light', app.light);
    document.body.style.background = app.light ? '#dfe4ea' : '';
    if (payload) {
      // Outside its on-hours a TV goes black; inside Business Central the screen always shows
      if (payload.screen && payload.screen.screenOn === false && !embedded) {
        stage.style.background = '#000';
        return;
      }
      stage.style.background = '';
      stage.appendChild(renderPayload(currentPage(payload)));
      var age = (Date.now() - Date.parse(payload.generatedAt)) / 1000;
      if (!(app.demo || s.mode === 'demo' || s.mode === 'noHub') && age > (payload.staleAfterSeconds || 180)) {
        var st = el('div', 'stale');
        st.appendChild(el('div', 'box', '⚠ DATA ' + Math.round(age / 60) + ' MIN OLD'));
        stage.appendChild(st);
      }
      if (!embedded && (app.demo || s.mode === 'demo' || s.mode === 'noHub')) {
        stage.appendChild(el('div', 'badge', s.mode === 'noHub' ? 'DEMO · hub not reachable yet · ' + (s.ip || '') : 'DEMO'));
      }
    } else if (view) {
      stage.appendChild(view);
    }
    if (s.identifyUntil && s.identifyUntil > s.now) {
      var id = el('div', 'identify');
      id.appendChild(el('div', 'box', (payload && payload.screen ? payload.screen.name : (s.deviceId || 'This screen'))));
      stage.appendChild(id);
    }
    tickClocks();
  }

  // Clocks and stop timers update every second without a full redraw.
  function tickClocks() {
    var now = new Date();
    stage.querySelectorAll('.live-clock').forEach(function (n) { n.textContent = clock(now); });
    stage.querySelectorAll('[data-since]').forEach(function (n) {
      var sec = Math.max(0, Math.floor((now - Date.parse(n.dataset.since)) / 1000));
      n.textContent = (sec >= 3600 ? Math.floor(sec / 3600) + ':' + pad(Math.floor(sec / 60) % 60) : Math.floor(sec / 60)) + ':' + pad(sec % 60);
    });
  }

  // Asks the local agent every second. The screen is drawn again at once when new data arrived
  // (or the mode changed), and every 5 seconds anyway for what depends on the time.
  var lastDraw = { key: null, at: 0 };
  function redrawIfDue() {
    var s = app.state || {};
    var key = [app.demo, s.mode, s.payloadReceivedAt, s.accessCode, s.identifyUntil, pageIndex(s.payload)].join('|');
    var now = Date.now();
    if (key !== lastDraw.key || now - lastDraw.at >= 5000) {
      lastDraw.key = key;
      lastDraw.at = now;
      draw();
    }
  }

  function poll() {
    fetch('/api/state', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      if (app.bootVersion === null) { app.bootVersion = s.version; app.reloadToken = s.reloadToken; }
      if (s.version !== app.bootVersion || s.reloadToken !== app.reloadToken) { location.reload(); return; }
      app.demo = false;
      app.state = s;
    }).catch(function () {
      app.demo = true; // opened without the agent, e.g. on a laptop: show the demo
    }).then(redrawIfDue);
  }

  if (embedded) {
    // Inside Business Central: the page creates the stage and hands in each new payload.
    window.ClosePointsScreen = {
      start: function (container) {
        stage = el('div');
        stage.id = 'stage';
        container.appendChild(stage);
        fit();
        redrawIfDue();
        setInterval(redrawIfDue, 1000);
        setInterval(tickClocks, 1000);
      },
      show: function (payload) {
        app.demo = false;
        app.state = { mode: 'paired', payload: payload, payloadReceivedAt: Date.now() };
        redrawIfDue();
      },
      fit: fit
    };
  } else {
    poll();
    setInterval(poll, 1000);
    setInterval(tickClocks, 1000);
  }
})();
