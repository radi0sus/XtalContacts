/* InterCalc – JavaScript port of the PLATON (A.L. Spek) geometry used for CALC ALL:
 * connectivity, residues/ARU codes, rings, Cg, pi-pi, X-H..pi, Y-X..pi, short contacts, H-bonds.
 * Algorithms, criteria and constants follow platon.f (V-200626). PLATON is free for academic,
 * non-profit use; this port is meant for that context. Cite: A.L. Spek, Acta Cryst. (2009) D65, 148-155;
 * (2020) E76, 1-11.
 * Global export: InterCalc.fromCif(text, fileName) -> model (same shape as PlatonLis.parse)
 */
(function (global) {
  'use strict';

  /* Element data extracted from PLATON (module atomdata): symbols, covalent radii (REL),
   * van der Waals radii (VDWR, Bondi; negative = estimated), element class (IATPR), atomic numbers. */
  const PLATON_EL = {
    ELB: ["H","C","O","N","Cl","S","Br","P","I","Cu","Ni","Ac","Ag","Al","Am","Ar","As","At","Au","B","Ba","Be","Bi","Bk","Ca","Cd","Ce","Cf","Cm","Co","Cr","Cs","D","Dy","Er","Es","Eu","F","Fe","Fm","Fr","Ga","Gd","Ge","He","Hf","Hg","Ho","In","Ir","K","Kr","La","Li","Lu","Lr","Md","Mg","Mn","Mo","Na","Nb","Nd","Ne","No","Np","Os","Pa","Pb","Pd","Pm","Po","Pr","Pt","Pu","Ra","Rb","Re","Rh","Rn","Ru","Sb","Sc","Se","Si","Sm","Sn","Sr","Ta","Tb","Tc","Te","Th","Ti","Tl","Tm","U","V","W","Xe","Y","Yb","Zn","Zr","Rs","Cg","Za","Zb","Zc","Ow","Q","X","Hw","Z","Or","Oa","Ob","Oc","L"],
    REL: [0.35,0.68,0.68,0.68,0.99,1.04,1.21,1.05,1.6,1.52,1.5,1.88,1.59,1.35,1.75,0,1.21,0,1.5,0.83,1.34,0.35,1.72,1.75,0.99,1.69,1.83,1.75,1.75,1.23,1.35,1.67,0.35,1.75,1.73,1.75,1.99,0.64,1.35,1.75,0,1.26,1.79,1.27,0,1.57,1.7,1.74,1.63,1.32,1.33,0,1.87,0.68,1.72,1.75,1.75,1.1,1.35,1.47,0.97,1.48,1.81,0,1.75,1.7,1.5,1.61,1.97,1.5,1.8,1.68,1.82,1.5,1.53,1.9,1.47,1.6,1.45,0,1.5,1.46,1.44,1.22,1.2,1.8,1.65,1.12,1.43,1.76,1.35,1.49,1.79,1.47,1.64,1.72,1.75,1.33,1.37,1.4,1.78,1.94,1.45,1.56,0,0,0,0,0,0.68,0.68,0,0.23,1,0,0,0,0,0],
    VDWR: [1.2,1.7,1.52,1.55,1.75,1.8,1.85,1.8,1.98,1.4,1.63,-2.68,1.72,-2.15,-2.31,1.88,1.85,0,1.66,-1.63,-2.14,-1.15,-2.34,-2.55,-1.79,1.58,-2.63,-2.55,-2.55,-2.03,-2.15,-2.47,1.2,-2.55,-2.53,-2.55,-2.79,1.47,-2.14,-2.55,0,1.87,-2.59,-1.97,1.4,-2.37,1.55,-2.54,1.93,-2.12,2.75,2.02,-2.67,1.82,-2.52,-2.55,-2.55,1.73,-2.15,-2.27,2.27,-2.28,-2.61,1.54,-2.55,-2.35,-2.17,-2.41,2.02,1.63,-2.6,-2.48,-2.62,1.72,-2.33,-2.7,-2.27,-2.15,-2.25,0,-2.3,-2.26,-2.24,1.9,2.1,-2.6,2.17,-1.92,-2.23,-2.56,-2.15,2.06,-2.59,-2.27,1.96,-2.52,1.86,-2.13,-2.17,2.16,-2.58,-2.74,-2.25,-2.36,0,1.8,0,0,0,1.52,1.7,1.8,1.2,1.8,0,0,0,0,0],
    IATPR: [-1,-1,-1,-1,-7,-1,-7,-1,-7,4,4,3,4,1,3,-1,-1,-7,4,-1,6,6,1,3,6,4,2,3,3,4,4,5,-1,2,2,3,2,-7,4,3,5,1,2,-1,-1,4,4,2,1,4,5,-1,2,5,2,3,3,6,4,4,5,4,2,-1,3,3,4,3,1,4,2,1,2,4,3,6,5,4,4,-1,4,1,4,-1,-1,2,1,6,4,2,4,-1,3,4,1,2,3,4,4,-1,4,2,4,4,8,-8,8,8,8,-1,-1,-1,-1,-1,8,8,8,8,8],
    IATNR: [1,6,8,7,17,16,35,15,53,29,28,89,47,13,95,18,33,85,79,5,56,4,83,97,20,48,58,98,96,27,24,55,1,66,68,99,63,9,26,100,87,31,64,32,2,72,80,67,49,77,19,36,57,3,71,103,101,12,25,42,11,41,60,10,102,93,76,91,82,46,61,84,59,78,94,88,37,75,45,86,44,51,21,34,14,62,50,38,73,65,43,52,90,22,81,69,92,23,74,54,39,70,30,40,0,0,0,0,0,8,6,0,1,0,0,0,0,0,0],
  };
  const CIF = global.CifReader || (typeof require !== 'undefined' ? require('./cif.js') : null);

  /* ---------------- parameters (platon.f PAR defaults) ---------------- */
  const PAR = {
    tolIntra: 0.40,      // PAR(2)  intra (bond) tolerance
    tolInter: 0.20,      // PAR(3)  inter (vdW contact) tolerance
    tolAlkali: 0.70,     // PAR(26) (earth)alkali - non-metal additional tolerance
    tolMetMet: -0.40,    // PAR(27) metal-metal adjustment
    symEq: 0.30,         // PAR(22) symmetry equivalence criterion
    metalExtra: { Zn: 0.20, Cu: 0.35, Mn: 0.40, Ag: 0.20, Cr: 0.20, Tl: 0.30 } // PAR(541..546)
  };

  /* ---------------- small vector helpers ---------------- */
  const mulMV = (M, v) => [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = a => Math.sqrt(dot(a, a));

  /* ---------------- elements ---------------- */
  function elIndex(sym) { return PLATON_EL.ELB.indexOf(sym); }
  function elementOfType(typeSymbol, label) {
    const fromType = typeSymbol && typeSymbol !== '?' && typeSymbol !== '.';
    const s = (fromType ? typeSymbol : label).replace(/[^A-Za-z].*$/, '');
    if (!s) return 'X';
    const one = s[0].toUpperCase();
    const two = s.length > 1 ? one + s[1].toLowerCase() : null;
    // type symbols ('Fe', 'FE', 'Fe2+') may use either case; labels only count as two-letter element if written that way
    if (two && elIndex(two) >= 0 && (fromType || s[1] === s[1].toLowerCase())) return two;
    return one;
  }
  function elInfo(el) {
    const k = elIndex(el);
    if (k < 0) return { el, cov: 0.77, vdw: 1.7, cls: -1, Z: 0, k: -1 };
    return { el, k: k + 1, cov: PLATON_EL.REL[k], vdw: Math.abs(PLATON_EL.VDWR[k]), cls: PLATON_EL.IATPR[k], Z: PLATON_EL.IATNR[k] };
  }

  /* ---------------- cell ---------------- */
  function orthMatrix(c) {
    const r = Math.PI / 180;
    const ca = Math.cos(c.alpha * r), cb = Math.cos(c.beta * r), cg = Math.cos(c.gamma * r), sg = Math.sin(c.gamma * r);
    const V = c.a * c.b * c.c * Math.sqrt(1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg);
    return { M: [[c.a, c.b * cg, c.c * cb], [0, c.b * sg, c.c * (ca - cb * cg) / sg], [0, 0, V / (c.a * c.b * sg)]], V };
  }

  /* ---------------- symmetry (PLATON ordering) ---------------- */
  function parseSymComp(s) {
    s = s.replace(/\s+/g, '').toUpperCase();
    const row = [0, 0, 0]; let t = 0;
    for (let term of (s.match(/[+-]?[^+-]+/g) || [])) {
      let sign = 1;
      if (term[0] === '-') { sign = -1; term = term.slice(1); } else if (term[0] === '+') term = term.slice(1);
      const m = term.match(/^([0-9./]*)\*?([XYZ])$/);
      const fr = x => x.indexOf('/') >= 0 ? x.split('/').reduce((a, b) => parseFloat(a) / parseFloat(b)) : parseFloat(x);
      if (m) row['XYZ'.indexOf(m[2])] += sign * (m[1] === '' ? 1 : fr(m[1]));
      else t += sign * fr(term);
    }
    return { row, t };
  }
  const mod1 = v => { let x = v - Math.floor(v); if (x > 1 - 1e-6) x = 0; return Math.abs(x) < 1e-6 ? 0 : x; };
  function makeOp(R, t) { return { R, t: t.map(mod1) }; }
  function opKey(o) { return o.R.map(r => r.join(',')).join(';') + '|' + o.t.map(v => v.toFixed(4)).join(','); }
  function rotKey(o) { return o.R.map(r => r.join(',')).join(';'); }
  function det3(R) { return R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]); }
  function opText(o) {
    const ax = ['X', 'Y', 'Z'];
    return o.R.map((r, i) => {
      let s = '';
      if (Math.abs(o.t[i]) > 1e-6) s += fracStr(o.t[i]);
      r.forEach((c, j) => { if (c) s += (c < 0 ? '-' : (s ? '+' : '')) + ax[j]; });
      return s;
    }).join(',');
  }
  function fracStr(v) {
    for (const d of [2, 3, 4, 6, 8, 12]) { const n = Math.round(v * d); if (Math.abs(v * d - n) < 1e-4) { return d === 1 ? String(n) : (n % d === 0 ? String(n / d) : reduce(n, d)); } }
    return v.toFixed(4);
  }
  function reduce(n, d) { const g = (a, b) => b ? g(b, a % b) : Math.abs(a); const k = g(n, d); return (n / k) + '/' + (d / k); }

  /* Order like PLATON: representatives (proper rotations first if centric), inversion images, then centring */
  function orderSymops(raw) {
    const ops = raw.map(o => makeOp(o.R, o.t));
    const isI = R => R[0][0] === 1 && R[1][1] === 1 && R[2][2] === 1 && !R[0][1] && !R[0][2] && !R[1][0] && !R[1][2] && !R[2][0] && !R[2][1];
    const isInv = R => R[0][0] === -1 && R[1][1] === -1 && R[2][2] === -1 && !R[0][1] && !R[0][2] && !R[1][0] && !R[1][2] && !R[2][0] && !R[2][1];
    const cent = ops.filter(o => isI(o.R)).map(o => o.t).sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]) || a[0] - b[0] || a[1] - b[1]);
    if (!cent.length) cent.push([0, 0, 0]);
    const invOp = ops.filter(o => isInv(o.R)).sort((a, b) => (a.t[0] + a.t[1] + a.t[2]) - (b.t[0] + b.t[1] + b.t[2]))[0];
    // one representative per rotation part (first occurrence, translation reduced by centring)
    const reps = [], seen = new Set();
    const reduceT = t => {
      let best = t.map(mod1), bs = best[0] + best[1] + best[2];
      for (const c of cent) { const u = t.map((v, i) => mod1(v - c[i])); const s = u[0] + u[1] + u[2]; if (s < bs - 1e-6) { best = u; bs = s; } }
      return best;
    };
    for (const o of ops) { const k = rotKey(o); if (seen.has(k)) continue; seen.add(k); reps.push(makeOp(o.R, reduceT(o.t))); }
    let base;
    if (invOp) {
      const proper = reps.filter(o => det3(o.R) > 0);
      const tinv = reduceT(invOp.t);
      base = proper.concat(proper.map(o => makeOp(o.R.map(r => r.map(v => -v)), o.t.map((v, i) => tinv[i] - v))));
    } else base = reps;
    const out = [];
    for (const c of cent) for (const o of base) out.push(makeOp(o.R, o.t.map((v, i) => v + c[i])));
    out.forEach(o => { o.text = opText(o); });
    return out;
  }
  function applyOp(op, f, tr) {
    const r = [0, 0, 0];
    for (let i = 0; i < 3; i++) r[i] = op.R[i][0] * f[0] + op.R[i][1] * f[1] + op.R[i][2] * f[2] + op.t[i] + (tr ? tr[i] : 0);
    return r;
  }
  function aruCode(s, tr) { return String(s) + (5 + tr[0]) + (5 + tr[1]) + (5 + tr[2]); }

  /* ---------------- PLATON atom ordering ---------------- */
  // JNQNR = ((120 - Z) * 10000 + LBB) * 40 + LBC : by decreasing Z, then label number, then suffix
  function labelKey(a) {
    const m = a.label.match(/^[A-Za-z]+?(\d+)(.*)$/);
    const num = m ? parseInt(m[1], 10) : 0;
    const suf = m ? m[2] : a.label;
    return { z: 120 - a.Z, num, suf };
  }
  function cmpAtoms(a, b) {
    const ka = labelKey(a), kb = labelKey(b);
    return ka.z - kb.z || ka.num - kb.num || (ka.suf < kb.suf ? -1 : ka.suf > kb.suf ? 1 : 0);
  }

  /* ---------------- bond criterion (PLA068 / PLA041, intra mode) ---------------- */
  const SPECIAL_METAL = { Cu: 1, Ni: 1, Ag: 1, Co: 1, Cr: 1, Mn: 1, Ti: 1, Tl: 1, Zn: 1 };
  function pairExtra(A, B) {
    // additional tolerance PAR(293)
    const met = x => x.cls > 0, nonmet = x => x.cls < 0;
    if (met(A) && met(B)) return PAR.tolMetMet;
    const pick = (M, X) => {
      if (!nonmet(X)) return null;
      const on = X.el === 'O' || X.el === 'N', onc = on || X.el === 'Cl';
      if (M.el === 'Zn' && on) return PAR.metalExtra.Zn;
      if (M.el === 'Cu' && onc) return PAR.metalExtra.Cu;
      if (M.el === 'Co' && X.el === 'N') return PAR.metalExtra.Cu; // ITST = -120 (Co..N) shares PAR(542)
      if (M.el === 'Mn' && on) return PAR.metalExtra.Mn;
      if (M.el === 'Ag' && on) return PAR.metalExtra.Ag;
      if (M.el === 'Cr' && on) return PAR.metalExtra.Cr;
      if (M.el === 'Tl' && on) return PAR.metalExtra.Tl;
      if ((M.cls === 5 || M.cls === 6)) return PAR.tolAlkali; // (earth)alkali .. non-metal
      return null;
    };
    const e = pick(A, B); if (e !== null) return e;
    const f = pick(B, A); if (f !== null) return f;
    return 0;
  }
  function bondMax(A, B) {
    if (A.el === 'H' && B.el === 'H') return -1;           // ignore H-H
    if ((A.el === 'H' || A.el === 'D') && (B.el === 'H' || B.el === 'D')) return -1;
    if (A.disordered && B.disordered && A.cls === -7 && B.cls === -7) return -1; // disordered halogen-halogen
    let d = A.cov + B.cov + PAR.tolIntra + pairExtra(A, B);
    const isH = x => x.el === 'H' || x.el === 'D';
    if ((isH(A) && B.el === 'O') || (isH(B) && A.el === 'O')) d -= 0.15; // acid O-H..O
    if ((isH(A) && B.el === 'I') || (isH(B) && A.el === 'I')) d -= 0.15;
    if ((A.el === 'I' && B.el === 'Ge') || (A.el === 'Ge' && B.el === 'I')) d += 2.0;
    return d;
  }
  /* SHELXL-PART style disorder rules; population fallback when no part info */
  function disorderAllows(A, B, opIdentity) {
    if (A.part || B.part) {
      if (A.part !== B.part && A.part && B.part) return false;
      if ((A.part < 0 && B.part) || (B.part < 0 && A.part)) return opIdentity;
      return true;
    }
    if (A.occ < 1 && B.occ < 1 && Math.abs(A.occ - B.occ) > 0.01) {
      if (Math.abs(2 * A.occ - B.occ) > 0.01 && Math.abs(2 * B.occ - A.occ) > 0.01) return false;
    }
    return true;
  }

  /* ---------------- neighbour search over symmetry ---------------- */
  // all images (k, s, tr) of unique atoms within dmax of position p (fractional)
  function imagesNear(model, p, dmaxFor, skip) {
    const out = [], M = model.M, ops = model.symops;
    const order = model.uorder || model.uatoms;
    for (let s = 0; s < ops.length; s++) {
      for (const B of order) {
        const dm = dmaxFor(B);
        if (dm <= 0) continue;
        const f = applyOp(ops[s], B.frac);
        const t0 = [Math.round(p[0] - f[0]), Math.round(p[1] - f[1]), Math.round(p[2] - f[2])];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const tr = [t0[0] + a, t0[1] + b, t0[2] + c];
          const q = [f[0] + tr[0], f[1] + tr[1], f[2] + tr[2]];
          const d = norm(mulMV(M, sub(q, p)));
          if (d <= dm && !(skip && skip(B, s, tr, d))) out.push({ B, s: s + 1, tr, frac: q, d });
        }
      }
    }
    return out;
  }

  /* ---------------- residues (connected units, NOMOVE, special-position completion) ---------------- */
  function buildResidues(model) {
    const U = model.uatoms, M = model.M;
    const order = U.slice().sort(cmpAtoms);
    const seeds = order.filter(a => a.dis !== '<').concat(order.filter(a => a.dis === '<'));
    model.uorder = seeds;
    const resOf = new Map();
    const residues = [];
    const MAXCOPY = 4;   // safety: polymeric structures would expand forever
    for (const seed of seeds) {
      if (resOf.has(seed)) continue;
      const res = { id: residues.length + 1, members: [], suffixOps: [] };
      residues.push(res);
      const add = (A, frac, code, sufIdx) => { const m = { A, frac, code, suf: sufIdx }; res.members.push(m); return m; };
      const occupied = (frac) => res.members.some(m => norm(mulMV(M, sub(m.frac, frac))) < 0.01);
      resOf.set(seed, res);
      const queue = [add(seed, seed.frac, '1555', -1)];
      // PLATON (NOMOVE): atoms are never moved; every new symmetry link adds a copy (suffix per ARU code)
      const pending = [];
      const process = cur => {
        const near = imagesNear(model, cur.frac, B => bondMax(cur.A, B), (B, s, tr, d) => d < 0.01);
        for (const n of near) {
          const ident = n.s === 1 && !n.tr[0] && !n.tr[1] && !n.tr[2] && cur.code === '1555';
          if (!disorderAllows(cur.A, n.B, ident)) continue;
          if (n.d > bondMax(cur.A, n.B)) continue;
          if (occupied(n.frac)) continue;
          const owner = resOf.get(n.B);
          if (owner && owner !== res) continue;
          if (!owner && norm(mulMV(M, sub(n.frac, n.B.frac))) < 0.01) {
            // the unique atom itself
            resOf.set(n.B, res);
            queue.push(add(n.B, n.B.frac, '1555', -1));
            continue;
          }
          if (!owner) { resOf.set(n.B, res); pending.push(n.B); }
          // symmetry copy: ARU code of the image relative to the unique atom
          const code = imageCode(model, n.B.frac, n.frac);
          if (!code) continue;
          if (code === '1555') {                   // the unique atom itself (reached after being queued as pending)
            const pi = pending.indexOf(n.B); if (pi >= 0) pending.splice(pi, 1);
            queue.push(add(n.B, n.B.frac, '1555', -1));
            continue;
          }
          let k = res.suffixOps.indexOf(code);
          if (k < 0) {
            if (res.suffixOps.length >= MAXCOPY * 6) { res.polymeric = true; continue; }
            res.suffixOps.push(code); k = res.suffixOps.length - 1;
          }
          queue.push(add(n.B, n.frac, code, k));
        }
      };
      while (queue.length || pending.length) {
        if (queue.length) { process(queue.shift()); continue; }
        // unique atoms reached only through symmetry stay at their input position
        const B = pending.shift();
        if (!occupied(B.frac)) queue.push(add(B, B.frac, '1555', -1));
      }
      if (res.suffixOps.some(c => c.slice(0, -3) === '1')) {
        model.warnings.push(`Residue ${res.id}: coordinates do not form a connected set; symmetry copies were added (as PLATON does with NOMOVE).`);
      }
    }
    return residues;
  }
  /* ARU code (s, klm) that maps unique fractional position f0 onto f */
  function imageCode(model, f0, f) {
    for (let s = 0; s < model.symops.length; s++) {
      const g = applyOp(model.symops[s], f0);
      const tr = [0, 1, 2].map(i => Math.round(f[i] - g[i]));
      if ([0, 1, 2].every(i => Math.abs(g[i] + tr[i] - f[i]) < 1e-4)) return aruCode(s + 1, tr);
    }
    return null;
  }

  /* ---------------- formula (Hill order) ---------------- */
  function formula(atoms) {
    const c = {};
    atoms.forEach(a => { c[a.el] = (c[a.el] || 0) + 1; });
    return Object.keys(c).sort((a, b) => {
      const o = x => x === 'C' ? 0 : x === 'H' ? 1 : 2;
      return o(a) - o(b) || a.localeCompare(b);
    }).map(k => k + (c[k] > 1 ? c[k] : '')).join(' ');
  }

  /* ---------------- CIF -> model ---------------- */
  function fromCif(text, fileName) {
    const blocks = CIF.parse(text);
    const blk = blocks.find(b => CIF.loopOf(b, '_atom_site_fract_x')) || blocks[0];
    if (!blk) throw new Error('No CIF data block found.');
    const it = blk.items;
    const g = (...tags) => { for (const t of tags) if (it[t] !== undefined && it[t] !== '?' && it[t] !== '.') return it[t]; return undefined; };
    const model = {
      source: 'cif', fileName: fileName || '', name: blk.name,
      spaceGroup: (g('_space_group_name_h-m_alt', '_symmetry_space_group_name_h-m') || '').replace(/\s+/g, ''),
      spaceGroupHM: (g('_space_group_name_h-m_alt', '_symmetry_space_group_name_h-m') || '').trim(),   // with spaces, for display
      R: g('_refine_ls_r_factor_gt', '_refine_ls_r_factor_obs') || '',
      temp: (g('_diffrn_ambient_temperature', '_cell_measurement_temperature') || '').replace(/\(.*\)/, '') + 'K',
      cell: null, M: null, symops: [], elements: {}, types: [], atoms: [], atomByLabel: {}, residues: {},
      bonds: [], planes: [], cg: {}, pipi: [], chpi: [], yxpi: [], contacts: [], hbonds: [], noClassicHB: false, warnings: []
    };
    if (model.R) { const r = parseFloat(model.R); if (isFinite(r)) model.R = r.toFixed(2); }

    /* cell */
    const cell = {};
    for (const [k, t] of [['a', '_cell_length_a'], ['b', '_cell_length_b'], ['c', '_cell_length_c'], ['alpha', '_cell_angle_alpha'], ['beta', '_cell_angle_beta'], ['gamma', '_cell_angle_gamma']]) {
      const v = CIF.numSu(it[t]);
      if (!v) throw new Error('Missing ' + t);
      cell[k] = v.v; cell[k + '_su'] = v.su; cell[k + '_s'] = it[t];
    }
    const om = orthMatrix(cell);
    cell.V = om.V.toFixed(1);
    model.cell = cell; model.M = om.M;

    /* symmetry */
    let symRows = CIF.loopOf(blk, '_space_group_symop_operation_xyz');
    let symTag = '_space_group_symop_operation_xyz';
    if (!symRows) { symRows = CIF.loopOf(blk, '_symmetry_equiv_pos_as_xyz'); symTag = '_symmetry_equiv_pos_as_xyz'; }
    const raw = (symRows || [{ [symTag]: 'x,y,z' }]).map((r, k) => {
      const comps = r[symTag].split(',').map(parseSymComp);
      const id = r['_space_group_symop_id'] || r['_symmetry_equiv_pos_site_id'] || String(k + 1);
      return { R: comps.map(c => c.row), t: comps.map(c => c.t), id: String(id).trim() };
    });
    model.symops = orderSymops(raw);
    // the CIF's own operator list (original order and ids) – needed for _geom_*_site_symmetry export
    model.cifSymops = raw.map(o => ({ R: o.R, t: o.t, id: o.id }));

    /* atoms */
    const rows = CIF.loopOf(blk, '_atom_site_fract_x') || [];
    for (const r of rows) {
      const label = r['_atom_site_label'];
      if (!label) continue;
      const calc = (r['_atom_site_calc_flag'] || '').toLowerCase();
      if (calc === 'dum') continue;
      const el = elementOfType(r['_atom_site_type_symbol'], label);
      if (el === 'Q') continue;
      const info = elInfo(el);
      const fx = ['_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z'].map(t => CIF.numSu(r[t]));
      if (fx.some(v => !v)) continue;
      const occ = CIF.numSu(r['_atom_site_occupancy']);
      const pg = r['_atom_site_disorder_group'];
      const part = pg && pg !== '.' && pg !== '?' ? parseInt(pg, 10) || 0 : 0;
      const A = {
        label, el, Z: info.Z, cov: info.cov, vdw: info.vdw, cls: info.cls,
        frac: fx.map(v => v.v), fracSu: fx.map(v => v.su), fracText: fx.map(v => v.s),
        occ: occ ? occ.v : 1, sof: r['_atom_site_occupancy'] || '1',
        part, assembly: r['_atom_site_disorder_assembly'] || '.',
        flags: calc === 'calc' ? 'c' : 'd',
        uiso: (CIF.numSu(r['_atom_site_u_iso_or_equiv']) || { v: 0.05 }).v
      };
      A.disordered = A.occ < 0.999 || part !== 0;
      A.dis = !A.disordered ? '' : A.occ > 0.5001 ? '>' : A.occ < 0.4999 ? '<' : '*';
      if (!model.elements[el]) model.elements[el] = { cov: info.cov, vdw: info.vdw };
      (model.uatoms = model.uatoms || []).push(A);
    }
    if (!model.uatoms || !model.uatoms.length) throw new Error('No atoms (_atom_site_fract_x) in CIF.');
    model.types = Object.keys(model.elements).sort((a, b) => { const o = x => x === 'C' ? 0 : x === 'H' ? 1 : 2; return o(a) - o(b) || a.localeCompare(b); });

    /* residues, completion atoms, final atom list in PLATON order */
    const residues = buildResidues(model);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    residues.forEach(res => {
      const uniq = res.members.filter(m => m.suf < 0).sort((x, y) => cmpAtoms(x.A, y.A));
      const comp = res.members.filter(m => m.suf >= 0).sort((x, y) => x.suf - y.suf || cmpAtoms(x.A, y.A));
      const list = [];
      for (const m of uniq.concat(comp)) {
        const A = m.A;
        const a = {
          label: m.suf < 0 ? A.label : A.label + '_' + letters[m.suf],
          raw: (A.dis || '') + A.label, res: res.id, dis: A.dis, el: A.el,
          frac: m.frac, xyz: mulMV(model.M, m.frac),
          fracText: m.suf < 0 ? A.fracText : m.frac.map(v => v.toFixed(5)),
          flags: A.flags, sof: A.sof, type: A.cls > 0 ? 'Met' : '', move: m.code, src: A,
          index: model.atoms.length, unique: m.suf < 0
        };
        model.atoms.push(a);
        model.atomByLabel[a.label] = a;
        list.push(a);
      }
      model.residues[res.id] = { id: res.id, atoms: list, formula: formula(list), polymeric: !!res.polymeric, completion: res.suffixOps.slice() };
    });

    /* bonds within residues (positions as built) */
    for (const id in model.residues) {
      const L = model.residues[id].atoms;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const A = L[i].src, B = L[j].src;
        const dm = bondMax(A, B);
        if (dm <= 0) continue;
        if (!disorderAllows(A, B, L[i].move === L[j].move)) continue;
        const d = norm(sub(L[i].xyz, L[j].xyz));
        if (d > 0.01 && d <= dm) model.bonds.push({ a: L[i].index, b: L[j].index, d: d.toFixed(4) });
      }
    }
    prepareSu(model);
    addRingsAndCg(model);
    model.planes.forEach(p => { if (p.kind === 'Ring') { p.tau = ringTau(model, p); p.planar = p.tau < 10.0; } });
    ringInteractions(model);
    shortContacts(model);
    hydrogenBonds(model);
    donorAcceptorList(model);
    // compare the symmetry operation only: PLATON's table writes e.g. "1555.03" (operation + residue of A),
    // the D–H···A list leaves the identity empty
    const opKeyOf = aru => { const o = String(aru || '').split('.')[0]; return o === '1555' ? '' : o; };
    const hbKey = r => r.D + '|' + r.H + '|' + r.A + '|' + opKeyOf(r.aru);
    const inHb = new Set(model.hbonds.map(hbKey));
    model.dha.forEach(r => { r.inPlaton = inHb.has(hbKey(r)); });
    model.pipiCriteria = 'Analysis of Short Ring-Interactions with Cg-Cg Distances < 6.0 Ang., Alpha < 20.000 Deg. and Beta < 60.0 Deg.';
    model.chpiCriteria = 'Analysis of X-H...Cg(Pi-Ring) Interactions (H..Cg < 3.0 Ang. - Gamma < 40.0 Deg)';
    model.yxpiCriteria = 'Analysis of Y-X...Cg(Pi-Ring) Interactions (X..Cg < 4.0 Ang. - Gamma < 30.0 Deg)';
    model.contactCriteria = 'Analysis of Short Intra- and Inter-molecular Contacts, d(I-J) < R(I) + R(J) + Tolr, With Tolr = 0.2 Ang. (X - I...J) > 100. Deg.';
    model.hbCriteria = 'Analysis of Potential Hydrogen Bonds and Schemes with d(D...A) < R(D)+R(A)+0.50, d(H...A) < R(H)+R(A)-0.12 Ang., D-H...A > 100.0 Deg';
    for (const n in model.cg) { const c = model.cg[n]; c.src = c.ring && c.ring.planar ? 'Cg (planar ring)' : 'mean of ring atoms (non-planar, no Cg in PLATON)'; }
    return model;
  }

  /* ---------------- Jacobi eigen solver (GEN023, IBM-SSP EIGEN) ---------------- */
  // A: packed upper triangle [a11, a12, a22, a13, a23, a33]; returns {vals, vecs (columns, sorted descending)}
  function jacobi3(Ain) {
    const N = 3, A = Ain.slice(), R = new Array(9).fill(0);
    for (let j = 0; j < N; j++) R[j * N + j] = 1;
    const ia = (i, j) => i + (j * j - j) / 2 - 1;               // 1-based packed index -> 0-based
    let anorm = 0;
    for (let i = 1; i <= N; i++) for (let j = i + 1; j <= N; j++) { const v = A[ia(i, j)]; if (Math.abs(v) > 1e-18) anorm += v * v; }
    if (anorm > 0) {
      anorm = 1.414 * Math.sqrt(anorm);
      const anrmx = anorm * 1e-6 / N;
      let ind = 0, thr = anorm;
      for (;;) {
        thr = thr / N;
        let again = true;
        while (again) {
          again = false;
          for (let L = 1; L <= N - 1; L++) for (let Mi = L + 1; Mi <= N; Mi++) {
            const MQ = (Mi * Mi - Mi) / 2, LQ = (L * L - L) / 2, LM = L + MQ - 1;
            if (Math.abs(A[LM]) >= thr) {
              ind = 1;
              const LL = L + LQ - 1, MM = Mi + MQ - 1;
              let X = 0.5 * (A[LL] - A[MM]);
              let Y = -A[LM] / Math.sqrt(A[LM] * A[LM] + X * X);
              if (X < 0) Y = -Y;
              const Y2 = Y * Y;
              const sinx = Y2 < 1 ? Y / Math.sqrt(2 * (1 + Math.sqrt(1 - Y2))) : Y / Math.SQRT2;
              const sinx2 = sinx * sinx, cosx = Math.sqrt(1 - sinx2), cosx2 = cosx * cosx, sincs = sinx * cosx;
              const ILQ = N * (L - 1), IMQ = N * (Mi - 1);
              for (let I = 1; I <= N; I++) {
                const IQ = (I * I - I) / 2;
                if (I !== L && I !== Mi) {
                  const IM = (I > Mi ? Mi + IQ : I + MQ) - 1;
                  const IL = (I < L ? I + LQ : L + IQ) - 1;
                  const x = A[IL] * cosx - A[IM] * sinx;
                  A[IM] = A[IL] * sinx + A[IM] * cosx;
                  A[IL] = x;
                }
                const ILR = ILQ + I - 1, IMR = IMQ + I - 1;
                const x = R[ILR] * cosx - R[IMR] * sinx;
                R[IMR] = R[ILR] * sinx + R[IMR] * cosx;
                R[ILR] = x;
              }
              const x2 = 2 * A[LM] * sincs;
              const y = A[LL] * cosx2 + A[MM] * sinx2 - x2;
              const xx = A[LL] * sinx2 + A[MM] * cosx2 + x2;
              A[LM] = (A[LL] - A[MM]) * sincs + A[LM] * (cosx2 - sinx2);
              A[LL] = y; A[MM] = xx;
            }
          }
          if (ind === 1) { ind = 0; again = true; }
        }
        if (thr <= anrmx) break;
      }
    }
    // sort descending (selection as in GEN023)
    for (let I = 1; I <= N; I++) {
      const LL = I + (I * I - I) / 2 - 1;
      for (let J = I; J <= N; J++) {
        const MM = J + (J * J - J) / 2 - 1;
        if (A[LL] < A[MM]) {
          const t = A[LL]; A[LL] = A[MM]; A[MM] = t;
          for (let K = 0; K < N; K++) { const a = (I - 1) * N + K, b = (J - 1) * N + K; const u = R[a]; R[a] = R[b]; R[b] = u; }
        }
      }
    }
    const col = j => [R[j * N], R[j * N + 1], R[j * N + 2]];
    const v1 = col(0), v2 = col(1);
    let v3 = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
    const l3 = norm(v3); if (l3 > 0) v3 = v3.map(v => v / l3);
    return { vals: [A[0], A[2], A[5]], vecs: [v1, v2, v3] };
  }

  /* least-squares plane (PLA054, unit weights): normal = axis of largest inertia */
  function lsPlane(pts) {
    const c = [0, 0, 0];
    pts.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; });
    c[0] /= pts.length; c[1] /= pts.length; c[2] /= pts.length;
    let c11 = 0, c12 = 0, c13 = 0, c22 = 0, c23 = 0, c33 = 0;
    for (const p of pts) {
      const b = sub(p, c);
      c11 += b[1] * b[1] + b[2] * b[2]; c12 -= b[0] * b[1]; c13 -= b[0] * b[2];
      c22 += b[0] * b[0] + b[2] * b[2]; c23 -= b[1] * b[2]; c33 += b[0] * b[0] + b[1] * b[1];
    }
    const e = jacobi3([c11, c12, c22, c13, c23, c33]);
    const n = e.vecs[0];
    return { n, d: dot(n, c), centroid: c };
  }

  /* ---------------- ring search (PLA078) ---------------- */
  function findRings(model) {
    const A = model.atoms;
    const nb = A.map(() => []);
    model.bonds.forEach(b => { nb[b.a].push(b.b); nb[b.b].push(b.a); });
    nb.forEach(l => l.sort((x, y) => x - y));
    const disordered = model.uatoms.some(a => a.occ < 0.999);
    let maxK = (A.length > 250 || disordered) ? 6 : 24;          // IPR(579) = MIN(IPR(219), IPR(216))
    const MAXMETCONN = 6, MAXMETRING = 6, MAXRINGS = 25;
    const isMetal = a => a.src.cls > 0;
    const borane = A.map((a, i) => a.el === 'B' && nb[i].filter(j => A[j].el === 'B').length >= 2);
    const eligible = i => {
      const a = A[i];
      if (a.el === 'H' || a.el === 'D' || borane[i]) return false;
      if (nb[i].length > 9 || nb[i].length < 2) return false;
      if (isMetal(a)) { if (nb[i].length > MAXMETCONN) return false; if (a.src.cls > 4) return false; }
      if (disordered && a.src.occ <= 0.01) return false;
      return true;
    };
    const rings = [];
    let nRingsTotal = 0;
    const resIds = Object.keys(model.residues).map(Number).sort((a, b) => a - b);
    for (const rid of resIds) {
      const R = model.residues[rid];
      const nHeavy = R.atoms.filter(a => a.el !== 'H' && a.el !== 'D').length;
      let nRing = 0, stop = false;
      for (let K = 3; K <= maxK && !stop; K++) {
        if (nHeavy < 5 || nHeavy < K) continue;
        let skipK = false;
        for (const startAtom of R.atoms) {
          if (skipK || stop) break;
          const J = startAtom.index;
          if (!startAtom.unique) continue;                      // DO J = 1, NAT: start at unique atoms only
          if (!eligible(J)) continue;
          const path = [J];
          const dfs = () => {
            if (stop || skipK) return;
            const last = path[path.length - 1];
            for (const nxt of nb[last]) {
              if (stop || skipK) return;
              if (nxt < J) continue;                              // JR(NRT) >= JR(1)
              if (nxt === J) {
                if (path.length !== K) continue;
                if (path.length < 3) continue;
                // metal ring size limit and no all-metal rings
                const nMet = path.filter(i => isMetal(A[i])).length;
                if (nMet && K > MAXMETRING) continue;
                if (nMet === K) continue;
                if (path[1] > path[path.length - 1]) continue;      // JR(2) <= JR(NRT-1): one direction only
                if (disordered) {
                  let pop = 1, ok = true;
                  for (const i of path) {
                    const p = A[i].src.occ < 0.999 ? A[i].src.occ : 1;
                    if (p !== pop) { if ((pop < 1 && p < 1) || pop <= 0.01 || p <= 0.01) { ok = false; break; } if (pop === 1) pop = p; }
                  }
                  if (!ok) continue;
                }
                if (K === 3 && nRingsTotal > 10) { skipK = true; return; }
                rings.push({ atoms: path.map(i => A[i].label), idx: path.slice(), res: rid, size: K });
                nRing++; nRingsTotal++;
                if (nRing >= MAXRINGS) { maxK = K; stop = true; model.warnings.push('Maximum ring size reset to ' + K + '.'); }
                continue;
              }
              if (path.length >= K) continue;
              if (path.indexOf(nxt) >= 0) continue;
              if (!eligible(nxt)) continue;
              path.push(nxt); dfs(); path.pop();
            }
          };
          dfs();
        }
      }
    }
    model.maxRingSize = maxK;
    return rings;
  }

  function addRingsAndCg(model) {
    const rings = findRings(model);
    rings.forEach((r, k) => {
      const pts = r.idx.map(i => model.atoms[i].xyz);
      const pl = lsPlane(pts);
      const nr = k + 1;
      // plane atoms listed in atom-index order (as PLATON prints them)
      const sorted = r.idx.slice().sort((a, b) => a - b).map(i => model.atoms[i].label);
      model.planes.push({ nr, kind: 'Ring', atoms: r.atoms, atomsSorted: sorted, plane: [pl.n[0], pl.n[1], pl.n[2], pl.d], res: r.res, idx: r.idx });
      const frac = [0, 0, 0];
      r.idx.forEach(i => { for (let t = 0; t < 3; t++) frac[t] += model.atoms[i].frac[t] / r.idx.length; });
      model.cg[nr] = { n: nr, frac, xyz: mulMV(model.M, frac), src: 'InterCalc', ring: model.planes[k], res: r.res };
    });
  }

  /* ---------------- geometry helpers ---------------- */
  const angleDeg = (u, v) => { const c = dot(u, v) / (norm(u) * norm(v)); return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI; };
  const fold90 = a => a > 90 ? 180 - a : a;
  function torsion(p1, p2, p3, p4) {
    const b1 = sub(p2, p1), b2 = sub(p3, p2), b3 = sub(p4, p3);
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const n1 = cr(b1, b2), n2 = cr(b2, b3);
    const m1 = cr(n1, b2.map(v => v / norm(b2)));
    return Math.atan2(dot(m1, n2), dot(n1, n2)) * 180 / Math.PI;
  }
  function invert3(M) {
    const [a, b, c] = M[0], [d, e, f] = M[1], [g, h, i] = M[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  }
  function matMul3(A, B) { return A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j])); }

  /* ---------------- standard uncertainties (PLA049-PLA053, PLA056, GEN041, GEN158) ---------------- */
  // every point carries cartesian variances (XSD(.,4..6)); H atoms without su suppress su output (NOESD)
  function prepareSu(model) {
    const c = model.cell, M = model.M;
    model.cellRelSu = Math.max(c.a_su / c.a, c.b_su / c.b, c.c_su / c.c);           // PAR(13)
    model.cellAngSu = Math.max(c.alpha_su, c.beta_su, c.gamma_su);                    // PAR(14)
    for (const a of model.atoms) {
      const fs = a.src.fracSu;
      let fv = fs.map(v => v * v);
      if (!a.unique) { const R = model.symops[parseInt(a.move.slice(0, -3), 10) - 1].R; fv = [0, 1, 2].map(i => R[i][0] ** 2 * fv[0] + R[i][1] ** 2 * fv[1] + R[i][2] ** 2 * fv[2]); }
      a.fracVar = fv;
      a.cartVar = [0, 1, 2].map(j => M[j][0] ** 2 * fv[0] + M[j][1] ** 2 * fv[1] + M[j][2] ** 2 * fv[2]);
      a.hasSu = fs.some(v => v > 0);
      a.isH = a.el === 'H' || a.el === 'D';
    }
  }
  const pt = (xyz, cartVar, hasSu, isH, frac) => ({ xyz, cartVar, hasSu, isH, frac });
  const atomPt = a => pt(a.xyz, a.cartVar, a.hasSu, a.isH, a.frac);
  function geomValue(kind, P) {
    if (kind === 1) return norm(sub(P[0], P[1]));
    if (kind === 2) return angleDeg(sub(P[0], P[1]), sub(P[2], P[1]));
    // PLA050 torsion convention
    const cr = (a, b) => { const r = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = norm(r); return l > 0 ? r.map(v => v / l) : r; };
    const vij = sub(P[1], P[0]), vjk = sub(P[2], P[1]), vkl = sub(P[3], P[2]);
    const R = cr(vij, vjk), S = cr(vjk, vkl), T = cr(R, S);
    let d = Math.acos(Math.max(-1, Math.min(1, dot(R, S)))) * 180 / Math.PI;
    if (dot(vjk, T) < 0) d = -d;
    return d;
  }
  // value + su of distance (2 points), angle (3) or torsion (4) as PLATON's PLA053
  function geomSu(model, pts) {
    const kind = pts.length - 1;
    const P = pts.map(p => p.xyz.slice());
    const d = geomValue(kind, P);
    const noEsd = pts.some(p => p.isH && !p.hasSu);
    let sd = 0;
    if (!noEsd) {
      let ss = 0;
      pts.forEach((p, i) => {
        if (!p.hasSu) return;
        for (let j = 0; j < 3; j++) {
          const sinc = Math.sqrt(p.cartVar[j]);
          if (!(sinc > 0)) continue;
          P[i][j] += sinc;
          let v = geomValue(kind, P);
          P[i][j] -= sinc;
          if (kind === 3) { if (d - v > 180) v += 360; else if (d - v < -180) v -= 360; }
          ss += (v - d) ** 2;
        }
      });
      sd = Math.sqrt(ss);
      if (kind === 1) sd = Math.sqrt(sd * sd + (model.cellRelSu * d) ** 2);
      else if (kind === 2) { const add = cellAngleSu(model, pts.map(p => p.frac)); if (add > 0) sd = Math.sqrt(sd * sd + add); }
      else sd = Math.sqrt(sd * sd + model.cellAngSu ** 2);
    }
    return { v: d, sd, hasH: pts.some(p => p.isH), noEsd, kind };
  }
  function cellAngleSu(model, F) {
    if (F.some(f => !f)) return 0;
    const c = model.cell;
    const ang = cell => { const M = orthMatrix(cell).M; const P = F.map(f => mulMV(M, f)); return angleDeg(sub(P[0], P[1]), sub(P[2], P[1])); };
    const a0 = ang(c);
    let sk = 0;
    for (const k of ['a', 'b', 'c', 'alpha', 'beta', 'gamma']) {
      if (!(c[k + '_su'] > 0)) continue;
      const cb = Object.assign({}, c); cb[k] = c[k] + c[k + '_su'];
      sk += (a0 - ang(cb)) ** 2;
    }
    return sk;
  }
  /* GEN041 rounding, IRND = 2 (1:19 rule); returns {x, isx, ndec} */
  function round119(x, sx, ndcd) {
    let ndec = Math.abs(ndcd), n = 0;
    if (sx > 0) {
      let xm = 1, isx;
      for (;;) {
        if (n < Math.abs(ndcd)) { isx = Math.trunc(sx * xm + 0.051); if (isx < 2) { xm *= 10; n++; continue; } }
        break;
      }
      const ixx = Math.round(x * xm + Math.sign(x || 1) * 0.051 - (x < 0 ? 0 : 0));
      isx = Math.max(1, Math.round(sx * xm));
      return { x: nintF(x * xm + (x >= 0 ? 0.051 : -0.051)) / xm, isx, ndec: n };
    }
    return { x, isx: 0, ndec };
  }
  function nintF(v) { return v >= 0 ? Math.floor(v + 0.5) : -Math.floor(-v + 0.5); }
  /* PLA053 output rules: string for value with su, or rounded without su (H involved) */
  function fmtGeom(g, ndcdOverride) {
    const ndcd = ndcdOverride !== undefined ? ndcdOverride : (g.kind === 1 ? 4 : 2);
    let { x, isx, ndec } = round119(g.v, g.sd, ndcd);
    if (isx > 19) { isx = -1; ndec = 0; }
    if (isx === 0 && g.hasH) {
      if (g.kind === 1) return { v: nintF(g.v * 100) / 100, s: (nintF(g.v * 100) / 100).toFixed(2) };
      return { v: nintF(g.v), s: String(nintF(g.v)) };
    }
    if (isx > 0) return { v: x, s: x.toFixed(ndec) + '(' + isx + ')' };
    return { v: g.v, s: g.v.toFixed(ndcd) };
  }
  /* PLA056: distance of a point to a plane with su (increment 1/2 su) */
  function planeDistSu(pl, p) {
    const d = dot(pl.slice(0, 3), p.xyz) - pl[3];
    let sd = 0;
    for (let i = 0; i < 3; i++) {
      const sinc = Math.sqrt(p.cartVar[i]) / 2;
      if (sinc > 0) { const dd = Math.abs(pl[i] * sinc); if (dd > 1e-11) sd += dd * dd * 4; }
    }
    return { v: d, sd: Math.sqrt(sd) };
  }
  /* plane parameter su (PLA055 / PLA049 IFUN = 4): shift each plane atom by its su */
  function planeSu(points, base) {
    const sd = [0, 0, 0, 0];
    points.forEach((p, i) => {
      for (let j = 0; j < 3; j++) {
        const sinc = Math.sqrt(p.cartVar[j]);
        if (!(sinc > 0)) continue;
        const P = points.map(q => q.xyz.slice());
        P[i][j] += sinc;
        const pl = lsPlane(P);
        const v = [pl.n[0], pl.n[1], pl.n[2], pl.d];
        const itek = Math.round(dot(v.slice(0, 3), base.slice(0, 3)) + v[3] * base[3]) >= 0 ? 1 : -1;
        const sgn = (v[0] * base[0] + v[1] * base[1] + v[2] * base[2] + v[3] * base[3]) < 0 ? -1 : 1;
        for (let k = 0; k < 4; k++) sd[k] += (sgn * v[k] - base[k]) ** 2;
        void itek;
      }
    });
    return sd.map(Math.sqrt);
  }

  /* planarity test of PLA095: mean |torsion| (folded) < PAR(96) = 10 deg -> ring gets a Cg pseudo atom */
  function ringTau(model, ring) {
    const A = ring.idx.map(i => model.atoms[i]), n = A.length;
    let tau = 0, stwt = 0;
    for (let j = 0; j < n; j++) {
      const g = geomSu(model, [A[(j - 1 + n) % n], A[j], A[(j + 1) % n], A[(j + 2) % n]].map(atomPt));
      const w = g.sd > 0 ? 1 / (g.sd * g.sd) : 1;
      let t = Math.abs(g.v);
      if (t > 90) t = Math.abs(180 - t);
      tau += w * t; stwt += w;
    }
    return tau / stwt;
  }

  /* ---------------- ring interactions (PLA048, modes 1, 4, 5) ---------------- */
  const PI = { cgMax: 6.0, cgMin: 2.5, betaMax: 60.0, alphaSlip: 20.0, hMax: 3.0, hMin: 2.0, hGamma: 40.0, yxMax: 4.0, yxMin: 2.5, yxGamma: 30.0 };
  function symImagesOfPoint(model, fracP, centreFrac, dmax) {
    // all (s, tr) images of fracP within dmax of centreFrac, in PLATON order (ops, then tx, ty, tz ascending)
    const out = [], M = model.M;
    model.symops.forEach((op, k) => {
      const f = applyOp(op, fracP);
      const lo = [0, 1, 2].map(i => Math.floor(centreFrac[i] - f[i]) - 2), hi = [0, 1, 2].map(i => Math.ceil(centreFrac[i] - f[i]) + 2);
      for (let a = lo[0]; a <= hi[0]; a++) for (let b = lo[1]; b <= hi[1]; b++) for (let c = lo[2]; c <= hi[2]; c++) {
        const q = [f[0] + a, f[1] + b, f[2] + c];
        const d = norm(mulMV(M, sub(q, centreFrac)));
        if (d < dmax) out.push({ s: k + 1, tr: [a, b, c], frac: q, d });
      }
    });
    return out;
  }
  function transformPlane(model, pl, s, frac) {
    // normal transforms with the Cartesian rotation Q = M R M^-1; plane passes through the transformed centroid
    const Q = matMul3(matMul3(model.M, model.symops[s - 1].R), model.Minv);
    const n = mulMV(Q, pl.slice(0, 3));
    const c = mulMV(model.M, frac);
    return [n[0], n[1], n[2], dot(n, c)];
  }
  /* point for a Cg (variances: sum of ring-atom variances / n^2, flags of first ring atom) */
  function cgPoint(model, ring) {
    const A = ring.idx.map(i => model.atoms[i]), n = A.length;
    const fv = [0, 1, 2].map(k => A.reduce((s, a) => s + a.fracVar[k], 0) / (n * n));
    const cv = [0, 1, 2].map(k => A.reduce((s, a) => s + a.cartVar[k], 0) / (n * n));
    const c = model.cg[ring.nr];
    return { xyz: c.xyz, frac: c.frac, fracVar: fv, cartVar: cv, hasSu: A[0].hasSu, isH: false };
  }
  /* symmetry image of a point: fractional variances permuted by the operation (SGSM), then made cartesian */
  function imagePoint(model, p, s, frac) {
    const R = model.symops[s - 1].R, M = model.M;
    const fv = [0, 1, 2].map(i => R[i][0] ** 2 * p.fracVar[0] + R[i][1] ** 2 * p.fracVar[1] + R[i][2] ** 2 * p.fracVar[2]);
    const cv = [0, 1, 2].map(j => M[j][0] ** 2 * fv[0] + M[j][1] ** 2 * fv[1] + M[j][2] ** 2 * fv[2]);
    return { xyz: mulMV(M, frac), frac, fracVar: fv, cartVar: cv, hasSu: p.hasSu, isH: p.isH };
  }
  function fmtPlaneDist(r, ndcd) {
    const q = round119(Math.abs(r.v), r.sd, ndcd);
    if (q.isx > 0 && q.isx <= 19) return { v: q.x, s: q.x.toFixed(q.ndec) + '(' + q.isx + ')' };
    return { v: Math.abs(r.v), s: Math.abs(r.v).toFixed(ndcd) };
  }
  function ringInteractions(model) {
    model.Minv = invert3(model.M);
    const cgs = model.planes.filter(p => p.kind === 'Ring' && p.planar).map(p => ({ p, cg: model.cg[p.nr] }));
    const A = model.atoms;
    const nb = A.map(() => []);
    model.bonds.forEach(b => { nb[b.a].push(b.b); nb[b.b].push(b.a); });
    const aruStr = (s, tr, res) => aruCode(s, tr) + '.' + String(res).padStart(2, '0');
    /* mode 1: Cg..Cg */
    const pts = new Map(), psu = new Map();
    for (const c of cgs) {
      pts.set(c.p.nr, cgPoint(model, c.p));
      psu.set(c.p.nr, planeSu(c.p.idx.map(i => model.atoms[i]).map(a => ({ xyz: a.xyz, cartVar: a.cartVar })), c.p.plane));
    }
    for (const I of cgs) {
      const nI = I.p.plane.slice(0, 3), cI = I.cg.xyz, pI = pts.get(I.p.nr);
      for (const J of cgs) {
        for (const im of symImagesOfPoint(model, J.cg.frac, I.cg.frac, PI.cgMax)) {
          if (!(im.d > PI.cgMin)) continue;
          const cJ = mulMV(model.M, im.frac);
          const v7 = sub(cJ, cI).map(v => v / im.d);
          const beta = fold90(angleDeg(nI, v7));
          if (!(beta < PI.betaMax)) continue;
          const plJ = transformPlane(model, J.p.plane, im.s, im.frac);
          const gamma = fold90(angleDeg(plJ.slice(0, 3), v7));
          const alpha = fold90(angleDeg(nI, plJ.slice(0, 3)));
          const pJ = imagePoint(model, pts.get(J.p.nr), im.s, im.frac);
          const dd = fmtGeom(geomSu(model, [pI, pJ]));
          const sI = psu.get(I.p.nr), sJ = psu.get(J.p.nr);
          const sang = (180 / Math.PI) * Math.sqrt(sI[0] ** 2 + sJ[0] ** 2 + sI[1] ** 2 + sJ[1] ** 2 + sI[2] ** 2 + sJ[2] ** 2);
          let alpha_s = alpha.toFixed(2), alphaV = alpha;
          if (sang > 0.0001 && sang < 0.9) { const q = round119(alpha, sang, 2); alphaV = q.x; alpha_s = q.x.toFixed(q.ndec) + '(' + q.isx + ')'; }
          const perpI = fmtPlaneDist(planeDistSu(plJ, pI), 4), perpJ = fmtPlaneDist(planeDistSu(I.p.plane, pJ), 4);
          model.pipi.push({
            id: 'pipi' + model.pipi.length, cgI: I.p.nr, resI: I.p.res, cgJ: J.p.nr, aru: aruStr(im.s, im.tr, J.p.res),
            cgcg: dd.v, cgcg_s: dd.s, planeJ: plJ, alpha: alphaV, alpha_s, beta, gamma,
            perpI: perpI.v, perpI_s: perpI.s, perpJ: perpJ.v, perpJ_s: perpJ.s,
            slip: alpha < PI.alphaSlip ? im.d * Math.sin(beta * Math.PI / 180) : null
          });
        }
      }
    }
    /* modes 4 (X-H..Cg) and 5 (Y-X..Cg): loop over unique atoms */
    for (const mode of [4, 5]) {
      for (const N of A) {
        if (!N.unique) continue;
        const isH = N.el === 'H' || N.el === 'D';
        if (mode === 4 && !isH) continue;
        if (mode === 5 && (isH || N.src.cls > 0 || nb[N.index].length !== 1)) continue;
        const X = nb[N.index].length === 1 ? A[nb[N.index][0]] : null;
        const dmax = mode === 4 ? PI.hMax : PI.yxMax, dmin = mode === 4 ? PI.hMin : PI.yxMin, gmax = mode === 4 ? PI.hGamma : PI.yxGamma;
        for (const J of cgs) {
          for (const im of symImagesOfPoint(model, J.cg.frac, N.frac, dmax)) {
            if (!(im.d > dmin)) continue;
            const cJ = mulMV(model.M, im.frac);
            const v7 = sub(cJ, N.xyz).map(v => v / im.d);
            const plJ = transformPlane(model, J.p.plane, im.s, im.frac);
            const gamma = fold90(angleDeg(plJ.slice(0, 3), v7));
            if (!(gamma < gmax) || !X) continue;
            const perp = dot(plJ.slice(0, 3), N.xyz) - plJ[3];
            let a4 = fold90(angleDeg(plJ.slice(0, 3), sub(N.xyz, X.xyz)));
            a4 = 90 - a4;
            const pC = imagePoint(model, pts.get(J.p.nr), im.s, im.frac);
            const gNC = fmtGeom(geomSu(model, [atomPt(N), pC]));
            const gAng = fmtGeom(geomSu(model, [atomPt(X), atomPt(N), pC]));
            const gXC = fmtGeom(geomSu(model, [atomPt(X), pC]));
            const base = { cgJ: J.p.nr, aru: aruStr(im.s, im.tr, J.p.res), resI: N.res, planeJ: plJ, gamma };
            if (mode === 4) model.chpi.push(Object.assign({ id: 'chpi' + model.chpi.length, X: X.label, H: N.label, hcg: gNC.v, hcg_s: gNC.s, hperp: perp, angle: gAng.v, angle_s: gAng.s, xcg: gXC.v, xcg_s: gXC.s, xhpi: Math.round(a4) }, base));
            else model.yxpi.push(Object.assign({ id: 'yxpi' + model.yxpi.length, Y: X.label, X: N.label, xcg: gNC.v, xcg_s: gNC.s, xperp: perp, angle: gAng.v, angle_s: gAng.s, ycg: gXC.v, ycg_s: gXC.s, yxpi: a4 }, base));
          }
        }
      }
    }
  }

  /* ---------------- short contacts (inter mode: PLA068 / PLA069 / PLA057) ---------------- */
  const DOAC = { O: 1, N: 1, Cl: 1, S: 1, Br: 1, P: 1, I: 1, F: 1, Se: 1, Cu: 1 };   // IDOAC(1..11)
  function shortContacts(model) {
    const A = model.atoms, M = model.M, tol = PAR.tolInter;
    const con = A.map(() => []);
    model.bonds.forEach(b => { con[b.a].push(b.b); con[b.b].push(b.a); });
    con.forEach(l => l.sort((x, y) => x - y));   // CON order: unique atoms first, then completion atoms; first path found decides
    const U = A.filter(a => a.unique);
    const resCodes = {};
    for (const id in model.residues) resCodes[id] = new Set(['1555'].concat(model.residues[id].completion));
    const findAtomAt = frac => A.find(a => norm(mulMV(M, sub(a.frac, frac))) < 0.01);
    const isH = a => a.el === 'H' || a.el === 'D';
    const metal = a => a.src.cls > 0;
    const alkali = a => (a.src.cls % 7) >= 5;            // Fortran MOD keeps the sign: non-metals (-1) stay < 5
    const contacts = [];
    // donor/acceptor flags (PLA073): D/A elements, minus 4-coordinated Cl/S/P; H bonded only to B = hydridic acceptor
    A.forEach((a, i) => {
      a.doac = !!DOAC[a.el] && !((a.el === 'Cl' || a.el === 'S' || a.el === 'P') && con[i].length > 3);
      a.hydridic = isH(a) && con[i].length === 1 && A[con[i][0]].el === 'B';
      a.type = a.src.cls > 0 ? 'Met' : a.doac ? 'D/A' : a.hydridic ? 'A-H' : '';
      a.hbCand = [];
    });
    const resIds = Object.keys(model.residues).map(Number).sort((a, b) => a - b);
    for (const rid of resIds) {
      for (const I of model.residues[rid].atoms) {
        if (!I.unique) continue;
        const vI = I.src.vdw;
        for (let s = 1; s <= model.symops.length; s++) {
          for (const J of U) {
            const dmax = vI + J.src.vdw + tol;
            const f = applyOp(model.symops[s - 1], J.frac);
            const lo = [0, 1, 2].map(i => Math.floor(I.frac[i] - f[i] - 1)), hi = [0, 1, 2].map(i => Math.ceil(I.frac[i] - f[i] + 1));
            for (let a = lo[0]; a <= hi[0]; a++) for (let b = lo[1]; b <= hi[1]; b++) for (let c = lo[2]; c <= hi[2]; c++) {
              const tr = [a, b, c];
              const q = [f[0] + a, f[1] + b, f[2] + c];
              const d = norm(mulMV(M, sub(q, I.frac)));
              if (d > dmax) continue;
              const code = aruCode(s, tr);
              if (code === '1555' && J === I) continue;
              // atoms on special positions: an image that coincides with a unique atom is found via 1555 already
              if (code !== '1555' && I.res === J.res && U.some(u => norm(mulMV(M, sub(u.frac, q))) < 0.001)) continue;
              // not a bond: d > PAR26
              let par26;
              if (isH(I) && J.el === 'O') par26 = I.src.cov + J.src.cov + 0.25;
              else if (isH(I) && isH(J)) par26 = 0.1;
              else par26 = I.src.cov + J.src.cov + PAR.tolIntra;
              if (!(d > par26)) continue;
              // population rule only without PART information
              if (!I.src.part && !J.src.part && I.src.occ < 0.5 && J.src.occ < 0.5 && Math.abs(I.src.occ - J.src.occ) > 1e-4 &&
                  Math.abs(2 * I.src.occ - J.src.occ) > 1e-4 && Math.abs(2 * J.src.occ - I.src.occ) > 1e-4) continue;
              // internal disorder contacts (alternative positions of the same site)
              if (J.src.occ < 0.999) {
                const dIJ0 = norm(sub(I.xyz, J.xyz)), dJJ = norm(mulMV(M, sub(q, J.frac)));
                if (dIJ0 < 1.8 && dJJ > 0.0001 && dJJ < 1.8) continue;
              }
              let intra = false, aru = code === '1555' ? '' : code + '.' + String(J.res).padStart(2, '0');
              if (resCodes[J.res] && resCodes[J.res].has(code)) {
                const K = findAtomAt(q);
                if (K) {
                  if (I.res === J.res) {
                    // exclude atoms connected by < 4 bonds (1-4 listed unless across a metal / (earth)alkali, or J is D/A)
                    const jDoac = !!DOAC[J.el];
                    let verdict = 'list';
                    outer:
                    for (const li of con[I.index]) {
                      const L = A[li];
                      if (li === K.index) { verdict = 'skip'; break; }
                      if (alkali(L)) continue;
                      for (const lk of con[K.index]) {
                        const LK = A[lk];
                        const kal = alkali(LK);
                        if (li === lk) { verdict = metal(L) ? 'list' : 'skip'; break outer; }
                        for (const llk of con[lk]) {
                          if (llk === li) { verdict = ((!kal && !metal(L)) || jDoac) ? 'list' : 'skip'; break outer; }
                        }
                      }
                    }
                    if (verdict === 'skip') continue;
                    intra = true;
                  }
                }
              }
              const Jp = { xyz: mulMV(M, q), frac: q, cartVar: imageCartVar(model, J, s), hasSu: J.hasSu, isH: J.isH };
              const g = fmtGeom(geomSu(model, [atomPt(I), Jp]));
              const sum = vI + J.src.vdw;
              const del = g.v - sum;
              void 0;
              const mark = del < 0 ? (del + tol < 0 ? '<<' : '<') : '';
              const angles = [];
              for (const k of con[I.index]) {
                const X = A[k];
                if (!X.unique) continue;
                const ga = geomSu(model, [atomPt(X), atomPt(I), Jp]);
                if (ga.v < 100) continue;
                angles.push({ X: X.label, ang: fmtGeom(ga).s });
              }
              // H-bond acceptor candidates (PLA070): H .. D/A or hydridic H within sum(vdW) - 0.12
              if (isH(I) && (J.doac || J.hydridic) && d <= sum + HB.haTol) I.hbCand.push({ J, p: Jp, aru, code });
              const cnt = {
                id: 'cnt' + contacts.length, I: I.label, J: J.label, aruI: '1555.' + String(rid).padStart(2, '0'), aru,
                d: g.v, d_s: g.s, mark, sumrad: Math.round(sum * 100) / 100, del: Math.round(del * 100) / 100, intra,
                fracI: I.frac.slice(), fracJ: q, angles
              };
              Object.defineProperty(cnt, '_jp', { value: Jp, enumerable: false });   // image point incl. variances (for D-H..A)
              contacts.push(cnt);
            }
          }
        }
      }
    }
    model.contacts = contacts;
    model.contactTol = tol;
  }
  /* ---------------- D-H..A for every H..A contact (like SHELXL HTAB) ----------------
   * Not a PLATON table: for each short contact H..A (H bonded to exactly one donor D) the geometry
   * D-H, H..A, D..A and D-H..A is calculated with s.u. (same propagation as above). */
  function donorAcceptorList(model) {
    const A = model.atoms;
    const con = A.map(() => []);
    model.bonds.forEach(b => { con[b.a].push(b.b); con[b.b].push(b.a); });
    const out = [];
    for (const c of model.contacts) {
      const H = model.atomByLabel[c.I];
      if (!H || !H.isH || !c._jp) continue;
      if (con[H.index].length !== 1) continue;
      const D = A[con[H.index][0]];
      if (D.el === 'B' || D.src.cls > 0) continue;              // hydridic B-H / metal-H are no donors (as in PLA089)
      const J = model.atomByLabel[c.J];
      if (!J || (J.isH && !J.hydridic)) continue;              // H..H only for hydridic (B-H) acceptors
      const gDH = fmtGeom(geomSu(model, [atomPt(D), atomPt(H)]));
      const rHA = geomSu(model, [atomPt(H), c._jp]);
      const gHA = fmtGeom(rHA);
      const gDA = fmtGeom(geomSu(model, [atomPt(D), c._jp]));
      const gAng = fmtGeom(geomSu(model, [atomPt(D), atomPt(H), c._jp]));
      const sum = H.src.vdw + J.src.vdw;
      out.push({
        id: 'dha' + out.length, D: D.label, H: H.label, A: J.label, aru: c.aru, intra: c.intra, resD: D.res,
        dh: gDH.v, dh_s: gDH.s, ha: gHA.v, ha_s: gHA.s, da: gDA.v, da_s: gDA.s, dha: gAng.v, dha_s: gAng.s,
        sumrad: Math.round(sum * 100) / 100, del: Math.round((gHA.v - sum) * 100) / 100,
        sumRaw: sum, sumDA: D.src.vdw + J.src.vdw, haRaw: rHA.v, hOcc: H.src.occ, dOcc: D.src.occ, aOcc: J.src.occ,
        donorEl: D.el, accEl: J.el, accDA: !!(J.doac || J.hydridic), fracJ: c.fracJ
      });
    }
    model.dha = out;
  }

  /* ---------------- hydrogen bonds (PLA089 / PLA090) ---------------- */
  const HB = { daTol: 0.50, haTol: -0.12, angMin: 100.0 };   // RGBL(44), RGBL(45), RGBL(46)
  function hydrogenBonds(model) {
    const A = model.atoms;
    const con = A.map(() => []);
    model.bonds.forEach(b => { con[b.a].push(b.b); con[b.b].push(b.a); });
    con.forEach(l => l.sort((x, y) => x - y));
    const rows = [];
    let classic = 0;
    for (const loop of [1, 2]) {
      for (const H of A) {
        if (!H.unique || !H.isH || H.hydridic) continue;
        if (H.src.occ < 0.5) continue;                                   // skip minor disorder form
        if (!con[H.index].length) continue;
        const D = A[con[H.index][0]];
        if (D.src.cls > 0 || D.el === 'B') continue;                     // metal hydrides, B-H
        const isC = D.el === 'C';
        if ((loop === 1 && isC) || (loop === 2 && !isC)) continue;
        if (!H.hbCand.length) continue;
        if (D.src.occ < 0.0501) continue;
        const gDH = fmtGeom(geomSu(model, [atomPt(D), atomPt(H)]));
        let first = null;
        for (const c of H.hbCand) {
          const M = c.J;
          if (M.src.occ < 0.0501) continue;
          if (M.el === 'Cu') continue;
          const gHA = fmtGeom(geomSu(model, [c.p, atomPt(H)]));
          if (!(gHA.v <= H.src.vdw + M.src.vdw + HB.haTol)) continue;
          const gAng = fmtGeom(geomSu(model, [atomPt(D), atomPt(H), c.p]));
          if (!(gAng.v >= HB.angMin)) continue;
          const gDA = fmtGeom(geomSu(model, [atomPt(D), c.p]));
          if (!(gDA.v <= D.src.vdw + M.src.vdw + HB.daTol)) continue;
          const inUnique = (model.residues[M.res].completion.concat(['1555'])).indexOf(c.code) >= 0;
          const intra = M.res === H.res && inUnique;
          if (!isC) classic++;
          const row = {
            id: 'hb' + rows.length, nr: rows.length + 1, typ: intra ? 'Intra' : '', resD: D.res,
            D: D.label, H: H.label, A: M.label, aru: (c.code === '1555' && M.res === H.res) ? '' : c.code + '.' + String(M.res).padStart(2, '0'),
            dh: gDH.v, dh_s: gDH.s, ha: gHA.v, ha_s: gHA.s, da: gDA.v, da_s: gDA.s, dha: gAng.v, dha_s: gAng.s, extra: ''
          };
          if (!first) first = { c, ang: geomSu(model, [atomPt(D), atomPt(H), c.p]) };
          else {
            // bifurcated: A'..H..A angle and sum of the three angles about H
            const gAA = geomSu(model, [first.c.p, atomPt(H), c.p]);
            if (gAA.v > 0.1) {
              const fAA = fmtGeom(gAA);
              const sum = first.ang.v + geomSu(model, [atomPt(D), atomPt(H), c.p]).v + gAA.v;
              row.dha_s += "'";
              row.extra = fAA.s + "' " + String(Math.round(sum));
            }
          }
          rows.push(row);
        }
      }
    }
    model.hbonds = rows;
    model.noClassicHB = classic === 0;
  }

  function imageCartVar(model, a, s) {
    const R = model.symops[s - 1].R, M = model.M, fv0 = a.fracVar;
    const fv = [0, 1, 2].map(i => R[i][0] ** 2 * fv0[0] + R[i][1] ** 2 * fv0[1] + R[i][2] ** 2 * fv0[2]);
    return [0, 1, 2].map(j => M[j][0] ** 2 * fv[0] + M[j][1] ** 2 * fv[1] + M[j][2] ** 2 * fv[2]);
  }

  /* Distance (2 atoms) or angle (3 atoms, centre in the middle) with s.u. as PLATON's PLA053;
     atoms are entries of model.atoms (positions as built). Used by the structure comparison. */
  function geomOf(model, atoms) {
    const g = geomSu(model, atoms.map(atomPt));
    const f = fmtGeom(g);
    return { v: g.v, su: !g.noEsd && g.sd > 0 ? g.sd : 0, s: f.s, hasH: g.hasH };
  }

  global.InterCalc = { fromCif, lsPlane, jacobi3, orderSymops, applyOp, aruCode, elInfo, bondMax, cmpAtoms, PAR, geomOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.InterCalc;
})(typeof window !== 'undefined' ? window : globalThis);
