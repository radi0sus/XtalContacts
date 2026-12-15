/* PLATON .lis parser – reads data from the LIS file (CALC ALL) only.
 * Classic script (no ES module) so that index.html also works via file://.
 * Global export: PlatonLis.parse(text) -> model
 */
(function (global) {
  'use strict';

  const LBL = "[<>*]?[A-Z][a-z]?\\d+[A-Za-z0-9'_]*";
  const NUM = "-?(?:\\d+/\\d+|\\d*\\.?\\d+)(?:\\(\\d+\\))?"; // also fractions like 1/2 (special positions)

  function num(s) {
    if (s === undefined || s === null) return NaN;
    s = String(s).replace(/\(.*?\)/g, '').replace(/'/g, '').trim();
    const fr = s.match(/^(-?)(\d+)\/(\d+)$/);
    if (fr) return (fr[1] ? -1 : 1) * parseInt(fr[2], 10) / parseInt(fr[3], 10);
    return parseFloat(s);
  }
  function stripLabel(l) { return l.replace(/^[<>*]+/, ''); }
  function numbersIn(s) {
    const m = s.match(/-?\d*\.\d+(?:\(\d+\))?/g);
    return m ? m : [];
  }

  /* ---------- Preprocessing: remove page headers ---------- */
  function cleanLines(text) {
    const raw = text.replace(/\r/g, '').split('\n');
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const l = raw[i];
      if (/PLATON-[A-Z0-9-]+\s+Page\s+\d+\s*$/.test(l)) {
        if (i + 1 < raw.length && /^=+\s*$/.test(raw[i + 1])) i++;
        continue;
      }
      out.push(l);
    }
    return out;
  }

  function findLine(lines, re, from) {
    for (let i = from || 0; i < lines.length; i++) if (re.test(lines[i])) return i;
    return -1;
  }

  /* Section from title up to the first stop line (exclusive) */
  function section(lines, startRe, stopRes, from) {
    const s = findLine(lines, startRe, from || 0);
    if (s < 0) return null;
    let e = lines.length;
    for (let i = s + 1; i < lines.length; i++) {
      if (stopRes.some(r => r.test(lines[i]))) { e = i; break; }
    }
    return { start: s, end: e, lines: lines.slice(s, e) };
  }

  /* ---------- Symmetry ---------- */
  function parseSymComp(s) {
    s = s.replace(/\s+/g, '').toUpperCase();
    const row = [0, 0, 0];
    let t = 0;
    const terms = s.match(/[+-]?[^+-]+/g) || [];
    for (let term of terms) {
      let sign = 1;
      if (term[0] === '-') { sign = -1; term = term.slice(1); }
      else if (term[0] === '+') term = term.slice(1);
      const m = term.match(/^([0-9./]*)\*?([XYZ])$/);
      if (m) {
        const c = m[1] === '' ? 1 : evalFrac(m[1]);
        row['XYZ'.indexOf(m[2])] += sign * c;
      } else {
        t += sign * evalFrac(term);
      }
    }
    return { row, t };
  }
  function evalFrac(s) {
    if (s.indexOf('/') >= 0) { const [a, b] = s.split('/'); return parseFloat(a) / parseFloat(b); }
    return parseFloat(s);
  }
  function parseSymop(str) {
    const comps = str.split(',');
    if (comps.length !== 3) return null;
    const R = [], t = [];
    for (const c of comps) { const p = parseSymComp(c); R.push(p.row); t.push(p.t); }
    return { R, t, text: str.replace(/\s+/g, '') };
  }

  function fracText(v) {
    const r = Math.round(v * 12);
    if (Math.abs(v * 12 - r) > 1e-6) return v.toFixed(3);
    const g = gcd(Math.abs(r), 12);
    const n = r / g, d = 12 / g;
    return d === 1 ? String(n) : n + '/' + d;
  }
  function gcd(a, b) { return b ? gcd(b, a % b) : (a || 1); }

  /* ARU-Code "2776.02" -> {s:2, k:2,l:7,m:6 (translation digits), res:2} */
  function parseARU(str) {
    if (!str) return null;
    str = str.trim();
    if (!str) return null;
    const m = str.match(/^(\d+)(\d)(\d)(\d)(?:\.(\d+))?$/);
    if (!m) return null;
    return {
      s: parseInt(m[1], 10),
      tr: [parseInt(m[2], 10) - 5, parseInt(m[3], 10) - 5, parseInt(m[4], 10) - 5],
      res: m[5] ? parseInt(m[5], 10) : null,
      op: m[1] + m[2] + m[3] + m[4]
    };
  }

  /* ---------- Main parser ---------- */
  function parse(text, fileName) {
    const L = cleanLines(text);
    const model = {
      fileName: fileName || '',
      name: '', spaceGroup: '', R: '', temp: '',
      cell: null, M: null, symops: [],
      elements: {}, atoms: [], atomByLabel: {}, residues: {},
      bonds: [], planes: [], cg: {},
      pipi: [], chpi: [], yxpi: [], contacts: [], hbonds: [],
      noClassicHB: false, warnings: []
    };

    /* Header */
    for (let i = 0; i < Math.min(L.length, 60); i++) {
      const m = L[i].match(/Run for:\s*(\S+)\s+(.*?)\s+R\s*=\s*(\S+)/);
      const v = L[i].match(/PLATON\s*\(\s*V-\s*(\d+)\s*\)/);
      if (v) model.platonVersion = 'V-' + v[1];
      if (m) { model.name = m[1]; model.spaceGroup = m[2].trim(); model.R = m[3]; break; }
    }
    const sgL = findLine(L, /Space Group\s+H-M:/);
    if (sgL >= 0) { const m = L[sgL].match(/H-M:\s+(\S+)/); if (m) model.spaceGroup = m[1]; }
    const tL = findLine(L, /Temp\s*=\s*\d+/);
    if (tL >= 0) { const m = L[tL].match(/Temp\s*=\s*(\S+)/); if (m) model.temp = m[1]; }

    /* Cell */
    const cell = {};
    for (let i = 0; i < Math.min(L.length, 80); i++) {
      const m = L[i].match(/^\s*([abc])\s*=\s*(\S+).*?(alpha|beta|gamma)\s*=\s*(\S+)/);
      if (m && cell[m[1]] === undefined) { cell[m[1]] = num(m[2]); cell[m[3]] = num(m[4]); cell[m[1] + '_s'] = m[2]; cell[m[3] + '_s'] = m[4]; }
      const v = L[i].match(/^\s*V\s*=\s*(\S+)\s+Cubic/);
      if (v) cell.V = v[1];
    }
    if (cell.a) model.cell = cell;

    /* Orthogonalization matrix */
    const oL = findLine(L, /Orthogonalization Matrices/);
    if (oL >= 0) {
      const M = [];
      for (let i = oL; i < oL + 15 && i < L.length; i++) {
        const m = L[i].match(/^\((XO|YO|ZO)\)\s*=?\s*\(\s*(\S+)\s+(\S+)\s+(\S+)\s*\)/);
        if (m) M.push([num(m[2]), num(m[3]), num(m[4])]);
      }
      if (M.length === 3) model.M = M;
    }
    if (!model.M && model.cell) model.M = matrixFromCell(model.cell);
    if (!model.M) { model.warnings.push('No orthogonalization matrix found.'); model.M = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; }

    /* Symmetry operations */
    const sL = findLine(L, /Symmetry Operation\(s\)/);
    if (sL >= 0) {
      for (let i = sL + 1; i < L.length; i++) {
        const l = L[i];
        if (!l.trim()) { if (model.symops.length) break; else continue; }
        const m = l.match(/^\s*(\d+)\s+(.+)$/);
        if (!m) break;
        const op = parseSymop(m[2]);
        if (!op) break;
        model.symops[parseInt(m[1], 10) - 1] = op;
      }
    }
    if (!model.symops.length) { model.symops = [parseSymop('x,y,z')]; model.warnings.push('No symmetry operations found – using x,y,z only.'); }

    /* Element data */
    const aT = findLine(L, /^Atom Types\s*:/);
    let types = [];
    if (aT >= 0) {
      types = L[aT].split(':')[1].trim().split(/\s+/);
      const grab = (re) => { const i = findLine(L, re, aT); return i >= 0 && i < aT + 12 ? L[i].split(':')[1].trim().split(/\s+/).map(Number) : null; };
      const cov = grab(/^Cov\.Rad/);
      types.forEach((t, i) => { model.elements[t] = { cov: cov ? cov[i] : null }; });
    }
    const cR = findLine(L, /^Contact Radii\s*:/);
    if (cR >= 0) {
      const t2 = L[cR].split(':')[1].trim().split(/\s+/);
      const v = (L[cR + 1] || '').replace(/\(Angstrom\)/, '').trim().split(/\s+/).map(Number);
      t2.forEach((t, i) => { (model.elements[t] = model.elements[t] || {}).vdw = v[i]; });
    }
    model.types = types;

    /* Atoms */
    const coord = section(L, /Coordinates of Unique Residue\(s\)/, [/Resd\s+Site\s+X\(cen\)/, /MOLSYM/, /^Atom\s+I\s+XI/]);
    if (coord) {
      let res = 1;
      const re = new RegExp('^\\s*([A-Za-z]{1,6})\\s+(' + LBL + ')\\s+(' + NUM + ')\\s+(' + NUM + ')\\s+(' + NUM + ')\\s+(' + NUM + ')\\s+(' + NUM + ')\\s+(' + NUM + ')\\s+(.*)$');
      for (const l of coord.lines) {
        const r = l.match(/Residue\s*=\s*(\d+)/);
        if (r) { res = parseInt(r[1], 10); continue; }
        const m = l.match(re);
        if (!m) continue;
        const raw = m[2];
        const label = stripLabel(raw);
        if (model.atomByLabel[label]) continue;
        const rest = m[9].trim().split(/\s+/);
        const a = {
          label, raw, res,
          dis: raw[0] === '>' ? '>' : raw[0] === '<' ? '<' : raw[0] === '*' ? '*' : '',
          el: elementOf(label, types),
          frac: [num(m[3]), num(m[4]), num(m[5])],
          xyz: [num(m[6]), num(m[7]), num(m[8])],
          fracText: [m[3], m[4], m[5]],
          flags: m[1],
          sof: rest.length >= 3 ? rest[rest.length - 3] : '1',
          type: rest.length >= 5 ? rest[rest.length - 1] : ''
        };
        a.index = model.atoms.length;
        model.atoms.push(a);
        model.atomByLabel[label] = a;
        (model.residues[res] = model.residues[res] || { id: res, atoms: [] }).atoms.push(a);
      }
    }
    if (!model.atoms.length) model.warnings.push('No atomic coordinates found.');
    for (const id in model.residues) model.residues[id].formula = formula(model.residues[id].atoms);

    /* Bonds from the "Bond Lengths" tables */
    const bondRe = new RegExp('(' + LBL + ')\\s+[-<>]\\s+(' + LBL + ')\\s+(\\d+\\.\\d+(?:\\(\\d+\\))?)', 'g');
    const seen = new Set();
    let i0 = 0;
    while (true) {
      const b = findLine(L, /^Bond Lengths \(Angstrom\)/, i0);
      if (b < 0) break;
      let i = b + 1;
      for (; i < L.length; i++) {
        const l = L[i];
        if (/^Bond\/Valence Angles|^Torsion|^Analysis|Residue\s*=/.test(l)) break;
        let m;
        bondRe.lastIndex = 0;
        while ((m = bondRe.exec(l))) {
          const a = model.atomByLabel[stripLabel(m[1])], c = model.atomByLabel[stripLabel(m[2])];
          if (!a || !c) continue;
          const key = a.index < c.index ? a.index + '-' + c.index : c.index + '-' + a.index;
          if (seen.has(key)) continue;
          seen.add(key);
          model.bonds.push({ a: a.index, b: c.index, d: m[3] });
        }
      }
      i0 = i;
    }
    // PLATON completes molecules on special positions with symmetry copies (N1_a, C5_a, ...),
    // but the bond table lists e.g. C1-H1A only for the original atoms: copy those bonds.
    const sufAtoms = model.atoms.filter(a => /_[A-Za-z0-9]+$/.test(a.label));
    if (sufAtoms.length) {
      const sufs = [...new Set(sufAtoms.map(a => a.label.match(/(_[A-Za-z0-9]+)$/)[1]))];
      const base = model.bonds.slice();
      for (const suf of sufs) {
        for (const b of base) {
          const la = model.atoms[b.a].label, lb = model.atoms[b.b].label;
          if (/_[A-Za-z0-9]+$/.test(la) || /_[A-Za-z0-9]+$/.test(lb)) continue;
          const a = model.atomByLabel[la + suf], c = model.atomByLabel[lb + suf];
          if (!a || !c) continue;
          const key = a.index < c.index ? a.index + '-' + c.index : c.index + '-' + a.index;
          if (seen.has(key)) continue;
          seen.add(key);
          model.bonds.push({ a: a.index, b: c.index, d: b.d, copied: true });
        }
      }
    }
    if (!model.bonds.length && model.atoms.length) {
      model.warnings.push('No bond table found – bonds derived from the covalent radii in the LIS.');
      guessBonds(model);
    }

    /* Planes / rings */
    const pl = section(L, /Automatic Search for Rings/, [/Ring Puckering Analysis/, /Analysis of Short Ring-Interactions/, /PLATON-INTER/]);
    if (pl) {
      let cur = null;
      for (const l of pl.lines) {
        const h = l.match(/^Nr\s+(\d+)\s+P\s+Q/);
        if (h) { cur = { nr: parseInt(h[1], 10), kind: '', atoms: [], plane: null }; model.planes.push(cur); continue; }
        if (!cur) continue;
        if (/^\s*-{20,}/.test(l)) continue;
        if (/^\s*\d+\s*,\s*\d+\s*=/.test(l) || /4M =/.test(l)) { cur = null; continue; }
        const k = l.match(/^(Ring|Plan|Resd|Lspl)\s+(.*)$/);
        if (k) {
          cur.kind = k[1];
          const nums = k[2].split('#')[0].trim().split(/\s+/).slice(0, 4).map(num);
          if (nums.length === 4 && nums.every(isFinite)) cur.plane = nums;
        }
        const re = new RegExp('#(' + LBL + ')', 'g');
        let m;
        while ((m = re.exec(l))) {
          const lab = stripLabel(m[1]);
          if (cur.atoms.indexOf(lab) < 0) cur.atoms.push(lab);
        }
      }
    }

    /* Cg coordinates */
    for (let i = 0; i < L.length; i++) {
      const m = L[i].match(/^Centroid\s+Cg(\d+)\s*:\s*x\s*,y\s*,z\s+(\S+)\s+(\S+)\s+(\S+)/);
      if (m) {
        const n = parseInt(m[1], 10);
        const o = (L[i + 1] || '').match(/XO,YO,ZO\s+(\S+)\s+(\S+)\s+(\S+)/);
        model.cg[n] = { n, frac: [num(m[2]), num(m[3]), num(m[4])], xyz: o ? [num(o[1]), num(o[2]), num(o[3])] : null, src: 'Centroid' };
      }
      const t = L[i].match(/^Cg(\d+)\s+(\S+\(\d+\))\s+(\S+\(\d+\))\s+(\S+\(\d+\))\s+(\S+\(\d+\))\s+(\S+\(\d+\))\s+(\S+\(\d+\))\s*$/);
      if (t) {
        const n = parseInt(t[1], 10);
        model.cg[n] = { n, frac: [num(t[2]), num(t[3]), num(t[4])], xyz: [num(t[5]), num(t[6]), num(t[7])], src: 'Cg table' };
      }
    }
    // Put ring atoms in connectivity order (PLATON lists plane atoms in arbitrary order)
    for (const p of model.planes) if (p.kind === 'Ring') p.atoms = orderRing(model, p.atoms);

    // Rings without a Cg entry: centroid from the ring atoms (LIS coordinates)
    for (const p of model.planes) {
      if (p.kind !== 'Ring') continue;
      const ats = p.atoms.map(l => model.atomByLabel[l]).filter(Boolean);
      if (!ats.length) continue;
      p.res = ats[0].res;
      if (!model.cg[p.nr]) {
        const f = [0, 0, 0];
        ats.forEach(a => { for (let k = 0; k < 3; k++) f[k] += a.frac[k] / ats.length; });
        model.cg[p.nr] = { n: p.nr, frac: f, xyz: null, src: 'mean of ring atoms' };
      }
    }
    for (const n in model.cg) {
      const c = model.cg[n];
      if (!c.xyz) c.xyz = mulMV(model.M, c.frac);
      const p = model.planes.find(q => q.nr === c.n);
      c.ring = p || null;
      c.res = p ? p.res : null;
    }

    /* π···π */
    const pp = section(L, /Analysis of Short Ring-Interactions/, [/Analysis of X-H\.\.\.Cg/, /Analysis of Y-X\.\.\.Cg/, /Analysis of Short Intra/, /The Cg\(I\) refer/]);
    if (pp) {
      model.pipiCriteria = pp.lines[0].trim();
      const re = /^\s*Cg(\d+)\s+\[\s*(\d+)\]\s*->\s*Cg(\d+)\s+\[\s*([\d.]+)\]\s*(.*)$/;
      for (const l of pp.lines) {
        const m = l.match(re);
        if (!m) continue;
        const v = numbersIn(m[5]);
        if (v.length < 10) continue;
        model.pipi.push({
          id: 'pipi' + model.pipi.length,
          cgI: parseInt(m[1], 10), resI: parseInt(m[2], 10), cgJ: parseInt(m[3], 10), aru: m[4],
          cgcg: num(v[0]), cgcg_s: v[0],
          planeJ: [num(v[1]), num(v[2]), num(v[3]), num(v[4])],
          alpha: num(v[5]), alpha_s: v[5], beta: num(v[6]), gamma: num(v[7]),
          perpI: num(v[8]), perpI_s: v[8], perpJ: num(v[9]), perpJ_s: v[9],
          slip: v[10] !== undefined ? num(v[10]) : null
        });
      }
    }

    /* X-H···π */
    const xh = section(L, /Analysis of X-H\.\.\.Cg/, [/Analysis of Y-X\.\.\.Cg/, /^Cg\(I\)\s+x/, /The Cg\(I\) refer/, /Analysis of Short Intra/]);
    if (xh) {
      model.chpiCriteria = xh.lines[0].trim();
      const re = new RegExp('^\\s*(' + LBL + ')\\s*-\\s*(' + LBL + ')\\s+\\[\\s*(\\d+)\\]\\s*->\\s*Cg(\\d+)\\s+\\[\\s*([\\d.]+)\\]\\s*(.*)$');
      for (const l of xh.lines) {
        const m = l.match(re);
        if (!m) continue;
        const v = numbersIn(m[6]).concat((m[6].match(/\s(\d+)\s*$/) || []).slice(1));
        const all = m[6].trim().split(/\s+/);
        // H..Cg, P,Q,R,S (possibly run together), H-Perp, Gamma, X-H..Cg, X..Cg, X-H,Pi
        const head = numbersIn(m[6]);
        const tail = all.slice(-3);
        model.chpi.push({
          id: 'chpi' + model.chpi.length,
          X: stripLabel(m[1]), H: stripLabel(m[2]), resI: parseInt(m[3], 10), cgJ: parseInt(m[4], 10), aru: m[5],
          hcg: num(head[0]), hcg_s: head[0], planeJ: [num(head[1]), num(head[2]), num(head[3]), num(head[4])],
          hperp: num(head[5]), gamma: num(head[6]),
          angle: num(tail[0]), xcg: num(tail[1]), xcg_s: tail[1], xhpi: num(tail[2])
        });
        void v;
      }
    }

    /* Y-X···π */
    const yx = section(L, /Analysis of Y-X\.\.\.Cg/, [/The Cg\(I\) refer/, /^Cg\(I\)\s+x/, /Analysis of Short Intra/]);
    if (yx) {
      model.yxpiCriteria = yx.lines[0].trim();
      const re = new RegExp('^\\s*(' + LBL + ')\\s*-\\s*(' + LBL + ')\\s+\\[\\s*(\\d+)\\]\\s*->\\s*Cg(\\d+)\\s+\\[\\s*([\\d.]+)\\]\\s*(.*)$');
      for (const l of yx.lines) {
        const m = l.match(re);
        if (!m) continue;
        const v = numbersIn(m[6]);
        if (v.length < 10) continue;
        model.yxpi.push({
          id: 'yxpi' + model.yxpi.length,
          Y: stripLabel(m[1]), X: stripLabel(m[2]), resI: parseInt(m[3], 10), cgJ: parseInt(m[4], 10), aru: m[5],
          xcg: num(v[0]), xcg_s: v[0], planeJ: [num(v[1]), num(v[2]), num(v[3]), num(v[4])],
          xperp: num(v[5]), gamma: num(v[6]), angle: num(v[7]), angle_s: v[7], ycg: num(v[8]), ycg_s: v[8], yxpi: num(v[9])
        });
      }
    }

    /* Short contacts */
    const sc = section(L, /Analysis of Short Intra- and Inter-molecular Contacts/, [/Analysis of Potential Hydrogen Bonds/, /Analysis of the Coordination Geometry/]);
    if (sc) {
      const h = sc.lines[0].match(/Tolr\s*=\s*(\S+)/);
      model.contactTol = h ? num(h[1]) : null;
      model.contactCriteria = sc.lines[0].trim();
      let aruI = '1555.01';
      let inSummary = false;
      const rowRe = new RegExp('^\\s*(' + LBL + ')\\s+\\.\\.\\.\\.\\s+(' + LBL + ')\\s+\\[\\s*([\\d.]*)\\s*\\]\\s+(.*)$');
      const C = '(-?\\d+(?:\\.\\d+)?)', SEP = '(?:\\s+|(?=-))';   // PLATON glues negative numbers: 0.2002-0.0233
      const restRe = new RegExp('^(\\d+\\.\\d+)(?:\\(\\d+\\))?\\s*(<<|<)?\\s+(\\d+\\.\\d+)' + SEP + '(-?\\d+\\.\\d+)\\s+(Intra\\s+)?' + C + SEP + C + SEP + C + SEP + C + SEP + C + SEP + C + '\\s*(?:(' + LBL + ')\\s+(\\d+\\.?\\d*(?:\\(\\d+\\))?))?\\s*$');
      const contRe = new RegExp('^\\s{40,}(' + LBL + ')\\s+(\\d+\\.?\\d*(?:\\(\\d+\\))?)\\s*$');
      let last = null;
      for (const l of sc.lines) {
        const a = l.match(/ARU\s*=\s*([\d.]+)/);
        if (a) { aruI = a[1]; inSummary = false; last = null; continue; }
        if (/^Summary of Shortest/.test(l)) { inSummary = true; continue; }
        if (inSummary) continue;
        const m = l.match(rowRe);
        if (m) {
          const r = m[4].match(restRe);
          if (!r) { last = null; continue; }
          const dStr = m[4].match(/^(\S+?)(?=<|\s)/);
          last = {
            id: 'cnt' + model.contacts.length,
            I: stripLabel(m[1]), J: stripLabel(m[2]), aruI, aru: m[3] || '',
            d: num(r[1]), d_s: dStr ? dStr[1] : r[1], mark: r[2] || '', sumrad: num(r[3]), del: num(r[4]),
            intra: !!r[5],
            fracI: [num(r[6]), num(r[7]), num(r[8])], fracJ: [num(r[9]), num(r[10]), num(r[11])],
            angles: r[12] ? [{ X: stripLabel(r[12]), ang: r[13] }] : []
          };
          model.contacts.push(last);
          continue;
        }
        const c = l.match(contRe);
        if (c && last) last.angles.push({ X: stripLabel(c[1]), ang: c[2] });
      }
    }

    /* Hydrogen bonds */
    const hb = section(L, /Analysis of Potential Hydrogen Bonds/, [/^Translation of ARU-Code/, /^H-Bond classification/, /Analysis of the Coordination Geometry/]);
    if (hb) {
      model.hbCriteria = hb.lines[0].trim();
      const re = new RegExp('^\\s*(\\d+)\\s+(\\S*?)\\s*(\\d+)\\s+(' + LBL + ')\\s+--\\s*(' + LBL + ')\\s+\\.\\.\\s*(' + LBL + ')\\s+\\[\\s*([\\d.]*)\\s*\\]\\s+(.*)$');
      for (const l of hb.lines) {
        if (/No Classic Hydrogen Bonds/i.test(l)) model.noClassicHB = true;
        const m = l.match(re);
        if (!m) continue;
        const v = m[8].trim().split(/\s+/);
        model.hbonds.push({
          id: 'hb' + model.hbonds.length,
          nr: parseInt(m[1], 10), typ: m[2] || '', resD: parseInt(m[3], 10),
          D: stripLabel(m[4]), H: stripLabel(m[5]), A: stripLabel(m[6]), aru: m[7] || '',
          dh: num(v[0]), dh_s: v[0], ha: num(v[1]), ha_s: v[1], da: num(v[2]), da_s: v[2], dha: num(v[3]), dha_s: v[3],
          extra: v.slice(4).join(' ')
        });
      }
    }

    return model;
  }

  /* ---------- Helpers ---------- */
  const PT = ['He', 'Li', 'Be', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'Cl', 'Ar', 'Ca', 'Sc', 'Ti', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu', 'Hf', 'Ta', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Th', 'Pa', 'Np', 'Pu'];
  function elementOf(label, types) {
    const m = label.match(/^([A-Z])([a-z]?)/);
    if (!m) return 'X';
    const two = m[1] + m[2], one = m[1];
    if (m[2] && types && types.indexOf(two) >= 0) return two;
    if (types && types.indexOf(one) >= 0) return one;
    if (m[2] && PT.indexOf(two) >= 0) return two;
    return one;
  }
  function formula(atoms) {
    const c = {};
    atoms.forEach(a => { c[a.el] = (c[a.el] || 0) + 1; });
    const keys = Object.keys(c).sort((a, b) => {
      const o = x => x === 'C' ? 0 : x === 'H' ? 1 : 2;
      return o(a) - o(b) || a.localeCompare(b);
    });
    return keys.map(k => k + (c[k] > 1 ? c[k] : '')).join(' ');
  }
  function matrixFromCell(c) {
    const r = Math.PI / 180;
    const ca = Math.cos(c.alpha * r), cb = Math.cos(c.beta * r), cg = Math.cos(c.gamma * r), sg = Math.sin(c.gamma * r);
    const V = c.a * c.b * c.c * Math.sqrt(1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg);
    return [[c.a, c.b * cg, c.c * cb], [0, c.b * sg, c.c * (ca - cb * cg) / sg], [0, 0, V / (c.a * c.b * sg)]];
  }
  function mulMV(M, v) {
    return [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]];
  }
  /* Order ring atoms around the ring: walk along LIS bonds, fall back to angular sort in the mean plane */
  function orderRing(model, labels) {
    const ats = labels.map(l => model.atomByLabel[l]).filter(Boolean);
    if (ats.length < 4) return labels;
    const idx = new Set(ats.map(a => a.index));
    const nb = {};
    model.bonds.forEach(b => {
      if (idx.has(b.a) && idx.has(b.b)) { (nb[b.a] = nb[b.a] || []).push(b.b); (nb[b.b] = nb[b.b] || []).push(b.a); }
    });
    const path = [ats[0].index];
    while (path.length < ats.length) {
      const next = (nb[path[path.length - 1]] || []).find(i => path.indexOf(i) < 0);
      if (next === undefined) break;
      path.push(next);
    }
    const closed = path.length === ats.length && (nb[path[path.length - 1]] || []).indexOf(path[0]) >= 0;
    if (closed) return path.map(i => model.atoms[i].label);
    // Fallback: angular order around the centroid
    const c = [0, 0, 0];
    ats.forEach(a => { for (let k = 0; k < 3; k++) c[k] += a.xyz[k] / ats.length; });
    const v = ats.map(a => [a.xyz[0] - c[0], a.xyz[1] - c[1], a.xyz[2] - c[2]]);
    const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let n = [0, 0, 0];
    for (let i = 0; i < v.length; i++) { const x = cr(v[i], v[(i + 1) % v.length]); n = [n[0] + x[0], n[1] + x[1], n[2] + x[2]]; }
    const u = v[0], w = cr(n, u);
    const ang = v.map(p => Math.atan2(p[0] * w[0] + p[1] * w[1] + p[2] * w[2], p[0] * u[0] + p[1] * u[1] + p[2] * u[2]));
    return ats.map((a, i) => [a.label, ang[i]]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
  }

  function guessBonds(model) {
    const A = model.atoms;
    for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      if (A[i].res !== A[j].res) continue;
      if (A[i].dis && A[j].dis && A[i].dis !== A[j].dis) continue;
      const ri = (model.elements[A[i].el] || {}).cov || 0.77, rj = (model.elements[A[j].el] || {}).cov || 0.77;
      const d = Math.hypot(A[i].xyz[0] - A[j].xyz[0], A[i].xyz[1] - A[j].xyz[1], A[i].xyz[2] - A[j].xyz[2]);
      if (d > 0.1 && d < ri + rj + 0.4) model.bonds.push({ a: i, b: j, d: d.toFixed(3) });
    }
  }

  /* Apply symmetry: ARU code to fractional coordinates */
  function applyARU(model, frac, aru) {
    const a = typeof aru === 'string' ? parseARU(aru) : aru;
    if (!a) return frac.slice();
    const op = model.symops[a.s - 1];
    if (!op) return frac.slice();
    const out = [0, 0, 0];
    for (let i = 0; i < 3; i++) out[i] = op.R[i][0] * frac[0] + op.R[i][1] * frac[1] + op.R[i][2] * frac[2] + op.t[i] + a.tr[i];
    return out;
  }
  function aruText(model, aru) {
    const a = typeof aru === 'string' ? parseARU(aru) : aru;
    if (!a) return 'x, y, z';
    const op = model.symops[a.s - 1];
    if (!op) return '?';
    const ax = ['x', 'y', 'z'];
    const parts = [];
    for (let i = 0; i < 3; i++) {
      const t = op.t[i] + a.tr[i];
      let s = '';
      if (Math.abs(t) > 1e-6) s += fracText(t);
      for (let j = 0; j < 3; j++) {
        const c = op.R[i][j];
        if (Math.abs(c) < 1e-6) continue;
        const cs = Math.abs(Math.abs(c) - 1) < 1e-6 ? '' : fracText(Math.abs(c));
        s += (c < 0 ? '-' : (s ? '+' : '')) + cs + ax[j];
      }
      parts.push(s || '0');
    }
    return parts.join(', ');
  }
  function isIdentity(aru) {
    const a = typeof aru === 'string' ? parseARU(aru) : aru;
    return !a || (a.s === 1 && a.tr[0] === 0 && a.tr[1] === 0 && a.tr[2] === 0);
  }


  /* ---------- Space group symbol in ITA style ----------
   * Letters italic, digits upright, rotoinversions with an overbar, screw axes with a subscript
   * (P2₁/c, P1̄, P4₂/mnm, Fd3̄m). The symbol is split at spaces when it has them ('P 21 21 21',
   * as in most CIFs). Without spaces ('P212121', PLATON listings) every possible split is tried
   * and the first one that is a valid Hermann–Mauguin symbol wins, so that P432, P422, P3121,
   * P31m or P4212 are read correctly. Returns HTML. */
  function sgSymbols(body, allowScrew) {
    const out = [];
    const rec = (i, acc) => {
      if (i >= body.length) { out.push(acc); return; }
      const ch = body[i];
      const withSlash = (sym, j) => {
        // an optional '/x' belongs to the symbol before it (2/m, 4₁/a, 6₃/m)
        if (body[j] === '/' && j + 1 < body.length) rec(j + 2, acc.concat([Object.assign({}, sym, { slash: body[j + 1] })]));
        else rec(j, acc.concat([sym]));
      };
      if (/[A-Za-z]/.test(ch)) { withSlash({ letter: ch }, i + 1); return; }
      if (ch === '-' && /\d/.test(body[i + 1] || '')) { withSlash({ d: body[i + 1], bar: true }, i + 2); return; }
      if (/\d/.test(ch)) {
        const d = +ch, e = +(body[i + 1] || 'x');
        if (allowScrew && '2346'.indexOf(ch) >= 0 && e >= 1 && e < d) withSlash({ d: ch, sub: String(e) }, i + 2);
        withSlash({ d: ch }, i + 1);
        return;
      }
      rec(i + 1, acc);   // unknown character: skip
    };
    rec(0, []);
    return out;
  }
  function sgValid(lat, S) {
    const n = S.length;
    if (!n) return false;
    const plain = (s, d) => s.d === d && !s.sub && !s.bar && !s.slash;
    const ones = S.filter(s => plain(s, '1')).length;
    const f = S[0];
    const third = f.d === '3' && !f.slash;                 // 3, 3₁, 3₂, 3̄
    const tetHex = (f.d === '4' || f.d === '6');
    if (n === 1) return true;
    if (n === 2) return lat === 'R' || (S[1].d === '3' && !S[1].sub);   // R32, R3m … or cubic short (P2₁3, Pm3̄)
    if (n !== 3) return false;
    if (S[1].d === '3' && !S[1].sub) return ones === 0;     // cubic: P432, Fd3̄m, P4₃32
    if (third) return ones === 1 && !plain(f, '1');         // trigonal: P3₁21, P31m, P3̄1c
    if (tetHex) return ones === 0;                           // P4₂2₁2, P6₃/mmc
    return ones === 0 || (ones === 2 && plain(S[0], '1') && plain(S[2], '1'));   // orthorhombic, or monoclinic full P12₁/c1
  }
  function sgSymHTML(s) {
    const it = t => '<i>' + t + '</i>';
    let h = s.letter ? it(s.letter) : s.bar ? '<span style="text-decoration:overline">' + s.d + '</span>' : s.d + (s.sub ? '<sub>' + s.sub + '</sub>' : '');
    if (s.slash) h += '/' + (/\d/.test(s.slash) ? s.slash : it(s.slash));
    return h;
  }
  function sgHTML(name) {
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    name = String(name || '').trim().replace(/^['"]|['"]$/g, '');
    if (!name) return '';
    // keep a setting/origin suffix ('R -3 :H', 'P 4/n :2', 'P21/c (No. 14)') upright
    let suffix = '';
    const m = name.match(/^(.*?)(\s*[:(].*)$/);
    if (m) { name = m[1].trim(); suffix = m[2]; }
    const lat = name[0].toUpperCase();
    if ('PABCFIRH'.indexOf(lat) < 0) return esc(name + suffix);
    const rest = name.slice(1).trim();
    let S = null;
    if (/\s/.test(rest)) {
      // spaced: each token is one symbol; a two-digit token is a screw axis (21, 41, 63)
      S = [];
      for (const tok of rest.split(/\s+/)) {
        const t = tok.match(/^(-?)(\d)(\d?)(?:\/(\w))?$|^([A-Za-z])(?:\/(\w))?$/);
        if (!t) { S = null; break; }
        S.push(t[5] ? { letter: t[5], slash: t[6] } : { d: t[2], bar: !!t[1], sub: t[3] || '', slash: t[4] });
      }
    }
    if (!S) {
      const cand = sgSymbols(rest.replace(/\s+/g, ''), lat !== 'R');
      S = cand.find(c => sgValid(lat, c)) || cand[cand.length - 1] || [];
    }
    return '<i>' + lat + '</i>' + S.map(sgSymHTML).join('') + esc(suffix);
  }

  global.PlatonLis = { parse, parseARU, applyARU, aruText, isIdentity, mulMV, cleanLines, sgHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.PlatonLis;
})(typeof window !== 'undefined' ? window : globalThis);
