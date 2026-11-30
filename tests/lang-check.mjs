// Language check — every Georgian page (X.ka.html) must say the same as its English page (X.html).
// Owner, 30 Nov 2026: "make sure that the Georgian and English versions have the same text. check this always".
//
// A script cannot judge a translation, so it checks what a forgotten edit leaves behind:
//   - the same paragraphs, headings, list items, table cells, buttons and labels, in the same order;
//   - the same numbers (prices, dates, days, percentages), e-mail addresses and links in each of them;
//   - the same alt / placeholder / aria-label / title / data-* labels and the page description;
//   - no English sentence left untranslated on a Georgian page, no Georgian text on an English page.
// The meaning itself still needs a reader: --show prints each English block above its Georgian one.
//
// Run from the website folder:
//   node tests/lang-check.mjs                        all pairs in the website folder
//   node tests/lang-check.mjs --show privacy         one pair side by side (for reading)
//   node tests/lang-check.mjs "D:\Web Development\Marketplenum"   another folder (Marketplenum)
// Exit code 0 = the same, 1 = differences. site-check.mjs runs it too (pre-push).
// No packages needed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
// text inside these is one "block" (inline tags such as a, strong, span stay part of it)
const BLOCK = new Set(['title', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'dt', 'dd', 'td', 'th', 'caption',
  'figcaption', 'blockquote', 'summary', 'button', 'label', 'option', 'legend', 'address', 'pre']);
const INLINE = new Set(['a', 'span', 'strong', 'em', 'b', 'i', 'small', 'sup', 'sub', 'abbr', 'time', 'mark', 'code',
  'cite', 'q', 's', 'u', 'bdi', 'bdo', 'kbd', 'data']);
const SKIP = new Set(['script', 'style', 'template', 'noscript', 'svg', 'head']);
const ATTRS = new Set(['alt', 'placeholder', 'aria-label', 'title']);
// brand and product names that stay in Latin letters on the Georgian pages
const NAMES = /\b(Phantasma|Solve|Marketplenum|LinkedIn|Google|Gmail|Drive|Meta|Facebook|Instagram|WhatsApp|Amazon|Shopify|Flitt|Supabase|Hetzner|Anthropic|Claude|ChatGPT|OpenAI|Gemini|GitHub|Fontshare|Excel|Word|PDF|CV|AI|API|KPI|SEO|GEL|LLC|Ltd|EU|USA|UK|Pro|Free|Tier)\b/g;

const decode = s => s.replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
  .replace(/&hellip;/g, '…').replace(/&rarr;/g, '→').replace(/&larr;/g, '←').replace(/&times;/g, '×').replace(/&copy;/g, '©')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

