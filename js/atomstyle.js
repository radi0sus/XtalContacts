/* XtalContacts – atom style panel: per-element colour and radius (Å), global radius scale,
 * stick radius, bond colour and label size. One panel for all display styles; each style that
 * uses radii (ball and stick, spacefill) has its own radius set, colours are shared.
 * Settings live in viewer.opts.look; they are kept in localStorage and in saved sessions and
 * can be exported/imported as a small JSON file.
 * Global: AtomStyle
 */
(function () {
  'use strict';
  const A = window.__app;
  if (!A) return;
  const { viewer, state, esc, download } = A;
  const $ = s => document.querySelector(s);
  const LS = 'xtalcontacts.';
  const panel = $('#lookPanel'), btn = $('#btnLook');

  const STYLE_NAME = { ballstick: 'Ball & stick', stick: 'Stick', wire: 'Wireframe', spacefill: 'Spacefill' };
  const RADIUS_STYLES = ['ballstick', 'spacefill'];
  const RANGE = { ballstick: [0.05, 1.0], spacefill: [0.5, 3.0] };   // slider range (Å); the number field accepts more
  const STICK_STYLES = ['ballstick', 'stick'];

  /* ---------- colour presets (element colours only; radii stay as they are) ---------- */
  const JMOL = {
    H: '#ffffff', He: '#d9ffff', Li: '#cc80ff', Be: '#c2ff00', B: '#ffb5b5', C: '#909090', N: '#3050f8', O: '#ff0d0d', F: '#90e050', Ne: '#b3e3f5',
    Na: '#ab5cf2', Mg: '#8aff00', Al: '#bfa6a6', Si: '#f0c8a0', P: '#ff8000', S: '#ffff30', Cl: '#1ff01f', Ar: '#80d1e3', K: '#8f40d4', Ca: '#3dff00',
    Sc: '#e6e6e6', Ti: '#bfc2c7', V: '#a6a6ab', Cr: '#8a99c7', Mn: '#9c7ac7', Fe: '#e06633', Co: '#f090a0', Ni: '#50d050', Cu: '#c88033', Zn: '#7d80b0',
    Ga: '#c28f8f', Ge: '#668f8f', As: '#bd80e3', Se: '#ffa100', Br: '#a62929', Kr: '#5cb8d1', Rb: '#702eb0', Sr: '#00ff00', Y: '#94ffff', Zr: '#94e0e0',
    Nb: '#73c2c9', Mo: '#54b5b5', Ru: '#248f8f', Rh: '#0a7d8c', Pd: '#006985', Ag: '#c0c0c0', Cd: '#ffd98f', In: '#a67573', Sn: '#668080', Sb: '#9e63b5',
    Te: '#d47a00', I: '#940094', Xe: '#429eb0', Cs: '#57178f', Ba: '#00c900', La: '#70d4ff', W: '#2194d6', Re: '#267dab', Os: '#266696', Ir: '#175487',
    Pt: '#d0d0e0', Au: '#ffd123', Hg: '#b8b8d0', Tl: '#a6544d', Pb: '#575961', Bi: '#9e4fb5', U: '#008fff'
  };
  const METALS = new Set('Li Be Na Mg Al K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Cs Ba La Ce Pr Nd Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi U'.split(' '));
  const GRAY = { H: '#f2f2f2', C: '#3c3c3c', N: '#6e6e6e', O: '#c4c4c4', S: '#a3a3a3', P: '#8c8c8c', F: '#d6d6d6', Cl: '#9a9a9a', Br: '#7a7a7a', I: '#5e5e5e', B: '#b0b0b0', Si: '#9a9a9a', Se: '#8a8a8a' };
  const PRESETS = {
    default: { name: 'XtalContacts (default)', color: () => null },
    jmol: { name: 'Jmol (CPK)', color: el => JMOL[el] || null },
    gray: { name: 'Grayscale (publication)', color: el => GRAY[el] || (METALS.has(el) ? '#555555' : '#808080') }
  };

  /* ---------- state ---------- */
  const look = () => viewer.opts.look;
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(LS + 'look', JSON.stringify(look())); } catch (e) { /* storage unavailable */ } }, 250);
  }
  function setLook(L, quiet) {
    viewer.opts.look = MolViewer.normalizeLook(L);
    save();
    render();
    if (!quiet) viewer.draw();
  }
  try {
    const s = localStorage.getItem(LS + 'look');
    if (s) viewer.opts.look = MolViewer.normalizeLook(JSON.parse(s));
  } catch (e) { /* ignore broken storage */ }

  /* ---------- helpers ---------- */
  const r2 = v => (Math.round(v * 100) / 100).toFixed(2);
  const round3 = v => Math.round(v * 1000) / 1000;
  const elInfo = el => (state.model && state.model.elements[el]) || {};
  const defR = (st, el) => { const i = elInfo(el); return MolViewer.defaultRadius(st, el, i.cov, i.vdw); };
  const curR = (st, el) => { const v = look().radii[st][el]; return v !== undefined ? v : defR(st, el); };
  const isMod = (st, el) => look().colors[el] !== undefined || (RADIUS_STYLES.indexOf(st) >= 0 && look().radii[st][el] !== undefined);

  /* Elements of the current structure with atom counts; C and H first, like the structure tab */
  function elements() {
    const m = state.model;
    if (!m) return [];
    const n = {};
    (m.atoms || []).forEach(a => { n[a.el] = (n[a.el] || 0) + 1; });
    return Object.keys(n)
      .sort((a, b) => { const o = x => x === 'C' ? 0 : x === 'H' ? 1 : 2; return o(a) - o(b) || a.localeCompare(b); })
      .map(el => ({ el, n: n[el] }));
  }

  /* ---------- rendering ---------- */
  let shownFor = null;   // model + style the panel was last built for
  function render() {
    shownFor = { model: state.model, style: viewer.opts.style };
    if (panel.hidden) return;
    const st = viewer.opts.style, L = look();
    const hasR = RADIUS_STYLES.indexOf(st) >= 0, hasStick = STICK_STYLES.indexOf(st) >= 0, hasBonds = st !== 'spacefill';
    const els = elements();
    const sc = hasR ? L.scale[st] : 1;
    const [lo, hi] = hasR ? RANGE[st] : [0, 1];

    const rows = els.map(({ el, n }) => {
      const c = viewer.elColor(el), r = hasR ? curR(st, el) : 0;
      return `<div class="lp-el${isMod(st, el) ? ' mod' : ''}" data-el="${esc(el)}">
        <input type="color" data-c="${esc(el)}" value="${c}" title="Colour of ${esc(el)}" aria-label="Colour of ${esc(el)}">
        <span class="lp-sym" title="${n} atom${n === 1 ? '' : 's'} in the asymmetric unit">${esc(el)}<small>${n}</small></span>
        ${hasR ? `<input type="range" data-r="${esc(el)}" min="${lo}" max="${hi}" step="0.01" value="${Math.min(hi, Math.max(lo, r))}" aria-label="Radius of ${esc(el)}">
        <input type="number" data-rn="${esc(el)}" min="0.01" max="10" step="0.01" value="${r2(r)}" title="Radius of ${esc(el)} in Å (default ${r2(defR(st, el))} Å)">
        <span class="lp-eff" data-eff="${esc(el)}" style="visibility:${sc === 1 ? 'hidden' : 'visible'}" title="Effective radius with the radius scale">→ ${r2(r * sc)}</span>` : '<span class="grow"></span>'}
        <button class="lp-reset" data-reset="${esc(el)}" title="Reset ${esc(el)} to the defaults"><svg class="ic"><use href="#i-reset"/></svg></button>
      </div>`;
    }).join('');

    const hasCustom = L.palette === 'custom' || (L.custom && Object.keys(L.custom).length);
    const presetOpts = Object.keys(PRESETS).map(k => `<option value="${k}" ${L.palette === k ? 'selected' : ''}>${PRESETS[k].name}</option>`).join('') +
      (hasCustom ? `<option value="custom" ${L.palette === 'custom' ? 'selected' : ''}>Custom (own colours)</option>` : '');

    panel.innerHTML = `
      <div class="lp-head">
        <b>Look</b> <span class="muted lp-sub">atoms · sticks · labels</span><span class="badge">${STYLE_NAME[st] || st}</span><span class="grow"></span>
        <button class="btn icon ghost sm" data-act="close" title="Close"><svg class="ic"><use href="#i-x"/></svg></button>
      </div>
      <div class="lp-body">
        <section>
          <h5>Elements <span class="muted">${hasR ? 'colour · radius in Å' : 'colour'}</span></h5>
          ${els.length ? rows : '<p class="muted lp-note">Open a structure to edit its elements.</p>'}
          ${hasR ? `<p class="muted lp-note">${st === 'spacefill' ? 'Spacefill' : 'Ball &amp; stick'} has its own radius set; colours apply to all styles.</p>`
            : `<p class="muted lp-note">${st === 'stick' ? 'Stick uses the stick radius below for all atoms.' : 'Wireframe draws no spheres.'} Radii are set in Ball and Space.</p>`}
        </section>
        <section>
          <h5>Global</h5>
          ${hasR ? `<div class="lp-row" title="Multiplies all radii of this style; your Å values are kept">
            <span class="lp-lab">Radius scale</span>
            <input type="range" data-g="scale" min="0.2" max="2" step="0.05" value="${sc}">
            <span class="lp-val" data-v="scale">${sc.toFixed(2)}×</span>
            <button class="btn sm" data-act="apply-scale" ${sc === 1 ? 'disabled' : ''} title="Write the scaled radii into the Å values and set the scale back to 1.00×">Apply</button>
          </div>` : ''}
          ${hasStick ? `<div class="lp-row">
            <span class="lp-lab">Stick radius</span>
            <input type="range" data-g="bond" min="0.03" max="0.4" step="0.01" value="${L.bond[st]}">
            <input type="number" data-g="bondn" min="0.01" max="1" step="0.01" value="${r2(L.bond[st])}" title="Stick radius in Å"><span class="lp-unit">Å</span>
          </div>` : ''}
          ${hasBonds ? `<div class="lp-row">
            <span class="lp-lab">Bond colour</span>
            <div class="seg" role="group" aria-label="Bond colour">
              <button data-bc="element" class="${L.bondColor === 'element' ? 'on' : ''}" title="Each half bond in the colour of its atom">By atom</button>
              <button data-bc="uniform" class="${L.bondColor === 'uniform' ? 'on' : ''}" title="All bonds in one colour">Uniform</button>
            </div>
            <input type="color" data-g="bondcol" value="${L.bondUniform}" ${L.bondColor === 'uniform' ? '' : 'disabled'} title="Uniform bond colour" aria-label="Uniform bond colour">
          </div>` : ''}
          <div class="lp-row" title="Atoms and bonds further back fade into the background (0 % = off)">
            <span class="lp-lab">Depth fade</span>
            <input type="range" data-g="fade" min="0" max="0.9" step="0.05" value="${L.fade}">
            <span class="lp-val" data-v="fade">${L.fade ? Math.round(L.fade * 100) + ' %' : 'off'}</span>
          </div>
          <div class="lp-row" title="Size of all labels in the model (atoms, distances, Cg), in screen pixels">
            <span class="lp-lab">Label size</span>
            <input type="range" data-g="label" min="8" max="24" step="1" value="${L.labelPx}">
            <span class="lp-val" data-v="label">${L.labelPx} px</span>
          </div>
        </section>
        <section>
          <h5>Presets &amp; files</h5>
          <div class="lp-row">
            <span class="lp-lab">Colours</span>
            <select id="lpPreset" title="Colour scheme of the elements – applied at once; radii are not changed. Own colours are kept as “Custom”.">${presetOpts}</select>
          </div>
          <div class="lp-row lp-files">
            <button class="btn sm ghost" data-act="export" title="Save all atom style settings as a JSON file"><svg class="ic"><use href="#i-export"/></svg>Export</button>
            <label class="btn sm ghost" title="Load atom style settings from a JSON file"><svg class="ic"><use href="#i-load"/></svg>Import<input type="file" id="lpImport" accept=".json" hidden></label>
            <span class="grow"></span>
            <button class="btn sm ghost danger" data-act="reset-all" title="Reset colours, radii, scale, bonds and label size">Reset all</button>
          </div>
        </section>
      </div>`;
  }

  /* Rebuild the panel only when the structure or the display style changed */
  function sync() {
    if (!shownFor || shownFor.model !== state.model || shownFor.style !== viewer.opts.style) render();
  }

  function markRow(el) {
    const row = panel.querySelector(`.lp-el[data-el="${CSS.escape(el)}"]`);
    if (row) row.classList.toggle('mod', isMod(viewer.opts.style, el));
  }
  function updateEff() {
    const st = viewer.opts.style; if (RADIUS_STYLES.indexOf(st) < 0) return;
    const sc = look().scale[st];
    panel.querySelectorAll('[data-eff]').forEach(s => { s.style.visibility = sc === 1 ? 'hidden' : 'visible'; s.textContent = '→ ' + r2(curR(st, s.dataset.eff) * sc); });
    const v = panel.querySelector('[data-v="scale"]'); if (v) v.textContent = sc.toFixed(2) + '×';
    const ap = panel.querySelector('[data-act="apply-scale"]'); if (ap) ap.disabled = sc === 1;
  }
  const redraw = () => { viewer.draw(); save(); };

  /* ---------- events ---------- */
  panel.addEventListener('input', e => {
    const t = e.target, L = look(), st = viewer.opts.style, d = t.dataset;
    if (d.c) { L.colors[d.c] = t.value.toLowerCase(); toCustom(); markRow(d.c); redraw(); return; }
    if (d.r) {
      L.radii[st][d.r] = round3(+t.value);
      const n = panel.querySelector(`[data-rn="${CSS.escape(d.r)}"]`); if (n) n.value = r2(+t.value);
      markRow(d.r); updateEff(); redraw(); return;
    }
    if (d.rn) {
      const v = parseFloat(t.value);
      if (!(v >= 0.01 && v <= 10)) return;
      L.radii[st][d.rn] = round3(v);
      const s = panel.querySelector(`[data-r="${CSS.escape(d.rn)}"]`); if (s) s.value = v;
      markRow(d.rn); updateEff(); redraw(); return;
    }
    if (d.g === 'scale') { L.scale[st] = +t.value; updateEff(); redraw(); return; }
    if (d.g === 'bond' || d.g === 'bondn') {
      const v = parseFloat(t.value);
      if (!(v >= 0.01 && v <= 1)) return;
      L.bond[st] = round3(v);
      const other = panel.querySelector(d.g === 'bond' ? '[data-g="bondn"]' : '[data-g="bond"]');
      if (other) other.value = d.g === 'bond' ? r2(v) : v;
      redraw(); return;
    }
    if (d.g === 'bondcol') { L.bondUniform = t.value.toLowerCase(); redraw(); return; }
    if (d.g === 'fade') { L.fade = +t.value; panel.querySelector('[data-v="fade"]').textContent = L.fade ? Math.round(L.fade * 100) + ' %' : 'off'; redraw(); return; }
    if (d.g === 'label') { L.labelPx = +t.value; panel.querySelector('[data-v="label"]').textContent = t.value + ' px'; redraw(); }
  });
  // Number fields: show the stored value again after an invalid entry
  panel.addEventListener('change', e => {
    const t = e.target, st = viewer.opts.style;
    if (t.dataset.rn) t.value = r2(curR(st, t.dataset.rn));
    if (t.dataset.g === 'bondn') t.value = r2(look().bond[st]);
    if (t.id === 'lpImport' && t.files[0]) {
      const f = t.files[0]; t.value = '';
      f.text().then(txt => importLook(JSON.parse(txt))).catch(err => alert('Could not read ' + f.name + ':\n' + err.message));
    }
  });

  /* Colour scheme: applied as soon as it is chosen. Own colours are kept in look.custom while a
     preset is shown, so "Custom" brings them back. */
  function presetColours(key) {
    const p = PRESETS[key] || PRESETS.default, out = {};
    const els = new Set(Object.keys(MolViewer.ELCOL).concat(Object.keys(JMOL), elements().map(x => x.el), Object.keys(look().colors)));
    els.forEach(el => { const c = p.color(el); if (c) out[el] = c; });
    return out;
  }
  function setPalette(key) {
    const L = look();
    if (L.palette === 'custom') L.custom = Object.assign({}, L.colors);
    L.colors = key === 'custom' ? Object.assign({}, L.custom || {}) : presetColours(key);
    L.palette = key;
    render(); redraw();
  }
  /* A colour changed by hand (or reset per element): the scheme becomes "Custom" */
  function toCustom() {
    const L = look();
    if (L.palette === 'custom') return;
    L.palette = 'custom';
    const sel = $('#lpPreset');
    if (sel && !sel.querySelector('option[value="custom"]')) sel.insertAdjacentHTML('beforeend', '<option value="custom">Custom (own colours)</option>');
    if (sel) sel.value = 'custom';
  }
  panel.addEventListener('change', e => { if (e.target.id === 'lpPreset') setPalette(e.target.value); });

  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const L = look(), st = viewer.opts.style;
    if (b.dataset.reset) {
      const el = b.dataset.reset;
      const had = L.colors[el] !== undefined;
      delete L.colors[el];
      // back to the built-in colour: within a preset that is a colour of one's own
      if (had && L.palette !== 'default') toCustom();
      if (RADIUS_STYLES.indexOf(st) >= 0) delete L.radii[st][el];
      render(); redraw(); return;
    }
    if (b.dataset.bc) { L.bondColor = b.dataset.bc; render(); redraw(); return; }
    switch (b.dataset.act) {
      case 'close': toggle(false); break;
      case 'apply-scale': {
        const sc = L.scale[st];
        const els = new Set(elements().map(x => x.el).concat(Object.keys(L.radii[st])));
        els.forEach(el => { L.radii[st][el] = round3(curR(st, el) * sc); });
        L.scale[st] = 1;
        render(); redraw(); break;
      }
      case 'export':
        download(new Blob([JSON.stringify({ app: 'XtalContacts', kind: 'atom-style', version: 1, saved: new Date().toISOString(), look: L }, null, 1)], { type: 'application/json' }), 'atom-style.xtal-style.json');
        break;
      case 'reset-all':
        if (confirm('Reset all atom colours, radii, the radius scale, bonds and label size to the defaults?')) setLook(null);
        break;
    }
  });

  /* Settings from an exported file (or the look of a session file) */
  function importLook(d) {
    const L = d && (d.kind === 'atom-style' || d.app === 'XtalContacts') ? d.look : null;
    if (!L) { alert('This JSON file contains no XtalContacts atom style.'); return; }
    setLook(L);
    toggle(true);
  }

  /* ---------- open / close ---------- */
  function toggle(show) {
    if (show === undefined) show = panel.hidden;
    panel.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    btn.classList.toggle('on', show);
    try { localStorage.setItem(LS + 'lookOpen', show ? '1' : '0'); } catch (e) { /* ignore */ }
    if (show) render();
  }
  btn.addEventListener('click', () => toggle());
  try { if (localStorage.getItem(LS + 'lookOpen') === '1') toggle(true); } catch (e) { /* ignore */ }
  viewer.draw();

  window.AtomStyle = { sync, render, setLook, importLook, toggle, PRESETS };
})();
