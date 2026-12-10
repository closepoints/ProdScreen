/* ClosePoints Production Screens – built-in demo.
   Produces the same payload Business Central sends (schema 1) from the clock alone, for a
   bakery with nine work centers and three shifts. It cycles through the three standard
   layouts (one line, rows per line, plant) so a screen can be shown before the hub exists. */
(function () {
  'use strict';

  var LINES = [
    { wc: 'WC100', name: 'Mixing', item: 'Butter Croissant', rate: 66.7, perf: 1.03 },
    { wc: 'WC200', name: 'Lamination', item: 'Pain au Chocolat', rate: 16.7, perf: 0.86, stops: true },
    { wc: 'WC300', name: 'Shaping', item: 'Butter Croissant', rate: 25, perf: 0.96 },
    { wc: 'WC400', name: 'Proofing', item: 'Brioche Bun', rate: 66.7, perf: 1.0 },
    { wc: 'WC500', name: 'Oven', item: 'Cinnamon Roll', rate: 25, perf: 1.02 },
    { wc: 'WC510', name: 'Deck Oven 2', item: 'Sourdough Loaf', rate: 10, perf: 0.93, changeovers: true },
    { wc: 'WC600', name: 'Packing', item: 'Butter Croissant', rate: 33.3, perf: 0.99 },
    { wc: 'WC610', name: 'Packing Line 2', item: 'Baguette', rate: 33.3, perf: 1.05 },
    { wc: 'WC620', name: 'Bread Slicer', item: 'Multigrain Loaf', rate: 20, perf: 0.95 }
  ];
  var SHIFTS = [
    { code: 'NIGHT', start: -2, brk: 4 },   // 22:00, break at 02:00
    { code: 'EARLY', start: 6, brk: 4 },
    { code: 'LATE', start: 14, brk: 4 }
  ];

  function f(n) { return Math.round(n).toLocaleString(); }
  function pct(n) { return Math.round(n) + '%'; }
  function signed(n) { n = Math.round(n); return n > 0 ? '+' + n.toLocaleString() : (n < 0 ? '−' + (-n).toLocaleString() : '0'); }
  function pace(p) {
    if (p >= 100) { return { color: 'green', symbol: '▲', word: 'AHEAD' }; }
    if (p >= 95) { return { color: 'amber', symbol: '▼', word: 'BEHIND' }; }
    return { color: 'red', symbol: '▼▼', word: 'BEHIND' };
  }
  function band(v, g, a, higherIsBetter) {
    if (higherIsBetter) { return v >= g ? 'green' : (v >= a ? 'amber' : 'red'); }
    return v <= g ? 'green' : (v <= a ? 'amber' : 'red');
  }
  function wobble(seed, t) { return Math.sin(t / 7 + seed) * 0.03 + Math.sin(t / 3.1 + seed * 2) * 0.015; }

  // The shift block that contains 'now', with its start and productive minutes gone.
  function shiftAt(now) {
    var h = now.getHours() + now.getMinutes() / 60;
    var s = SHIFTS[h >= 22 || h < 6 ? 0 : (h < 14 ? 1 : 2)];
    var start = new Date(now); start.setMinutes(0, 0, 0);
    var startHour = s.start < 0 ? 22 : s.start;
    start.setHours(startHour);
    if (start > now) { start.setDate(start.getDate() - 1); }
    var mins = (now - start) / 60000;
    var brkFrom = s.brk * 60, brkTo = brkFrom + 30;
    var elapsed = mins <= brkFrom ? mins : (mins <= brkTo ? brkFrom : mins - 30);
    return { code: s.code, start: start, end: new Date(start.getTime() + 8 * 3600000), elapsed: elapsed, total: 450, mins: mins, brkFrom: brkFrom };
  }

  function lineData(L, i, now, sh) {
    var t = now.getTime() / 60000;
    var p = Math.max(0.7, L.perf + wobble(i, t / 30) - (sh.code === 'NIGHT' ? 0.04 : 0) + (sh.code === 'LATE' ? 0.02 : 0));
    var ramp = Math.min(sh.elapsed, 20) * 0.5;
    var expectedNow = Math.max(0, sh.elapsed - ramp);
    var expectedTotal = sh.total - 10;
    var earned = expectedNow * p;
    var minuteOfDay = now.getHours() * 60 + now.getMinutes();
    var state = 'running', stateSince = null, stopCode = '';
    if (L.stops && (minuteOfDay % 47) < 7) {
      state = 'stopped'; stopCode = 'BREAKDOWN';
      stateSince = new Date(now.getTime() - ((minuteOfDay % 47) * 60 + now.getSeconds()) * 1000).toISOString();
    } else if (L.changeovers && (minuteOfDay % 95) < 12) {
      state = 'changeover';
      stateSince = new Date(now.getTime() - (minuteOfDay % 95) * 60000).toISOString();
    }
    var output = earned * L.rate, due = expectedNow * L.rate, plan = expectedTotal * L.rate;
    var pacePct = expectedNow > 0 ? earned / expectedNow * 100 : 100;
    var planPct = earned / expectedTotal * 100;
    var hours = [];
    for (var h = 0; h < 8; h++) {
      var hs = new Date(sh.start.getTime() + h * 3600000);
      var prodMin = (h * 60 <= sh.brkFrom && sh.brkFrom < h * 60 + 60) ? 30 : 60;
      var hp = Math.max(0.6, L.perf + wobble(i + h, h * 3) * 3);
      var cur = sh.mins >= h * 60 && sh.mins < h * 60 + 60;
      var fut = sh.mins < h * 60;
      var actual = fut ? 0 : prodMin * L.rate * hp * (cur ? (sh.mins - h * 60) / 60 : 1);
      hours.push({ start: hs.toISOString(), label: (hs.getHours() < 10 ? '0' : '') + hs.getHours(), plan: Math.round(prodMin * L.rate),
        actual: Math.round(actual), pct: Math.round(hp * 100), current: cur, future: fut, color: fut ? 'neutral' : pace(hp * 100).color });
    }
    var stopMin = Math.round(4 + (L.stops ? 26 : 8) * sh.elapsed / 450);
    var scrap = output * (L.stops ? 0.012 : 0.006);
    return {
      L: L, p: p, earned: earned, expectedNow: expectedNow, expectedTotal: expectedTotal, output: output, due: due, plan: plan,
      pacePct: pacePct, planPct: planPct, delta: output - due, forecast: output + (expectedTotal - expectedNow) * L.rate * p,
      state: state, stateSince: stateSince, stopCode: stopCode, hours: hours, stopMin: stopMin, scrap: scrap,
      scrapPct: scrap / (output + scrap) * 100, eff: p * 100 - 3, sh: sh,
      orderQty: Math.round(L.rate * 600), orderDone: Math.round(output * 1.4) % Math.round(L.rate * 600)
    };
  }

  function lineSummary(d) {
    var st = { running: ['RUNNING', 'green', '▶'], stopped: ['STOPPED', 'red', '■'], changeover: ['CHANGEOVER', 'blue', '⟳'] }[d.state];
    return {
      workCenter: d.L.wc, name: d.L.name, state: d.state, stateText: st[0], stateColor: st[1], stateSymbol: st[2],
      stateSince: d.stateSince, stopCode: d.stopCode,
      shift: { code: d.sh.code, start: d.sh.start.toISOString(), end: d.sh.end.toISOString(), onShift: true,
        productiveMinutes: d.sh.total, elapsedMinutes: Math.round(d.sh.elapsed), elapsedPct: Math.round(d.sh.elapsed / d.sh.total * 100) },
      order: { no: 'PO-' + (101240 + LINES.indexOf(d.L)), description: d.L.item, quantity: d.orderQty, done: d.orderDone, unit: 'PCS' },
      kpi: { pacePct: d.pacePct, planPct: d.planPct, output: d.output, plan: d.plan, due: d.due, delta: d.delta },
      pace: pace(d.pacePct), hours: d.hours
    };
  }

  function W(type, col, row, colSpan, rowSpan, label, extra) {
    return Object.assign({ id: col * 100 + row, type: type, col: col, row: row, colSpan: colSpan, rowSpan: rowSpan, label: label, style: 'fill', secondary: [] }, extra || {});
  }

  function widgetsFor(d, layout, upNext) {
    var pc = pace(d.pacePct);
    var o = {
      OutputVsPace: function (c, r, cs, rs) { return W('OutputVsPace', c, r, cs, rs, 'Output vs pace', { main: pct(d.pacePct), secondary: [f(d.output) + ' made', f(d.due) + ' due by now', f(d.plan) + ' shift plan'], color: pc.color, symbol: pc.symbol, word: pc.word }); },
      AheadBehind: function (c, r, cs, rs) { return W('AheadBehind', c, r, cs, rs, 'Vs pace', { main: signed(d.delta), secondary: ['units'], color: pc.color, symbol: pc.symbol, word: pc.word }); },
      ShiftForecast: function (c, r, cs, rs) { return W('ShiftForecast', c, r, cs, rs, 'Shift forecast', { main: f(d.forecast), secondary: ['Need ' + f((d.plan - d.output) / Math.max(0.5, (450 - d.sh.elapsed) / 60)) + '/h for 100%'], color: pc.color, style: 'border' }); },
      HourByHour: function (c, r, cs, rs) { return W('HourByHour', c, r, cs, rs, 'Hour by hour', { main: pct(d.pacePct), series: d.hours, color: 'neutral' }); },
      Scrap: function (c, r, cs, rs) { return W('Scrap', c, r, cs, rs, 'Scrap', { main: (Math.round(d.scrapPct * 10) / 10) + '%', secondary: [f(d.scrap) + ' pcs'], color: band(d.scrapPct, 1, 1.5, false) }); },
      Downtime: function (c, r, cs, rs) { return W('Downtime', c, r, cs, rs, 'Downtime', { main: d.stopMin + ' min', secondary: [Math.max(1, Math.round(d.stopMin / 6)) + ' stops'], color: band(d.stopMin / Math.max(1, d.sh.elapsed * 0.05) * 100, 100, 200, false) }); },
      Efficiency: function (c, r, cs, rs) { return W('Efficiency', c, r, cs, rs, 'Efficiency', { main: pct(d.eff), secondary: [(Math.round(d.earned / 6) / 10) + ' h earned'], color: band(d.eff, 95, 85, true) }); },
      OrderProgress: function (c, r, cs, rs) { return W('OrderProgress', c, r, cs, rs, 'Order', { main: pct(d.orderDone / d.orderQty * 100), secondary: [f(d.orderDone) + ' / ' + f(d.orderQty)], color: 'neutral' }); },
      UpNext: function (c, r, cs, rs) { return W('UpNext', c, r, cs, rs, 'Up next', { items: upNext, color: 'neutral' }); },
      LineStatus: function (c, r, cs, rs) { return W('LineStatus', c, r, cs, rs, 'Line status', { main: '', color: 'neutral' }); }
    };
    if (layout === 'single') {
      return [o.LineStatus(1, 1, 12, 1), o.OutputVsPace(1, 2, 6, 3), o.AheadBehind(7, 2, 3, 1), o.ShiftForecast(10, 2, 3, 1),
        o.HourByHour(7, 3, 6, 2), o.Scrap(1, 5, 2, 2), o.Downtime(3, 5, 2, 2), o.Efficiency(5, 5, 2, 2), o.OrderProgress(7, 5, 2, 2), o.UpNext(9, 5, 4, 2)];
    }
    return [o.LineStatus(1, 1, 3, 1), o.OutputVsPace(4, 1, 2, 1), o.AheadBehind(6, 1, 2, 1), o.Efficiency(8, 1, 1, 1),
      o.Downtime(9, 1, 1, 1), o.Scrap(10, 1, 1, 1), o.OrderProgress(11, 1, 1, 1), o.ShiftForecast(12, 1, 1, 1)].map(function (w) {
      var short = { Efficiency: 'Effic.', Downtime: 'Down', ShiftForecast: 'Forecast' }; if (short[w.type]) { w.label = short[w.type]; } return w; });
  }

  function upNextFor(i, now) {
    var items = ['Cinnamon Roll', 'Baguette', 'Brioche Bun', 'Multigrain Loaf', 'Ciabatta', 'Pain au Chocolat'];
    return [0, 1, 2].map(function (k) {
      return { orderNo: 'PO-' + (101250 + i * 3 + k), description: items[(i + k) % items.length], quantity: 1800 + ((i + k) * 700) % 4000,
        start: new Date(now.getTime() + (k + 1) * 75 * 60000).toISOString() };
    });
  }

  function payload(now, startedAt, forceCycle) {
    var sh = shiftAt(now);
    var data = LINES.map(function (L, i) { return lineData(L, i, now, sh); });
    var cycle = (forceCycle >= 0 && forceCycle < 5) ? forceCycle : Math.floor((now - startedAt) / 30000) % 5;
    var layoutType = ['single', 'rows', 'aggregated', 'single', 'single'][cycle];
    var singleIdx = [1, 0, 0, 4, 7][cycle];
    var base = { schema: 1, generatedAt: now.toISOString(), staleAfterSeconds: 180,
      messages: [{ text: 'Packing Line 2 — 4th shift in a row above plan, well done!', pinned: false },
        { text: 'Deck Oven 2: changeover to sourdough at 19:30', pinned: false }] };

    if (layoutType === 'single') {
      var d = data[singleIdx];
      var line = lineSummary(d);
      line.widgets = widgetsFor(d, 'single', upNextFor(singleIdx, now));
      return Object.assign(base, { screen: { code: 'DEMO', name: d.L.name, scope: 'one', screenOn: true, takeovers: true },
        layout: { code: 'SINGLE-STD', type: 'single', columns: 12, rows: 6 }, lines: [line] });
    }
    if (layoutType === 'rows') {
      var lines = data.slice(0, 6).map(function (d2) {
        var ln = lineSummary(d2); ln.widgets = widgetsFor(d2, 'rows', []); return ln;
      });
      return Object.assign(base, { screen: { code: 'DEMO', name: 'BAKERY HALL', scope: 'several', screenOn: true, takeovers: false },
        layout: { code: 'ROWS-STD', type: 'rows', columns: 12, rows: 1 }, lines: lines });
    }
    // aggregated
    var earned = 0, exp = 0;
    data.forEach(function (d3) { earned += d3.earned; exp += d3.expectedNow; });
    var aggPace = earned / exp * 100;
    var pc = pace(aggPace);
    var linesSum = data.map(lineSummary);
    var grid = data.map(function (d4) {
      var s = lineSummary(d4); var pp = pace(d4.pacePct);
      return { workCenter: d4.L.wc, name: d4.L.name, state: s.state, stateText: s.stateText, stateSymbol: s.stateSymbol,
        main: pct(d4.pacePct), delta: signed(d4.delta), color: pp.color, symbol: pp.symbol };
    });
    var heat = data.map(function (d5) { return { workCenter: d5.L.wc, name: d5.L.name, hours: d5.hours }; });
    var shifts = [['EARLY', 101.6], ['LATE', 97.4], ['NIGHT', 94.2]].map(function (s) { return { shift: s[0], pct: s[1], color: pace(s[1]).color }; });
    var agg = lineSummary(data[0]);
    agg.name = 'PLANT';
    agg.widgets = [
      W('OutputVsPace', 1, 1, 5, 3, 'Plant output vs pace', { main: pct(aggPace), secondary: [(Math.round(earned / 6) / 10) + ' h earned', (Math.round(exp / 6) / 10) + ' h due by now'], color: pc.color, symbol: pc.symbol, word: pc.word }),
      W('ShiftVsShift', 1, 4, 5, 2, 'Shift vs shift · this week', { items: shifts }),
      W('MessageTicker', 1, 6, 5, 1, 'Messages', { items: base.messages }),
      W('LineGrid', 6, 1, 7, 3, 'Lines', { items: grid }),
      W('HourHeatmap', 6, 4, 7, 3, 'Hour by hour', { items: heat })
    ];
    return Object.assign(base, { screen: { code: 'DEMO', name: 'PLANT · ALL LINES', scope: 'aggregated', screenOn: true, takeovers: false },
      layout: { code: 'PLANT-STD', type: 'aggregated', columns: 12, rows: 6 }, lines: linesSum, aggregate: agg });
  }

  window.ClosePointsDemo = { payload: payload };
})();