// ---- 1. read one page into blocks (text) and labels (attributes) -----------------------
export function readPage(file) {
  const html = fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const blocks = new Map(); // element index -> { tag, text, links[] }
  const labels = [];
  const stack = []; // { tag, idx, skip, owner, quiet }
  let idx = 0;
  const ownerOf = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (BLOCK.has(stack[i].tag)) return stack[i];
    for (let i = stack.length - 1; i >= 0; i--) if (!INLINE.has(stack[i].tag)) return stack[i];
    return null;
  };
  const rec = el => {
    if (!blocks.has(el.idx)) blocks.set(el.idx, { tag: el.tag, text: '', links: [], quiet: el.quiet });
    return blocks.get(el.idx);
  };
  const skipping = () => stack.length && stack[stack.length - 1].skip;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      if (skipping()) continue;
      const t = decode(m[4]).replace(/\s+/g, ' ');
      if (!t.trim()) { const o = ownerOf(); if (o && blocks.has(o.idx)) blocks.get(o.idx).text += ' '; continue; }
      const o = ownerOf();
      if (o) rec(o).text += t;
      continue;
    }
    const close = m[1] === '/', tag = m[2].toLowerCase(), raw = m[3] || '';
    if (close) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    const attrs = {};
    raw.replace(/([^\s=/]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g, (_, k, v, a, b, c) => { attrs[k.toLowerCase()] = decode(a ?? b ?? c ?? ''); return ''; });
    const parentSkip = skipping();
    const cls = ' ' + (attrs.class || '') + ' ';
    const skip = parentSkip || SKIP.has(tag) || cls.includes(' visually-hidden ');
    // inside the language switch the language names stay as they are ("English", "ქართული");
    // the switch's own label ("Language") is checked like any other
    const parentQuiet = !!(stack.length && stack[stack.length - 1].quiet);
    const quiet = parentQuiet || cls.includes(' lang-switch');
    // the page title counts although it sits in <head>
    const el = { tag, idx: idx++, skip: skip && tag !== 'title', quiet };
    if (tag === 'br' && !skip) { const o = ownerOf(); if (o && blocks.has(o.idx)) blocks.get(o.idx).text += ' '; }
    if (tag === 'meta' && /^(description|og:description|og:title|twitter:title|twitter:description)$/.test(attrs.name || attrs.property || '')) {
      labels.push({ key: 'meta ' + (attrs.name || attrs.property), text: attrs.content || '', quiet: false });
    }
    if (!skip) {
      for (const [k, v] of Object.entries(attrs)) {
        if ((ATTRS.has(k) || (k.startsWith('data-') && /\p{L}{2}/u.test(v))) && v.trim()) labels.push({ key: tag + ' ' + k, text: v, quiet: parentQuiet });
      }
      if (tag === 'a' && attrs.href) { const o = ownerOf(); if (o) rec(o).links.push(attrs.href); }
      if (tag === 'input' && /^(submit|button)$/i.test(attrs.type || '') && attrs.value) labels.push({ key: 'input value', text: attrs.value, quiet });
    }
    if (!VOID.has(tag) && !raw.trim().endsWith('/')) stack.push(el);
  }
  const list = [...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b)
    .map(b => ({ ...b, text: b.text.replace(/\s+/g, ' ').trim() })).filter(b => b.text || b.links.length);
  return { blocks: list, labels };
}

// ---- 2. what has to be the same in both languages ---------------------------------------
// phone numbers count as one number whatever the spacing; 1,100 and 1 100 are 1100
const numbers = s => (s.replace(/\+\d[\d\s()-]{6,}\d/g, x => x.replace(/\D/g, '')).replace(/\b\d{1,3}(?:,\d{3})+\b/g, x => x.replace(/,/g, ''))
  .replace(/\d{1,3}(?:\u00a0\d{3})+/g, x => x.replace(/\u00a0/g, '')).match(/\d+(?:\.\d+)?/g) || []).sort();
