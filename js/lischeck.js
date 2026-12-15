/* XtalContacts – check of the calculation against PLATON's listing (.lis) of the same CIF.
 * Finds pairs CIF ↔ LIS among the loaded files (LisCheckCore.match), offers the check in a
 * small note below the header, marks both chips with 🔗 and shows the result in a dialog:
 * a traffic light per section and the list of differences. The LIS only serves as reference;
 * nothing of it is taken over into the tables.
 * Global: XtalLisCheck
 */
(function () {
  'use strict';
  const A = window.__app, CK = window.LisCheckCore;
  if (!A || !CK) return;
  const $ = s => document.querySelector(s);
  const esc = A.esc, st = A.state;

  const cache = new WeakMap();     // lis file → Map(cif file → match)
  const offered = new WeakSet();   // lis files whose note was answered (Check / Not now)
  let pairs = [];                  // [{ cif, lis }]

  function matchOf(cif, lis) {
    let m = cache.get(lis);
    if (!m) cache.set(lis, (m = new Map()));
    if (!m.has(cif)) m.set(cif, CK.match(cif.model, lis.model));
    return m.get(cif);
  }
  /* Pairs among the loaded files: every LIS with the CIF of the same data */
  function scan() {
    const F = st.files;
    const lisF = F.filter(f => f.model.source !== 'cif'), cifF = F.filter(f => f.model.source === 'cif');
    pairs = [];
    lisF.forEach(l => { const c = cifF.find(c => matchOf(c, l).level === 'same'); if (c) pairs.push({ cif: c, lis: l }); });
    note();
  }
  const pairOfFile = f => pairs.find(p => p.cif === f || p.lis === f);
  const base = f => f.name.replace(/\.(cif|lis|txt)$/i, '');

  /* 🔗 on the chips of a pair (button opens the check) */
  function chipLink(i) {
    const f = st.files[i], p = f && pairOfFile(f);
    if (!p) return '';
    const other = p.cif === f ? p.lis : p.cif;
    return `<button class="link" data-lischeck="${i}" title="${esc(p.lis.name)} is PLATON's listing of ${esc(p.cif.name)} – check the calculation against it">🔗</button>`;
  }

  /* Note below the header, once per listing */
  function note() {
    const el = $('#lisNote');
    const p = pairs.find(x => !offered.has(x.lis));
    if (!p) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = `<span>🔗 <b>${esc(p.lis.name)}</b> is PLATON's listing of <b>${esc(p.cif.name)}</b>. Check the calculation from the CIF against it?</span>
      <span class="grow"></span>
      <button type="button" class="btn sm primary" data-ln="go">Check</button>
      <button type="button" class="btn sm ghost" data-ln="no">Not now</button>`;
    el.dataset.lis = st.files.indexOf(p.lis);
  }
  $('#lisNote').addEventListener('click', e => {
    const b = e.target.closest('[data-ln]'); if (!b) return;
    const lis = st.files[+$('#lisNote').dataset.lis], p = pairs.find(x => x.lis === lis);
    if (lis) offered.add(lis);
    note();
    if (b.dataset.ln === 'go' && p) open(p);
  });
  $('#fileChips').addEventListener('click', e => {
    const b = e.target.closest('[data-lischeck]'); if (!b) return;
    e.stopPropagation();
    const p = pairOfFile(st.files[+b.dataset.lischeck]);
    if (p) { offered.add(p.lis); note(); open(p); }
  }, true);

  /* ---------- dialog ---------- */
  let dlg = null, result = null, open1 = null, cur = null;
  /* ARU code → "1–x, 2–y, 1–z" (frame of the CIF) */
  const symText = aru => {
    if (!aru) return '';
    const a = A.P.parseARU(aru);
    if (!a || A.P.isIdentity(a)) return 'x, y, z';
    try { return A.P.aruText(cur.cif.model, aru).replace(/-/g, '–') + ' [' + a.op + ']'; } catch (e) { return aru; }
  };
  const DOT = { ok: 'ok', minor: 'minor', diff: 'diff' };
  const WORD = { ok: 'identical', minor: 'last digit, numbering or limit cases only', diff: 'differences' };
  function open(p) {
    A.prepModel(p.cif.model); A.prepModel(p.lis.model);
    result = CK.run(p.cif.model, p.lis.model);
    cur = p;
    open1 = null;
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.className = 'dlg'; dlg.id = 'lisDlg';
      document.body.appendChild(dlg);
      dlg.addEventListener('click', e => {
        if (e.target === dlg) { dlg.close(); return; }
        if (e.target.closest('[data-lc="close"]')) { dlg.close(); return; }
        const r = e.target.closest('[data-sec]');
        if (r) { open1 = open1 === r.dataset.sec ? null : r.dataset.sec; body(); }
      });
    }
    dlg.dataset.title = `${p.cif.name} ↔ ${p.lis.name}`;
    body();
    if (!dlg.open) dlg.showModal();
  }
  function counts(s) {
    const parts = [`${s.ok} identical`];
    if (s.minor) parts.push(`${s.minor} last digit / limit`);
    if (s.diff) parts.push(`${s.diff} different`);
    if (s.onlyApp) parts.push(`${s.onlyApp} only in the calculation`);
    if (s.onlyPl) parts.push(`${s.onlyPl} only in PLATON`);
    return parts.join(' · ');
  }
  function body() {
    const r = result;
    const ver = r.versionLis
      ? `Listing: PLATON ${esc(r.versionLis)} · the calculation follows PLATON ${esc(r.versionPort)}${r.sameVersion ? '' : ' – small differences between versions are possible (element data, rounding, limit cases).'}`
      : `Listing: PLATON version not found · the calculation follows PLATON ${esc(r.versionPort)}.`;
    let h = `<div class="dlg-head"><h3>Check against PLATON</h3><span class="muted lc-files">${esc(dlg.dataset.title)}</span><span class="grow"></span>
      <button type="button" class="btn icon ghost" data-lc="close" title="Close"><svg class="ic"><use href="#i-x"/></svg></button></div>
      <div class="lc-body">
      <p class="lc-verdict"><span class="lc-dot ${DOT[r.status]}"></span><b>${r.status === 'ok' ? 'Identical to PLATON' : r.status === 'minor' ? 'Agrees with PLATON' : 'Differences to PLATON'}</b>
        <span class="muted">– ${r.status === 'ok' ? 'every value as in the listing' : r.status === 'minor' ? 'only last digits, Cg numbering or cases at a criterion limit differ' : 'see the sections marked red'}</span></p>
      <p class="muted lc-ver">${ver}</p>
      <table class="lc-table"><tbody>`;
    for (const s of r.sections) {
      const can = s.items.length > 0, on = open1 === s.id;
      h += `<tr class="lc-sec ${can ? 'link' : ''} ${on ? 'on' : ''}" ${can ? `data-sec="${s.id}"` : ''}>
        <td><span class="lc-dot ${DOT[s.status]}" title="${WORD[s.status]}"></span></td>
        <td><b>${esc(s.name)}</b></td>
        <td class="num muted" title="Rows in the calculation / in the listing">${s.nApp === s.nPl ? s.nApp : s.nApp + ' / ' + s.nPl} ${s.nApp === 1 && s.nPl === 1 ? 'row' : 'rows'}</td>
        <td class="muted">${counts(s)}</td>
        <td class="lc-arr">${can ? (on ? '▾' : '▸') : ''}</td></tr>`;
      if (on) {
        const max = 300, items = s.items.slice().sort((x, y) => (x.st === 'diff' ? 0 : 1) - (y.st === 'diff' ? 0 : 1));
        h += `<tr class="lc-det"><td></td><td colspan="4"><table class="lc-items"><thead><tr><th></th><th>Row</th><th>Symmetry</th><th>Value</th><th class="num">Calculation</th><th class="num">PLATON</th><th>Note</th></tr></thead><tbody>`;
        items.slice(0, max).forEach(it => it.notes.forEach((n, k) => {
          h += `<tr><td>${k ? '' : `<span class="lc-dot sm ${DOT[it.st]}"></span>`}</td><td>${k ? '' : esc(it.label)}</td><td class="muted">${k ? '' : esc(/^\d{4}/.test(it.sym) ? symText(it.sym) : it.sym)}</td>
            <td>${esc(n.field)}</td><td class="num">${esc(n.app)}</td><td class="num">${esc(n.pl)}</td><td class="muted">${n.why ? esc(n.why) : n.st === 'minor' ? 'last digit' : ''}</td></tr>`;
        }));
        if (items.length > max) h += `<tr><td></td><td colspan="6" class="muted">… ${items.length - max} more</td></tr>`;
        h += '</tbody></table></td></tr>';
      }
    }
    h += `</tbody></table>
      <p class="muted lc-legend"><span class="lc-dot ok"></span> identical &nbsp; <span class="lc-dot minor"></span> last digit, other Cg number or symmetry code, case at a criterion limit, element data of the version &nbsp; <span class="lc-dot diff"></span> other value, row missing on one side, other classification.
      The listing is used as reference only – the tables keep the values of the calculation.</p></div>`;
    dlg.innerHTML = h;
  }

  window.XtalLisCheck = { scan, chipLink, open: f => { const p = pairOfFile(f); if (p) open(p); }, pairs: () => pairs };
  scan();
})();
