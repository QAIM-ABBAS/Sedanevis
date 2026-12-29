// صدانویس — GPL-3.0-or-later. AI user interface: settings & model download, AI summary / mind map / Q&A / text
// actions / title suggestion in the item screen, and the chat tab. Logic and prompts live in ai.js.
(function () {
'use strict';
const S = window.SNAPP; if (!S || !window.AI) return;
const {$, A, D, esc, fa, toast} = S;
const AIc = window.AI;
const SPARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const I = {
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  again: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>',
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="12" r="3"/><circle cx="5" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="5" cy="12" r="2"/><path d="M15 12H7M15.5 10.5L7 5.5M15.5 13.5L7 18.5"/></svg>',
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
};
const gb = b => fa(+(b / 1e9).toFixed(b >= 1e10 ? 0 : 1));
const mb = b => fa(Math.round(b / 1048576));

// ---------------- native state & engine ----------------
let st = {supported: false, models: [], dl: {}};
function loadState() { try { if (A && A.aiState) st = JSON.parse(A.aiState()); } catch (e) { /* keep last */ } return st; }
loadState();
const activeModel = () => (st.models || []).find(m => m.id === st.active) || null;
const ready = () => !!(st.supported && st.active);
const modelLabel = () => { const m = activeModel(); return m ? (m.custom ? m.sub : m.sub.split(' · ')[0]) : ''; };

const pend = {}; let seq = 0;
AIc.setEngine({
  available: ready,
  info: () => { const m = activeModel(); return {template: st.template || 'chatml', think: m ? m.think !== false : true}; },
  nCtx: () => st.nCtx || 4096,
  count: t => { try { return A && A.aiCount ? A.aiCount(t) : -1; } catch (e) { return -1; } },
  format: msgs => { try { return A && A.aiFormat ? A.aiFormat(JSON.stringify(msgs)) : ''; } catch (e) { return ''; } },
  generate(prompt, params, onPiece) {
    const id = 'g' + (++seq);
    return new Promise((res, rej) => { pend[id] = {onPiece, res, rej}; A.aiGenerate(id, prompt, JSON.stringify(params)); });
  },
  cancel() { if (A && A.aiCancel) A.aiCancel(); }
});

// one AI task at a time (the phone runs one model)
let busy = null;
function begin(kind, label) {
  if (!ready()) { needModelSheet(); return false; }
  if (busy) { toast(`هوش مصنوعی مشغول «${busy.label}» است؛ اول آن را متوقف کنید.`, 2600); return false; }
  busy = {kind, label}; return true;
}
function end() { busy = null; }
function stopAI() { AIc.cancel(); }
const isCancel = e => e && /cancel/.test(e.message || e);

function needModelSheet() {
  const b = S.sheet(`<h3>هوش مصنوعی هنوز آماده نیست</h3><p>${st.supported ? 'برای این قابلیت باید یک بار مدل زبانی را دانلود کنید (حدود ۱٫۱ گیگابایت). بعد از آن همه‌چیز بدون اینترنت و روی خود گوشی انجام می‌شود.' : esc(unsupportedText())}</p>
    <div class="btns"><button id="shNo">بعداً</button>${st.supported ? '<button id="shOk" class="primary">تنظیمات هوش مصنوعی</button>' : ''}</div>`);
  b.querySelector('#shNo').onclick = S.hideSheet;
  const ok = b.querySelector('#shOk'); if (ok) ok.onclick = () => { S.hideSheet(); openSettings(); };
}
function unsupportedText() {
  if (st.abiOk === false) return 'هوش مصنوعی روی خود گوشی فقط روی گوشی‌های ۶۴ بیتی ARM (arm64) کار می‌کند. بقیهٔ امکانات صدانویس، از جمله چکیده و نمودار بدون هوش مصنوعی، در دسترس است.';
  return 'کتابخانهٔ هوش مصنوعی روی این گوشی بارگذاری نشد. بقیهٔ امکانات صدانویس در دسترس است.';
}
function noModelCard(where) {
  return `<div class="aiwarn">${SPARK}<div><b>${st.supported ? 'مدل هوش مصنوعی نصب نیست' : 'این گوشی از هوش مصنوعی پشتیبانی نمی‌کند'}</b>
    <span>${st.supported ? `برای ${where} یک بار مدل را دانلود کنید؛ بعد همه‌چیز آفلاین است. تا آن موقع نسخهٔ «بدون هوش مصنوعی» در دسترس است.` : esc(unsupportedText())}</span>
    ${st.supported ? '<button class="mini primary" data-ai-settings>تنظیمات هوش مصنوعی</button>' : ''}</div></div>`;
}
document.addEventListener('click', e => { if (e.target.closest('[data-ai-settings]')) openSettings(); });

// ---------------- per-item cache (meta table) ----------------
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function ckey(kind) { return `ai:${D.item.id}:${kind}:${hash(D.item.text || '')}`; }
function cget(kind) { try { const v = S.call('getPref', {k: ckey(kind)}); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function cset(kind, v) { try { S.call('setPref', {k: ckey(kind), v: JSON.stringify(v)}); } catch (e) { /* ignore */ } }

// ---------------- engine toggles (AI / no AI) ----------------
const ENG = {sum: localStorage.getItem('ai.eng.sum'), map: localStorage.getItem('ai.eng.map'), ask: localStorage.getItem('ai.eng.ask')};
const eng = k => ENG[k] || (ready() ? 'ai' : 'ext');
function setEng(k, v) { ENG[k] = v; localStorage.setItem('ai.eng.' + k, v); }
function paintEng(id, k) { $(id).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === eng(k))); }
$('sumEng').onclick = e => { const b = e.target.closest('button'); if (!b) return; setEng('sum', b.dataset.v); S.renderSummary(); };
$('mapEng').onclick = e => { const b = e.target.closest('button'); if (!b) return; setEng('map', b.dataset.v); D.map = null; D.mapKey = null; S.renderMap(); };
$('askEng').onclick = e => { const b = e.target.closest('button'); if (!b) return; setEng('ask', b.dataset.v); renderAskMode(); };

// ---------------- AI summary ----------------
const SUMS = {style: localStorage.getItem('ai.sumStyle') || 'medium'};
function renderSum() {
  paintEng('sumEng', 'sum');
  const ai = eng('sum') === 'ai';
  $('sumAI').classList.toggle('hidden', !ai); $('sumExt').classList.toggle('hidden', ai);
  if (!ai) return;
  $('aiSumStyle').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === SUMS.style));
  if (busy && busy.kind === 'sum' && busy.item === D.item.id) return;   // streaming in place
  const box = $('aiSumBox');
  if (!ready()) { box.innerHTML = noModelCard('چکیدهٔ هوشمند'); return; }
  if ((D.item.text || '').trim().length < 80) { box.innerHTML = '<div class="empty">متن برای خلاصه‌سازی خیلی کوتاه است.</div>'; return; }
  const c = cget('sum.' + SUMS.style);
  if (c) { box.innerHTML = sumDone(c); return; }
  const n = AIc.count(D.item.text || '');
  box.innerHTML = `<div class="aistart"><p>چکیدهٔ ${esc(AIc.SUM_STYLE[SUMS.style].label)} با مدل <b>${esc(modelLabel())}</b> روی خود گوشی نوشته می‌شود.${n > (st.nCtx || 4096) - 1500 ? ' متن بلند است و بخش‌به‌بخش خوانده می‌شود.' : ''}</p>
    <button class="primary-btn" id="aiSumGo">${SPARK}ساختن چکیده</button></div>`;
  $('aiSumGo').onclick = runSum;
}
function badge(extra) { return `<div class="aibadge">${SPARK}<span>ساخته‌شده با هوش مصنوعی (${esc(modelLabel())})${extra ? ' · ' + extra : ''} · ممکن است اشتباه داشته باشد؛ با متن اصلی مقایسه کنید.</span></div>`; }
function sumDone(c) {
  return `<div class="aiout md">${AIc.md(c.text)}</div>${badge(c.mode === 'map-reduce' ? 'بخش‌به‌بخش' : '')}
    <div class="aiacts"><button class="tbtn" data-sa="copy">${S.IC.copy}<span>کپی</span></button><button class="tbtn" data-sa="again">${I.again}<span>دوباره</span></button>
    <button class="tbtn" data-sa="map">${I.map}<span>نموداری کردن چکیده</span></button></div>`;
}
$('aiSumStyle').onclick = e => { const b = e.target.closest('button'); if (!b || (busy && busy.kind === 'sum')) return; SUMS.style = b.dataset.v; localStorage.setItem('ai.sumStyle', SUMS.style); renderSum(); };
$('aiSumBox').onclick = e => {
  const b = e.target.closest('[data-sa]'); if (!b) return;
  const c = cget('sum.' + SUMS.style);
  if (b.dataset.sa === 'copy' && c) { if (A) A.copy(c.text); toast('چکیده کپی شد'); }
  else if (b.dataset.sa === 'again') runSum();
  else if (b.dataset.sa === 'map') { setEng('map', 'ai'); MAPS.src = 'summary'; S.setSeg('map'); runMap(); }
};
function streamBox(box, stopId) {
  box.innerHTML = `<div class="aistage"><span class="dots"><i></i><i></i><i></i></span><span class="stg">آماده‌سازی مدل…</span><button class="mini" id="${stopId}">${I.stop}توقف</button></div><div class="aiout md stream"></div>`;
  box.querySelector('#' + stopId).onclick = stopAI;
  return {out: box.querySelector('.aiout'), stage: box.querySelector('.stg')};
}
async function runSum() {
  if (!begin('sum', 'چکیده')) return;
  busy.item = D.item.id;
  const item = D.item, style = SUMS.style, box = $('aiSumBox');
  const ui = streamBox(box, 'aiSumStop');
  try {
    const r = await AIc.summarize(item.text || '', {style, onStage: t => { ui.stage.textContent = t; }, onText: t => { ui.stage.textContent = 'در حال نوشتن…'; ui.out.innerHTML = AIc.md(t); }});
    const v = {text: r.text, mode: r.chunks, at: Date.now()};
    if (r.text) cset('sum.' + style, v);
    if (D.item === item && SUMS.style === style) box.innerHTML = r.text ? sumDone(v) : '<div class="empty">مدل چیزی ننوشت؛ دوباره امتحان کنید.</div>';
  } catch (e) {
    if (D.item === item) box.innerHTML = isCancel(e) ? '<div class="empty">متوقف شد.</div>' : `<div class="empty">${esc(e.message)}</div>`;
  } finally { end(); if (D.item === item && D.seg === 'sum') { busy = null; } }
}

