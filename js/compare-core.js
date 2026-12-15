/* XtalContacts – comparison of two structures, calculation part (no DOM).
 * Phase 1: same space group in the same setting, atoms matched by label, RMSD check.
 *
 * check(mA, mB)      – space group, cell, labels, RMSD; finds for every atom of B the symmetry
 *                      operation that brings it onto the same atom of A (another choice of the
 *                      asymmetric unit or origin in B is allowed), see T below.
 * pair(type, mA, mB, chk, filtered)
 *                    – interactions of one type in both structures, matched by their atoms
 *                      (rings by their atoms) and by the symmetry operation expressed in the frame
 *                      of A; values of the other structure are taken from its full list or, if it
 *                      has none, calculated from its coordinates.
 * Global: CompareCore
 */
(function (global) {
  'use strict';
  const P = global.PlatonLis, CIF = global.CifReader;

  const LIMITS = { cellRel: 0.05, angle: 5, labels: 0.9, rmsd: 0.25 };

  /* ---------- symmetry operations in fractional coordinates: x' = R x + t ---------- */
  const mm = (X, Y) => [0, 1, 2].map(i => [0, 1, 2].map(j => X[i][0] * Y[0][j] + X[i][1] * Y[1][j] + X[i][2] * Y[2][j]));
  const mv = (M, v) => [0, 1, 2].map(i => M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2]);
  function inv3(M) {
    const [a, b, c] = M[0], [d, e, f] = M[1], [g, h, k] = M[2];
    const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
    return [[(e * k - f * h) / det, (c * h - b * k) / det, (b * f - c * e) / det],
      [(f * g - d * k) / det, (a * k - c * g) / det, (c * d - a * f) / det],
      [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]];
  }
  const ID = { R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], t: [0, 0, 0] };
  const apply = (o, f) => { const r = mv(o.R, f); return [r[0] + o.t[0], r[1] + o.t[1], r[2] + o.t[2]]; };
  const compose = (o1, o2) => ({ R: mm(o1.R, o2.R), t: apply(o1, o2.t) });           // x -> o1(o2(x))
  const inverse = o => { const Ri = inv3(o.R).map(r => r.map(v => Math.round(v))); const t = mv(Ri, o.t); return { R: Ri, t: [-t[0], -t[1], -t[2]] }; };
  const sameR = (X, Y) => X.every((r, i) => r.every((v, j) => Math.abs(v - Y[i][j]) < 1e-6));
  const isInt = v => Math.abs(v - Math.round(v)) < 1e-4;

  function opOfAru(m, aru) {
    const a = P.parseARU(aru);
    if (!a) return ID;
    const s = m.symops[a.s - 1];
    if (!s) return ID;
    return { R: s.R, t: [s.t[0] + a.tr[0], s.t[1] + a.tr[1], s.t[2] + a.tr[2]] };
  }
  /* Operation -> ARU code of model m ('' = identity, '2676' …); null if it is not an operation of m */
  function aruOf(m, o) {
    for (let k = 0; k < m.symops.length; k++) {
      const s = m.symops[k];
      if (!sameR(s.R, o.R)) continue;
      const d = [0, 1, 2].map(i => o.t[i] - s.t[i]);
      if (!d.every(isInt)) continue;
      const tr = d.map(v => Math.round(v));
      if (k === 0 && tr.every(v => v === 0)) return '';
      if (tr.some(v => v < -5 || v > 4)) return null;
      return (k + 1) + tr.map(v => v + 5).join('');
    }
    return null;
  }
  /* Key of an operation (exact, also for large translations) */
  const opKey = o => o.R.map(r => r.join(',')).join(';') + '|' + o.t.map(v => Math.round(v * 1e4) / 1e4).join(',');
  const isIdent = o => sameR(o.R, ID.R) && o.t.every(v => Math.abs(v) < 1e-4);

  /* Text of an operation: "1-x, 2-y, 1-z" */
  function fracText(v) {
    const r = Math.round(v * 12);
    if (Math.abs(v * 12 - r) > 1e-6) return v.toFixed(3);
    const g = (a, b) => b ? g(b, a % b) : (a || 1);
    const k = g(Math.abs(r), 12), n = r / k, d = 12 / k;
    return d === 1 ? String(n) : n + '/' + d;
  }
  function opText(o) {
    const ax = ['x', 'y', 'z'];
    return o.R.map((row, i) => {
      let s = Math.abs(o.t[i]) > 1e-6 ? fracText(o.t[i]) : '';
      row.forEach((c, j) => {
        if (!c) return;
        const cs = Math.abs(Math.abs(c) - 1) < 1e-6 ? '' : fracText(Math.abs(c));
        s += (c < 0 ? '-' : (s ? '+' : '')) + cs + ax[j];
      });
      return s || '0';
    }).join(', ');
  }

  /* ---------- geometry helpers ---------- */
  const cart = (m, f) => mv(m.M, f);
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  function angle(a, b, c) {   // angle at b
    const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
    return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI;
  }
  function cellVolume(c) {
    const r = Math.PI / 180, ca = Math.cos(c.alpha * r), cb = Math.cos(c.beta * r), cg = Math.cos(c.gamma * r);
    return c.a * c.b * c.c * Math.sqrt(1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg);
  }
  const ringKey = (m, n) => m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms.slice().sort().join(',') : null;
  function cgIndex(m) {
    if (m._cgByRing) return m._cgByRing;
    const map = {};
    Object.values(m.cg).forEach(c => { const k = ringKey(m, c.n); if (k) map[k] = c.n; });
    return (m._cgByRing = map);
  }

  /* ---------- 1. check ---------- */
  function sameGroup(mA, mB) {
    if (!mA.symops || !mB.symops || mA.symops.length !== mB.symops.length) return false;
    return mA.symops.every(o => mB.symops.some(p => sameR(o.R, p.R) && o.t.every((v, i) => isInt(v - p.t[i]))));
  }

  function check(mA, mB) {
    const res = { items: [], ok: false, T: {}, transformed: [], rmsd: null };
    const add = (id, ok, text, detail) => res.items.push({ id, ok, text, detail });

    // space group (by its operations, so 'P 21/c' and 'P 1 21/c 1' count as the same)
    const sg = sameGroup(mA, mB);
    add('sg', sg, sg ? 'Same space group and setting' : 'Different space groups or settings',
      (mA.spaceGroupHM || mA.spaceGroup || '?') + ' / ' + (mB.spaceGroupHM || mB.spaceGroup || '?'));

    // cell
    const cA = mA.cell || {}, cB = mB.cell || {};
    let cellOk = !!(cA.a && cB.a), cellTxt = 'no cell';
    if (cellOk) {
      const rel = ['a', 'b', 'c'].map(k => (cB[k] - cA[k]) / cA[k]);
      const dang = ['alpha', 'beta', 'gamma'].map(k => cB[k] - cA[k]);
      cellOk = rel.every(v => Math.abs(v) <= LIMITS.cellRel) && dang.every(v => Math.abs(v) <= LIMITS.angle);
      const VA = cellVolume(cA), VB = cellVolume(cB);
      res.cell = { rel, dang, VA, VB, dV: (VB - VA) / VA };
      cellTxt = `Δa ${pct(rel[0])}, Δb ${pct(rel[1])}, Δc ${pct(rel[2])}, ΔV ${pct((VB - VA) / VA)}`;
    }
    add('cell', cellOk, cellOk ? 'Similar cell' : 'Cell differs too much', cellTxt);

    // labels (same label and element)
    const shared = mA.atoms.filter(a => { const b = mB.atomByLabel[a.label]; return b && b.el === a.el; });
    const nMax = Math.max(mA.atoms.length, mB.atoms.length);
    const fr = nMax ? shared.length / nMax : 0;
    res.shared = shared.length; res.nA = mA.atoms.length; res.nB = mB.atoms.length;
    add('labels', fr >= LIMITS.labels, fr >= LIMITS.labels ? 'Atom labels match' : 'Atom labels differ',
      `${shared.length} shared (A ${mA.atoms.length}, B ${mB.atoms.length} atoms)`);

    // RMSD after bringing B onto A (per residue of A one symmetry operation; per atom a lattice translation)
    if (sg && shared.length >= 3) {
      const byRes = {};
      shared.forEach(a => (byRes[a.res] = byRes[a.res] || []).push(a));
      let ss = 0, n = 0, maxD = 0, maxL = '';
      Object.keys(byRes).forEach(r => {
        const list = byRes[r], heavy = list.filter(a => a.el !== 'H');
        const use = heavy.length ? heavy : list;
        let best = null;
        mA.symops.forEach(g => {
          let s = 0;
          use.forEach(a => {
            const p = apply(g, mB.atomByLabel[a.label].frac);
            const d = p.map((v, i) => v - a.frac[i]);
            const q = cart(mA, d.map(v => v - Math.round(v)));
            s += q[0] * q[0] + q[1] * q[1] + q[2] * q[2];
          });
          if (!best || s < best.s) best = { g, s };
        });
        const g = best.g;
        let moved = !isIdent(g);
        list.forEach(a => {
          const p = apply(g, mB.atomByLabel[a.label].frac);
          const n3 = p.map((v, i) => Math.round(v - a.frac[i]));
          if (n3.some(v => v)) moved = true;
          res.T[a.label] = { R: g.R, t: [g.t[0] - n3[0], g.t[1] - n3[1], g.t[2] - n3[2]] };
          if (a.el !== 'H' || !heavy.length) {
            const d = dist(cart(mA, apply(res.T[a.label], mB.atomByLabel[a.label].frac)), cart(mA, a.frac));
            ss += d * d; n++;
            if (d > maxD) { maxD = d; maxL = a.label; }
          }
        });
        if (moved) res.transformed.push({ res: +r, op: { R: g.R, t: g.t } });
      });
      res.rmsd = n ? Math.sqrt(ss / n) : null;
      res.maxDev = { d: maxD, label: maxL };
      const ok = res.rmsd !== null && res.rmsd <= LIMITS.rmsd;
      add('rmsd', ok, ok ? 'Atoms superimpose' : 'Atoms do not superimpose',
        `RMSD ${res.rmsd.toFixed(3)} Å over ${n} non-H atoms, max. ${maxD.toFixed(2)} Å (${maxL})`);
    } else {
      add('rmsd', false, 'RMSD not calculated', sg ? 'too few shared atoms' : 'needs the same space group');
    }
    res.ok = res.items.every(i => i.ok);
    res.identical = false;
    return res;
  }
  function pct(v) { return (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + ' %'; }

  /* ---------- 2. interaction types ---------- */
  // m: model; r: row. anchor = atom whose transformation defines the frame of the row;
  // partner = atom (or first ring atom) at the symmetry position; o = operation of the partner
  // relative to the anchor; atoms = key part (labels / ring atoms); sym = I↔J interchangeable
  const ringAt = (m, n) => (m.cg[n] && m.cg[n].ring ? m.cg[n].ring.atoms[0] : null);
  const TYPES = {
    hb: {
      rows: m => m.dha || m.hbonds || [],
      desc: (m, r) => ({ anchor: r.D, partner: r.A, o: opOfAru(m, r.aru), a: `${r.D}|${r.H}`, b: r.A, label: `${r.D}–${r.H}···${r.A}` }),
      metrics: [
        { k: 'ha', s: 'ha_s', t: 'H···A', u: 'Å', tip: 'Distance hydrogen···acceptor', d: 2 },
        { k: 'da', s: 'da_s', t: 'D···A', u: 'Å', tip: 'Distance donor···acceptor', d: 3, sig: true },
        { k: 'dha', s: 'dha_s', t: '∠D–H···A', u: '°', tip: 'Angle at the hydrogen', d: 0 }
      ]
    },
    chpi: {
      rows: m => m.chpi || [],
      desc: (m, r) => ({ anchor: r.X, partner: ringAt(m, r.cgJ), o: opOfAru(m, r.aru), a: `${r.X}|${r.H}`, b: 'ring:' + ringKey(m, r.cgJ), label: `${r.X}–${r.H}···Cg`, ring: [null, r.cgJ] }),
      metrics: [
        { k: 'hcg', s: 'hcg_s', t: 'H···Cg', u: 'Å', tip: 'Distance H···ring centroid', d: 2 },
        { k: 'xcg', s: 'xcg_s', t: 'X···Cg', u: 'Å', tip: 'Distance X···ring centroid', d: 3, sig: true },
        { k: 'angle', s: 'angle_s', t: '∠X–H···Cg', u: '°', tip: 'Angle at H', d: 0 }
      ]
    },
    yxpi: {
      rows: m => m.yxpi || [],
      desc: (m, r) => ({ anchor: r.Y, partner: ringAt(m, r.cgJ), o: opOfAru(m, r.aru), a: `${r.Y}|${r.X}`, b: 'ring:' + ringKey(m, r.cgJ), label: `${r.Y}–${r.X}···Cg`, ring: [null, r.cgJ] }),
      metrics: [
        { k: 'xcg', s: 'xcg_s', t: 'X···Cg', u: 'Å', tip: 'Distance X···ring centroid', d: 3, sig: true },
        { k: 'angle', s: 'angle_s', t: '∠Y–X···Cg', u: '°', tip: 'Angle at X', d: 1 }
      ]
    },
    pipi: {
      rows: m => m.pipi || [],
      desc: (m, r) => ({ anchor: ringAt(m, r.cgI), partner: ringAt(m, r.cgJ), o: opOfAru(m, r.aru), a: 'ring:' + ringKey(m, r.cgI), b: 'ring:' + ringKey(m, r.cgJ), sym: true, label: 'Cg···Cg', ring: [r.cgI, r.cgJ] }),
      metrics: [
        { k: 'cgcg', s: 'cgcg_s', t: 'Cg···Cg', u: 'Å', tip: 'Distance between the ring centroids', d: 4, sig: true },
        { k: 'alpha', s: 'alpha_s', t: 'α', u: '°', tip: 'Dihedral angle between the ring planes', d: 2 }
      ]
    },
    cnt: {
      rows: m => m.contacts || [],
      desc: (m, r) => ({ anchor: r.I, partner: r.J, o: compose(inverse(opOfAru(m, r.aruI)), opOfAru(m, r.aru)), a: r.I, b: r.J, sym: true, label: `${r.I}···${r.J}` }),
      metrics: [{ k: 'd', s: 'd_s', t: 'd(I···J)', u: 'Å', tip: 'Contact distance', d: 3, sig: true }]
    }
  };

  /* Key of an interaction in the frame of A. For I↔J-symmetric types the smaller of
     (a, b, o) and (b, a, o⁻¹) is used, so either listing order matches. */
  function keyOf(a, b, o, sym) {
    const k1 = a + '>' + b + '>' + opKey(o);
    if (!sym) return { key: k1, rev: false };
    const k2 = b + '>' + a + '>' + opKey(inverse(o));
    return k2 < k1 ? { key: k2, rev: true } : { key: k1, rev: false };
  }

  /* Values of an interaction calculated from the coordinates of model m (no s.u.);
     ext: { atoms of the anchor side, ring numbers in m }, o: operation of the partner in m's frame */
  function calcValues(type, m, row, o) {
    const at = l => m.atomByLabel[l] && cart(m, m.atomByLabel[l].frac);
    const atO = l => m.atomByLabel[l] && cart(m, apply(o, m.atomByLabel[l].frac));
    const cg = n => m.cg[n] && cart(m, m.cg[n].frac);
    const cgO = n => m.cg[n] && cart(m, apply(o, m.cg[n].frac));
    const out = {};
    try {
      if (type === 'hb') {
        const D = at(row.D), H = at(row.H), A = atO(row.A);
        if (D && H && A) { out.ha = dist(H, A); out.da = dist(D, A); out.dha = angle(D, H, A); }
      } else if (type === 'chpi') {
        const X = at(row.X), H = at(row.H), C = cgO(row.cgJ);
        if (X && H && C) { out.hcg = dist(H, C); out.xcg = dist(X, C); out.angle = angle(X, H, C); }
      } else if (type === 'yxpi') {
        const Y = at(row.Y), X = at(row.X), C = cgO(row.cgJ);
        if (Y && X && C) { out.xcg = dist(X, C); out.angle = angle(Y, X, C); }
      } else if (type === 'pipi') {
        const I = cg(row.cgI), J = cgO(row.cgJ);
        if (I && J) {
          out.cgcg = dist(I, J);
          const pI = m.cg[row.cgI].ring.plane, pJ = m.cg[row.cgJ].ring.plane;
          if (pI && pJ) {
            // ring normal of J rotated by the operation: Cartesian rotation M R M⁻¹
            const Q = mm(mm(m.M, o.R), inv3(m.M));
            const nI = pI.slice(0, 3), nJ = mv(Q, pJ.slice(0, 3));
            const c = Math.abs(nI[0] * nJ[0] + nI[1] * nJ[1] + nI[2] * nJ[2]) / (Math.hypot(...nI) * Math.hypot(...nJ));
            out.alpha = Math.acos(Math.min(1, c)) * 180 / Math.PI;
          }
        }
      } else if (type === 'cnt') {
        const I = at(row.I), J = atO(row.J);
        if (I && J) out.d = dist(I, J);
      }
    } catch (e) { /* missing data: no values */ }
    return out;
  }

  /* A row of model m translated into the atom/ring numbering of model x (same labels, same rings) */
  function translateRow(type, m, x, r) {
    const cgOf = n => { const k = ringKey(m, n); return k ? cgIndex(x)[k] : undefined; };
    if (type === 'hb') return { D: r.D, H: r.H, A: r.A };
    if (type === 'chpi') return { X: r.X, H: r.H, cgJ: cgOf(r.cgJ) };
    if (type === 'yxpi') return { Y: r.Y, X: r.X, cgJ: cgOf(r.cgJ) };
    if (type === 'pipi') return { cgI: cgOf(r.cgI), cgJ: cgOf(r.cgJ) };
    if (type === 'cnt') return { I: r.I, J: r.J };
    return {};
  }

  function labelOf(type, r) {
    const cg = n => 'Cg' + (n === undefined || n === null ? '?' : n);
    if (type === 'hb') return `${r.D}–${r.H}···${r.A}`;
    if (type === 'chpi') return `${r.X}–${r.H}···${cg(r.cgJ)}`;
    if (type === 'yxpi') return `${r.Y}–${r.X}···${cg(r.cgJ)}`;
    if (type === 'pipi') return `${cg(r.cgI)}···${cg(r.cgJ)}`;
    if (type === 'cnt') return `${r.I}···${r.J}`;
    return '';
  }

  /* ---------- 3. pairing ---------- */
  // filtered(type, model) -> rows that pass the current criteria (the app's filters)
  function pair(type, mA, mB, chk, filtered) {
    const T = TYPES[type];
    const Tm = chk.T;
    const mapA = new Map(), mapB = new Map(), order = [];
    const fA = new Set(filtered(type, mA).map(r => r.id));
    const fB = new Set(filtered(type, mB).map(r => r.id));

    T.rows(mA).forEach(r => {
      const d = T.desc(mA, r);
      const k = keyOf(d.a, d.b, d.o, d.sym);
      if (!mapA.has(k.key)) mapA.set(k.key, { r, oA: k.rev ? inverse(d.o) : d.o, rev: k.rev, d, pass: fA.has(r.id) });
      else if (fA.has(r.id)) mapA.get(k.key).pass = true;
    });
    T.rows(mB).forEach(r => {
      const d = T.desc(mB, r);
      const TI = Tm[d.anchor], TJ = Tm[d.partner];
      let k, oA = null;
      if (TI && TJ) {
        oA = compose(compose(TI, d.o), inverse(TJ));      // partner operation in the frame of A
        k = keyOf(d.a, d.b, oA, d.sym);
      } else k = { key: 'B!' + r.id, rev: false };       // atoms that A does not have (e.g. other disorder)
      if (!mapB.has(k.key)) mapB.set(k.key, { r, oB: d.o, oA, rev: k.rev, d, pass: fB.has(r.id), noA: !TI || !TJ });
      else if (fB.has(r.id)) mapB.get(k.key).pass = true;
    });

    // rows shown: pass the criteria in A or in B; order of A first, then the rest of B
    const keys = [];
    filtered(type, mA).forEach(r => { const d = T.desc(mA, r); const k = keyOf(d.a, d.b, d.o, d.sym).key; if (keys.indexOf(k) < 0) keys.push(k); });
    filtered(type, mB).forEach(r => {
      for (const [k, v] of mapB) if (v.r === r) { if (keys.indexOf(k) < 0) keys.push(k); break; }
    });

    const rows = keys.map(key => {
      const a = mapA.get(key), b = mapB.get(key);
      const row = { key, type, a: null, b: null };
      // side A
      if (a) row.a = { r: a.r, pass: a.pass, listed: true, o: a.d.o };
      // side B
      if (b) row.b = { r: b.r, pass: b.pass, listed: true, o: b.oB, noA: b.noA };
      // the side without a listed row: calculate from its coordinates
      if (a && !b) {
        const TI = Tm[a.d.anchor], TJ = Tm[a.d.partner];
        if (TI && TJ) {
          // o in B = T_I⁻¹ ∘ o_A ∘ T_J (anchor stays in the asymmetric unit of B)
          const oB = compose(compose(inverse(TI), a.d.o), TJ);
          const rr = translateRow(type, mA, mB, a.r);
          row.b = { calc: calcValues(type, mB, rr, oB), pass: false, listed: false, o: oB };
        }
      }
      if (b && !a && !b.noA) {
        const rr = translateRow(type, mB, mA, b.r);
        const oA = compose(compose(Tm[b.d.anchor], b.d.o), inverse(Tm[b.d.partner]));
        row.a = { calc: calcValues(type, mA, rr, oA), pass: false, listed: false, o: oA };
      }
      // shown in the orientation of A's row (or B's, if only B lists it), with A's Cg numbers
      row.oA = a ? a.d.o : (b.oA || null);
      row.label = a ? labelOf(type, a.r) : labelOf(type, Object.assign({}, b.r, translateRow(type, mB, mA, b.r)));
      if (!a && b.noA) row.label = labelOf(type, b.r) + ' (B)';
      row.rowA = a ? a.r : null; row.rowB = b ? b.r : null;
      row.anchor = (a || b).d.anchor;   // atom whose molecule is used to superimpose B on A in 3D
      // metric values
      row.m = T.metrics.map(mt => {
        const va = side(row.a, mt), vb = side(row.b, mt);
        const out = { a: va, b: vb, delta: null, sig: null };
        if (va && vb && va.v !== null && vb.v !== null) {
          out.delta = vb.v - va.v;
          if (mt.sig && va.su && vb.su) out.sig = Math.abs(out.delta) / Math.sqrt(va.su * va.su + vb.su * vb.su);
        }
        return out;
      });
      row.status = row.a && row.a.pass && row.b && row.b.pass ? 'both' : row.a && row.a.pass ? 'A' : 'B';
      return row;
    });
    return { rows, metrics: T.metrics };
  }
  function side(s, mt) {
    if (!s) return null;
    if (s.listed) {
      const str = s.r[mt.s];
      const p = str !== undefined && str !== null && CIF ? CIF.numSu(String(str)) : null;
      const v = s.r[mt.k] !== undefined && s.r[mt.k] !== null ? +s.r[mt.k] : (p ? p.v : null);
      return { v, su: p ? p.su : 0, s: str !== undefined && str !== null ? String(str) : (v === null ? '' : v.toFixed(mt.d)), calc: false };
    }
    const v = s.calc ? s.calc[mt.k] : undefined;
    return v === undefined ? { v: null, su: 0, s: '', calc: true } : { v, su: 0, s: v.toFixed(mt.d), calc: true };
  }

  /* ---------- 4. 3D: B in the frame of A ----------
     B's Cartesian coordinates are first moved by the symmetry operation T of a reference atom
     (another choice of the asymmetric unit in B), using B's own metric so that its geometry is kept,
     then superimposed on A by a rigid least-squares fit of that atom's molecule (Horn, quaternions). */
  function jacobi4(A) {
    const a = A.map(r => r.slice()), V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0;
      for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) off += a[p][q] * a[p][q];
      if (off < 1e-20) break;
      for (let p = 0; p < 4; p++) for (let q = p + 1; q < 4; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < 4; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (let k = 0; k < 4; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < 4; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    return { values: [0, 1, 2, 3].map(i => a[i][i]), vectors: V };
  }
  /* Rotation R and translation t with R·p + t ≈ q (least squares) */
  function fitRigid(P, Q) {
    const n = P.length;
    if (!n) return { R: ID.R, t: [0, 0, 0], rmsd: null };
    const cp = [0, 1, 2].map(i => P.reduce((s, p) => s + p[i], 0) / n), cq = [0, 1, 2].map(i => Q.reduce((s, q) => s + q[i], 0) / n);
    const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let k = 0; k < n; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) S[i][j] += (P[k][i] - cp[i]) * (Q[k][j] - cq[j]);
    const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
    const N = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz],
      [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
    const e = jacobi4(N);
    let k = 0; for (let i = 1; i < 4; i++) if (e.values[i] > e.values[k]) k = i;
    const [w, x, y, z] = [0, 1, 2, 3].map(i => e.vectors[i][k]);
    const R = [[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z]];
    const Rc = mv(R, cp), t = [cq[0] - Rc[0], cq[1] - Rc[1], cq[2] - Rc[2]];
    let ss = 0;
    for (let i = 0; i < n; i++) { const r = mv(R, P[i]); ss += (r[0] + t[0] - Q[i][0]) ** 2 + (r[1] + t[1] - Q[i][1]) ** 2 + (r[2] + t[2] - Q[i][2]) ** 2; }
    return { R, t, rmsd: Math.sqrt(ss / n) };
  }
  /* Function that maps a Cartesian point of B into the frame of A, fitted on the molecule of atom 'ref' */
  function frameBtoA(mA, mB, chk, ref) {
    let T = chk.T[ref];
    if (!T) { ref = Object.keys(chk.T)[0]; T = chk.T[ref]; }
    if (!T) return { f: p => p, rmsd: null, ref: null, n: 0 };
    const MBi = inv3(mB.M);
    const sym = p => cart(mB, apply(T, mv(MBi, p)));                 // isometry of B's lattice
    // pairs: all non-H atoms of the completed molecules as drawn, matched by label; atoms that do not
    // land near their partner after T (other choice of the asymmetric unit for that molecule,
    // other completion) are left out, then the fit is refined once with a tighter cut-off
    const posB = {};
    Object.values(mB.residues).forEach(r => r.atoms.forEach(a => { if (a.el !== 'H') posB[a.label] = a.xyz; }));
    const all = [];
    Object.values(mA.residues).forEach(r => r.atoms.forEach(a => { if (a.el !== 'H' && posB[a.label]) all.push([sym(posB[a.label]), a.xyz, a]); }));
    let pairs = all.filter(([p, q]) => dist(p, q) < 1.5);
    let fit = fitRigid(pairs.map(x => x[0]), pairs.map(x => x[1]));
    const fx = p => { const q = mv(fit.R, p); return [q[0] + fit.t[0], q[1] + fit.t[1], q[2] + fit.t[2]]; };
    const tight = all.filter(([p, q]) => dist(fx(p), q) < 0.6);
    if (tight.length >= 3) { pairs = tight; fit = fitRigid(pairs.map(x => x[0]), pairs.map(x => x[1])); }
    const res = mA.atomByLabel[ref] ? mA.atomByLabel[ref].res : null, labs = pairs;
    // whole B scene: T of the reference atom (same molecule), then the rigid fit
    const f = p => { const q = mv(fit.R, sym(p)); return [q[0] + fit.t[0], q[1] + fit.t[1], q[2] + fit.t[2]]; };
    return { f, rmsd: fit.rmsd, ref, n: labs.length, res, fit };
  }

  /* ---------- 5. intramolecular geometry: bonds and angles ----------
     Bonds are those of each model (model.bonds, within the completed molecules), matched by the
     labels of their atoms; angles are formed by two bonds at a common centre. Values with s.u.
     (PLA053) from InterCalc.geomOf; if the other structure has the atoms but no such bond
     (e.g. just beyond the bond limit), its value is still given and marked as not bonded. */
  const IC = () => global.InterCalc;
  function geomList(m, kind) {
    const key = '_geom_' + kind;
    if (m[key]) return m[key];
    const nb = m.atoms.map(() => []);
    m.bonds.forEach(b => { nb[b.a].push(b.b); nb[b.b].push(b.a); });
    const out = new Map();
    if (kind === 'bond') {
      m.bonds.forEach(b => {
        const A = m.atoms[b.a], B = m.atoms[b.b];
        const [P, Q] = A.label < B.label ? [A, B] : [B, A];
        out.set(P.label + '|' + Q.label, [P, Q]);
      });
    } else {
      m.atoms.forEach((J, j) => {
        const L = nb[j];
        for (let x = 0; x < L.length; x++) for (let y = x + 1; y < L.length; y++) {
          let I = m.atoms[L[x]], K = m.atoms[L[y]];
          if (I.label > K.label) [I, K] = [K, I];
          out.set(I.label + '|' + J.label + '|' + K.label, [I, J, K]);
        }
      });
    }
    return (m[key] = out);
  }
  function geomRows(kind, mA, mB) {
    const LA = geomList(mA, kind), LB = geomList(mB, kind);
    const keys = [...LA.keys()].concat([...LB.keys()].filter(k => !LA.has(k)));
    const val = (m, atoms) => { const g = IC().geomOf(m, atoms); return { v: g.v, su: g.su, s: g.s, calc: false }; };
    const other = (m, labels) => { const at = labels.map(l => m.atomByLabel[l]); return at.every(Boolean) ? at : null; };
    const sep = kind === 'bond' ? '–' : '–';
    return keys.map(key => {
      const labels = key.split('|');
      const inA = LA.get(key), inB = LB.get(key);
      const atA = inA || other(mA, labels), atB = inB || other(mB, labels);
      const va = atA ? val(mA, atA) : null, vb = atB ? val(mB, atB) : null;
      const x = { a: va, b: vb, delta: null, sig: null };
      if (va && vb) {
        x.delta = vb.v - va.v;
        if (va.su && vb.su) x.sig = Math.abs(x.delta) / Math.sqrt(va.su * va.su + vb.su * vb.su);
      }
      const src = inA || inB;
      const els = src.map(a => a.el);
      return {
        key: kind + ':' + key, type: kind, label: labels.join(sep), atoms: labels,
        a: atA ? { pass: !!inA, listed: true } : null, b: atB ? { pass: !!inB, listed: true } : null,
        m: [x], status: inA && inB ? 'both' : inA ? 'A' : 'B', oA: null,
        els, hasH: els.indexOf('H') >= 0 || els.indexOf('D') >= 0, res: (src[kind === 'bond' ? 0 : 1].res),
        centre: kind === 'angle' ? labels[1] : null
      };
    });
  }
  const GEOM = {
    bond: { metrics: [{ k: 'd', t: 'd', u: 'Å', tip: 'Bond length', d: 4, sig: true }] },
    angle: { metrics: [{ k: 'a', t: 'Angle', u: '°', tip: 'Bond angle at the central atom', d: 2, sig: true }] }
  };

  /* Shift of every atom of A to the same atom of B after the superposition (frameBtoA) */
  function shifts(mA, mB, chk, fr) {
    if (!fr || !fr.fit) return [];
    const out = [];
    mA.atoms.forEach(a => {
      const T = chk.T[a.label], b = mB.atomByLabel[a.label];
      if (!T || !b) return;
      const p = mv(fr.fit.R, cart(mB, apply(T, b.frac)));
      const q = cart(mA, a.frac);
      out.push({ label: a.label, el: a.el, res: a.res, d: dist([p[0] + fr.fit.t[0], p[1] + fr.fit.t[1], p[2] + fr.fit.t[2]], q), unique: a.unique !== false });
    });
    return out;
  }

  /* Ring centroids of A and B (matched by their ring atoms): shift of the centroid and tilt of the
     ring plane after the superposition (same transformation as for the atom shifts) */
  function cgRows(mA, mB, chk, fr) {
    if (!fr || !fr.fit) return [];
    const idxB = cgIndex(mB), MBi = inv3(mB.M), out = [];
    Object.values(mA.cg).forEach(c => {
      const k = ringKey(mA, c.n);
      if (!k) return;
      const nB = idxB[k], cb = nB !== undefined ? mB.cg[nB] : null;
      const ring = c.ring.atoms, T = chk.T[ring[0]];
      const row = { key: 'cg:' + k, type: 'cg', label: 'Cg' + c.n, n: c.n, nB, atoms: ring.slice(), ring: ring.join('–'), res: c.res, shift: null, tilt: null, planar: !!c.ring.planar, status: cb ? 'both' : 'A', m: [] };
      if (cb && T) {
        const p = mv(fr.fit.R, cart(mB, apply(T, cb.frac)));
        row.shift = dist([p[0] + fr.fit.t[0], p[1] + fr.fit.t[1], p[2] + fr.fit.t[2]], cart(mA, c.frac));
        const pA = c.ring.plane, pB = cb.ring.plane;
        if (pA && pB) {
          const n = mv(fr.fit.R, mv(mm(mm(mB.M, T.R), MBi), pB.slice(0, 3))), m = pA.slice(0, 3);
          const cs = Math.abs(n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) / (Math.hypot(...n) * Math.hypot(...m));
          row.tilt = Math.acos(Math.min(1, cs)) * 180 / Math.PI;
        }
      }
      out.push(row);
    });
    return out.sort((x, y) => x.n - y.n);
  }

  global.CompareCore = { cgRows, geomRows, GEOM, shifts, fitRigid, frameBtoA, check, pair, TYPES, LIMITS, opText, aruOf, opOfAru, isIdent, inverse, compose, cellVolume };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.CompareCore;
})(typeof window !== 'undefined' ? window : globalThis);
