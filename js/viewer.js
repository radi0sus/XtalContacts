/* Simple 3D molecule viewer on Canvas 2D (orthographic, painter's algorithm).
 * Global: MolViewer
 */
(function (global) {
  'use strict';

  const ELCOL = {
    H: '#e8e8e8', C: '#5a5f66', N: '#3b6fe0', O: '#e0362c', S: '#e6c22b', P: '#ef8a1f', F: '#8fdc5a', Cl: '#2fb54a', Br: '#9b3b23', I: '#7b3fa0',
    B: '#f0a58f', Si: '#c9a87a', Se: '#e88f1a', Fe: '#e2681f', Co: '#d27aa0', Ni: '#4fb35a', Cu: '#c8803a', Zn: '#7d80b0', Mn: '#9c7ac7', Cr: '#8a99c7',
    Ru: '#2a8f8f', Rh: '#2a7c9a', Pd: '#0f6f84', Pt: '#c9c9d9', Au: '#f2c230', Ag: '#bfbfbf', Hg: '#b8b8d0', Li: '#cc80ff', Na: '#ab5cf2', K: '#8f40d4',
    Mg: '#8aff00', Ca: '#3dff00', Al: '#bfa6a6', Ti: '#bfc2c7', V: '#a6a6ab', Ga: '#c28f8f', Ge: '#668f8f', As: '#bd80e3', Sn: '#668080', Sb: '#9e63b5', Te: '#d47a00'
  };
  const ELRAD = { H: 0.25 }; // default ball-and-stick radius override (Å)

  // Default per-element display settings, editable through the atom style panel (opts.look)
  function defaultLook() {
    return {
      colors: {},                               // element -> '#rrggbb' (overrides ELCOL)
      radii: { ballstick: {}, spacefill: {} },  // style -> element -> radius in Å (overrides the defaults)
      scale: { ballstick: 1, spacefill: 1 },    // global radius factor per style (non-destructive)
      bond: { ballstick: 0.11, stick: 0.16 },   // stick radius in Å
      bondColor: 'element',                     // 'element' (split half bonds) | 'uniform'
      bondUniform: '#8a9099',
      labelPx: 12,                              // label font size in screen pixels
      fade: 0.65,                               // depth fade of rear atoms (0 = off, max. 0.9)
      palette: 'default'                        // element colour scheme: preset key or 'custom'
    };
  }
  /* Default display radius (Å) of an element for a style; cov/vdw from the model's element table */
  function defaultRadius(style, el, cov, vdw) {
    if (style === 'spacefill') return vdw || 1.5;
    if (style === 'ballstick') return ELRAD[el] !== undefined ? ELRAD[el] : Math.min(0.45, 0.2 + (cov || 0.7) * 0.25);
    return 0;
  }

  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mix(c, b, t) { return [c[0] + (b[0] - c[0]) * t, c[1] + (b[1] - c[1]) * t, c[2] + (b[2] - c[2]) * t]; }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function rgb(c, a) { return a === undefined || a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }
  function shade(c, f) { return f < 0 ? mix(c, [0, 0, 0], -f) : mix(c, [255, 255, 255], f); }

  function matMul(A, B) {
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] = A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j];
    return C;
  }
  function rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [[1, 0, 0], [0, c, -s], [0, s, c]]; }
  function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; }
  function rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; }
  function orthonormalize(R) {
    const n = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const x = n(R[0]);
    let y = R[1];
    const d = x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    y = n([y[0] - d * x[0], y[1] - d * x[1], y[2] - d * x[2]]);
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return [x, y, z];
  }

  class MolViewer {
    constructor(canvas, opts) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = Object.assign({ style: 'ballstick', fog: true, labels: 'none', bg: '#ffffff', fg: '#222' }, opts || {});
      this.opts.look = MolViewer.normalizeLook(this.opts.look);
      this.R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      this.center = [0, 0, 0];
      this.scale = 25;
      this.pan = [0, 0];
      this.scene = { atoms: [], bonds: [], dashes: [], rings: [], markers: [], lines: [], legend: [] };
      this.hover = null;
      this.onHover = null;
      this.onPick = null;
      this._anim = null;
      this._pointers = new Map();
      this._bind();
      this._resize();
      if (global.ResizeObserver) new ResizeObserver(() => this._resize()).observe(canvas.parentElement || canvas);
    }

    setScene(scene) { this.scene = Object.assign({ atoms: [], bonds: [], dashes: [], rings: [], markers: [], lines: [], legend: [] }, scene); this.draw(); }

    _resize() {
      const r = this.cv.getBoundingClientRect();
      const dpr = global.devicePixelRatio || 1;
      this.w = Math.max(10, r.width); this.h = Math.max(10, r.height);
      this.cv.width = Math.round(this.w * dpr); this.cv.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this._render();   // at once: resizing clears the canvas
    }

    project(p) {
      const R = this.R, c = this.center;
      const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
      const X = R[0][0] * x + R[0][1] * y + R[0][2] * z;
      const Y = R[1][0] * x + R[1][1] * y + R[1][2] * z;
      const Z = R[2][0] * x + R[2][1] * y + R[2][2] * z;
      return [this.w / 2 + this.pan[0] + X * this.scale, this.h / 2 + this.pan[1] - Y * this.scale, Z];
    }

    /* Fit view to a point cloud */
    fit(points, animate, minRadius) {
      if (!points || !points.length) return;
      const c = [0, 0, 0];
      points.forEach(p => { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; });
      c[0] /= points.length; c[1] /= points.length; c[2] /= points.length;
      let r = minRadius || 3;
      points.forEach(p => { r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])); });
      const s = Math.min(this.w, this.h) / (2 * (r + 1.5));
      if (animate) this.animateTo(c, s, [0, 0]);
      else { this.center = c; this.scale = s; this.pan = [0, 0]; this.draw(); }
    }

    animateTo(center, scale, pan) {
      const c0 = this.center.slice(), s0 = this.scale, p0 = this.pan.slice();
      const t0 = performance.now(), dur = 350;
      cancelAnimationFrame(this._anim);
      const step = (t) => {
        let k = Math.min(1, (t - t0) / dur);
        k = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        this.center = [0, 1, 2].map(i => c0[i] + (center[i] - c0[i]) * k);
        this.scale = s0 + (scale - s0) * k;
        this.pan = [p0[0] + (pan[0] - p0[0]) * k, p0[1] + (pan[1] - p0[1]) * k];
        this._render();   // already inside an animation frame
        if (k < 1) this._anim = requestAnimationFrame(step);
      };
      this._anim = requestAnimationFrame(step);
    }

    /* View direction: dir (orthogonal) points away from the viewer, up points up */
    lookAlong(dir, up) {
      const n = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const z = n([-dir[0], -dir[1], -dir[2]]);
      let u = up || [0, 1, 0];
      if (Math.abs(u[0] * z[0] + u[1] * z[1] + u[2] * z[2]) > 0.98) u = [1, 0, 0];
      const x = n([u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]]);
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      this.R = [x, y, z];
      this.draw();
    }

    rotate(ax, ay, az) {
      let R = this.R;
      if (ax) R = matMul(rotX(ax), R);
      if (ay) R = matMul(rotY(ay), R);
      if (az) R = matMul(rotZ(az), R);
      this.R = orthonormalize(R);
      this.draw();
    }

    /* Element colour: user override, else the built-in table */
    elColor(el) { const c = this.opts.look.colors[el]; return c || ELCOL[el] || '#c0c0c0'; }

    /* Stick (bond) radius in Å for the current style; 0 = wireframe line, -1 = no bonds */
    bondRadius() {
      const st = this.opts.style, L = this.opts.look;
      return st === 'wire' ? 0 : st === 'spacefill' ? -1 : st === 'stick' ? L.bond.stick : L.bond.ballstick;
    }

    atomRadius(a) {
      const st = this.opts.style, L = this.opts.look;
      if (st === 'wire') return 0;
      if (st === 'stick') return L.bond.stick * (a.rScale || 1);
      const set = L.radii[st] || {};
      const r = set[a.el] !== undefined ? set[a.el] : defaultRadius(st, a.el, a.cov, a.vdw);
      return r * (L.scale[st] || 1) * (a.rScale || 1);   // rScale: thinner drawing (comparison overlay)
    }

    /* Request a redraw: several requests within one screen frame (pointer, wheel, linked view)
       lead to one drawing. renderImage() and resizing draw at once. */
    draw() {
      if (this._raf) return;
      const raf = global.requestAnimationFrame;
      if (!raf) { this._render(); return; }
      this._raf = raf(() => { this._raf = 0; this._render(); });
    }
    drawNow() { if (this._raf) { global.cancelAnimationFrame(this._raf); this._raf = 0; } this._render(); }

    _render() {
      const ctx = this.ctx;
      if (!ctx || !this.w) return;
      const sc = this.scene, o = this.opts;
      const bg = hexToRgb(o.bg);
      ctx.save();
      if (o.transparent) ctx.clearRect(0, 0, this.w, this.h);
      else { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, this.w, this.h); }

      const P = sc.atoms.map(a => this.project(a.p));
      let zmin = Infinity, zmax = -Infinity;
      P.forEach(p => { if (p[2] < zmin) zmin = p[2]; if (p[2] > zmax) zmax = p[2]; });
      const zr = (zmax - zmin) || 1;
      const gcache = new Map();   // stick gradients of this frame
      const k0 = ctx.getTransform ? ctx.getTransform().a : 1;   // pixel ratio (screen) or export scale
      // depth fade: rear atoms and bonds blend into the background; strength from the Look panel (0 = off)
      const fade = o.fog === false ? 0 : Math.max(0, Math.min(0.9, +o.look.fade || 0));
      const fogOf = z => fade ? Math.min(fade, Math.max(0, (zmax - z) / zr) * fade) : 0;

      // Culling: whatever lies completely outside the canvas is not drawn (picking still sees it)
      const W = this.w, H = this.h;
      const outBox = (x0, y0, x1, y1) => x1 < 0 || y1 < 0 || x0 > W || y0 > H;
      const items = [];
      // Cell
      for (const l of sc.lines) items.push({ z: -1e9, k: 'line', l });
      // Rings
      for (const r of sc.rings) {
        const pp = r.pts.map(p => this.project(p));
        // Sort the face behind its rearmost ring atom (minus the bond inset), so ring atoms and
        // ring bonds are always drawn on top of it, whatever the viewing angle.
        if (outBox(Math.min(...pp.map(p => p[0])), Math.min(...pp.map(p => p[1])), Math.max(...pp.map(p => p[0])), Math.max(...pp.map(p => p[1])))) continue;
        items.push({ z: Math.min(...pp.map(p => p[2])) - 0.5, k: 'ring', pp, r });
      }
      // Bonds (half sticks)
      const bw = this.bondRadius();
      const uniBond = o.look.bondColor === 'uniform' ? o.look.bondUniform : null;
      if (bw >= 0) {
        // Each half bond starts where the cylinder leaves the sphere surface (not at the atom centre),
        // so the sphere hides the part inside it; on equal depth the sphere wins.
        const inset = at => {
          const R = this.atomRadius(at) * (at.hl ? 1.15 : 1), b = bw * (at.rScale || 1);
          return b > 0 && R > b + 0.01 ? Math.sqrt(R * R - b * b) : 0;
        };
        const bpx = Math.max(2, bw * this.scale) + 2;   // stick radius on screen (+ outline)
        for (const b of sc.bonds) {
          const A = sc.atoms[b.a], B = sc.atoms[b.b];
          const PA = P[b.a], PB = P[b.b];
          if (outBox(Math.min(PA[0], PB[0]) - bpx, Math.min(PA[1], PB[1]) - bpx, Math.max(PA[0], PB[0]) + bpx, Math.max(PA[1], PB[1]) + bpx)) continue;
          const v = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]];
          const len = Math.hypot(v[0], v[1], v[2]) || 1;
          const u = [v[0] / len, v[1] / len, v[2] / len];
          const half = len / 2;
          const oa = Math.min(inset(A), half), ob = Math.min(inset(B), half);
          const m3 = [A.p[0] + u[0] * half, A.p[1] + u[1] * half, A.p[2] + u[2] * half];
          const pm = this.project(m3);
          if (oa < half) {
            const sa = this.project([A.p[0] + u[0] * oa, A.p[1] + u[1] * oa, A.p[2] + u[2] * oa]);
            items.push({ z: (sa[2] + pm[2]) / 2 - 0.02, k: 'bond', p1: sa, p2: pm, a: A, inset: oa > 0 });
          }
          if (ob < half) {
            const sb = this.project([B.p[0] - u[0] * ob, B.p[1] - u[1] * ob, B.p[2] - u[2] * ob]);
            items.push({ z: (sb[2] + pm[2]) / 2 - 0.02, k: 'bond', p1: sb, p2: pm, a: B, inset: ob > 0 });
          }
        }
      }
      // wireframe: lone atoms (no bond) are drawn as small squares
      const bonded = o.style === 'wire' ? new Set(sc.bonds.flatMap(b => [b.a, b.b])) : null;
      sc.atoms.forEach((a, i) => {
        const p = P[i], m = this.atomRadius(a) * this.scale * 1.15 + 8;   // incl. highlight ring
        if (outBox(p[0] - m, p[1] - m, p[0] + m, p[1] + m)) return;
        items.push({ z: p[2], k: 'atom', p, a, i });
      });
      for (const m of sc.markers) { const p = this.project(m.p); items.push({ z: p[2] + 0.05, k: 'marker', p, m }); }
      items.sort((x, y) => x.z - y.z);

      for (const it of items) {
        if (it.k === 'line') {
          const p1 = this.project(it.l.p1), p2 = this.project(it.l.p2);
          ctx.strokeStyle = it.l.color || '#888'; ctx.lineWidth = it.l.width || 1;
          ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
        } else if (it.k === 'ring') {
          ctx.beginPath();
          it.pp.forEach((p, j) => j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
          ctx.closePath();
          ctx.fillStyle = rgb(hexToRgb(it.r.color), it.r.alpha || 0.3);
          ctx.fill();
          ctx.strokeStyle = rgb(hexToRgb(it.r.color), 0.8); ctx.lineWidth = 1.5; ctx.stroke();
        } else if (it.k === 'bond') {
          const a = it.a;
          let c = hexToRgb(uniBond || a.color || this.elColor(a.el));
          // Symmetry partners: opaque but faded towards the background (no see-through artefacts)
          c = mix(c, bg, a.ghost ? Math.max(o.ghostFade === undefined ? 0.42 : o.ghostFade, fogOf(it.z)) : fogOf(it.z));
          const alpha = 1;
          if (bw === 0) {
            // Wireframe: plain line
            ctx.strokeStyle = rgb(c, alpha); ctx.lineWidth = 2; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(it.p1[0], it.p1[1]); ctx.lineTo(it.p2[0], it.p2[1]); ctx.stroke();
          } else {
            // Shaded cylinder (half bond) lit from the upper left, like the spheres
            const r = Math.max(0.75, bw * this.scale * (a.rScale || 1));
            const dx = it.p2[0] - it.p1[0], dy = it.p2[1] - it.p1[1], L = Math.hypot(dx, dy);
            if (L > 0.3) {
              const ux = dx / L, uy = dy / L;
              let nx = -uy, ny = ux;
              if (nx * -0.7 + ny * -0.7 < 0) { nx = -nx; ny = -ny; } // n points towards the light
              // extend slightly past the bond midpoint so the two halves meet without a seam
              const ext = alpha < 1 ? 0 : 0.6;
              const ax = it.p1[0], ay = it.p1[1], bx = it.p2[0] + ux * ext, by = it.p2[1] + uy * ext;
              // shading across the stick: one gradient per colour and radius, used in the local
              // frame of the bond (x along the bond, y along n)
              const ci = [c[0] | 0, c[1] | 0, c[2] | 0], gk = ci[0] + ',' + ci[1] + ',' + ci[2] + '|' + r;
              let g = gcache.get(gk);
              if (!g) {
                g = ctx.createLinearGradient(0, r, 0, -r);
                g.addColorStop(0, rgb(shade(ci, 0.05), alpha));
                g.addColorStop(0.3, rgb(shade(ci, 0.5), alpha));
                g.addColorStop(0.6, rgb(ci, alpha));
                g.addColorStop(1, rgb(shade(ci, -0.5), alpha));
                gcache.set(gk, g);
              }
              // Where the cylinder meets the sphere the junction is a circle, seen as an ellipse:
              // semi-axis r across the bond, r*|u_z| along it (u_z = view-depth component of the bond).
              const L3 = Math.hypot(dx / this.scale, dy / this.scale, it.p2[2] - it.p1[2]) || 1;
              const uz = Math.abs((it.p2[2] - it.p1[2]) / L3);
              const er = Math.max(0.01, r * uz);
              const ang = Math.atan2(uy, ux);
              // elliptical end + cylinder body as one opaque path, same shading gradient
              const Lb = L + ext;
              ctx.setTransform(k0 * ux, k0 * uy, k0 * nx, k0 * ny, k0 * ax, k0 * ay);
              ctx.fillStyle = g;
              ctx.beginPath();
              ctx.ellipse(0, 0, er, r, 0, 0, Math.PI * 2);
              // same winding as the ellipse, so the overlap stays filled (non-zero rule)
              ctx.moveTo(0, -r); ctx.lineTo(Lb, -r); ctx.lineTo(Lb, r); ctx.lineTo(0, r); ctx.closePath();
              ctx.fill();
              ctx.setTransform(k0, 0, 0, k0, 0, 0);
              // contact shadow: darken the bond close to the sphere (ambient occlusion)
              if (it.inset) {
                const aoLen = Math.min(L, r * 2.2);
                const ao = ctx.createLinearGradient(ax - ux * er, ay - uy * er, ax + ux * aoLen, ay + uy * aoLen);
                ao.addColorStop(0, `rgba(0,0,0,${0.24 * alpha})`);
                ao.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = ao;
                ctx.beginPath();
                ctx.ellipse(ax, ay, er, r, ang, 0, Math.PI * 2);
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(ax + nx * r, ay + ny * r); ctx.lineTo(ax + ux * aoLen + nx * r, ay + uy * aoLen + ny * r);
                ctx.lineTo(ax + ux * aoLen - nx * r, ay + uy * aoLen - ny * r); ctx.lineTo(ax - nx * r, ay - ny * r);
                ctx.closePath(); ctx.fill();
                // soft seam line on the sphere side of the junction
                ctx.strokeStyle = `rgba(0,0,0,${0.16 * alpha})`; ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.ellipse(ax, ay, er, r, ang, Math.PI / 2, Math.PI * 1.5);
                ctx.stroke();
              }
              // thin outline along the long edges only (no line across the midpoint)
              ctx.strokeStyle = rgb(shade(c, -0.6), alpha * 0.8); ctx.lineWidth = 0.7; ctx.lineCap = 'butt';
              ctx.beginPath();
              ctx.moveTo(ax + nx * r, ay + ny * r); ctx.lineTo(bx + nx * r, by + ny * r);
              ctx.moveTo(ax - nx * r, ay - ny * r); ctx.lineTo(bx - nx * r, by - ny * r);
              ctx.stroke();
            }
          }
        } else if (it.k === 'atom') {
          const a = it.a;
          const rr = this.atomRadius(a) * this.scale * (a.hl ? 1.15 : 1);
          let c = hexToRgb(a.color || this.elColor(a.el));
          // Symmetry partners: opaque but faded towards the background (no see-through artefacts)
          c = mix(c, bg, a.ghost ? Math.max(o.ghostFade === undefined ? 0.42 : o.ghostFade, fogOf(it.z)) : fogOf(it.z));
          const alpha = 1;
          if (rr <= 0.5) {
            if (o.style === 'wire' && !bonded.has(it.i)) {
              ctx.fillStyle = rgb(c, alpha); ctx.fillRect(it.p[0] - 2, it.p[1] - 2, 4, 4);
            }
          } else {
            const g = ctx.createRadialGradient(it.p[0] - rr * 0.35, it.p[1] - rr * 0.35, rr * 0.1, it.p[0], it.p[1], rr);
            g.addColorStop(0, rgb(shade(c, 0.55), alpha));
            g.addColorStop(0.55, rgb(c, alpha));
            g.addColorStop(1, rgb(shade(c, -0.45), alpha));
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(it.p[0], it.p[1], rr, 0, Math.PI * 2); ctx.fill();
          }
          if (a.hl) {
            ctx.strokeStyle = a.hl; ctx.lineWidth = 2.5; ctx.setLineDash([]);
            ctx.beginPath(); ctx.arc(it.p[0], it.p[1], Math.max(rr, 4) + 3, 0, Math.PI * 2); ctx.stroke();
          }
        } else if (it.k === 'marker') {
          const m = it.m, rr = Math.max(4, (m.r || 0.22) * this.scale);
          ctx.fillStyle = m.color || '#e0218a';
          ctx.strokeStyle = this.opts.bg; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(it.p[0], it.p[1], rr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }

      // Dashed interactions (always on top)
      ctx.lineCap = 'butt';
      for (const d of sc.dashes) {
        const p1 = this.project(d.p1), p2 = this.project(d.p2);
        ctx.strokeStyle = d.color || '#09c'; ctx.lineWidth = d.width || 2.2;
        ctx.setLineDash(d.dash || [6, 4]);
        ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
        if (d.text) {
          ctx.setLineDash([]);
          const mx = (p1[0] + p2[0]) / 2, my = (p1[1] + p2[1]) / 2;
          this._tag(d.text, mx, my, d.color || '#09c', true);
        }
      }
      ctx.setLineDash([]);

      // Labels (one size for all labels, in screen pixels)
      const lp = this.labelPx(), lf = lp + 'px system-ui, sans-serif';
      ctx.font = lf;
      ctx.textBaseline = 'middle';
      sc.atoms.forEach((a, i) => {
        if (!a.showLabel) return;
        const p = P[i];
        const rr = this.atomRadius(a) * this.scale;
        ctx.fillStyle = a.ghost ? this.opts.fgMuted || '#666' : this.opts.fg;
        ctx.strokeStyle = this.opts.bg; ctx.lineWidth = Math.max(2, lp / 4); ctx.lineJoin = 'round';
        const x = p[0] + rr + 2, y = p[1] - rr * 0.6;
        const t = a.labelText || a.label;
        ctx.strokeText(t, x, y);
        ctx.fillText(t, x, y);
        if (a.labelSup) {
          // Symmetry code as raised small capitals (Unicode has no superscript capital Roman numerals)
          const w = ctx.measureText(t).width;
          const ss = Math.round(lp * 0.75 * 10) / 10, dy = lp * 0.42;
          ctx.font = '600 ' + ss + 'px system-ui, sans-serif';
          ctx.strokeText(a.labelSup, x + w + 1, y - dy);
          ctx.fillText(a.labelSup, x + w + 1, y - dy);
          ctx.font = lf;
        }
      });
      for (const m of sc.markers) {
        if (!m.label) continue;
        const p = this.project(m.p);
        this._tag(m.label, p[0] + 8 * lp / 12, p[1] + 10 * lp / 12, m.color || '#e0218a', false, m.sup);
      }

      // Legend (symmetry operations): entries are { code, text } or plain strings
      if (o.legend !== false && sc.legend && sc.legend.length) {
        const L = sc.legend.map(e => typeof e === 'string' ? { code: '', text: e } : e);
        const pad = 7, lh = 17;
        ctx.font = 'bold 11.5px system-ui, sans-serif';
        const sw = L.some(e => e.color) ? 14 : 0;   // colour swatch (colour-by-symmetry scheme)
        const cw = Math.max(0, ...L.map(e => ctx.measureText(e.code).width)) + (L.some(e => e.code) ? 10 : 0) + sw;
        ctx.font = '12px system-ui, sans-serif';
        const wmax = Math.max(...L.map(e => ctx.measureText(e.text).width)) + cw;
        ctx.fillStyle = rgb(bg, 0.88);
        roundRect(ctx, 8, 8, wmax + pad * 2, L.length * lh + 8, 6); ctx.fill();
        ctx.textBaseline = 'middle';
        let y = 8 + 4 + lh / 2;
        for (const e of L) {
          if (e.color) { ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(8 + pad + 5, y, 5, 0, Math.PI * 2); ctx.fill(); }
          ctx.font = 'bold 11.5px system-ui, sans-serif'; ctx.fillStyle = this.opts.fg;
          ctx.fillText(e.code, 8 + pad + sw, y);
          ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = this.opts.fgMuted || this.opts.fg;
          ctx.fillText(e.text, 8 + pad + cw, y);
          y += lh;
        }
      }
      ctx.restore();
      this._P = P;
      // linked viewer (comparison side by side): same orientation, centre, zoom and pan
      if (this.linked && !this._sync && !this._off) {
        const v = this.linked;
        v._sync = true;
        try { v.R = this.R; v.center = this.center.slice(); v.scale = this.scale; v.pan = this.pan.slice(); v.drawNow(); }   // same frame
        finally { v._sync = false; }
      }
    }

    labelPx() { const v = +this.opts.look.labelPx; return v >= 6 && v <= 48 ? v : 12; }

    /* Boxed tag (distances, Cg labels); scales with the label size (12 px = original size) */
    _tag(text, x, y, color, center, sup) {
      const ctx = this.ctx, k = this.labelPx() / 12;
      ctx.font = '600 ' + (8.5 * k).toFixed(1) + 'px system-ui, sans-serif';
      const ws = sup ? ctx.measureText(sup).width + 1.5 * k : 0;
      ctx.font = 'bold ' + (11.5 * k).toFixed(1) + 'px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      const w = tw + ws + 8 * k, h = 16 * k;
      const x0 = center ? x - w / 2 : x;
      ctx.fillStyle = this.opts.bg;
      ctx.globalAlpha = 0.88;
      ctx.fillRect(x0, y - h / 2, w, h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
      ctx.fillStyle = color;
      ctx.fillText(text, x0 + 4 * k, y + 0.5);
      if (sup) { ctx.font = '600 ' + (8.5 * k).toFixed(1) + 'px system-ui, sans-serif'; ctx.fillText(sup, x0 + 5.5 * k + tw, y - 3.5 * k); }
    }

    pickAt(x, y) {
      if (!this._P) return null;
      let best = null;
      this._P.forEach((p, i) => {
        const a = this.scene.atoms[i];
        const rr = Math.max(6, this.atomRadius(a) * this.scale);
        if (Math.hypot(p[0] - x, p[1] - y) < rr && (best === null || p[2] > this._P[best][2])) best = i;
      });
      return best === null ? null : { index: best, atom: this.scene.atoms[best], x, y };
    }

    toPNG() { return this.cv.toDataURL('image/png'); }

    /* Render the current view off-screen: scale = pixel multiplier, transparent background,
       optional legend. Returns a canvas. The on-screen canvas is left untouched. */
    renderImage(opt) {
      opt = opt || {};
      const k = opt.scale || 2;
      const off = document.createElement('canvas');
      off.width = Math.round(this.w * k); off.height = Math.round(this.h * k);
      const keep = { ctx: this.ctx, P: this._P, tr: this.opts.transparent, lg: this.opts.legend };
      this._off = true;
      this.ctx = off.getContext('2d');
      this.ctx.setTransform(k, 0, 0, k, 0, 0);
      this.opts.transparent = !!opt.transparent;
      this.opts.legend = opt.legend !== false;
      try { this._render(); } finally {
        this.ctx = keep.ctx; this._P = keep.P; this.opts.transparent = keep.tr; this.opts.legend = keep.lg; this._off = false;
      }
      return off;
    }

    _bind() {
      const cv = this.cv;
      let last = null, moved = 0, mode = 'rot';
      cv.addEventListener('contextmenu', e => e.preventDefault());
      cv.addEventListener('pointerdown', e => {
        cv.setPointerCapture(e.pointerId);
        this._pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
        last = [e.offsetX, e.offsetY]; moved = 0;
        mode = (e.button === 2 || e.shiftKey) ? 'pan' : (e.ctrlKey || e.altKey) ? 'rotz' : 'rot';
        if (this._pointers.size === 2) { const v = [...this._pointers.values()]; this._pinch = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); }
      });
      cv.addEventListener('pointermove', e => {
        if (this._pointers.has(e.pointerId)) {
          const prev = this._pointers.get(e.pointerId);
          this._pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
          if (this._pointers.size === 2) {
            const v = [...this._pointers.values()];
            const d = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]);
            if (this._pinch) { this.scale *= d / this._pinch; this.draw(); }
            this._pinch = d; moved += 10; return;
          }
          const dx = e.offsetX - prev[0], dy = e.offsetY - prev[1];
          moved += Math.abs(dx) + Math.abs(dy);
          if (mode === 'pan') { this.pan[0] += dx; this.pan[1] += dy; this.draw(); }
          else if (mode === 'rotz') this.rotate(0, 0, dx * 0.01);
          else this.rotate(dy * 0.01, dx * 0.01, 0);
          return;
        }
        const h = this.pickAt(e.offsetX, e.offsetY);
        const key = h ? h.index : null;
        if (key !== this.hover) { this.hover = key; cv.style.cursor = h ? 'pointer' : 'grab'; }
        if (this.onHover) this.onHover(h, e);
      });
      const up = e => {
        const wasTap = moved < 4;
        this._pointers.delete(e.pointerId);
        if (this._pointers.size < 2) this._pinch = null;
        if (wasTap && e.type === 'pointerup' && this.onPick) this.onPick(this.pickAt(e.offsetX, e.offsetY), e);
        last = null;
      };
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
      cv.addEventListener('pointerleave', e => { if (this.onHover) this.onHover(null, e); });
      cv.addEventListener('wheel', e => {
        e.preventDefault();
        const f = Math.exp(-e.deltaY * 0.0015);
        // Zoom towards mouse position
        const mx = e.offsetX - this.w / 2 - this.pan[0], my = e.offsetY - this.h / 2 - this.pan[1];
        this.pan[0] -= mx * (f - 1); this.pan[1] -= my * (f - 1);
        this.scale *= f;
        this.draw();
      }, { passive: false });
      cv.addEventListener('dblclick', e => {
        const h = this.pickAt(e.offsetX, e.offsetY);
        if (h) this.animateTo(h.atom.p, this.scale, [0, 0]);
      });
    }
  }

  /* Fill in missing/invalid fields of a look object (from storage, a session or an imported file) */
  MolViewer.normalizeLook = function (L) {
    const d = defaultLook();
    if (!L || typeof L !== 'object') return d;
    const hex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
    const out = d;
    if (L.colors && typeof L.colors === 'object') Object.keys(L.colors).forEach(e => { if (hex(L.colors[e])) out.colors[e] = L.colors[e].toLowerCase(); });
    ['ballstick', 'spacefill'].forEach(st => {
      const R = L.radii && L.radii[st];
      if (R && typeof R === 'object') Object.keys(R).forEach(e => { if (num(R[e], 0.01, 10)) out.radii[st][e] = R[e]; });
      if (L.scale && num(L.scale[st], 0.05, 5)) out.scale[st] = L.scale[st];
    });
    ['ballstick', 'stick'].forEach(st => { if (L.bond && num(L.bond[st], 0.01, 1)) out.bond[st] = L.bond[st]; });
    if (L.bondColor === 'uniform' || L.bondColor === 'element') out.bondColor = L.bondColor;
    if (hex(L.bondUniform)) out.bondUniform = L.bondUniform.toLowerCase();
    if (num(L.labelPx, 6, 48)) out.labelPx = L.labelPx;
    if (num(L.fade, 0, 0.9)) out.fade = L.fade;
    // colour scheme of the elements: a preset, or 'custom' (own colours, kept in .custom while a preset is shown)
    out.palette = ['default', 'jmol', 'gray', 'custom'].indexOf(L.palette) >= 0 ? L.palette : (Object.keys(out.colors).length ? 'custom' : 'default');
    if (L.custom && typeof L.custom === 'object') {
      out.custom = {};
      Object.keys(L.custom).forEach(e => { if (hex(L.custom[e])) out.custom[e] = L.custom[e].toLowerCase(); });
    }
    return out;
  };
  MolViewer.defaultLook = defaultLook;
  MolViewer.defaultRadius = defaultRadius;
  MolViewer.ELCOL = ELCOL;
  global.MolViewer = MolViewer;
})(window);