// ---------------- AI mind map ----------------
const MAPS = {src: 'text', tree: null, key: null};
function currentTree() {
  if (!D.item || eng('map') !== 'ai') return null;
  const c = cget('map.' + MAPS.src);
  return c && c.tree ? c.tree : null;
}
function renderMap() {
  paintEng('mapEng', 'map');
  const ai = eng('map') === 'ai';
  $('mapAI').classList.toggle('hidden', !ai);
  if (!ai) return false;
  $('aiMapSrc').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === MAPS.src));
  if (busy && busy.kind === 'map') return true;
  const box = $('aiMapBox');
  if (!ready()) { box.innerHTML = noModelCard('نمودار هوشمند'); return false; }
  const tree = currentTree();
  if (!tree) {
    const hasSum = !!(cget('sum.bullets') || cget('sum.medium') || cget('sum.notes') || cget('sum.short'));
    box.innerHTML = `<div class="aistart row2"><p>${MAPS.src === 'summary' ? (hasSum ? 'نمودار از چکیدهٔ هوشمند ساخته می‌شود.' : 'اول یک چکیدهٔ نکته‌وار ساخته می‌شود، بعد نمودار از روی آن.') : 'هوش مصنوعی شاخه‌ها و نکته‌های اصلی کل متن را پیدا می‌کند.'} تا آن موقع نمودار آماری (بدون هوش مصنوعی) را می‌بینید.</p>
      <button class="primary-btn" id="aiMapGo">${SPARK}ساختن نمودار</button></div>`;
    $('aiMapGo').onclick = runMap;
    return false;   // let the app draw the extractive map meanwhile
  }
  box.innerHTML = `<div class="aiacts tight">${badge('JSON معتبر')}<button class="tbtn" id="aiMapAgain">${I.again}<span>دوباره</span></button></div>`;
  $('aiMapAgain').onclick = runMap;
  drawTree(tree);
  return true;
}
function drawTree(tree) {
  $('mapLabel').textContent = 'نمودار ذهنی هوش مصنوعی · روی هر شاخه بزنید تا به جای مرتبط در متن بروید';
  const key = 'ai:' + MAPS.src + ':' + hash(JSON.stringify(tree));
  if (D.map && D.mapKey === key) { requestAnimationFrame(() => D.map.fit()); return; }
  const draw = () => { D.map = MindMap.render($('mapSvg'), JSON.parse(JSON.stringify(tree)), {onNode: i => S.jumpTo(i)}); D.mapKey = key; D.mapOpen = true;
    requestAnimationFrame(() => { if (D.map && D.mapKey === key) D.map.fit(); }); };
  if (document.fonts && document.fonts.load) document.fonts.load('700 14px Vazirmatn').then(draw, draw); else draw();
}
$('aiMapSrc').onclick = e => { const b = e.target.closest('button'); if (!b || busy) return; MAPS.src = b.dataset.v; D.map = null; D.mapKey = null; S.renderMap(); };
async function runMap() {
  if (!begin('map', 'نمودار')) return;
  const item = D.item, src = MAPS.src, box = $('aiMapBox');
  const ui = streamBox(box, 'aiMapStop');
  try {
    let summary = null;
    if (src === 'summary') {
      const c = cget('sum.bullets') || cget('sum.notes') || cget('sum.medium') || cget('sum.short');
      if (c) summary = c.text;
      else {
        ui.stage.textContent = 'ساختن چکیدهٔ نکته‌وار…';
        const r = await AIc.summarize(item.text || '', {style: 'bullets', onText: t => { ui.out.innerHTML = AIc.md(t); }});
        summary = r.text; cset('sum.bullets', {text: r.text, mode: r.chunks, at: Date.now()});
      }
    }
    ui.out.innerHTML = '';
    const r = await AIc.mindmap(item.text || '', {source: src, summary, title: item.title, an: S.analysis(),
      onStage: t => { ui.stage.textContent = t; }});
    if (r.tree) { cset('map.' + src, {tree: r.tree, at: Date.now()}); toast('نمودار هوشمند آماده شد ✓'); }
    else toast('خروجی مدل نمودار معتبری نبود؛ نمودار آماری نمایش داده می‌شود.', 3200);
  } catch (e) { if (!isCancel(e)) toast(e.message, 3000); }
  finally { end(); }
  if (D.item === item && D.seg === 'map') { D.map = null; D.mapKey = null; S.renderMap(); }
}