// a Georgian ending after an address ("consult@\u2026com-\u10d6\u10d4") is not part of it
const emails = s => (s.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []).map(e => e.toLowerCase().replace(/[.-]+$/, '')).sort();
// a link to the Georgian twin counts as the same link ("./" and "./index.ka.html" are both the home page)
const link = h => h.trim().replace(/^\.\//, '').replace(/(^|\/)([\w-]+)\.ka\.html/, '$1$2.html').replace(/[?&]lang=ka\b/, '')
  .replace(/^$|\/$/, x => x + 'index.html').replace(/^\/index\.html$/, 'index.html');
const sig = b => [b.tag, numbers(b.text).join(','), emails(b.text).join(','), b.links.map(link).sort().join(' ')].join('|');
const labelSig = l => [l.key, numbers(l.text).join(',')].join('|');
const short = s => { s = s.replace(/\s+/g, ' ').trim(); return '"' + (s.length > 90 ? s.slice(0, 87) + '…' : s) + '"'; };
const GEO = /[\u10A0-\u10FF\u1C90-\u1CBF]/;
// ordinary English words (lower case) left in a text; names and lists of products are capitalised
const plain = s => s.replace(/\S+@\S+|https?:\/\/\S+|\b[\w-]+\.(?:com|ge|html)\b/g, ' ').replace(NAMES, ' ');
const latinWords = s => (plain(s).match(/(?<![A-Za-z])[a-z]{2,}/g) || []).length;
// a label (alt, placeholder, aria-label, title) is short: one English word left in it is already a miss
const anyLatin = s => (plain(s).match(/[A-Za-z]{2,}/g) || []).length;

// longest common subsequence of two lists of signatures -> pairs of matched indexes
function align(a, b) {
  const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  return pairs;
}

// the gaps between matched blocks: what only one language has, or what differs
function gaps(enList, kaList, enSig, kaSig, show) {
  const out = [];
  const pairs = align(enList.map(enSig), kaList.map(kaSig));
  let pi = 0, pj = 0;
  for (const [i, j] of [...pairs, [enList.length, kaList.length]]) {
    const en = enList.slice(pi, i), ka = kaList.slice(pj, j);
    const k = Math.min(en.length, ka.length);
    for (let x = 0; x < k; x++) out.push(`differs: English ${show(en[x])}\n           Georgian ${show(ka[x])}`);
    for (const e of en.slice(k)) out.push(`only in English: ${show(e)}`);
    for (const g of ka.slice(k)) out.push(`only in Georgian: ${show(g)}`);
    pi = i + 1; pj = j + 1;
  }
  return out;
}

export function comparePair(enFile, kaFile) {
  const en = readPage(enFile), ka = readPage(kaFile);
  const out = gaps(en.blocks, ka.blocks, sig, sig, b => `<${b.tag}> ${short(b.text)}` + (b.links.length ? ' links ' + b.links.map(link).join(' ') : ''));
  // a data-* label that only the Georgian page carries replaces an English default in the script
  // (e.g. data-label-open on the menu button), so it has no partner on the English page
  const enKeys = new Set(en.labels.map(l => l.key));
  const kaLabels = ka.labels.filter(l => !(l.key.split(' ')[1].startsWith('data-') && !enKeys.has(l.key)));
  out.push(...gaps(en.labels, kaLabels, labelSig, labelSig, l => `${l.key} ${short(l.text)}`));
  for (const b of ka.blocks) if (!b.quiet && !GEO.test(b.text) && latinWords(b.text) >= 3) out.push(`not translated on the Georgian page: <${b.tag}> ${short(b.text)}`);
  for (const l of ka.labels) {
    if (l.quiet || l.key.startsWith('meta') || GEO.test(l.text)) continue;
    const attr = l.key.split(' ')[1];
    const missed = ATTRS.has(attr) ? anyLatin(l.text) >= 1 : / /.test(l.text.trim()) && latinWords(l.text) >= 3;
    if (missed) out.push(`not translated on the Georgian page: ${l.key} ${short(l.text)}`);
  }
  for (const b of en.blocks) if (!b.quiet && GEO.test(b.text)) out.push(`Georgian text on the English page: <${b.tag}> ${short(b.text)}`);
  return out;
}

export function pairsIn(dir) {
  return fs.readdirSync(dir).filter(f => f.endsWith('.ka.html') && fs.existsSync(path.join(dir, f.replace('.ka.html', '.html'))))
    .map(f => [f.replace('.ka.html', '.html'), f]);
}

export function checkFolder(dir) {
  const problems = [];
  for (const [en, ka] of pairsIn(dir)) for (const p of comparePair(path.join(dir, en), path.join(dir, ka))) problems.push(`${en} / ${ka}: ${p}`);
  return problems;
}

// ---- 3. run on its own -------------------------------------------------------------------
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const showAt = args.indexOf('--show');
  const name = showAt >= 0 ? args.splice(showAt, 2)[1] : null;
  const dir = args[0] ? path.resolve(args[0]) : fileURLToPath(new URL('..', import.meta.url));
  if (name) {
    const base = name.replace(/(\.ka)?\.html$/, '');
    const en = readPage(path.join(dir, base + '.html')), ka = readPage(path.join(dir, base + '.ka.html'));
    const n = Math.max(en.blocks.length, ka.blocks.length);
    for (let i = 0; i < n; i++) {
      console.log(`${i + 1}. EN <${en.blocks[i]?.tag || '-'}> ${en.blocks[i]?.text || '(none)'}`);
      console.log(`${' '.repeat(String(i + 1).length)}  KA <${ka.blocks[i]?.tag || '-'}> ${ka.blocks[i]?.text || '(none)'}\n`);
    }
    process.exit(0);
  }
  const pairs = pairsIn(dir);
  const problems = checkFolder(dir);
  console.log(problems.length
    ? `Language check: ${problems.length} difference(s) in ${pairs.length} page pairs`
    : `Language check: all fine — ${pairs.length} page pairs say the same (${pairs.map(p => p[0]).join(', ')})`);
  problems.forEach(p => console.log('  - ' + p));
  process.exit(problems.length ? 1 : 0);
}
