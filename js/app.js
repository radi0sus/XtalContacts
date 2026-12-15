/* XtalContacts – app logic: files, tables, filters, selection, scene building, session */
(function () {
  'use strict';
  const P = window.PlatonLis;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const LS = 'xtalcontacts.';

  const COL = { hb: '#1f77d0', dha: '#1f77d0', chpi: '#e07b00', yxpi: '#9b4dca', pipi: '#d6336c', cnt: '#0a9396', cg: '#e0218a' };

  // Palette for the colour schemes (molecule / symmetry copy); distinct in light and dark mode
  const PAL = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f', '#ff9da7', '#86bcb6', '#d37295', '#a0cbe8'];
  const tint = (hex, t) => { const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * t)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); };
  const symColor = n => PAL[(n - 1) % PAL.length];

  const DEFAULT_FILTERS = {
    hb: { inter: true, preset: 'platon', maxDel: -0.12, minAng: 100, useDA: true, maxDA: 0.5, acc: 'da', don: 'all' },
    chpi: { inter: true },
    yxpi: { inter: true },
    pipi: { inter: true, dedup: true, maxCg: 6.0, maxAlpha: 90, minAlpha: 0 },
    cnt: { inter: true, level: 'all', hideHH: false, dedup: true, q: '' },
    cg: { all: false }
  };
  const clone = o => JSON.parse(JSON.stringify(o));

  const state = {
    files: [], cur: -1, model: null, sel: [], lastId: null, tab: 'hb',
    sort: {},
    filters: clone(DEFAULT_FILTERS),
    opts: { style: 'ballstick', labels: 'interaction', colors: 'element', carbonOnly: false, disorder: 'both', H: true, allCg: false, cell: false, fog: true, autoFit: true },
    hiddenRes: new Set(),
    codes: new Map()          // symmetry operation ('2676') -> code number (1 = I) as shown in the viewer
  };

  const viewer = new MolViewer($('#cv'));

  /* ================= Theme ================= */
  const THEMES = ['auto', 'light', 'dark'];
  function setTheme(t) {
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    $('#btnTheme').title = 'Theme: ' + (t === 'auto' ? 'follow system' : t) + ' (click to change)';
    try { localStorage.setItem(LS + 'theme', t); } catch (e) { /* storage unavailable */ }
    applyTheme(); viewer.draw();
  }
  function applyTheme() {
    const cs = getComputedStyle(document.documentElement);
    viewer.opts.bg = cs.getPropertyValue('--canvas-bg').trim() || '#fff';
    viewer.opts.fg = cs.getPropertyValue('--canvas-fg').trim() || '#222';
    viewer.opts.fgMuted = cs.getPropertyValue('--canvas-muted').trim() || '#666';
  }
  $('#btnTheme').addEventListener('click', () => {
    const now = document.documentElement.dataset.theme || 'auto';
    setTheme(THEMES[(THEMES.indexOf(now) + 1) % 3]);
  });
  try { setTheme(localStorage.getItem(LS + 'theme') || 'auto'); } catch (e) { setTheme('auto'); }
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); viewer.draw(); });

  /* ================= File loading ================= */
  $('#fileInput').addEventListener('change', e => { loadFiles(e.target.files); e.target.value = ''; });
  // Only files dragged in from outside count; drags that start inside the page (e.g. the image
  // preview in the export dialog, selected text) are ignored.
  let innerDrag = false;
  document.addEventListener('dragstart', () => { innerDrag = true; });
  document.addEventListener('dragend', () => { innerDrag = false; });
  const isFileDrag = e => !innerDrag && e.dataTransfer && [...(e.dataTransfer.types || [])].indexOf('Files') >= 0;
  ['dragenter', 'dragover'].forEach(t => window.addEventListener(t, e => {
    e.preventDefault();
    if (isFileDrag(e) && !document.querySelector('dialog[open]')) document.body.classList.add('dragging');
    else if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  }));
  window.addEventListener('dragleave', e => { e.preventDefault(); if (e.target === document.documentElement || !e.relatedTarget) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', e => {
    e.preventDefault();
    document.body.classList.remove('dragging');
    const ok = isFileDrag(e) && !document.querySelector('dialog[open]');
    innerDrag = false;
    if (ok && e.dataTransfer.files.length) loadFiles(e.dataTransfer.files);
  });

  const isSessionName = n => /\.json$/i.test(n);
  function computeModel(text, name) {
    const isCif = /\.cif$/i.test(name) || (/^\s*data_/m.test(text) && /_atom_site_fract_x/i.test(text));
    const t0 = performance.now();
    const m = isCif ? window.InterCalc.fromCif(text, name) : P.parse(text, name);
    m.source = isCif ? 'cif' : 'lis';
    m.calcMs = Math.round(performance.now() - t0);
    return m;
  }
  function readFile(f) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(r.error);
      // CIF/LIS may contain Latin-1 characters; sessions are written as UTF-8
      r.readAsText(f, isSessionName(f.name) ? 'utf-8' : 'latin1');
    });
  }
  const nextFrame = () => new Promise(r => setTimeout(r, 30));

  const ACCEPT = /\.(cif|lis|txt|json)$/i;
  async function loadFiles(list) {
    const all = [...list], arr = all.filter(f => ACCEPT.test(f.name));
    const skipped = all.filter(f => !ACCEPT.test(f.name)).map(f => f.name);
    if (skipped.length) alert('Ignored (not a CIF, .lis or .xtal.json file):\n' + skipped.join('\n'));
    if (!arr.length) return;
    $('#busy').hidden = false;
    await nextFrame();   // let the busy indicator appear before the synchronous calculation
    const firstIdx = state.files.length;
    let session = null;
    for (const f of arr) {
      try {
        const text = await readFile(f);
        if (isSessionName(f.name)) { session = JSON.parse(text); continue; }
        state.files.push({ name: f.name, text, model: computeModel(text, f.name) });
      } catch (err) {
        alert('Error reading ' + f.name + ':\n' + err.message);
      }
    }
    $('#busy').hidden = true;
    if (session) { await restoreSession(session); return; }
    renderChips();
    if (state.files[firstIdx]) selectFile(firstIdx);
  }

  const cmpOn = () => !!(window.XtalCompare && window.XtalCompare.active());
  function renderChips() {
    if (window.XtalLisCheck) window.XtalLisCheck.scan();   // CIF ↔ LIS pairs (🔗, note)
    const mark = i => window.XtalCompare ? window.XtalCompare.chipMark(i) : null;
    $('#fileChips').innerHTML = state.files.map((f, i) => `
      <span class="chip ${i === state.cur ? 'on' : ''} ${mark(i) === 'off' ? 'dim' : ''}" data-i="${i}" title="${esc(f.name)}${f.model.source === 'cif' ? ' – computed from CIF' : ' – read from PLATON listing'}${mark(i) === 'off' ? ' (not part of the comparison)' : ''}">
        ${mark(i) === 'A' || mark(i) === 'B' ? `<span class="ab">${mark(i)}</span>` : ''}<span class="kind">${f.model.source}</span><span class="nm">${esc(f.name.replace(/\.(cif|lis|txt)$/i, ''))}</span>${window.XtalLisCheck ? window.XtalLisCheck.chipLink(i) : ''}
        <button class="x" data-close="${i}" title="Close ${esc(f.name)}"><svg class="ic"><use href="#i-x"/></svg></button>
      </span>`).join('');
    const bc = $('#btnCompare');
    bc.disabled = state.files.length < 2 || !window.XtalCompare;
    bc.classList.toggle('on', cmpOn());
    bc.querySelector('span').textContent = cmpOn() ? 'Exit compare' : 'Compare';
  }
  $('#fileChips').addEventListener('click', e => {
    const x = e.target.closest('[data-close]');
    if (x) { closeFile(+x.dataset.close); return; }
    const c = e.target.closest('.chip');
    if (!c || +c.dataset.i === state.cur) return;
    if (cmpOn() && window.XtalCompare.chipMark(+c.dataset.i) === 'off') return;   // only A and B in compare mode
    selectFile(+c.dataset.i);
  });
  $('#btnCompare').addEventListener('click', () => { if (window.XtalCompare) window.XtalCompare.toggle(); });
  function closeFile(i) {
    if (window.XtalCompare) window.XtalCompare.fileClosing(i);
    state.files.splice(i, 1);
    if (!state.files.length) { state.cur = -1; showEmpty(); renderChips(); return; }
    if (i === state.cur) selectFile(Math.min(i, state.files.length - 1));
    else { if (i < state.cur) state.cur--; renderChips(); renderInfo(); renderTabs(); renderPanel(); rebuild('keep'); }
  }
  function showEmpty() {
    state.model = null; state.sel = []; state.lastId = null;
    viewer.setScene({});
    if (window.AtomStyle) window.AtomStyle.sync();
    $('#dropHint').hidden = false;
    $('#crystalInfo').hidden = true;
    $('#tabs').innerHTML = '';
    $('#filters').hidden = true;
    document.querySelector('.table-actions').hidden = true;
    $('#tableWrap').innerHTML = '<div class="empty"><b>No structure loaded</b>Open a CIF or a PLATON listing to see its interactions here.</div>';
    $('#detail').hidden = true;
    $('#btnExport').disabled = $('#btnSession').disabled = true;
  }

  function selectFile(i) {
    state.cur = i;
    state.model = state.files[i].model;
    state.sel = []; state.lastId = null;
    state.hiddenRes = new Set();
    instCache.clear();
    prepModel(state.model);
    $('#dropHint').hidden = true;
    $('#detail').hidden = false;
    $('#btnExport').disabled = $('#btnSession').disabled = false;
    renderChips();
    renderInfo();
    renderTabs();
    renderPanel();
    rebuild(true);
    renderDetail();
  }

  /* Derived information (works for both LIS and CIF models) */
  function prepModel(m) {
    if (m._prepped) return;
    m._prepped = true;
    m.neighbors = {};
    m.bonds.forEach(b => {
      (m.neighbors[b.a] = m.neighbors[b.a] || []).push(b.b);
      (m.neighbors[b.b] = m.neighbors[b.b] || []).push(b.a);
    });
    m.contacts.forEach(c => {
      const a = m.atomByLabel[c.I], b = m.atomByLabel[c.J];
      c.elI = a ? a.el : '?'; c.elJ = b ? b.el : '?';
      c.cls = contactClass(m, a, b);
      c.hh = c.elI === 'H' && c.elJ === 'H';
      c.key = [c.I, c.J].sort().join('|') + '|' + c.d.toFixed(3);
    });
    const same = (aru, resI) => {
      const a = P.parseARU(aru);
      if (!a) return true;                      // no symmetry code: same molecule
      const resJ = a.res || resI;
      return resJ === resI && (P.isIdentity(aru) || selfImage(m, resI, a.op));
    };
    m.pipi.forEach(p => {
      p.inter = !same(p.aru, p.resI);
      p.key = [p.cgI, p.cgJ].sort((x, y) => x - y).join('|') + '|' + p.cgcg.toFixed(2);
    });
    m.chpi.forEach(p => { p.inter = !same(p.aru, p.resI); });
    m.yxpi.forEach(p => { p.inter = !same(p.aru, p.resI); });
    m.hbonds.forEach(h => { h.inter = !/intra/i.test(h.typ); });
    m.rings = m.planes.filter(p => p.kind === 'Ring');
  }
  /* Does symmetry operation op map residue res onto itself (molecule on a special position,
     e.g. a 2-fold axis)? Then an interaction to that image is intramolecular. */
  function selfImage(m, res, op) {
    m._self = m._self || {};
    const key = res + '|' + op;
    if (key in m._self) return m._self[key];
    const r = m.residues[res], a = P.parseARU(op);
    let ok = !!(r && a && r.atoms.length);
    if (ok) {
      const pts = r.atoms.map(at => at.xyz);
      for (const at of r.atoms) {
        if (at.dis) continue;                    // disordered parts need not map onto themselves
        const q = P.mulMV(m.M, P.applyARU(m, at.frac, a));
        if (!pts.some(p => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.25)) { ok = false; break; }
      }
    }
    return (m._self[key] = ok);
  }
  function contactClass(m, a, b) {
    if (!a || !b) return '';
    const hx = at => {
      if (at.el !== 'H') return at.el;
      const nb = (m.neighbors[at.index] || []).map(i => m.atoms[i].el);
      return (nb[0] || 'X') + '–H';
    };
    if (a.el === 'H' && b.el !== 'H') return hx(a) + '···' + b.el;
    if (b.el === 'H' && a.el !== 'H') return hx(b) + '···' + a.el;
    return [a.el, b.el].sort().join('···');
  }

  /* ================= Info bar ================= */
  function renderInfo() {
    const m = state.model, c = m.cell || {};
    const el = $('#crystalInfo');
    if (!m) return;
    if (cmpOn()) { window.XtalCompare.renderBar(el); return; }
    el.classList.remove('cmp-bar');
    el.hidden = false;
    el.innerHTML = [
      `<span><b>${esc(m.name || m.fileName)}</b></span>`,
      m.formula ? `<span>${esc(m.formula)}</span>` : '',
      (m.spaceGroupHM || m.spaceGroup) ? `<span class="sg" title="Space group ${esc(m.spaceGroupHM || m.spaceGroup)}">${P.sgHTML(m.spaceGroupHM || m.spaceGroup)}</span>` : '',
      c.a ? `<span>a ${c.a_s}, b ${c.b_s}, c ${c.c_s} Å</span>` : '',
      c.a ? `<span>α ${c.alpha_s}, β ${c.beta_s}, γ ${c.gamma_s}°</span>` : '',
      m.temp ? `<span>T ${esc(m.temp)}</span>` : '',
      m.R ? `<span>R ${esc(m.R)}</span>` : '',
      m.source === 'cif'
        ? `<span class="src" title="Computed in the browser with PLATON's algorithms and criteria (${m.calcMs} ms)">computed from CIF</span>`
        : `<span class="src" title="Values read from the PLATON listing">read from LIS</span>`
    ].join('');
  }

  /* ================= Symmetry codes ================= */
  function roman(n) {
    const t = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let s = '';
    for (const [v, c] of t) while (n >= v) { s += c; n -= v; }
    return s;
  }
  // "1-x, 1/2+y, -z" -> typographic minus (en dash by default, as used in many journals)
  const prettySym = (t, minus) => String(t).replace(/-/g, minus || '–');
  const opOf = aru => { const a = P.parseARU(aru); return a ? a.op : '1555'; };
  function symText(aru) { return !aru || P.isIdentity(aru) ? 'x, y, z' : prettySym(P.aruText(state.model, aru)) + ' [' + opOf(aru) + ']'; }
  function codeOf(aru) {
    if (!aru || P.isIdentity(aru)) return '';
    const n = state.codes.get(opOf(aru));
    return n ? roman(n) : '';
  }

  /* ================= Tabs & tables ================= */
  const TABS = [
    { id: 'hb', name: 'H-bonds', long: 'D–H···A hydrogen bonds', rows: m => m.dha || m.hbonds },
    { id: 'chpi', name: 'X–H···π', long: 'X–H···π interactions', rows: m => m.chpi },
    { id: 'yxpi', name: 'Y–X···π', long: 'Y–X···π interactions', rows: m => m.yxpi },
    { id: 'pipi', name: 'π···π', long: 'π···π stacking interactions', rows: m => m.pipi },
    { id: 'cnt', name: 'Contacts', long: 'short contacts', rows: m => m.contacts },
    { id: 'cg', name: 'Cg / Rings', long: 'ring centroids', rows: m => cgRows(m) },
    { id: 'struct', name: 'Structure', rows: () => [] }
  ];

  function cgRows(m) {
    if (m._cgRows) return m._cgRows;
    m._cgRows = Object.values(m.cg).sort((a, b) => a.n - b.n).map(c => ({
      id: 'cg' + c.n, n: c.n, res: c.res, size: c.ring ? c.ring.atoms.length : 0,
      atoms: c.ring ? c.ring.atoms.join('–') : '', frac: c.frac, xyz: c.xyz, src: c.src,
      used: countCgUse(m, c.n)
    }));
    return m._cgRows;
  }
  function countCgUse(m, n) {
    return m.pipi.filter(p => p.inter && (p.cgI === n || p.cgJ === n)).length + m.chpi.filter(p => p.cgJ === n).length + m.yxpi.filter(p => p.cgJ === n).length;
  }

  /* Short explanations of the tabs (tooltips) */
  const TAB_TIPS = {
    hb: 'Hydrogen bonds D–H···A',
    chpi: 'X–H···π: an H atom points at the centre of an aromatic ring',
    yxpi: 'Y–X···π: a non-H atom X (e.g. Cl of C–Cl) points at the centre of an aromatic ring',
    pipi: 'π···π: stacking of aromatic rings (centroid to centroid)',
    cnt: 'Short contacts: atom pairs closer than the sum of the van der Waals radii',
    cg: 'Ring centroids (Cg) of all rings',
    struct: 'Residues (molecules), symmetry operations, notes',
    overview: 'Check of the pair, crystal data and numbers',
    bond: 'Bond lengths within the molecules',
    angle: 'Bond angles within the molecules',
    shift: 'Shift of every atom between A and B after the superposition'
  };
  function renderTabs() {
    if (cmpOn()) {
      $('#tabs').innerHTML = window.XtalCompare.tabs().map(t => {
        const n = t.n === null ? '' : `<span class="n ${t.n ? '' : 'zero'}">${t.n}</span>`;
        const dot = COL[t.id] ? `<span class="dot" style="background:${COL[t.id]}"></span>` : '';
        return `<button class="tab ${state.tab === t.id ? 'active' : ''} ${t.extra ? 'tab-x' : ''}" data-tab="${t.id}" ${t.enabled ? '' : 'disabled'}${TAB_TIPS[t.id] ? ` title="${TAB_TIPS[t.id]}"` : ''}>${dot}${t.name}${n}</button>`;
      }).join('');
      return;
    }
    if (!TABS.some(t => t.id === state.tab)) state.tab = 'hb';
    $('#tabs').innerHTML = TABS.map(t => {
      const k = t.id === 'struct' ? -1 : filtered(t.id).length;
      const n = k < 0 ? '' : `<span class="n ${k ? '' : 'zero'}">${k}</span>`;
      const dot = COL[t.id] ? `<span class="dot" style="background:${COL[t.id]}"></span>` : '';
      return `<button class="tab ${state.tab === t.id ? 'active' : ''}" data-tab="${t.id}"${TAB_TIPS[t.id] ? ` title="${TAB_TIPS[t.id]}"` : ''}>${dot}${t.name}${n}</button>`;
    }).join('');
  }
  $('#tabs').addEventListener('click', e => {
    const b = e.target.closest('.tab'); if (!b || b.disabled) return;
    state.tab = b.dataset.tab;
    renderTabs(); renderPanel();
    if (window.XtalCompare && window.XtalCompare.tabChanged) window.XtalCompare.tabChanged();
  });

  function symCell(aru) {
    if (!aru || P.isIdentity(aru)) return '<span class="sym">x, y, z</span>';
    const code = codeOf(aru);
    const n = state.codes.get(opOf(aru));
    const st = code && state.opts.colors === 'symmetry' ? ` style="background:${symColor(n)};color:#fff"` : '';
    return (code ? `<span class="code"${st} title="Symmetry code in the viewer">${code}</span>` : '') +
      `<span title="ARU ${esc(aru)}">${esc(prettySym(P.aruText(state.model, aru)))}</span> <span class="sym">[${opOf(aru)}]</span>`;
  }
  function cgCell(n) {
    const c = state.model.cg[n];
    const t = c && c.ring ? c.ring.atoms.join('–') : '';
    return `<span title="${esc(t)}">Cg${n}</span>`;
  }
  function f(v, d) { return v === null || v === undefined || isNaN(v) ? '' : (+v).toFixed(d); }
  function s(v) { return v === undefined || v === null ? '' : esc(String(v)); }
  const isIntra = r => !!(r.intra || /intra/i.test(r.typ || ''));
  const inPlaton = r => !!(r.inPlaton || !('inPlaton' in r));

  /* Column header: name and unit ("H···A / Å") */
  const colHead = c => c.t + (c.u ? ' / ' + c.u : '');
  const COLS = {
    hb: [
      { k: 'intra', t: 'Type', tip: 'Intra = donor and acceptor in the same molecule', h: r => isIntra(r) ? '<span class="badge">Intra</span>' : '', csv: r => isIntra(r) ? 'Intra' : '' },
      { k: 'D', t: 'D', tip: 'Donor atom' }, { k: 'H', t: 'H', tip: 'Hydrogen atom' }, { k: 'A', t: 'A', tip: 'Acceptor atom' },
      { k: 'aru', t: 'Symmetry (A)', tip: 'Symmetry operation of the acceptor', h: r => symCell(r.aru), csv: r => symText(r.aru) },
      { k: 'dh', t: 'D–H', u: 'Å', tip: 'Distance donor–hydrogen', num: 1, h: r => s(r.dh_s) },
      { k: 'ha', t: 'H···A', u: 'Å', tip: 'Distance hydrogen···acceptor', num: 1, h: r => s(r.ha_s) },
      { k: 'da', t: 'D···A', u: 'Å', tip: 'Distance donor···acceptor', num: 1, h: r => s(r.da_s) },
      { k: 'dha', t: '∠D–H···A', u: '°', tip: 'Angle at the hydrogen', num: 1, h: r => s(r.dha_s) },
      { k: 'del', t: 'H···A − ΣvdW', u: 'Å', tip: 'H···A minus the sum of the van der Waals radii (negative = shorter)', num: 1, h: r => r.del === undefined ? '' : f(r.del, 2) },
      { k: 'inPlaton', t: 'PLATON', tip: "Listed in PLATON's H-bond table", h: r => inPlaton(r) ? '<span class="badge" title="Listed in PLATON\'s H-bond table">✓</span>' : '', csv: r => inPlaton(r) ? 'yes' : '' }
    ],
    chpi: [
      { k: 'inter', t: 'Type', tip: 'Intra = same molecule', h: r => r.inter ? '' : '<span class="badge" title="Same molecule (the symmetry operation maps the molecule onto itself)">Intra</span>', csv: r => r.inter ? '' : 'Intra' },
      { k: 'X', t: 'X–H', tip: 'Donor X and its hydrogen', h: r => esc(r.X + '–' + r.H), csv: r => r.X + '-' + r.H },
      { k: 'cgJ', t: 'Cg', tip: 'Centroid of the π ring', num: 1, h: r => cgCell(r.cgJ), csv: r => 'Cg' + r.cgJ },
      { k: 'aru', t: 'Symmetry (Cg)', tip: 'Symmetry operation of the ring', h: r => symCell(r.aru), csv: r => symText(r.aru) },
      { k: 'hcg', t: 'H···Cg', u: 'Å', tip: 'Distance H···ring centroid', num: 1, h: r => s(r.hcg_s) },
      { k: 'hperp', t: 'H-Perp', u: 'Å', tip: 'Perpendicular distance of H from the ring plane', num: 1, h: r => f(r.hperp, 2) },
      { k: 'gamma', t: 'γ', u: '°', tip: 'Angle between H→Cg and the ring normal', num: 1, h: r => f(r.gamma, 2) },
      { k: 'angle', t: '∠X–H···Cg', u: '°', tip: 'Angle at H', num: 1, h: r => f(r.angle, 0) },
      { k: 'xcg', t: 'X···Cg', u: 'Å', tip: 'Distance X···ring centroid', num: 1, h: r => s(r.xcg_s) },
      { k: 'xhpi', t: 'X–H,π', u: '°', tip: 'Angle between the X–H bond and the ring plane (90° = perpendicular)', num: 1, h: r => f(r.xhpi, 0) }
    ],
    yxpi: [
      { k: 'inter', t: 'Type', tip: 'Intra = same molecule', h: r => r.inter ? '' : '<span class="badge" title="Same molecule (the symmetry operation maps the molecule onto itself)">Intra</span>', csv: r => r.inter ? '' : 'Intra' },
      { k: 'Y', t: 'Y–X', tip: 'Bond Y–X; X (no H, e.g. Cl) points at the ring', h: r => esc(r.Y + '–' + r.X), csv: r => r.Y + '-' + r.X },
      { k: 'cgJ', t: 'Cg', tip: 'Centroid of the π ring', num: 1, h: r => cgCell(r.cgJ), csv: r => 'Cg' + r.cgJ },
      { k: 'aru', t: 'Symmetry (Cg)', tip: 'Symmetry operation of the ring', h: r => symCell(r.aru), csv: r => symText(r.aru) },
      { k: 'xcg', t: 'X···Cg', u: 'Å', tip: 'Distance X···ring centroid', num: 1, h: r => s(r.xcg_s) },
      { k: 'xperp', t: 'X-Perp', u: 'Å', tip: 'Perpendicular distance of X from the ring plane', num: 1, h: r => f(r.xperp, 3) },
      { k: 'gamma', t: 'γ', u: '°', tip: 'Angle between X→Cg and the ring normal', num: 1, h: r => f(r.gamma, 2) },
      { k: 'angle', t: '∠Y–X···Cg', u: '°', tip: 'Angle at X', num: 1, h: r => s(r.angle_s) },
      { k: 'ycg', t: 'Y···Cg', u: 'Å', tip: 'Distance Y···ring centroid', num: 1, h: r => s(r.ycg_s) },
      { k: 'yxpi', t: 'Y–X,π', u: '°', tip: 'Angle between the Y–X bond and the ring plane (90° = perpendicular)', num: 1, h: r => f(r.yxpi, 2) }
    ],
    pipi: [
      { k: 'inter', t: 'Type', tip: 'Intra = same molecule', h: r => r.inter ? '' : '<span class="badge" title="Same molecule (the symmetry operation maps the molecule onto itself)">Intra</span>', csv: r => r.inter ? '' : 'Intra' },
      { k: 'cgI', t: 'Cg(I)', tip: 'Centroid of ring I', num: 1, h: r => cgCell(r.cgI), csv: r => 'Cg' + r.cgI },
      { k: 'cgJ', t: 'Cg(J)', tip: 'Centroid of ring J', num: 1, h: r => cgCell(r.cgJ), csv: r => 'Cg' + r.cgJ },
      { k: 'aru', t: 'Symmetry (J)', tip: 'Symmetry operation of ring J', h: r => symCell(r.aru), csv: r => symText(r.aru) },
      { k: 'cgcg', t: 'Cg···Cg', u: 'Å', tip: 'Distance between the ring centroids', num: 1, h: r => s(r.cgcg_s) },
      { k: 'alpha', t: 'α', u: '°', tip: 'Dihedral angle between the ring planes', num: 1, h: r => s(r.alpha_s) },
      { k: 'beta', t: 'β', u: '°', tip: 'Angle between Cg(I)→Cg(J) and the normal of ring I', num: 1, h: r => f(r.beta, 1) },
      { k: 'gamma', t: 'γ', u: '°', tip: 'Angle between Cg(I)→Cg(J) and the normal of ring J', num: 1, h: r => f(r.gamma, 1) },
      { k: 'perpI', t: 'CgI_Perp', u: 'Å', tip: 'Perpendicular distance of Cg(I) from ring J', num: 1, h: r => s(r.perpI_s) },
      { k: 'perpJ', t: 'CgJ_Perp', u: 'Å', tip: 'Perpendicular distance of Cg(J) from ring I', num: 1, h: r => s(r.perpJ_s) },
      { k: 'slip', t: 'Slippage', u: 'Å', tip: 'Offset of Cg(J) from Cg(I), measured in the plane of ring I', num: 1, h: r => r.slip === null ? '' : f(r.slip, 3) }
    ],
    cnt: [
      { k: 'I', t: 'I', tip: 'Atom I (asymmetric unit)' }, { k: 'J', t: 'J', tip: 'Atom J' },
      { k: 'aru', t: 'Symmetry (J)', tip: 'Symmetry operation of J', h: r => symCell(r.aru), csv: r => symText(r.aru) },
      { k: 'd', t: 'd(I···J)', u: 'Å', tip: 'Contact distance; < shorter than ΣvdW, << shorter than ΣvdW − 0.2 Å', num: 1, h: r => s(r.d_s) + (r.mark ? ` <span class="lt">${esc(r.mark)}</span>` : ''), csv: r => r.d_s + (r.mark ? ' ' + r.mark : '') },
      { k: 'sumrad', t: 'ΣvdW', u: 'Å', tip: 'Sum of the van der Waals radii', num: 1, h: r => f(r.sumrad, 2) },
      { k: 'del', t: 'Δ', u: 'Å', tip: 'd − ΣvdW (negative = shorter)', num: 1, h: r => f(r.del, 2) },
      { k: 'cls', t: 'Class', tip: 'Kind of contact by element (H given with its donor)' },
      { k: 'intra', t: 'Intra', tip: 'Intra = same molecule', h: r => r.intra ? '<span class="badge">Intra</span>' : '', csv: r => r.intra ? 'Intra' : '' },
      { k: 'ang', t: '∠X–I···J', u: '°', tip: 'Angles X–I···J at I (X = atoms bonded to I)', h: r => r.angles.map(a => esc(a.X) + ' ' + esc(a.ang)).join(', '), csv: r => r.angles.map(a => a.X + ' ' + a.ang).join('; ') }
    ],
    cg: [
      { k: 'n', t: 'Cg', tip: 'Ring centroid number', num: 1, h: r => 'Cg' + r.n, csv: r => 'Cg' + r.n },
      { k: 'res', t: 'Res', tip: 'Residue (molecule)', num: 1 },
      { k: 'size', t: 'n', tip: 'Ring size', num: 1 },
      { k: 'atoms', t: 'Ring atoms', tip: 'Atoms of the ring' },
      { k: 'used', t: 'π int.', tip: 'Number of intermolecular π interactions', num: 1, h: r => r.used ? `<span class="badge" title="Number of intermolecular π interactions">${r.used}</span>` : '' },
      { k: 'fx', t: 'x', tip: 'Fractional coordinate x', num: 1, h: r => f(r.frac[0], 5), csv: r => f(r.frac[0], 5) },
      { k: 'fy', t: 'y', tip: 'Fractional coordinate y', num: 1, h: r => f(r.frac[1], 5), csv: r => f(r.frac[1], 5) },
      { k: 'fz', t: 'z', tip: 'Fractional coordinate z', num: 1, h: r => f(r.frac[2], 5), csv: r => f(r.frac[2], 5) },
      { k: 'src', t: 'Source', tip: 'How the centroid was obtained', h: r => `<span class="sym">${esc(r.src)}</span>` }
    ]
  };

  function filtered(tab, model) {
    const m = model || state.model; if (!m) return [];
    const F = state.filters[tab];
    let rows = (TABS.find(t => t.id === tab) || { rows: () => [] }).rows(m) || [];
    if (tab === 'hb') {
      if (m.dha) rows = rows.filter(r => (!F.inter || !r.intra) && r.haRaw <= r.sumRaw + F.maxDel && r.ha <= r.sumRaw + F.maxDel &&
        r.dha >= F.minAng && (!F.useDA || r.da <= r.sumDA + F.maxDA) && (F.acc === 'all' || r.accDA) &&
        (F.don === 'all' || (F.don === 'C' ? r.donorEl === 'C' : r.donorEl !== 'C')) &&
        (F.preset !== 'platon' || (r.hOcc >= 0.5 && r.aOcc >= 0.0501 && r.accEl !== 'Cu')));
      else rows = rows.filter(r => !F.inter || r.inter);
    }
    if (tab === 'chpi' || tab === 'yxpi') rows = rows.filter(r => !F.inter || r.inter);
    if (tab === 'pipi') {
      rows = rows.filter(r => (!F.inter || r.inter) && r.cgcg <= F.maxCg && r.alpha <= F.maxAlpha && r.alpha >= F.minAlpha);
      if (F.dedup) { const seen = new Set(); rows = rows.filter(r => seen.has(r.key) ? false : (seen.add(r.key), true)); }
    }
    if (tab === 'cnt') {
      rows = rows.filter(r => (!F.inter || !r.intra) && (!F.hideHH || !r.hh) &&
        (F.level === 'all' || (F.level === 'lt' && r.mark) || (F.level === 'llt' && r.mark === '<<')));
      if (F.q) {
        const q = F.q.toLowerCase().split(/[\s,]+/).filter(Boolean);
        rows = rows.filter(r => q.every(t => (r.I + ' ' + r.J + ' ' + r.elI + ' ' + r.elJ + ' ' + r.cls).toLowerCase().includes(t)));
      }
      if (F.dedup) { const seen = new Set(); rows = rows.filter(r => seen.has(r.key) ? false : (seen.add(r.key), true)); }
    }
    if (tab === 'cg') rows = rows.filter(r => F.all || r.size >= 5);
    const so = state.sort[tab];
    if (so) {
      const col = (COLS[tab] || []).find(c => c.k === so.k);
      const get = so.k === 'fx' ? r => r.frac[0] : so.k === 'fy' ? r => r.frac[1] : so.k === 'fz' ? r => r.frac[2] : r => r[so.k];
      rows = rows.slice().sort((a, b) => {
        const x = get(a), y = get(b);
        const c = (col && col.num) ? ((x === null ? Infinity : x) - (y === null ? Infinity : y)) : String(x).localeCompare(String(y), 'en', { numeric: true });
        return so.dir * c;
      });
    }
    return rows;
  }

  const HB_PRESETS = {
    platon: { maxDel: -0.12, minAng: 100, useDA: true, maxDA: 0.5, acc: 'da', don: 'all' },
    paper: { maxDel: 0, minAng: 120, useDA: false, maxDA: 0.5, acc: 'da', don: 'all' }
  };
  const sw = (key, on, text) => `<label class="sw"><input type="checkbox" data-f="${key}" ${on ? 'checked' : ''}><i></i>${text}</label>`;
  const opt = (v, cur, text) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${text}</option>`;

  function renderFilters() {
    const t = state.tab, F = state.filters[t], m = state.model;
    const crit = { hb: m.dha ? null : m.hbCriteria, chpi: m.chpiCriteria, yxpi: m.yxpiCriteria, pipi: m.pipiCriteria, cnt: m.contactCriteria }[t];
    let h = '';
    if (t === 'hb' && m.dha) {
      h += `${sw('inter', F.inter, 'intermolecular only')}
        <label>Criteria <select data-f="preset">
          ${opt('platon', F.preset, 'PLATON H-bonds')}${opt('paper', F.preset, 'H···A ≤ ΣvdW, ∠ ≥ 120°')}${opt('custom', F.preset, 'custom')}</select></label>
        <label>H···A − ΣvdW ≤ <input type="number" step="0.01" data-f="maxDel" value="${F.maxDel}"> Å</label>
        <label>∠D–H···A ≥ <input type="number" step="5" min="0" max="180" data-f="minAng" value="${F.minAng}"> °</label>
        <span>${sw('useDA', F.useDA, 'D···A − ΣvdW ≤')} <input type="number" step="0.05" data-f="maxDA" value="${F.maxDA}" ${F.useDA ? '' : 'disabled'}> Å</span>
        <select data-f="acc">${opt('da', F.acc, 'D/A acceptors (N, O, S, Hal, B–H)')}${opt('all', F.acc, 'all acceptors')}</select>
        <select data-f="don">${opt('all', F.don, 'all donors')}${opt('C', F.don, 'C–H donors only')}${opt('X', F.don, 'non-C donors only')}</select>
        <div class="crit">D–H, H···A, D···A and ∠D–H···A with s.u. for every short H···A contact (like SHELXL HTAB). “PLATON H-bonds” reproduces PLATON's table (H···A ≤ ΣvdW − 0.12 Å, D···A ≤ ΣvdW + 0.5 Å, ∠ ≥ 100°); ✓ marks its rows.</div>`;
    }
    if (t === 'hb' && !m.dha) h += `${sw('inter', F.inter, 'intermolecular only')}<div class="crit">The LIS contains PLATON's H-bond table only. Load the CIF for D···A and angles of all short H···A contacts.</div>`;
    if (t === 'chpi' || t === 'yxpi') h += sw('inter', F.inter, 'intermolecular only');
    if (t === 'pipi') {
      h += `${sw('inter', F.inter, 'intermolecular only')}${sw('dedup', F.dedup, 'hide I↔J duplicates')}
        <label>Cg···Cg ≤ <input type="number" step="0.1" min="0" data-f="maxCg" value="${F.maxCg}"> Å</label>
        <label>α <input type="number" step="1" min="0" max="90" data-f="minAlpha" value="${F.minAlpha}"> – <input type="number" step="1" min="0" max="90" data-f="maxAlpha" value="${F.maxAlpha}"> °</label>
        <div class="seg" role="group"><button data-preset="stack" class="${F.maxCg === 4 && F.maxAlpha === 20 ? 'on' : ''}" title="Cg···Cg ≤ 4.0 Å, α ≤ 20°">Stacking</button><button data-preset="pipiall" class="${F.maxCg === 6 && F.maxAlpha === 90 ? 'on' : ''}">All</button></div>`;
    }
    if (t === 'cnt') {
      h += `${sw('inter', F.inter, 'intermolecular only')}
        <select data-f="level">${opt('all', F.level, 'all (≤ ΣvdW + tol)')}${opt('lt', F.level, '&lt; ΣvdW')}${opt('llt', F.level, '&lt;&lt; ΣvdW − 0.2')}</select>
        ${sw('hideHH', F.hideHH, 'hide H···H')}${sw('dedup', F.dedup, 'hide I↔J duplicates')}
        <input type="text" data-f="q" value="${esc(F.q)}" placeholder="Search: e.g. S Cl  or  H18" style="width:170px">`;
    }
    if (t === 'cg') h += `${sw('all', F.all, 'include 3-/4-membered rings')}<span class="muted">Click shows the ring and its centroid in the molecule.</span>`;
    if (crit) h += `<div class="crit">${m.source === 'cif' ? 'PLATON criterion' : 'LIS criterion'}: ${esc(crit)}</div>`;
    if (t === 'hb' && !m.dha && m.noClassicHB) h += `<div class="crit">No classic hydrogen bonds found – only C–H···A contacts are listed.</div>`;
    $('#filters').innerHTML = h;
    $('#filters').hidden = !h;
    if (cmpOn()) window.XtalCompare.afterFilters();   // compare mode: Show / σ / Plot row
  }
  $('#filters').addEventListener('input', e => {
    const el = e.target, k = el.dataset.f; if (!k) return;
    const F = state.filters[state.tab];
    F[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) || 0 : el.value;
    if (state.tab === 'hb') {
      if (k === 'preset' && HB_PRESETS[F.preset]) { Object.assign(F, HB_PRESETS[F.preset]); renderFilters(); }
      else if (['maxDel', 'minAng', 'useDA', 'maxDA', 'acc', 'don'].indexOf(k) >= 0) {
        F.preset = 'custom';
        const sel = document.querySelector('#filters [data-f="preset"]'); if (sel) sel.value = 'custom';
        if (k === 'useDA') document.querySelector('#filters [data-f="maxDA"]').disabled = !F.useDA;
      }
    }
    if (state.tab === 'pipi' && el.type === 'number') $$('#filters [data-preset]').forEach(b => b.classList.remove('on'));
    renderTabs(); renderTable();
  });
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('[data-preset]'); if (!b) return;
    const F = state.filters.pipi;
    if (b.dataset.preset === 'stack') Object.assign(F, { maxCg: 4.0, maxAlpha: 20, minAlpha: 0 });
    else Object.assign(F, { maxCg: 6.0, maxAlpha: 90, minAlpha: 0 });
    renderFilters(); renderTabs(); renderTable();
  });

  function renderPanel() {
    if (cmpOn() && state.tab !== 'struct') { window.XtalCompare.renderPanel(); return; }
    const isStruct = state.tab === 'struct';
    document.querySelector('.table-actions').hidden = isStruct;
    if (isStruct) { $('#filters').hidden = true; renderStruct(); return; }
    renderFilters(); renderTable();
  }

  function renderTable() {
    const t = state.tab;
    if (cmpOn() && t !== 'struct') { window.XtalCompare.renderTable(); return; }
    if (!state.model || t === 'struct') return;
    const cols = COLS[t], rows = filtered(t);
    const nSel = state.sel.length;
    $('#rowCount').textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries') + (nSel ? ` · ${nSel} selected` : '');
    if (!rows.length) {
      const tab = TABS.find(x => x.id === t);
      const total = (tab.rows(state.model) || []).length;
      $('#tableWrap').innerHTML = total
        ? `<div class="empty"><b>No entries match the filters</b>${total} ${tab.long} are hidden by the current settings.<br><button class="btn sm" data-reset>Reset filters</button></div>`
        : `<div class="empty"><b>No ${esc(tab.long)}</b>${state.model.source === 'cif' ? 'None meet PLATON\'s criteria in this structure.' : 'This section is missing or empty in the listing.'}</div>`;
      return;
    }
    const so = state.sort[t];
    const sel = new Set(state.sel);
    let h = '<table><thead><tr>' + cols.map(c => `<th data-k="${c.k}" class="${c.num ? 'num' : ''}"${c.tip ? ` title="${esc(c.tip)}"` : ''}>${colHead(c)}${so && so.k === c.k ? `<span class="arr">${so.dir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('') + '</tr></thead><tbody>';
    for (const r of rows) {
      const cls = (sel.has(r.id) ? 'sel' : '') + (r.id === state.lastId ? ' cur' : '');
      h += `<tr data-id="${r.id}" class="${cls}">` + cols.map(c => `<td class="${c.num ? 'num' : ''}">${c.h ? c.h(r) : s(r[c.k])}</td>`).join('') + '</tr>';
    }
    const wrap = $('#tableWrap'), st = wrap.scrollTop;
    wrap.innerHTML = h + '</tbody></table>';
    wrap.scrollTop = st;
  }

  /* selection changed: scene first (assigns the symmetry codes), then table and detail */
  function update(fitAll) { rebuild(fitAll); renderTable(); renderDetail(); }

  $('#tableWrap').addEventListener('click', e => {
    if (cmpOn() && state.tab !== 'struct') return;   // handled by compare.js
    if (e.target.closest('[data-reset]')) {
      state.filters[state.tab] = clone(DEFAULT_FILTERS[state.tab]);
      renderTabs(); renderPanel(); return;
    }
    const th = e.target.closest('th');
    if (th) {
      const k = th.dataset.k, so = state.sort[state.tab];
      state.sort[state.tab] = so && so.k === k ? (so.dir > 0 ? { k, dir: -1 } : null) : { k, dir: 1 };
      renderTable(); return;
    }
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const id = tr.dataset.id;
    if (e.ctrlKey || e.metaKey) {
      const i = state.sel.indexOf(id);
      if (i >= 0) state.sel.splice(i, 1); else state.sel.push(id);
    } else if (e.shiftKey && state.lastId) {
      const rows = filtered(state.tab).map(r => r.id);
      const a = rows.indexOf(state.lastId), b = rows.indexOf(id);
      if (a >= 0 && b >= 0) rows.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => { if (state.sel.indexOf(x) < 0) state.sel.push(x); });
    } else state.sel = state.sel.length === 1 && state.sel[0] === id ? [] : [id];
    state.lastId = state.sel.indexOf(id) >= 0 ? id : state.sel[state.sel.length - 1] || null;
    update();
  });
  $('#btnShowAll').addEventListener('click', () => {
    if (cmpOn()) { window.XtalCompare.showAll(); return; }
    state.sel = filtered(state.tab).map(r => r.id);
    state.lastId = null;
    update();
  });
  function clearSel() { if (cmpOn()) { window.XtalCompare.clear(); return; } state.sel = []; state.lastId = null; update(true); }
  $('#btnClear').addEventListener('click', clearSel);

  /* Keyboard: ↑/↓ walk through the table, Esc clears the selection */
  function moveSel(d) {
    if (cmpOn() && state.tab !== 'struct') { window.XtalCompare.move(d); return; }
    if (state.tab === 'struct') return;
    const rows = filtered(state.tab); if (!rows.length) return;
    const cur = state.lastId || state.sel[state.sel.length - 1];
    const i = rows.findIndex(r => r.id === cur);
    const j = i < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + d));
    state.sel = [rows[j].id]; state.lastId = rows[j].id;
    update();
    const tr = document.querySelector(`#tableWrap tr[data-id="${rows[j].id}"]`);
    if (tr) tr.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('keydown', e => {
    if (!state.model || document.querySelector('dialog[open]')) return;
    if (e.target.matches && e.target.matches('input[type=text], input[type=number], input[type=range], select, textarea')) return;
    if (e.target.closest && e.target.closest('#lookPanel')) return;   // keys inside the atom style panel
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveSel(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Escape' && (state.sel.length || (cmpOn() && window.XtalCompare.state.sel.length))) { e.preventDefault(); clearSel(); }
  });

  /* ================= Structure tab ================= */
  function renderStruct() {
    const m = state.model;
    let h = '<div class="struct"><h4>Residues (asymmetric unit)</h4>';
    Object.values(m.residues).forEach(r => {
      const dis = r.atoms.some(a => a.dis === '>') ? ' <span class="badge">major part</span>' : r.atoms.some(a => a.dis === '<') ? ' <span class="badge">minor part</span>' : '';
      h += `<label class="res sw"><input type="checkbox" data-res="${r.id}" ${state.hiddenRes.has(r.id) ? '' : 'checked'}><i></i> Residue ${r.id}: ${esc(r.formula)} <span class="muted">(${r.atoms.length} atoms)</span>${dis}</label>`;
    });
    h += '<h4>Symmetry operations</h4><div class="ops">' + m.symops.map((o, i) => `<div>${i + 1}: ${esc(prettySym(o.text))}</div>`).join('') + '</div>';
    h += `<h4>Contents</h4><div class="muted">${m.atoms.length} atoms · ${m.bonds.length} bonds · ${m.rings.length} rings · ${m.planes.length - m.rings.length} other planes · ${m.contacts.length} contact rows · ${m.pipi.length} π···π · ${m.chpi.length} X–H···π · ${m.yxpi.length} Y–X···π · ${(m.dha || m.hbonds).length} H-bond rows</div>`;
    if (m.warnings.length) h += '<h4>Notes</h4>' + m.warnings.map(w => `<div class="warn">${esc(w)}</div>`).join('');
    $('#tableWrap').innerHTML = h + '</div>';
  }
  $('#tableWrap').addEventListener('change', e => {
    const r = e.target.dataset.res; if (!r) return;
    if (e.target.checked) state.hiddenRes.delete(+r); else state.hiddenRes.add(+r);
    rebuild('keep');
  });

  /* ================= Detail box ================= */
  function findItem(id) {
    const m = state.model;
    const pre = id.match(/^[a-z]+/)[0];
    if (pre === 'cg') return { type: 'cg', r: cgRows(m).find(x => x.id === id) };
    const list = { dha: m.dha, hb: m.hbonds, chpi: m.chpi, yxpi: m.yxpi, pipi: m.pipi, cnt: m.contacts }[pre];
    return { type: pre, r: list ? list.find(x => x.id === id) : null };
  }
  function renderDetail() {
    const box = $('#detail');
    if (!state.model) return;
    if (cmpOn() && state.tab !== 'struct') { window.XtalCompare.renderDetail(); return; }
    const id = state.lastId || (state.sel.length === 1 ? state.sel[0] : null);
    if (!state.sel.length) { box.innerHTML = '<span class="muted">Click a row to show the interaction in the model. Ctrl/⌘-click or Shift-click selects several; ↑/↓ walk through the list.</span>'; return; }
    if (!id) { box.innerHTML = `<span class="muted">${state.sel.length} interactions selected.</span>`; return; }
    const { type, r } = findItem(id);
    if (!r) return;
    const m = state.model;
    const ring = n => m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.join('–') : '–';
    const sym = aru => { const c = codeOf(aru); return (c ? c + ': ' : '') + symText(aru); };
    const sup = aru => { const c = codeOf(aru); return c ? `<sup>${c}</sup>` : ''; };
    let title = '', rows = [];
    if (type === 'dha') { title = `${esc(r.D)}–${esc(r.H)}···${esc(r.A)}${sup(r.aru)}`; rows = [['Symmetry A', sym(r.aru)], ['D–H', r.dh_s + ' Å'], ['H···A', r.ha_s + ' Å'], ['D···A', r.da_s + ' Å'], ['∠D–H···A', r.dha_s + '°'], ['ΣvdW(H,A) / Δ', f(r.sumrad, 2) + ' / ' + f(r.del, 2) + ' Å'], ['Type', r.intra ? 'Intra' : 'inter'], ['In PLATON H-bond table', r.inPlaton ? 'yes' : 'no']]; }
    if (type === 'hb') { title = `${esc(r.D)}–${esc(r.H)}···${esc(r.A)}${sup(r.aru)}`; rows = [['Symmetry A', sym(r.aru)], ['D–H', r.dh_s + ' Å'], ['H···A', r.ha_s + ' Å'], ['D···A', r.da_s + ' Å'], ['∠D–H···A', r.dha_s + '°'], ['Type', r.typ || 'inter'], ['extra columns', r.extra || '–']]; }
    if (type === 'chpi') { title = `${esc(r.X)}–${esc(r.H)}···Cg${r.cgJ}${sup(r.aru)}`; rows = [['Cg' + r.cgJ, ring(r.cgJ)], ['Symmetry Cg', sym(r.aru)], ['H···Cg', r.hcg_s + ' Å'], ['H-Perp', f(r.hperp, 2) + ' Å'], ['γ', f(r.gamma, 2) + '°'], ['∠X–H···Cg', r.angle + '°'], ['X···Cg', r.xcg_s + ' Å'], ['X–H,π', r.xhpi + '°']]; }
    if (type === 'yxpi') { title = `${esc(r.Y)}–${esc(r.X)}···Cg${r.cgJ}${sup(r.aru)}`; rows = [['Cg' + r.cgJ, ring(r.cgJ)], ['Symmetry Cg', sym(r.aru)], ['X···Cg', r.xcg_s + ' Å'], ['X-Perp', f(r.xperp, 3) + ' Å'], ['γ', f(r.gamma, 2) + '°'], ['∠Y–X···Cg', r.angle_s + '°'], ['Y···Cg', r.ycg_s + ' Å'], ['Y–X,π', f(r.yxpi, 2) + '°']]; }
    if (type === 'pipi') { title = `Cg${r.cgI}···Cg${r.cgJ}${sup(r.aru)}`; rows = [['Cg' + r.cgI, ring(r.cgI)], ['Cg' + r.cgJ, ring(r.cgJ)], ['Symmetry J', sym(r.aru)], ['Cg···Cg', r.cgcg_s + ' Å'], ['α (dihedral)', r.alpha_s + '°'], ['β / γ', f(r.beta, 1) + '° / ' + f(r.gamma, 1) + '°'], ['CgI_Perp / CgJ_Perp', r.perpI_s + ' / ' + r.perpJ_s + ' Å'], ['Slippage', r.slip === null ? '– (only for α < 20°)' : f(r.slip, 3) + ' Å']]; }
    if (type === 'cnt') { title = `${esc(r.I)}···${esc(r.J)}${sup(r.aru)}`; rows = [['Symmetry J', sym(r.aru)], ['d', r.d_s + ' Å ' + (r.mark || '')], ['ΣvdW / Δ', f(r.sumrad, 2) + ' / ' + f(r.del, 2) + ' Å'], ['Class', r.cls], ['Angles', r.angles.map(a => '∠' + a.X + '–' + r.I + '···' + r.J + ' = ' + a.ang + '°').join('; ') || '–'], ['Type', r.intra ? 'Intra' : 'inter']]; }
    if (type === 'cg') { title = `Cg${r.n} (Residue ${r.res})`; rows = [['Ring atoms', r.atoms], ['fractional', r.frac.map(v => f(v, 5)).join(', ')], ['orthogonal (Å)', r.xyz.map(v => f(v, 4)).join(', ')], ['Source', r.src], ['π interactions', String(r.used)]]; }
    box.innerHTML = `<h4 style="color:${COL[type]}">${title}</h4><dl>${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  }

  /* ================= Scene ================= */
  const instCache = new Map();
  function instance(res, op) { // op: '1555' etc.
    const key = state.cur + '|' + res + '|' + op;
    if (instCache.has(key)) return instCache.get(key);
    const m = state.model, r = m.residues[res];
    if (!r) return null;
    const a = P.parseARU(op);
    const atoms = r.atoms.map(at => ({ src: at, p: op === '1555' ? at.xyz : P.mulMV(m.M, P.applyARU(m, at.frac, a)) }));
    const v = { res, op, atoms };
    instCache.set(key, v);
    return v;
  }
  const resOf = (aru, fallback) => { const a = P.parseARU(aru); return a && a.res ? a.res : fallback; };
  const xyzF = fr => P.mulMV(state.model.M, fr);
  function cgPos(n, aru) { const c = state.model.cg[n]; return aru && !P.isIdentity(aru) ? xyzF(P.applyARU(state.model, c.frac, P.parseARU(aru))) : c.xyz; }
  function atomPos(label, aru) {
    const a = state.model.atomByLabel[label]; if (!a) return null;
    return aru && !P.isIdentity(aru) ? xyzF(P.applyARU(state.model, a.frac, P.parseARU(aru))) : a.xyz;
  }
  function ringPts(n, aru) {
    const c = state.model.cg[n]; if (!c || !c.ring) return null;
    return c.ring.atoms.map(l => atomPos(l, aru)).filter(Boolean);
  }

  function geometry(id, G) {
    const { type, r } = findItem(id); if (!r) return;
    const m = state.model, col = COL[type];
    const addInst = (res, op) => { G.inst.push({ res, op }); codeFor(op, G); };
    const hl = (label, op) => G.hl.set(label + '|' + (op || '1555'), col);
    const ringHL = (n, aru) => { const pts = ringPts(n, aru); if (pts) G.rings.push({ pts, color: col, alpha: 0.28 }); };
    const marker = (n, aru) => { const p = cgPos(n, aru); G.markers.push({ p, color: col, label: 'Cg' + n, sup: codeFor(opOf(aru), G), r: 0.2 }); G.focus.push(p); return p; };

    if (type === 'dha') {
      const D = m.atomByLabel[r.D], A = m.atomByLabel[r.A];
      addInst(D.res, '1555'); addInst(resOf(r.aru, A.res), opOf(r.aru));
      const pH = atomPos(r.H), pA = xyzF(r.fracJ), pD = atomPos(r.D);
      G.dashes.push({ p1: pH, p2: pA, color: col, text: r.ha_s + ' Å' });
      G.dashes.push({ p1: pD, p2: pA, color: col, dash: [2, 3], width: 1.3 });
      hl(r.D); hl(r.H); hl(r.A, opOf(r.aru));
      G.focus.push(pD, pH, pA);
    }
    if (type === 'hb') {
      const D = m.atomByLabel[r.D], A = m.atomByLabel[r.A];
      addInst(D.res, '1555'); addInst(resOf(r.aru, A.res), opOf(r.aru));
      const pH = atomPos(r.H), pA = atomPos(r.A, r.aru);
      G.dashes.push({ p1: pH, p2: pA, color: col, text: r.ha_s + ' Å' });
      hl(r.D); hl(r.H); hl(r.A, opOf(r.aru));
      G.focus.push(atomPos(r.D), pH, pA);
    }
    if (type === 'chpi' || type === 'yxpi') {
      const a1 = type === 'chpi' ? r.X : r.Y, a2 = type === 'chpi' ? r.H : r.X;
      const A1 = m.atomByLabel[a1];
      addInst(A1.res, '1555');
      addInst(resOf(r.aru, m.cg[r.cgJ].res), opOf(r.aru));
      ringHL(r.cgJ, r.aru);
      const pc = marker(r.cgJ, r.aru);
      const p2 = atomPos(a2);
      G.dashes.push({ p1: p2, p2: pc, color: col, text: (type === 'chpi' ? r.hcg_s : r.xcg_s) + ' Å' });
      hl(a1); hl(a2);
      G.focus.push(atomPos(a1), p2);
    }
    if (type === 'pipi') {
      addInst(r.resI, '1555');
      addInst(resOf(r.aru, m.cg[r.cgJ].res), opOf(r.aru));
      ringHL(r.cgI, ''); ringHL(r.cgJ, r.aru);
      const pI = marker(r.cgI, ''), pJ = marker(r.cgJ, r.aru);
      G.dashes.push({ p1: pI, p2: pJ, color: col, text: r.cgcg_s.replace(/\(\d+\)/, '') + ' Å' });
      // Perpendicular from Cg(J) onto plane I → shows the slippage
      const pl = m.cg[r.cgI].ring && m.cg[r.cgI].ring.plane;
      if (pl && state.sel.length <= 3) {
        const n = [pl[0], pl[1], pl[2]], ln = Math.hypot(...n);
        const dist = (n[0] * pJ[0] + n[1] * pJ[1] + n[2] * pJ[2] - pl[3]) / ln;
        const foot = [pJ[0] - dist * n[0] / ln, pJ[1] - dist * n[1] / ln, pJ[2] - dist * n[2] / ln];
        G.dashes.push({ p1: pJ, p2: foot, color: col, dash: [2, 3], width: 1.3 });
        G.dashes.push({ p1: pI, p2: foot, color: col, dash: [2, 3], width: 1.3 });
      }
    }
    if (type === 'cnt') {
      const I = m.atomByLabel[r.I], J = m.atomByLabel[r.J];
      addInst(I.res, '1555'); addInst(resOf(r.aru, J.res), opOf(r.aru));
      const pI = xyzF(r.fracI), pJ = xyzF(r.fracJ);
      G.dashes.push({ p1: pI, p2: pJ, color: col, text: r.d_s.replace(/\(\d+\)/, '') + ' Å' });
      hl(r.I); hl(r.J, opOf(r.aru));
      G.focus.push(pI, pJ);
    }
    if (type === 'cg') {
      addInst(r.res, '1555');
      ringHL(r.n, '');
      marker(r.n, '');
      (ringPts(r.n, '') || []).forEach(p => G.focus.push(p));
    }
  }

  // Symmetry codes I, II, III … in the order the operations first appear in the selection
  function codeFor(op, G) {
    if (!op || op === '1555') return '';
    if (!G.ops.has(op)) G.ops.set(op, G.ops.size + 1);
    return roman(G.ops.get(op));
  }

  /* Scene of the current model, selection and options (no drawing) */
  function buildScene() {
    const m = state.model, o = state.opts;
    const G = { inst: [], dashes: [], rings: [], markers: [], hl: new Map(), focus: [], ops: new Map() };
    state.sel.forEach(id => geometry(id, G));
    state.codes = G.ops;
    const crowded = state.sel.length > 15;
    if (crowded) G.dashes.forEach(d => { d.text = null; });

    // Instances: base = visible residues of the asymmetric unit
    const inst = new Map();
    Object.keys(m.residues).forEach(r => { r = +r; if (!state.hiddenRes.has(r)) inst.set(r + '|1555', { res: r, op: '1555', ghost: false }); });
    G.inst.forEach(i => { const k = i.res + '|' + i.op; if (!inst.has(k)) inst.set(k, { res: i.res, op: i.op, ghost: i.op !== '1555' }); });

    if (o.allCg) {
      m.rings.forEach(p => {
        if (state.hiddenRes.has(p.res) || !m.cg[p.nr]) return;
        if (G.markers.some(x => x.label === 'Cg' + p.nr && !x.sup)) return;
        G.markers.push({ p: m.cg[p.nr].xyz, color: COL.cg, label: 'Cg' + p.nr, r: 0.17 });
      });
    }

    const atoms = [], bonds = [];
    let instNo = 0;   // 'each molecule' scheme: the molecules of the asymmetric unit first, then the symmetry copies
    for (const i of inst.values()) {
      const I = instance(i.res, i.op); if (!I) continue;
      const map = new Map();
      const sup = codeFor(i.op, G);
      // colour scheme: one colour per molecule of the asymmetric unit, or per symmetry copy
      const mc = o.colors === 'molecule' ? PAL[(instNo++) % PAL.length]
        : o.colors === 'symmetry' && i.op !== '1555' ? symColor(G.ops.get(i.op)) : null;
      const colorOf = el => !mc ? null : el === 'H' ? (o.carbonOnly ? null : tint(mc, 0.55)) : (o.carbonOnly && el !== 'C') ? null : mc;
      I.atoms.forEach(({ src, p }) => {
        const hlc = G.hl.get(src.label + '|' + i.op);
        if (!o.H && src.el === 'H' && !hlc) return;
        if (o.disorder === 'major' && src.dis === '<' && !hlc) return;
        if (o.disorder === 'minor' && src.dis === '>' && !hlc) return;
        const el = m.elements[src.el] || {};
        const showLabel = hlc ? (o.labels !== 'none' && !crowded) : o.labels === 'all' ? true : o.labels === 'hetero' ? (src.el !== 'C' && src.el !== 'H') : false;
        map.set(src.index, atoms.length);
        atoms.push({
          p, el: src.el, color: colorOf(src.el), label: src.label, labelText: src.label, labelSup: sup, cov: el.cov, vdw: el.vdw,
          ghost: i.ghost, hl: hlc || null, showLabel, src, op: i.op, res: i.res
        });
      });
      m.bonds.forEach(b => {
        const a = map.get(b.a), c = map.get(b.b);
        if (a !== undefined && c !== undefined) bonds.push({ a, b: c });
      });
    }

    const lines = [];
    if (o.cell) {
      const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1]].map(xyzF);
      const E = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]];
      const axc = ['#d33', '#3a3', '#33d'];
      E.forEach(([a, b], k) => lines.push({ p1: C[a], p2: C[b], color: k < 3 ? axc[k] : viewer.opts.fgMuted, width: k < 3 ? 2 : 1 }));
    }

    const legend = [...G.ops.entries()].map(([op, n]) => ({ code: roman(n), text: prettySym(P.aruText(m, op)) + '   [' + op + ']', color: o.colors === 'symmetry' ? symColor(n) : null }));
    return { scene: { atoms, bonds, dashes: G.dashes, rings: G.rings, markers: G.markers, lines, legend }, G, atoms };
  }

  function rebuild(fitAll) {
    const m = state.model; if (!m) return;
    const o = state.opts;
    viewer.opts.style = o.style;
    viewer.opts.ghostFade = o.colors === 'element' || o.colors === 'shift' ? 0.42 : 0.15;   // coloured copies stay recognisable
    const { scene, G, atoms } = buildScene();
    viewer.setScene(scene);
    if (window.AtomStyle) window.AtomStyle.sync();   // element list / active style of the atom style panel
    if (window.XtalCompare && window.XtalCompare.afterRebuild) window.XtalCompare.afterRebuild();   // 2nd structure (side by side / overlay)

    if (fitAll === 'keep') return;   // display options only: keep zoom, centre and orientation
    if (fitAll) viewer.fit(atoms.filter(a => !a.ghost).map(a => a.p), false);
    else if (state.sel.length && o.autoFit && G.focus.length) viewer.fit(G.focus.filter(Boolean), true, 6);
  }

  /* Scene of another loaded file with its own selection (comparison): the state is switched
     to that file only while the scene is built, then everything is restored. */
  function sceneOf(idx, sel) {
    const keep = { cur: state.cur, model: state.model, sel: state.sel, lastId: state.lastId, codes: state.codes };
    try {
      state.cur = idx; state.model = state.files[idx].model; prepModel(state.model);
      state.sel = sel || []; state.lastId = null;
      return buildScene();
    } finally {
      state.cur = keep.cur; state.model = keep.model; state.sel = keep.sel; state.lastId = keep.lastId; state.codes = keep.codes;
    }
  }

  /* ================= Toolbar ================= */
  function syncToolbar() {
    const o = state.opts;
    $$('#segStyle [data-style]').forEach(b => b.classList.toggle('on', b.dataset.style === o.style));
    $('#optLabels').value = o.labels; $('#optDisorder').value = o.disorder;
    $('#optColors').value = o.colors; $('#optCarbon').checked = o.carbonOnly; $('#optCarbon').disabled = o.colors === 'element' || o.colors === 'shift';
    const sh = $('#optColors option[value="shift"]');
    if (sh) sh.disabled = !(window.XtalCompare && window.XtalCompare.canShift());
    $('#optH').checked = o.H; $('#optCg').checked = o.allCg; $('#optCell').checked = o.cell;
    $('#optAutoFit').checked = o.autoFit;
  }
  $('#segStyle').addEventListener('click', e => {
    const b = e.target.closest('[data-style]'); if (!b) return;
    state.opts.style = b.dataset.style; syncToolbar(); rebuild('keep');
  });
  const bindOpt = (sel, key) => $(sel).addEventListener('change', e => {
    state.opts[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    rebuild('keep');
  });
  bindOpt('#optLabels', 'labels');
  $('#optColors').addEventListener('change', e => { state.opts.colors = e.target.value; syncToolbar(); rebuild('keep'); renderTable(); });
  $('#optCarbon').addEventListener('change', e => { state.opts.carbonOnly = e.target.checked; rebuild('keep'); });
  bindOpt('#optDisorder', 'disorder');
  bindOpt('#optH', 'H');
  bindOpt('#optCg', 'allCg');
  bindOpt('#optCell', 'cell');
  $('#optAutoFit').addEventListener('change', e => { state.opts.autoFit = e.target.checked; });
  $$('[data-view]').forEach(b => b.addEventListener('click', () => {
    const m = state.model; if (!m) return;
    const M = m.M;
    const col = j => [M[0][j], M[1][j], M[2][j]];
    const v = b.dataset.view;
    if (v === 'a') viewer.lookAlong(col(0), [0, 0, 1]);
    if (v === 'b') viewer.lookAlong(col(1), [0, 0, 1]);
    if (v === 'c') viewer.lookAlong([0, 0, 1], col(1));
  }));
  // "More" popover
  $('#btnMore').addEventListener('click', e => {
    e.stopPropagation();
    const pop = $('#morePop'), show = pop.hidden;
    pop.hidden = !show; $('#btnMore').setAttribute('aria-expanded', String(show));
  });
  const closePop = () => { $('#morePop').hidden = true; $('#btnMore').setAttribute('aria-expanded', 'false'); };
  document.addEventListener('click', e => { if (!e.target.closest('.pop-wrap')) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#morePop').hidden) { closePop(); e.stopImmediatePropagation(); } }, true);
  $('#btnFit').addEventListener('click', () => { if (!state.model) return; viewer.fit(viewer.scene.atoms.map(a => a.p), true); });

  /* Tooltip */
  const tip = $('#tooltip');
  viewer.onHover = (h, e) => {
    if (!h) { tip.hidden = true; return; }
    const a = h.atom;
    if (a.ovl) {   // atom of the second structure (comparison overlay / side by side)
      tip.innerHTML = `<b>${esc(a.label)}${a.labelSup ? `<sup>${a.labelSup}</sup>` : ''}</b> · ${esc(a.el)} · <span class="muted">${esc(a.ovl)}</span>`;
      tip.hidden = false;
      const bx0 = e.target.getBoundingClientRect();
      tip.style.left = (e.clientX - bx0.left + 14) + 'px'; tip.style.top = (e.clientY - bx0.top + 14) + 'px';
      return;
    }
    const sym = a.op === '1555' ? 'x, y, z' : (a.labelSup ? a.labelSup + ': ' : '') + prettySym(P.aruText(state.model, a.op)) + ' [' + a.op + ']';
    tip.innerHTML = `<b>${esc(a.label)}${a.labelSup ? `<sup>${a.labelSup}</sup>` : ''}</b> · ${esc(a.el)} · Residue ${a.res}${a.src.dis ? ' · disorder ' + esc(a.src.dis) + ' (SOF ' + esc(a.src.sof) + ')' : ''}<br><span class="muted">${esc(sym)}</span>`;
    tip.hidden = false;
    const bx = e.target.getBoundingClientRect();
    let x = e.clientX - bx.left + 14, y = e.clientY - bx.top + 14;
    if (x + 260 > bx.width) x -= 280;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  };
  viewer.onPick = (h) => {
    if (!h || state.tab !== 'cnt') return;
    // Click on an atom in the Contacts tab: set the search to that atom
    state.filters.cnt.q = h.atom.label;
    renderFilters(); renderTabs(); renderTable();
  };

  /* ================= Session ================= */
  function sessionData() {
    return {
      app: 'XtalContacts', version: 1, saved: new Date().toISOString(),
      files: state.files.map(f => ({ name: f.name, text: f.text })),
      current: state.cur, tab: state.tab, filters: state.filters, sort: state.sort,
      sel: state.sel, lastId: state.lastId, opts: state.opts, hiddenRes: [...state.hiddenRes],
      view: { R: viewer.R, center: viewer.center, scale: viewer.scale, pan: viewer.pan },
      look: viewer.opts.look,
      compare: window.XtalCompare ? window.XtalCompare.save() : null,
      theme: document.documentElement.dataset.theme || 'auto'
    };
  }
  $('#btnSession').addEventListener('click', () => {
    if (!state.model) return;
    const name = (state.files[state.cur].name || 'session').replace(/\.(cif|lis|txt)$/i, '');
    download(new Blob([JSON.stringify(sessionData())], { type: 'application/json' }), name + '.xtal.json');
  });
  async function restoreSession(d) {
    // An exported atom style (.xtal-style.json) dropped or opened like a session
    if (d && d.app === 'XtalContacts' && d.kind === 'atom-style' && window.AtomStyle) { window.AtomStyle.importLook(d); return; }
    if (!d || d.app !== 'XtalContacts' || !Array.isArray(d.files)) { alert('This JSON file is not an XtalContacts session.'); return; }
    $('#busy').hidden = false;
    await nextFrame();
    const files = [];
    for (const f of d.files) {
      try { files.push({ name: f.name, text: f.text, model: computeModel(f.text, f.name) }); } catch (err) { alert('Error in session file ' + f.name + ':\n' + err.message); }
    }
    $('#busy').hidden = true;
    if (!files.length) return;
    if (window.XtalCompare && window.XtalCompare.active()) window.XtalCompare.exit(true);
    state.files = files;
    instCache.clear();
    Object.assign(state.opts, d.opts || {});
    if (d.look && window.AtomStyle) window.AtomStyle.setLook(Object.assign({}, d.look, d.look.fade === undefined && d.opts && d.opts.fog === false ? { fade: 0 } : {}), true);
    syncToolbar();
    selectFile(Math.max(0, Math.min(files.length - 1, d.current | 0)));
    state.filters = clone(DEFAULT_FILTERS);
    Object.keys(d.filters || {}).forEach(k => { if (state.filters[k]) Object.assign(state.filters[k], d.filters[k]); });
    state.sort = d.sort || {};
    state.tab = TABS.some(t => t.id === d.tab) ? d.tab : 'hb';
    state.hiddenRes = new Set(d.hiddenRes || []);
    state.sel = (d.sel || []).filter(id => { try { return !!findItem(id).r; } catch (e) { return false; } });
    state.lastId = state.sel.indexOf(d.lastId) >= 0 ? d.lastId : null;
    renderTabs(); renderPanel();
    rebuild(false); renderTable(); renderDetail();
    if (d.compare && window.XtalCompare) window.XtalCompare.restore(d.compare);
    if (d.view && d.view.R) {
      cancelAnimationFrame(viewer._anim);
      viewer.R = d.view.R; viewer.center = d.view.center; viewer.scale = d.view.scale; viewer.pan = d.view.pan;
      viewer.draw();
    }
  }

  /* ================= Resizable split ================= */
  (function () {
    const g = $('#gutter'), lay = document.querySelector('.layout');
    if (!g) return;
    const narrow = () => window.matchMedia('(max-width: 900px)').matches;
    try {
      const v = localStorage.getItem(LS + 'split'), w = localStorage.getItem(LS + 'splitv');
      if (v) lay.style.setProperty('--split', v);
      if (w) lay.style.setProperty('--splitv', w);
    } catch (e) { /* storage unavailable */ }
    g.addEventListener('pointerdown', e => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('drag');
      const move = ev => {
        const r = lay.getBoundingClientRect();
        if (narrow()) {
          const px = Math.max(180, Math.min(r.height - 160, ev.clientY - r.top));
          lay.style.setProperty('--splitv', px + 'px');
        } else {
          const pct = Math.max(20, Math.min(80, (ev.clientX - r.left) / r.width * 100));
          lay.style.setProperty('--split', pct.toFixed(1) + '%');
        }
      };
      const up = () => {
        g.classList.remove('drag');
        g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
        try { localStorage.setItem(LS + 'split', lay.style.getPropertyValue('--split')); localStorage.setItem(LS + 'splitv', lay.style.getPropertyValue('--splitv')); } catch (e2) { /* ignore */ }
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
    });
    g.addEventListener('dblclick', () => { lay.style.removeProperty('--split'); lay.style.removeProperty('--splitv'); try { localStorage.removeItem(LS + 'split'); localStorage.removeItem(LS + 'splitv'); } catch (e) { /* ignore */ } });
  })();

  /* ================= Helpers ================= */
  function esc(t) { return String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  showEmpty();

  /* API for export.js and tests */
  window.__app = {
    state, viewer, P, TABS, COLS, COL, filtered, findItem, cgRows, symText, prettySym, roman, opOf, esc, download, isIntra,
    currentFile: () => state.files[state.cur],
    baseName: () => state.cur >= 0 ? state.files[state.cur].name.replace(/\.(cif|lis|txt)$/i, '') : 'xtalcontacts',
    colHead, sessionData, restoreSession, rebuild, selectFile, sceneOf, prepModel, renderTabs, renderPanel, renderChips, renderInfo, renderFilters, renderDetail,
    loadText: (text, name) => { state.files.push({ name, text, model: computeModel(text, name) }); selectFile(state.files.length - 1); }
  };
})();
