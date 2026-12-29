// صدانویس — GPL-3.0-or-later. Speech language packs: the language screen (download / pause / delete, choose the
// transcription language), the language chip on the home card, and the "download a language first" prompts.
(function () {
'use strict';
const S = window.SNAPP; if (!S) return;
const {$, A, esc, fa, toast} = S;
const GLOBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
const DL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const mb = b => fa(Math.round(b / 1048576));
const BUSY = ['starting', 'downloading', 'retry', 'verifying', 'unpacking'];

let st = {packs: [], dl: {}};
let q = '';
function loadState() { try { if (A && A.asrState) st = JSON.parse(A.asrState()); } catch (e) { /* keep last */ } return st; }
loadState();
const installed = () => (st.packs || []).filter(p => p.installed);
const open_ = () => !$('langScreen').classList.contains('hidden');

// ---------- home chip ----------
function paintHome() {
  const has = installed().length > 0;
  $('langCur').textContent = has && st.langName ? st.langName : 'هنوز انتخاب نشده';
  const w = $('langNone');
  w.classList.toggle('hidden', has);
  if (!has) {
    w.innerHTML = `${GLOBE}<div><b>اول یک زبان دانلود کنید</b><span>برای کم‌حجم ماندن برنامه، هیچ زبانی همراهش نیست. زبانی را که می‌خواهید (حدود ۳۰ تا ۴۰ مگابایت) یک بار دانلود کنید؛ بعد همه‌چیز آفلاین است.</span><button class="mini primary" id="langNoneBtn">${DL}انتخاب و دانلود زبان</button></div>`;
    $('langNoneBtn').onclick = openScreen;
  }
}
$('langBtn').onclick = openScreen;

/** Called before picking a file or recording: false (and opens the language screen) when no language is installed. */
function ensure() {
  if (!A || !A.asrState) return true;   // browser preview
  loadState();
  if (installed().length) return true;
  toast('اول یک زبان دانلود کنید');
  openScreen();
  return false;
}

// ---------- language screen ----------
function openScreen() { loadState(); S.openScreen('langScreen'); render(); if (A && A.asrRefresh) A.asrRefresh(); }

function names(p) { return p.langs.map(l => l.fa).join('، '); }
function natives(p) { return p.langs.map(l => l.native).join(' · '); }
function matches(p) {
  if (!q) return true;
  const s = q.toLowerCase();
  return p.id.includes(s) || p.langs.some(l => l.fa.includes(q) || l.native.toLowerCase().includes(s) || l.code.toLowerCase().startsWith(s));
}

function packCard(p) {
  const dl = st.dl || {};
  const mine = dl.id === p.id;
  const usingIt = st.pack === p.id;
  let body;
  if (mine && BUSY.includes(dl.state)) {
    const pr = dl.total ? dl.got / dl.total : 0;
    const label = dl.state === 'verifying' ? 'بررسی سلامت فایل (SHA-256)…' : dl.state === 'unpacking' ? 'آماده‌سازی زبان…'
      : dl.state === 'retry' ? esc(dl.error || 'تلاش دوباره…')
      : `${mb(dl.got)} از ${mb(dl.total)} مگابایت${dl.speed ? ' · ' + fa(+(dl.speed / 1048576).toFixed(1)) + ' مگابایت/ثانیه' : ''}`;
    body = `<div class="bar"><div style="width:${(pr * 100).toFixed(1)}%"></div></div>
      <div class="dlrow"><span>${label}</span><b>${fa(Math.floor(pr * 100))}٪</b></div>
      ${dl.state === 'verifying' || dl.state === 'unpacking' ? '' : `<div class="mbtns"><button class="mini" data-l="pause" data-id="${p.id}">توقف موقت</button><button class="mini" data-l="cancel" data-id="${p.id}">لغو</button></div>`}`;
  } else if (p.installed) {
    body = `<div class="mbtns">${usingIt ? `<span class="activetag">${CHECK}در حال استفاده</span>` : `<button class="mini primary" data-l="use" data-id="${p.id}">استفاده</button>`}<button class="mini danger" data-l="del" data-id="${p.id}">حذف</button></div>`;
  } else {
    const part = p.partial || 0;
    const err = mine && dl.state === 'error' ? `<div class="dlerr">${esc(dl.error || '')}</div>` : '';
    body = `${err}${part ? `<div class="bar"><div style="width:${(part / p.size * 100).toFixed(1)}%"></div></div><div class="dlrow"><span>${mb(part)} از ${mb(p.size)} مگابایت دانلود شده</span><b>${fa(Math.floor(part / p.size * 100))}٪</b></div>` : ''}
      <div class="mbtns"><button class="mini primary" data-l="dl" data-id="${p.id}">${DL}${part ? 'ادامهٔ دانلود' : 'دانلود'}</button>${part ? `<button class="mini" data-l="cancel" data-id="${p.id}">پاک کردن</button>` : ''}</div>`;
  }
  const tags = `<span class="tag">${mb(p.size)} مگابایت</span>${p.langs.length > 1 ? `<span class="tag">${fa(p.langs.length)} زبان در یک بسته</span>` : ''}`;
  return `<div class="mcard ${usingIt ? 'on' : ''}"><div class="mhead"><div class="mname">${esc(names(p))}</div></div>
    <div class="lnames">${esc(natives(p))}</div><div class="tags">${tags}</div>${body}</div>`;
}

function chooser() {
  const ins = installed();
  if (!ins.length) return '';
  const btns = [];
  ins.forEach(p => p.langs.forEach(l => {
    const on = st.pack === p.id && st.lang === l.code;
    btns.push(`<button class="${on ? 'on' : ''}" data-l="pick" data-id="${p.id}" data-code="${esc(l.code)}">${esc(l.fa)}${l.native !== l.fa ? `<small>${esc(l.native)}</small>` : ''}</button>`);
  }));
  return `<div class="sec-title"><h3>زبان صدای فایل‌ها</h3></div>
    <div class="setcard"><div class="langpick">${btns.join('')}</div>
    <p class="hint">فایل‌ها و ضبط‌ها با این زبان به متن تبدیل می‌شوند. برای هر فایل فقط یک زبان؛ قبل از تبدیل فایلی به زبان دیگر، اینجا عوضش کنید.</p></div>`;
}

function renderPacks() {
  const el = $('langPacks'); if (!el) return;
  const all = (st.packs || []).filter(matches);
  const mine = all.filter(p => p.installed || (p.partial || 0) > 0 || (st.dl && st.dl.id === p.id));
  const rest = all.filter(p => !mine.includes(p));
  el.innerHTML = (mine.length ? `<div class="sec-title"><h3>روی گوشی</h3></div>${mine.map(packCard).join('')}` : '')
    + `<div class="sec-title"><h3>${mine.length ? 'زبان‌های دیگر' : 'زبان‌ها'}</h3></div>`
    + (rest.length ? rest.map(packCard).join('') : '<p class="hint center">زبانی با این نام پیدا نشد.</p>');
}

function render() {
  const body = $('langBody');
  const used = installed().reduce((a, p) => a + (p.disk || p.size), 0);
  body.innerHTML = `
  <div class="aihero">${GLOBE}<div><b>فقط زبان‌هایی که لازم دارید</b><span>هر زبان حدود ۳۰ تا ۴۰ مگابایت است و یک بار دانلود می‌شود؛ بعد تبدیل کاملاً آفلاین است. هر وقت خواستید حذفش کنید تا فضا آزاد شود.</span></div></div>
  <div class="devrow"><div><small>زبان‌های نصب‌شده</small><b>${fa(installed().length)}</b></div><div><small>فضای اشغال‌شده</small><b>${mb(used)} مگابایت</b></div><div><small>فضای خالی</small><b>${fa(+((st.free || 0) / 1e9).toFixed(1))} گیگابایت</b></div></div>
  <div id="langChooser">${chooser()}</div>
  <div class="setcard" style="margin-top:14px"><input class="field" id="langQ" type="search" placeholder="جستجوی زبان… (مثلاً انگلیسی، English، اردو)" autocomplete="off" value="${esc(q)}" style="margin-top:0"></div>
  <div id="langPacks"></div>
  <p class="hint">منبع دانلود همان منبع بخش هوش مصنوعی است (huggingface.co یا آینه). دانلود قابل توقف و ادامه است و با SHA-256 بررسی می‌شود.</p>
  <p class="hint center">مدل‌های TinyASR © Telegram — GPL-3.0-or-later</p>`;
  renderPacks();
  $('langQ').oninput = e => { q = e.target.value.trim(); renderPacks(); };
}
function rerender() { if (!open_()) return; const c = $('langChooser'); if (c) c.innerHTML = chooser(); renderPacks(); }

$('langBody').onclick = async e => {
  const b = e.target.closest('[data-l]'); if (!b || !A) return;
  const id = b.dataset.id, p = (st.packs || []).find(x => x.id === id);
  switch (b.dataset.l) {
    case 'dl':
      if (st.free && p && st.free < p.size * 2.5) { toast('فضای خالی گوشی کافی نیست'); return; }
      A.asrDownload(id); break;
    case 'pause': A.asrPause(); break;
    case 'cancel': A.asrCancelDl(id); break;
    case 'use': A.asrSelect(id, p.langs[0].code); toast('زبان: ' + p.langs[0].fa); break;
    case 'pick': A.asrSelect(id, b.dataset.code); break;
    case 'del':
      if (await S.confirmSheet('حذف زبان؟', `بستهٔ «${esc(names(p))}» (${mb(p.disk || p.size)} مگابایت) از گوشی پاک می‌شود. متن‌های قبلی سر جایشان می‌مانند و هر وقت خواستید می‌توانید دوباره دانلود کنید.`, 'حذف', true)) A.asrDelete(id);
      break;
  }
  setTimeout(() => { loadState(); rerender(); paintHome(); }, 150);
};

// ---------- native events ----------
function onEvent(ev) {
  switch (ev.type) {
    case 'asrState': { const keep = st.dl; st = ev; if (!st.dl) st.dl = keep; paintHome(); rerender(); break; }
    case 'asrDl':
      st.dl = ev;
      if (ev.done) { loadState(); const p = (st.packs || []).find(x => x.id === ev.done); toast(`زبان آماده است ✓ ${p ? names(p) : ''}`, 2600); paintHome(); if (open_()) render(); break; }
      if (ev.state === 'error' && ev.error) toast(ev.error, 3500);
      if (open_()) { const p = (st.packs || []).find(x => x.id === ev.id); if (p && ev.got) p.partial = ev.got; renderPacks(); }
      break;
    case 'needLang': loadState(); paintHome(); toast('اول یک زبان دانلود کنید', 2600); openScreen(); break;
    case 'resume': loadState(); paintHome(); rerender(); break;
  }
}

paintHome();
window.SNLANG = {onEvent, ensure, openScreen, state: () => st};
})();
