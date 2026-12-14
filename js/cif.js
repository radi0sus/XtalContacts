/* Minimal CIF 1.1 reader: data blocks, tags, loops, quoted strings and ;-text fields.
 * Global export: CifReader.parse(text) -> [{ name, items: {tag: value}, loops: [{tags, rows}] }]
 */
(function (global) {
  'use strict';

  function tokenize(text) {
    const toks = [];
    const n = text.length;
    let i = 0, lineStart = true;
    while (i < n) {
      const c = text[i];
      if (c === '\n') { i++; lineStart = true; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (c === '#') { while (i < n && text[i] !== '\n') i++; continue; }
      if (c === ';' && lineStart) {
        // semicolon text field: up to a line starting with ';'
        let j = text.indexOf('\n;', i + 1);
        if (j < 0) j = n;
        toks.push({ v: text.slice(i + 1, j).replace(/^\r?\n/, ''), q: true });
        i = j + 2;
        lineStart = false;
        continue;
      }
      lineStart = false;
      if (c === "'" || c === '"') {
        // quoted string ends at matching quote followed by whitespace
        let j = i + 1;
        while (j < n && !(text[j] === c && (j + 1 >= n || /\s/.test(text[j + 1])))) j++;
        toks.push({ v: text.slice(i + 1, j), q: true });
        i = j + 1;
        continue;
      }
      let j = i;
      while (j < n && !/\s/.test(text[j])) j++;
      toks.push({ v: text.slice(i, j), q: false });
      i = j;
    }
    return toks;
  }

  function parse(text) {
    const toks = tokenize(text.replace(/\r/g, ''));
    const blocks = [];
    let cur = null;
    let i = 0;
    const isTag = t => !t.q && t.v[0] === '_';
    const isKey = t => !t.q && /^(data_|loop_|save_|global_|stop_)/i.test(t.v);
    while (i < toks.length) {
      const t = toks[i];
      if (!t.q && /^data_/i.test(t.v)) { cur = { name: t.v.slice(5), items: {}, loops: [] }; blocks.push(cur); i++; continue; }
      if (!cur) { i++; continue; }
      if (!t.q && /^loop_$/i.test(t.v)) {
        i++;
        const tags = [];
        while (i < toks.length && isTag(toks[i])) tags.push(toks[i++].v.toLowerCase());
        const vals = [];
        while (i < toks.length && !isTag(toks[i]) && !isKey(toks[i])) vals.push(toks[i++].v);
        const rows = [];
        for (let k = 0; k + tags.length <= vals.length; k += tags.length) rows.push(vals.slice(k, k + tags.length));
        cur.loops.push({ tags, rows });
        continue;
      }
      if (isTag(t)) {
        const v = toks[i + 1];
        if (v && !isTag(v) && !isKey(v)) { cur.items[t.v.toLowerCase()] = v.v; i += 2; }
        else { cur.items[t.v.toLowerCase()] = ''; i++; }
        continue;
      }
      i++;
    }
    return blocks;
  }

  /* Loop containing a given tag -> array of objects keyed by tag */
  function loopOf(block, tag) {
    tag = tag.toLowerCase();
    const l = block.loops.find(x => x.tags.indexOf(tag) >= 0);
    if (!l) return null;
    return l.rows.map(r => { const o = {}; l.tags.forEach((t, k) => { o[t] = r[k]; }); return o; });
  }

  /* "1.234(5)" -> {v: 1.234, su: 0.005, s: '1.234(5)'} ; '.' and '?' -> null */
  function numSu(s) {
    if (s === undefined || s === null || s === '.' || s === '?' || s === '') return null;
    const m = String(s).match(/^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?(?:\((\d+)\))?$/);
    if (!m) { const v = parseFloat(s); return isNaN(v) ? null : { v, su: 0, s }; }
    const v = parseFloat(m[1] + (m[2] || '0') + '.' + (m[3] || '0') + (m[4] ? 'e' + m[4] : ''));
    let su = 0;
    if (m[5]) su = parseInt(m[5], 10) * Math.pow(10, -((m[3] || '').length)) * (m[4] ? Math.pow(10, parseInt(m[4], 10)) : 1);
    return { v, su, s };
  }

  global.CifReader = { parse, loopOf, numSu, tokenize };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.CifReader;
})(typeof window !== 'undefined' ? window : globalThis);
