/* XtalContacts – check of the calculation from a CIF against PLATON's listing (.lis) of the
 * same data. Calculation part (no DOM).
 *
 * match(cif, lis)  – does the LIS belong to this CIF? Same cell (incl. s.u.), same symmetry
 *                    operations, same atom labels and coordinates → 'same'; same structure but
 *                    other coordinates (e.g. another refinement) → 'other'; else 'none'.
 * run(cif, lis)    – compares every table that both have; the LIS is only a reference, nothing
 *                    of it is taken over. Each section gets a status:
 *                    ok    – identical,
 *                    minor – differences only in the last digit, or another Cg number / symmetry
 *                            code for the same interaction,
 *                    diff  – other values, rows only in one of the two, other classification.
 * Global: LisCheckCore
 */
(function (global) {
  'use strict';
  const P = global.PlatonLis;

  // version the JS port follows (see README)
  const PORT_VERSION = 'V-200626';

  /* ---------- does the LIS belong to the CIF? ---------- */
  const sameR = (X, Y) => X.every((r, i) => r.every((v, j) => Math.abs(v - Y[i][j]) < 1e-6));
  const isInt = v => Math.abs(v - Math.round(v)) < 1e-4;
  function sameOps(a, b) {
    if (!a.symops || !b.symops || a.symops.length !== b.symops.length) return false;
    return a.symops.every(o => b.symops.some(p => sameR(o.R, p.R) && o.t.every((v, i) => isInt(v - p.t[i]))));
  }
  const CELL = ['a', 'b', 'c', 'alpha', 'beta', 'gamma'];
  // cell strings as printed: "10.3226(5)" – compare value and s.u., ignore trailing zeros of the format
  function sameCellValue(x, y) {
    const p = s => { const m = String(s || '').match(/^\s*([-\d.]+)(?:\((\d+)\))?/); return m ? { v: parseFloat(m[1]), su: m[2] || '' } : null; };
    const a = p(x), b = p(y);
    return !!(a && b && Math.abs(a.v - b.v) < 1e-6 && a.su === b.su);
  }
  function match(cif, lis) {
    const out = { level: 'none', reasons: [] };
    if (!cif || !lis || cif.source !== 'cif' || lis.source === 'cif') return out;
    const cA = cif.cell || {}, cB = lis.cell || {};
    const cellSame = CELL.every(k => sameCellValue(cA[k + '_s'], cB[k + '_s']));
    const cellClose = cA.a && cB.a && CELL.every(k => Math.abs((cA[k] - cB[k]) / (k.length > 1 ? 1 : cA[k])) < (k.length > 1 ? 0.5 : 0.01));
    const ops = sameOps(cif, lis);
    const labelsA = cif.atoms.map(a => a.label), setB = new Set(lis.atoms.map(a => a.label));
    const shared = labelsA.filter(l => setB.has(l));
    const labelsSame = shared.length === labelsA.length && labelsA.length === lis.atoms.length;
    let maxD = 0;
    shared.forEach(l => {
      const a = cif.atomByLabel[l].frac, b = lis.atomByLabel[l].frac;
      for (let i = 0; i < 3; i++) maxD = Math.max(maxD, Math.abs(a[i] - b[i]));
    });
    out.cellSame = cellSame; out.ops = ops; out.labelsSame = labelsSame; out.maxCoordDiff = maxD; out.shared = shared.length;
    if (cellSame && ops && labelsSame && maxD < 2e-4) out.level = 'same';
    else if (cellClose && ops && shared.length >= 0.9 * labelsA.length) out.level = 'other';
    if (!cellSame) out.reasons.push('cell differs');
    if (!ops) out.reasons.push('symmetry operations differ');
    if (!labelsSame) out.reasons.push('atom labels differ');
    if (maxD >= 2e-4) out.reasons.push('coordinates differ (max. ' + maxD.toFixed(4) + ')');
    return out;
  }

  /* ---------- comparing values ---------- */
  // decimals of a printed number ("3.472(4)" → 3, "129" → 0, 27.6 → 1)
  function decimals(x) {
    const m = String(x).match(/\.(\d+)/);
    return m ? m[1].length : 0;
  }
  function parseNum(x) {
    if (x === null || x === undefined || x === '') return null;
    const m = String(x).match(/^\s*([-+]?\d*\.?\d+)(?:\((\d+)\))?/);
    return m ? { v: parseFloat(m[1]), su: m[2] ? parseInt(m[2], 10) : null, dec: decimals(m[1]) } : null;
  }
  /* App value against PLATON value: 'ok' | 'minor' (last digit) | 'diff'.
     Strings with s.u. are compared as printed; plain numbers of the app are rounded to PLATON's decimals. */
  function cmpVal(app, pl) {
    const a = parseNum(app), b = parseNum(pl);
    if (!a && !b) return 'ok';
    if (!a || !b) return 'diff';
    const dec = b.dec, unit = Math.pow(10, -dec);
    const av = typeof app === 'number' && String(app).indexOf('(') < 0 ? Math.round(a.v / unit) * unit : a.v;
    const steps = Math.round(Math.abs(av - b.v) / unit);
    const suSame = a.su === b.su || a.su === null || b.su === null;
    if (steps === 0 && (a.su === b.su || typeof app === 'number')) return 'ok';
    if (steps <= 2 && (suSame || Math.abs((a.su || 0) - (b.su || 0)) <= 1)) return 'minor';
    return 'diff';
  }
  const opOf = aru => (P.parseARU(aru || '') || { op: '1555' }).op;
  const ringKey = (m, n) => m.cg && m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.slice().sort().join(',') : 'Cg?' + n;

  /* ---------- sections ---------- */
  // fields: [key in row, label, how the value is shown]
  const SECTIONS = [
    {
      id: 'hb', name: 'H-bonds', rows: m => m.hbonds || [],
      key: (m, r) => [r.D, r.H, r.A, opOf(r.aru)].join('|'), loose: (m, r) => [r.D, r.H, r.A].join('|'),
      label: r => `${r.D}–${r.H}···${r.A}`,
      fields: [['dh_s', 'D–H'], ['ha_s', 'H···A'], ['da_s', 'D···A'], ['dha_s', '∠D–H···A']]
    },
    {
      id: 'chpi', name: 'X–H···π', rows: m => m.chpi || [],
      key: (m, r) => [r.X, r.H, ringKey(m, r.cgJ), opOf(r.aru)].join('|'), loose: (m, r) => [r.X, r.H, ringKey(m, r.cgJ)].join('|'),
      label: r => `${r.X}–${r.H}···Cg${r.cgJ}`, cg: ['cgJ'],
      fields: [['hcg_s', 'H···Cg'], ['hperp', 'H-Perp'], ['gamma', 'γ'], ['angle', '∠X–H···Cg'], ['xcg_s', 'X···Cg'], ['xhpi', 'X–H,π']]
    },
    {
      id: 'yxpi', name: 'Y–X···π', rows: m => m.yxpi || [],
      key: (m, r) => [r.Y, r.X, ringKey(m, r.cgJ), opOf(r.aru)].join('|'), loose: (m, r) => [r.Y, r.X, ringKey(m, r.cgJ)].join('|'),
      label: r => `${r.Y}–${r.X}···Cg${r.cgJ}`, cg: ['cgJ'],
      fields: [['xcg_s', 'X···Cg'], ['xperp', 'X-Perp'], ['gamma', 'γ'], ['angle_s', '∠Y–X···Cg'], ['ycg_s', 'Y···Cg'], ['yxpi', 'Y–X,π']]
    },
    {
      id: 'pipi', name: 'π···π', rows: m => m.pipi || [],
      key: (m, r) => [ringKey(m, r.cgI), ringKey(m, r.cgJ), opOf(r.aru)].join('|'), loose: (m, r) => [ringKey(m, r.cgI), ringKey(m, r.cgJ)].join('|'),
      label: r => `Cg${r.cgI}···Cg${r.cgJ}`, cg: ['cgI', 'cgJ'],
      fields: [['cgcg_s', 'Cg···Cg'], ['alpha_s', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['perpI_s', 'CgI_Perp'], ['perpJ_s', 'CgJ_Perp'], ['slip', 'Slippage']]
    },
    {
      id: 'cnt', name: 'Contacts', rows: m => m.contacts || [],
      key: (m, r) => [r.I, r.J, opOf(r.aruI), opOf(r.aru)].join('|'), loose: (m, r) => [r.I, r.J].join('|'),
      label: r => `${r.I}···${r.J}`,
      fields: [['d_s', 'd(I···J)'], ['mark', '< / <<'], ['intra', 'intra/inter']]
    }
  ];
  const showVal = (v, ref) => {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'boolean') return v ? 'intra' : 'inter';
    if (typeof v === 'number' && ref !== undefined && ref !== null) return v.toFixed(decimals(ref));
    return String(v);
  };
  /* Is an H-bond (PLATON's table) at the limit of PLATON's criteria? Then '≤' or '<' and the rounding
     (which may differ between versions) decide whether it is listed. */
  function hbBorder(m, r) {
    const el = l => (m.atomByLabel[l] || {}).el, vdw = e => ((m.elements || {})[e] || {}).vdw;
    const rH = vdw(el(r.H)), rA = vdw(el(r.A)), rD = vdw(el(r.D));
    if (!rH || !rA) return null;
    const lim = rH + rA - 0.12;
    if (Math.abs(r.ha - lim) <= 0.006) return `H···A = ${r.ha_s} Å, limit ΣvdW − 0.12 = ${lim.toFixed(2)} Å`;
    if (rD && Math.abs(r.da - (rD + rA + 0.5)) <= 0.0006) return `D···A = ${r.da_s} Å, limit ΣvdW + 0.5 = ${(rD + rA + 0.5).toFixed(3)} Å`;
    if (Math.abs(r.dha - 100) <= 0.6) return `∠D–H···A = ${r.dha_s}°, limit 100°`;
    return null;
  }
  /* Is a contact at the limit of '<' (d < ΣvdW) or '<<' (d < ΣvdW − 0.2)? */
  function cntBorder(r) {
    if (r.del === null || r.del === undefined) return null;
    if (Math.abs(r.del + 0.2) <= 0.006) return `d − ΣvdW = ${r.del.toFixed(2)} Å, limit −0.20 Å for <<`;
    if (Math.abs(r.del) <= 0.006) return `d − ΣvdW = ${r.del.toFixed(2)} Å, limit 0 for <`;
    return null;
  }

  function compareSection(sec, cif, lis) {
    const R = { id: sec.id, name: sec.name, nApp: 0, nPl: 0, ok: 0, minor: 0, diff: 0, onlyApp: 0, onlyPl: 0, items: [] };
    const listA = sec.rows(cif), listB = sec.rows(lis);
    R.nApp = listA.length; R.nPl = listB.length;
    // exact keys may repeat (e.g. contacts listed twice): pair them in order
    const bucket = (m, list, f) => { const map = new Map(); list.forEach(r => { const k = f(m, r); (map.get(k) || map.set(k, []).get(k)).push(r); }); return map; };
    const A = bucket(cif, listA, sec.key), B = bucket(lis, listB, sec.key);
    const usedA = new Set(), usedB = new Set(), pairs = [];
    for (const [k, ra] of A) {
      const rb = B.get(k) || [];
      for (let i = 0; i < Math.min(ra.length, rb.length); i++) { pairs.push([ra[i], rb[i], false]); usedA.add(ra[i]); usedB.add(rb[i]); }
    }
    // the same interaction with another symmetry code (equivalent operation chosen differently)
    const restA = listA.filter(r => !usedA.has(r)), restB = listB.filter(r => !usedB.has(r));
    const LB = bucket(lis, restB, sec.loose);
    restA.forEach(r => {
      const c = (LB.get(sec.loose(cif, r)) || []).find(x => !usedB.has(x));
      if (c) { pairs.push([r, c, true]); usedA.add(r); usedB.add(c); }
    });
    for (const [a, b, otherSym] of pairs) {
      let worst = otherSym ? 'minor' : 'ok';
      const notes = [];
      if (otherSym) notes.push({ field: 'Symmetry', app: a.aru || 'x,y,z', pl: b.aru || 'x,y,z', st: 'minor' });
      (sec.cg || []).forEach(k => { if (a[k] !== b[k]) { notes.push({ field: k === 'cgI' ? 'Cg(I) number' : 'Cg number', app: 'Cg' + a[k], pl: 'Cg' + b[k], st: 'minor' }); if (worst === 'ok') worst = 'minor'; } });
      for (const [f, name] of sec.fields) {
        const va = a[f], vb = b[f];
        let st;
        if (f === 'mark') st = (va || '') === (vb || '') ? 'ok' : cntBorder(a) ? 'minor' : 'diff';
        else if (f === 'intra') st = !!va === !!vb ? 'ok' : 'diff';
        else st = (va === null || va === undefined) && (vb === null || vb === undefined) ? 'ok' : cmpVal(va, vb);
        if (st !== 'ok') notes.push({ field: name, app: showVal(va, vb), pl: showVal(vb), st, why: f === 'mark' ? cntBorder(a) : null });
        if (st === 'diff') worst = 'diff'; else if (st === 'minor' && worst === 'ok') worst = 'minor';
      }
      R[worst]++;
      if (worst !== 'ok') R.items.push({ st: worst, label: sec.label(a), sym: a.aru || '', notes });
    }
    // rows in one list only; at the limit of a criterion they count as 'minor'
    const border = (m, r) => sec.id === 'hb' ? hbBorder(m, r) : sec.id === 'cnt' ? cntBorder(r) : null;
    const only = (m, r, side) => {
      const why = border(m, r), st = why ? 'minor' : 'diff';
      if (why) R.minor++; else if (side === 'app') R.onlyApp++; else R.onlyPl++;
      R.items.push({ st, label: sec.label(r), sym: r.aru || '', only: side,
        notes: [{ field: 'Row', app: side === 'app' ? 'listed' : 'missing', pl: side === 'app' ? 'missing' : 'listed', st, why }] });
    };
    listA.filter(r => !usedA.has(r)).forEach(r => only(cif, r, 'app'));
    listB.filter(r => !usedB.has(r)).forEach(r => only(lis, r, 'pl'));
    R.status = R.diff || R.onlyApp || R.onlyPl ? 'diff' : R.minor ? 'minor' : 'ok';
    return R;
  }

  /* Rings and centroids: matched by their ring atoms */
  function compareRings(cif, lis) {
    const R = { id: 'cg', name: 'Rings / Cg', nApp: 0, nPl: 0, ok: 0, minor: 0, diff: 0, onlyApp: 0, onlyPl: 0, items: [] };
    const idx = m => { const map = new Map(); Object.values(m.cg || {}).forEach(c => { if (c.ring) map.set(ringKey(m, c.n), c); }); return map; };
    const A = idx(cif), B = idx(lis);
    R.nApp = A.size; R.nPl = B.size;
    for (const [k, a] of A) {
      const b = B.get(k);
      if (!b) { R.onlyApp++; R.items.push({ st: 'diff', label: 'Cg' + a.n, sym: a.ring.atoms.join('–'), notes: [{ field: 'Ring', app: 'found', pl: 'missing', st: 'diff' }], only: 'app' }); continue; }
      const notes = [];
      let worst = 'ok';
      if (a.n !== b.n) { notes.push({ field: 'Cg number', app: 'Cg' + a.n, pl: 'Cg' + b.n, st: 'minor' }); worst = 'minor'; }
      let dmax = 0;
      for (let i = 0; i < 3; i++) dmax = Math.max(dmax, Math.abs(a.frac[i] - b.frac[i] - Math.round(a.frac[i] - b.frac[i])));
      if (dmax > 1.5e-4) { notes.push({ field: 'Centroid x, y, z', app: a.frac.map(v => v.toFixed(4)).join(', '), pl: b.frac.map(v => v.toFixed(4)).join(', '), st: dmax > 1e-3 ? 'diff' : 'minor' }); worst = dmax > 1e-3 ? 'diff' : worst === 'ok' ? 'minor' : worst; }
      R[worst]++;
      if (worst !== 'ok') R.items.push({ st: worst, label: 'Cg' + a.n, sym: a.ring.atoms.join('–'), notes });
    }
    for (const [k, b] of B) if (!A.has(k)) { R.onlyPl++; R.items.push({ st: 'diff', label: 'Cg' + b.n, sym: b.ring.atoms.join('–'), notes: [{ field: 'Ring', app: 'missing', pl: 'found', st: 'diff' }], only: 'pl' }); }
    R.status = R.diff || R.onlyApp || R.onlyPl ? 'diff' : R.minor ? 'minor' : 'ok';
    return R;
  }

  /* Molecules (residues), symmetry operations, atoms */
  function compareBasics(cif, lis) {
    const R = { id: 'basic', name: 'Atoms, residues, symmetry', nApp: 0, nPl: 0, ok: 0, minor: 0, diff: 0, onlyApp: 0, onlyPl: 0, items: [] };
    const add = (label, a, b, st) => { R[st]++; if (st !== 'ok') R.items.push({ st, label, sym: '', notes: [{ field: label, app: String(a), pl: String(b), st }] }); };
    add('Atoms', cif.atoms.length, lis.atoms.length, cif.atoms.length === lis.atoms.length ? 'ok' : 'diff');
    add('Symmetry operations', cif.symops.length, lis.symops.length, sameOps(cif, lis) ? 'ok' : 'diff');
    const ra = Object.values(cif.residues || {}), rb = Object.values(lis.residues || {});
    add('Residues', ra.length, rb.length, ra.length === rb.length ? 'ok' : 'diff');
    ra.forEach(r => {
      const o = rb.find(x => x.id === r.id);
      const fa = (r.formula || '').trim(), fb = o ? (o.formula || '').trim() : '–';
      add('Residue ' + r.id, fa, fb, fa === fb ? 'ok' : 'diff');
    });
    // element radii used by the two (they can change between PLATON versions)
    Object.keys(cif.elements || {}).forEach(e => {
      const a = cif.elements[e] || {}, b = (lis.elements || {})[e];
      if (!b) return;
      [['cov', 'covalent radius'], ['vdw', 'van der Waals radius']].forEach(([k, n]) => {
        if (a[k] === null || a[k] === undefined || b[k] === null || b[k] === undefined) return;
        R.radii = R.radii || [];
        if (Math.abs(a[k] - b[k]) > 0.0005) { R.minor++; R.radii.push(`${e} ${n} ${a[k]} / ${b[k]} Å`); R.items.push({ st: 'minor', label: `${e}: ${n}`, sym: '', notes: [{ field: n, app: a[k] + ' Å', pl: b[k] + ' Å', st: 'minor', why: 'PLATON version: element data differ' }] }); }
      });
    });
    // residue of every atom
    let other = 0;
    cif.atoms.forEach(a => { const b = lis.atomByLabel[a.label]; if (b && b.res !== a.res) other++; });
    if (other) add('Atoms in another residue', other, 0, 'diff');
    R.nApp = R.nPl = R.ok + R.minor + R.diff;
    R.status = R.diff ? 'diff' : R.minor ? 'minor' : 'ok';
    return R;
  }

  function run(cif, lis) {
    const sections = [compareBasics(cif, lis), compareRings(cif, lis)].concat(SECTIONS.map(s => compareSection(s, cif, lis)));
    const status = sections.some(s => s.status === 'diff') ? 'diff' : sections.some(s => s.status === 'minor') ? 'minor' : 'ok';
    return { status, sections, versionLis: lis.platonVersion || null, versionPort: PORT_VERSION, sameVersion: lis.platonVersion === PORT_VERSION };
  }

  global.LisCheckCore = { match, run, cmpVal, PORT_VERSION };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.LisCheckCore;
})(typeof window !== 'undefined' ? window : globalThis);
