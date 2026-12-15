/* XtalContacts – compare mode: two loaded structures (phase 1: same space group and setting).
 * In compare mode the normal tabs (H-bonds, X–H···π, Y–X···π, π···π, Contacts, Cg / Rings,
 * Structure) show A, B, Δ and Δ/σ with the same filters as in single mode; Overview, Bonds,
 * Angles and Shifts are added. The calculation lives in compare-core.js (CompareCore); this
 * file is the mode: entering/leaving, the compare bar, tables, selection, 3D (side by side,
 * overlay, colour by shift) and the interface for the export dialog and the session.
 * Global: XtalCompare
 */
(function () {
  'use strict';
  const A = window.__app, CC = window.CompareCore;
  if (!A || !CC) return;
  const $ = s => document.querySelector(s);
  const esc = A.esc, st = A.state;

  /* ---------- kinds of tables ---------- */
  const TYPES = [
    { id: 'hb', name: 'H-bonds', title: 'Hydrogen-bond geometry (Å, °)', head: 'D–H···A', fig: 'hydrogen bonds' },
    { id: 'chpi', name: 'X–H···π', title: 'X–H···π interactions (Å, °)', head: 'X–H···Cg', fig: 'X–H···π interactions' },
    { id: 'yxpi', name: 'Y–X···π', title: 'Y–X···π interactions (Å, °)', head: 'Y–X···Cg', fig: 'Y–X···π interactions' },
    { id: 'pipi', name: 'π···π', title: 'π···π interactions (Å, °)', head: 'Cg(I)···Cg(J)', fig: 'π···π interactions' },
    { id: 'cnt', name: 'Contacts', title: 'Short intermolecular contacts (Å)', head: 'I···J', fig: 'short contacts' }
  ];
  const OTHER = [
    { id: 'cg', name: 'Cg / Rings', title: 'Ring centroids: shift of the centroid and tilt of the ring plane', head: 'Cg', fig: 'ring centroids' },
    { id: 'bond', name: 'Bonds', title: 'Bond lengths (Å)', head: 'Bond', fig: 'bonds' },
    { id: 'angle', name: 'Angles', title: 'Bond angles (°)', head: 'Angle', fig: 'angles' },
    { id: 'shift', name: 'Shifts', title: 'Atom shifts after superposition (Å)', head: 'Atom', fig: 'atom shifts' }
  ];
  const TAB_ORDER = ['overview', 'hb', 'chpi', 'yxpi', 'pipi', 'cnt', 'cg', 'bond', 'angle', 'shift', 'struct'];
  const isInt = id => TYPES.some(t => t.id === id);
  const isGeo = id => id === 'bond' || id === 'angle' || id === 'shift';
  const typeOf = id => TYPES.find(t => t.id === id) || OTHER.find(t => t.id === id);
  const HL = '#e0218a';                                    // highlight of bonds / angles / atoms / rings
  const OVL = '#f28e2b', OVL_H = '#f9c99b';                // colour of B in the overlay
  const GRAD = [[0, [59, 111, 216]], [0.5, [242, 196, 67]], [1, [215, 48, 31]]];   // shift: blue → yellow → red

  /* ---------- state of the mode ---------- */
  const C = {
    on: false, a: null, b: null,
    shows: {}, thr: 3, plots: {}, view3d: 'side',   // shows / plots: All · Significant · Only A · Only B and Table · Plot, per tab
    geoH: false, geoEls: {}, geoRes: 'all',   // element filter per tab (bond type, angle centre, element)
    sel: [], last: null, sorts: {}
  };
  let chkCache = null, shiftCache = null, frameCache = null;
  const pairCache = new Map();
  function resetCaches() { chkCache = null; shiftCache = null; frameCache = null; pairCache.clear(); }

  const base = f => f.name.replace(/\.(cif|lis|txt)$/i, '');
  const tempOf = f => { const t = f.model.temp; return t && t !== 'K' ? t.replace(/K$/, ' K') : ''; };
  function labels() {
    const ta = tempOf(C.a), tb = tempOf(C.b);
    if (ta && tb && ta !== tb) return [ta, tb];
    const na = base(C.a), nb = base(C.b);
    return na !== nb ? [na, nb] : ['A', 'B'];
  }
  function checkOf(a, b) {
    if (chkCache && chkCache.a === a && chkCache.b === b) return chkCache.res;
    A.prepModel(a.model); A.prepModel(b.model);
    const res = CC.check(a.model, b.model);
    res.identical = a.text === b.text;
    chkCache = { a, b, res };
    return res;
  }
  const check = () => checkOf(C.a, C.b);
  const ok = () => C.on && C.a && C.b && check().ok;
  const canGeo = () => ok() && C.a.model.source === 'cif' && C.b.model.source === 'cif';
  const idx = f => st.files.indexOf(f);
  /* "atom shift (compare)" in the app's colour dropdown: selectable only in compare mode with two CIFs */
  const byShift = () => st.opts.colors === 'shift' && canGeo();
  function syncColours() {
    const opt = document.querySelector('#optColors option[value="shift"]');
    if (opt) opt.disabled = !canGeo();
    if (st.opts.colors === 'shift' && !canGeo()) {
      st.opts.colors = 'element';
      document.querySelector('#optColors').value = 'element';
      document.querySelector('#optCarbon').disabled = true;
    }
  }

  /* ---------- rows of a table ---------- */
  function pairOf(type) {
    const sig = isInt(type) ? JSON.stringify(st.filters[type]) : '';
    const hit = pairCache.get(type);
    if (hit && hit.sig === sig) return hit.data;
    let data;
    const res = check();
    if (isInt(type)) data = CC.pair(type, C.a.model, C.b.model, res, (t, m) => A.filtered(t, m));
    else if (type === 'cg') data = { rows: CC.cgRows(C.a.model, C.b.model, res, frameFor(defaultRef())), metrics: [] };
    else if (type === 'shift') {
      const sh = shiftInfo();
      data = { rows: sh.list.map(x => ({ key: 'shift:' + x.label, type: 'shift', label: x.label, atoms: [x.label], res: x.res, els: [x.el], hasH: x.el === 'H' || x.el === 'D', d: x.d, status: 'both', m: [] })), metrics: [] };
    } else data = { rows: CC.geomRows(type, C.a.model, C.b.model), metrics: CC.GEOM[type].metrics };
    pairCache.set(type, { sig, data });
    return data;
  }
  function defaultRef() { const res = check(); return (C.a.model.atoms.find(a => a.el !== 'H' && res.T[a.label]) || {}).label; }
  function frameFor(ref) {
    const key = ref + '|' + idx(C.a) + '|' + idx(C.b);
    if (frameCache && frameCache.key === key && frameCache.a === C.a && frameCache.b === C.b) return frameCache.fr;
    const fr = CC.frameBtoA(C.a.model, C.b.model, check(), ref);
    frameCache = { key, a: C.a, b: C.b, fr };
    return fr;
  }
  function shiftInfo() {
    if (shiftCache && shiftCache.a === C.a && shiftCache.b === C.b) return shiftCache;
    const fr = frameFor(defaultRef());
    const list = CC.shifts(C.a.model, C.b.model, check(), fr).sort((x, y) => y.d - x.d);
    const heavy = list.filter(x => x.el !== 'H').map(x => x.d).sort((x, y) => x - y);
    const p95 = heavy.length ? heavy[Math.min(heavy.length - 1, Math.floor(heavy.length * 0.95))] : 0.1;
    const hv = list.filter(x => x.el !== 'H');
    shiftCache = {
      a: C.a, b: C.b, list, fr, map: new Map(list.map(x => [x.label, x.d])),
      dmax: Math.max(0.05, Math.ceil(p95 / 0.05) * 0.05),
      mean: hv.length ? hv.reduce((t, x) => t + x.d, 0) / hv.length : 0, top: hv[0] || null
    };
    return shiftCache;
  }
  function gradColour(t) {
    t = Math.max(0, Math.min(1, t));
    let i = 0; while (i < GRAD.length - 2 && t > GRAD[i + 1][0]) i++;
    const [t0, c0] = GRAD[i], [t1, c1] = GRAD[i + 1], f = (t - t0) / (t1 - t0);
    return '#' + c0.map((v, k) => Math.round(v + (c1[k] - v) * f).toString(16).padStart(2, '0')).join('');
  }
  const elOrder = (x, y) => { const o = e => e === 'C' ? 1 : e === 'H' ? 2 : 0; return o(x) - o(y) || x.localeCompare(y); };
  const elKey = r => r.type === 'bond' ? r.els.slice().sort(elOrder).join('–') : r.type === 'angle' ? r.els[1] : r.els[0];
  const geoEl = t => C.geoEls[t] || 'all';
  function geoFilter(rows, t) {
    if (!C.geoH) rows = rows.filter(r => !r.hasH);
    if (C.geoRes !== 'all') rows = rows.filter(r => String(r.res) === C.geoRes);
    if (geoEl(t) !== 'all') rows = rows.filter(r => elKey(r) === geoEl(t));
    return rows;
  }
  const showOf = t => C.shows[t] || 'all';
  const sigOf = r => { const k = (r.m || []).findIndex(x => x.sig !== null); return k < 0 ? null : r.m[k].sig; };
  const mainIdx = metrics => Math.max(0, metrics.findIndex(m => m.sig));

  /* Rows as shown: filters of the mode (show, geometry) and the sort of the column headers */
  function shownRows(type) {
    const data = pairOf(type);
    let rows = data.rows;
    if (isGeo(type)) rows = geoFilter(rows, type);
    if (type !== 'cg' && type !== 'shift') {
      const sh = showOf(type);
      if (sh === 'sig') rows = rows.filter(r => (sigOf(r) || 0) >= C.thr);
      if (sh === 'A') rows = rows.filter(r => r.status === 'A');
      if (sh === 'B') rows = rows.filter(r => r.status === 'B');
    }
    const so = C.sorts[type];
    if (so) {
      const val = sortVal(type, so.k, data.metrics);
      rows = rows.slice().sort((x, y) => {
        const a = val(x), b = val(y);
        if (a === null && b === null) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        return (typeof a === 'string' ? a.localeCompare(b, undefined, { numeric: true }) : a - b) * so.dir;
      });
    }
    return { rows, metrics: data.metrics, all: data.rows };
  }
  function sortVal(type, k, metrics) {
    if (k === 'label') return r => r.label;
    if (k === 'res') return r => r.res;
    if (k === 'sig') return r => sigOf(r);
    if (k === 'status') return r => r.status;
    if (type === 'shift' && k === 'd') return r => r.d;
    if (type === 'cg') return r => r[k] === undefined ? null : r[k];
    const m = /^([abd])(\d)$/.exec(k);
    if (m) {
      const i = +m[2];
      return r => { const x = r.m[i]; if (!x) return null; const v = m[1] === 'a' ? x.a : m[1] === 'b' ? x.b : null; return m[1] === 'd' ? (x.delta === null ? null : Math.abs(x.delta)) : (v && v.v !== null ? v.v : null); };
    }
    return () => null;
  }

  /* ---------- formatting ---------- */
  const minus = (t, ch) => String(t).replace(/-/g, ch || '–');
  const sgn = (v, d) => v === null || v === undefined ? '' : (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
  const dDec = mt => Math.max(mt.d, 1);
  function symOf(o, m) {
    if (!o) return '?';
    if (CC.isIdent(o)) return 'x, y, z';
    const aru = CC.aruOf(m, o);
    return minus(CC.opText(o)) + (aru ? ' [' + aru + ']' : '');
  }
  function valCell(v, side, geo) {
    if (!v || v.s === '') return '<td class="num na">–</td>';
    const cls = v.calc ? 'calc' : side && !side.pass ? 'fail' : '';
    const tip = v.calc ? 'Calculated from the coordinates (not in the list of this structure)' : side && !side.pass ? (geo ? 'Not bonded in this structure (beyond the bond limit)' : 'Listed, but does not meet the current criteria') : '';
    return `<td class="num ${cls}"${tip ? ` title="${tip}"` : ''}>${esc(v.s)}</td>`;
  }
  const segC = (key, opts, cur) => `<div class="seg">${opts.map(([v, t]) => `<button type="button" data-cs="${key}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;

  /* ================= entering and leaving ================= */
  function pickDefault() {
    const F = st.files, cur = F[st.cur] || F[0];
    const T = f => parseFloat(f.model.temp) || 0;
    let best = null;
    for (const f of F) {
      if (f === cur) continue;
      const good = checkOf(cur, f).ok;
      if (!best || (good && !best.good)) best = { f, good };
      if (good) break;
    }
    return T(cur) <= T(best.f) ? [cur, best.f] : [best.f, cur];
  }
  /* Small dialog: choose A and B, see the check, start */
  let dlg = null;
  function openPicker() {
    if (st.files.length < 2) return;
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.className = 'dlg dlg-sm'; dlg.id = 'cmpDlg';
      document.body.appendChild(dlg);
      dlg.addEventListener('change', () => pickerBody());
      dlg.addEventListener('click', e => {
        if (e.target === dlg) { dlg.close(); return; }
        const b = e.target.closest('[data-pk]'); if (!b) return;
        const sa = dlg.querySelector('[data-p="a"]'), sb = dlg.querySelector('[data-p="b"]');
        if (b.dataset.pk === 'swap') { const t = sa.value; sa.value = sb.value; sb.value = t; pickerBody(); }
        if (b.dataset.pk === 'cancel') dlg.close();
        if (b.dataset.pk === 'go') { dlg.close(); enter(st.files[+sa.value], st.files[+sb.value]); }
      });
    }
    const [a, b] = C.a && C.b && idx(C.a) >= 0 && idx(C.b) >= 0 ? [C.a, C.b] : pickDefault();
    const opts = f => st.files.map((x, i) => `<option value="${i}" ${x === f ? 'selected' : ''}>${esc(base(x))}${tempOf(x) ? ' · ' + tempOf(x) : ''}</option>`).join('');
    dlg.innerHTML = `<div class="dlg-head"><h3>Compare structures</h3></div>
      <div class="pk-body">
        <div class="pk-row"><label>A <select data-p="a">${opts(a)}</select></label>
          <button type="button" class="btn sm ghost icon" data-pk="swap" title="Swap A and B">⇄</button>
          <label>B <select data-p="b">${opts(b)}</select></label></div>
        <div id="pkCheck"></div>
      </div>
      <div class="dlg-foot"><span class="grow"></span><button type="button" class="btn" data-pk="cancel">Cancel</button><button type="button" class="btn primary" data-pk="go">Compare</button></div>`;
    pickerBody();
    dlg.showModal();
  }
  function pickerBody() {
    const ia = +dlg.querySelector('[data-p="a"]').value, ib = +dlg.querySelector('[data-p="b"]').value;
    const box = dlg.querySelector('#pkCheck'), go = dlg.querySelector('[data-pk="go"]');
    if (ia === ib) { box.innerHTML = '<p class="muted">Choose two different files.</p>'; go.disabled = true; return; }
    go.disabled = false;
    const res = checkOf(st.files[ia], st.files[ib]);
    box.innerHTML = `<p>${res.ok ? '<span class="cmp-badge ok">● Same structure</span>' : '<span class="cmp-badge bad">● Not comparable</span>'}</p>
      <ul class="cmp-check">${res.items.map(i => `<li class="${i.ok ? 'ok' : 'bad'}"><b>${i.ok ? '✓' : '✗'}</b> ${esc(i.text)} <span class="muted">– ${i.id === 'sg' ? sgPairOf(st.files[ia], st.files[ib]) : esc(i.detail)}</span></li>`).join('')}</ul>
      ${res.ok ? '' : '<p class="muted">The comparison will show the overview only (why the two cannot be compared).</p>'}`;
  }
  const sgPairOf = (a, b) => [a, b].map(f => A.P.sgHTML(f.model.spaceGroupHM || f.model.spaceGroup || '?')).join(' / ');
  function enter(a, b) {
    C.on = true; C.a = a; C.b = b;
    resetCaches();
    C.sel = []; C.last = null;
    st.sel = []; st.lastId = null;
    st.tab = 'overview';
    if (st.files[st.cur] !== C.a) A.selectFile(idx(C.a));
    else refreshAll();
  }
  function exit(quiet) {
    C.on = false; C.sel = []; C.last = null;
    st.sel = []; st.lastId = null;
    if (!A.TABS.some(t => t.id === st.tab)) st.tab = 'hb';
    applyLayout(); tools();
    if (!quiet) refreshAll();
  }
  function refreshAll() {
    A.renderChips(); A.renderInfo(); A.renderTabs(); A.renderPanel();
    tools();
    A.rebuild('keep');
    if (!C.on) A.renderDetail();
  }
  function setPair(a, b) {
    C.a = a; C.b = b; resetCaches();
    C.sel = []; C.last = null; st.sel = []; st.lastId = null;
    if (!ok() && st.tab !== 'struct') st.tab = 'overview';
    if (st.files[st.cur] !== C.a && st.files[st.cur] !== C.b) A.selectFile(idx(C.a));
    else refreshAll();
  }

  /* ================= bar, chips, tabs, toolbar ================= */
  function renderBar(el) {
    const res = check(), [la, lb] = labels();
    const opts = f => st.files.map((x, i) => `<option value="${i}" ${x === f ? 'selected' : ''}>${esc(base(x))}${tempOf(x) ? ' · ' + tempOf(x) : ''}</option>`).join('');
    el.hidden = false;
    el.classList.add('cmp-bar');
    el.innerHTML = `<span class="cmp-tag">⇄ Compare</span>
      <label><b>A</b> <select data-cb="a">${opts(C.a)}</select></label>
      <button type="button" class="btn sm ghost icon" data-cb="swap" title="Swap A and B">⇄</button>
      <label><b>B</b> <select data-cb="b">${opts(C.b)}</select></label>
      ${res.ok ? '<span class="cmp-badge ok">● Same structure</span>' : '<span class="cmp-badge bad">● Not comparable</span>'}
      ${res.ok && res.transformed.length ? `<span class="muted" title="B uses another choice of the asymmetric unit; symmetry operations are given in the frame of A">B transformed to A</span>` : ''}
      <span class="grow"></span>
      <span class="muted">${esc(la)} → ${esc(lb)}</span>
      <button type="button" class="btn sm" data-cb="exit" title="Back to the single structure (A)">Exit compare</button>`;
  }
  $('#crystalInfo').addEventListener('change', e => {
    if (!C.on) return;
    const k = e.target.dataset.cb; if (!k) return;
    const f = st.files[+e.target.value];
    if (k === 'a') setPair(f, f === C.b ? C.a : C.b);
    if (k === 'b') setPair(f === C.a ? C.b : C.a, f);
  });
  $('#crystalInfo').addEventListener('click', e => {
    if (!C.on) return;
    const b = e.target.closest('[data-cb]'); if (!b || b.tagName === 'SELECT') return;
    if (b.dataset.cb === 'swap') setPair(C.b, C.a);
    if (b.dataset.cb === 'exit') exit();
  });
  const chipMark = i => !C.on ? null : st.files[i] === C.a ? 'A' : st.files[i] === C.b ? 'B' : 'off';

  function tabs() {
    const good = ok(), geo = canGeo();
    return TAB_ORDER.map(id => {
      const meta = id === 'overview' ? { name: 'Overview' } : id === 'struct' ? { name: 'Structure' } : typeOf(id);
      const en = id === 'overview' || id === 'struct' || (good && (!isGeo(id) || geo));
      let n = null;
      if (en && id !== 'overview' && id !== 'struct') {
        const rows = pairOf(id).rows;
        n = isGeo(id) ? rows.filter(r => C.geoH || !r.hasH).length : rows.length;
      }
      return { id, name: meta.name, n, enabled: en, extra: !A.TABS.some(t => t.id === id) && id !== 'overview' };
    });
  }

  /* 3D controls in the toolbar above the model (only in compare mode) */
  function tools() {
    syncColours();
    const box = $('#cmpTools');
    if (!C.on || !ok()) { box.hidden = true; box.innerHTML = ''; return; }
    const [la, lb] = labels(), curIsB = st.files[st.cur] === C.b;
    box.hidden = false;
    box.innerHTML = `<span class="sep"></span>
      <span class="cmp-tlab">3D</span>${segC('view3d', [['single', 'Single'], ['side', 'Side by side'], ['overlay', 'Overlay']], C.view3d)}
      ${C.view3d === 'single' ? segC('model', [['a', esc(la)], ['b', esc(lb)]], curIsB ? 'b' : 'a') : ''}`;
  }
  $('#cmpTools').addEventListener('click', e => {
    const b = e.target.closest('[data-cs]'); if (!b || !C.on) return;
    const k = b.dataset.cs, v = b.dataset.v;
    if (k === 'view3d') {
      C.view3d = v;
      if (v !== 'single' && st.files[st.cur] !== C.a) { A.selectFile(idx(C.a)); showSel(); }
      else A.rebuild('keep');
      tools(); return;
    }
    if (k === 'model') {
      const f = v === 'b' ? C.b : C.a;
      if (st.files[st.cur] !== f) { A.selectFile(idx(f)); showSel(); }
      tools(); return;
    }
  });

  /* ================= panel ================= */
  function renderPanel() {
    if (!ok() && st.tab !== 'overview' && st.tab !== 'struct') st.tab = 'overview';
    if (isGeo(st.tab) && !canGeo()) st.tab = 'overview';
    const t = st.tab;
    document.querySelector('.table-actions').hidden = t === 'overview';
    if (isInt(t)) A.renderFilters();          // the app's own filters; afterFilters() adds the compare row
    else renderOwnFilters();
    renderTable();
    renderDetail();
    applyLayout();
    tools();
  }
  /* Second filter row (after the app's filters of an interaction tab) */
  function showRow() {
    const [la, lb] = labels();
    return `<div class="cmp-row cmp-frow">
      ${segC('show', [['all', 'All'], ['sig', 'Significant'], ['A', 'Only ' + esc(la)], ['B', 'Only ' + esc(lb)]], showOf(st.tab))}
      <label title="Significance of a change: |Δ| / √(σA² + σB²)">≥ <select data-c="thr">${[2, 3, 5].map(v => `<option value="${v}" ${C.thr === v ? 'selected' : ''}>${v}σ</option>`).join('')}</select></label>
      ${segC('plot', [['0', 'Table'], ['1', 'Plot']], C.plots[st.tab] ? '1' : '0')}
    </div>`;
  }
  function afterFilters() {
    if (!C.on || !isInt(st.tab)) return;
    const f = $('#filters');
    f.insertAdjacentHTML('beforeend', showRow());
    f.hidden = false;
  }
  function renderOwnFilters() {
    const t = st.tab, f = $('#filters');
    let h = '';
    if (isGeo(t)) {
      const all = pairOf(t).rows.filter(r => C.geoH || !r.hasH);
      const els = [...new Set(all.map(elKey))].sort((x, y) => x.split('–').length - y.split('–').length || elOrder(x.split('–')[0], y.split('–')[0]) || x.localeCompare(y));
      if (geoEl(t) !== 'all' && els.indexOf(geoEl(t)) < 0) C.geoEls[t] = 'all';
      const resIds = Object.keys(C.a.model.residues);
      const elName = t === 'bond' ? 'Bonds' : t === 'angle' ? 'Centre' : 'Element';
      h += `<div class="cmp-row cmp-frow">
        <label>${elName} <select data-c="geoEl"><option value="all">all</option>${els.map(e => `<option value="${esc(e)}" ${geoEl(t) === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <label>Residue <select data-c="geoRes"><option value="all">all</option>${resIds.map(id => `<option value="${id}" ${C.geoRes === id ? 'selected' : ''}>${id}: ${esc(C.a.model.residues[id].formula)}</option>`).join('')}</select></label>
        <label class="sw"><input type="checkbox" data-c="geoH" ${C.geoH ? 'checked' : ''}><i></i>H atoms</label>
      </div>`;
      if (t !== 'shift') h += showRow();
    }
    f.innerHTML = h;
    f.hidden = !h;
  }
  $('#filters').addEventListener('change', e => {
    if (!C.on) return;
    const k = e.target.dataset.c; if (!k) return;
    if (k === 'thr') C.thr = +e.target.value;
    if (k === 'geoEl') C.geoEls[st.tab] = e.target.value;
    if (k === 'geoRes') C.geoRes = e.target.value;
    if (k === 'geoH') C.geoH = e.target.checked;
    if (k !== 'thr') { C.sel = []; C.last = null; }
    if (!isInt(st.tab)) renderOwnFilters();
    renderTable(); renderDetail(); A.renderTabs();
  });
  $('#filters').addEventListener('click', e => {
    if (!C.on) return;
    const b = e.target.closest('[data-cs]'); if (!b) return;
    const k = b.dataset.cs, v = b.dataset.v;
    if (k === 'plot') C.plots[st.tab] = v === '1';
    else if (k === 'show') C.shows[st.tab] = v;
    else C[k] = v;
    b.parentElement.querySelectorAll('[data-cs]').forEach(x => x.classList.toggle('on', x === b));
    renderTable(); renderDetail();
  });

  /* ---------- tables ---------- */
  function showName(t) { const [la, lb] = labels(), s = showOf(t); return s === 'sig' ? `only Δ ≥ ${C.thr}σ` : s === 'A' ? 'only ' + la : s === 'B' ? 'only ' + lb : ''; }
  function rowCount(n, all) {
    const f = st.tab !== 'cg' && st.tab !== 'shift' ? showName(st.tab) : '';
    $('#rowCount').innerHTML = esc(n + (n === 1 ? ' entry' : ' entries') + (all !== undefined && all !== n ? ` of ${all}` : '')) +
      (f ? ` · <span class="cmp-fnote" title="Rows are limited by the choice below the filters">${esc(f)}</span>` : '') + (C.sel.length ? ` · ${C.sel.length} selected` : '');
  }
  function renderTable() {
    const t = st.tab;
    if (!C.on || t === 'struct') return;
    if (t === 'overview') { renderOverview(); return; }
    if (t === 'shift') { renderShifts(); return; }
    if (t === 'cg') { renderCg(); return; }
    if (C.plots[t]) { renderPlot(); return; }
    renderValues();
  }
  const sortArrow = (t, k) => { const so = C.sorts[t]; return so && so.k === k ? `<span class="arr">${so.dir > 0 ? '▲' : '▼'}</span>` : ''; };
  const th = (t, k, text, cls, extra) => `<th data-ck="${k}" class="${cls || ''}"${extra || ''}>${text}${sortArrow(t, k)}</th>`;
  function selCls(k) { return (C.sel.indexOf(k) >= 0 ? 'sel' : '') + (k === C.last ? ' cur' : ''); }
  function writeTable(h) {
    const wrap = $('#tableWrap'), top = wrap.scrollTop;
    wrap.innerHTML = h;
    wrap.scrollTop = top;
  }
  function renderValues() {
    const type = st.tab, [la, lb] = labels();
    const { rows, metrics, all } = shownRows(type);
    rowCount(rows.length, all.length);
    if (!rows.length) {
      writeTable(`<div class="empty"><b>No entries</b>${showOf(type) === 'all' && !isGeo(type) ? 'Neither structure has interactions of this kind with the current criteria.' : `Nothing matches this selection${showOf(type) !== 'all' ? ' (' + showName(type) + ')' : ''}.<br><button class="btn sm" data-showall>Show all rows</button>`}</div>`);
      return;
    }
    const geo = isGeo(type), sigCol = metrics.some(m => m.sig);
    let h = `<table class="cmp-table"><thead><tr>${th(type, 'label', typeOf(type).head, '', ' rowspan="2"')}${geo ? th(type, 'res', 'Res.', '', ' rowspan="2" title="Residue (molecule)"') : '<th rowspan="2" title="Symmetry operation in the frame of A">Symmetry</th>'}` +
      metrics.map(mt => `<th colspan="3" class="grp"${mt.tip ? ` title="${esc(mt.tip)}"` : ''}>${mt.t}${mt.u ? ' / ' + mt.u : ''}</th>`).join('') +
      (sigCol ? th(type, 'sig', 'Δ/σ', 'num', ' rowspan="2" title="|Δ| / √(σA² + σB²) of the main value"') : '') + th(type, 'status', 'Status', '', ' rowspan="2" title="Meets the criteria in both structures or only in one"') + '</tr><tr>' +
      metrics.map((_, i) => th(type, 'a' + i, esc(la), 'num', ` title="Value in ${esc(base(C.a))}"`) + th(type, 'b' + i, esc(lb), 'num', ` title="Value in ${esc(base(C.b))}"`) + th(type, 'd' + i, 'Δ', 'num', ` title="Change: ${esc(lb)} − ${esc(la)}"`)).join('') + '</tr></thead><tbody>';
    for (const r of rows) {
      const s = sigOf(r);
      const stat = r.status === 'both' ? '<span class="badge">both</span>' : `<span class="badge only${r.status}">only ${esc(r.status === 'A' ? la : lb)}</span>`;
      h += `<tr data-k="${esc(r.key)}" class="${selCls(r.key)}"><td>${esc(r.label)}</td><td class="sym">${geo ? r.res : esc(symOf(r.oA, C.a.model))}</td>` +
        r.m.map((x, i) => valCell(x.a, r.a, geo) + valCell(x.b, r.b, geo) + `<td class="num dl">${x.delta === null ? '' : sgn(x.delta, dDec(metrics[i]))}</td>`).join('') +
        (sigCol ? `<td class="num ${s !== null && s >= C.thr ? 'hi' : ''}">${s === null ? '' : s.toFixed(1)}</td>` : '') + `<td>${stat}</td></tr>`;
    }
    writeTable(h + '</tbody></table>' + (type === 'bond' ? '<div class="cmp-foot muted">Bond lengths are not corrected for libration; at higher temperature they can appear slightly shorter.</div>' : ''));
  }
  function renderShifts() {
    const t = 'shift', { rows, all } = shownRows(t), sh = shiftInfo();
    rowCount(rows.length, all.length);
    if (!rows.length) { writeTable('<div class="empty"><b>No entries</b>Nothing matches this selection.</div>'); return; }
    let h = `<table class="cmp-table"><thead><tr>${th(t, 'label', 'Atom')}${th(t, 'res', 'Res.')}${th(t, 'd', 'Shift / Å', 'num')}<th></th></tr></thead><tbody>`;
    for (const r of rows) {
      const w = Math.min(100, r.d / sh.dmax * 100);
      h += `<tr data-k="${esc(r.key)}" class="${selCls(r.key)}"><td>${esc(r.label)}</td><td class="sym">${r.res}</td><td class="num">${r.d.toFixed(3)}</td>
        <td class="bar"><i style="width:${w.toFixed(1)}%;background:${gradColour(r.d / sh.dmax)}"></i></td></tr>`;
    }
    writeTable(h + `</tbody></table><div class="cmp-foot muted">Superposition of B on A on ${sh.fr.n} non-H atoms (RMSD ${sh.fr.rmsd.toFixed(3)} Å); mean shift of the non-H atoms ${sh.mean.toFixed(3)} Å. Colour scale 0 – ${sh.dmax.toFixed(2)} Å (“Color: atom shift” in the toolbar).</div>`);
  }
  function renderCg() {
    const t = 'cg', { rows, all } = shownRows(t), sh = shiftInfo();
    rowCount(rows.length, all.length);
    if (!rows.length) { writeTable('<div class="empty"><b>No rings</b>Neither structure has rings.</div>'); return; }
    let h = `<table class="cmp-table"><thead><tr>${th(t, 'n', 'Cg')}<th>Ring atoms</th>${th(t, 'res', 'Res.')}${th(t, 'shift', 'Shift / Å', 'num', ' title="Distance between the ring centroids of A and B after the superposition"')}${th(t, 'tilt', 'Tilt / °', 'num', ' title="Angle between the ring planes of A and B after the superposition"')}<th></th></tr></thead><tbody>`;
    for (const r of rows) {
      const w = r.shift === null ? 0 : Math.min(100, r.shift / sh.dmax * 100);
      h += `<tr data-k="${esc(r.key)}" class="${selCls(r.key)}"><td>${esc(r.label)}${r.nB !== undefined && r.nB !== r.n ? ` <span class="muted">(B: Cg${r.nB})</span>` : ''}</td><td class="sym">${esc(r.ring)}${r.planar ? '' : ' <span class="muted">(non-planar)</span>'}</td><td class="sym">${r.res}</td>
        <td class="num">${r.shift === null ? '–' : r.shift.toFixed(3)}</td><td class="num">${r.tilt === null ? '–' : r.tilt.toFixed(2)}</td>
        <td class="bar"><i style="width:${w.toFixed(1)}%;background:${r.shift === null ? 'transparent' : gradColour(r.shift / sh.dmax)}"></i></td></tr>`;
    }
    writeTable(h + `</tbody></table><div class="cmp-foot muted">After the superposition of B on A (${sh.fr.n} non-H atoms, RMSD ${sh.fr.rmsd.toFixed(3)} Å). Cg numbers of A.</div>`);
  }
  function renderOverview() {
    const res = check(), [la, lb] = labels();
    const ma = C.a.model, mb = C.b.model, ca = ma.cell || {}, cb = mb.cell || {};
    let h = '<div class="cmp-over">';
    if (res.identical) h += '<div class="warn">A and B are the same file.</div>';
    const sgPair = () => A.P.sgHTML(ma.spaceGroupHM || ma.spaceGroup || '?') + ' / ' + A.P.sgHTML(mb.spaceGroupHM || mb.spaceGroup || '?');
    h += '<h4>Check</h4><ul class="cmp-check">' + res.items.map(i =>
      `<li class="${i.ok ? 'ok' : 'bad'}"><b>${i.ok ? '✓' : '✗'}</b> ${esc(i.text)} <span class="muted">– ${i.id === 'sg' ? sgPair() : esc(i.detail)}</span></li>`).join('') + '</ul>';
    if (res.ok && res.transformed.length) {
      h += `<div class="note">B uses another choice of the asymmetric unit for ${res.transformed.length === 1 ? 'residue' : 'residues'} ${res.transformed.map(t => t.res).join(', ')}; it was brought onto A (${esc(minus(CC.opText(res.transformed[0].op)))}${res.transformed.length > 1 ? ' …' : ''}, plus lattice translations). Symmetry operations are given in the frame of A.</div>`;
    }
    if (!res.ok) h += `<div class="note">The interactions are compared only for the same structure in the same space group and setting, with matching atom labels and RMSD ≤ ${CC.LIMITS.rmsd} Å (e.g. one compound at two temperatures). Different space groups, polymorphs and different compounds are not supported yet.</div>`;
    const V = c => c.a ? CC.cellVolume(c) : null;
    const rowC = (name, ka, kb, va, vb, d, noPct) => {
      const dv = va !== null && vb !== null && va !== undefined && vb !== undefined && !isNaN(va) && !isNaN(vb) ? vb - va : null;
      return `<tr><td>${name}</td><td class="num">${esc(ka)}</td><td class="num">${esc(kb)}</td><td class="num">${dv === null ? '' : sgn(dv, d)}</td><td class="num">${dv === null || !va || noPct ? '' : sgn(dv / va * 100, 2) + ' %'}</td></tr>`;
    };
    h += `<h4>Crystal data</h4><table class="cmp-small"><thead><tr><th></th><th class="num">${esc(la)}</th><th class="num">${esc(lb)}</th><th class="num">Δ</th><th class="num">Δ %</th></tr></thead><tbody>
      <tr><td>File</td><td class="num">${esc(C.a.name)}</td><td class="num">${esc(C.b.name)}</td><td></td><td></td></tr>
      <tr><td>Space group</td><td class="num">${A.P.sgHTML(ma.spaceGroupHM || ma.spaceGroup)}</td><td class="num">${A.P.sgHTML(mb.spaceGroupHM || mb.spaceGroup)}</td><td></td><td></td></tr>
      ${rowC('T / K', (ma.temp || '').replace(/K$/, ''), (mb.temp || '').replace(/K$/, ''), parseFloat(ma.temp), parseFloat(mb.temp), 0, true)}
      ${rowC('a / Å', ca.a_s, cb.a_s, ca.a, cb.a, 4)}${rowC('b / Å', ca.b_s, cb.b_s, ca.b, cb.b, 4)}${rowC('c / Å', ca.c_s, cb.c_s, ca.c, cb.c, 4)}
      ${rowC('α / °', ca.alpha_s, cb.alpha_s, ca.alpha, cb.alpha, 3)}${rowC('β / °', ca.beta_s, cb.beta_s, ca.beta, cb.beta, 3)}${rowC('γ / °', ca.gamma_s, cb.gamma_s, ca.gamma, cb.gamma, 3)}
      ${rowC('V / Å³', V(ca) ? V(ca).toFixed(1) : '', V(cb) ? V(cb).toFixed(1) : '', V(ca), V(cb), 1)}
      <tr><td>R</td><td class="num">${esc(ma.R || '')}</td><td class="num">${esc(mb.R || '')}</td><td></td><td></td></tr>
      </tbody></table>`;
    if (res.ok) {
      const line = (id, name, rows, note) => {
        const n = s => rows.filter(r => r.status === s).length;
        const ns = rows.filter(r => (sigOf(r) || 0) >= C.thr).length;
        return `<tr data-cv="${id}" class="link"><td>${name}${note ? ` <span class="muted">${note}</span>` : ''}</td><td class="num">${rows.filter(r => r.a && r.a.pass).length}</td><td class="num">${rows.filter(r => r.b && r.b.pass).length}</td><td class="num">${n('both')}</td><td class="num">${n('A')}</td><td class="num">${n('B')}</td><td class="num">${ns || ''}</td></tr>`;
      };
      h += `<h4>Interactions and geometry</h4><table class="cmp-small cmp-counts"><thead><tr><th></th><th class="num">${esc(la)}</th><th class="num">${esc(lb)}</th><th class="num">both</th><th class="num">only ${esc(la)}</th><th class="num">only ${esc(lb)}</th><th class="num">Δ ≥ ${C.thr}σ</th></tr></thead><tbody>` +
        TYPES.map(t => line(t.id, t.name, pairOf(t.id).rows)).join('') +
        (canGeo() ? ['bond', 'angle'].map(id => line(id, typeOf(id).name, pairOf(id).rows.filter(r => !r.hasH), '(no H)')).join('') : '') + '</tbody></table>';
      if (canGeo()) {
        const sh = shiftInfo();
        if (sh.top) h += `<div class="note"><a href="#" data-cvl="shift">Shifts</a> after superposition on ${sh.fr.n} non-H atoms (RMSD ${sh.fr.rmsd.toFixed(3)} Å): mean ${sh.mean.toFixed(3)} Å, largest ${esc(sh.top.label)} ${sh.top.d.toFixed(3)} Å (non-H).</div>`;
      }
      h += '<div class="note">The criteria are those set in the filters of each tab – they apply to A and B alike. Values in grey are listed in that structure but miss the criteria there; values in italics are calculated from the coordinates (not listed, no s.u.).</div>';
    }
    writeTable(h + '</div>');
    $('#rowCount').textContent = '';
  }

  /* ---------- scatter plot: main value of A against B ---------- */
  function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }
  function renderPlot() {
    const type = st.tab, [la, lb] = labels();
    const { rows, metrics, all } = shownRows(type);
    rowCount(rows.length, all.length);
    const k = mainIdx(metrics), mt = metrics[k];
    const pts = rows.filter(r => r.m[k].a && r.m[k].b && r.m[k].a.v !== null && r.m[k].b.v !== null);
    if (!pts.length) { writeTable('<div class="empty"><b>Nothing to plot</b>No row has values in both structures.</div>'); return; }
    const vals = pts.flatMap(r => [r.m[k].a.v, r.m[k].b.v]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.06 || 0.05; lo -= pad; hi += pad;
    const W = 600, H = 470, L = 64, Rm = 18, T = 14, B = 52;
    const sx = v => L + (v - lo) / (hi - lo) * (W - L - Rm), sy = v => H - B - (v - lo) / (hi - lo) * (H - T - B);
    const step = niceStep((hi - lo) / 5), dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const unit = /^[∠α]|^Angle/.test(mt.t) ? '°' : 'Å';
    let g = '';
    for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) {
      g += `<line class="grid" x1="${sx(t)}" y1="${T}" x2="${sx(t)}" y2="${H - B}"/><line class="grid" x1="${L}" y1="${sy(t)}" x2="${W - Rm}" y2="${sy(t)}"/>`;
      g += `<text x="${sx(t)}" y="${H - B + 16}" text-anchor="middle">${t.toFixed(dec)}</text><text x="${L - 8}" y="${sy(t) + 4}" text-anchor="end">${t.toFixed(dec)}</text>`;
    }
    g += `<line class="ax" x1="${L}" y1="${H - B}" x2="${W - Rm}" y2="${H - B}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${H - B}"/>`;
    g += `<line class="diag" x1="${sx(lo)}" y1="${sy(lo)}" x2="${sx(hi)}" y2="${sy(hi)}"/>`;
    g += `<text class="lab" x="${(L + W - Rm) / 2}" y="${H - 12}" text-anchor="middle">${esc(mt.t)} at ${esc(la)} / ${unit}</text>`;
    g += `<text class="lab" transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(mt.t)} at ${esc(lb)} / ${unit}</text>`;
    const order = pts.filter(r => C.sel.indexOf(r.key) < 0).concat(pts.filter(r => C.sel.indexOf(r.key) >= 0));
    for (const r of order) {
      const x = r.m[k], sig = (sigOf(r) || 0) >= C.thr, calc = x.a.calc || x.b.calc, on = C.sel.indexOf(r.key) >= 0;
      const cls = 'p' + (calc ? ' calc' : sig ? ' sig' : '') + (on ? ' cur' : '');
      g += `<circle class="${cls}" data-k="${esc(r.key)}" cx="${sx(x.a.v).toFixed(1)}" cy="${sy(x.b.v).toFixed(1)}" r="${on ? 6.5 : 4.5}"><title>${esc(r.label)} – ${esc(x.a.s)} → ${esc(x.b.s)}${x.sig !== null ? ' (' + x.sig.toFixed(1) + 'σ)' : ''}</title></circle>`;
    }
    writeTable(`<div class="cmp-plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(mt.t)} at ${esc(la)} against ${esc(lb)}">${g}</svg>
      <div class="legend"><span><i style="background:var(--accent)"></i>change ≥ ${C.thr}σ</span><span><i style="background:var(--muted)"></i>smaller change</span><span><i style="border:1.5px solid var(--muted)"></i>calculated (no s.u.)</span><span>dashed: no change · above: larger at ${esc(lb)}</span></div></div>`);
  }

  /* ---------- detail ---------- */
  const rowMap = type => { const m = new Map(); pairOf(type).rows.forEach(r => m.set(r.key, r)); return m; };
  function selRows() {
    if (!C.on || st.tab === 'overview' || st.tab === 'struct') return [];
    const m = rowMap(st.tab);
    return C.sel.map(k => m.get(k)).filter(Boolean);
  }
  const lastRow = () => { const r = selRows(); return r.find(x => x.key === C.last) || r[r.length - 1] || null; };
  function renderDetail() {
    const box = $('#detail'); box.hidden = false;
    if (!C.on || st.tab === 'struct') return;
    const [la, lb] = labels(), rows = selRows(), r = lastRow();
    if (st.tab === 'overview') { box.innerHTML = '<span class="muted">Choose a tab above (or click a line of the table) to compare the interactions and the geometry of A and B.</span>'; return; }
    if (!r) { box.innerHTML = '<span class="muted">Click a row to show it in the model, in both structures. Ctrl/⌘-click or Shift-click selects several; ↑/↓ walk through the list.</span>'; return; }
    if (rows.length > 1) { box.innerHTML = `<span class="muted">${rows.length} rows selected – shown together in the model.</span>`; return; }
    const lines = [];
    if (r.type === 'shift') lines.push(['Residue', String(r.res)], ['Shift', r.d.toFixed(3) + ' Å (after superposition)']);
    else if (r.type === 'cg') lines.push(['Ring', r.ring], ['Residue', String(r.res)], ['Centroid shift', r.shift === null ? '–' : r.shift.toFixed(3) + ' Å'], ['Tilt of the plane', r.tilt === null ? '–' : r.tilt.toFixed(2) + '°']);
    else if (isGeo(r.type)) {
      const x = r.m[0], side = s => !s ? 'atoms not present' : s.pass ? 'bonded' : 'not bonded (beyond the bond limit)';
      lines.push(['Residue', String(r.res)], [la, side(r.a)], [lb, side(r.b)]);
      lines.push([r.type === 'bond' ? 'd / Å' : 'Angle / °', `${x.a ? x.a.s : '–'} → ${x.b ? x.b.s : '–'}${x.delta !== null ? '  (Δ ' + sgn(x.delta, r.type === 'bond' ? 4 : 2) + (x.sig !== null ? ', ' + x.sig.toFixed(1) + 'σ' : '') + ')' : ''}`]);
    } else {
      const metrics = pairOf(r.type).metrics;
      const sideTxt = s => !s ? 'not found' : s.calc ? 'not listed – calculated from the coordinates' : s.pass ? 'meets the criteria' : 'listed, but misses the criteria';
      const symS = (s, m) => s && s.o ? symOf(s.o, m) : '–';
      lines.push(['Symmetry ' + la, symS(r.a, C.a.model)], ['Symmetry ' + lb, symS(r.b, C.b.model)], [la, sideTxt(r.a)], [lb, sideTxt(r.b)]);
      metrics.forEach((mt, i) => {
        const x = r.m[i];
        lines.push([mt.t, `${x.a && x.a.s ? x.a.s : '–'} → ${x.b && x.b.s ? x.b.s : '–'}${x.delta !== null ? '  (Δ ' + sgn(x.delta, dDec(mt)) + (x.sig !== null ? ', ' + x.sig.toFixed(1) + 'σ' : '') + ')' : ''}`]);
      });
    }
    box.innerHTML = `<h4>${esc(r.label)}</h4><dl>${lines.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  }

  /* ================= selection and the model ================= */
  /* Show the selected rows: interactions through the app's selection (A) and B's own rows;
     bonds, angles, atoms and rings are highlighted in afterRebuild() */
  function showSel(fit) {
    if (!C.on) return;
    const rows = selRows(), t = st.tab, curF = st.files[st.cur];
    if ((C.view3d !== 'single' && ok() && curF !== C.a) || (curF !== C.a && curF !== C.b)) A.selectFile(idx(C.a));
    if (isInt(t)) {
      const side = st.files[st.cur] === C.b ? 'rowB' : 'rowA';
      st.sel = rows.map(r => r[side]).filter(Boolean).map(x => x.id);
      st.lastId = st.sel[st.sel.length - 1] || null;
      A.rebuild(fit === false || !st.sel.length ? 'keep' : false);
    } else {
      st.sel = []; st.lastId = null;
      A.rebuild('keep');
      const pts = A.viewer.scene.atoms.filter(a => a.hl === HL).map(a => a.p);
      if (pts.length && fit !== false) A.viewer.fit(pts, true, 7);
    }
  }
  $('#tableWrap').addEventListener('click', e => {
    if (!C.on || st.tab === 'struct') return;
    if (e.target.closest('[data-showall]')) { C.shows[st.tab] = 'all'; A.renderPanel(); return; }
    const link = e.target.closest('tr[data-cv], a[data-cvl]');
    if (link) { e.preventDefault(); goTab(link.dataset.cv || link.dataset.cvl); return; }
    const h = e.target.closest('th[data-ck]');
    if (h) {
      const k = h.dataset.ck, so = C.sorts[st.tab];
      C.sorts[st.tab] = so && so.k === k ? (so.dir > 0 ? { k, dir: -1 } : null) : { k, dir: 1 };
      renderTable(); return;
    }
    const tr = e.target.closest('[data-k]'); if (!tr) return;
    const k = tr.dataset.k;
    if (e.ctrlKey || e.metaKey) {
      const i = C.sel.indexOf(k);
      if (i >= 0) C.sel.splice(i, 1); else C.sel.push(k);
    } else if (e.shiftKey && C.last) {
      const keys = shownRows(st.tab).rows.map(r => r.key);
      const a = keys.indexOf(C.last), b = keys.indexOf(k);
      if (a >= 0 && b >= 0) keys.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => { if (C.sel.indexOf(x) < 0) C.sel.push(x); });
    } else C.sel = C.sel.length === 1 && C.sel[0] === k ? [] : [k];
    C.last = C.sel.indexOf(k) >= 0 ? k : C.sel[C.sel.length - 1] || null;
    showSel();
    renderTable(); renderDetail();
  });
  function goTab(id) {
    st.tab = id; C.sel = []; C.last = null;
    A.renderTabs(); A.renderPanel(); tabChanged();
  }
  function move(d) {
    const t = st.tab;
    if (t === 'overview' || t === 'struct') return;
    const rows = shownRows(t).rows; if (!rows.length) return;
    const i = rows.findIndex(r => r.key === C.last);
    const j = i < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + d));
    C.sel = [rows[j].key]; C.last = rows[j].key;
    showSel();
    renderTable(); renderDetail();
    const tr = document.querySelector(`#tableWrap [data-k="${CSS.escape(C.last)}"]`);
    if (tr && tr.scrollIntoView) tr.scrollIntoView({ block: 'nearest' });
  }
  function showAll() {
    const t = st.tab;
    if (t === 'overview' || t === 'struct') return;
    C.sel = shownRows(t).rows.map(r => r.key); C.last = null;
    showSel();
    renderTable(); renderDetail();
  }
  function clear() {
    C.sel = []; C.last = null;
    st.sel = []; st.lastId = null;
    A.rebuild('keep');
    renderTable(); renderDetail();
  }
  function tabChanged() {
    if (!C.on) return;
    C.sel = []; C.last = null; st.sel = []; st.lastId = null;
    if (C.view3d !== 'single' && ok() && st.files[st.cur] !== C.a) { A.selectFile(idx(C.a)); return; }
    A.rebuild('keep');
  }

  /* ================= 3D ================= */
  let viewer2 = null;
  function v2() {
    if (!viewer2) { viewer2 = new MolViewer($('#cv2')); viewer2.opts = A.viewer.opts; viewer2.onHover = A.viewer.onHover; }
    return viewer2;
  }
  function mode() {
    if (!ok() || idx(C.a) < 0 || idx(C.b) < 0) return 'single';
    return st.files[st.cur] === C.a ? C.view3d : 'single';
  }
  function applyLayout() {
    const md = mode(), box = $('.canvas-box'), split = md === 'side';
    const was = box.classList.contains('split');
    box.classList.toggle('split', split);
    $('#cv2').hidden = !split;
    const v = A.viewer;
    if (split) { const w = v2(); v.linked = w; w.linked = v; }
    else { v.linked = null; if (viewer2) viewer2.linked = null; }
    if (was !== split) { v._resize(); if (split) viewer2._resize(); }
    captions(md);
  }
  function transformScene(sc, f, keepLines) {
    sc.atoms.forEach(a => { a.p = f(a.p); });
    sc.dashes.forEach(d => { d.p1 = f(d.p1); d.p2 = f(d.p2); });
    sc.rings.forEach(r => { r.pts = r.pts.map(f); });
    sc.markers.forEach(m => { m.p = f(m.p); });
    sc.lines = keepLines ? sc.lines.map(l => Object.assign({}, l, { p1: f(l.p1), p2: f(l.p2) })) : [];
  }
  /* bond / angle / atom / ring of a row: highlight its atoms in a scene and show the value */
  function markScene(sc, r, side) {
    const x = r.m && r.m[0], val = x ? (side === 'b' ? x.b : x.a) : null;
    const at = r.atoms.map(l => sc.atoms.find(a => a.src && a.src.label === l && (a.op === '1555' || !a.op) && !a.ghost) || sc.atoms.find(a => a.src && a.src.label === l));
    at.forEach(a => { if (a) { a.hl = HL; a.showLabel = r.type !== 'cg'; } });
    if (at.some(a => !a)) return;
    if (r.type === 'bond') sc.dashes.push({ p1: at[0].p, p2: at[1].p, color: HL, text: val ? val.s + ' Å' : '', width: 0.01 });
    else if (r.type === 'angle') {
      sc.dashes.push({ p1: at[0].p, p2: at[1].p, color: HL, dash: [2, 3], width: 1.3 }, { p1: at[2].p, p2: at[1].p, color: HL, dash: [2, 3], width: 1.3 });
      sc.markers.push({ p: at[1].p, color: HL, label: val ? val.s + '°' : '', r: 0.01 });
    } else if (r.type === 'shift') sc.markers.push({ p: at[0].p, color: HL, label: r.d.toFixed(3) + ' Å', r: 0.01 });
    else if (r.type === 'cg') {
      const c = [0, 1, 2].map(i => at.reduce((s, a) => s + a.p[i], 0) / at.length);
      sc.markers.push({ p: c, color: HL, label: (side === 'b' && r.nB !== undefined ? 'Cg' + r.nB : r.label) + (side === 'b' && r.shift !== null ? ` ${r.shift.toFixed(2)} Å, ${r.tilt === null ? '' : r.tilt.toFixed(1) + '°'}` : ''), r: 0.2 });
    }
  }
  function colourScene(sc, withLegend, skipOvl) {
    const sh = shiftInfo();
    sc.atoms.forEach(a => {
      if (skipOvl && a.ovl) return;
      const d = a.src ? sh.map.get(a.src.label) : undefined;
      a.color = d === undefined ? '#b8b8b8' : gradColour(d / sh.dmax);
    });
    if (withLegend) sc.legend = (sc.legend || []).concat([
      { code: '', text: 'shift 0.00 Å', color: gradColour(0) },
      { code: '', text: (sh.dmax / 2).toFixed(2) + ' Å', color: gradColour(0.5) },
      { code: '', text: '≥ ' + sh.dmax.toFixed(2) + ' Å', color: gradColour(1) }]);
  }
  /* Called by the app after every rebuild of the current scene */
  function afterRebuild() {
    applyLayout();
    if (!ok() || idx(C.a) < 0 || idx(C.b) < 0) return;
    const v = A.viewer, md = mode(), rows = selRows(), r = lastRow(), [, lb] = labels();
    const curSide = st.files[st.cur] === C.b ? 'b' : st.files[st.cur] === C.a ? 'a' : null;
    if (!curSide) return;
    const marks = rows.filter(x => !isInt(x.type));
    marks.forEach(x => markScene(v.scene, x, curSide));
    if (byShift() && canGeo()) colourScene(v.scene, true, false);
    if (md === 'single') { v.draw(); captions(md); return; }
    const { scene } = A.sceneOf(idx(C.b), rows.filter(x => x.rowB).map(x => x.rowB.id));
    const ref = r ? (r.anchor || (r.atoms && r.atoms[0])) : defaultRef();
    const fr = frameFor(ref || defaultRef());
    transformScene(scene, fr.f, md === 'side');
    scene.atoms.forEach(a => { a.ovl = lb + ' – ' + base(C.b); });
    if (md === 'side') {
      marks.forEach(x => markScene(scene, x, 'b'));
      if (byShift() && canGeo()) colourScene(scene, false, false);
      const w = v2();
      w.R = v.R; w.center = v.center.slice(); w.scale = v.scale; w.pan = v.pan.slice();
      w._sync = true;                    // take A's view, do not push B's back
      try { w.setScene(scene); } finally { w._sync = false; }
    } else {
      const S = v.scene, off = S.atoms.length;
      scene.atoms.forEach(a => { a.color = a.el === 'H' ? OVL_H : OVL; a.showLabel = false; a.hl = null; a.rScale = 0.5; });
      S.atoms.push(...scene.atoms);
      S.bonds.push(...scene.bonds.map(b => ({ a: b.a + off, b: b.b + off })));
      S.dashes.push(...scene.dashes.map(d => Object.assign({}, d, { color: OVL })));
      S.rings.push(...scene.rings.map(x => Object.assign({}, x, { color: OVL, alpha: 0.16 })));
      S.markers.push(...scene.markers.map(m => Object.assign({}, m, { color: OVL, label: null })));
      S.legend = (S.legend || []).concat([{ code: '', text: `${lb} overlaid (fitted on ${fr.n} non-H atoms, RMSD ${fr.rmsd === null ? '–' : fr.rmsd.toFixed(2)} Å)`, color: OVL }]);
    }
    v.draw();
    C.fr = fr;
    captions(md);
  }
  function sideNote(s, r) {
    if (!r || r.type === 'shift' || r.type === 'cg') return '';
    if (isGeo(r.type)) return !s ? ' <span class="muted">– atoms not present</span>' : !s.pass ? ' <span class="muted">– not bonded</span>' : '';
    if (!s) return ' <span class="muted">– not found</span>';
    if (s.calc) return ' <span class="muted">– not listed (calc.)</span>';
    if (!s.pass) return ' <span class="muted">– misses the criteria</span>';
    return '';
  }
  function captions(md) {
    const ca = $('#capA'), cb = $('#capB');
    if (md === 'single' || !C.on || !C.a) { ca.hidden = cb.hidden = true; return; }
    const [la, lb] = labels(), r = selRows().length === 1 ? lastRow() : null;
    const fit = C.fr && C.fr.rmsd !== null ? ` <span class="muted">· fit RMSD ${C.fr.rmsd.toFixed(2)} Å</span>` : '';
    if (md === 'side') {
      ca.innerHTML = `<b>${esc(la)}</b> ${esc(base(C.a))}${sideNote(r && r.a, r)}`;
      cb.innerHTML = `<b>${esc(lb)}</b> ${esc(base(C.b))}${sideNote(r && r.b, r)}${fit}`;
      ca.hidden = cb.hidden = false;
    } else {
      ca.innerHTML = `<span class="sw-dot" style="background:var(--text)"></span><b>${esc(la)}</b> ${byShift() ? 'coloured by shift' : 'element colours'} &nbsp; <span class="sw-dot" style="background:${OVL}"></span><b>${esc(lb)}</b>${sideNote(r && r.b, r)}${fit}`;
      ca.hidden = false; cb.hidden = true;
    }
  }
  /* Current view as one canvas: side by side → both views with captions */
  function canvas(o) {
    const v = A.viewer, md = mode();
    o = Object.assign({ scale: 2, transparent: false, legend: true }, o || {});
    if (md !== 'side' || !viewer2) return v.renderImage(o);
    const k = o.scale, a = v.renderImage(o), b = viewer2.renderImage(o);
    const c = document.createElement('canvas'); c.width = a.width + b.width; c.height = Math.max(a.height, b.height);
    const g = c.getContext('2d');
    if (!o.transparent) { g.fillStyle = v.opts.bg; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(a, 0, 0); g.drawImage(b, a.width, 0);
    g.fillStyle = v.opts.fgMuted || '#888'; g.fillRect(a.width - Math.max(1, k / 2), 0, Math.max(1, k), c.height);
    const [la, lb] = labels();
    g.font = `600 ${13 * k}px system-ui, sans-serif`; g.fillStyle = v.opts.fg; g.textBaseline = 'bottom';
    g.fillText(la + ' – ' + base(C.a), 10 * k, c.height - 8 * k);
    g.fillText(lb + ' – ' + base(C.b), a.width + 10 * k, c.height - 8 * k);
    return c;
  }

  /* ================= export interface (used by export.js) ================= */
  function exportTabs() {
    return ['hb', 'chpi', 'yxpi', 'pipi', 'cnt', 'cg', 'bond', 'angle', 'shift']
      .filter(id => ok() && (!isGeo(id) || canGeo()))
      .map(id => ({ id, name: typeOf(id).name }));
  }
  function exportRows(tab, scope) {
    const all = shownRows(tab).rows;
    const selIn = tab === st.tab ? all.filter(r => C.sel.indexOf(r.key) >= 0) : [];
    const useSel = scope === 'sel' || (scope === 'auto' && selIn.length > 0);
    return { rows: useSel ? selIn : all, useSel, nSel: selIn.length, nAll: all.length };
  }
  function caption(tab) {
    const [la, lb] = labels();
    return `Table 1. ${typeOf(tab).title} – ${base(C.a)} (${la}) and ${base(C.b)} (${lb}).`;
  }
  function paper(tab, rows, opt) {
    opt = opt || {};
    const t = typeOf(tab), [la, lb] = labels();
    const strip = v => opt.strip ? String(v).replace(/\(\d+\)/g, '') : String(v);
    if (tab === 'shift') {
      const sh = shiftInfo();
      return { caption: caption(tab), head: ['Atom', 'Residue', 'Shift (Å)'], body: rows.map(r => [r.label, String(r.res), r.d.toFixed(3)]),
        notes: [`Shift of each atom from ${la} to ${lb} after the superposition of ${lb} on ${la} (${sh.fr.n} non-H atoms, RMSD ${sh.fr.rmsd.toFixed(3)} Å).`] };
    }
    if (tab === 'cg') {
      const sh = shiftInfo();
      return { caption: caption(tab), head: ['Cg', 'Ring atoms', 'Shift (Å)', 'Tilt (°)'], body: rows.map(r => [r.label, r.ring, r.shift === null ? '–' : r.shift.toFixed(3), r.tilt === null ? '–' : r.tilt.toFixed(2)]),
        notes: [`Shift (Å) = distance between the ring centroids, tilt (°) = angle between the ring planes of ${la} and ${lb}, after the superposition of ${lb} on ${la} (${sh.fr.n} non-H atoms, RMSD ${sh.fr.rmsd.toFixed(3)} Å). Cg numbers of ${la}.`] };
    }
    const { metrics } = pairOf(tab);
    const m = C.a.model, codes = new Map();
    const code = o => {
      if (!o || CC.isIdent(o)) return '';
      const k = minus(CC.opText(o), opt.minus);
      if (!codes.has(k)) codes.set(k, codes.size + 1);
      return A.roman(codes.get(k));
    };
    let fail = false, calc = false;
    const val = (v, s) => {
      if (!v || v.s === '') return '–';
      if (v.calc) { calc = true; return v.s + '†'; }
      if (s && !s.pass) { fail = true; return strip(v.s) + '*'; }
      return strip(v.s);
    };
    const sm = metrics.findIndex(x => x.sig), geo = isGeo(tab);
    const dName = sm < 0 ? '' : geo ? 'Δ' : 'Δ' + metrics[sm].t.replace(/^d\(|\)$/g, '');
    const headFlat = [t.head].concat(...metrics.map(mt => [`${mt.t} (${la})`, `${mt.t} (${lb})`]), sm >= 0 ? [dName] : []);
    const groups = [{ t: t.head, rowspan: true }].concat(metrics.map(mt => ({ t: mt.t, span: 2 })), sm >= 0 ? [{ t: dName, rowspan: true }] : []);
    const head = [].concat(...metrics.map(() => [la, lb]));
    const body = rows.map(r => [{ t: r.label, sup: code(r.oA) }].concat(...r.m.map(x => [val(x.a, r.a), val(x.b, r.b)]), sm >= 0 ? [r.m[sm].delta === null ? '–' : sgn(r.m[sm].delta, dDec(metrics[sm]))] : []));
    const notes = [];
    if (codes.size) notes.push('Symmetry codes: ' + [...codes.entries()].map(([k, n]) => `(${A.roman(n)}) ${k}`).join('; ') + '.');
    const cgs = [...new Set(rows.flatMap(r => (r.label.match(/Cg\d+/g) || []).map(x => +x.slice(2))))].sort((x, y) => x - y);
    if (cgs.length) notes.push(cgs.map(n => `Cg${n} is the centroid of the ${m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.join('–') : '?'} ring`).join('; ') + '.');
    if (sm >= 0) notes.push(`Δ = value (${lb}) − value (${la}).`);
    if (fail) notes.push(geo ? '* Not bonded in this structure (beyond the bond limit).' : '* Does not meet the criteria in this structure.');
    if (tab === 'bond') notes.push('Bond lengths are not corrected for libration.');
    if (calc) notes.push('† Calculated from the coordinates (not within the search range of the listing; no s.u.).');
    return { caption: caption(tab), head, headFlat, groups, body, notes };
  }
  function csv(tab, rows, sep) {
    sep = sep || ';';
    const [la, lb] = labels();
    const q = v => { v = String(v === undefined || v === null ? '' : v); return v.indexOf(sep) >= 0 || /["\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const out = (head, lines) => [head].concat(lines).map(l => l.map(q).join(sep)).join('\n');
    if (tab === 'shift') return out(['Atom', 'Residue', 'Shift / A'], rows.map(r => [r.label, r.res, r.d.toFixed(4)]));
    if (tab === 'cg') return out(['Cg', 'Ring atoms', 'Residue', 'Shift / A', 'Tilt / deg'], rows.map(r => [r.label, r.ring, r.res, r.shift === null ? '' : r.shift.toFixed(4), r.tilt === null ? '' : r.tilt.toFixed(3)]));
    const { metrics } = pairOf(tab), geo = isGeo(tab);
    const head = [typeOf(tab).head, geo ? 'Residue' : 'Symmetry (frame of ' + la + ')'].concat(...metrics.map(mt => { const u = mt.u ? ' / ' + mt.u : ''; return [`${mt.t}${u} ${la}`, `${mt.t}${u} ${lb}`, `Δ ${mt.t}${u}`]; }), ['Δ/σ', 'Status']);
    const note = (s, v) => v.calc ? ' (calc)' : s && !s.pass ? (geo ? ' (not bonded)' : ' (fails criteria)') : '';
    return out(head, rows.map(r => [r.label, geo ? r.res : symOf(r.oA, C.a.model)].concat(...r.m.map((x, i) => [
      x.a ? x.a.s + note(r.a, x.a) : '', x.b ? x.b.s + note(r.b, x.b) : '', x.delta === null ? '' : x.delta.toFixed(dDec(metrics[i]) + 1)]),
    [sigOf(r) === null ? '' : sigOf(r).toFixed(1), r.status === 'both' ? 'both' : 'only ' + (r.status === 'A' ? la : lb)])));
  }
  /* Header block of a comparison report */
  function headRows() {
    const [la, lb] = labels(), ma = C.a.model, mb = C.b.model, res = check();
    const cellTxt = c => c.a ? `a = ${c.a_s}, b = ${c.b_s}, c = ${c.c_s} Å; α = ${c.alpha_s}, β = ${c.beta_s}, γ = ${c.gamma_s}°` : '–';
    const rows = [['Compared', { t: `${base(C.a)} (${la}) and ${base(C.b)} (${lb})` }]];
    const sg = ma.spaceGroupHM || ma.spaceGroup;
    if (sg) rows.push(['Space group', { sg }]);
    rows.push(['Cell ' + la, { t: cellTxt(ma.cell || {}) }], ['Cell ' + lb, { t: cellTxt(mb.cell || {}) }]);
    if (ma.R || mb.R) rows.push(['R', { t: `${ma.R || '–'} (${la}), ${mb.R || '–'} (${lb})` }]);
    if (res.ok && canGeo()) { const sh = shiftInfo(); rows.push(['Superposition', { t: `${lb} on ${la}: ${sh.fr.n} non-H atoms, RMSD ${sh.fr.rmsd.toFixed(3)} Å` }]); }
    rows.push(['Source', { t: `${C.a.name}, ${C.b.name} – geometry computed with PLATON's criteria` }]);
    return rows;
  }
  /* Figure of one table: its rows shown in the model (both structures), in the current orientation */
  function figure(tab, rows) {
    const v = A.viewer;
    const keep = { tab: st.tab, sel: C.sel.slice(), last: C.last, R: v.R, center: v.center.slice(), scale: v.scale, pan: v.pan.slice() };
    try {
      st.tab = tab; C.sel = rows.map(r => r.key); C.last = null;
      showSel(false);
      const sc = v.scene;
      const pts = sc.atoms.filter(a => a.hl && !a.ovl).map(a => a.p).concat(sc.markers.map(m => m.p));
      v.fit(pts.length ? pts : sc.atoms.filter(a => !a.ovl).map(a => a.p), false, 6);
      return canvas({ scale: 2, transparent: false, legend: true }).toDataURL('image/png');
    } finally {
      st.tab = keep.tab; C.sel = keep.sel; C.last = keep.last;
      showSel(false);
      cancelAnimationFrame(v._anim);
      v.R = keep.R; v.center = keep.center; v.scale = keep.scale; v.pan = keep.pan;
      v.draw();
    }
  }
  const fileBase = () => base(C.a) + '_vs_' + base(C.b);

  /* ================= session ================= */
  function save() {
    if (!C.on) return null;
    return { a: idx(C.a), b: idx(C.b), view3d: C.view3d, shows: C.shows, thr: C.thr, plots: C.plots, geoH: C.geoH, geoEls: C.geoEls, geoRes: C.geoRes, sorts: C.sorts, tab: st.tab };
  }
  function restore(d) {
    if (!d || !st.files[d.a] || !st.files[d.b] || d.a === d.b) return;
    ['view3d', 'shows', 'thr', 'plots', 'geoH', 'geoEls', 'geoRes', 'sorts'].forEach(k => { if (d[k] !== undefined) C[k] = d[k]; });
    enter(st.files[d.a], st.files[d.b]);
    if (d.tab && TAB_ORDER.indexOf(d.tab) >= 0) goTab(d.tab);
  }

  /* closing A or B ends the mode */
  function fileClosing(i) { if (C.on && (st.files[i] === C.a || st.files[i] === C.b)) exit(true); }

  window.XtalCompare = {
    active: () => C.on, canShift: () => canGeo(), toggle: () => (C.on ? exit() : openPicker()), open: openPicker, enter, exit,
    tabs, renderBar, chipMark, renderPanel, afterFilters, renderTable, renderDetail, move, showAll, clear, tabChanged, afterRebuild, fileClosing,
    exportTabs, exportRows, paper, csv, caption, headRows, figure, canvas, fileBase, figName: id => (typeOf(id) || {}).fig || id,
    save, restore, state: C
  };
})();
