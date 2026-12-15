/* XtalContacts – "Compare" tab: two loaded structures side by side (phase 1: same space group).
 * The calculation lives in compare-core.js (CompareCore); this file is the panel: pair picker
 * with the check, overview, comparison tables, detail, showing a row in the model, export.
 * Global: XtalCompare
 */
(function () {
  'use strict';
  const A = window.__app, CC = window.CompareCore;
  if (!A || !CC) return;
  const $ = s => document.querySelector(s);
  const esc = A.esc, st = A.state;

  const TYPES = [
    { id: 'hb', name: 'H-bonds', title: 'Hydrogen-bond geometry (Å, °)', head: 'D–H···A' },
    { id: 'chpi', name: 'X–H···π', title: 'X–H···π interactions (Å, °)', head: 'X–H···Cg' },
    { id: 'yxpi', name: 'Y–X···π', title: 'Y–X···π interactions (Å, °)', head: 'Y–X···Cg' },
    { id: 'pipi', name: 'π···π', title: 'π···π interactions (Å, °)', head: 'Cg(I)···Cg(J)' },
    { id: 'cnt', name: 'Contacts', title: 'Short intermolecular contacts (Å)', head: 'I···J' }
  ];
  const typeOf = id => TYPES.find(t => t.id === id);

  // panel state (kept while the app runs)
  const C = { a: null, b: null, view: 'overview', show: 'all', thr: 3, sort: 'table', cur: null, view3d: 'side', plot: false };
  const OVL = '#f28e2b', OVL_H = '#f9c99b';   // colour of B in the overlay
  let chkCache = null;            // { a, b, res }
  const pairCache = new Map();    // type -> { sig, data }

  /* ---------- pair of files ---------- */
  const base = f => f.name.replace(/\.(cif|lis|txt)$/i, '');
  const tempOf = f => { const t = f.model.temp; return t && t !== 'K' ? t.replace(/K$/, ' K') : ''; };
  function labels() {
    const ta = tempOf(C.a), tb = tempOf(C.b);
    if (ta && tb && ta !== tb) return [ta, tb];
    const na = base(C.a), nb = base(C.b);
    return na !== nb ? [na, nb] : ['A', 'B'];
  }
  function check(a, b) {
    if (chkCache && chkCache.a === a && chkCache.b === b) return chkCache.res;
    A.prepModel(a.model); A.prepModel(b.model);
    const res = CC.check(a.model, b.model);
    res.identical = a.text === b.text;
    chkCache = { a, b, res };
    pairCache.clear();
    return res;
  }
  /* Default pair: the current file and a comparable partner (lower temperature as A) */
  function forget() {   // pair changed: no current row, nothing selected in the model
    C.cur = null;
    if (st.sel.length) { st.sel = []; st.lastId = null; A.rebuild('keep'); }
  }
  function pickPair() {
    const F = st.files;
    if (F.length < 2) { C.a = C.b = null; return; }
    if (C.a && C.b && F.indexOf(C.a) >= 0 && F.indexOf(C.b) >= 0 && C.a !== C.b) return;
    const cur = F[st.cur] || F[0];
    const T = f => parseFloat(f.model.temp) || 0;
    let best = null;
    for (const f of F) {
      if (f === cur) continue;
      const ok = CC.check(cur.model, f.model).ok;
      if (!best || (ok && !best.ok)) best = { f, ok };
      if (ok) break;
    }
    const other = best.f;
    [C.a, C.b] = T(cur) <= T(other) ? [cur, other] : [other, cur];
    chkCache = null; pairCache.clear(); forget();
  }
  function pairOf(type) {
    const res = check(C.a, C.b);
    const sig = JSON.stringify(st.filters[type]) + JSON.stringify(st.sort[type] || null);
    const hit = pairCache.get(type);
    if (hit && hit.sig === sig) return hit.data;
    const data = CC.pair(type, C.a.model, C.b.model, res, (t, m) => A.filtered(t, m));
    pairCache.set(type, { sig, data });
    return data;
  }

  /* ---------- formatting ---------- */
  const minus = t => String(t).replace(/-/g, '–');
  const sgn = (v, d) => v === null || v === undefined ? '' : (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(d);
  const dDec = mt => Math.max(mt.d, 1);
  function symOf(o, m) {
    if (!o) return '?';
    if (CC.isIdent(o)) return 'x, y, z';
    const aru = CC.aruOf(m, o);
    return minus(CC.opText(o)) + (aru ? ' [' + aru + ']' : '');
  }
  function valCell(v, side) {
    if (!v || v.s === '') return '<td class="num na">–</td>';
    const cls = v.calc ? 'calc' : side && !side.pass ? 'fail' : '';
    const tip = v.calc ? 'Calculated from the coordinates (not in the list of this structure)' : side && !side.pass ? 'Listed, but does not meet the current criteria' : '';
    return `<td class="num ${cls}"${tip ? ` title="${tip}"` : ''}>${esc(v.s)}</td>`;
  }
  const sigOf = row => { const k = row.m.findIndex((x, i) => x.sig !== null); return k < 0 ? null : row.m[k].sig; };

  function shownRows(type) {
    const data = pairOf(type);
    let rows = data.rows;
    if (C.show === 'sig') rows = rows.filter(r => (sigOf(r) || 0) >= C.thr);
    if (C.show === 'A') rows = rows.filter(r => r.status === 'A');
    if (C.show === 'B') rows = rows.filter(r => r.status === 'B');
    if (C.sort === 'sig') rows = rows.slice().sort((x, y) => (sigOf(y) === null ? -1 : sigOf(y)) - (sigOf(x) === null ? -1 : sigOf(x)));
    if (C.sort === 'delta') {
      const k = data.metrics.findIndex(m => m.sig);
      const d = r => r.m[k] && r.m[k].delta !== null ? Math.abs(r.m[k].delta) : -1;
      rows = rows.slice().sort((x, y) => d(y) - d(x));
    }
    return { rows, metrics: data.metrics, all: data.rows };
  }

  /* ---------- rendering ---------- */
  function render() {
    pickPair();
    if (!C.a) { $('#filters').innerHTML = ''; $('#tableWrap').innerHTML = '<div class="empty"><b>Load a second structure</b>Comparing needs two files.</div>'; return; }
    const res = check(C.a, C.b);
    if (!res.ok && C.view !== 'overview') C.view = 'overview';
    renderControls(res);
    if (C.view === 'overview') renderOverview(res); else if (C.plot) renderPlot(); else renderTable();
    renderDetail();
    applyLayout();
  }

  const segC = (key, opts, cur) => `<div class="seg">${opts.map(([v, t]) => `<button data-cs="${key}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  function renderControls(res) {
    const [la, lb] = labels();
    const opt = (f, cur) => `<option value="${st.files.indexOf(f)}" ${f === cur ? 'selected' : ''}>${esc(base(f))}${tempOf(f) ? ' · ' + tempOf(f) : ''}</option>`;
    const files = sel => st.files.map(f => opt(f, sel)).join('');
    const badge = res.ok ? '<span class="cmp-badge ok">● Same structure</span>' : '<span class="cmp-badge bad">● Not comparable</span>';
    let h = `<div class="cmp-row">
      <label>A <select data-c="a">${files(C.a)}</select></label>
      <button class="btn sm ghost icon" data-c="swap" title="Swap A and B">⇄</button>
      <label>B <select data-c="b">${files(C.b)}</select></label>
      ${badge}
      ${res.ok ? `<label title="How the two structures are shown in the model">3D ${segC('view3d', [['single', 'Single'], ['side', 'Side by side'], ['overlay', 'Overlay']], C.view3d)}</label>` : ''}</div>`;
    const views = [['overview', 'Overview']].concat(TYPES.map(t => [t.id, t.name]));
    h += `<div class="cmp-row"><div class="seg cmp-views">${views.map(([id, name]) => {
      const n = id === 'overview' || !res.ok ? '' : ` <span class="n">${pairOf(id).rows.length}</span>`;
      return `<button data-cv="${id}" class="${C.view === id ? 'on' : ''}" ${id !== 'overview' && !res.ok ? 'disabled' : ''}>${name}${n}</button>`;
    }).join('')}</div></div>`;
    if (C.view !== 'overview') {
      const seg = (key, opts, cur) => `<div class="seg">${opts.map(([v, t]) => `<button data-cs="${key}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
      const curIsB = st.files[st.cur] === C.b;
      h += `<div class="cmp-row">
        ${seg('show', [['all', 'All'], ['sig', 'Significant'], ['A', 'Only ' + esc(la)], ['B', 'Only ' + esc(lb)]], C.show)}
        <label title="Significance of a change: |Δ| / √(σA² + σB²)">≥ <select data-c="thr">${[2, 3, 5].map(v => `<option value="${v}" ${C.thr === v ? 'selected' : ''}>${v}σ</option>`).join('')}</select></label>
        <label>Sort ${seg('sort', [['table', 'Table'], ['sig', 'Δ/σ'], ['delta', '|Δ|']], C.sort)}</label>
        ${seg('plot', [['0', 'Table'], ['1', 'Plot']], C.plot ? '1' : '0')}
        ${C.view3d === 'single' ? `<label title="Structure shown in the model">Model ${seg('model', [['a', esc(la)], ['b', esc(lb)]], curIsB ? 'b' : 'a')}</label>` : ''}
      </div>
      <div class="cmp-row cmp-export">
        <button class="btn sm ghost" data-cx="word">Copy for Word</button>
        <button class="btn sm ghost" data-cx="md">Copy Markdown</button>
        <button class="btn sm ghost" data-cx="csv">CSV</button>
        <button class="btn sm ghost" data-cx="print">Print / PDF</button>
        <button class="btn sm ghost" data-cx="image" title="PNG of the model; side by side: both structures in one image">Image</button>
        <span class="cmp-msg muted" id="cmpMsg"></span>
      </div>`;
    }
    $('#filters').innerHTML = h;
  }

  function renderOverview(res) {
    const [la, lb] = labels();
    const ma = C.a.model, mb = C.b.model, ca = ma.cell || {}, cb = mb.cell || {};
    let h = '<div class="cmp-over">';
    if (res.identical) h += '<div class="warn">A and B are the same file.</div>';
    const sgPair = () => A.P.sgHTML(ma.spaceGroupHM || ma.spaceGroup || '?') + ' / ' + A.P.sgHTML(mb.spaceGroupHM || mb.spaceGroup || '?');
    h += '<h4>Check</h4><ul class="cmp-check">' + res.items.map(i =>
      `<li class="${i.ok ? 'ok' : 'bad'}"><b>${i.ok ? '✓' : '✗'}</b> ${esc(i.text)} <span class="muted">– ${i.id === 'sg' ? sgPair() : esc(i.detail)}</span></li>`).join('') + '</ul>';
    if (res.ok && res.transformed.length) {
      h += `<div class="note">B uses another choice of the asymmetric unit for ${res.transformed.length === 1 ? 'residue' : 'residues'} ${res.transformed.map(t => t.res).join(', ')}; it was brought onto A (${esc(minus(CC.opText(res.transformed[0].op)))}${res.transformed.length > 1 ? ' …' : ''}, plus lattice translations). Symmetry operations are given in the frame of A.</div>`;
    }
    if (!res.ok) {
      h += `<div class="note">The interactions are compared only for the same structure in the same space group and setting, with matching atom labels and RMSD ≤ ${CC.LIMITS.rmsd} Å (e.g. one compound at two temperatures). Different space groups, polymorphs and different compounds are not supported yet.</div>`;
    }
    // cell
    const V = c => c.a ? CC.cellVolume(c) : null;
    const rowC = (name, ka, kb, va, vb, d, noPct) => {
      const dv = va !== null && vb !== null && va !== undefined && vb !== undefined ? vb - va : null;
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
      h += `<h4>Interactions</h4><table class="cmp-small cmp-counts"><thead><tr><th></th><th class="num">${esc(la)}</th><th class="num">${esc(lb)}</th><th class="num">both</th><th class="num">only ${esc(la)}</th><th class="num">only ${esc(lb)}</th><th class="num">Δ ≥ ${C.thr}σ</th></tr></thead><tbody>` +
        TYPES.map(t => {
          const rows = pairOf(t.id).rows;
          const n = s => rows.filter(r => r.status === s).length;
          const nA = rows.filter(r => r.a && r.a.pass).length, nB = rows.filter(r => r.b && r.b.pass).length;
          const ns = rows.filter(r => (sigOf(r) || 0) >= C.thr).length;
          return `<tr data-cv="${t.id}" class="link"><td>${t.name}</td><td class="num">${nA}</td><td class="num">${nB}</td><td class="num">${n('both')}</td><td class="num">${n('A')}</td><td class="num">${n('B')}</td><td class="num">${ns || ''}</td></tr>`;
        }).join('') + '</tbody></table>';
      h += '<div class="note">The criteria are those set in the single tabs (H-bond preset, π···π limits, contact level …). Values in grey are listed in that structure but miss the criteria there; values in italics are calculated from the coordinates (not listed, no s.u.).</div>';
    }
    $('#tableWrap').innerHTML = h + '</div>';
  }

  function renderTable() {
    const type = C.view, [la, lb] = labels();
    const { rows, metrics } = shownRows(type);
    if (!rows.length) {
      $('#tableWrap').innerHTML = `<div class="empty"><b>No entries</b>${C.show === 'all' ? 'Neither structure has interactions of this kind with the current criteria.' : 'Nothing matches this selection.'}</div>`;
      return;
    }
    const sigCol = metrics.some(m => m.sig);
    let h = `<table class="cmp-table"><thead><tr><th rowspan="2">${typeOf(type).head}</th><th rowspan="2">Symmetry</th>` +
      metrics.map(mt => `<th colspan="3" class="grp">${mt.t}</th>`).join('') +
      (sigCol ? '<th rowspan="2" class="num" title="|Δ| / √(σA² + σB²) of the distance marked as main value">Δ/σ</th>' : '') + '<th rowspan="2">Status</th></tr><tr>' +
      metrics.map(() => `<th class="num">${esc(la)}</th><th class="num">${esc(lb)}</th><th class="num">Δ</th>`).join('') + '</tr></thead><tbody>';
    for (const r of rows) {
      const s = sigOf(r);
      const stat = r.status === 'both' ? '<span class="badge">both</span>' : `<span class="badge only${r.status}">only ${esc(r.status === 'A' ? la : lb)}</span>`;
      h += `<tr data-k="${esc(r.key)}" class="${r.key === C.cur ? 'sel cur' : ''}"><td>${esc(r.label)}</td><td class="sym">${esc(symOf(r.oA, C.a.model))}</td>` +
        r.m.map((x, i) => valCell(x.a, r.a) + valCell(x.b, r.b) + `<td class="num dl">${x.delta === null ? '' : sgn(x.delta, dDec(metrics[i]))}</td>`).join('') +
        (sigCol ? `<td class="num ${s !== null && s >= C.thr ? 'hi' : ''}">${s === null ? '' : s.toFixed(1)}</td>` : '') + `<td>${stat}</td></tr>`;
    }
    const wrap = $('#tableWrap'), top = wrap.scrollTop;
    wrap.innerHTML = h + '</tbody></table>';
    wrap.scrollTop = top;
  }

  function curRow() {
    if (!C.cur || C.view === 'overview') return null;
    return pairOf(C.view).rows.find(r => r.key === C.cur) || null;
  }
  function renderDetail() {
    const box = $('#detail'); box.hidden = false;
    const r = curRow(), [la, lb] = labels();
    if (!r) {
      box.innerHTML = C.view === 'overview'
        ? '<span class="muted">Choose a kind of interaction above, or click a row of the table.</span>'
        : `<span class="muted">Click a row to show the interaction in the model (${esc(st.files[st.cur] === C.b ? lb : la)}). Switch the structure with “Model”.</span>`;
      return;
    }
    const { metrics } = pairOf(C.view);
    const sideTxt = (s, m) => !s ? 'not found' : s.calc ? 'not listed – calculated from the coordinates' : s.pass ? 'meets the criteria' : 'listed, but misses the criteria';
    const symS = (s, m) => s && s.o ? symOf(s.o, m) : '–';
    const lines = [
      ['Symmetry ' + la, symS(r.a, C.a.model)], ['Symmetry ' + lb, symS(r.b, C.b.model) + (r.b && r.b.o && !CC.isIdent(r.b.o) && symS(r.b, C.b.model) !== symS(r.a, C.a.model) ? ' (own frame of ' + lb + ')' : '')],
      [la, sideTxt(r.a)], [lb, sideTxt(r.b)]
    ];
    metrics.forEach((mt, i) => {
      const x = r.m[i];
      lines.push([mt.t, `${x.a && x.a.s ? x.a.s : '–'} → ${x.b && x.b.s ? x.b.s : '–'}${x.delta !== null ? '  (Δ ' + sgn(x.delta, dDec(mt)) + (x.sig !== null ? ', ' + x.sig.toFixed(1) + 'σ' : '') + ')' : ''}`]);
    });
    box.innerHTML = `<h4>${esc(r.label)}</h4><dl>${lines.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  }

  /* ---------- show a row in the model ---------- */
  function showInModel(r, fit) {
    if (!r) return;
    const curF = st.files[st.cur];
    if ((C.view3d !== 'single' && curF !== C.a) || (curF !== C.a && curF !== C.b)) A.selectFile(st.files.indexOf(C.a));   // re-renders this panel
    const side = st.files[st.cur] === C.b ? r.rowB : r.rowA;
    if (side) { st.sel = [side.id]; st.lastId = side.id; A.rebuild(fit === false ? 'keep' : false); }
    else { st.sel = []; st.lastId = null; A.rebuild('keep'); }
  }

  /* ---------- events ---------- */
  $('#filters').addEventListener('change', e => {
    if (st.tab !== 'compare') return;
    const k = e.target.dataset.c; if (!k) return;
    if (k === 'a' || k === 'b') {
      const f = st.files[+e.target.value];
      if (k === 'a') { if (f === C.b) C.b = C.a; C.a = f; } else { if (f === C.a) C.a = C.b; C.b = f; }
      chkCache = null; pairCache.clear(); forget();
    }
    if (k === 'thr') C.thr = +e.target.value;
    render();
  });
  $('#filters').addEventListener('click', e => {
    if (st.tab !== 'compare') return;
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c === 'swap') { [C.a, C.b] = [C.b, C.a]; chkCache = null; pairCache.clear(); forget(); render(); return; }
    if (b.dataset.cv) { C.view = b.dataset.cv; C.cur = null; render(); return; }
    if (b.dataset.cs) {
      const k = b.dataset.cs, v = b.dataset.v;
      if (k === 'view3d') { setMode(v); return; }
      if (k === 'plot') { C.plot = v === '1'; render(); return; }
      if (k === 'model') {
        const f = v === 'b' ? C.b : C.a;
        if (st.files[st.cur] !== f) { A.selectFile(st.files.indexOf(f)); showInModel(curRow()); }
        render(); return;
      }
      C[k] = v; render(); return;
    }
    if (b.dataset.cx) doExport(b.dataset.cx);
  });
  $('#tableWrap').addEventListener('click', e => {
    if (st.tab !== 'compare') return;
    const tv = e.target.closest('tr[data-cv]');
    if (tv) { C.view = tv.dataset.cv; C.cur = null; render(); return; }
    const tr = e.target.closest('[data-k]'); if (!tr) return;
    const k = tr.dataset.k;
    if (C.cur === k) { C.cur = null; st.sel = []; st.lastId = null; A.rebuild('keep'); render(); return; }
    C.cur = k;
    showInModel(curRow());
    render();
  });
  function move(d) {
    if (C.view === 'overview') return;
    const rows = shownRows(C.view).rows; if (!rows.length) return;
    const i = rows.findIndex(r => r.key === C.cur);
    const j = i < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + d));
    C.cur = rows[j].key;
    showInModel(rows[j]);
    render();
    const tr = document.querySelector(`#tableWrap tr[data-k="${CSS.escape(C.cur)}"]`);
    if (tr) tr.scrollIntoView({ block: 'nearest' });
  }
  // Esc in the app clears the selection: forget the current row as well
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.tab === 'compare' && !document.querySelector('dialog[open]')) C.cur = null; }, true);

  /* ---------- export ---------- */
  function say(t, ok) { const m = $('#cmpMsg'); if (!m) return; m.textContent = t; m.style.color = ok === false ? 'var(--danger)' : ''; clearTimeout(say._t); say._t = setTimeout(() => { m.textContent = ''; }, 3500); }
  function paper() {
    const type = C.view, t = typeOf(type), [la, lb] = labels();
    const { rows, metrics } = shownRows(type);
    const m = C.a.model;
    const codes = new Map();
    const code = o => {
      if (!o || CC.isIdent(o)) return '';
      const k = minus(CC.opText(o));
      if (!codes.has(k)) codes.set(k, codes.size + 1);
      return A.roman(codes.get(k));
    };
    let fail = false, calc = false;
    const val = (v, s) => {
      if (!v || v.s === '') return '–';
      if (v.calc) { calc = true; return v.s + '†'; }
      if (s && !s.pass) { fail = true; return v.s + '*'; }
      return v.s;
    };
    const sm = metrics.findIndex(x => x.sig);
    const dName = sm >= 0 ? 'Δ' + metrics[sm].t.replace(/^d\(|\)$/g, '') : '';
    const headFlat = [t.head].concat(...metrics.map(mt => [`${mt.t} (${la})`, `${mt.t} (${lb})`]), sm >= 0 ? [dName] : []);
    const groups = [{ t: t.head, rowspan: true }].concat(metrics.map(mt => ({ t: mt.t, span: 2 })), sm >= 0 ? [{ t: dName, rowspan: true }] : []);
    const head = [].concat(...metrics.map(() => [la, lb]));
    const body = rows.map(r => [{ t: r.label, sup: code(r.oA) }].concat(...r.m.map(x => [val(x.a, r.a), val(x.b, r.b)]), sm >= 0 ? [r.m[sm].delta === null ? '–' : sgn(r.m[sm].delta, dDec(metrics[sm]))] : []));
    const notes = [];
    if (codes.size) notes.push('Symmetry codes: ' + [...codes.entries()].map(([k, n]) => `(${A.roman(n)}) ${k}`).join('; ') + '.');
    const cgs = [...new Set(rows.flatMap(r => (r.label.match(/Cg\d+/g) || []).map(x => +x.slice(2))))].sort((x, y) => x - y);
    if (cgs.length) notes.push(cgs.map(n => `Cg${n} is the centroid of the ${m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.join('–') : '?'} ring`).join('; ') + '.');
    if (sm >= 0) notes.push(`Δ = value (${lb}) − value (${la}).`);
    if (fail) notes.push('* Does not meet the criteria in this structure.');
    if (calc) notes.push('† Calculated from the coordinates (not within the search range of the listing; no s.u.).');
    const caption = `Table 1. ${t.title} – ${base(C.a)} (${la}) and ${base(C.b)} (${lb}).`;
    return { caption, head, headFlat, groups, body, notes };
  }
  function csv() {
    const type = C.view, [la, lb] = labels();
    const { rows, metrics } = shownRows(type);
    const q = v => { v = String(v === undefined || v === null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ['Interaction', 'Symmetry (frame of ' + la + ')'].concat(...metrics.map(mt => [`${mt.t} ${la}`, `${mt.t} ${lb}`, `Δ ${mt.t}`]), ['Δ/σ', 'Status']);
    const lines = rows.map(r => [r.label, symOf(r.oA, C.a.model)].concat(...r.m.map((x, i) => [
      x.a ? x.a.s + (x.a.calc ? ' (calc)' : r.a && !r.a.pass ? ' (fails criteria)' : '') : '',
      x.b ? x.b.s + (x.b.calc ? ' (calc)' : r.b && !r.b.pass ? ' (fails criteria)' : '') : '',
      x.delta === null ? '' : x.delta.toFixed(dDec(metrics[i]) + 1)]), [sigOf(r) === null ? '' : sigOf(r).toFixed(1), r.status === 'both' ? 'both' : 'only ' + (r.status === 'A' ? la : lb)]));
    return [head].concat(lines).map(l => l.map(q).join(';')).join('\n');
  }
  function doExport(kind) {
    const X = window.XtalExport;
    if (!X || C.view === 'overview') return;
    const fn = ext => base(C.a) + '_vs_' + base(C.b) + '_' + C.view + ext;
    if (kind === 'image') { saveImage(fn('.png')); return; }
    if (kind === 'csv') { A.download(new Blob(['﻿' + csv()], { type: 'text/csv' }), fn('.csv')); say('CSV saved.'); return; }
    const d = paper();
    if (!d.body.length) { say('Nothing to export.', false); return; }
    if (kind === 'word') X.copyWord(d, say);
    if (kind === 'md') X.copyPlain(X.toMarkdown(d), say);
    if (kind === 'print') X.printBody(X.toHTML(d, false), base(C.a) + ' vs ' + base(C.b));
  }

  /* ---------- 3D: side by side (linked viewers) or overlay ---------- */
  let viewer2 = null, frameCache = null;
  function v2() {
    if (!viewer2) { viewer2 = new MolViewer($('#cv2')); viewer2.opts = A.viewer.opts; viewer2.onHover = A.viewer.onHover; }
    return viewer2;
  }
  // effective mode: side/overlay only in the Compare tab, for a comparable pair, while A is the current file
  function mode() {
    if (st.tab !== 'compare' || !C.a || !C.b || st.files.indexOf(C.a) < 0 || st.files.indexOf(C.b) < 0) return 'single';
    if (!check(C.a, C.b).ok) return 'single';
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
  function frameFor(ref) {
    const key = ref + '|' + st.files.indexOf(C.a) + '|' + st.files.indexOf(C.b);
    if (frameCache && frameCache.key === key && frameCache.a === C.a && frameCache.b === C.b) return frameCache.fr;
    const fr = CC.frameBtoA(C.a.model, C.b.model, check(C.a, C.b), ref);
    frameCache = { key, a: C.a, b: C.b, fr };
    return fr;
  }
  function transformScene(sc, f, keepLines) {
    sc.atoms.forEach(a => { a.p = f(a.p); });
    sc.dashes.forEach(d => { d.p1 = f(d.p1); d.p2 = f(d.p2); });
    sc.rings.forEach(r => { r.pts = r.pts.map(f); });
    sc.markers.forEach(m => { m.p = f(m.p); });
    sc.lines = keepLines ? sc.lines.map(l => Object.assign({}, l, { p1: f(l.p1), p2: f(l.p2) })) : [];
  }
  /* Called by the app after every rebuild of A's scene: builds B's scene for the current row */
  function afterRebuild() {
    applyLayout();
    const md = mode(); if (md === 'single') return;
    const r = curRow(), [la, lb] = labels();
    const idxB = st.files.indexOf(C.b);
    const { scene } = A.sceneOf(idxB, r && r.rowB ? [r.rowB.id] : []);
    const res = check(C.a, C.b);
    const ref = r ? r.anchor : ((C.a.model.atoms.find(a => a.el !== 'H' && res.T[a.label]) || {}).label);
    const fr = frameFor(ref);
    transformScene(scene, fr.f, md === 'side');
    scene.atoms.forEach(a => { a.ovl = lb + ' – ' + base(C.b); });
    const v = A.viewer;
    if (md === 'side') {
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
      v.draw();
    }
    C.fr = fr;
    captions(md);
  }
  function sideNote(s) {
    if (!s) return ' <span class="muted">– not found</span>';
    if (s.calc) return ' <span class="muted">– not listed (calc.)</span>';
    if (!s.pass) return ' <span class="muted">– misses the criteria</span>';
    return '';
  }
  function captions(md) {
    const ca = $('#capA'), cb = $('#capB');
    if (md === 'single' || !C.a) { ca.hidden = cb.hidden = true; return; }
    const [la, lb] = labels(), r = curRow();
    const fit = C.fr && C.fr.rmsd !== null ? ` <span class="muted">· fit RMSD ${C.fr.rmsd.toFixed(2)} Å</span>` : '';
    if (md === 'side') {
      ca.innerHTML = `<b>${esc(la)}</b> ${esc(base(C.a))}${r ? sideNote(r.a) : ''}`;
      cb.innerHTML = `<b>${esc(lb)}</b> ${esc(base(C.b))}${r ? sideNote(r.b) : ''}${fit}`;
      ca.hidden = cb.hidden = false;
    } else {
      ca.innerHTML = `<span class="sw-dot" style="background:var(--text)"></span><b>${esc(la)}</b> element colours &nbsp; <span class="sw-dot" style="background:${OVL}"></span><b>${esc(lb)}</b>${r ? sideNote(r.b) : ''}${fit}`;
      ca.hidden = false; cb.hidden = true;
    }
  }
  function setMode(v) {
    C.view3d = v;
    if (v !== 'single' && st.files[st.cur] !== C.a) { A.selectFile(st.files.indexOf(C.a)); showInModel(curRow()); }
    else A.rebuild('keep');
    render();
  }
  function tabChanged() {
    if (st.tab === 'compare' && C.a && C.view3d !== 'single' && st.files[st.cur] !== C.a && check(C.a, C.b).ok) {
      A.selectFile(st.files.indexOf(C.a));
      return;
    }
    A.rebuild('keep');   // adds B (compare tab) or removes it again (other tabs)
  }
  function saveImage(name) {
    const v = A.viewer, md = mode();
    let c;
    if (md === 'side') {
      const k = 2, a = v.renderImage({ scale: k, legend: true }), b = viewer2.renderImage({ scale: k, legend: true });
      c = document.createElement('canvas'); c.width = a.width + b.width; c.height = Math.max(a.height, b.height);
      const g = c.getContext('2d');
      g.drawImage(a, 0, 0); g.drawImage(b, a.width, 0);
      g.fillStyle = v.opts.fgMuted || '#888'; g.fillRect(a.width - 1, 0, 2, c.height);
      const [la, lb] = labels();
      g.font = `600 ${13 * k}px system-ui, sans-serif`; g.fillStyle = v.opts.fg; g.textBaseline = 'bottom';
      g.fillText(la + ' – ' + base(C.a), 10 * k, c.height - 8 * k);
      g.fillText(lb + ' – ' + base(C.b), a.width + 10 * k, c.height - 8 * k);
    } else c = v.renderImage({ scale: 2, legend: true });
    c.toBlob(blob => { A.download(blob, name); say('Image saved.'); }, 'image/png');
  }

  /* ---------- scatter plot: main distance A against B ---------- */
  function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }
  function renderPlot() {
    const type = C.view, [la, lb] = labels();
    const { rows, metrics } = shownRows(type);
    const k = Math.max(0, metrics.findIndex(m => m.sig)), mt = metrics[k];
    const pts = rows.filter(r => r.m[k].a && r.m[k].b && r.m[k].a.v !== null && r.m[k].b.v !== null);
    if (!pts.length) { $('#tableWrap').innerHTML = '<div class="empty"><b>Nothing to plot</b>No row has values in both structures.</div>'; return; }
    const vals = pts.flatMap(r => [r.m[k].a.v, r.m[k].b.v]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.06 || 0.05; lo -= pad; hi += pad;
    const W = 600, H = 470, L = 64, Rm = 18, T = 14, B = 52;
    const sx = v => L + (v - lo) / (hi - lo) * (W - L - Rm), sy = v => H - B - (v - lo) / (hi - lo) * (H - T - B);
    const step = niceStep((hi - lo) / 5), dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const unit = /^[∠α]/.test(mt.t) ? '°' : 'Å';
    let g = '';
    for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) {
      g += `<line class="grid" x1="${sx(t)}" y1="${T}" x2="${sx(t)}" y2="${H - B}"/><line class="grid" x1="${L}" y1="${sy(t)}" x2="${W - Rm}" y2="${sy(t)}"/>`;
      g += `<text x="${sx(t)}" y="${H - B + 16}" text-anchor="middle">${t.toFixed(dec)}</text><text x="${L - 8}" y="${sy(t) + 4}" text-anchor="end">${t.toFixed(dec)}</text>`;
    }
    g += `<line class="ax" x1="${L}" y1="${H - B}" x2="${W - Rm}" y2="${H - B}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${H - B}"/>`;
    g += `<line class="diag" x1="${sx(lo)}" y1="${sy(lo)}" x2="${sx(hi)}" y2="${sy(hi)}"/>`;
    g += `<text class="lab" x="${(L + W - Rm) / 2}" y="${H - 12}" text-anchor="middle">${esc(mt.t)} at ${esc(la)} / ${unit}</text>`;
    g += `<text class="lab" transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(mt.t)} at ${esc(lb)} / ${unit}</text>`;
    // current point last, so it is drawn on top
    const order = pts.filter(r => r.key !== C.cur).concat(pts.filter(r => r.key === C.cur));
    for (const r of order) {
      const x = r.m[k], sig = (sigOf(r) || 0) >= C.thr, calc = x.a.calc || x.b.calc;
      const cls = 'p' + (calc ? ' calc' : sig ? ' sig' : '') + (r.key === C.cur ? ' cur' : '');
      g += `<circle class="${cls}" data-k="${esc(r.key)}" cx="${sx(x.a.v).toFixed(1)}" cy="${sy(x.b.v).toFixed(1)}" r="${r.key === C.cur ? 6.5 : 4.5}"><title>${esc(r.label)} – ${esc(x.a.s)} → ${esc(x.b.s)}${x.sig !== null ? ' (' + x.sig.toFixed(1) + 'σ)' : ''}</title></circle>`;
    }
    $('#tableWrap').innerHTML = `<div class="cmp-plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(mt.t)} at ${esc(la)} against ${esc(lb)}">${g}</svg>
      <div class="legend"><span><i style="background:var(--accent)"></i>change ≥ ${C.thr}σ</span><span><i style="background:var(--muted)"></i>smaller change</span><span><i style="border:1.5px solid var(--muted)"></i>calculated (no s.u.)</span><span>dashed: no change · above: longer at ${esc(lb)}</span></div></div>`;
  }

  window.XtalCompare = { render, refresh: render, move, state: C, afterRebuild, tabChanged };
  if (A.renderTabs) A.renderTabs();
})();
