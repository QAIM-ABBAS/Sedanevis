// صدانویس — GPL-3.0-or-later. On-device AI (LLM) features: prompts, chunked map-reduce summary, JSON mind map with
// grammar + validation/repair, grounded Q&A over BM25 passages, text actions, title suggestion, chat with attachments,
// and a small safe Markdown renderer. Engine-agnostic: AI.setEngine({...}) is given the Android bridge in the app and
// the llama.cpp host CLI in desktop tests (test/ai_test.js). Depends on NLP (nlp.js).
(function (root) {
'use strict';
const NLP = root.NLP || (typeof require !== 'undefined' ? require('./nlp.js') : null);

const SYS = 'تو دستیار هوشمند اپ «صدانویس» هستی که روی خود گوشی و بدون اینترنت اجرا می‌شود. ' +
  'همیشه به زبان فارسی معیار، روشن، دقیق و مختصر جواب بده، مگر این‌که کاربر صریحاً زبان دیگری بخواهد. ' +
  'چیزی را که نمی‌دانی از خودت نساز.';

let E = null;   // engine
const AI = {SYS};
AI.setEngine = e => { E = e; };
AI.engine = () => E;
AI.ready = () => !!(E && E.available && E.available());

// ---------- prompt formatting ----------
// ChatML (Qwen). Qwen3 hybrid (thinking) models get an empty think block = non-thinking mode (same as the official
// chat template with enable_thinking=false). 2507 Instruct models have no thinking mode.
function chatml(msgs, think) {
  let p = '';
  for (const m of msgs) p += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
  p += '<|im_start|>assistant\n';
  if (think) p += '<think>\n\n</think>\n\n';
  return p;
}
AI.format = function (msgs) {
  const info = (E && E.info && E.info()) || {};
  if (info.template && info.template !== 'chatml' && E.format) {
    const p = E.format(msgs);
    if (p) return p;
  }
  return chatml(msgs, info.think !== false);
};
// strip <think>…</think> (also an unterminated one while streaming)
function stripThink(t) {
  t = t.replace(/<think>[\s\S]*?<\/think>\s*/g, '');
  const i = t.indexOf('<think>');
  if (i >= 0) t = t.slice(0, i);
  return t.replace(/^\s+/, '');
}
AI.stripThink = stripThink;

// ---------- token budget ----------
function count(text) {
  if (E && E.count) { const n = E.count(text); if (typeof n === 'number' && n >= 0) return n; }
  return Math.ceil(text.length / 1.7);   // measured: Qwen3 tokenizer ≈ 1.75 chars/token on Persian
}
AI.count = count;
const nCtx = () => (E && E.nCtx && E.nCtx()) || 4096;

// ---------- generation ----------
let genSeq = 0;
/** msgs: [{role, content}], opts: {max, temp, grammar, onText(fullTextSoFar), ...} → Promise<{text, stats}> */
AI.run = function (msgs, opts) {
  opts = opts || {};
  if (!E) return Promise.reject(new Error('no engine'));
  const prompt = AI.format([{role: 'system', content: opts.system || SYS}].concat(msgs));
  const params = {
    max_tokens: opts.max || 512, temp: opts.temp != null ? opts.temp : 0.6, top_p: opts.top_p || 0.8,
    top_k: opts.top_k || 20, repeat: opts.repeat || 1.08, repeat_last: 192, presence: opts.presence || 0
  };
  if (opts.grammar) params.grammar = opts.grammar;
  if (opts.seed != null) params.seed = opts.seed;
  let raw = '';
  const my = ++genSeq;
  return E.generate(prompt, params, piece => {
    raw += piece;
    if (opts.onText && my === genSeq) opts.onText(stripThink(raw));
  }).then(r => ({text: stripThink(raw).trim(), raw, stats: r && r.stats ? r.stats : r}));
};
AI.cancel = () => { if (E && E.cancel) E.cancel(); };

// ---------- chunking ----------
/** Split text into chunks of at most maxTok tokens on sentence (then paragraph) boundaries. */
function chunks(text, maxTok) {
  if (count(text) <= maxTok) return [text];
  const sents = NLP.splitSentences(text).map(s => text.slice(s.s, s.e));
  const out = []; let cur = '', curN = 0;
  for (const s of sents) {
    const n = count(s) + 1;
    if (curN + n > maxTok && cur) { out.push(cur.trim()); cur = ''; curN = 0; }
    if (n > maxTok) {   // a single huge "sentence" (no punctuation): hard split by words
      const w = s.split(/\s+/); let part = '';
      for (const x of w) { if (count(part + ' ' + x) > maxTok && part) { out.push(part.trim()); part = ''; } part += ' ' + x; }
      cur = part; curN = count(part); continue;
    }
    cur += (cur ? ' ' : '') + s; curN += n;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
AI.chunks = chunks;
// room for the input of one call: context - expected output - prompt overhead
const inputBudget = (outTok) => Math.max(600, nCtx() - outTok - 350);

// ---------- summary (map-reduce) ----------
const SUM_STYLE = {
  short: {label: 'کوتاه', ins: 'یک خلاصهٔ کوتاه در ۲ تا ۳ جمله بنویس.', max: 220},
  medium: {label: 'متوسط', ins: 'یک خلاصهٔ روان در یک پاراگراف (حدود ۵ تا ۷ جمله) بنویس.', max: 450},
  bullets: {label: 'نکته‌وار', ins: 'مهم‌ترین نکته‌ها را به صورت فهرست بنویس؛ هر نکته در یک خط که با «- » شروع شود، حداکثر ۸ نکته.', max: 500},
  notes: {label: 'جزوه', ins: 'یک جزوهٔ درسی مرتب بنویس: چند عنوان کوتاه که هر کدام با «## » شروع شود و زیر هر عنوان نکته‌ها با «- »؛ در پایان، عنوان «## اصطلاحات کلیدی» و زیر آن مفاهیم مهم با توضیح یک‌خطی.', max: 900}
};
AI.SUM_STYLE = SUM_STYLE;
/** opts: {style, onText, onStage(text, p)} */
AI.summarize = async function (text, opts) {
  opts = opts || {};
  const st = SUM_STYLE[opts.style] || SUM_STYLE.medium;
  const budget = inputBudget(st.max);
  let parts = chunks(text, budget);
  // map: notes per chunk (only when the text does not fit one call)
  let level = 0;
  while (parts.length > 1) {
    level++;
    const notes = [];
    for (let i = 0; i < parts.length; i++) {
      if (opts.onStage) opts.onStage(`خواندن بخش ${fa(i + 1)} از ${fa(parts.length)}…`, i / parts.length);
      const r = await AI.run([{role: 'user', content:
        'متن زیر بخشی از رونوشت یک صوت (مثلاً کلاس یا جلسه) است. نکته‌ها، عددها و نتیجه‌های اصلی همین بخش را در چند جملهٔ کوتاه فارسی بنویس. فقط از خود متن استفاده کن.\n\nمتن:\n' + parts[i]}],
        {max: 300, temp: 0.3});
      if (r.stats && r.stats.stop === 'cancel') throw new Error('cancel');
      notes.push(r.text);
    }
    const joined = notes.join('\n');
    parts = chunks(joined, budget);
    if (level > 3) { parts = [joined.slice(0, budget * 2)]; break; }
  }
  if (opts.onStage) opts.onStage('نوشتن چکیده…', 0.9);
  const src = parts[0];
  // the text comes first and the instruction last: consecutive actions on the same text reuse the KV cache
  const r = await AI.run([{role: 'user', content: textFirst(src, (level ? 'متن بالا یادداشت‌های بخش‌های پشت‌سرهم یک رونوشت صوتی است. ' : '') +
    st.ins + ' فقط از اطلاعات همین متن استفاده کن و چیزی اضافه نکن. فقط خود خلاصه را بنویس.')}],
    {max: st.max, temp: 0.3, onText: opts.onText});
  return {text: cleanOut(r.text), stats: r.stats, chunks: level ? 'map-reduce' : 'single'};
};
function textFirst(src, ins) { return 'متن (رونوشت یک فایل صوتی، مثلاً کلاس یا جلسه):\n«««\n' + src + '\n»»»\n\n' + ins; }
AI.textFirst = textFirst;
function cleanOut(t) {
  return t.replace(/^\s*(«««|»»»)\s*$/gm, '').replace(/^(خلاصه|چکیده|پاسخ|کتابی کن)\s*[:：]\s*/u, '').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- mind map (strict JSON) ----------
// GBNF: root {"title": str, "children": [branch, ...]} ; branch {"title": str, "children": [leaf, ...]} ; leaf {"title": str}
AI.MAP_GRAMMAR = String.raw`root ::= "{" ws "\"title\":" ws str "," ws "\"children\":" ws "[" ws branch (ws "," ws branch){1,7} ws "]" ws "}"
branch ::= "{" ws "\"title\":" ws str "," ws "\"children\":" ws "[" ws leaf (ws "," ws leaf){0,4} ws "]" ws "}"
leaf ::= "{" ws "\"title\":" ws str ws "}"
str ::= "\"" char{1,70} "\""
char ::= [^"\\\x00-\x1F] | "\\" ["\\/nt]
ws ::= [ \t\n]{0,2}`;
/** Validate / repair an AI mind-map object → {label, kind, s, children} tree for mindmap.js, or null. */
function toTree(obj, an, title) {
  if (!obj || typeof obj !== 'object') return null;
  const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[-–•\d.)\s]+/, '').trim().slice(0, 80);
  const kidsOf = o => Array.isArray(o.children) ? o.children : Array.isArray(o.c) ? o.c : Array.isArray(o.nodes) ? o.nodes : [];
  const titleOf = o => typeof o === 'string' ? o : (o && (o.title || o.label || o.name || o.t)) || '';
  const locate = label => {   // jump target: the sentence that best matches the node label
    if (!an || !an.sents.length) return 0;
    const r = NLP.bm25(an, label, {limit: 1});
    return r.results.length ? r.results[0].sents[0] : 0;
  };
  const rootLabel = clean(titleOf(obj)) || clean(title) || 'متن';
  const seen = new Set();
  const root = {label: rootLabel, kind: 'root', s: 0, children: [], ai: true};
  for (const b of kidsOf(obj).slice(0, 8)) {
    const bl = clean(titleOf(b));
    if (!bl || seen.has(bl)) continue; seen.add(bl);
    const br = {label: bl, kind: 'branch', s: locate(bl), children: []};
    for (const l of kidsOf(b || {}).slice(0, 6)) {
      const ll = clean(titleOf(l));
      if (!ll || seen.has(ll)) continue; seen.add(ll);
      br.children.push({label: ll, full: ll, kind: 'leaf', s: locate(bl + ' ' + ll)});
      // deeper levels (not produced with the grammar): flatten into the leaf list
      for (const d of kidsOf(l || {}).slice(0, 3)) { const dl = clean(titleOf(d)); if (dl && !seen.has(dl)) { seen.add(dl); br.children.push({label: dl, full: dl, kind: 'leaf', s: locate(dl)}); } }
    }
    root.children.push(br);
  }
  return root.children.length >= 2 ? root : null;
}
/** Best-effort JSON parse: strips fences/prose, closes unbalanced brackets of a truncated output. */
function parseLoose(t) {
  t = String(t || '').replace(/```(?:json)?/g, '');
  const a = t.indexOf('{'); if (a < 0) return null;
  t = t.slice(a);
  try { return JSON.parse(t); } catch (e) { /* repair below */ }
  const b = t.lastIndexOf('}'); if (b > 0) { try { return JSON.parse(t.slice(0, b + 1)); } catch (e) { /* continue */ } }
  // close a truncated document
  let s = t, inStr = false, esc = false; const st = [];
  for (const ch of s) {
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '{' || ch === '[') st.push(ch); else if (ch === '}' || ch === ']') st.pop();
  }
  if (inStr) s += '"';
  s = s.replace(/,\s*$/, '').replace(/,\s*"[^"]*"\s*:?\s*$/, '');
  while (st.length) s += st.pop() === '{' ? '}' : ']';
  try { return JSON.parse(s); } catch (e) { return null; }
}
AI.parseLoose = parseLoose;
AI.toTree = toTree;
/** opts: {source: 'text'|'summary', summary, title, an, onStage} → {tree, json, tries} ; tree null = use the extractive map */
AI.mindmap = async function (text, opts) {
  opts = opts || {};
  const an = opts.an || NLP.analyze(text);
  let src = opts.source === 'summary' && opts.summary ? opts.summary : text;
  const budget = inputBudget(700);
  if (count(src) > budget) {
    // too long for one call: use a bullet summary of the whole text (map-reduce) as the source
    if (opts.onStage) opts.onStage('متن بلند است؛ اول چکیده گرفته می‌شود…', 0.1);
    src = (await AI.summarize(text, {style: 'bullets', onStage: opts.onStage})).text;
  }
  const ask = textFirst(src, 'از متن بالا یک نمودار ذهنی بساز و فقط JSON برگردان، با این ساختار:\n' +
    '{"title": "موضوع اصلی", "children": [{"title": "شاخهٔ اصلی", "children": [{"title": "نکتهٔ کوتاه"}]}]}\n' +
    'قواعد: ۳ تا ۶ شاخهٔ اصلی؛ زیر هر شاخه ۲ تا ۴ نکته؛ هر عنوان حداکثر ۸ کلمه و به فارسی؛ فقط از مطالب خود متن.');
  let last = '';
  for (let tryN = 1; tryN <= 2; tryN++) {
    if (opts.onStage) opts.onStage(tryN === 1 ? 'ساختن نمودار…' : 'تلاش دوباره برای نمودار…', 0.5);
    const r = await AI.run([{role: 'user', content: ask}], {max: 700, temp: tryN === 1 ? 0.3 : 0.15, grammar: AI.MAP_GRAMMAR, repeat: 1.0, seed: tryN * 7});
    if (r.stats && r.stats.stop === 'cancel') throw new Error('cancel');
    last = r.text;
    const tree = toTree(parseLoose(r.text), an, opts.title);
    if (tree) return {tree, json: r.text, tries: tryN, stats: r.stats};
  }
  return {tree: null, json: last, tries: 2};
};

// ---------- grounded Q&A ----------
const NOT_FOUND = 'پاسخ این سوال در متن نیامده است.';
AI.NOT_FOUND = NOT_FOUND;
const faN = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
const fa = faN;
/** → {answer, passages:[{n, sents, text}], found:boolean} */
AI.ask = async function (an, question, opts) {
  opts = opts || {};
  const r = NLP.bm25(an, question, {limit: 4});
  const passages = r.results.map((x, k) => ({n: k + 1, sents: x.sents, rel: x.rel, text: x.sents.map(i => an.sents[i].text).join(' ')}));
  if (!passages.length) return {answer: NOT_FOUND, passages, found: false};
  // widen each passage by one sentence on each side for context (cheap, helps small models)
  const ctxOf = p => { const a = Math.max(0, p.sents[0] - 1), b = Math.min(an.sents.length - 1, p.sents[p.sents.length - 1] + 1); const ids = []; for (let i = a; i <= b; i++) ids.push(i); return ids.map(i => an.sents[i].text).join(' '); };
  let block = passages.map(p => `[${fa(p.n)}] ${ctxOf(p)}`).join('\n\n');
  const budget = inputBudget(400);
  while (count(block) > budget && passages.length > 1) { passages.pop(); block = passages.map(p => `[${fa(p.n)}] ${ctxOf(p)}`).join('\n\n'); }
  // question first, then the passages: small models answer more reliably than with a long instruction up front
  const res = await AI.run([{role: 'user', content:
    'سوال: ' + question + '\n\nبخش‌های شماره‌دار از متن یک فایل صوتی:\n\n' + block +
    '\n\nجواب سوال بالا را در این بخش‌ها پیدا کن و کوتاه و دقیق به فارسی بنویس؛ بعد از جواب، شمارهٔ بخشی را که جواب از آن آمده در کروشه بیاور، مثل [۱]. ' +
    `فقط اگر هیچ‌کدام از بخش‌ها دربارهٔ این سوال چیزی نگفته‌اند، بنویس: «${NOT_FOUND}»`}],
  {max: 350, temp: 0.2, onText: opts.onText});
  const raw = cleanOut(res.text);
  const found = !raw.includes('در متن نیامده') && !/^نمی‌?دانم/.test(raw);
  const cited = new Set(); (raw.match(/\[([۰-۹0-9]+)\]/g) || []).forEach(m => cited.add(+NLP.digitsToAscii(m.slice(1, -1))));
  // drop the small model's meta lines («جواب این سوال در بخش [۱] آمده است») and fold their citations into the answer
  let ans = raw.split('\n').filter(l => !(found && /^\s*(جواب|پاسخ)(\s+(این|به این))?(\s+سوال)?\s+در\s+بخش/.test(l))).join('\n')
    .replace(/^\s*(جواب|پاسخ)\s*[:：]\s*/gm, '').trim();
  if (found && cited.size && !/\[[۰-۹0-9]+\]/.test(ans)) ans += ' ' + [...cited].sort().map(n => `[${fa(n)}]`).join(' ');
  if (!ans) ans = raw;
  passages.forEach(p => { p.cited = cited.has(p.n); });
  return {answer: ans, passages, found, stats: res.stats};
};

// ---------- text actions ----------
const ACTIONS = {
  fix: {label: 'درست کردن نگارش و علائم', icon: '✎', rewrite: true,
    ins: 'علائم نگارشی (نقطه، ویرگول، علامت سوال) و غلط‌های املایی و تایپی متن زیر را درست کن و نیم‌فاصله‌ها را رعایت کن. کلمه‌ها و معنی را تغییر نده و چیزی اضافه یا کم نکن. فقط متن اصلاح‌شده را بنویس.'},
  formal: {label: 'تبدیل گفتاری به نوشتاری رسمی', icon: '✍', rewrite: true, prefix: 'کتابی کن: ',
    system: 'تو ویراستار زبان فارسی هستی. متن محاوره‌ای (شکسته) را بدون کم و زیاد کردن مطلب، به فارسی معیار و کتابی بازنویسی می‌کنی و فقط متن بازنویسی‌شده را می‌نویسی.',
    shots: [['خب ببینید، این کتابا رو باید تا هفته بعد بخونین.', 'این کتاب‌ها را باید تا هفتهٔ بعد بخوانید.'],
            ['مردم دارن آب رو هدر میدن چون قیمتش ارزونه.', 'مردم آب را هدر می‌دهند، زیرا قیمت آن ارزان است.'],
            ['اگه بارون نیاد، دریاچه‌ها خشک میشن دیگه.', 'اگر باران نبارد، دریاچه‌ها خشک می‌شوند.']]},
  title: {label: 'پیشنهاد عنوان', icon: 'T', max: 40,
    ins: 'برای متن زیر یک عنوان کوتاه و گویا به فارسی (حداکثر ۸ کلمه) پیشنهاد بده. فقط خود عنوان را بنویس، بدون گیومه.'},
  keys: {label: 'نکته‌ها و اصطلاحات کلیدی', icon: '★', max: 600,
    ins: 'از متن زیر دو فهرست بساز: «## نکته‌های کلیدی» (هر خط با «- ») و «## اصطلاحات کلیدی» (هر خط: «- اصطلاح: توضیح یک‌خطی»). فقط از خود متن.'},
  quiz: {label: 'سوال امتحانی (تستی)', icon: '?', max: 900,
    ins: 'از مطالب متن زیر ۵ سوال چهارگزینه‌ای فارسی بساز. برای هر سوال: سوال در یک خط، چهار گزینه با «الف)»، «ب)»، «ج)»، «د)» هر کدام در یک خط، و در خط آخر «پاسخ درست: …». فقط از مطالب خود متن.'},
  cards: {label: 'فلش‌کارت', icon: '▤', max: 800,
    ins: 'از مطالب متن زیر ۸ فلش‌کارت آموزشی فارسی بساز. هر کارت دو خط: «پرسش: …» و «پاسخ: …» و بین کارت‌ها یک خط خالی. فقط از مطالب خود متن.'},
  en: {label: 'ترجمه به انگلیسی', icon: 'EN', rewrite: true, system: 'You are a careful Persian-to-English translator.',
    ins: 'Translate the following Persian text into clear, natural English. Keep the meaning and order. Output only the English translation.'}
};
AI.ACTIONS = ACTIONS;
/** Run a text action. Rewrites (fix/formal/en) of long texts go chunk by chunk. opts: {onText, onStage} */
AI.action = async function (kind, text, opts) {
  opts = opts || {};
  const a = ACTIONS[kind]; if (!a) throw new Error('action');
  if (a.rewrite) {
    const outTok = Math.min(1500, Math.floor((nCtx() - 400) / 2));
    const parts = chunks(text, Math.floor(outTok * 0.8));
    const done = [];
    for (let i = 0; i < parts.length; i++) {
      if (opts.onStage && parts.length > 1) opts.onStage(`بخش ${fa(i + 1)} از ${fa(parts.length)}…`, i / parts.length);
      // rewrites: instruction (or few-shot examples) first, then the text; the output is the whole text again
      const msgs = [];
      (a.shots || []).forEach(([x, y]) => msgs.push({role: 'user', content: a.prefix + x}, {role: 'assistant', content: y}));
      msgs.push({role: 'user', content: a.shots ? a.prefix + parts[i] : a.ins + '\n\nمتن:\n' + parts[i]});
      const r = await AI.run(msgs,
        {max: Math.max(200, Math.ceil(count(parts[i]) * (kind === 'en' ? 1.6 : 1.4)) + 60), temp: 0.2, repeat: 1.02, system: a.system,
         onText: t => opts.onText && opts.onText(done.concat([t]).join('\n\n'))});
      if (r.stats && r.stats.stop === 'cancel') throw new Error('cancel');
      done.push(cleanOut(r.text));
    }
    return {text: done.join('\n\n')};
  }
  // whole-text actions: shrink a long input to a bullet summary first
  let src = text;
  if (count(src) > inputBudget(a.max || 600)) src = (await AI.summarize(text, {style: 'bullets', onStage: opts.onStage})).text;
  const r = await AI.run([{role: 'user', content: textFirst(src, a.ins.replace('متن زیر', 'متن بالا'))}], {max: a.max || 600, temp: kind === 'title' ? 0.2 : 0.35, onText: opts.onText});
  let t = cleanOut(r.text);
  if (kind === 'title') t = t.split('\n')[0].replace(/^["«“'*#\s]+|["»”'*\s.]+$/g, '').replace(/^عنوان\s*[:：]\s*/, '').slice(0, 90);
  return {text: t, stats: r.stats};
};
AI.suggestTitle = text => AI.action('title', text.length > 6000 ? text.slice(0, 6000) : text);

// ---------- chat ----------
/**
 * history: [{role:'user'|'assistant', content}], attach: [{title, text}] (archive items / a folder)
 * The attached text goes into the system message when it fits; otherwise the passages that best match the question
 * (BM25 over all attached items) are inserted. Old turns are dropped to fit the context.
 */
AI.chatMessages = function (history, attach) {
  const budget = nCtx() - 700;
  let sys = SYS + ' از Markdown ساده (فهرست، **پررنگ**، عنوان) استفاده کن.';
  const q = history.length ? history[history.length - 1].content : '';
  if (attach && attach.length) {
    const full = attach.map(a => `### ${a.title}\n${a.text}`).join('\n\n');
    let block;
    if (count(full) <= budget * 0.55) block = full;
    else {
      const room = Math.floor(budget * 0.5);
      const hits = [];
      attach.forEach(a => {
        const an = NLP.analyze(a.text || '');
        const r = NLP.bm25(an, q + ' ' + (history.length > 2 ? history[history.length - 3].content : ''), {limit: 6});
        r.results.forEach(x => hits.push({title: a.title, score: x.score, text: x.sents.map(i => an.sents[i].text).join(' ')}));
        if (!r.results.length && an.sents.length) hits.push({title: a.title, score: 0, text: an.sents.slice(0, 4).map(s => s.text).join(' ')});
      });
      hits.sort((x, y) => y.score - x.score);
      block = ''; for (const h of hits) { const add = `[${h.title}] ${h.text}\n\n`; if (count(block + add) > room) break; block += add; }
      block = '(متن پیوست بلند است؛ فقط مرتبط‌ترین بخش‌ها با سوال آمده است.)\n' + block;
    }
    sys += '\n\nکاربر این متن‌ها را از آرشیو صدانویس پیوست کرده است. برای پاسخ به سوال‌ها از آن‌ها استفاده کن و اگر جواب در آن‌ها نیست، این را بگو:\n\n' + block;
  }
  const msgs = [];
  let used = count(sys);
  for (let i = history.length - 1; i >= 0; i--) {
    const n = count(history[i].content) + 8;
    if (used + n > budget && msgs.length) break;
    msgs.unshift({role: history[i].role, content: history[i].content}); used += n;
  }
  return {system: sys, msgs};
};
AI.chat = function (history, attach, opts) {
  const m = AI.chatMessages(history, attach);
  return AI.run(m.msgs, Object.assign({max: 1024, temp: 0.7, system: m.system}, opts || {}));
};

// ---------- Markdown (safe subset, RTL-aware) ----------
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])); }
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_]+)__/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,!?،؛]|$)/g, '$1<i>$2</i>');
}
AI.md = function (src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let h = '', list = null, para = [], code = null;
  const flushP = () => { if (para.length) { h += `<p dir="auto">${para.map(inline).join('<br>')}</p>`; para = []; } };
  const flushL = () => { if (list) { h += `<${list.t} dir="auto">${list.items.map(x => `<li>${inline(x)}</li>`).join('')}</${list.t}>`; list = null; } };
  for (const ln of lines) {
    if (code !== null) { if (/^```/.test(ln)) { h += `<pre dir="ltr"><code>${esc(code.join('\n'))}</code></pre>`; code = null; } else code.push(ln); continue; }
    if (/^```/.test(ln)) { flushP(); flushL(); code = []; continue; }
    let m;
    if ((m = ln.match(/^\s*(#{1,4})\s+(.*)$/))) { flushP(); flushL(); const lv = Math.min(4, m[1].length + 2); h += `<h${lv} dir="auto">${inline(m[2])}</h${lv}>`; continue; }
    if ((m = ln.match(/^\s*[-*•]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = {t: 'ul', items: []}; } list.items.push(m[1]); continue; }
    if ((m = ln.match(/^\s*([0-9۰-۹]+)[.)]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = {t: 'ol', items: []}; } list.items.push(m[2]); continue; }
    if (!ln.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(ln);
  }
  if (code !== null) h += `<pre dir="ltr"><code>${esc(code.join('\n'))}</code></pre>`;
  flushP(); flushL();
  return h;
};

root.AI = AI;
if (typeof module !== 'undefined' && module.exports) module.exports = AI;
})(typeof window !== 'undefined' ? window : globalThis);
