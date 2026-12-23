/* PC Monitor layout renderer – used by the editor (preview) and by the phone (display.html). */
(function (global) {
  'use strict';

  const FONTS = {
    condensed: { name: 'Narrow', css: '"sans-serif-condensed","Roboto Condensed","Bahnschrift SemiCondensed","Bahnschrift","Arial Narrow",sans-serif', w: 0.5 },
    standard: { name: 'Standard', css: 'Roboto,"Segoe UI",Arial,sans-serif', w: 0.58 },
    mono: { name: 'Mono', css: '"Roboto Mono","Cascadia Mono",Consolas,monospace', w: 0.62 },
    serif: { name: 'Serif', css: '"Noto Serif",Georgia,serif', w: 0.58 },
  };

  const THEMES = {
    midnight: { name: 'Midnight', bg: '#0b0d10', panel: '#15181d', text: '#e6edf3', dim: '#7d8590', accent: '#58a6ff', good: '#3fb950', warn: '#d29922', hot: '#f85149', font: 'condensed', radius: 14, panelOpacity: 1, border: false, glow: false },
    oled: { name: 'OLED black', bg: '#000000', panel: '#0b0b0b', text: '#ffffff', dim: '#6e6e6e', accent: '#ffffff', good: '#00e676', warn: '#ffab00', hot: '#ff1744', font: 'condensed', radius: 10, panelOpacity: 1, border: true, glow: false },
    neon: { name: 'Neon', bg: '#0d0221', panel: '#1a0b3d', text: '#f8f8ff', dim: '#8f7fbf', accent: '#ff2a6d', good: '#05d9e8', warn: '#f9c80e', hot: '#ff2a6d', font: 'condensed', radius: 6, panelOpacity: 0.85, border: true, glow: true },
    red: { name: 'Gaming red', bg: '#0a0a0a', panel: '#171113', text: '#f2f2f2', dim: '#8c7b7e', accent: '#e10600', good: '#e8e8e8', warn: '#ff9f1c', hot: '#ff2e2e', font: 'condensed', radius: 4, panelOpacity: 1, border: true, glow: false },
    ice: { name: 'Ice', bg: '#0b1622', panel: '#102233', text: '#e8f6ff', dim: '#7fa3bf', accent: '#4fd1ff', good: '#4fd1ff', warn: '#ffd166', hot: '#ff6b6b', font: 'standard', radius: 18, panelOpacity: 0.9, border: false, glow: false },
    matrix: { name: 'Terminal', bg: '#000800', panel: '#001a00', text: '#33ff66', dim: '#1f8f3f', accent: '#33ff66', good: '#33ff66', warn: '#ccff33', hot: '#ff3333', font: 'mono', radius: 2, panelOpacity: 1, border: true, glow: true },
    light: { name: 'Light', bg: '#e9edf2', panel: '#ffffff', text: '#1f2328', dim: '#656d76', accent: '#0969da', good: '#1a7f37', warn: '#9a6700', hot: '#cf222e', font: 'standard', radius: 16, panelOpacity: 1, border: false, glow: false },
    // Themes with a picture. Anime, FPS and RPG are drawn for this project.
    anime: { name: 'Anime', bg: '#120a3c', panel: '#150a2e', text: '#ffffff', dim: '#cdb8e0', accent: '#ff8fc0', good: '#00e676', warn: '#ffab00', hot: '#ff1744', font: 'condensed', radius: 10, panelOpacity: 0.66, border: true, glow: false, bgImage: '/backgrounds/anime.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
    fps: { name: 'FPS', bg: '#070b0d', panel: '#070b0d', text: '#ffffff', dim: '#b5b0a8', accent: '#ff9a3c', good: '#00e676', warn: '#ffab00', hot: '#ff1744', font: 'condensed', radius: 10, panelOpacity: 0.66, border: true, glow: false, bgImage: '/backgrounds/fps.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
    rpg: { name: 'RPG', bg: '#06101f', panel: '#06101f', text: '#ffffff', dim: '#a9c0cc', accent: '#7fe0f0', good: '#00e676', warn: '#ffab00', hot: '#ff1744', font: 'condensed', radius: 10, panelOpacity: 0.66, border: true, glow: false, bgImage: '/backgrounds/rpg.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
    pink: { name: 'Pink anime', bg: '#fff0f5', panel: '#ffffff', text: '#4a1236', dim: '#8a4a70', accent: '#c2186b', good: '#0b7a4b', warn: '#a85400', hot: '#c4122f', font: 'condensed', radius: 18, panelOpacity: 0.45, border: true, glow: false, bgImage: '/backgrounds/pink.jpg', bgFit: 'cover', bgDim: 0, bgBlur: 0 },
    soldier: { name: 'Soldier', bg: '#0c0d0b', panel: '#0a0b09', text: '#ffffff', dim: '#bdbaa9', accent: '#d3c48a', good: '#a4d65e', warn: '#ffb02e', hot: '#ff4a3a', font: 'condensed', radius: 6, panelOpacity: 0.5, border: true, glow: false, bgImage: '/backgrounds/soldier.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
    knight: { name: 'Knight', bg: '#0d1114', panel: '#0a0e12', text: '#ffffff', dim: '#b9c4cc', accent: '#b8d4e6', good: '#7fe0a8', warn: '#ffc04d', hot: '#ff5a5a', font: 'condensed', radius: 8, panelOpacity: 0.5, border: true, glow: false, bgImage: '/backgrounds/knight.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
    racing: { name: 'Racing', bg: '#0c0c0e', panel: '#0b0b0d', text: '#ffffff', dim: '#c4c4c8', accent: '#ff7575', good: '#ffffff', warn: '#ffb400', hot: '#ff3b3b', font: 'condensed', radius: 4, panelOpacity: 0.55, border: true, glow: false, bgImage: '/backgrounds/racing.jpg', bgFit: 'cover', bgDim: 0.1, bgBlur: 0 },
  };

  const BG_DEFAULTS = { bgImage: null, bgFit: 'cover', bgDim: 0.35, bgBlur: 0 };

  const TYPES = {
    metric: 'Value',
    gauge: 'Gauge',
    bar: 'Bar',
    graph: 'Graph',
    text: 'Text',
    clock: 'Clock',
  };

  const AUTO_DECIMALS = { '%': 0, '°C': 0, GHz: 2, MHz: 0, W: 0, GB: 1, MB: 0, FPS: 0, ms: 1, RPM: 0 };

  let seq = 0;
  const newId = () => 'w' + Date.now().toString(36) + (seq++).toString(36);

  // Language of the date and of the default layout's labels.
  const LANGS = {
    en: { locale: 'en-GB', clock: 'Clock', power: 'Power', noGame: 'No game' },
    sv: { locale: 'sv-SE', clock: 'Klock', power: 'Effekt', noGame: 'Inget spel' },
  };
  let lang = 'en';
  const setLang = (l) => { lang = l in LANGS ? l : 'en'; };

  function defaultLayout() {
    const L = LANGS[lang];
    const W = 2160, H = 1080, m = 24, g = 20;
    const col = Math.floor((W - 2 * m - 2 * g) / 3);
    const x = [m, m + col + g, m + 2 * (col + g)];
    const half = Math.floor((col - g) / 2);
    const w = [];
    const add = (o) => w.push(Object.assign({ id: newId(), panel: true, fontScale: 1 }, o));
    // FPS row
    add({ type: 'metric', sensor: 'fps.current', label: 'FPS', unit: '', x: m, y: m, w: 500, h: 300, warn: 60, hot: 30, invert: true, showBar: false });
    add({ type: 'metric', sensor: 'fps.avg', label: 'FPS AVG', unit: '', x: m + 520, y: m, w: 380, h: 300, showBar: false });
    add({ type: 'metric', sensor: 'fps.low1', label: '1% LOW', unit: '', x: m + 920, y: m, w: 380, h: 300, warn: 60, hot: 30, invert: true, showBar: false });
    add({ type: 'graph', sensor: 'fps.current', label: 'FPS', unit: '', x: m + 1320, y: m, w: W - 2 * m - 1320, h: 300, points: 120 });
    const y2 = m + 300 + g, gh = 400, sy = y2 + gh + g, sh = Math.floor((H - m - sy - g) / 2);
    const cols = [
      ['cpu.load', 'CPU', [['cpu.temp', 'Temp', '°C', 70, 85], ['cpu.clock', L.clock, 'GHz'], ['cpu.power', L.power, 'W'], ['ram.used', 'RAM', 'GB']]],
      ['gpu.load', 'GPU', [['gpu.temp', 'Temp', '°C', 70, 83], ['gpu.hotspot', 'Hotspot', '°C', 85, 100], ['gpu.power', L.power, 'W'], ['gpu.vram.used', 'VRAM', 'GB']]],
    ];
    cols.forEach(([sensor, label, small], c) => {
      add({ type: 'gauge', sensor, label, unit: '%', x: x[c], y: y2, w: col, h: gh, min: 0, max: 100, warn: 80, hot: 95 });
      small.forEach(([s, l, u, warn, hot], i) => add({
        type: 'metric', sensor: s, label: l, unit: u, x: x[c] + (i % 2) * (half + g), y: sy + Math.floor(i / 2) * (sh + g),
        w: half, h: sh, warn, hot, showBar: false,
      }));
    });
    add({ type: 'clock', label: '', x: x[2], y: y2, w: col, h: 200, seconds: false, date: true });
    add({ type: 'bar', sensor: 'ram.load', label: 'RAM', unit: '%', x: x[2], y: y2 + 220, w: col, h: 180, min: 0, max: 100, warn: 80, hot: 92 });
    add({ type: 'metric', sensor: 'fps.frametime', label: 'Frametime', unit: 'ms', x: x[2], y: sy, w: col, h: sh, showBar: false });
    add({ type: 'text', sensor: 'fps.app', label: '', text: L.noGame, x: x[2], y: sy + sh + g, w: col, h: sh, align: 'center', fontScale: 0.8 });
    return {
      version: 0,
      canvas: { w: W, h: H },
      theme: Object.assign({ preset: 'midnight' }, THEMES.midnight, BG_DEFAULTS),
      settings: { fpsWindow: 60, grid: 10, showGrid: true },
      customThemes: [],
      widgets: w,
    };
  }

  function normalize(l) {
    const d = defaultLayout();
    if (!l || typeof l !== 'object' || !Array.isArray(l.widgets)) return d;
    l.canvas = Object.assign({}, d.canvas, l.canvas);
    l.theme = Object.assign({}, THEMES.midnight, BG_DEFAULTS, l.theme);
    l.settings = Object.assign({}, d.settings, l.settings);
    l.customThemes = Array.isArray(l.customThemes) ? l.customThemes : [];
    l.widgets.forEach((w) => { if (!w.id) w.id = newId(); });
    return l;
  }

  // --- helpers -----------------------------------------------------------------------

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return [0, 0, 0];
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (hex, a) => `rgba(${hexToRgb(hex).join(',')},${a})`;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const has = (v) => v !== null && v !== undefined && v !== '';

  function el(tag, cls, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function decimalsFor(cfg, v) {
    if (has(cfg.decimals)) return +cfg.decimals;
    if (cfg.unit in AUTO_DECIMALS) return AUTO_DECIMALS[cfg.unit];
    return Math.abs(v) < 100 ? 1 : 0;
  }

  function format(cfg, v) {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'string') return v;
    if (typeof v !== 'number' || !isFinite(v)) return '–';
    return v.toFixed(decimalsFor(cfg, v));
  }

  /** Threshold colour, or null when the widget has no thresholds. */
  function levelColor(cfg, v) {
    if (num(v) === null || (!has(cfg.warn) && !has(cfg.hot))) return null;
    const warn = has(cfg.warn) ? +cfg.warn : null, hot = has(cfg.hot) ? +cfg.hot : null;
    if (cfg.invert) {
      if (hot !== null && v <= hot) return 'var(--hot)';
      if (warn !== null && v <= warn) return 'var(--warn)';
    } else {
      if (hot !== null && v >= hot) return 'var(--hot)';
      if (warn !== null && v >= warn) return 'var(--warn)';
    }
    return 'var(--good)';
  }

  // --- stage ---------------------------------------------------------------------------

  function createStage(host, opts) {
    opts = opts || {};
    const root = el('div', 'pcm-root', host);
    const stage = el('div', 'pcm-stage', root);
    const bg = el('div', 'pcm-bg', stage);
    const bgdim = el('div', 'pcm-bgdim', stage);
    const grid = el('div', 'pcm-grid', stage);
    const layer = el('div', 'pcm-layer', stage);
    let layout = defaultLayout();
    let values = {};
    let scale = 1;
    const widgets = new Map(); // id -> { cfg, el, parts, history }

    function fit() {
      const W = layout.canvas.w, H = layout.canvas.h;
      const rw = root.clientWidth, rh = root.clientHeight;
      if (!rw || !rh) return;
      const pad = opts.padding || 0;
      scale = Math.min((rw - 2 * pad) / W, (rh - 2 * pad) / H);
      const ox = (rw - W * scale) / 2, oy = (rh - H * scale) / 2;
      stage.style.transform = `translate(${ox}px,${oy}px) scale(${scale})`;
      if (opts.onFit) opts.onFit(scale, ox, oy);
    }
    if (global.ResizeObserver) new ResizeObserver(fit).observe(root);
    global.addEventListener('resize', fit);

    function applyTheme() {
      const t = layout.theme;
      const font = FONTS[t.font] || FONTS.condensed;
      const s = stage.style;
      s.width = layout.canvas.w + 'px';
      s.height = layout.canvas.h + 'px';
      s.setProperty('--bg', t.bg);
      root.style.setProperty('--bg', t.bg);
      s.setProperty('--panel-bg', rgba(t.panel, clamp(+t.panelOpacity, 0, 1)));
      s.setProperty('--text', t.text);
      s.setProperty('--dim', t.dim);
      s.setProperty('--accent', t.accent);
      s.setProperty('--good', t.good);
      s.setProperty('--warn', t.warn);
      s.setProperty('--hot', t.hot);
      s.setProperty('--track', rgba(t.text, 0.12));
      s.setProperty('--radius', (+t.radius || 0) + 'px');
      s.setProperty('--font', font.css);
      s.setProperty('--panel-border', t.border ? `2px solid ${rgba(t.accent, 0.35)}` : 'none');
      s.setProperty('--panel-shadow', t.glow ? `0 0 28px ${rgba(t.accent, 0.28)}, inset 0 0 18px ${rgba(t.accent, 0.08)}` : 'none');

      if (t.bgImage) {
        bg.style.backgroundImage = `url("${t.bgImage}")`;
        bg.style.backgroundSize = { cover: 'cover', contain: 'contain', stretch: '100% 100%', center: 'auto' }[t.bgFit] || 'cover';
        bg.style.filter = +t.bgBlur ? `blur(${+t.bgBlur}px)` : '';
        bg.style.inset = +t.bgBlur ? `-${2 * t.bgBlur}px` : '0';
        bgdim.style.background = `rgba(0,0,0,${clamp(+t.bgDim || 0, 0, 0.95)})`;
      } else {
        bg.style.backgroundImage = '';
        bgdim.style.background = '';
      }
      const gs = +layout.settings.grid || 10;
      grid.style.backgroundSize = `${gs * 5}px ${gs * 5}px`;
    }

    function setLayout(l) {
      layout = normalize(l);
      applyTheme();
      rebuildAll();
      fit();
    }

    function rebuildAll() {
      const keep = new Map(widgets);
      widgets.clear();
      layer.innerHTML = '';
      layout.widgets.forEach((cfg) => {
        const old = keep.get(cfg.id);
        build(cfg, old && old.cfg.sensor === cfg.sensor ? old.history : null);
      });
    }

    function rebuild(id) {
      const w = widgets.get(id);
      const cfg = layout.widgets.find((x) => x.id === id);
      if (!cfg) { if (w) { w.el.remove(); widgets.delete(id); } return; }
      const history = w && w.cfg.sensor === cfg.sensor ? w.history : null;
      const next = w ? w.el.nextSibling : null;
      if (w) w.el.remove();
      build(cfg, history, next);
    }

    function build(cfg, history, before) {
      const e = el('div', 'pcm-w pcm-t-' + cfg.type + (cfg.panel !== false ? ' panel' : ''));
      e.dataset.id = cfg.id;
      Object.assign(e.style, { left: cfg.x + 'px', top: cfg.y + 'px', width: cfg.w + 'px', height: cfg.h + 'px' });
      const pad = clamp(Math.min(cfg.w, cfg.h) * 0.08, 4, 40);
      e.style.padding = pad + 'px';
      const W = cfg.w - 2 * pad, H = cfg.h - 2 * pad;
      const fs = +cfg.fontScale || 1;
      const w = { cfg, el: e, parts: {}, history: history || [], W, H, fs };
      (BUILDERS[cfg.type] || BUILDERS.metric)(w);
      layer.insertBefore(e, before || null);
      widgets.set(cfg.id, w);
      render(w);
    }

    function update(v) {
      values = v || {};
      widgets.forEach((w) => {
        if (w.cfg.type === 'graph') {
          const x = num(values[w.cfg.sensor]);
          w.history.push(x);
          const max = clamp(+w.cfg.points || 60, 5, 1000);
          while (w.history.length > max) w.history.shift();
        }
        render(w);
      });
    }

    function render(w) {
      (RENDERERS[w.cfg.type] || RENDERERS.metric)(w, values[w.cfg.sensor], values);
    }

    // clocks tick on their own
    setInterval(() => widgets.forEach((w) => { if (w.cfg.type === 'clock') render(w); }), 1000);

    return {
      root, stage, layer,
      setLayout, rebuild, update, fit, applyTheme,
      get layout() { return layout; },
      get scale() { return scale; },
      widgetEl: (id) => widgets.get(id) && widgets.get(id).el,
      setGrid(show) { stage.classList.toggle('show-grid', !!show); },
    };
  }

  // --- widget builders: create DOM sized for the widget box -----------------------------

  function fontW() {
    return 0.55;
  }

  /** Sets the value font so `text` fits the available width. */
  function fitValue(w, part, text, unitText, maxPx) {
    const chars = Math.max(1, String(text).length + (unitText ? unitText.length * 0.45 + 0.3 : 0));
    let px = Math.max(8, Math.min(maxPx, w.W / (chars * fontW())));
    if (text === '–') px *= 0.5; // "no value yet" placeholder stays small
    part.style.fontSize = px + 'px';
  }

  const BUILDERS = {
    metric(w) {
      const { cfg, el: e, W, H, fs } = w;
      const showLabel = !!cfg.label;
      const showBar = !!cfg.showBar;
      const lblPx = showLabel ? clamp(H * 0.16, 10, 80) * (+cfg.labelScale || 1) : 0;
      const barH = showBar ? Math.max(4, H * 0.07) : 0;
      e.style.justifyContent = 'space-between';
      e.style.alignItems = { left: 'flex-start', center: 'center', right: 'flex-end' }[cfg.align || 'left'];
      if (showLabel) {
        const l = el('div', 'pcm-lbl', e);
        l.textContent = cfg.label;
        l.style.fontSize = lblPx + 'px';
        if (cfg.accent) l.style.color = cfg.accent;
        l.style.maxWidth = '100%';
      }
      const val = el('div', 'pcm-val', e);
      const n = el('span', 'pcm-num', val);
      const u = el('span', 'pcm-unit', val);
      w.parts = { val, n, u };
      w.maxPx = Math.max(10, (H - lblPx * 1.25 - barH * 2.2) * 0.92 * fs);
      if (showBar) {
        const b = el('div', 'pcm-bar', e);
        b.style.height = barH + 'px';
        b.style.width = '100%';
        w.parts.bar = el('i', null, b);
      }
    },

    bar(w) {
      const { cfg, el: e, H, fs } = w;
      e.style.justifyContent = 'center';
      e.style.gap = H * 0.12 + 'px';
      const row = el('div', 'pcm-row', e);
      const l = el('div', 'pcm-lbl', row);
      l.textContent = cfg.label || '';
      l.style.fontSize = clamp(H * 0.3, 10, 80) * fs + 'px';
      if (cfg.accent) l.style.color = cfg.accent;
      const val = el('div', 'pcm-val', row);
      val.style.fontSize = clamp(H * 0.34, 10, 90) * fs + 'px';
      const n = el('span', 'pcm-num', val);
      const u = el('span', 'pcm-unit', val);
      u.style.fontSize = '.6em';
      const b = el('div', 'pcm-bar', e);
      b.style.height = Math.max(4, H * 0.22) + 'px';
      w.parts = { n, u, bar: el('i', null, b) };
    },

    gauge(w) {
      const { cfg, el: e, W, H, fs } = w;
      const lblPx = cfg.label ? clamp(H * 0.11, 10, 70) * (+cfg.labelScale || 1) : 0;
      const g = el('div', 'pcm-gauge', e);
      const thick = clamp(+cfg.thickness || 9, 2, 20);
      const r = 50 - thick / 2 - 1;
      const a0 = (135 * Math.PI) / 180, a1 = (405 * Math.PI) / 180;
      const p = (a) => `${(50 + r * Math.cos(a)).toFixed(2)} ${(54 + r * Math.sin(a)).toFixed(2)}`;
      const d = `M ${p(a0)} A ${r} ${r} 0 1 1 ${p(a1)}`;
      g.innerHTML =
        `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">` +
        `<path d="${d}" fill="none" stroke="var(--track)" stroke-width="${thick}" stroke-linecap="round" pathLength="100"/>` +
        `<path class="v" d="${d}" fill="none" stroke="var(--accent)" stroke-width="${thick}" stroke-linecap="round" pathLength="100" stroke-dasharray="0.01 200"/>` +
        `</svg>`;
      const c = el('div', 'pcm-center', g);
      const size = Math.min(W, H - lblPx * 1.3);
      c.style.top = size * 0.08 + 'px';
      const val = el('div', 'pcm-val', c);
      const n = el('span', 'pcm-num', val);
      const u = el('span', 'pcm-unit', val);
      u.style.fontSize = '.45em';
      w.maxPx = size * 0.26 * fs;
      w.parts = { val, n, u, arc: g.querySelector('path.v') };
      if (cfg.label) {
        const l = el('div', 'pcm-lbl', e);
        l.textContent = cfg.label;
        l.style.fontSize = lblPx + 'px';
        l.style.textAlign = 'center';
        l.style.marginTop = -size * 0.1 + 'px';
        if (cfg.accent) l.style.color = cfg.accent;
      }
      w.gaugeW = size * 0.62;
    },

    graph(w) {
      const { cfg, el: e, W, H, fs } = w;
      const head = el('div', 'pcm-row', e);
      const hp = clamp(H * 0.15, 10, 70) * fs;
      const l = el('div', 'pcm-lbl', head);
      l.textContent = cfg.label || '';
      l.style.fontSize = hp + 'px';
      if (cfg.accent) l.style.color = cfg.accent;
      const val = el('div', 'pcm-val', head);
      val.style.fontSize = hp * 1.25 + 'px';
      const n = el('span', 'pcm-num', val);
      const u = el('span', 'pcm-unit', val);
      u.style.fontSize = '.6em';
      const g = el('div', 'pcm-graph', e);
      g.style.marginTop = H * 0.06 + 'px';
      const c = el('canvas', null, g);
      c.width = Math.max(10, Math.round(W));
      c.height = Math.max(10, Math.round(H - hp * 1.3 - H * 0.06));
      w.parts = { n, u, canvas: c };
    },

    text(w) {
      const { cfg, el: e, H, fs } = w;
      e.style.justifyContent = 'center';
      const t = el('div', 'pcm-text', e);
      t.style.textAlign = cfg.align || 'left';
      t.style.fontWeight = cfg.bold === false ? '400' : '700';
      if (cfg.color) t.style.color = cfg.color;
      w.parts = { t };
      w.maxPx = clamp(H * 0.55, 8, 400) * fs;
    },

    clock(w) {
      const { cfg, el: e, H, fs } = w;
      e.style.justifyContent = 'center';
      e.style.alignItems = { left: 'flex-start', center: 'center', right: 'flex-end' }[cfg.align || 'center'];
      const t = el('div', 'pcm-val', e);
      if (cfg.color) t.style.color = cfg.color;
      let d = null;
      if (cfg.date) {
        d = el('div', 'pcm-sub', e);
        d.style.fontSize = clamp(H * 0.16, 8, 90) * fs + 'px';
        d.style.marginTop = H * 0.04 + 'px';
      }
      w.parts = { t, d };
      w.maxPx = H * (cfg.date ? 0.55 : 0.75) * fs;
    },
  };

  // --- renderers: update the DOM with the latest value -----------------------------------

  function setNumber(w, v) {
    const { cfg, parts } = w;
    const text = format(cfg, v);
    const unit = typeof v === 'number' ? cfg.unit || '' : '';
    if (parts.n.textContent !== text) parts.n.textContent = text;
    if (parts.u.textContent !== unit) parts.u.textContent = unit;
    const color = levelColor(cfg, v) && cfg.colorValue !== false ? levelColor(cfg, v) : cfg.color || (v == null ? 'var(--dim)' : 'var(--text)');
    parts.n.style.color = color;
    return { text, unit };
  }

  function fraction(cfg, v) {
    if (num(v) === null) return 0;
    const min = has(cfg.min) ? +cfg.min : 0;
    const max = has(cfg.max) ? +cfg.max : cfg.unit === '%' ? 100 : Math.max(1, v);
    return clamp((v - min) / (max - min || 1), 0, 1);
  }

  const barColor = (cfg, v) => levelColor(cfg, v) || cfg.accent || 'var(--accent)';

  const RENDERERS = {
    metric(w, v) {
      const { text, unit } = setNumber(w, v);
      if (w.lastLen !== text.length + unit.length) {
        w.lastLen = text.length + unit.length;
        fitValue(w, w.parts.val, text, unit, w.maxPx);
        w.parts.u.style.fontSize = '.42em';
      }
      if (w.parts.bar) {
        w.parts.bar.style.width = fraction(w.cfg, v) * 100 + '%';
        w.parts.bar.style.background = barColor(w.cfg, v);
      }
    },

    bar(w, v) {
      setNumber(w, v);
      w.parts.bar.style.width = fraction(w.cfg, v) * 100 + '%';
      w.parts.bar.style.background = barColor(w.cfg, v);
    },

    gauge(w, v) {
      const { text, unit } = setNumber(w, v);
      if (w.lastLen !== text.length + unit.length) {
        w.lastLen = text.length + unit.length;
        const chars = text.length + unit.length * 0.45;
        w.parts.val.style.fontSize = Math.min(w.maxPx, w.gaugeW / (chars * fontW())) + 'px';
      }
      const f = fraction(Object.assign({ max: 100 }, w.cfg), v);
      // One dash from the left end; the long gap keeps the round cap from showing at the right end at 0.
      w.parts.arc.style.strokeDasharray = Math.max(0.01, f * 100) + ' 200';
      w.parts.arc.style.opacity = num(v) === null ? 0 : 1;
      w.parts.arc.setAttribute('stroke', barColor(w.cfg, v).replace(/^var\((.+)\)$/, 'var($1)'));
    },

    graph(w, v) {
      setNumber(w, v);
      const c = w.parts.canvas;
      const ctx = c.getContext('2d');
      const cs = getComputedStyle(w.el);
      const accent = w.cfg.accent || cs.getPropertyValue('--accent').trim() || '#58a6ff';
      const track = cs.getPropertyValue('--track').trim() || 'rgba(255,255,255,.1)';
      const dim = cs.getPropertyValue('--dim').trim() || '#888';
      const W = c.width, H = c.height;
      ctx.clearRect(0, 0, W, H);
      const pts = w.history;
      const nums = pts.filter((x) => x !== null);
      const lo = has(w.cfg.min) ? +w.cfg.min : Math.min(0, ...(nums.length ? nums : [0]));
      let hi = has(w.cfg.max) ? +w.cfg.max : Math.max(1, ...(nums.length ? nums : [1])) * 1.15;
      if (hi <= lo) hi = lo + 1;
      ctx.strokeStyle = track;
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = Math.round((H * i) / 4) + 0.5;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.fillStyle = dim;
      ctx.font = `${Math.max(10, H * 0.1)}px ${cs.getPropertyValue('--font')}`;
      ctx.textBaseline = 'top';
      ctx.fillText(String(Math.round(hi)), 4, 2);
      const max = clamp(+w.cfg.points || 60, 5, 1000);
      const step = W / (max - 1);
      const x0 = W - (pts.length - 1) * step;
      const lw = Math.max(2, H * 0.025);
      const yOf = (p) => H - lw - ((p - lo) / (hi - lo)) * (H - 2 * lw);
      // line, broken where values are missing
      let started = false;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (p === null) { started = false; return; }
        const x = x0 + i * step, y = yOf(p);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
      // fill under the line
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, accent + '55');
      grad.addColorStop(1, accent + '00');
      let seg = [];
      const flush = () => {
        if (seg.length > 1) {
          ctx.beginPath();
          ctx.moveTo(seg[0][0], H);
          seg.forEach(([x, y]) => ctx.lineTo(x, y));
          ctx.lineTo(seg[seg.length - 1][0], H);
          ctx.closePath();
          ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(accent) ? grad : 'rgba(127,127,127,.15)';
          ctx.fill();
        }
        seg = [];
      };
      pts.forEach((p, i) => (p === null ? flush() : seg.push([x0 + i * step, yOf(p)])));
      flush();
    },

    text(w, v) {
      const s = has(w.cfg.sensor) ? (v === null || v === undefined || v === '' ? w.cfg.text || '' : format(w.cfg, v) + (typeof v === 'number' && w.cfg.unit ? ' ' + w.cfg.unit : '')) : w.cfg.text || '';
      if (w.parts.t.textContent !== s) {
        w.parts.t.textContent = s;
        const lines = s.split('\n');
        const longest = Math.max(1, ...lines.map((x) => x.length));
        const px = Math.min(w.maxPx / Math.max(1, lines.length * 0.85), w.W / (longest * fontW()));
        w.parts.t.style.fontSize = Math.max(8, px) + 'px';
      }
    },

    clock(w) {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      let s = pad(now.getHours()) + ':' + pad(now.getMinutes());
      if (w.cfg.seconds) s += ':' + pad(now.getSeconds());
      if (w.parts.t.textContent !== s) {
        w.parts.t.textContent = s;
        w.parts.t.style.fontSize = Math.min(w.maxPx, w.W / (s.length * fontW())) + 'px';
      }
      if (w.parts.d) {
        const d = now.toLocaleDateString(LANGS[lang].locale, { weekday: 'long', day: 'numeric', month: 'long' });
        if (w.parts.d.textContent !== d) w.parts.d.textContent = d;
      }
    },
  };

  global.PCM = { setLang, createStage, defaultLayout, normalize, THEMES, FONTS, TYPES, BG_DEFAULTS, newId, format };
})(window);
