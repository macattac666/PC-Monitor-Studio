/* PC Monitor Studio – layout editor */
(function () {
  'use strict';
  const T = I18N.T;
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  document.documentElement.lang = PCM_LANG.current;
  PCM.setLang(PCM_LANG.current);
  I18N.translatePage();

  let layout = PCM.defaultLayout();
  let catalog = [];
  let values = {};
  let status = null;
  let selectedId = null;
  let fitInfo = { scale: 1, ox: 0, oy: 0 };

  // undo / dirty tracking: snapshots of the whole layout
  let snapshot = '';
  let savedSnapshot = '';
  const undoStack = [], redoStack = [];

  const host = $('#canvasHost');
  const selBox = $('#selBox');
  const stage = PCM.createStage(host, {
    padding: 34,
    onFit(scale, ox, oy) { fitInfo = { scale, ox, oy }; drawSelection(); },
  });
  stage.root.parentElement.classList.add('editing');

  // ---------------------------------------------------------------------------------
  // data
  // ---------------------------------------------------------------------------------

  async function api(path, options) {
    const r = await fetch(path, Object.assign({ cache: 'no-store' }, options));
    if (!r.ok) {
      let msg = r.status + ' ' + r.statusText;
      try { const j = await r.json(); if (j.error) msg = j.error; } catch (e) { /* not json */ }
      throw new Error(msg);
    }
    const t = r.headers.get('content-type') || '';
    return t.includes('json') ? r.json() : r.text();
  }

  async function pollData() {
    try {
      const d = await api('/api/data');
      values = d.values || {};
      stage.update(values);
      if (!selectedId) renderWidgetList();
      else updateLiveValue();
    } catch (e) { /* studio stopped */ }
  }

  async function pollCatalog() {
    try { catalog = await api('/api/sensors'); } catch (e) { /* ignore */ }
  }

  async function pollStatus() {
    try {
      status = await api('/api/status');
    } catch (e) {
      status = null;
    }
    setChip('#chipLhm', status && status.lhm, status && status.lhm ? (status.direct ? T('Sensors') : 'LibreHardwareMonitor') : T('LibreHardwareMonitor – running with its web server on 8085?'));
    setChip('#chipRtss', status && status.rtss, status && status.rtss
      ? (status.rtssApp ? 'RTSS – ' + status.rtssApp : T('RTSS – no game'))
      : T('RTSS is not running'));
    const d = status && status.display;
    setChip('#chipPhone', d && d.secondsAgo < 60, d ? `${d.name || T('Phone')} ${d.w}×${d.h}` + (d.secondsAgo < 60 ? '' : T(' – not connected')) : T('Phone – not seen yet'));
    if (currentTab === 'settings') renderSettingsStatus();
    renderConnected();
    updateHint();
    const c = connected();
    if (c && !mine.some((m) => m.seen && m.name === c.name && sizeText(m) === sizeText(c))) {
      try { mine = await api('/api/devices'); } catch (e) { return; }
    }
  }

  function setChip(sel, on, text) {
    const c = $(sel);
    c.textContent = text;
    c.classList.toggle('on', !!on);
    c.classList.toggle('off', !on);
  }

  // ---------------------------------------------------------------------------------
  // layout state, undo, save
  // ---------------------------------------------------------------------------------

  function setLayout(l, keepSelection) {
    stage.setLayout(l);
    layout = stage.layout;
    if (!keepSelection || !find(selectedId)) selectedId = null;
    $('#gridChk').checked = !!layout.settings.showGrid;
    stage.setGrid(layout.settings.showGrid);
    refreshAll();
  }

  const find = (id) => layout.widgets.find((w) => w.id === id);
  const selected = () => find(selectedId);

  function commit() {
    clearTimeout(commitTimer);
    const now = JSON.stringify(layout);
    if (now === snapshot) return;
    undoStack.push(snapshot);
    if (undoStack.length > 200) undoStack.shift();
    redoStack.length = 0;
    snapshot = now;
    updateSaveState();
  }
  let commitTimer = 0;
  const commitSoon = () => { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 500); };

  function undo() {
    commit();
    if (!undoStack.length) return;
    redoStack.push(snapshot);
    snapshot = undoStack.pop();
    setLayout(JSON.parse(snapshot), true);
    updateSaveState();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot);
    snapshot = redoStack.pop();
    setLayout(JSON.parse(snapshot), true);
    updateSaveState();
  }

  function updateSaveState(text, cls) {
    const s = $('#saveState');
    const dirty = snapshot !== savedSnapshot;
    s.className = 'savestate ' + (cls || (dirty ? 'dirty' : ''));
    s.textContent = text || (dirty ? T('● Unsaved changes') : T('All saved'));
    $('#undoBtn').disabled = !undoStack.length;
    $('#redoBtn').disabled = !redoStack.length;
  }

  async function save() {
    commit();
    try {
      const r = await api('/api/layout', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(layout) });
      layout.version = r.version;
      snapshot = savedSnapshot = JSON.stringify(layout);
      updateSaveState(T('✓ Saved – the phone is updating'), 'ok');
      setTimeout(() => updateSaveState(), 4000);
    } catch (e) {
      updateSaveState(T('Could not save: {0}', e.message), 'err');
    }
  }

  /** Change one widget property, re-render it and schedule an undo step. */
  function setProp(w, key, value) {
    if (value === '' || value === null || value === undefined) delete w[key];
    else w[key] = value;
    stage.rebuild(w.id);
    drawSelection();
    commitSoon();
  }

  // ---------------------------------------------------------------------------------
  // selection, drag and resize
  // ---------------------------------------------------------------------------------

  function select(id) {
    if (selectedId === id) return;
    commit();
    selectedId = id;
    drawSelection();
    if (currentTab !== 'widget' && id) showTab('widget');
    else renderWidgetTab();
  }

  function drawSelection() {
    const w = selected();
    if (!w) { selBox.hidden = true; return; }
    const { scale, ox, oy } = fitInfo;
    selBox.hidden = false;
    Object.assign(selBox.style, {
      left: ox + w.x * scale + 'px', top: oy + w.y * scale + 'px',
      width: w.w * scale + 'px', height: w.h * scale + 'px',
    });
    if (!selBox.firstChild) {
      ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach((d) => {
        const h = document.createElement('div');
        h.className = 'h';
        h.dataset.d = d;
        selBox.appendChild(h);
      });
      const dims = document.createElement('div');
      dims.className = 'dims';
      selBox.appendChild(dims);
    }
    selBox.querySelector('.dims').textContent = `${w.x}, ${w.y} · ${w.w} × ${w.h}`;
  }

  let drag = null;
  const snap = (v, e) => (e.altKey ? Math.round(v) : Math.round(v / (+layout.settings.grid || 10)) * (+layout.settings.grid || 10));

  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const el = e.target.closest('.pcm-w');
    if (!el) { select(null); return; }
    select(el.dataset.id);
    const w = selected();
    drag = { mode: 'move', w, sx: e.clientX, sy: e.clientY, x: w.x, y: w.y, wd: w.w, ht: w.h, moved: false };
    host.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  selBox.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.h');
    const w = selected();
    if (!h || !w) return;
    drag = { mode: 'resize', d: h.dataset.d, w, sx: e.clientX, sy: e.clientY, x: w.x, y: w.y, wd: w.w, ht: w.h, moved: false };
    selBox.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  });

  let raf = 0;
  function onMove(e) {
    if (!drag) return;
    const s = fitInfo.scale;
    const dx = (e.clientX - drag.sx) / s, dy = (e.clientY - drag.sy) / s;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 2 / s) return;
    drag.moved = true;
    const W = layout.canvas.w, H = layout.canvas.h, w = drag.w, MIN = 30;
    if (drag.mode === 'move') {
      w.x = clamp(snap(drag.x + dx, e), 0, Math.max(0, W - w.w));
      w.y = clamp(snap(drag.y + dy, e), 0, Math.max(0, H - w.h));
      const el = stage.widgetEl(w.id);
      el.style.left = w.x + 'px';
      el.style.top = w.y + 'px';
    } else {
      const d = drag.d;
      let x = drag.x, y = drag.y, x2 = drag.x + drag.wd, y2 = drag.y + drag.ht;
      if (d.includes('w')) x = clamp(snap(drag.x + dx, e), 0, x2 - MIN);
      if (d.includes('e')) x2 = clamp(snap(x2 + dx, e), x + MIN, W);
      if (d.includes('n')) y = clamp(snap(drag.y + dy, e), 0, y2 - MIN);
      if (d.includes('s')) y2 = clamp(snap(y2 + dy, e), y + MIN, H);
      Object.assign(w, { x, y, w: x2 - x, h: y2 - y });
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; stage.rebuild(w.id); stage.update(values); });
    }
    drawSelection();
  }

  function onUp() {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    if (moved) {
      commit();
      renderWidgetTab();
    }
  }
  host.addEventListener('pointermove', onMove);
  selBox.addEventListener('pointermove', onMove);
  host.addEventListener('pointerup', onUp);
  selBox.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  selBox.addEventListener('pointercancel', onUp);

  // ---------------------------------------------------------------------------------
  // add / duplicate / delete / order
  // ---------------------------------------------------------------------------------

  const NEW_WIDGET = {
    metric: { w: 420, h: 240, sensor: 'cpu.temp', label: T('CPU temp'), unit: '°C', showBar: false },
    gauge: { w: 380, h: 380, sensor: 'gpu.load', label: 'GPU', unit: '%', min: 0, max: 100 },
    bar: { w: 620, h: 150, sensor: 'ram.load', label: 'RAM', unit: '%', min: 0, max: 100 },
    graph: { w: 760, h: 280, sensor: 'fps.current', label: 'FPS', unit: '', points: 120 },
    text: { w: 600, h: 120, text: 'Text', align: 'center' },
    clock: { w: 520, h: 220, date: true, align: 'center' },
  };
  const TYPE_ICONS = { metric: '42', gauge: '◔', bar: '▬', graph: '〽', text: 'T', clock: '🕒' };
  const TYPE_HELP = { metric: T('large value'), gauge: T('round meter'), bar: T('horizontal bar'), graph: T('history'), text: T('free text / game name'), clock: T('time and date') };

  function addWidget(type) {
    const d = NEW_WIDGET[type];
    const w = Object.assign({ id: PCM.newId(), type, panel: true, fontScale: 1 }, JSON.parse(JSON.stringify(d)));
    w.w = Math.min(w.w, layout.canvas.w);
    w.h = Math.min(w.h, layout.canvas.h);
    w.x = Math.round((layout.canvas.w - w.w) / 2 / 10) * 10;
    w.y = Math.round((layout.canvas.h - w.h) / 2 / 10) * 10;
    layout.widgets.push(w);
    stage.rebuild(w.id);
    stage.update(values);
    commit();
    selectedId = null;
    select(w.id);
  }

  function duplicate() {
    const w = selected();
    if (!w) return;
    const c = JSON.parse(JSON.stringify(w));
    c.id = PCM.newId();
    c.x = clamp(w.x + 30, 0, layout.canvas.w - w.w);
    c.y = clamp(w.y + 30, 0, layout.canvas.h - w.h);
    layout.widgets.push(c);
    stage.rebuild(c.id);
    stage.update(values);
    commit();
    select(c.id);
  }

  function remove() {
    const w = selected();
    if (!w) return;
    layout.widgets = layout.widgets.filter((x) => x !== w);
    stage.layout.widgets = layout.widgets;
    stage.rebuild(w.id);
    selectedId = null;
    drawSelection();
    commit();
    renderWidgetTab();
  }

  function reorder(toFront) {
    const w = selected();
    if (!w) return;
    layout.widgets = layout.widgets.filter((x) => x !== w);
    if (toFront) layout.widgets.push(w); else layout.widgets.unshift(w);
    setLayout(layout, true);
    drawSelection();
    commit();
  }

  // ---------------------------------------------------------------------------------
  // form helpers
  // ---------------------------------------------------------------------------------

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') e.className = attrs[k];
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
      else if (k in e && k !== 'list') e[k] = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    kids.flat().forEach((c) => c != null && e.append(c.nodeType ? c : String(c)));
    return e;
  }
  const field = (label, ...input) => h('div', { class: 'field' }, h('label', null, label), h('div', null, ...input));

  function textIn(obj, key, onChange, placeholder) {
    return h('input', { type: 'text', value: obj[key] ?? '', placeholder: placeholder || '', oninput: (e) => onChange(e.target.value) });
  }

  function numIn(obj, key, onChange, opt) {
    opt = opt || {};
    return h('input', {
      type: 'number', value: obj[key] ?? '', placeholder: opt.placeholder || '', step: opt.step || 'any',
      oninput: (e) => onChange(e.target.value === '' ? '' : +e.target.value),
    });
  }

  function checkIn(checked, onChange, text) {
    const c = h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onChange(e.target.checked) });
    return h('label', { class: 'chk' }, c, text || '');
  }

  function selectIn(value, options, onChange) {
    const s = h('select', { onchange: (e) => onChange(e.target.value) });
    options.forEach(([v, t]) => s.append(h('option', { value: v, selected: String(v) === String(value ?? '') }, t)));
    return s;
  }

  function rangeIn(value, min, max, step, onChange, fmt) {
    fmt = fmt || ((v) => v);
    const out = h('span', null, fmt(value));
    const r = h('input', {
      type: 'range', min, max, step, value,
      oninput: (e) => { out.textContent = fmt(+e.target.value); onChange(+e.target.value); },
    });
    return h('div', { class: 'rangeval' }, r, out);
  }

  /** Colour picker with an "Auto" checkbox that removes the override. */
  function colorIn(value, onChange, fallback) {
    const pick = h('input', { type: 'color', value: value || fallback || '#ffffff', disabled: !value, oninput: (e) => onChange(e.target.value) });
    const auto = checkIn(!value, (on) => { pick.disabled = on; onChange(on ? '' : pick.value); }, 'Auto');
    auto.classList.add('auto');
    return h('div', { class: 'colorrow' }, pick, auto);
  }

  // ---------------------------------------------------------------------------------
  // "Box" tab
  // ---------------------------------------------------------------------------------

  const tabWidget = $('#tab-widget');
  let liveValueEl = null;

  function catalogUnit(id) { const c = catalog.find((x) => x.id === id); return c ? c.unit : ''; }
  function catalogLabel(id) { const c = catalog.find((x) => x.id === id); return c ? c.label : ''; }

  function sensorSelect(w, allowNone) {
    const s = h('select', {
      onchange: (e) => {
        const id = e.target.value;
        const oldUnit = catalogUnit(w.sensor), oldLabel = shortLabel(catalogLabel(w.sensor));
        const prev = w.sensor;
        setProp(w, 'sensor', id);
        // follow the sensor's unit and name unless the user typed their own
        if (!w.unit || w.unit === oldUnit || !prev) setProp(w, 'unit', catalogUnit(id));
        if (!w.label || w.label === oldLabel) setProp(w, 'label', shortLabel(catalogLabel(id)));
        if (catalogUnit(id) === '%' && (w.type === 'gauge' || w.type === 'bar')) { w.min = 0; w.max = 100; }
        stage.rebuild(w.id);
        stage.update(values);
        renderWidgetTab();
      },
    });
    if (allowNone) s.append(h('option', { value: '' }, T('(none – show text only)')));
    const groups = new Map();
    catalog.forEach((c) => { if (!groups.has(c.group)) groups.set(c.group, []); groups.get(c.group).push(c); });
    if (w.sensor && !catalog.some((c) => c.id === w.sensor)) {
      s.append(h('option', { value: w.sensor, selected: true }, T('{0} (missing right now)', w.sensor)));
    }
    groups.forEach((list, g) => {
      const og = h('optgroup', { label: g });
      list.forEach((c) => {
        const v = values[c.id];
        const vt = v === null || v === undefined ? '' : ' — ' + (typeof v === 'number' ? PCM.format({ unit: c.unit }, v) + ' ' + c.unit : v);
        og.append(h('option', { value: c.id, selected: c.id === w.sensor }, c.label + vt));
      });
      s.append(og);
    });
    if (!catalog.length) s.append(h('option', { value: w.sensor || '' }, T('Loading sensors…')));
    return s;
  }

  const shortLabel = (l) => (l || '').replace(/\s*\(.*\)$/, '');

  function renderWidgetList() {
    if (currentTab !== 'widget' || selectedId) return;
    const list = tabWidget.querySelector('.list');
    if (!list) return;
    list.querySelectorAll('button').forEach((b) => {
      const w = find(b.dataset.id);
      const v = w && values[w.sensor];
      b.querySelector('.v').textContent = w && w.sensor ? PCM.format(w, v) + (typeof v === 'number' && w.unit ? ' ' + w.unit : '') : '';
    });
  }

  function updateLiveValue() {
    const w = selected();
    if (!w || !liveValueEl) return;
    const v = values[w.sensor];
    liveValueEl.textContent = w.sensor ? T('Right now: ') + PCM.format(w, v) + (typeof v === 'number' && w.unit ? ' ' + w.unit : '') : '';
  }

  function renderWidgetTab() {
    if (currentTab !== 'widget') return;
    tabWidget.innerHTML = '';
    liveValueEl = null;
    const w = selected();
    if (!w) {
      tabWidget.append(
        h('div', { class: 'empty' }, T('Click a box to change it,'), h('br'), T('or add a new one.')),
        h('h3', null, T('Add')),
        h('div', { class: 'row-btns' }, Object.keys(PCM.TYPES).map((t) => h('button', { class: 'btn small', onclick: () => addWidget(t) }, T(PCM.TYPES[t])))),
        h('h3', null, T('Boxes ({0})', layout.widgets.length)),
        h('div', { class: 'list' }, layout.widgets.slice().reverse().map((x) =>
          h('button', { 'data-id': x.id, onclick: () => select(x.id) },
            h('span', { class: 't' }, T(PCM.TYPES[x.type] || x.type)),
            h('span', null, x.label || x.text || (x.type === 'clock' ? T('Clock') : '–')),
            h('span', { class: 'v' }, '')))),
      );
      renderWidgetList();
      return;
    }

    const set = (key) => (v) => setProp(w, key, v);
    const posInput = (key) => h('label', null, { x: 'X', y: 'Y', w: T('Width'), h: T('Height') }[key],
      h('input', { type: 'number', value: w[key], step: 1, onchange: (e) => {
        const v = Math.round(+e.target.value || 0);
        if (key === 'w') w.w = clamp(v, 30, layout.canvas.w);
        else if (key === 'h') w.h = clamp(v, 30, layout.canvas.h);
        else if (key === 'x') w.x = clamp(v, 0, layout.canvas.w - w.w);
        else w.y = clamp(v, 0, layout.canvas.h - w.h);
        stage.rebuild(w.id); stage.update(values); drawSelection(); commit();
      } }));

    tabWidget.append(
      h('h3', null, T('Box')),
      field(T('Type'), selectIn(w.type, Object.entries(PCM.TYPES).map(([k, n]) => [k, T(n)]), (t) => {
        w.type = t;
        if ((t === 'gauge' || t === 'bar') && !('max' in w) && w.unit === '%') { w.min = 0; w.max = 100; }
        stage.rebuild(w.id); stage.update(values); commit(); renderWidgetTab();
      })),
    );

    if (w.type !== 'clock') {
      tabWidget.append(field(T('Shows'), sensorSelect(w, w.type === 'text')));
      liveValueEl = h('div', { class: 'note' });
      tabWidget.append(liveValueEl);
      updateLiveValue();
    }
    if (w.type === 'text') {
      tabWidget.append(h('div', { class: 'field stack' }, h('label', null, w.sensor ? T('Text when there is no value') : 'Text'),
        h('textarea', { value: w.text || '', oninput: (e) => setProp(w, 'text', e.target.value) })));
    }
    if (w.type !== 'clock') {
      tabWidget.append(field(T('Label'), textIn(w, 'label', set('label'), T('No label'))));
    }
    if (w.type !== 'clock' && (w.type !== 'text' || w.sensor)) {
      tabWidget.append(
        field(T('Unit'), textIn(w, 'unit', set('unit'))),
        field(T('Decimals'), selectIn(w.decimals ?? '', [['', 'Auto'], [0, '0'], [1, '1'], [2, '2'], [3, '3']], (v) => setProp(w, 'decimals', v === '' ? '' : +v))),
      );
    }

    // type specific
    if (w.type === 'metric') {
      tabWidget.append(field('', checkIn(w.showBar, (v) => { setProp(w, 'showBar', v); renderWidgetTab(); }, T('Show a bar under the value'))));
    }
    if (w.type === 'gauge' || w.type === 'bar' || (w.type === 'metric' && w.showBar) || w.type === 'graph') {
      const auto = w.type === 'graph' ? 'Auto' : '';
      tabWidget.append(field(w.type === 'graph' ? T('Scale min / max') : 'Min / max',
        h('div', { class: 'grid2' }, numIn(w, 'min', set('min'), { placeholder: auto || '0' }), numIn(w, 'max', set('max'), { placeholder: auto || (w.unit === '%' ? '100' : 'Auto') }))));
    }
    if (w.type === 'gauge') {
      tabWidget.append(field(T('Thickness'), rangeIn(w.thickness || 9, 2, 20, 1, set('thickness'))));
    }
    if (w.type === 'graph') {
      tabWidget.append(field(T('Time window'), selectIn(w.points || 60, [[30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min'], [600, '10 min']], (v) => setProp(w, 'points', +v))));
    }
    if (w.type === 'metric' || w.type === 'text' || w.type === 'clock') {
      tabWidget.append(field(T('Alignment'), selectIn(w.align || (w.type === 'clock' ? 'center' : 'left'), [['left', T('Left')], ['center', T('Centre')], ['right', T('Right')]], set('align'))));
    }
    if (w.type === 'text') {
      tabWidget.append(field('', checkIn(w.bold !== false, (v) => setProp(w, 'bold', v ? '' : false), T('Bold'))));
    }
    if (w.type === 'clock') {
      tabWidget.append(
        field('', checkIn(w.seconds, set('seconds'), T('Show seconds'))),
        field('', checkIn(w.date, set('date'), T('Show date'))),
      );
    }

    // thresholds
    if (w.type !== 'clock' && w.type !== 'text') {
      tabWidget.append(
        h('h3', null, T('Colour by value')),
        field(T('Warning at'), numIn(w, 'warn', set('warn'), { placeholder: T('Off') })),
        field(T('Critical at'), numIn(w, 'hot', set('hot'), { placeholder: T('Off') })),
        field('', checkIn(w.invert, set('invert'), T('Low is bad (e.g. FPS)'))),
      );
    }

    // look
    tabWidget.append(
      h('h3', null, T('Appearance')),
      field(T('Text size'), rangeIn(w.fontScale || 1, 0.4, 2.5, 0.05, set('fontScale'), (v) => Math.round(v * 100) + '%')),
      field('', checkIn(w.panel !== false, (v) => setProp(w, 'panel', v ? true : false), T('Panel background'))),
    );
    if (w.type !== 'clock' && w.type !== 'text') {
      tabWidget.append(field(T('Label/bar'), colorIn(w.accent, set('accent'), layout.theme.accent)));
    }
    tabWidget.append(field(w.type === 'text' || w.type === 'clock' ? T('Text colour') : T('Value colour'), colorIn(w.color, set('color'), layout.theme.text)));

    tabWidget.append(
      h('h3', null, T('Position and size')),
      h('div', { class: 'grid4' }, posInput('x'), posInput('y'), posInput('w'), posInput('h')),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn small', onclick: duplicate }, T('Duplicate')),
        h('button', { class: 'btn small', onclick: () => reorder(true) }, T('To front')),
        h('button', { class: 'btn small', onclick: () => reorder(false) }, T('To back')),
        h('button', { class: 'btn small danger', onclick: remove }, T('Delete'))),
    );
  }

  // ---------------------------------------------------------------------------------
  // "Theme" tab
  // ---------------------------------------------------------------------------------

  const COLOR_KEYS = [['bg', T('Background')], ['panel', T('Panels')], ['text', 'Text'], ['dim', T('Dimmed text')], ['accent', 'Accent'], ['good', T('Good')], ['warn', T('Warning')], ['hot', T('Critical')]];
  const THEME_KEYS = ['bg', 'panel', 'text', 'dim', 'accent', 'good', 'warn', 'hot', 'font', 'radius', 'panelOpacity', 'border', 'glow'];
  const BG_KEYS = Object.keys(PCM.BG_DEFAULTS);
  // Images that belong to a theme, built-in or the user's own. The other one is /api/background, the image chosen below the themes.
  const isThemeImage = (url) => /^\/(backgrounds|api\/images)\//.test(url || '');
  let ownName = ''; // the form for saving a theme

  function setTheme(key, value, rerender) {
    layout.theme[key] = value;
    layout.theme.preset = '';
    stage.applyTheme();
    stage.layout.widgets.forEach((w) => stage.rebuild(w.id));
    stage.update(values);
    commitSoon();
    if (rerender) renderThemeTab();
  }

  function applyPreset(theme, presetKey) {
    const t = layout.theme;
    THEME_KEYS.forEach((k) => { if (k in theme) t[k] = theme[k]; });
    // A theme with a picture sets the user's own image aside; a theme without one brings it back.
    if (theme.bgImage) {
      if (!isThemeImage(t.bgImage)) t.ownBg = Object.fromEntries(BG_KEYS.map((k) => [k, t[k]]));
      BG_KEYS.forEach((k) => { t[k] = theme[k]; });
    } else if (isThemeImage(t.bgImage)) {
      Object.assign(t, PCM.BG_DEFAULTS, t.ownBg);
    }
    t.preset = presetKey;
    setLayout(layout, true);
    commit();
    renderThemeTab();
  }

  async function saveOwnTheme() {
    const t = layout.theme, name = ownName.trim() || T('My theme');
    try {
      if (t.bgImage && !isThemeImage(t.bgImage)) {
        const r = await api('/api/images', { method: 'POST' });
        t.ownBg = Object.fromEntries(BG_KEYS.map((k) => [k, t[k]]));
        t.bgImage = r.url;
      }
    } catch (e) {
      alert(T('Could not save: {0}', e.message));
      return;
    }
    const theme = {};
    THEME_KEYS.concat(t.bgImage ? BG_KEYS : []).forEach((k) => (theme[k] = t[k]));
    layout.customThemes = layout.customThemes.filter((x) => x.name !== name);
    layout.customThemes.push({ name, theme });
    t.preset = 'custom:' + name;
    stage.applyTheme();
    commit();
    renderThemeTab();
  }

  function themeCard(name, t, active, onClick, onDelete) {
    const card = h('div', { class: 'tcard' + (active ? ' active' : ''), onclick: onClick },
      h('span', { class: 'nm' }, name),
      h('div', { class: 'sw' }, ['panel', 'accent', 'good', 'warn', 'hot'].map((k) => {
        const i = h('i'); i.style.background = t[k]; return i;
      })));
    card.style.background = t.bgImage ? `linear-gradient(${t.bg}99, ${t.bg}33), url("${t.bgImage}") center / cover` : t.bg;
    card.style.color = t.text;
    if (onDelete) card.append(h('button', { class: 'x', title: T('Delete theme'), onclick: (e) => { e.stopPropagation(); onDelete(); } }, '×'));
    return card;
  }

  function renderThemeTab() {
    const tab = $('#tab-theme');
    if (currentTab !== 'theme') return;
    tab.innerHTML = '';
    const t = layout.theme;

    const cards = h('div', { class: 'themes' });
    Object.entries(PCM.THEMES).forEach(([k, th]) => cards.append(themeCard(T(th.name), th, t.preset === k, () => applyPreset(th, k))));
    layout.customThemes.forEach((ct, i) => cards.append(themeCard(ct.name, ct.theme, t.preset === 'custom:' + ct.name,
      () => { ownName = ct.name; applyPreset(ct.theme, 'custom:' + ct.name); },
      () => { if (confirm(T('Delete the theme "{0}"?', ct.name))) { layout.customThemes.splice(i, 1); commit(); renderThemeTab(); } })));

    tab.append(
      h('h3', null, T('Built-in themes')), cards,
      h('h3', null, T('Save as my own theme')),
      field(T('Name'), h('input', { type: 'text', value: ownName, placeholder: T('My theme'), oninput: (e) => { ownName = e.target.value; } })),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn small', onclick: saveOwnTheme }, T('Save theme'))),
      h('div', { class: 'note' }, T('Colours, style and background image are saved in the theme. The same name replaces the old one.')),
      h('h3', null, T('Colours')),
      ...COLOR_KEYS.map(([k, label]) => field(label, h('input', { type: 'color', value: t[k], oninput: (e) => setTheme(k, e.target.value) }))),
      h('h3', null, T('Style')),
      field(T('Font'), selectIn(t.font, Object.entries(PCM.FONTS).map(([k, f]) => [k, T(f.name)]), (v) => setTheme('font', v))),
      field(T('Corner radius'), rangeIn(+t.radius || 0, 0, 48, 1, (v) => setTheme('radius', v), (v) => v + ' px')),
      field(T('Panel opacity'), rangeIn(+t.panelOpacity, 0, 1, 0.05, (v) => setTheme('panelOpacity', v), (v) => Math.round(v * 100) + '%')),
      field('', checkIn(t.border, (v) => setTheme('border', v), T('Border'))),
      field('', checkIn(t.glow, (v) => setTheme('glow', v), T('Glow'))),
    );

    const thumb = h('div', { class: 'bgthumb' }, t.bgImage ? '' : T('No background image'));
    if (t.bgImage) thumb.style.backgroundImage = `url("${t.bgImage}")`;
    tab.append(
      h('h3', null, T('Background image')), thumb,
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn small', onclick: () => $('#bgFile').click() }, t.bgImage ? T('Change image…') : T('Choose image…')),
        t.bgImage ? h('button', {
          class: 'btn small danger', onclick: async () => {
            if (!isThemeImage(t.bgImage)) try { await api('/api/background', { method: 'DELETE' }); } catch (e) { /* ignore */ }
            setTheme('bgImage', null, true);
          },
        }, T('Delete')) : null),
    );
    if (t.bgImage) {
      tab.append(
        field(T('Fit'), selectIn(t.bgFit, [['cover', T('Fill')], ['contain', T('Fit inside')], ['stretch', T('Stretch')], ['center', T('Center')]], (v) => setTheme('bgFit', v))),
        field(T('Darken'), rangeIn(+t.bgDim || 0, 0, 0.9, 0.05, (v) => setTheme('bgDim', v), (v) => Math.round(v * 100) + '%')),
        field(T('Blur'), rangeIn(+t.bgBlur || 0, 0, 30, 1, (v) => setTheme('bgBlur', v), (v) => v + ' px')),
        h('div', { class: 'note' }, T('Tip: lower the panel opacity under Style to let the image show through the boxes.')),
      );
    }
  }

  $('#bgFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = await api('/api/background', { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
      layout.theme.preset = '';
      layout.theme.bgImage = r.url;
      stage.applyTheme();
      commit();
      renderThemeTab();
    } catch (err) {
      alert(T('Could not upload the image: {0}', err.message));
    }
  });

  // ---------------------------------------------------------------------------------
  // "Phone" tab: which screen the layout is made for
  // ---------------------------------------------------------------------------------

  let models = [];        // built-in list (devices.json), portrait sizes
  let mine = [];          // own sizes and phones that have been connected
  let fitMode = 'auto';
  let modelQuery = '', modelBrand = '';
  let connectedBox = null, connectedKey = '';
  let hintDismissed = '';

  const FIT_MODES = [['auto', T('Automatic')], ['scale', T('Scale the boxes')], ['reflow', T('Rearrange the boxes')], ['keep', T('Keep the box sizes')]];
  const isPortrait = () => layout.canvas.h > layout.canvas.w;
  const sizeText = (d) => `${Math.max(d.w, d.h)}×${Math.min(d.w, d.h)}`;
  const sameScreen = (d) => sizeText(d) === sizeText(layout.canvas);

  async function loadDevices() {
    try { models = (await api('devices.json')).devices; } catch (e) { models = []; }
    try { mine = await api('/api/devices'); } catch (e) { mine = []; }
  }

  function resizeCanvas(W, H, mode, deviceName) {
    W = clamp(Math.round(W) || 0, 200, 8000);
    H = clamp(Math.round(H) || 0, 200, 8000);
    const old = layout.canvas;
    if (mode === 'auto') mode = (W > H) === (old.w > old.h) ? 'scale' : 'reflow';
    if (mode === 'scale') {
      const sx = W / old.w, sy = H / old.h;
      layout.widgets.forEach((w) => {
        w.x = Math.round(w.x * sx); w.y = Math.round(w.y * sy);
        w.w = Math.round(w.w * sx); w.h = Math.round(w.h * sy);
      });
    } else if (mode === 'reflow') {
      reflow(W, H);
    }
    layout.canvas = { w: W, h: H };
    if (deviceName) layout.device = deviceName; else delete layout.device;
    layout.widgets.forEach((w) => {
      w.w = Math.min(w.w, W); w.h = Math.min(w.h, H);
      w.x = clamp(w.x, 0, W - w.w); w.y = clamp(w.y, 0, H - w.h);
    });
    setLayout(layout, true);
    stage.update(values);
    commit();
    updateHint();
  }

  /** Packs the boxes in reading order into full-width rows, as large as fits. For landscape <-> portrait. */
  function reflow(W, H) {
    // Boxes whose tops nearly line up count as one row, read from left to right.
    const byY = layout.widgets.slice().sort((a, b) => a.y - b.y);
    const tol = layout.canvas.h * 0.03, items = [];
    while (byY.length) {
      const n = byY.filter((w) => w.y <= byY[0].y + tol).length;
      items.push(...byY.splice(0, n).sort((a, b) => a.x - b.x));
    }
    if (!items.length) return;
    const g = Math.round(Math.min(W, H) * 0.0185), iw = W - 2 * g, ih = H - 2 * g;
    const rowsAt = (k) => {
      const rows = [];
      let row = null;
      items.forEach((w) => {
        const ww = Math.min(w.w * k, iw);
        if (!row || row.width + g + ww > iw) rows.push(row = { list: [], width: -g, h: 0 });
        row.list.push({ w, ww });
        row.width += g + ww;
        row.h = Math.max(row.h, w.h * k);
      });
      return rows;
    };
    const total = (rows) => rows.reduce((sum, r) => sum + r.h, 0);
    let k = Math.max(W, H) / Math.min(...items.map((w) => Math.min(w.w, w.h)));
    let rows = rowsAt(k);
    while (total(rows) + g * (rows.length - 1) > ih && k > 0.01) { k *= 0.98; rows = rowsAt(k); }
    const sy = (ih - g * (rows.length - 1)) / total(rows);
    let y = g;
    rows.forEach((r) => {
      const gaps = g * (r.list.length - 1);
      const sx = (iw - gaps) / (r.width - gaps);
      let x = g;
      r.list.forEach(({ w, ww }) => {
        w.x = Math.round(x); w.y = Math.round(y);
        w.w = Math.round(ww * sx); w.h = Math.round(r.h * sy);
        x += ww * sx + g;
      });
      y += r.h * sy + g;
    });
  }

  function useDevice(d, portrait) {
    const long = Math.max(d.w, d.h), short = Math.min(d.w, d.h);
    if (portrait === undefined) portrait = isPortrait();
    resizeCanvas(portrait ? short : long, portrait ? long : short, fitMode, d.name);
  }

  const connected = () => {
    const d = status && status.display;
    return d && d.app && d.secondsAgo < 60 ? { name: d.name || T('The phone'), w: d.w, h: d.h } : null;
  };

  /** Offers to adapt the layout when the connected phone has another screen. */
  function updateHint() {
    const box = $('#phoneHint'), d = connected();
    const key = d ? sizeText(d) + '/' + sizeText(layout.canvas) : '';
    $('#canvasWrap').classList.toggle('hinted', !!d && !sameScreen(d) && key !== hintDismissed);
    if (!d || sameScreen(d) || key === hintDismissed) { box.hidden = true; box.dataset.key = ''; return; }
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = '';
    box.append(
      h('span', null, T('{0} has {1} to show on, but the layout is made for {2}.', d.name, sizeText(d), sizeText(layout.canvas))),
      h('button', { class: 'btn small primary', onclick: () => useDevice(d) }, T('Adapt the layout')),
      h('button', { class: 'btn small', onclick: () => { hintDismissed = key; updateHint(); } }, T('Not now')));
    box.hidden = false;
  }

  function renderConnected() {
    if (!connectedBox) return;
    const d = connected();
    const key = d ? d.name + sizeText(d) + sameScreen(d) : '-';
    if (key === connectedKey) return;
    connectedKey = key;
    connectedBox.innerHTML = '';
    if (!d) {
      connectedBox.append(h('div', { class: 'note' }, T('No phone is connected. You can choose a model below in the meantime.')));
      return;
    }
    connectedBox.append(h('div', { class: 'phonecard' },
      h('div', null, h('b', null, d.name), h('small', null, T('{0} usable pixels', sizeText(d)))),
      sameScreen(d) ? h('span', { class: 'okmark' }, T('✓ Fits')) : h('button', { class: 'btn small primary', onclick: () => useDevice(d) }, T('Use'))));
  }

  function modelRow(d, onDelete) {
    const active = layout.device === d.name && sameScreen(d);
    const row = h('div', { class: 'model' + (active ? ' active' : '') },
      h('button', { class: 'pick', onclick: () => useDevice(d) },
        h('span', null, d.name), h('small', null, (d.year ? d.year + ' · ' : '') + sizeText(d))));
    if (onDelete) row.append(h('button', { class: 'x', title: T('Delete'), onclick: onDelete }, '×'));
    return row;
  }

  function renderModelList(box) {
    const words = modelQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = models.filter((d) => (!modelBrand || d.brand === modelBrand)
      && words.every((x) => (d.name + ' ' + (d.year || '') + ' ' + sizeText(d)).toLowerCase().includes(x)));
    // "pixel 9 pro" puts the Pixel 9 Pro before other phones that merely contain those words.
    const phrase = ' ' + words.join(' ') + ' ';
    if (words.length) hits.sort((a, b) => (' ' + b.name.toLowerCase() + ' ').includes(phrase) - (' ' + a.name.toLowerCase() + ' ').includes(phrase));
    const MAX = 80;
    box.innerHTML = '';
    hits.slice(0, MAX).forEach((d) => box.append(modelRow(d)));
    if (!hits.length) box.append(h('div', { class: 'note' }, T('No model found. Connect the phone or type in its size below.')));
    if (hits.length > MAX) box.append(h('div', { class: 'note' }, T('… and {0} more. Search to find yours.', hits.length - MAX)));
  }

  function renderPhoneTab() {
    connectedBox = null;
    if (currentTab !== 'phone') return;
    const tab = $('#tab-phone');
    const oldList = tab.querySelector('.models'), scroll = oldList ? oldList.scrollTop : 0;
    tab.innerHTML = '';

    connectedBox = h('div');
    connectedKey = '';
    const list = h('div', { class: 'models' });
    const brands = [...new Set(models.map((d) => d.brand))].sort((a, b) => a.localeCompare(b));
    const turn = (portrait) => {
      if (portrait === isPortrait()) return;
      useDevice({ name: layout.device, w: layout.canvas.w, h: layout.canvas.h }, portrait);
    };

    const own = { name: '', w: layout.canvas.w, h: layout.canvas.h };
    const ownIn = (key, type, placeholder) => h('input', { type, value: own[key], placeholder: placeholder || '', oninput: (e) => (own[key] = type === 'number' ? +e.target.value : e.target.value) });

    tab.append(
      h('h3', null, T('The layout is made for')),
      h('div', { class: 'phonecard' }, h('div', null, h('b', null, layout.device || T('Custom size')), h('small', null, T('{0} pixels', `${layout.canvas.w}×${layout.canvas.h}`)))),
      h('div', { class: 'seg' },
        h('button', { class: isPortrait() ? '' : 'active', onclick: () => turn(false) }, T('Landscape')),
        h('button', { class: isPortrait() ? 'active' : '', onclick: () => turn(true) }, T('Portrait'))),
      field(T('On screen change'), selectIn(fitMode, FIT_MODES, (v) => (fitMode = v))),
      h('div', { class: 'note' }, T('Automatic scales the boxes, and rearranges them when you switch between landscape and portrait. Ctrl+Z undoes it.')),
      h('h3', null, T('Connected phone')), connectedBox,
    );
    if (mine.length) {
      tab.append(h('h3', null, T('My phones')), h('div', null, mine.map((d) => modelRow(d, async () => {
        try { mine = await api('/api/devices?name=' + encodeURIComponent(d.name), { method: 'DELETE' }); } catch (e) { alert(e.message); }
        renderPhoneTab();
      }))));
    }
    tab.append(
      h('h3', null, T('Choose a model ({0})', models.length)),
      h('div', { class: 'modelsearch' },
        h('input', { type: 'text', value: modelQuery, placeholder: T('Search, e.g. galaxy s24'), oninput: (e) => { modelQuery = e.target.value; renderModelList(list); } }),
        selectIn(modelBrand, [['', T('All brands')], ...brands.map((b) => [b, b])], (v) => { modelBrand = v; renderModelList(list); })),
      list,
      h('div', { class: 'note' }, T('The list has each screen\'s full resolution. The strip next to the camera is not used, so the area can be slightly smaller. The exact area is read when the phone is connected.')),
      h('h3', null, T('Custom size')),
      field(T('Name'), ownIn('name', 'text', T('My phone'))),
      field(T('Width × height'), h('div', { class: 'grid2' }, ownIn('w', 'number'), ownIn('h', 'number'))),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn small', onclick: () => resizeCanvas(own.w, own.h, fitMode, own.name.trim()) }, T('Use')),
        h('button', { class: 'btn small', onclick: async () => {
          try {
            mine = await api('/api/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(own) });
            renderPhoneTab();
          } catch (e) { alert(T('Could not save: {0}', e.message)); }
        } }, T('Save to My phones'))),
    );
    renderConnected();
    renderModelList(list);
    list.scrollTop = scroll;
  }

  // ---------------------------------------------------------------------------------
  // "Settings" tab
  // ---------------------------------------------------------------------------------

  let statusBox = null;

  function renderSettingsTab() {
    const tab = $('#tab-settings');
    if (currentTab !== 'settings') return;
    tab.innerHTML = '';
    const s = layout.settings;

    tab.append(
      h('h3', null, T('Language')),
      field(T('Language'), selectIn(PCM_LANG.setting, [['auto', T('Same as Windows')], ['en', 'English'], ['sv', 'Svenska']], async (v) => {
        try {
          await api('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: v }) });
          location.reload();
        } catch (e) { alert(T('Could not save: {0}', e.message)); }
      })),

      h('h3', null, T('Grid')),
      field(T('Step'), selectIn(s.grid, [[5, '5 px'], [10, '10 px'], [20, '20 px'], [40, '40 px']], (v) => { s.grid = +v; stage.applyTheme(); commit(); })),
      field('', checkIn(s.showGrid, (v) => { s.showGrid = v; $('#gridChk').checked = v; stage.setGrid(v); commit(); }, T('Show the grid in the editor'))),

      h('h3', null, 'FPS'),
      field(T('AVG and 1% low over'), selectIn(s.fpsWindow, [[10, T('10 seconds')], [30, T('30 seconds')], [60, T('1 minute')], [120, T('2 minutes')], [300, T('5 minutes')], [0, T('The whole session')]], (v) => { s.fpsWindow = +v; commit(); })),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn small', onclick: () => api('/api/fps/reset', { method: 'POST' }) }, T('Reset FPS statistics now'))),
      h('div', { class: 'note' }, T('FPS comes from RivaTuner Statistics Server (RTSS), which must be running while you play. 1% low = FPS at the 99th percentile of frame times. The time window takes effect when you save.')),

      h('h3', null, 'Layout'),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn small', onclick: exportLayout }, T('Export…')),
        h('button', { class: 'btn small', onclick: () => $('#importFile').click() }, T('Import…')),
        h('button', {
          class: 'btn small danger', onclick: () => {
            if (!confirm(T('Replace the layout with the default one? (Ctrl+Z undoes it.)'))) return;
            const d2 = PCM.defaultLayout();
            d2.customThemes = layout.customThemes;
            d2.version = layout.version;
            setLayout(d2);
            commit();
          },
        }, T('Reset to default'))),

      h('h3', null, 'Status'),
    );
    statusBox = h('div', { class: 'note' });
    tab.append(statusBox);
    renderSettingsStatus();
  }

  function renderSettingsStatus() {
    if (!statusBox) return;
    const st = status;
    if (!st) { statusBox.textContent = T('Studio is not responding.'); return; }
    const d = st.display;
    statusBox.innerHTML = '';
    statusBox.append(
      h('div', null, st.direct ? T('Sensors: read directly') : 'LibreHardwareMonitor: ' + (st.lhm ? T('connected') : T('no answer on port 8085'))),
      h('div', null, 'RTSS: ' + (st.rtss ? (st.rtssApp ? T('{0} ({1} frames in the window)', st.rtssApp, st.fpsSamples) : T('running, no game')) : T('not running'))),
      h('div', null, T('Phone') + ': ' + (d ? T('{0}, seen {1} s ago', `${d.w}×${d.h}`, d.secondsAgo) : T('not seen yet'))),
      h('div', null, T('Saved version: {0}', st.layoutVersion)),
      h('div', null, T('Data folder: {0}', st.dataDir)),
    );
  }

  function exportLayout() {
    const blob = new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'pcmonitor-layout.json' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const l = JSON.parse(await file.text());
      if (!Array.isArray(l.widgets)) throw new Error(T('The file contains no layout'));
      l.version = layout.version;
      setLayout(l);
      commit();
    } catch (err) {
      alert(T('Could not import: {0}', err.message));
    }
  });

  // ---------------------------------------------------------------------------------
  // tabs, toolbar, keyboard
  // ---------------------------------------------------------------------------------

  let currentTab = 'widget';
  function showTab(name) {
    currentTab = name;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    ['widget', 'theme', 'phone', 'settings'].forEach((t) => ($('#tab-' + t).hidden = t !== name));
    statusBox = null;
    refreshAll();
  }
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  function refreshAll() {
    renderWidgetTab();
    renderThemeTab();
    renderPhoneTab();
    renderSettingsTab();
    drawSelection();
  }

  const addMenu = $('#addMenu');
  Object.entries(PCM.TYPES).forEach(([t, name]) => addMenu.append(
    h('button', { onclick: () => { addMenu.hidden = true; addWidget(t); } },
      h('span', { class: 'ico' }, TYPE_ICONS[t]), T(name), h('small', null, TYPE_HELP[t]))));
  $('#addBtn').addEventListener('click', (e) => { e.stopPropagation(); addMenu.hidden = !addMenu.hidden; });
  document.addEventListener('click', () => (addMenu.hidden = true));

  $('#dupBtn').addEventListener('click', duplicate);
  $('#delBtn').addEventListener('click', remove);
  $('#frontBtn').addEventListener('click', () => reorder(true));
  $('#backBtn').addEventListener('click', () => reorder(false));
  $('#undoBtn').addEventListener('click', undo);
  $('#redoBtn').addEventListener('click', redo);
  $('#saveBtn').addEventListener('click', save);
  $('#gridChk').addEventListener('change', (e) => {
    layout.settings.showGrid = e.target.checked;
    stage.setGrid(e.target.checked);
    commit();
    renderSettingsTab();
  });

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (typing) return;
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return; }
    if (e.key === 'Escape') { select(null); return; }
    const w = selected();
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (w && mv) {
      e.preventDefault();
      w.x = clamp(w.x + mv[0], 0, layout.canvas.w - w.w);
      w.y = clamp(w.y + mv[1], 0, layout.canvas.h - w.h);
      const el = stage.widgetEl(w.id);
      el.style.left = w.x + 'px';
      el.style.top = w.y + 'px';
      drawSelection();
      commitSoon();
    }
  });

  window.addEventListener('beforeunload', (e) => {
    commit();
    if (snapshot !== savedSnapshot) { e.preventDefault(); e.returnValue = ''; }
  });

  // ---------------------------------------------------------------------------------
  // start
  // ---------------------------------------------------------------------------------

  (async function init() {
    let saved = null;
    try { saved = await api('/api/layout'); } catch (e) { /* use default */ }
    setLayout(saved && Array.isArray(saved.widgets) ? saved : PCM.defaultLayout());
    snapshot = JSON.stringify(layout);
    savedSnapshot = saved ? snapshot : '';
    updateSaveState(saved ? null : T('● Default layout – not saved yet'), saved ? null : 'dirty');
    await Promise.all([loadDevices(), pollCatalog(), pollStatus(), pollData()]);
    refreshAll();
    setInterval(pollData, 1000);
    setInterval(pollCatalog, 5000);
    setInterval(pollStatus, 2000);
  })();
})();