// ---------------- AI Q&A ----------------
function renderAskMode() {
  paintEng('askEng', 'ask');
  const ai = eng('ask') === 'ai';
  $('askAI').classList.toggle('hidden', !ai); $('askRes').classList.toggle('hidden', ai);
  $('askHonest').querySelector('span').innerHTML = ai
    ? 'پاسخ را هوش مصنوعی <b>فقط از بخش‌های پیداشده در خود متن</b> می‌سازد؛ آن بخش‌ها زیر پاسخ آمده‌اند تا درستی‌اش را ببینید. اگر جواب در متن نباشد، همین را می‌گوید.'
    : 'این‌ها پاسخ ساخته‌شده نیستند؛ مرتبط‌ترین بخش‌های <b>خود متن</b> با سوال شما هستند.';
  if (ai && !ready()) $('askAI').innerHTML = noModelCard('پاسخ هوشمند');
}
function passageCard(p, an) {
  const at = D.times ? S.faDigits(S.clock(D.times[p.sents[0]])) : '';
  return `<div class="ans ${p.cited ? 'cited' : ''}"><div class="rel"><span class="pn">[${fa(p.n)}]</span>${p.cited ? '<span class="citetag">استفاده‌شده در پاسخ</span>' : ''}<span>جملهٔ ${fa(p.sents[0] + 1)}${at ? ' · ' + at : ''}</span></div>
    <div class="q">${esc(p.text)}</div><div class="go"><button data-j="${p.sents[0]}">${S.IC.jump}رفتن به متن</button>${D.times ? `<button data-p="${p.sents[0]}">${S.IC.play}پخش از اینجا</button>` : ''}</div></div>`;
}
function ask(q) {
  if (eng('ask') !== 'ai') return false;
  if (!ready()) { needModelSheet(); return true; }
  if (!begin('ask', 'پاسخ به سوال')) return true;
  const item = D.item, box = $('askAI');
  box.innerHTML = `<div class="aians"><div class="aq">${esc(q)}</div><div class="aistage"><span class="dots"><i></i><i></i><i></i></span><span class="stg">جستجو در متن و نوشتن پاسخ…</span><button class="mini" id="aiAskStop">${I.stop}توقف</button></div><div class="aiout md stream"></div></div>`;
  $('aiAskStop').onclick = stopAI;
  const out = box.querySelector('.aiout');
  const an = S.analysis();
  AIc.ask(an, q, {onText: t => { out.innerHTML = AIc.md(t); }}).then(r => {
    if (D.item !== item) return;
    box.innerHTML = `<div class="aians ${r.found ? '' : 'nf'}"><div class="aq">${esc(q)}</div><div class="aiout md">${AIc.md(r.answer)}</div>${badge('')}</div>` +
      (r.passages.length ? `<div class="count">بخش‌هایی از متن که به مدل داده شد:</div>` + r.passages.map(p => passageCard(p, an)).join('') : '');
  }).catch(e => { if (D.item === item) box.innerHTML = `<div class="empty">${isCancel(e) ? 'متوقف شد.' : esc(e.message)}</div>`; })
    .finally(end);
  return true;
}
$('askAI').onclick = e => { const j = e.target.closest('[data-j]'); if (j) { S.jumpTo(+j.dataset.j); return; } const p = e.target.closest('[data-p]'); if (p) S.playFrom(+p.dataset.p); };

