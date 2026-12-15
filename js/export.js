/* XtalContacts – export: paper tables (Markdown, print/PDF, Word), CIF loops, images, CSV */
(function () {
  'use strict';
  const A = window.__app;
  const P = A.P;
  const $ = s => document.querySelector(s);
  const esc = A.esc;
  const dlg = $('#exportDlg');
  const LSK = 'xtalcontacts.export';

  /* ---------- export settings (remembered per browser) ---------- */
  const ex = Object.assign({
    kind: 'table', scope: 'auto', tab: null, strip: false, minus: '–', mdSup: 'html', preview: 'paper',
    captions: {}, numbering: 'table', includeImg: false,
    // report (all tables): which tables, header block, figures (print / PDF)
    reportTabs: { hb: true, chpi: true, yxpi: true, pipi: true, cnt: false, cg: false }, reportHead: true, figView: false, figTables: false,
    reportTabsCmp: { hb: true, chpi: true, yxpi: true, pipi: true, cnt: false, cg: true, bond: true, angle: false, shift: false },
    csvSep: ';', imgScale: 2, transparent: false, legend: true
  }, load());
  function load() { try { return JSON.parse(localStorage.getItem(LSK)) || {}; } catch (e) { return {}; } }
  function save() { try { const o = Object.assign({}, ex); delete o.tab; localStorage.setItem(LSK, JSON.stringify(o)); } catch (e) { /* ignore */ } }

  const TAB_TITLES = {
    hb: 'Hydrogen-bond geometry (Å, °)',
    chpi: 'X–H···π interactions (Å, °)',
    yxpi: 'Y–X···π interactions (Å, °)',
    pipi: 'π···π interactions (Å, °)',
    cnt: 'Short intermolecular contacts (Å)',
    cg: 'Ring centroids (fractional coordinates)'
  };
  const FIG_NAMES = { hb: 'hydrogen bonds', chpi: 'X–H···π interactions', yxpi: 'Y–X···π interactions', pipi: 'π···π interactions', cnt: 'short contacts', cg: 'ring centroids' };
  // compare mode: tables, rows, captions, figures and CSV come from the comparison (compare.js)
  const CMP = () => window.XtalCompare && window.XtalCompare.active() ? window.XtalCompare : null;
  const tabName = id => { const X = CMP(); if (X) { const t = X.exportTabs().find(x => x.id === id); if (t) return t.name; } return (A.TABS.find(t => t.id === id) || {}).name || id; };
  const capKey = tab => (CMP() ? 'cmp:' : '') + tab;
  const defaultCaption = tab => CMP() ? CMP().caption(tab) : 'Table 1. ' + TAB_TITLES[tab] + ' for ' + A.baseName() + '.';
  const reportSet = () => CMP() ? ex.reportTabsCmp : ex.reportTabs;
  const baseName = () => CMP() ? CMP().fileBase() : A.baseName();
  const imageOf = o => CMP() ? CMP().canvas(o) : A.viewer.renderImage(o);

  /* ---------- rows to export ---------- */
  const isReport = () => ex.kind === 'table' && ex.tab === 'report';
  function rowsOf(tab, scope) {
    if (CMP()) return CMP().exportRows(tab, scope);
    const st = A.state;
    const all = A.filtered(tab);
    const selIn = all.filter(r => st.sel.indexOf(r.id) >= 0);
    const useSel = scope === 'sel' || (scope === 'auto' && selIn.length > 0);
    return { rows: useSel ? selIn : all, useSel, nSel: selIn.length, nAll: all.length };
  }
  function exportRows() { return rowsOf(ex.tab, ex.scope); }

  /* ---------- report: all chosen tables, rows per table by "Auto" ---------- */
  const REPORT_TABS = () => CMP() ? CMP().exportTabs().map(t => t.id) : A.TABS.filter(t => t.id !== 'struct').map(t => t.id);
  function reportData() {
    const parts = [];
    REPORT_TABS().forEach(tab => {
      if (!reportSet()[tab]) return;
      const R = rowsOf(tab, 'auto');
      if (!R.rows.length) return;
      const d = paperData(tab, R.rows);   // symmetry codes and their footnote per table
      d.caption = d.caption.replace(/^Table\s+[^\s.]+\./, 'Table ' + (parts.length + 1) + '.');
      parts.push({ tab, d, rows: R.rows, useSel: R.useSel });
    });
    return { head: ex.reportHead ? headInfo() : null, parts };
  }

  /* Header block: compound, formula, space group (ITA style), cell, T, R, source */
  function headInfo() {
    if (CMP()) return CMP().headRows();
    const m = A.state.model, c = m.cell || {};
    const sg = m.spaceGroupHM || m.spaceGroup || '';
    const rows = [];
    rows.push(['Compound', { t: m.name || A.baseName() }]);
    if (m.formula) rows.push(['Formula', { t: m.formula }]);
    if (sg) rows.push(['Space group', { sg }]);
    if (c.a) {
      rows.push(['Cell', { t: `a = ${c.a_s}, b = ${c.b_s}, c = ${c.c_s} Å` }]);
      rows.push(['', { t: `α = ${c.alpha_s}, β = ${c.beta_s}, γ = ${c.gamma_s}°` }]);
    }
    if (m.temp && m.temp !== 'K') rows.push(['T', { t: m.temp.replace(/K$/, ' K') }]);
    if (m.R) rows.push(['R', { t: m.R }]);
    rows.push(['Source', { t: A.currentFile().name + (m.source === 'cif' ? ' – interactions computed with PLATON\'s criteria' : ' – values from the PLATON listing') }]);
    return rows;
  }
  // Space group as Markdown / plain text (Unicode subscripts and combining overbar)
  const SUBS = { 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅' };
  function sgText(sg, md) {
    return P.sgHTML(sg)
      .replace(/<span[^>]*>(\d)<\/span>/g, '$1\u0305')
      .replace(/<sub>(\d)<\/sub>/g, (_, d) => md && ex.mdSup === 'pandoc' ? '~' + d + '~' : md ? '<sub>' + d + '</sub>' : SUBS[d] || d)
      .replace(/<i>(.*?)<\/i>/g, md ? '*$1*' : '$1');
  }
  function headHTML(H, inline) {
    const font = inline ? 'font-family:\'Times New Roman\',Times,serif;font-size:10pt;color:#000;' : '';
    const td = (t, k) => `<td${inline ? ` style="${font}padding:0 10pt 1pt 0;vertical-align:top${k ? '' : ';font-weight:bold'}"` : ''}>${t}</td>`;
    return `<table class="head"${inline ? ' style="border-collapse:collapse;margin:0 0 14pt"' : ''}>` + H.map(([k, v]) =>
      '<tr>' + td(esc(k), 0) + td(v.sg ? P.sgHTML(v.sg) : esc(v.t), 1) + '</tr>').join('') + '</table>';
  }
  const headMD = H => H.map(([k, v]) => (k ? `**${k}:** ` : '') + (v.sg ? sgText(v.sg, true) : v.t.replace(/\|/g, '\\|'))).join('  \n') + '\n\n';
  const headPlain = H => H.map(([k, v]) => (k ? k + ': ' : '') + (v.sg ? sgText(v.sg, false) : v.t)).join('\n');

  /* Figure of one table: its exported rows shown in the model, in the current orientation.
     The selection and the view are restored afterwards. */
  function tableFigure(rows, tab) {
    if (CMP()) return CMP().figure(tab, rows);
    const st = A.state, v = A.viewer;
    const keep = { sel: st.sel.slice(), lastId: st.lastId, R: v.R, center: v.center.slice(), scale: v.scale, pan: v.pan.slice() };
    try {
      st.sel = rows.map(r => r.id);
      A.rebuild('keep');
      const sc = v.scene;
      const pts = sc.atoms.filter(a => a.hl).map(a => a.p).concat(sc.markers.map(m => m.p));
      v.fit(pts.length ? pts : sc.atoms.map(a => a.p), false, 6);
      return v.renderImage({ scale: 3, transparent: false, legend: true }).toDataURL('image/png');
    } finally {
      st.sel = keep.sel; st.lastId = keep.lastId;
      A.rebuild('keep');
      cancelAnimationFrame(v._anim);
      v.R = keep.R; v.center = keep.center; v.scale = keep.scale; v.pan = keep.pan;
      v.draw();
    }
  }

  /* ---------- paper table model ---------- */
  const strip = v => ex.strip ? String(v).replace(/\(\d+\)/g, '') : String(v);
  const num = (v, d) => v === null || v === undefined || isNaN(v) ? '' : (+v).toFixed(d);
  const minus = t => String(t).replace(/-/g, ex.minus);

  function paperData(tab, rows) {
    if (CMP()) {
      const d = CMP().paper(tab, rows, { strip: ex.strip, minus: ex.minus });
      if (ex.captions[capKey(tab)]) d.caption = ex.captions[capKey(tab)];
      return d;
    }
    const m = A.state.model;
    const codes = new Map();
    if (ex.numbering === 'viewer') A.state.codes.forEach((n, op) => codes.set(op, n));
    const code = aru => {
      if (!aru || P.isIdentity(aru)) return '';
      const op = A.opOf(aru);
      if (!codes.has(op)) codes.set(op, Math.max(0, ...codes.values()) + 1);
      return A.roman(codes.get(op));
    };
    const cgUsed = [];
    const useCg = n => { if (cgUsed.indexOf(n) < 0) cgUsed.push(n); return 'Cg' + n; };
    let head = [], body = [];
    if (tab === 'hb') {
      head = ['D–H···A', 'D–H', 'H···A', 'D···A', 'D–H···A'];
      body = rows.map(r => [{ t: `${r.D}–${r.H}···${r.A}`, sup: code(r.aru) }, strip(r.dh_s), strip(r.ha_s), strip(r.da_s), strip(r.dha_s)]);
    } else if (tab === 'chpi') {
      head = ['X–H···Cg', 'H···Cg', 'H-Perp', 'X···Cg', 'X–H···Cg', 'γ'];
      body = rows.map(r => [{ t: `${r.X}–${r.H}···${useCg(r.cgJ)}`, sup: code(r.aru) }, strip(r.hcg_s), num(r.hperp, 2), strip(r.xcg_s), num(r.angle, 0), num(r.gamma, 1)]);
    } else if (tab === 'yxpi') {
      head = ['Y–X···Cg', 'X···Cg', 'X-Perp', 'Y···Cg', 'Y–X···Cg', 'γ'];
      body = rows.map(r => [{ t: `${r.Y}–${r.X}···${useCg(r.cgJ)}`, sup: code(r.aru) }, strip(r.xcg_s), num(r.xperp, 3), strip(r.ycg_s), strip(r.angle_s), num(r.gamma, 1)]);
    } else if (tab === 'pipi') {
      head = ['Cg(I)···Cg(J)', 'Cg···Cg', 'α', 'β', 'γ', 'CgI_Perp', 'CgJ_Perp', 'Slippage'];
      body = rows.map(r => [{ t: `${useCg(r.cgI)}···${useCg(r.cgJ)}`, sup: code(r.aru) }, strip(r.cgcg_s), strip(r.alpha_s), num(r.beta, 1), num(r.gamma, 1), strip(r.perpI_s), strip(r.perpJ_s), r.slip === null ? '–' : num(r.slip, 3)]);
    } else if (tab === 'cnt') {
      head = ['I···J', 'd(I···J)', 'ΣvdW', 'd − ΣvdW'];
      body = rows.map(r => [{ t: `${r.I}···${r.J}`, sup: code(r.aru) }, strip(r.d_s), num(r.sumrad, 2), minus(num(r.del, 2))]);
    } else if (tab === 'cg') {
      head = ['Cg', 'Ring atoms', 'x', 'y', 'z'];
      body = rows.map(r => [{ t: 'Cg' + r.n }, r.atoms, num(r.frac[0], 5), num(r.frac[1], 5), num(r.frac[2], 5)]);
    }
    const notes = [];
    const ops = [...codes.entries()].filter(([op]) => body.length && usedOps(rows, op)).sort((a, b) => a[1] - b[1]);
    if (ops.length) notes.push('Symmetry codes: ' + ops.map(([op, n]) => `(${A.roman(n)}) ${minus(P.aruText(m, op))}`).join('; ') + '.');
    if (cgUsed.length) {
      const ringOf = n => m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.join('–') : '?';
      notes.push(cgUsed.slice().sort((a, b) => a - b).map(n => `Cg${n} is the centroid of the ${ringOf(n)} ring`).join('; ') + '.');
    }
    if (tab === 'pipi') notes.push('α = dihedral angle between the ring planes; β = angle between the Cg(I)→Cg(J) vector and the normal to plane I; γ = angle between that vector and the normal to plane J; CgI_Perp / CgJ_Perp = perpendicular distance of Cg(I) on ring J / of Cg(J) on ring I; slippage = distance between Cg(I) and the perpendicular projection of Cg(J) on ring I.');
    if (tab === 'chpi') notes.push('H-Perp = perpendicular distance of H on the ring plane; γ = angle between the H→Cg vector and the ring normal.');
    if (tab === 'yxpi') notes.push('X-Perp = perpendicular distance of X on the ring plane; γ = angle between the X→Cg vector and the ring normal.');
    const caption = ex.captions[tab] || defaultCaption(tab);
    return { caption, head, body, notes };
  }
  function usedOps(rows, op) { return rows.some(r => r.aru && !P.isIdentity(r.aru) && A.opOf(r.aru) === op); }

  /* ---------- renderers ---------- */
  const cellText = c => typeof c === 'object' ? c.t : c;
  function toHTML(d, inline) {
    const font = 'font-family:\'Times New Roman\',Times,serif;font-size:10pt;color:#000;';
    const thS = inline ? ` style="${font}font-weight:bold;padding:2pt 7pt;border-top:1.5pt solid #000;border-bottom:.75pt solid #000;text-align:center;white-space:nowrap"` : '';
    const thS0 = inline ? thS.replace('text-align:center', 'text-align:left') : '';
    const tdS = (i, last) => inline ? ` style="${font}padding:2pt 7pt;text-align:${i ? 'center' : 'left'};white-space:nowrap${last ? ';border-bottom:1.5pt solid #000' : ''}"` : (i ? ' class="num"' : '');
    const cell = c => typeof c === 'object' ? esc(c.t) + (c.sup ? `<sup>${c.sup}</sup>` : '') : esc(c);
    let h = `<p class="cap"${inline ? ` style="${font}margin:0 0 4pt"` : ''}>${esc(d.caption)}</p>`;
    if (d.groups) {
      // two header rows: groups (colspan, or rowspan 2 for single columns) above the sub-headers
      const gS = (g, i) => inline ? ` style="${font}font-weight:bold;padding:2pt 7pt;border-top:1.5pt solid #000;${g.rowspan ? 'border-bottom:.75pt solid #000;' : 'border-bottom:.5pt solid #000;'}text-align:${i ? 'center' : 'left'};white-space:nowrap"` : ` class="${i ? 'num ' : ''}${g.rowspan ? '' : 'grp'}"`;
      const sS = inline ? ` style="${font}font-weight:bold;padding:2pt 7pt;border-bottom:.75pt solid #000;text-align:center;white-space:nowrap"` : ' class="num sub"';
      h += `<table${inline ? ' style="border-collapse:collapse"' : ''}><thead><tr>` +
        d.groups.map((g, i) => `<th${gS(g, i)}${g.rowspan ? ' rowspan="2"' : ` colspan="${g.span}"`}>${esc(g.t)}</th>`).join('') + '</tr><tr>' +
        d.head.map(t => `<th${sS}>${esc(t)}</th>`).join('') + '</tr></thead><tbody>';
    } else
    h += `<table${inline ? ' style="border-collapse:collapse"' : ''}><thead><tr>` + d.head.map((t, i) => `<th${i ? thS : thS0}${!inline && i ? ' class="num"' : ''}>${esc(t)}</th>`).join('') + '</tr></thead><tbody>';
    d.body.forEach((r, k) => { h += '<tr>' + r.map((c, i) => `<td${tdS(i, k === d.body.length - 1)}>${cell(c)}</td>`).join('') + '</tr>'; });
    h += '</tbody></table>';
    d.notes.forEach(n => { h += `<p class="fn"${inline ? ` style="${font}font-size:9pt;margin:4pt 0 0"` : ''}>${esc(n)}</p>`; });
    return h;
  }
  function toMarkdown(d) {
    const sup = c => typeof c === 'object' && c.sup ? (ex.mdSup === 'pandoc' ? `^${c.sup}^` : `<sup>${c.sup}</sup>`) : '';
    const cell = c => String(cellText(c)).replace(/\|/g, '\\|') + sup(c);
    const H = d.headFlat || d.head;
    const lines = [`**${d.caption}**`, '', '| ' + H.join(' | ') + ' |', '|' + H.map((_, i) => i ? ':---:' : ':---').join('|') + '|'];
    d.body.forEach(r => lines.push('| ' + r.map(cell).join(' | ') + ' |'));
    if (d.notes.length) { lines.push(''); d.notes.forEach(n => lines.push(n, '')); }
    return lines.join('\n').trim() + '\n';
  }
  function toPlain(d) {
    const cell = c => cellText(c) + (typeof c === 'object' && c.sup ? '^' + c.sup : '');
    return [d.caption, (d.headFlat || d.head).join('\t')].concat(d.body.map(r => r.map(cell).join('\t'))).concat(d.notes).join('\n');
  }

  /* ---------- CIF loops ---------- */
  function siteSymmetry(aru) {
    const m = A.state.model;
    if (!aru || P.isIdentity(aru)) return '.';
    const a = P.parseARU(aru), op = m.symops[a.s - 1];
    if (!op || !m.cifSymops) return '?';
    const t = op.t.map((v, i) => v + a.tr[i]);
    for (const c of m.cifSymops) {
      if (!c.R.every((row, i) => row.every((v, j) => Math.abs(v - op.R[i][j]) < 1e-6))) continue;
      const n = t.map((v, i) => v - c.t[i]);
      if (n.every(v => Math.abs(v - Math.round(v)) < 1e-4)) {
        const k = n.map(v => Math.round(v) + 5);
        if (k.some(v => v < 0 || v > 9)) return '?';
        return c.id + '_' + k.join('');
      }
    }
    return '?';
  }
  function cifLoop(tab, rows) {
    const m = A.state.model;
    if (m.source !== 'cif') return { error: 'CIF loops need the original CIF: the operator numbering of the site-symmetry codes refers to its symmetry list. Load the CIF instead of the listing.' };
    const pad = (v, w) => { v = String(v); return v + ' '.repeat(Math.max(1, w - v.length)); };
    if (tab === 'hb') {
      const tags = ['_geom_hbond_atom_site_label_D', '_geom_hbond_atom_site_label_H', '_geom_hbond_atom_site_label_A',
        '_geom_hbond_distance_DH', '_geom_hbond_distance_HA', '_geom_hbond_distance_DA', '_geom_hbond_angle_DHA', '_geom_hbond_site_symmetry_A'];
      const data = rows.map(r => [r.D, r.H, r.A, r.dh_s, r.ha_s, r.da_s, r.dha_s, siteSymmetry(r.aru)]);
      return { text: loopText(tags, data, pad) };
    }
    if (tab === 'cnt') {
      const tags = ['_geom_contact_atom_site_label_1', '_geom_contact_atom_site_label_2', '_geom_contact_distance',
        '_geom_contact_site_symmetry_1', '_geom_contact_site_symmetry_2', '_geom_contact_publ_flag'];
      const data = rows.map(r => [r.I, r.J, r.d_s, '.', siteSymmetry(r.aru), '?']);
      return { text: loopText(tags, data, pad) };
    }
    return { error: 'The CIF dictionary has loops for hydrogen bonds (_geom_hbond_*) and contacts (_geom_contact_*) only. Choose the H-bonds or Contacts table.' };
  }
  function loopText(tags, data, pad) {
    const w = tags.map((_, i) => Math.max(...data.map(r => String(r[i]).length), 1) + 1);
    const head = `# ${data.length} rows exported by XtalContacts (${new Date().toISOString().slice(0, 10)}), PLATON criteria\n`;
    return head + 'loop_\n' + tags.map(t => ' ' + t).join('\n') + '\n' + data.map(r => ' ' + r.map((v, i) => pad(v, w[i])).join('').trimEnd()).join('\n') + '\n';
  }

  /* ---------- CSV (all table columns) ---------- */
  function csvText(tab, rows) {
    if (CMP()) return CMP().csv(tab, rows, ex.csvSep === 'tab' ? '\t' : ex.csvSep);
    const cols = A.COLS[tab] || [];
    const sep = ex.csvSep === 'tab' ? '\t' : ex.csvSep;
    const q = v => { v = String(v === undefined || v === null ? '' : v); return v.indexOf(sep) >= 0 || /["\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const plain = (c, r) => c.csv ? c.csv(r) : (c.h ? c.h(r).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"') : r[c.k]);
    return [cols.map(c => q(A.colHead ? A.colHead(c) : c.t)).join(sep)].concat(rows.map(r => cols.map(c => q(plain(c, r))).join(sep))).join('\n');
  }

  /* ---------- dialog ---------- */
  function open(kind) {
    if (!A.state.model) return;
    if (kind) ex.kind = kind;
    if (CMP()) {
      const ids = CMP().exportTabs().map(t => t.id);
      ex.tab = ids.indexOf(A.state.tab) >= 0 ? A.state.tab : (ids[0] || 'report');
      if (ex.kind === 'cif') ex.kind = 'table';
    } else ex.tab = A.state.tab === 'struct' || !A.TABS.some(t => t.id === A.state.tab) ? 'hb' : A.state.tab;
    const cifBtn = $('#expKind [data-kind="cif"]'); if (cifBtn) cifBtn.hidden = !!CMP();
    renderAll();
    dlg.showModal();
  }
  $('#btnExport').addEventListener('click', () => open());
  $('#btnTable').addEventListener('click', () => open('table'));
  $('#btnPng').addEventListener('click', () => open('image'));
  $('#expKind').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]'); if (!b) return;
    ex.kind = b.dataset.kind; save(); renderAll();
  });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });   // click on the backdrop

  const sel = (key, opts, cur) => `<select data-x="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const swx = (key, on, text) => `<label class="sw"><input type="checkbox" data-x="${key}" ${on ? 'checked' : ''}><i></i>${text}</label>`;
  const seg = (key, opts, cur) => `<div class="seg">${opts.map(([v, t]) => `<button type="button" data-x="${key}" data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`;

  function renderAll() {
    [...$('#expKind').children].forEach(b => b.classList.toggle('on', b.dataset.kind === ex.kind));
    renderOpts(); renderPreview();
  }
  function rowScopeHTML() {
    const tabs = CMP() ? CMP().exportTabs() : A.TABS.filter(t => t.id !== 'struct' && (ex.kind !== 'cif' || t.id === 'hb' || t.id === 'cnt'));
    if (ex.tab === 'report' && ex.kind !== 'table') ex.tab = tabs[0] ? tabs[0].id : 'hb';
    const opts = tabs.map(t => [t.id, t.name]).concat(ex.kind === 'table' ? [['report', 'Report (all tables)']] : []);
    if (isReport()) return reportScopeHTML(opts);
    const R = exportRows();
    return `<div class="row"><h5>Data</h5></div>
      <div class="row"><label class="muted">Table</label>${sel('tab', opts, ex.tab)}</div>
      <div class="row"><label class="muted">Rows</label>${seg('scope', [['auto', 'Auto'], ['sel', `Selected (${R.nSel})`], ['all', `Filtered (${R.nAll})`]], ex.scope)}
      <div class="note">${R.rows.length} row${R.rows.length === 1 ? '' : 's'} – ${R.useSel ? 'the selected rows' : 'all rows that pass the current filters'}, in table order.</div></div>`;
  }
  function reportScopeHTML(opts) {
    let n = 0;
    const list = REPORT_TABS().map(tab => {
      const R = rowsOf(tab, 'auto');
      const on = !!reportSet()[tab] && R.rows.length > 0;
      if (on) n++;
      const what = !R.nAll ? 'no rows' : R.useSel ? `${R.nSel} selected` : `all ${R.nAll} filtered`;
      return `<label class="sw rep-tab${R.nAll ? '' : ' off'}"><input type="checkbox" data-rt="${tab}" ${reportSet()[tab] ? 'checked' : ''} ${R.nAll ? '' : 'disabled'}><i></i>
        <span>${esc(tabName(tab))}</span><span class="muted">${what}</span>${on ? `<span class="tno">Table ${n}</span>` : ''}</label>`;
    }).join('');
    const caps = reportData().parts.map(p => `<div class="row"><label class="muted">${esc(p.d.caption.match(/^Table \d+/) ? p.d.caption.match(/^Table \d+/)[0] : tabName(p.tab))}</label><textarea rows="2" data-x="caption" data-tab="${p.tab}">${esc(p.d.caption)}</textarea></div>`).join('');
    return `<div class="row"><h5>Data</h5></div>
      <div class="row"><label class="muted">Table</label>${sel('tab', opts, ex.tab)}</div>
      <div class="row rep-list">${list}
      <div class="note">Rows per table: the selected rows of that table, or – if none are selected there – all rows that pass its filters. Tables are numbered in this order; each has its own symmetry codes (I, II …) and footnotes.</div></div>
      ${swx('reportHead', ex.reportHead, 'Header block')}
      <div class="note">${CMP() ? 'Both structures (names, temperatures), space group, both cells, R, superposition and source' : 'Compound, formula, space group, cell, T, R and source'} above the tables.</div>
      <div class="row"><h5>Figures <span class="muted">(print / PDF)</span></h5></div>
      ${swx('figTables', ex.figTables, 'One figure per table')}
      ${swx('figView', ex.figView, 'Current view')}
      <div class="note">A table figure shows that table's rows in the model${CMP() ? ' (side by side: both structures)' : ''}, in the current orientation, with its symmetry legend. The current view comes last, exactly as shown.</div>
      ${caps ? `<div class="row"><h5>Captions</h5></div>${caps}` : ''}`;
  }
  function renderOpts() {
    let h = '';
    if (isReport()) {
      h += rowScopeHTML();
      h += `<div class="row"><h5>Table</h5></div>
        ${swx('strip', ex.strip, 'drop s.u. (values in parentheses)')}
        <div class="row"><label class="muted">Minus sign in codes</label>${seg('minus', [['–', '1–x'], ['−', '1−x'], ['-', '1-x']], ex.minus)}</div>
        <div class="row"><h5>Output</h5></div>
        <div class="row"><label class="muted">Preview</label>${seg('preview', [['paper', 'Formatted'], ['md', 'Markdown']], ex.preview)}</div>
        <div class="row"><label class="muted">Markdown superscript</label>${sel('mdSup', [['html', '<sup>I</sup> (GitHub, most editors)'], ['pandoc', '^I^ (Pandoc)']], ex.mdSup)}</div>
        <div class="note">“Copy for Word” and Markdown contain the header and all tables; figures are added by “Print / PDF” only.</div>`;
    } else if (ex.kind === 'table') {
      h += rowScopeHTML();
      h += `<div class="row"><h5>Table</h5></div>
        <div class="row"><label class="muted">Caption</label><textarea rows="3" data-x="caption">${esc(ex.captions[capKey(ex.tab)] || defaultCaption(ex.tab))}</textarea></div>
        ${swx('strip', ex.strip, 'drop s.u. (values in parentheses)')}
        ${CMP() ? '' : `<div class="row"><label class="muted">Symmetry codes</label>${sel('numbering', [['table', 'I, II, III … in table order'], ['viewer', 'as in the viewer legend']], ex.numbering)}</div>`}
        <div class="row"><label class="muted">Minus sign in codes</label>${seg('minus', [['–', '1–x'], ['−', '1−x'], ['-', '1-x']], ex.minus)}</div>
        <div class="row"><h5>Output</h5></div>
        <div class="row"><label class="muted">Preview</label>${seg('preview', [['paper', 'Formatted'], ['md', 'Markdown']], ex.preview)}</div>
        <div class="row"><label class="muted">Markdown superscript</label>${sel('mdSup', [['html', '<sup>I</sup> (GitHub, most editors)'], ['pandoc', '^I^ (Pandoc)']], ex.mdSup)}</div>
        ${swx('includeImg', ex.includeImg, 'print: add the current view as figure')}
        <div class="note">“Copy for Word” puts a formatted table on the clipboard – paste it into Word, LibreOffice or Google Docs. “Print / PDF” opens the print dialog; choose “Save as PDF” there.</div>`;
    } else if (ex.kind === 'cif') {
      if (ex.tab !== 'hb' && ex.tab !== 'cnt') ex.tab = 'hb';
      h += rowScopeHTML();
      h += `<div class="note">Site-symmetry codes (n_klm) use the operator numbering of the CIF's own symmetry loop; “.” is the identity. s.u. as computed (PLATON rules).</div>`;
    } else if (ex.kind === 'image') {
      const v = A.viewer;
      h += `<div class="row"><h5>Image</h5></div>
        <div class="row"><label class="muted">Resolution</label>${seg('imgScale', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], ex.imgScale)}
        <div class="note">${Math.round(v.w * ex.imgScale) * (v.linked ? 2 : 1)} × ${Math.round(v.h * ex.imgScale)} px – the current view${v.linked ? ' (both structures side by side)' : ''} at ${ex.imgScale}× pixel density. Resize the viewer to change the aspect ratio.</div></div>
        ${swx('transparent', ex.transparent, 'transparent background')}
        ${swx('legend', ex.legend, 'symmetry-code legend')}
        <div class="note">Tip: with a transparent background, choose the light theme first so that labels and the cell stay dark.</div>`;
    } else if (ex.kind === 'csv') {
      h += rowScopeHTML();
      h += `<div class="row"><label class="muted">Separator</label>${seg('csvSep', [[';', 'Semicolon'], [',', 'Comma'], ['tab', 'Tab']], ex.csvSep)}</div>
        <div class="note">${CMP() ? 'Values of both structures, Δ and Δ/σ' : 'All columns of the table as shown in the app'}, UTF-8 with BOM (opens directly in Excel).</div>`;
    }
    $('#expOpts').innerHTML = h;
    renderActions();
  }
  function renderActions() {
    const B = (id, text, primary) => `<button type="button" class="btn ${primary ? 'primary' : ''}" data-act="${id}">${text}</button>`;
    let h = '<span class="msg" id="expMsg"></span>';
    if (ex.kind === 'table') h += B('word', 'Copy for Word') + B('copymd', 'Copy Markdown') + B('md', 'Download .md') + B('print', 'Print / PDF', true);
    if (ex.kind === 'cif') h += B('copycif', 'Copy') + B('cif', 'Download .cif', true);
    if (ex.kind === 'image') h += B('copyimg', 'Copy image') + B('png', 'Download PNG', true);
    if (ex.kind === 'csv') h += B('csv', 'Download CSV', true);
    $('#expActions').innerHTML = h;
  }
  function renderPreview() {
    const box = $('#expPreview');
    if (ex.kind === 'image') {
      const c = imageOf({ scale: 1, transparent: ex.transparent, legend: ex.legend });
      box.innerHTML = `<div class="imgbox"><img alt="Preview" draggable="false" src="${c.toDataURL('image/png')}"></div>`;
      return;
    }
    if (isReport()) {
      const r = reportData();
      if (!r.parts.length) { box.innerHTML = '<div class="empty"><b>Nothing to export</b>Choose at least one table that has rows.</div>'; disableActions(true); return; }
      disableActions(false);
      if (ex.preview === 'md') { box.innerHTML = `<pre>${esc(reportMarkdown(r))}</pre>`; return; }
      let h = r.head ? headHTML(r.head, false) : '', f = 0;
      r.parts.forEach(p => {
        h += `<section>${toHTML(p.d, false)}</section>`;
        if (ex.figTables) h += `<p class="fig-ph">[Figure ${++f}: ${esc(tabName(p.tab))} – ${p.rows.length} row${p.rows.length === 1 ? '' : 's'}, added when printing]</p>`;
      });
      if (ex.figView) h += `<p class="fig-ph">[Figure ${++f}: current view, added when printing]</p>`;
      box.innerHTML = `<div class="paper report">${h}</div>`;
      return;
    }
    const { rows } = exportRows();
    if (!rows.length) { box.innerHTML = `<div class="empty"><b>Nothing to export</b>The ${esc(tabName(ex.tab))} table has no rows with the current filters.</div>`; disableActions(true); return; }
    disableActions(false);
    if (ex.kind === 'table') {
      const d = paperData(ex.tab, rows);
      box.innerHTML = ex.preview === 'md' ? `<pre>${esc(toMarkdown(d))}</pre>` : `<div class="paper">${toHTML(d, false)}</div>`;
    } else if (ex.kind === 'cif') {
      const r = cifLoop(ex.tab, rows);
      box.innerHTML = r.error ? `<div class="empty"><b>Not available</b>${esc(r.error)}</div>` : `<pre>${esc(r.text)}</pre>`;
      if (r.error) disableActions(true);
    } else if (ex.kind === 'csv') {
      const t = csvText(ex.tab, rows).split('\n');
      box.innerHTML = `<pre>${esc(t.slice(0, 200).join('\n'))}${t.length > 200 ? '\n…' : ''}</pre>`;
    }
  }
  function disableActions(off) { document.querySelectorAll('#expActions [data-act]').forEach(b => { b.disabled = off; }); }

  $('#expOpts').addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.rt) { reportSet()[el.dataset.rt] = el.checked; save(); renderOpts(); renderPreview(); return; }
    const k = el.dataset.x; if (!k) return;
    if (k === 'caption') { ex.captions[capKey(el.dataset.tab || ex.tab)] = el.value; save(); renderPreview(); return; }
    ex[k] = el.type === 'checkbox' ? el.checked : el.value;
    save();
    if (k === 'tab' || (isReport() && el.type === 'checkbox')) renderOpts();
    renderPreview();
  });
  $('#expOpts').addEventListener('click', e => {
    const b = e.target.closest('button[data-x]'); if (!b) return;
    const k = b.dataset.x;
    ex[k] = k === 'imgScale' ? +b.dataset.v : b.dataset.v;
    save(); renderOpts(); renderPreview();
  });

  /* ---------- actions ---------- */
  const fname = ext => baseName() + (ex.kind === 'image' ? '' : '_' + ex.tab) + ext;   // '_report' for the report
  function msg(t, ok) { const m = $('#expMsg'); if (!m) return; m.textContent = t; m.style.color = ok === false ? 'var(--danger)' : ''; clearTimeout(msg._t); msg._t = setTimeout(() => { m.textContent = ''; }, 3500); }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); msg('Copied to the clipboard.'); }
    catch (e) { fallbackCopy(t); }
  }
  function fallbackCopy(t, html) {
    const ta = document.createElement('div');
    ta.contentEditable = 'true'; ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    if (html) ta.innerHTML = html; else ta.textContent = t;
    document.body.appendChild(ta);
    const r = document.createRange(); r.selectNodeContents(ta);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const ok = document.execCommand('copy');
    s.removeAllRanges(); ta.remove();
    (msgHook || msg)(ok ? 'Copied to the clipboard.' : 'Copying is blocked here – use the download instead.', ok);
  }
  function printDoc(d, report) {
    let img = '', body;
    if (report) {
      body = report.head ? headHTML(report.head, false) : '';
      let f = 0;
      report.parts.forEach(p => {
        body += `<section>${toHTML(p.d, false)}</section>`;
        if (ex.figTables) {
          const tno = (p.d.caption.match(/^Table (\d+)/) || [])[1];
          const fn = CMP() ? CMP().figName(p.tab) : (FIG_NAMES[p.tab] || tabName(p.tab));
          body += `<figure><img src="${tableFigure(p.rows, p.tab)}" alt=""><figcaption>Figure ${++f}. ${esc(baseName().replace(/_vs_/, ' and '))} – ${esc(fn)}${tno ? ' (Table ' + tno + ')' : ''}; ${p.useSel ? 'selected' : 'all listed'} rows. Symmetry codes in the figure legend.</figcaption></figure>`;
        }
      });
      if (ex.figView) {
        const c = imageOf({ scale: CMP() ? 2 : 3, transparent: false, legend: true });
        body += `<figure><img src="${c.toDataURL('image/png')}" alt=""><figcaption>Figure ${++f}. ${esc(baseName().replace(/_vs_/, ' and '))} – current view in XtalContacts.</figcaption></figure>`;
      }
    } else {
      body = toHTML(d, false);
      if (ex.includeImg) {
        const c = imageOf({ scale: CMP() ? 2 : 3, transparent: false, legend: true });
        img = `<figure><img src="${c.toDataURL('image/png')}" alt=""><figcaption>Figure: ${esc(A.baseName())} – current view in XtalContacts.</figcaption></figure>`;
      }
    }
    printBody(body + img, baseName() + ' – ' + (report ? 'Report' : tabName(ex.tab)));
  }
  /* Print an HTML body (paper tables, figures) via a hidden iframe – used by the dialog and the comparison */
  function printBody(body, title) {
    const css = `@page{size:A4;margin:20mm}body{margin:0;font:11pt/1.45 'Times New Roman',Times,serif;color:#000}
      .cap{margin:0 0 6pt}table{border-collapse:collapse}th,td{padding:2.5pt 9pt;white-space:nowrap;text-align:center}
      th:first-child,td:first-child{text-align:left}thead th{border-top:1.5pt solid #000;border-bottom:.75pt solid #000;font-weight:bold}
      tbody tr:last-child td{border-bottom:1.5pt solid #000}sup{font-size:.7em}.fn{font-size:9.5pt;margin:5pt 0 0;max-width:170mm}
      figure{margin:18pt 0 24pt;break-inside:avoid}figure img{max-width:100%;max-height:150mm}figcaption{font-size:9.5pt;margin-top:4pt}
      .src{margin-top:16pt;font:8pt system-ui,sans-serif;color:#777}
      table.head{margin:0 0 16pt}table.head td{border:0!important;padding:0 12pt 1.5pt 0;text-align:left;white-space:normal}table.head td:first-child{font-weight:bold;white-space:nowrap}
      section{margin:0 0 20pt}section .cap{break-after:avoid}
      thead th.grp{border-bottom:.5pt solid #000}thead th.sub{border-top:0}`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}<div class="src">XtalContacts · ${esc(A.currentFile().name)} · ${new Date().toISOString().slice(0, 10)} · geometry computed with PLATON's criteria (A. L. Spek, Acta Cryst. 2009, D65, 148; 2020, E76, 1)</div></body></html>`;
    const fr = document.createElement('iframe');
    fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(fr);
    fr.onload = () => {
      setTimeout(() => {
        try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { (msgHook || msg)('Printing is blocked here – use Markdown or Word instead.', false); }
        setTimeout(() => fr.remove(), 60000);
      }, 50);
    };
    fr.srcdoc = html;
  }
  $('#expActions').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (isReport()) { reportAction(act); return; }
    const { rows } = exportRows();
    if (act === 'png' || act === 'copyimg') {
      const c = imageOf({ scale: ex.imgScale, transparent: ex.transparent, legend: ex.legend });
      c.toBlob(async blob => {
        if (act === 'png') { A.download(blob, fname('.png')); msg('PNG saved.'); return; }
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); msg('Image copied to the clipboard.'); }
        catch (err) { msg('Copying images is not supported here – use the download.', false); }
      }, 'image/png');
      return;
    }
    if (act === 'csv') { A.download(new Blob(['﻿' + csvText(ex.tab, rows)], { type: 'text/csv' }), fname('.csv')); msg('CSV saved.'); return; }
    if (act === 'cif' || act === 'copycif') {
      const r = cifLoop(ex.tab, rows); if (r.error) return;
      if (act === 'cif') { A.download(new Blob([r.text], { type: 'chemical/x-cif' }), fname('.cif')); msg('CIF loop saved.'); } else copyText(r.text);
      return;
    }
    const d = paperData(ex.tab, rows);
    if (act === 'md') { A.download(new Blob([toMarkdown(d)], { type: 'text/markdown' }), fname('.md')); msg('Markdown saved.'); }
    if (act === 'copymd') copyText(toMarkdown(d));
    if (act === 'print') printDoc(d);
    if (act === 'word') {
      const html = `<html><head><meta charset="utf-8"></head><body>${toHTML(d, true)}</body></html>`;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([toPlain(d)], { type: 'text/plain' }) })]);
        msg('Formatted table copied – paste it into Word.');
      } catch (err) { fallbackCopy(null, toHTML(d, true)); }
    }
  });

  function reportMarkdown(r) {
    return (r.head ? headMD(r.head) : '') + r.parts.map(p => toMarkdown(p.d)).join('\n');
  }
  async function reportAction(act) {
    const r = reportData();
    if (!r.parts.length) return;
    if (act === 'md') { A.download(new Blob([reportMarkdown(r)], { type: 'text/markdown' }), fname('.md')); msg('Markdown saved.'); }
    if (act === 'copymd') copyText(reportMarkdown(r));
    if (act === 'print') printDoc(null, r);
    if (act === 'word') {
      const inner = (r.head ? headHTML(r.head, true) : '') + r.parts.map(p => toHTML(p.d, true)).join('<p style="margin:0 0 14pt">&nbsp;</p>');
      const plain = (r.head ? headPlain(r.head) + '\n\n' : '') + r.parts.map(p => toPlain(p.d)).join('\n\n');
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([`<html><head><meta charset="utf-8"></head><body>${inner}</body></html>`], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
        msg('Report copied – paste it into Word.');
      } catch (err) { fallbackCopy(null, inner); }
    }
  }

  /* Helpers for other modules (comparison): copy a paper table for Word, copy text, print */
  let msgHook = null;
  async function copyWord(d, say) {
    const html = `<html><head><meta charset="utf-8"></head><body>${toHTML(d, true)}</body></html>`;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([toPlain(d)], { type: 'text/plain' }) })]);
      say('Formatted table copied – paste it into Word.');
    } catch (err) { msgHook = say; fallbackCopy(null, toHTML(d, true)); msgHook = null; }
  }
  async function copyPlain(t, say) {
    try { await navigator.clipboard.writeText(t); say('Copied to the clipboard.'); }
    catch (e) { msgHook = say; fallbackCopy(t); msgHook = null; }
  }

  window.XtalExport = { open, paperData: (tab, rows) => { ex.tab = tab; return paperData(tab, rows); }, toMarkdown, toHTML, cifLoop: (tab, rows) => cifLoop(tab, rows), siteSymmetry, settings: ex, reportData, reportMarkdown, printBody: (b, t) => printBody(b, t), copyWord, copyPlain };
})();
