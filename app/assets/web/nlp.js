// صدانویس — GPL-3.0-or-later. Offline Persian text tools (no AI model, no network):
// normalization, tokenization + light stemming, sentence/paragraph splitting, keywords (TF-IDF + bigrams),
// extractive summary (TextRank + centroid + keyword coverage, MMR), mind-map tree, BM25 passage search,
// word-timestamp alignment for audio sync, and search keys. Works in the WebView and in Node (for tests).
(function (root) {
'use strict';

// ---------- normalization ----------
const DIAC = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;           // harakat, superscript alef, Quranic marks, tatweel
const CHMAP = {'\u064A':'\u06CC','\u0649':'\u06CC','\u0643':'\u06A9','\u06C0':'\u0647','\u0629':'\u0647','\u06D5':'\u0647',
  '\u0623':'\u0627','\u0625':'\u0627','\u0671':'\u0627','\u0672':'\u0627','\u0673':'\u0627','\u0624':'\u0648','\u0626':'\u06CC'};
const KEYMAP = Object.assign({}, CHMAP, {'\u0622':'\u0627'});         // آ→ا only for matching keys
function digitsToAscii(s) {
  return s.replace(/[\u06F0-\u06F9]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x06F0 + 48))
          .replace(/[\u0660-\u0669]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48));
}
/** Canonical Persian text for analysis (keeps ZWNJ, آ and length-changing marks are removed). */
function normalize(s) {
  s = String(s || '').replace(/[\u064A\u0649\u0643\u06C0\u0629\u06D5\u0623\u0625\u0671\u0672\u0673\u0624\u0626]/g, c => CHMAP[c] || c);
  s = s.replace(DIAC, '');
  s = digitsToAscii(s);
  s = s.replace(/[\u200B\u200D\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  s = s.replace(/\s*\u200C\s*/g, '\u200C').replace(/\u200C{2,}/g, '\u200C');
  return s;
}
/** Matching key: normalize + no ZWNJ + آ→ا + lowercase. */
function key(s) {
  s = normalize(s).replace(/\u0622/g, '\u0627').replace(/\u200C/g, '');
  return s.toLowerCase();
}
/** Search key for archive full-text search: like key() but keeps spaces (collapsed) and drops punctuation. */
function searchKey(s) {
  return key(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// ---------- stopwords ----------
const STOP_RAW = `
و در به از که این آن را با برای تا یا هم نیز اما ولی پس اگر چون چه چرا کی کجا کو چطور چگونه آیا چند کدام چیست کیست
است هست نیست بود بودم بودی بودیم بودید بودند باشد باشم باشی باشیم باشید باشند هستم هستی هستیم هستید هستند ام ای ایم اید اند
شد شده شود شوند شدن شدند شدم شدی شدیم شدید می‌شود می‌شوند نمی‌شود میشه میشن نمیشه شو بشه بشود
کرد کرده کند کنند کردن کردند کردم کردی کردیم کنم کنی کنیم کنید کنیم می‌کند می‌کنند می‌کنم می‌کنی می‌کنیم می‌کنید نمی‌کند میکنه میکنن میکنم کن
داد داده دهد دهند دادن می‌دهد می‌دهند دارد دارند داشت داشته داشتن داریم دارید دارم داری می‌دارد نداره نداریم ندارد ندارند داره دارن
گفت گفته گوید گفتن می‌گوید می‌گویند میگه میگن بگم بگو گفتم گفتیم خواهد خواهند خواهم خواهیم خواست می‌خواهد می‌خواهم میخوام میخواد
رفت رفته رود می‌رود میره آمد آمده آید می‌آید میاد اومد اومده بیاد
توان می‌توان می‌تواند می‌توانند تواند نمی‌تواند میتونه میتونیم میتونید نمیتونه بتوان بتواند
باید نباید شاید حتما حتی فقط تنها همه همهٔ همین همان همچنین چنین چنان آنها اینها ایشان آنان اینان او وی من تو ما شما
اون این‌ها آن‌ها اینو اونو اینا اونا ازش بهش باهاش براش توش روش ش
من‌ها خود خودش خودم خودت خودمان خودتان خودشان خودشون مان تان شان
یک یه دو سه چهار پنج شش هفت هشت نه ده صد هزار میلیون اول دوم سوم چهارم پنجم ششم هفتم هشتم نهم دهم یکی دیگر دیگری دیگه بعد قبل بعدی قبلی
هر هیچ بعضی برخی بسیار خیلی زیاد کم کمی بیشتر کمتر بیش کم‌تر بیش‌تر چیز چیزی چیزها همه‌چیز
وقتی زمانی هنگامی حالا الان اکنون امروز دیروز فردا امسال پارسال هنوز دوباره باز سپس آنگاه آن‌وقت اونوقت
اینجا آنجا اینجوری اونجوری اینطور آنطور اینطوری همینطور همینجوری اینگونه آنگونه
روی زیر بالا پایین کنار پیش پشت جلو بین میان درون بیرون داخل خارج طرف سوی سمت توی تو رو
مثل مانند مثلا مثلاً یعنی واقعا واقعاً اصلا اصلاً البته شاید گویا ظاهرا ظاهراً تقریبا تقریباً کاملا کاملاً
خب خوب بله آره نه نخیر باشه چشم ممنون مرسی لطفا لطفاً سلام آقا خانم آقای
اینکه آنکه چونکه زیرا اگرچه هرچند بنابراین درنتیجه ولیکن لیکن وگرنه مگر جز به‌جز غیر بدون درباره دربارهٔ
مورد موارد طور نوع جور جوری گونه حدود حد واسه واسطه بخاطر به‌خاطر طبق براساس توسط وسیله
بر ز چو کز وز همچنان همواره هنگام زمان وقت دیگران کسی کس کسانی همه‌ی کل تمام تمامی
می نمی ها های ی تر ترین ای اش ات
این‌که آن‌که اونکه ایشون اونجا اینجام
`;
const STOP = new Set();
STOP_RAW.split(/\s+/).forEach(w => { if (w) STOP.add(key(w)); });
// weak content words: allowed in text, but poor as keywords / bigram parts
const WEAK = new Set(['بخش','بزرگ','بزرگی','کوچک','مهم','اصلی','زیادی','خوبی','بدی','جدید','سال','سالها','روز','نتیجه','موضوع','مسئله','شکل','صورت',
  'دلیل','طریق','استفاده','کمک','نیاز','اهمیت','باعث','ایجاد','عزیز','عزیزان','صحبت','بحث','توضیح','سوال','مقابله','دوستان','دوست','دانشجویان','بچه‌ها','بچه','سلام','جلسه','نکته','قسمت',
  'مقدار','تعداد','عنوان','کار','حال','واقع','اینجور','عامل','نمونه','ابتدا','پایان','آخر','اولین','دومین','سومین','آخرین','ممکن','لازم','مختلف','قابل','توجه'].map(key));
const QWORDS = new Set(['چه','چی','چرا','کی','کجا','کجاست','چطور','چگونه','آیا','چند','چندتا','کدام','کدوم','چیست','چیه','کیست','کیه','چقدر','چه‌قدر',
  'چطوری','آیا','سوال','بگو','توضیح','بده','لطفا','درباره','مورد'].map(key));

// ---------- tokenization + stemming ----------
const WORD_RE = /[\p{L}\p{N}\u200C\u0640\u064B-\u065F\u0670]+/gu;
const SUFFIX_PARTS = new Set(['ها','های','هایی','هایم','هایت','هایش','هایمان','هایتان','هایشان','ای','ی','ام','ات','اش','مان','تان','شان',
  'تر','ترین','اند','ایم','اید','یی','هام','هات','هاش','هامون','هاتون','هاشون'].map(key));
const PREFIX_PARTS = new Set(['می','نمی','همی'].map(key));
const SUFFIXES = ['هایشان','هایتان','هایمان','هایش','هایت','هایم','هایی','های','ها','ترین','ی'].map(key);
function stem(surface) {
  const n = normalize(surface).replace(/\u0622/g, '\u0627').toLowerCase();
  let parts = n.split('\u200C').filter(Boolean);
  let verb = false;
  while (parts.length > 1 && PREFIX_PARTS.has(parts[0])) { parts.shift(); verb = true; }
  while (parts.length > 1 && SUFFIX_PARTS.has(parts[parts.length - 1])) parts.pop();
  let k = parts.join('');
  if (/^\d+$/.test(k)) return {k, verb};
  for (const suf of SUFFIXES) {
    if (k.length - suf.length >= 3 && k.endsWith(suf)) {
      if (suf === 'ی' && (k.length < 5 || k.endsWith('یی'))) continue;
      k = k.slice(0, -suf.length);
      break;
    }
  }
  return {k, verb};
}
/** Tokens with offsets: {s,e,surf,k(key),st(stem),stop,verb,num}. */
function tokenize(text, base) {
  base = base || 0;
  const out = [];
  WORD_RE.lastIndex = 0;
  let m;
  while ((m = WORD_RE.exec(text))) {
    let surf = m[0], s = m.index;
    while (surf.startsWith('\u200C')) { surf = surf.slice(1); s++; }
    while (surf.endsWith('\u200C')) surf = surf.slice(0, -1);
    if (!surf) continue;
    const k = key(surf);
    if (!k) continue;
    const st = stem(surf);
    const num = /^\d+([.,]\d+)?$/.test(k);
    const stop = STOP.has(k) || STOP.has(st.k) || k.length < 2 || num;
    out.push({s: base + s, e: base + s + surf.length, surf: normalize(surf), k, st: st.k, verb: st.verb, stop, num});
  }
  return out;
}

// ---------- sentences & paragraphs ----------
const END_RE = /[.!?؟…]+["»”'\)\]]*(?=\s|$)|\n/g;
function splitSentences(text) {
  text = String(text || '');
  const sents = [];
  // paragraphs: blank lines (tinypar inserts "\n\n")
  const paras = [];
  const pre = /\n[ \t]*\n+/g;
  let last = 0, m;
  while ((m = pre.exec(text))) { if (m.index > last) paras.push([last, m.index]); last = m.index + m[0].length; }
  if (last < text.length) paras.push([last, text.length]);
  let pi = 0;
  for (const [ps, pe] of paras) {
    const ptxt = text.slice(ps, pe);
    if (!ptxt.trim()) continue;
    let start = 0;
    END_RE.lastIndex = 0;
    const pieces = [];
    while ((m = END_RE.exec(ptxt))) {
      const end = m.index + m[0].length;
      pieces.push([start, m[0] === '\n' ? m.index : end]);
      start = end;
    }
    if (start < ptxt.length) pieces.push([start, ptxt.length]);
    for (let [a, b] of pieces) {
      // trim
      while (a < b && /\s/.test(ptxt[a])) a++;
      while (b > a && /\s/.test(ptxt[b - 1])) b--;
      if (b <= a) continue;
      for (const [x, y] of splitLong(ptxt, a, b)) {
        const t = ptxt.slice(x, y);
        if (!/[\p{L}\p{N}]/u.test(t)) continue;
        sents.push({s: ps + x, e: ps + y, p: pi, text: t});
      }
    }
    pi++;
  }
  sents.forEach((s, i) => { s.i = i; s.tokens = tokenize(s.text, s.s); });
  return sents;
}
// Very long unpunctuated stretches (speech) are cut at commas, else every ~30 words.
function splitLong(t, a, b) {
  const seg = t.slice(a, b);
  const words = seg.match(/\S+/g) || [];
  if (words.length <= 45) return [[a, b]];
  const out = [];
  let cur = a, count = 0;
  const re = /\S+/g; let m;
  let lastComma = -1, lastCommaCount = 0;
  while ((m = re.exec(seg))) {
    count++;
    const wEnd = a + m.index + m[0].length;
    if (/[،,؛;:]$/.test(m[0])) { lastComma = wEnd; lastCommaCount = count; }
    if (count >= 30) {
      let cut = (lastComma > cur && lastCommaCount >= 12) ? lastComma : wEnd;
      const rest = b - cut;
      if ((t.slice(cut, b).match(/\S+/g) || []).length < 8) break;
      out.push([cur, cut]);
      cur = cut; while (cur < b && /\s/.test(t[cur])) cur++;
      count = cut === wEnd ? 0 : count - lastCommaCount;
      lastComma = -1; void rest;
    }
  }
  if (cur < b) out.push([cur, b]);
  return out;
}

// ---------- vectors ----------
function contentStems(sent) { return sent.tokens.filter(t => !t.stop).map(t => t.st); }
function buildIndex(sents) {
  const df = new Map(), docs = [];
  for (const s of sents) {
    const tf = new Map();
    for (const st of contentStems(s)) tf.set(st, (tf.get(st) || 0) + 1);
    docs.push(tf);
    for (const k of tf.keys()) df.set(k, (df.get(k) || 0) + 1);
  }
  const N = sents.length;
  const idf = k => Math.log((N + 1) / ((df.get(k) || 0) + 1)) + 1;
  const vecs = docs.map(tf => {
    const v = new Map(); let n2 = 0;
    for (const [k, c] of tf) { const w = (1 + Math.log(c)) * idf(k); v.set(k, w); n2 += w * w; }
    return {v, norm: Math.sqrt(n2) || 1};
  });
  return {df, docs, vecs, idf, N};
}
function cos(a, b) {
  if (a.v.size > b.v.size) [a, b] = [b, a];
  let d = 0; for (const [k, w] of a.v) { const x = b.v.get(k); if (x) d += w * x; }
  return d / (a.norm * b.norm);
}

// ---------- keywords ----------
function surfaceTable(sents) {
  // most frequent surface form per stem (for display)
  const m = new Map();
  for (const s of sents) for (const t of s.tokens) {
    if (t.stop) continue;
    let e = m.get(t.st); if (!e) m.set(t.st, e = new Map());
    const f = t.surf.replace(/\u200C(ها|های|هایی|ای|ی)$/, '');
    e.set(f, (e.get(f) || 0) + 1);
  }
  const best = new Map();
  for (const [st, e] of m) { let bs = '', bc = -1; for (const [f, c] of e) if (c > bc || (c === bc && f.length < bs.length)) { bs = f; bc = c; } best.set(st, bs); }
  return best;
}
function bigramsOf(sent) {
  const out = []; const tk = sent.tokens;
  for (let i = 0; i + 1 < tk.length; i++) {
    const a = tk[i], b = tk[i + 1];
    if (a.stop || b.stop || a.verb || b.verb || a.st === b.st || WEAK.has(a.k) || WEAK.has(b.k) || WEAK.has(a.st) || WEAK.has(b.st)) continue;
    // must be adjacent in text (only spaces/ZWNJ between)
    const gap = sent.text.slice(a.e - sent.s, b.s - sent.s);
    if (!/^[\s\u200C]*$/.test(gap)) continue;
    out.push({k: a.st + ' ' + b.st, surf: a.surf + ' ' + b.surf, a: a.st, b: b.st});
  }
  return out;
}
/** Keywords over a set of sentences. opts: {limit, idxSents (for idf), bigrams:true} -> [{k,label,score,count,bigram}] */
function keywords(sents, opts) {
  opts = opts || {};
  const limit = opts.limit || 12;
  const all = opts.allSents || sents;
  const N = all.length || 1;
  const df = opts.df || buildIndex(all).df;
  const surf = opts.surf || surfaceTable(all);
  const tf = new Map();
  for (const s of sents) for (const t of s.tokens) if (!t.stop && !t.verb && t.st.length >= 2) tf.set(t.st, (tf.get(t.st) || 0) + 1);
  const cand = [];
  for (const [k, c] of tf) {
    let sc = c * Math.log(1 + N / (df.get(k) || 1));
    if (k.length >= 4) sc *= 1.1;
    if (k.length <= 2) sc *= 0.6;
    if (WEAK.has(k)) sc *= 0.25;
    cand.push({k, label: surf.get(k) || k, score: sc, count: c, bigram: false});
  }
  if (opts.bigrams !== false) {
    const bc = new Map(), bsurf = new Map(), bdf = new Map();
    for (const s of sents) {
      const seen = new Set();
      for (const g of bigramsOf(s)) {
        bc.set(g.k, (bc.get(g.k) || 0) + 1);
        const e = bsurf.get(g.k) || new Map(); e.set(g.surf, (e.get(g.surf) || 0) + 1); bsurf.set(g.k, e);
        if (!seen.has(g.k)) { seen.add(g.k); bdf.set(g.k, (bdf.get(g.k) || 0) + 1); }
      }
    }
    const minC = opts.minBigram || 2;
    for (const [k, c] of bc) {
      if (c < minC && !(opts.globalBigrams && opts.globalBigrams.has(k))) continue;
      const [a, b] = k.split(' ');
      let label = '', lc = -1; for (const [f, n] of bsurf.get(k)) if (n > lc) { label = f; lc = n; }
      const sc = c * 2.2 * Math.log(1 + N / (bdf.get(k) || 1));
      cand.push({k, label, score: sc, count: c, bigram: true, parts: [a, b]});
    }
  }
  cand.sort((x, y) => y.score - x.score || y.count - x.count);
  const out = [], used = new Set();
  for (const c of cand) {
    if (out.length >= limit) break;
    if (c.bigram) {
      if (used.has(c.k)) continue;
      // a bigram replaces its unigrams already chosen
      for (let i = out.length - 1; i >= 0; i--) if (!out[i].bigram && c.parts.includes(out[i].k)) out.splice(i, 1);
      c.parts.forEach(p => used.add(p)); used.add(c.k); out.push(c);
    } else {
      if (used.has(c.k)) continue;
      used.add(c.k); out.push(c);
    }
  }
  return out;
}

// ---------- analysis (cached per text) ----------
function analyze(text) {
  const sents = splitSentences(text);
  const idx = buildIndex(sents);
  const surf = surfaceTable(sents);
  const kws = keywords(sents, {limit: 20, df: idx.df, surf});
  // TextRank
  const N = sents.length;
  const pr = new Array(N).fill(1 / Math.max(N, 1));
  if (N > 1) {
    const W = []; const outSum = new Array(N).fill(0);
    for (let i = 0; i < N; i++) { W.push([]); }
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
      const w = cos(idx.vecs[i], idx.vecs[j]);
      if (w > 0.03) { W[i].push([j, w]); W[j].push([i, w]); outSum[i] += w; outSum[j] += w; }
    }
    for (let it = 0; it < 40; it++) {
      const nx = new Array(N).fill((1 - 0.85) / N);
      for (let i = 0; i < N; i++) { if (!outSum[i]) continue; for (const [j, w] of W[i]) nx[j] += 0.85 * pr[i] * w / outSum[i]; }
      let diff = 0; for (let i = 0; i < N; i++) { diff += Math.abs(nx[i] - pr[i]); pr[i] = nx[i]; }
      if (diff < 1e-6) break;
    }
  }
  // centroid
  const cen = new Map(); idx.vecs.forEach(v => { for (const [k, w] of v.v) cen.set(k, (cen.get(k) || 0) + w / v.norm); });
  let cn = 0; for (const w of cen.values()) cn += w * w; const centroid = {v: cen, norm: Math.sqrt(cn) || 1};
  const kwW = new Map(); kws.forEach((k, r) => { const w = 1 / (1 + r * 0.25); if (k.bigram) k.parts.forEach(p => kwW.set(p, Math.max(kwW.get(p) || 0, w))); else kwW.set(k.k, Math.max(kwW.get(k.k) || 0, w)); });
  const raw = sents.map((s, i) => {
    const cs = contentStems(s);
    let kwc = 0; new Set(cs).forEach(k => { kwc += kwW.get(k) || 0; });
    return {pr: pr[i], cent: cos(idx.vecs[i], centroid), kw: kwc / Math.sqrt(cs.length + 1), n: cs.length, words: s.tokens.length};
  });
  const mx = f => Math.max(1e-9, ...raw.map(f));
  const mPr = mx(r => r.pr), mCe = mx(r => r.cent), mKw = mx(r => r.kw);
  const firstOfPara = new Set(); let lastP = -1; sents.forEach(s => { if (s.p !== lastP) { firstOfPara.add(s.i); lastP = s.p; } });
  sents.forEach((s, i) => {
    const r = raw[i];
    let sc = 0.45 * r.pr / mPr + 0.30 * r.cent / mCe + 0.25 * r.kw / mKw;
    if (r.n < 3) sc *= 0.35; else if (r.n < 5) sc *= 0.75;
    if (r.words > 45) sc *= 0.85;
    if (i === 0) sc *= 1.12; else if (firstOfPara.has(i)) sc *= 1.05;
    s.score = sc;
  });
  const paraCount = sents.length ? sents[sents.length - 1].p + 1 : 0;
  return {text, sents, idx, surf, kws, paraCount};
}

// ---------- summary ----------
/** mode: 'short' | 'medium' | 'bullets'. Returns {sents:[sentence objects in text order], all: boolean} */
function summarize(an, mode) {
  const S = an.sents, N = S.length;
  if (N <= 3) return {sents: S.slice(), all: true};
  let k;
  if (mode === 'short') k = Math.max(2, Math.min(5, Math.round(N * 0.12)));
  else if (mode === 'medium') k = Math.max(3, Math.min(14, Math.round(N * 0.28)));
  else k = Math.max(3, Math.min(12, Math.round(N * 0.22)));
  const order = S.slice().sort((a, b) => b.score - a.score);
  const chosen = [];
  const tooSimilar = s => chosen.some(c => cos(an.idx.vecs[c.i], an.idx.vecs[s.i]) > 0.6);
  if (mode === 'bullets') {
    // coverage: best sentence of each section first
    const secs = sections(an);
    const firsts = secs.map(sec => sec.sents.slice().sort((a, b) => b.score - a.score)[0]).filter(Boolean)
      .sort((a, b) => b.score - a.score);
    for (const s of firsts) { if (chosen.length >= k) break; if (s.tokens.filter(t => !t.stop).length >= 3 && !tooSimilar(s)) chosen.push(s); }
  }
  for (const s of order) {
    if (chosen.length >= k) break;
    if (chosen.includes(s)) continue;
    if (tooSimilar(s)) continue;
    chosen.push(s);
  }
  chosen.sort((a, b) => a.i - b.i);
  return {sents: chosen, all: false};
}

// ---------- sections (for the mind map / bullets) ----------
function sections(an) {
  if (an._sections) return an._sections;
  const S = an.sents, N = S.length;
  let groups = [];
  for (const s of S) { (groups[s.p] = groups[s.p] || []).push(s); }
  groups = groups.filter(g => g && g.length);
  const vecOf = g => { const v = new Map(); let n2 = 0; g.forEach(s => { for (const [k, w] of an.idx.vecs[s.i].v) v.set(k, (v.get(k) || 0) + w); }); for (const w of v.values()) n2 += w * w; return {v, norm: Math.sqrt(n2) || 1}; };
  if (groups.length < 2 && N >= 6) {
    // no paragraph breaks: TextTiling-lite on sentence windows
    const want = Math.max(2, Math.min(7, Math.round(N / 6)));
    const gaps = [];
    for (let i = 1; i < N; i++) {
      const L = vecOf(S.slice(Math.max(0, i - 2), i)), R = vecOf(S.slice(i, Math.min(N, i + 2)));
      gaps.push({i, sim: cos(L, R)});
    }
    const minSize = Math.max(2, Math.floor(N / (want * 2)));
    const cuts = [];
    for (const g of gaps.slice().sort((a, b) => a.sim - b.sim)) {
      if (cuts.length >= want - 1) break;
      if (g.i < minSize || N - g.i < minSize) continue;
      if (cuts.some(c => Math.abs(c - g.i) < minSize)) continue;
      cuts.push(g.i);
    }
    cuts.sort((a, b) => a - b);
    groups = []; let st = 0; for (const c of cuts.concat([N])) { groups.push(S.slice(st, c)); st = c; }
  }
  // too many: merge the most similar neighbours (tiny ones first)
  while (groups.length > 8) {
    let best = -1, bs = -1;
    for (let i = 0; i + 1 < groups.length; i++) {
      const size = groups[i].length + groups[i + 1].length;
      const sim = cos(vecOf(groups[i]), vecOf(groups[i + 1])) + 1.5 / size;
      if (sim > bs) { bs = sim; best = i; }
    }
    groups.splice(best, 2, groups[best].concat(groups[best + 1]));
  }
  // section-level keywords: sections are the documents
  const secDf = new Map();
  const secTf = groups.map(g => { const tf = new Set(); g.forEach(s => contentStems(s).forEach(k => tf.add(k))); tf.forEach(k => secDf.set(k, (secDf.get(k) || 0) + 1)); return tf; });
  void secTf;
  const gb = new Set(an.kws.filter(k => k.bigram).map(k => k.k));
  const gk = new Set(an.kws.slice(0, 12).map(k => k.k));
  const out = groups.map((g, gi) => {
    const kws = keywords(g, {limit: 5, allSents: an.sents, df: an.idx.df, surf: an.surf, minBigram: 2, globalBigrams: gb});
    // re-rank by how specific each keyword is to this section
    const G = groups.length;
    kws.forEach(k => { const d = k.bigram ? Math.min(...k.parts.map(p => secDf.get(p) || 1)) : (secDf.get(k.k) || 1); k.sscore = k.score * (0.6 + Math.log(1 + G / d)) * (gk.has(k.k) ? 1.4 : 1); });
    kws.sort((a, b) => b.sscore - a.sscore);
    return {i: gi, sents: g, kws};
  });
  an._sections = out;
  return out;
}

// ---------- mind map tree ----------
function shortLabel(t, maxWords) {
  const w = t.replace(/\s+/g, ' ').trim().split(' ');
  return w.length <= maxWords ? w.join(' ') : w.slice(0, maxWords).join(' ') + '…';
}
const DEFAULT_TITLE = /^(voice|audio|rec|record|ضبط|aud|vid|video|ptt|file|فایل|سند|note|یادداشت)[\s_\-\d.:()]*|\.(ogg|oga|opus|mp3|m4a|wav|mp4|aac|amr|webm|3gp|flac)$|^[\d\s_\-.:()]+$/i;
/** -> {label, kind:'root', children:[{label, kind:'branch', s:sentIdx, children:[{label, full, kind:'leaf', s}]}]} */
function mindmap(an, title) {
  const secs = sections(an);
  let rootLabel = '';
  const t = (title || '').replace(/\.[a-z0-9]{2,4}$/i, '').trim();
  if (t && !DEFAULT_TITLE.test(title || '') && t.length <= 40) rootLabel = t;
  const usedLabels = new Set();
  if (!rootLabel && an.kws.length) {
    // main keyword: strong AND spread over many sections
    const cov = k => secs.filter(sec => sec.sents.some(s => { const st = s.tokens.map(x => x.st); return k.bigram ? st.some((x, i) => x === k.parts[0] && st[i + 1] === k.parts[1]) : st.includes(k.k); })).length;
    // topics are usually announced at the start (e.g. «امروز درباره … صحبت می‌کنیم»)
    const head = an.sents.slice(0, Math.max(3, Math.round(an.sents.length * 0.15)));
    const early = k => head.some(s => { const st = s.tokens.map(x => x.st); return k.bigram ? st.some((x, i) => x === k.parts[0] && st[i + 1] === k.parts[1]) : st.includes(k.k); });
    let best = null, bs = -1;
    for (const k of an.kws.slice(0, 10)) { const sc = k.score * cov(k) * (k.bigram ? 1.6 : 1) * (early(k) ? 1.5 : 1); if (sc > bs) { bs = sc; best = k; } }
    rootLabel = best.label; usedLabels.add(best.k);
  }
  if (!rootLabel) rootLabel = t || 'متن';
  const root = {label: rootLabel, kind: 'root', s: 0, children: []};
  usedLabels.add(key(rootLabel));
  for (const sec of secs) {
    const labs = [];
    const fresh = sec.kws.filter(k => !usedLabels.has(k.k) && !usedLabels.has(key(k.label)));
    for (const k of (fresh.length ? fresh : sec.kws)) {
      const kk = key(k.label);
      if (labs.some(l => key(l.label).includes(kk) || kk.includes(key(l.label)))) continue;
      labs.push(k);
      if (labs.length >= (k.bigram || labs[0].bigram ? 1 : 2)) break;
    }
    labs.forEach(l => { usedLabels.add(l.k); usedLabels.add(key(l.label)); });
    if (!labs.length) labs.push({label: shortLabel(sec.sents[0].text, 3)});
    const branch = {label: labs.map(l => l.label).join(' · '), kind: 'branch', s: sec.sents[0].i, children: []};
    const top = sec.sents.filter(s => s.tokens.filter(x => !x.stop).length >= 3).sort((a, b) => b.score - a.score)
      .slice(0, sec.sents.length >= 6 ? 3 : 2).sort((a, b) => a.i - b.i);
    for (const s of (top.length ? top : sec.sents.slice(0, 1))) branch.children.push({label: shortLabel(s.text, 9), full: s.text, kind: 'leaf', s: s.i});
    root.children.push(branch);
  }
  return root;
}

// ---------- BM25 question search ----------
function bm25(an, question, opts) {
  opts = opts || {};
  const S = an.sents, N = S.length;
  const qtoks = tokenize(question);
  let q = qtoks.filter(t => !t.stop && !QWORDS.has(t.k));
  if (!q.length) q = qtoks.filter(t => !QWORDS.has(t.k) && !t.num && t.k.length >= 2);
  const terms = [...new Set(q.map(t => t.st))];
  if (!terms.length || !N) return {terms: [], results: []};
  const docs = S.map(s => s.tokens.map(t => t.st));
  const avg = docs.reduce((a, d) => a + d.length, 0) / N || 1;
  const vocab = new Set(); docs.forEach(d => d.forEach(x => vocab.add(x)));
  // each query term matches exact stems, and (weaker) prefix-related stems
  const match = new Map();
  for (const t of terms) {
    const m = new Map([[t, 1]]);
    if (t.length >= 3) for (const v of vocab) if (v !== t && (v.startsWith(t) || t.startsWith(v)) && Math.min(v.length, t.length) >= 3 && Math.abs(v.length - t.length) <= 3) m.set(v, 0.5);
    match.set(t, m);
  }
  const k1 = 1.4, b = 0.75;
  const df = new Map();
  for (const t of terms) { let c = 0; const m = match.get(t); docs.forEach(d => { if (d.some(x => m.has(x))) c++; }); df.set(t, c); }
  const scores = docs.map((d, i) => {
    let sc = 0; const hit = new Set();
    for (const t of terms) {
      const m = match.get(t); let f = 0;
      for (const x of d) { const w = m.get(x); if (w) f += w; }
      if (!f) continue;
      hit.add(t);
      const n = df.get(t);
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      sc += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avg));
    }
    // phrase bonus: consecutive query terms consecutive in the sentence
    if (hit.size >= 2) {
      for (let j = 0; j + 1 < terms.length; j++) {
        const a = match.get(terms[j]), c = match.get(terms[j + 1]);
        for (let x = 0; x + 1 < d.length; x++) if (a.has(d[x]) && c.has(d[x + 1])) { sc *= 1.2; break; }
      }
      sc *= 1 + 0.15 * (hit.size - 1);
    }
    return {i, score: sc, hit};
  });
  // raw-phrase bonus (stopwords included, e.g. «جلسه بعد»)
  const qk = qtoks.filter(t => !QWORDS.has(t.k)).map(t => t.k);
  if (qk.length >= 2) S.forEach((s, i) => {
    if (!scores[i].score) return;
    const ks = s.tokens.map(t => t.k); let n = 0;
    for (let j = 0; j + 1 < qk.length; j++) for (let x = 0; x + 1 < ks.length; x++) if (ks[x] === qk[j] && ks[x + 1] === qk[j + 1]) { n++; break; }
    if (n) scores[i].score *= Math.pow(1.25, Math.min(n, 2));
  });
  // light context smoothing so a passage of related neighbours ranks up
  const sm = scores.map((r, i) => ({i, hit: r.hit, score: r.score + 0.15 * ((scores[i - 1] || {score: 0}).score + (scores[i + 1] || {score: 0}).score) * (r.score > 0 ? 1 : 0)}));
  const ranked = sm.filter(r => r.score > 0).sort((a, b) => b.score - a.score);
  const limit = opts.limit || 5;
  const top = ranked[0] ? ranked[0].score : 1;
  const results = [], used = new Set();
  for (const r of ranked) {
    if (results.length >= limit) break;
    if (used.has(r.i)) continue;
    // passage = the hit sentence plus an adjacent hit sentence, if any
    const ids = [r.i];
    for (const nb of [r.i - 1, r.i + 1]) if (nb >= 0 && nb < N && !used.has(nb) && scores[nb].score > 0.5 * scores[r.i].score) ids.push(nb);
    ids.sort((a, b) => a - b); ids.forEach(x => used.add(x));
    results.push({sents: ids, score: r.score, rel: r.score / top, hit: [...r.hit]});
  }
  const matchAll = new Map(); for (const t of terms) for (const [v, w] of match.get(t)) matchAll.set(v, Math.max(matchAll.get(v) || 0, w));
  return {terms, match: matchAll, results};
}

// ---------- audio sync: map word timestamps onto (possibly edited) text ----------
function joinWords(ws) {
  // same as v1: words -> text, plus each word's [start,end) char range
  let s = ''; const ranges = [];
  for (const w of ws || []) {
    const t = String(w.text == null ? (w[0] || '') : w.text);
    const join = w.join != null ? w.join : w[3];
    let a;
    if (!s) { const tt = t.replace(/^\n+/, ''); a = 0; s = tt; ranges.push([a, s.length]); continue; }
    if (join || /^\n/.test(t) || /\n$/.test(s)) { a = s.length; s += t; }
    else { s += ' '; a = s.length; s += t; }
    ranges.push([a, s.length]);
  }
  return {text: s, ranges};
}
function wordStart(w) { return w.start != null ? w.start : w[1]; }
/** For each sentence of `an`, the time (s) it starts at in the audio, or null. */
function sentenceTimes(an, words) {
  if (!words || !words.length) return null;
  // original token stream with times
  const orig = [];
  for (const w of words) { const t = String(w.text == null ? w[0] : w.text); const st = wordStart(w); for (const tk of tokenize(t)) orig.push({k: tk.k, t: st}); }
  const ed = []; an.sents.forEach(s => s.tokens.forEach(tk => ed.push({k: tk.k, si: s.i, t: null})));
  let i = 0, j = 0; const W = 40;
  while (i < orig.length && j < ed.length) {
    if (orig[i].k === ed[j].k) { ed[j].t = orig[i].t; i++; j++; continue; }
    let found = null;
    for (let d = 1; d <= W && !found; d++) for (let di = 0; di <= d; di++) {
      const dj = d - di;
      const a = i + di, b = j + dj;
      if (a < orig.length && b < ed.length && orig[a].k === ed[b].k &&
          (a + 1 >= orig.length || b + 1 >= ed.length || orig[a + 1].k === ed[b + 1].k)) { found = [di, dj]; break; }
    }
    if (found) { i += found[0]; j += found[1]; } else { j++; }
  }
  const times = an.sents.map(() => null);
  for (const e of ed) if (e.t != null && times[e.si] == null) times[e.si] = e.t;
  // fill gaps monotonically
  let prev = 0;
  for (let k = 0; k < times.length; k++) { if (times[k] == null || times[k] < prev) times[k] = times[k] == null ? null : prev; if (times[k] != null) prev = times[k]; }
  for (let k = 0; k < times.length; k++) if (times[k] == null) { let n = k + 1; while (n < times.length && times[n] == null) n++; times[k] = k === 0 ? 0 : times[k - 1]; void n; }
  return times;
}

const api = {normalize, key, searchKey, tokenize, stem, splitSentences, analyze, keywords, summarize, sections, mindmap, bm25,
  joinWords, sentenceTimes, STOP, digitsToAscii, shortLabel};
root.NLP = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