// ---------------- text actions ----------------
let lastSel = null;
document.addEventListener('selectionchange', () => {
  const s = window.getSelection && window.getSelection();
  if (!s || s.isCollapsed) return;
  const box = $('dText'); if (!box || !box.contains(s.anchorNode)) return;
  const t = String(s).trim(); if (t.length >= 8) lastSel = {t, at: Date.now()};
});
function selection() {
  const text = D.item.text || '';
  if (D.editing) { const ed = $('dEditor'); if (ed.selectionEnd - ed.selectionStart >= 8) return {a: ed.selectionStart, b: ed.selectionEnd}; return null; }
  if (lastSel && Date.now() - lastSel.at < 120000) { const a = text.indexOf(lastSel.t); if (a >= 0) return {a, b: a + lastSel.t.length}; }
  return null;
}
$('aiTextBtn').onclick = () => {
  if (!ready()) { needModelSheet(); return; }
  if (D.editing) S.flushSave();
  const sel = selection();
  const items = Object.keys(AIc.ACTIONS).map(k => ({label: AIc.ACTIONS[k].label, icon: `<span class="acticon">${AIc.ACTIONS[k].icon}</span>`, run: () => runAction(k, sel)}));
  S.menuSheet(sel ? 'هوش مصنوعی · روی متن انتخاب‌شده' : 'هوش مصنوعی · روی کل متن', items);
};
function runAction(kind, sel) {
  const act = AIc.ACTIONS[kind], item = D.item, full = item.text || '';
  if (!full.trim()) { toast('متن خالی است'); return; }
  if (!begin('act', act.label)) return;
  const src = sel ? full.slice(sel.a, sel.b) : full;
  const b = S.sheet(`<h3>${esc(act.label)}</h3><div class="scope">${sel ? 'روی متن انتخاب‌شده (' + fa(src.length) + ' حرف)' : 'روی کل متن'}</div>
    <div class="aistage"><span class="dots"><i></i><i></i><i></i></span><span class="stg">آماده‌سازی مدل…</span></div>
    <div class="aiout md stream sheetout" ${kind === 'en' ? 'dir="ltr"' : ''}></div><div class="btns" id="actBtns"><button id="actStop">${I.stop} توقف</button></div>`, () => { stopAI(); });
  const out = b.querySelector('.aiout'), stg = b.querySelector('.stg');
  b.querySelector('#actStop').onclick = stopAI;
  AIc.action(kind, src, {onStage: t => { stg.textContent = t; }, onText: t => { stg.textContent = 'در حال نوشتن…'; out.innerHTML = AIc.md(t); out.scrollTop = 1e9; }}).then(r => {
    end();
    if (!b.isConnected) return;
    const res = r.text;
    out.classList.remove('stream'); out.innerHTML = AIc.md(res);
    b.querySelector('.aistage').outerHTML = badge('');
    const btns = b.querySelector('#actBtns');
    if (kind === 'title') btns.innerHTML = `<button id="aC">کپی</button><button id="aT" class="primary">استفاده به‌عنوان عنوان</button>`;
    else if (act.rewrite) btns.innerHTML = `<button id="aC">کپی</button><button id="aI">درج زیر متن</button><button id="aR" class="primary">جایگزین کردن</button>`;
    else btns.innerHTML = `<button id="aC">کپی</button><button id="aI" class="primary">افزودن به انتهای متن</button>`;
    const q = id => b.querySelector(id);
    q('#aC').onclick = () => { if (A) A.copy(res); toast('کپی شد'); };
    if (q('#aT')) q('#aT').onclick = () => { S.setSheetClose(null); S.hideSheet(); S.tryCall('update', {id: item.id, fields: {title: res}}); item.title = res; S.renderDetailHead(); toast('عنوان تغییر کرد'); };
    if (q('#aR')) q('#aR').onclick = () => { S.setSheetClose(null); S.hideSheet(); applyText(item, sel ? full.slice(0, sel.a) + res + full.slice(sel.b) : res, 'متن با نتیجهٔ هوش مصنوعی جایگزین شد'); };
    if (q('#aI')) q('#aI').onclick = () => {
      S.setSheetClose(null); S.hideSheet();
      const head = `\n\n— ${act.label} (هوش مصنوعی) —\n`;
      const nt = sel ? full.slice(0, sel.b) + head + res + '\n\n' + full.slice(sel.b) : full.replace(/\s+$/, '') + head + res;
      applyText(item, nt, 'نتیجه به متن اضافه شد');
    };
  }).catch(e => {
    end();
    if (!b.isConnected) return;
    b.querySelector('.aistage').innerHTML = `<span>${isCancel(e) ? 'متوقف شد.' : esc(e.message)}</span>`;
    b.querySelector('#actBtns').innerHTML = '<button id="aX">بستن</button>'; b.querySelector('#aX').onclick = S.hideSheet;
  });
}
let undoBar = null;
function applyText(item, text, msg) {
  const prev = item.text;
  if (S.tryCall('update', {id: item.id, fields: {text}}) === null) return;
  item.text = text;
  if (D.item === item) { if (D.editing) { $('dEditor').value = text; } S.renderText(); }
  showUndo(msg, () => { S.tryCall('update', {id: item.id, fields: {text: prev}}); item.text = prev; if (D.item === item) { if (D.editing) $('dEditor').value = prev; S.renderText(); } toast('برگردانده شد'); });
}
function showUndo(msg, fn) {
  if (!undoBar) { undoBar = document.createElement('div'); undoBar.className = 'undobar'; document.body.appendChild(undoBar); }
  undoBar.innerHTML = `<span>${esc(msg)} · متن اصلی همیشه از «متن اصلی» قابل بازگشت است.</span><button>واگرد</button>`;
  undoBar.classList.add('show');
  undoBar.querySelector('button').onclick = () => { undoBar.classList.remove('show'); fn(); };
  clearTimeout(undoBar._t); undoBar._t = setTimeout(() => undoBar.classList.remove('show'), 9000);
}

// ---------------- title suggestion ----------------
function showTitleSugg() {
  const el = $('titleSugg'); if (!D.item) return;
  let t = null; try { t = S.call('getPref', {k: 'ai:' + D.item.id + ':titleSugg'}); } catch (e) { /* none */ }
  if (!t || t === D.item.title) { el.classList.add('hidden'); return; }
  el.innerHTML = `${SPARK}<div class="minw"><small>عنوان پیشنهادی هوش مصنوعی</small><b>${esc(t)}</b></div><button class="mini primary" id="tsOk">اعمال</button><button class="mini icon" id="tsNo" aria-label="بستن">${I.x}</button>`;
  el.classList.remove('hidden');
  const clear = () => { S.tryCall('setPref', {k: 'ai:' + D.item.id + ':titleSugg', v: ''}); el.classList.add('hidden'); };
  $('tsOk').onclick = () => { S.tryCall('update', {id: D.item.id, fields: {title: t}}); D.item.title = t; S.renderDetailHead(); clear(); toast('عنوان تغییر کرد'); };
  $('tsNo').onclick = clear;
}
function onTranscribed(id) {
  loadState();
  if (!st.autoTitle || !ready() || busy) return;
  let it; try { it = S.call('get', {id}); } catch (e) { return; }
  if (!it || (it.text || '').trim().length < 60) return;
  busy = {kind: 'title', label: 'پیشنهاد عنوان'};
  AIc.suggestTitle(it.text).then(r => {
    if (r.text) { S.tryCall('setPref', {k: 'ai:' + id + ':titleSugg', v: r.text}); if (D.item && D.item.id === id) showTitleSugg(); }
  }).catch(() => {}).finally(end);
}

// ---------------- detail hooks ----------------
function onOpenDetail() { lastSel = null; MAPS.src = 'text'; $('askAI').innerHTML = ''; setTimeout(showTitleSugg, 0); }
function onSeg(v) { if (v === 'ask') renderAskMode(); }
function exportSummary() {
  if (!D.item || eng('sum') !== 'ai') return null;
  const c = cget('sum.' + SUMS.style); if (!c) return null;
  return c.text.split('\n').map(l => l.replace(/^\s*(#{1,4}|[-*•]|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim()).filter(Boolean);
}

// ---------------- settings screen ----------------
let testOut = null;
function openSettings() { loadState(); S.openScreen('aiScreen'); renderSettings(); if (A && A.aiRefresh) A.aiRefresh(); }
$('aiBtn').onclick = openSettings;
function ramOk(m) { return !st.ramTotal || st.ramTotal / 1073741824 + 0.3 >= m.minRam * 0.75; }
function modelCard(m) {
  const dl = st.dl || {};
  const mine = dl.id === m.id;
  const active = st.active === m.id;
  const totalGb = (st.ramTotal || 0) / 1073741824;
  let tags = `<span class="tag">${gb(m.size)} گیگابایت</span>`;
  if (!m.custom) tags += `<span class="tag">رم: ${m.minRam <= 4 ? 'گوشی ۴ گیگ به بالا' : 'گوشی ۸ گیگ به بالا'}</span><span class="tag">سرعت: ${m.speed === 'fast' ? 'سریع (حدود ۱۰ تا ۲۰ توکن در ثانیه)' : 'متوسط (حدود ۵ تا ۱۰ توکن در ثانیه)'}</span>`;
  let badgeTxt = '';
  if (m.id === 'qwen3-1.7b') badgeTxt = 'پیش‌فرض';
  if (m.id === 'qwen3-4b-2507') badgeTxt = totalGb >= 7.5 ? 'پیشنهادی برای این گوشی' : 'برای گوشی‌های ۸ گیگ به بالا';
  let body;
  if (mine && ['downloading', 'starting', 'retry', 'verifying', 'importing'].includes(dl.state)) {
    const p = dl.total ? dl.got / dl.total : 0;
    body = `<div class="bar"><div style="width:${(p * 100).toFixed(1)}%"></div></div>
      <div class="dlrow"><span>${dl.state === 'verifying' ? 'بررسی سلامت فایل (SHA-256)…' : dl.state === 'retry' ? esc(dl.error || 'تلاش دوباره…') : `${mb(dl.got)} از ${mb(dl.total)} مگابایت${dl.speed ? ' · ' + fa(+(dl.speed / 1048576).toFixed(1)) + ' مگابایت/ثانیه' : ''}`}</span><b>${fa(Math.floor(p * 100))}٪</b></div>
      ${dl.state === 'verifying' ? '' : `<div class="mbtns"><button class="mini" data-m="pause" data-id="${m.id}">توقف موقت</button><button class="mini" data-m="cancel" data-id="${m.id}">لغو</button></div>`}`;
  } else if (m.installed) {
    body = `<div class="mbtns">${active ? `<span class="activetag">${I.check}مدل فعال</span>` : `<button class="mini primary" data-m="use" data-id="${m.id}">استفاده از این مدل</button>`}<button class="mini danger" data-m="del" data-id="${m.id}">حذف</button></div>`;
  } else {
    const part = m.partial || 0;
    const err = mine && dl.state === 'error' ? `<div class="dlerr">${esc(dl.error || '')}</div>` : '';
    body = `${err}${part ? `<div class="bar"><div style="width:${(part / m.size * 100).toFixed(1)}%"></div></div><div class="dlrow"><span>${mb(part)} از ${mb(m.size)} مگابایت دانلود شده</span><b>${fa(Math.floor(part / m.size * 100))}٪</b></div>` : ''}
      <div class="mbtns"><button class="mini primary" data-m="dl" data-id="${m.id}" ${st.supported && ramOk(m) ? '' : 'disabled'}>${I.dl}${part ? 'ادامهٔ دانلود' : 'دانلود'}</button>${part ? `<button class="mini" data-m="cancel" data-id="${m.id}">پاک کردن</button>` : ''}</div>
      ${!ramOk(m) ? '<div class="dlerr">رم این گوشی برای این مدل کم است.</div>' : ''}`;
  }
  return `<div class="mcard ${active ? 'on' : ''}"><div class="mhead"><div class="mname">${esc(m.name)}${badgeTxt ? `<span class="mbadge">${badgeTxt}</span>` : ''}</div><div class="msub" dir="ltr">${esc(m.sub)}</div></div>
    <div class="tags">${tags}</div>${body}</div>`;
}
function renderModels() { const el = $('aiModels'); if (el) el.innerHTML = (st.models || []).map(modelCard).join(''); }
function renderSettings() {
  const body = $('aiBody');
  const mir = st.mirror || 'https://huggingface.co';
  const preset = mir === 'https://huggingface.co' ? 'hf' : mir === 'https://hf-mirror.com' ? 'mirror' : 'custom';
  body.innerHTML = `
  <div class="aihero">${SPARK}<div><b>یک بار دانلود، بعد کاملاً آفلاین</b><span>مدل زبانی Qwen3 با موتور llama.cpp روی خود گوشی اجرا می‌شود. هیچ متنی از گوشی خارج نمی‌شود؛ اینترنت فقط برای دانلود مدل لازم است.</span></div></div>
  ${st.supported ? '' : `<div class="aiwarn">${SPARK}<div><b>هوش مصنوعی روی این گوشی در دسترس نیست</b><span>${esc(unsupportedText())}</span></div></div>`}
  <div class="devrow"><div><small>رم گوشی</small><b>${gb(st.ramTotal || 0)} گیگابایت</b></div><div><small>رم آزاد</small><b>${gb(st.ramAvail || 0)} گیگابایت</b></div><div><small>فضای خالی</small><b>${gb(st.free || 0)} گیگابایت</b></div></div>
  <div class="sec-title"><h3>مدل‌ها</h3></div>
  <div id="aiModels"></div>
  <button class="act wide" id="aiImport"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 18v-6M9 15l3 3 3-3"/></svg>وارد کردن فایل مدل (.gguf) از حافظهٔ گوشی</button>
  <div class="sec-title"><h3>منبع دانلود</h3></div>
  <div class="setcard">
    <div class="seg small" id="aiMirSeg"><button data-v="hf">huggingface.co</button><button data-v="mirror">hf-mirror.com</button><button data-v="custom">نشانی دلخواه</button></div>
    <input class="field ltr ${preset === 'custom' ? '' : 'hidden'}" id="aiMirIn" dir="ltr" placeholder="https://example.com یا نشانی کامل فایل .gguf" value="${preset === 'custom' ? esc(mir) : ''}">
    <p class="hint">اگر huggingface.co باز نمی‌شود، «hf-mirror.com» یا نشانی آینهٔ دیگری را بگذارید. نشانی پایه به شکل <span dir="ltr">BASE/&lt;repo&gt;/resolve/main/&lt;file&gt;</span> استفاده می‌شود. دانلود قابل توقف و ادامه است و در پایان با SHA-256 بررسی می‌شود. تا پایان دانلود برنامه را باز نگه دارید؛ اگر قطع شد از همان‌جا ادامه می‌دهد.</p>
  </div>
  <div class="sec-title"><h3>آزمایش</h3></div>
  <div class="setcard">
    <button class="primary-btn" id="aiTest">${SPARK}«سلام، خودت رو معرفی کن»</button>
    <div class="aiout md ${testOut ? '' : 'hidden'}" id="aiTestOut">${testOut ? testOut.html : ''}</div><div class="hint" id="aiTestStat">${testOut ? testOut.stat : ''}</div>
  </div>
  <div class="sec-title"><h3>گزینه‌ها</h3></div>
  <div class="setcard">
    <label class="switch"><span><b>پیشنهاد خودکار عنوان</b><small>بعد از هر تبدیل، هوش مصنوعی یک عنوان پیشنهاد می‌دهد.</small></span><input type="checkbox" id="aiAutoT" ${st.autoTitle ? 'checked' : ''}><i></i></label>
    <label class="switch"><span><b>آزاد کردن حافظه</b><small>مدل بعد از این مدت بیکاری (و ۳۰ ثانیه بعد از رفتن به پس‌زمینه) از رم خارج می‌شود.</small></span>
      <select class="pill" id="aiIdle">${[2, 5, 15].map(n => `<option value="${n}" ${st.idleMin === n ? 'selected' : ''}>${fa(n)} دقیقه</option>`).join('')}</select></label>
  </div>
  <p class="hint center">Qwen3 (Apache-2.0) · llama.cpp (MIT)${st.nCtx ? ' · پنجرهٔ متن ' + fa(st.nCtx) + ' توکن' : ''}</p>`;
  renderModels();
  $('aiMirSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === preset));
  $('aiMirSeg').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    $('aiMirSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('aiMirIn').classList.toggle('hidden', b.dataset.v !== 'custom');
    if (b.dataset.v === 'hf') setPref('mirror', 'https://huggingface.co');
    else if (b.dataset.v === 'mirror') setPref('mirror', 'https://hf-mirror.com');
    else $('aiMirIn').focus();
  };
  $('aiMirIn').onchange = e => { const v = e.target.value.trim(); if (/^https?:\/\/\S+$/i.test(v)) { setPref('mirror', v); toast('نشانی ذخیره شد'); } else toast('نشانی باید با https:// شروع شود'); };
  $('aiAutoT').onchange = e => setPref('autoTitle', e.target.checked ? '1' : '0');
  $('aiIdle').onchange = e => setPref('idleMin', e.target.value);
  $('aiImport').onclick = () => { if (A && A.aiImport) A.aiImport(); };
  $('aiTest').onclick = runTest;
}
function setPref(k, v) { if (A && A.aiSetPref) A.aiSetPref(k, v); loadState(); }
$('aiBody').onclick = async e => {
  const b = e.target.closest('[data-m]'); if (!b || !A) return;
  const id = b.dataset.id, m = (st.models || []).find(x => x.id === id);
  switch (b.dataset.m) {
    case 'dl': {
      if (st.free && m && st.free < m.size - (m.partial || 0) + 64 * 1048576) { toast('فضای خالی گوشی کافی نیست'); return; }
      if (!m.partial && !(await S.confirmSheet('دانلود مدل', `حدود ${gb(m.size)} گیگابایت دانلود می‌شود. پیشنهاد می‌شود با وای‌فای دانلود کنید. ادامه می‌دهید؟`, 'دانلود'))) return;
      A.aiDownload(id); break;
    }
    case 'pause': A.aiPause(); break;
    case 'cancel': A.aiCancelDl(id); break;
    case 'use': setPref('active', id); toast('مدل فعال تغییر کرد'); break;
    case 'del': if (await S.confirmSheet('حذف مدل؟', `فایل مدل «${esc(m.name)}» (${gb(m.size)} گیگابایت) از گوشی پاک می‌شود. هر وقت خواستید می‌توانید دوباره دانلود کنید.`, 'حذف', true)) A.aiDelete(id); break;
  }
  setTimeout(() => { loadState(); renderModels(); }, 120);
};
async function runTest() {
  if (!begin('test', 'آزمایش')) return;
  const out = $('aiTestOut'), stat = $('aiTestStat');
  out.classList.remove('hidden'); out.innerHTML = ''; stat.textContent = 'بارگذاری مدل…';
  const t0 = Date.now();
  try {
    const r = await AIc.run([{role: 'user', content: 'سلام، خودت رو معرفی کن'}], {max: 200, temp: 0.7, onText: t => { stat.textContent = 'در حال نوشتن…'; out.innerHTML = AIc.md(t); }});
    const s = r.stats || {};
    out.innerHTML = AIc.md(r.text);
    const txt = `${fa(s.n_gen || 0)} توکن · سرعت تولید ${fa(+(s.tg_tps || 0).toFixed(1))} توکن در ثانیه · خواندن پیام ${fa(+(s.pp_tps || 0).toFixed(0))} توکن در ثانیه · ${fa(((Date.now() - t0) / 1000).toFixed(1))} ثانیه`;
    stat.textContent = txt; testOut = {html: out.innerHTML, stat: txt};
  } catch (e) { stat.textContent = isCancel(e) ? 'متوقف شد' : e.message; }
  finally { end(); }
}

// ---------------- chat ----------------
const CH = {id: null, chat: null, streaming: null};
function renderChatList() {
  loadState();
  const warn = $('chatNoModel');
  warn.innerHTML = ready() ? '' : noModelCard('گفتگو');
  warn.classList.toggle('hidden', ready());
  const xs = S.tryCall('chats') || [];
  $('chatList').innerHTML = xs.length ? xs.map(c => `<div class="item chatrow" data-chat="${c.id}"><div class="fileic">${I.chat}</div><div class="minw"><div class="fname">${esc(c.title || 'گفتگوی تازه')}</div>
    <div class="meta">${S.fmtDate(c.updated)}${c.count ? ' · ' + fa(c.count) + ' پیام' : ''}${c.attachN ? ' · ' + fa(c.attachN) + ' پیوست' : ''}</div><div class="snip">${esc((c.last || '').slice(0, 160))}</div></div>
    <button class="more" data-chmore="${c.id}" aria-label="گزینه‌ها">${S.IC.more}</button></div>`).join('')
    : '<div class="empty">هنوز گفتگویی ندارید. هر سوالی دارید بپرسید، یا یک متن یا پوشه از آرشیو پیوست کنید تا دربارهٔ آن گفتگو کنید.</div>';
}
$('newChatBtn').onclick = () => openChat(null);
$('chatList').onclick = e => {
  const m = e.target.closest('[data-chmore]');
  if (m) { e.stopPropagation(); chatMenu(+m.dataset.chmore, renderChatList); return; }
  const r = e.target.closest('[data-chat]'); if (r) openChat(+r.dataset.chat);
};
function chatMenu(id, after) {
  const c = S.tryCall('chatGet', {id}); if (!c) return;
  S.menuSheet(c.title || 'گفتگو', [
    {label: 'تغییر نام', icon: S.IC.edit, run: async () => { const v = await S.promptSheet('نام گفتگو', c.title); if (v) { S.tryCall('chatRename', {id, title: v}); after(); } }},
    {label: 'حذف گفتگو', icon: S.IC.trash, danger: true, run: async () => { if (await S.confirmSheet('حذف گفتگو؟', 'این گفتگو و پیام‌هایش پاک می‌شود.', 'حذف', true)) { S.tryCall('chatDelete', {id}); if (CH.id === id) S.closeScreen('chatScreen'); after(); } }}
  ]);
}
function openChat(id) {
  if (id == null) { id = S.tryCall('chatNew', {}); if (id == null) return; }
  CH.id = id; CH.chat = S.tryCall('chatGet', {id});
  if (!CH.chat) return;
  S.openScreen('chatScreen');
  renderChat();
  setTimeout(() => { if (!CH.chat.msgs.length) $('chInput').focus(); }, 120);
}
function renderChat() {
  const c = CH.chat;
  $('chTitle').textContent = c.title || 'گفتگوی تازه';
  $('chMeta').textContent = ready() ? `${modelLabel()} · روی گوشی` : 'مدل نصب نیست';
  const att = c.attach || [];
  $('chAttach').classList.toggle('hidden', !att.length);
  $('chAttach').innerHTML = att.map((a, i) => `<span class="achip">${a.type === 'folder' ? '📁' : '📄'} ${esc(a.title)}<button data-rm="${i}" aria-label="حذف">×</button></span>`).join('');
  let h = '';
  if (!c.msgs.length && !CH.streaming) {
    h = `<div class="chatempty">${SPARK}<b>از هوش مصنوعی روی گوشی بپرسید</b><span>پاسخ‌ها به فارسی و بدون اینترنت ساخته می‌شوند. با دکمهٔ گیره، یک متن یا پوشه از آرشیو را پیوست کنید.</span>
      <div class="kw">${['این متن را در پنج نکته خلاصه کن', 'برای امتحان چه چیزهایی مهم است؟', 'یک ایمیل رسمی کوتاه بنویس'].map(q => `<button data-sugg="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
    if (!ready()) h = noModelCard('گفتگو') + h;
  }
  c.msgs.forEach((m, i) => { h += bubble(m, i === c.msgs.length - 1); });
  if (CH.streaming) h += `<div class="msg ai streaming"><div class="bub md">${CH.streaming.html || '<span class="dots"><i></i><i></i><i></i></span>'}</div></div>`;
  $('chMsgs').innerHTML = h;
  paintSend();
  requestAnimationFrame(() => { $('chBody').scrollTop = 1e9; });
}
function bubble(m, last) {
  if (m.role === 'user') return `<div class="msg me"><div class="bub" dir="auto">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`;
  return `<div class="msg ai"><div class="bub md">${AIc.md(m.content)}${m.stopped ? '<div class="stopped">(متوقف شد)</div>' : ''}</div>
    <div class="msgacts"><button data-copy="${m.id}">${S.IC.copy}کپی</button>${last ? `<button data-regen="1">${I.again}پاسخ دوباره</button>` : ''}</div></div>`;
}
function paintSend() {
  const s = $('chSend');
  s.innerHTML = CH.streaming ? I.stop : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12L4 4l3 8-3 8z"/><path d="M7 12h6"/></svg>';
  s.classList.toggle('stop', !!CH.streaming); s.setAttribute('aria-label', CH.streaming ? 'توقف' : 'ارسال');
}
const inp = $('chInput');
inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(140, inp.scrollHeight) + 'px'; };
$('chSend').onclick = () => { if (CH.streaming) { stopAI(); return; } send(inp.value); };
inp.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.innerWidth > 700) { e.preventDefault(); $('chSend').onclick(); } };
$('chMsgs').onclick = e => {
  const sg = e.target.closest('[data-sugg]'); if (sg) { send(sg.dataset.sugg); return; }
  const cp = e.target.closest('[data-copy]'); if (cp) { const m = CH.chat.msgs.find(x => String(x.id) === cp.dataset.copy); if (m && A) A.copy(m.content); toast('کپی شد'); return; }
  if (e.target.closest('[data-regen]')) regen();
};
$('chAttach').onclick = e => { const b = e.target.closest('[data-rm]'); if (!b) return; const a = (CH.chat.attach || []).slice(); a.splice(+b.dataset.rm, 1); CH.chat.attach = a; S.tryCall('chatSetAttach', {id: CH.id, attach: a}); renderChat(); };
$('chTitleWrap').onclick = async () => { const v = await S.promptSheet('نام گفتگو', CH.chat.title); if (v) { S.tryCall('chatRename', {id: CH.id, title: v}); CH.chat.title = v; renderChat(); } };
$('chMenu').onclick = () => chatMenu(CH.id, () => { if (CH.id) { CH.chat = S.tryCall('chatGet', {id: CH.id}) || CH.chat; renderChat(); } });
$('chAttachBtn').onclick = attachSheet;
function attachSheet() {
  const fs = S.folders();
  const items = S.tryCall('list', {limit: 40}) || [];
  const cur = CH.chat.attach || [];
  const has = (t, id) => cur.some(a => a.type === t && a.id === id);
  const b = S.sheet(`<h3>پیوست از آرشیو</h3><p class="hint">متن پیوست به مدل داده می‌شود. اگر بلند باشد، فقط بخش‌های مرتبط با هر سوال استفاده می‌شود.</p>
    ${fs.length ? `<div class="lbl">پوشه‌ها</div><div class="pickl">${fs.map(f => `<button data-t="folder" data-id="${f.id}" class="${has('folder', f.id) ? 'on' : ''}"><span class="femoji" style="--fc:${esc(f.color)}">${esc(f.emoji || '📁')}</span><span class="minw">${esc(f.name)}<small>${fa(f.count)} مورد</small></span></button>`).join('')}</div>` : ''}
    <div class="lbl">متن‌ها</div><div class="pickl">${items.map(it => `<button data-t="item" data-id="${it.id}" class="${has('item', it.id) ? 'on' : ''}"><span class="femoji">📄</span><span class="minw">${esc(it.title || 'بدون عنوان')}<small>${S.fmtDate(it.created)}</small></span></button>`).join('')}</div>
    <div class="btns"><button id="atOk" class="primary">تأیید</button></div>`);
  b.querySelectorAll('.pickl button').forEach(x => x.onclick = () => x.classList.toggle('on'));
  b.querySelector('#atOk').onclick = () => {
    const a = [];
    b.querySelectorAll('.pickl button.on').forEach(x => {
      const id = +x.dataset.id, t = x.dataset.t;
      const title = t === 'folder' ? (fs.find(f => f.id === id) || {}).name : (items.find(i => i.id === id) || {}).title;
      a.push({type: t, id, title: title || ''});
    });
    CH.chat.attach = a; S.tryCall('chatSetAttach', {id: CH.id, attach: a}); S.hideSheet(); renderChat();
    if (a.length) toast(`${fa(a.length)} پیوست اضافه شد`);
  };
}
function attachTexts() {
  const out = [];
  for (const a of CH.chat.attach || []) {
    if (a.type === 'item') { const it = S.tryCall('get', {id: a.id}); if (it) out.push({title: it.title || 'متن', text: it.text || ''}); }
    else { const xs = S.tryCall('list', {folder: a.id}) || []; xs.slice(0, 30).forEach(x => { const it = S.tryCall('get', {id: x.id}); if (it && it.text) out.push({title: it.title || 'متن', text: it.text}); }); }
  }
  return out;
}
function send(text) {
  text = (text || '').trim(); if (!text) return;
  if (!ready()) { needModelSheet(); return; }
  if (busy) { toast(`هوش مصنوعی مشغول «${busy.label}» است`); return; }
  const m = S.tryCall('chatAppend', {id: CH.id, role: 'user', content: text});
  if (m == null) return;
  inp.value = ''; inp.oninput();
  CH.chat = S.tryCall('chatGet', {id: CH.id});
  if (!CH.chat.title || CH.chat.title === 'گفتگوی تازه') { const t = text.replace(/\s+/g, ' ').slice(0, 42); S.tryCall('chatRename', {id: CH.id, title: t}); CH.chat.title = t; }
  generate();
}
function regen() {
  if (busy || CH.streaming) return;
  const last = CH.chat.msgs[CH.chat.msgs.length - 1];
  if (!last || last.role !== 'assistant') return;
  S.tryCall('chatPopLast', {id: CH.id}); CH.chat = S.tryCall('chatGet', {id: CH.id});
  generate();
}
function generate() {
  if (!begin('chat', 'گفتگو')) return;
  const chatId = CH.id;
  CH.streaming = {html: ''}; renderChat();
  const hist = CH.chat.msgs.map(m => ({role: m.role, content: m.content}));
  let partial = '';
  const paint = () => { const el = document.querySelector('#chMsgs .msg.streaming .bub'); if (el && CH.id === chatId) { el.innerHTML = CH.streaming.html; const b = $('chBody'); if (b.scrollHeight - b.scrollTop - b.clientHeight < 160) b.scrollTop = 1e9; } };
  AIc.chat(hist, attachTexts(), {onText: t => { partial = t; if (CH.streaming) { CH.streaming.html = AIc.md(t); paint(); } }}).then(r => {
    const stopped = r.stats && r.stats.stop === 'cancel';
    if (r.text) S.tryCall('chatAppend', {id: chatId, role: 'assistant', content: r.text, stopped, stats: r.stats || {}});
  }).catch(e => {
    if (partial) S.tryCall('chatAppend', {id: chatId, role: 'assistant', content: partial, stopped: true});
    if (!isCancel(e)) toast(e.message, 3000);
  }).finally(() => {
    end(); CH.streaming = null;
    if (CH.id === chatId && !$('chatScreen').classList.contains('hidden')) { CH.chat = S.tryCall('chatGet', {id: chatId}); renderChat(); }
  });
}

// ---------------- native events ----------------
function onEvent(ev) {
  switch (ev.type) {
    case 'aiTok': { const p = pend[ev.id]; if (p) p.onPiece(ev.t); break; }
    case 'aiDone': {
      const p = pend[ev.id]; if (!p) break; delete pend[ev.id];
      if (ev.error) p.rej(new Error(ev.error));
      else if (ev.stats && ev.stats.stop === 'cancel') { p.res({stats: ev.stats}); }
      else p.res({stats: ev.stats || {}});
      break;
    }
    case 'aiState': { const keep = st.dl; st = ev; if (!st.dl) st.dl = keep; if (!$('aiScreen').classList.contains('hidden')) renderModels(); break; }
    case 'aiDl': {
      st.dl = ev;
      if (ev.done) { loadState(); toast('مدل آماده است ✓ هوش مصنوعی فعال شد'); if (!$('aiScreen').classList.contains('hidden')) renderSettings(); }
      else if (ev.state === 'error' && ev.error) toast(ev.error, 3500);
      if (!$('aiScreen').classList.contains('hidden')) { const fresh = (st.models || []).find(m => m.id === ev.id); if (fresh && ev.got) fresh.partial = ev.got; renderModels(); }
      break;
    }
    case 'toast': toast(ev.text, 3000); break;
    case 'resume': loadState(); if (!$('aiScreen').classList.contains('hidden')) renderSettings(); break;
  }
}
function onClose(id) {
  if (id === 'chatScreen') { CH.id = null; if (S.tab === 'chat') renderChatList(); }
  if (id === 'aiScreen') { loadState(); if (S.tab === 'chat') renderChatList(); }
}
// a stray generation when the item screen closes keeps running; its result is cached

window.SNAI = {onEvent, onTranscribed, onOpenDetail, onSeg, onClose, renderSum, renderMap, currentTree, ask: q => ask(q), exportSummary,
  mapMode: () => eng('map'), askMode: () => eng('ask'), renderChatList, openSettings, openChat, state: () => st, ready};
if (S.tab === 'chat') renderChatList();
})();
