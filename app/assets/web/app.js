// صدانویس — GPL-3.0-or-later. App UI logic (WebView). Data lives in the native SQLite DB (window.Android.call).
(function () {
'use strict';
const $ = id => document.getElementById(id);
const A = window.Android || null;
const fa = n => Number(n).toLocaleString('fa-IR');
const DAY = 86400e3, TRASH_DAYS = 30;
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])); }
function fmtDur(s) { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  if (h) return `${fa(h)} ساعت و ${fa(m)} دقیقه`; return m ? `${fa(m)} دقیقه و ${fa(x)} ثانیه` : `${fa(x)} ثانیه`; }
function clock(s) { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  const p = n => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`; }
const faDigits = s => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
function fmtDate(t, short) {
  try { return new Date(t).toLocaleString('fa-IR-u-ca-persian', short ? {month: 'long', day: 'numeric'} : {year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'}); }
  catch (e) { return new Date(t).toLocaleString(); }
}
function toast(t, ms) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('show'), ms || 2000); }
function call(op, args) {
  if (!A || !A.call) return null;
  const r = JSON.parse(A.call(op, JSON.stringify(args || {})));
  if (!r.ok) { console.warn(op, r.error); throw new Error(r.error); }
  return r.data;
}
function tryCall(op, args) { try { return call(op, args); } catch (e) { toast('خطا: ' + e.message); return null; } }

const IC = {
  audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
  rec: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.3"/><rect x="14" y="5" width="4" height="14" rx="1.3"/></svg>',
  jump: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14l-5-5 5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
  pauseO: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.3"/><rect x="14" y="5" width="4" height="14" rx="1.3"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg>'
};
const COLORS = ['#3E5F7E', '#4E8582', '#6F8A62', '#A88A5A', '#A86F78', '#5E86A8', '#7E7397', '#9A7663'];
const EMOJIS = ['📁', '📚', '🎓', '📝', '🧪', '🧮', '💼', '🏥', '⚖️', '🌍', '💡', '🎙️', '🗂️', '❤️', '⭐', '🧠', '📐', '💻', '🎵', '🏛️', '📊', '✈️', '🍀', '🔬'];

// ---------- theme ----------
const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
function applyTheme(t) { document.documentElement.dataset.theme = t; $('themeBtn').innerHTML = t === 'dark' ? SUN : MOON; if (A && A.setDark) A.setDark(t === 'dark'); if (D.map) D.map.redraw(); }
const D = {};   // detail state (declared early for applyTheme)
let theme = localStorage.getItem('theme') || ((A && A.isSystemDark) ? (A.isSystemDark() ? 'dark' : 'light') : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
applyTheme(theme);
$('themeBtn').onclick = () => { theme = theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('theme', theme); applyTheme(theme); };

// waves
document.querySelectorAll('.wave').forEach(w => { [18, 34, 52, 40, 62, 30, 48, 58, 26, 44, 36, 20].forEach((h, i) => { const b = document.createElement('i'); b.style.height = h + 'px'; b.style.animationDelay = (i * 0.08) + 's'; w.appendChild(b); }); });

// ---------- data ----------
let folders = [], counts = {};
function folderById(id) { return folders.find(f => f.id === id) || null; }
function loadFolders() { folders = tryCall('folders') || []; counts = tryCall('counts') || {}; }
function kindIcon(k) { return k === 'note' ? 'note' : k === 'rec' ? 'rec' : 'audio'; }

// one-time migration of the v1 history (localStorage) into the database
(function migrate() {
  if (!A || localStorage.getItem('v2.migrated')) return;
  let hist = []; try { hist = JSON.parse(localStorage.getItem('history.v1') || '[]'); } catch (e) {}
  try { const n = call('migrate', {items: hist}); localStorage.setItem('v2.migrated', '1'); if (n) setTimeout(() => toast(`${fa(n)} متن قبلی به آرشیو منتقل شد`), 800); } catch (e) {}
})();

// ---------- navigation ----------
let tab = 'home';
const stack = [];   // open screens: 'folder' | 'detail'
const TITLES = {home: ['صدانویس', 'تبدیل صدا به متن فارسی، بدون اینترنت'], archive: ['آرشیو', 'همهٔ متن‌ها و یادداشت‌ها'], folders: ['پوشه‌ها', 'یادداشت‌ها و درس‌ها را مرتب کنید'], chat: ['گفتگو', 'گفتگو با هوش مصنوعی روی گوشی'], trash: ['سطل زباله', 'بازیابی یا حذف برای همیشه']};
function setTab(t) {
  tab = t;
  ['home', 'archive', 'folders', 'chat', 'trash'].forEach(k => $('tab-' + k).classList.toggle('hidden', k !== t));
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('topTitle').textContent = TITLES[t][0]; $('topSub').textContent = TITLES[t][1];
  refreshTab();
  scrollTo(0, 0);
}
function refreshTab() {
  loadFolders();
  updateTrashBadge();
  if (tab === 'home') renderHome();
  else if (tab === 'archive') renderArchive();
  else if (tab === 'folders') renderFolders();
  else if (tab === 'trash') renderTrash();
  else if (tab === 'chat' && window.SNAI) window.SNAI.renderChatList();
}
$('nav').onclick = e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); };
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => setTab(b.dataset.go));
function openScreen(id) { $(id).classList.remove('hidden'); if (!stack.includes(id)) stack.push(id); document.body.classList.add('lock'); }
function closeScreen(id) {
  $(id).classList.add('hidden'); const i = stack.indexOf(id); if (i >= 0) stack.splice(i, 1);
  if (!stack.length) document.body.classList.remove('lock');
  if (id === 'detail') closeDetail();
  if (window.SNAI && window.SNAI.onClose) window.SNAI.onClose(id);
  if (stack.includes('folderScreen') && id === 'detail') renderFolderScreen(); else if (!stack.length) refreshTab();
}
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => closeScreen(b.closest('.screen').id));
function updateTrashBadge() { const n = counts.trash || 0; const b = $('trashBadge'); b.textContent = fa(n); b.classList.toggle('hidden', !n); }

// ---------- sheets ----------
let sheetClose = null;
function sheet(html, onClose) {
  $('sheetBody').innerHTML = html; $('sheet').classList.remove('hidden'); sheetClose = onClose || null;
  return $('sheetBody');
}
function hideSheet() { $('sheet').classList.add('hidden'); $('sheetBody').innerHTML = ''; const f = sheetClose; sheetClose = null; if (f) f(); }
$('sheet').onclick = e => { if (e.target.id === 'sheet') hideSheet(); };
function confirmSheet(title, text, okLabel, danger) {
  return new Promise(res => {
    const b = sheet(`<h3>${esc(title)}</h3><p>${text}</p><div class="btns"><button id="shNo">انصراف</button><button id="shOk" class="${danger ? 'dangerb' : 'primary'}">${esc(okLabel)}</button></div>`, () => res(false));
    b.querySelector('#shNo').onclick = () => hideSheet();
    b.querySelector('#shOk').onclick = () => { sheetClose = null; hideSheet(); res(true); };
  });
}
function promptSheet(title, value, placeholder, okLabel) {
  return new Promise(res => {
    const b = sheet(`<h3>${esc(title)}</h3><input class="field" id="shIn" value="${esc(value || '')}" placeholder="${esc(placeholder || '')}"><div class="btns"><button id="shNo">انصراف</button><button id="shOk" class="primary">${esc(okLabel || 'ذخیره')}</button></div>`, () => res(null));
    const inp = b.querySelector('#shIn'); setTimeout(() => { if (inp.isConnected) { inp.focus(); inp.select(); } }, 50);
    const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } sheetClose = null; hideSheet(); res(v); };
    b.querySelector('#shOk').onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
    b.querySelector('#shNo').onclick = () => hideSheet();
  });
}
function menuSheet(title, items) {
  const b = sheet((title ? `<h3>${esc(title)}</h3>` : '') + '<div class="menu">' + items.map((it, i) => `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon || ''}<span>${esc(it.label)}</span></button>`).join('') + '</div>');
  b.querySelectorAll('.menu button').forEach(x => x.onclick = () => { hideSheet(); items[+x.dataset.i].run(); });
}
function folderPicker(title, current) {
  return new Promise(res => {
    const opts = [{id: null, name: 'بدون پوشه', emoji: '📄', color: '#7D8894'}].concat(folders);
    const b = sheet(`<h3>${esc(title)}</h3><div class="fpick">` + opts.map((f, i) => `<button data-i="${i}" class="${(f.id || null) === (current || null) ? 'on' : ''}"><span class="femoji" style="--fc:${esc(f.color)}">${esc(f.emoji || '📁')}</span>${esc(f.name)}</button>`).join('') +
      `<button data-new="1"><span class="femoji">＋</span>پوشهٔ جدید…</button></div>`, () => res(undefined));
    b.querySelectorAll('.fpick button').forEach(x => x.onclick = async () => {
      sheetClose = null; hideSheet();
      if (x.dataset.new) { const id = await editFolder(null); res(id == null ? undefined : id); return; }
      res(opts[+x.dataset.i].id);
    });
  });
}
function editFolder(f) {
  return new Promise(res => {
    const st = {name: f ? f.name : '', color: f ? f.color : COLORS[folders.length % COLORS.length], emoji: f ? f.emoji : '📚'};
    const b = sheet(`<h3>${f ? 'ویرایش پوشه' : 'پوشهٔ جدید'}</h3><input class="field" id="fName" placeholder="مثلاً: مدیریت منابع آب" value="${esc(st.name)}">
      <div class="lbl">رنگ</div><div class="swatches">${COLORS.map(c => `<button data-c="${c}" style="background:${c}" class="${c === st.color ? 'on' : ''}"></button>`).join('')}</div>
      <div class="lbl">نماد</div><div class="emojis">${EMOJIS.map(e => `<button data-e="${e}" class="${e === st.emoji ? 'on' : ''}">${e}</button>`).join('')}</div>
      <div class="btns"><button id="shNo">انصراف</button><button id="shOk" class="primary">${f ? 'ذخیره' : 'ساختن پوشه'}</button></div>`, () => res(null));
    b.querySelectorAll('[data-c]').forEach(x => x.onclick = () => { st.color = x.dataset.c; b.querySelectorAll('[data-c]').forEach(y => y.classList.toggle('on', y === x)); });
    b.querySelectorAll('[data-e]').forEach(x => x.onclick = () => { st.emoji = x.dataset.e; b.querySelectorAll('[data-e]').forEach(y => y.classList.toggle('on', y === x)); });
    b.querySelector('#shNo').onclick = () => hideSheet();
    b.querySelector('#shOk').onclick = () => {
      st.name = b.querySelector('#fName').value.trim();
      if (!st.name) { b.querySelector('#fName').focus(); return; }
      const id = tryCall('saveFolder', Object.assign(f ? {id: f.id} : {}, st));
      sheetClose = null; hideSheet(); loadFolders(); res(id);
    };
    if (!f) setTimeout(() => { const i = b.querySelector('#fName'); if (i) i.focus(); }, 60);
  });
}

// ---------- item rows ----------
function itemRow(it, opts) {
  opts = opts || {};
  const f = it.folder != null ? folderById(it.folder) : null;
  const k = kindIcon(it.kind);
  let snip = it.snipHtml || esc((it.snip || '').slice(0, 220)) || (it.kind === 'note' ? 'یادداشت خالی' : '— بدون گفتار —');
  const meta = [fmtDate(it.created)];
  if (it.dur) meta.push(faDigits(clock(it.dur)));
  const fchip = f && !opts.noFolder ? `<span class="fchip">${esc(f.emoji || '📁')} ${esc(f.name)}</span>` : '';
  let tail = '';
  if (opts.trash) {
    const left = Math.max(0, Math.ceil((it.deletedAt + TRASH_DAYS * DAY - Date.now()) / DAY));
    tail = `<span class="days">${left <= 0 ? 'امروز پاک می‌شود' : fa(left) + ' روز تا حذف خودکار'}</span>
      <div class="trow"><button class="restore" data-restore="${it.id}">${IC.restore}بازگردانی</button><button class="kill" data-kill="${it.id}">${IC.trash}حذف برای همیشه</button></div>`;
  }
  return `<div class="item" data-id="${it.id}"><div class="fileic ${k}">${IC[k]}</div><div class="minw"><div class="fname">${esc(it.title || 'بدون عنوان')}</div>
    <div class="meta">${meta.join(' · ')}${fchip}</div><div class="snip">${snip}</div>${tail}</div>${opts.trash ? '' : `<button class="more" data-more="${it.id}" aria-label="گزینه‌ها">${IC.more}</button>`}</div>`;
}
function bindList(el, refresh) {
  el.onclick = e => {
    const r = e.target.closest('[data-restore]'); if (r) { e.stopPropagation(); tryCall('restore', {id: +r.dataset.restore}); toast('بازگردانده شد'); refresh(); return; }
    const k = e.target.closest('[data-kill]'); if (k) { e.stopPropagation(); killForever(+k.dataset.kill, refresh); return; }
    const m = e.target.closest('[data-more]'); if (m) { e.stopPropagation(); itemMenu(+m.dataset.more, refresh); return; }
    const it = e.target.closest('.item'); if (it && !el.dataset.trash) openDetail(+it.dataset.id);
  };
}
async function killForever(id, refresh) {
  if (await confirmSheet('حذف برای همیشه؟', 'این مورد و فایل صوتی‌اش برای همیشه پاک می‌شود و قابل بازگشت نیست.', 'حذف', true)) { tryCall('deleteForever', {id}); toast('برای همیشه حذف شد'); refresh(); }
}
function itemMenu(id, refresh) {
  const it = tryCall('get', {id}); if (!it) return;
  menuSheet(it.title, [
    {label: 'باز کردن', icon: IC.note, run: () => openDetail(id)},
    {label: 'تغییر نام', icon: IC.edit, run: async () => { const v = await promptSheet('نام جدید', it.title); if (v) { tryCall('update', {id, fields: {title: v}}); refresh(); } }},
    {label: 'انتقال به پوشه', icon: IC.folder, run: async () => { const f = await folderPicker('انتقال به پوشه', it.folder); if (f !== undefined) { tryCall('update', {id, fields: {folder: f}}); toast('منتقل شد'); refresh(); } }},
    {label: 'انتقال به سطل زباله', icon: IC.trash, danger: true, run: () => { trashItem(id); refresh(); }}
  ]);
}
function trashItem(id) { tryCall('trash', {id}); loadFolders(); updateTrashBadge(); toast('به سطل زباله رفت · ۳۰ روز قابل بازگردانی است', 2600); }

// ---------- HOME ----------
function renderHome() {
  const sel = $('destSel'); let dest = null; try { dest = call('getPref', {k: 'destFolder'}); } catch (e) {}
  sel.innerHTML = `<option value="">بدون پوشه</option>` + folders.map(f => `<option value="${f.id}">${esc(f.emoji || '📁')} ${esc(f.name)}</option>`).join('') + `<option value="new">＋ پوشهٔ جدید…</option>`;
  sel.value = dest && folderById(+dest) ? dest : '';
  const items = tryCall('list', {limit: 5}) || [];
  $('recentList').innerHTML = items.length ? items.map(it => itemRow(it)).join('') : '<div class="empty">هنوز متنی ندارید. یک فایل صوتی انتخاب کنید یا ضبط را شروع کنید؛ متن‌ها اینجا و در آرشیو نگه داشته می‌شوند.</div>';
}
$('destSel').onchange = async e => {
  let v = e.target.value;
  if (v === 'new') { const id = await editFolder(null); v = id ? String(id) : ''; }
  tryCall('setPref', {k: 'destFolder', v}); renderHome();
};
bindList($('recentList'), () => refreshTab());
$('pickBtn').onclick = () => { if (window.SNLANG && !window.SNLANG.ensure()) return; if (A) A.pickFile(); else toast('فقط در اپ اندروید'); };
$('cancelBtn').onclick = () => { if (A) A.cancel(); };

// ---------- ARCHIVE ----------
const AR = {q: '', sort: 'new', folder: 'all'};
let arTimer = 0;
function matchRanges(text, qtoks) {
  // map searchKey characters back to positions in the original text
  let k = ''; const map = [];
  for (let i = 0; i < text.length; i++) {
    let c = NLP.key(text[i]);
    if (!c) continue;
    if (!/[\p{L}\p{N}]/u.test(c)) c = ' ';
    for (const ch of c) { k += ch; map.push(i); }
  }
  const out = [];
  for (const t of qtoks) { let p = k.indexOf(t); let n = 0; while (p >= 0 && n++ < 50) { out.push([map[p], map[p + t.length - 1] + 1]); p = k.indexOf(t, p + t.length); } }
  out.sort((a, b) => a[0] - b[0]);
  const merged = []; for (const r of out) { if (merged.length && r[0] <= merged[merged.length - 1][1]) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], r[1]); else merged.push(r.slice()); }
  return merged;
}
function snippetHtml(text, ranges) {
  if (!ranges.length) return esc(text.slice(0, 220));
  const a = Math.max(0, ranges[0][0] - 60), b = Math.min(text.length, a + 240);
  let s = a > 0 ? '…' : '', pos = a;
  for (const [x, y] of ranges) { if (x >= b) break; if (y <= pos) continue; s += esc(text.slice(pos, Math.max(pos, x))) + '<mark>' + esc(text.slice(Math.max(pos, x), Math.min(y, b))) + '</mark>'; pos = Math.min(y, b); }
  s += esc(text.slice(pos, b)) + (b < text.length ? '…' : '');
  return s;
}
function renderArchive() {
  const sel = $('arFolder');
  sel.innerHTML = `<option value="all">همهٔ پوشه‌ها</option><option value="none">بدون پوشه</option>` + folders.map(f => `<option value="${f.id}">${esc(f.emoji || '📁')} ${esc(f.name)}</option>`).join('');
  if (AR.folder !== 'all' && AR.folder !== 'none' && !folderById(+AR.folder)) AR.folder = 'all';
  sel.value = AR.folder;
  document.querySelectorAll('#arSort button').forEach(b => b.classList.toggle('on', b.dataset.v === AR.sort));
  const filter = {q: AR.q, sort: AR.sort};
  if (AR.folder === 'none') filter.folder = 'none'; else if (AR.folder !== 'all') filter.folder = +AR.folder;
  const items = tryCall('list', filter) || [];
  const qt = NLP.searchKey(AR.q).split(' ').filter(Boolean);
  if (qt.length) items.forEach(it => { const r = matchRanges(it.text || '', qt); const tr = matchRanges(it.title || '', qt); it.snipHtml = r.length ? snippetHtml(it.text, r) : esc((it.text || '').slice(0, 200)); if (tr.length) it.titleHit = true; });
  $('arCount').textContent = AR.q ? (items.length ? `${fa(items.length)} نتیجه برای «${AR.q}»` : '') : (items.length ? `${fa(items.length)} مورد` : '');
  $('arList').innerHTML = items.length ? items.map(it => itemRow(it)).join('') : `<div class="empty">${AR.q ? 'چیزی پیدا نشد. املای دیگری را امتحان کنید؛ «ي/ی»، «ك/ک»، نیم‌فاصله و ارقام فارسی/عربی یکسان در نظر گرفته می‌شوند.' : 'آرشیو خالی است.'}</div>`;
}
$('arQ').oninput = e => { AR.q = e.target.value; $('arClear').classList.toggle('hidden', !AR.q); clearTimeout(arTimer); arTimer = setTimeout(renderArchive, 180); };
$('arClear').onclick = () => { $('arQ').value = ''; AR.q = ''; $('arClear').classList.add('hidden'); renderArchive(); };
$('arSort').onclick = e => { const b = e.target.closest('button'); if (!b) return; AR.sort = b.dataset.v; renderArchive(); };
$('arFolder').onchange = e => { AR.folder = e.target.value; renderArchive(); };
bindList($('arList'), () => { loadFolders(); updateTrashBadge(); renderArchive(); });

// ---------- FOLDERS ----------
function renderFolders() {
  const sp = (id, emoji, color, name, meta) => `<div class="fcard special" data-f="${id}" style="--fc:${color}"><div class="femoji">${emoji}</div><div class="fn">${name}</div><div class="meta">${meta}</div></div>`;
  let h = sp('notes', '🗒️', '#6F8A62', 'یادداشت‌ها', `${fa(counts.notes || 0)} یادداشت`) + sp('none', '📄', '#7D8894', 'بدون پوشه', `${fa(counts.none || 0)} مورد`);
  h += folders.map(f => `<div class="fcard" data-f="${f.id}" style="--fc:${esc(f.color)}"><button class="more" data-fm="${f.id}" aria-label="گزینه‌ها">${IC.more}</button><div class="femoji">${esc(f.emoji || '📁')}</div>
    <div class="fn">${esc(f.name)}</div><div class="meta">${fa(f.count)} مورد${f.last ? ' · ' + fmtDate(f.last, true) : ''}</div></div>`).join('');
  $('folderGrid').innerHTML = h + (folders.length ? '' : '<div class="empty" style="grid-column:1/-1">برای هر درس یا موضوع یک پوشه بسازید؛ مثلاً «جزوه‌های آمار» یا «جلسات کاری».</div>');
}
$('folderGrid').onclick = e => {
  const m = e.target.closest('[data-fm]'); if (m) { e.stopPropagation(); folderMenu(folderById(+m.dataset.fm)); return; }
  const c = e.target.closest('[data-f]'); if (c) openFolder(c.dataset.f === 'notes' || c.dataset.f === 'none' ? c.dataset.f : +c.dataset.f);
};
$('newFolderBtn').onclick = async () => { const id = await editFolder(null); if (id) { toast('پوشه ساخته شد'); renderFolders(); } };
$('newNoteBtn').onclick = () => newNote(null);
function folderMenu(f) {
  if (!f) return;
  menuSheet(f.name, [
    {label: 'ویرایش نام، رنگ و نماد', icon: IC.edit, run: async () => { await editFolder(f); refreshAll(); }},
    {label: 'حذف پوشه', icon: IC.trash, danger: true, run: async () => {
      if (await confirmSheet('حذف پوشه؟', `پوشهٔ «${esc(f.name)}» حذف می‌شود. ${f.count ? fa(f.count) + ' مورد داخل آن پاک نمی‌شود و به «بدون پوشه» منتقل می‌شود.' : ''}`, 'حذف پوشه', true)) {
        tryCall('deleteFolder', {id: f.id}); toast('پوشه حذف شد');
        if (stack.includes('folderScreen') && FS.id === f.id) closeScreen('folderScreen'); else refreshAll();
      }
    }}
  ]);
}
function refreshAll() { loadFolders(); if (stack.includes('folderScreen')) renderFolderScreen(); refreshTab(); }
function newNote(folder) {
  const id = tryCall('createNote', {title: 'یادداشت ' + faDigits(new Date().toLocaleDateString('fa-IR-u-ca-persian', {month: 'long', day: 'numeric'})), folder, text: ''});
  if (id) { loadFolders(); openDetail(id, {edit: true}); }
}

// folder screen
const FS = {id: null};
function openFolder(id) { FS.id = id; openScreen('folderScreen'); renderFolderScreen(); }
function renderFolderScreen() {
  loadFolders();
  let items, name, emoji, color, filt;
  if (FS.id === 'notes') { name = 'یادداشت‌ها'; emoji = '🗒️'; color = '#6F8A62'; filt = {kind: 'note'}; }
  else if (FS.id === 'none') { name = 'بدون پوشه'; emoji = '📄'; color = '#7D8894'; filt = {folder: 'none'}; }
  else { const f = folderById(FS.id); if (!f) { closeScreen('folderScreen'); return; } name = f.name; emoji = f.emoji || '📁'; color = f.color; filt = {folder: f.id}; }
  items = tryCall('list', filt) || [];
  $('fsName').textContent = name; $('fsEmoji').textContent = emoji; $('fsEmoji').style.setProperty('--fc', color);
  $('fsMeta').textContent = `${fa(items.length)} مورد`;
  $('fsMenu').classList.toggle('hidden', typeof FS.id !== 'number');
  $('fsNewNote').innerHTML = IC.edit + (FS.id === 'notes' || FS.id === 'none' ? 'یادداشت جدید' : 'یادداشت جدید در این پوشه');
  $('fsList').innerHTML = items.length ? items.map(it => itemRow(it, {noFolder: typeof FS.id === 'number'})).join('') : '<div class="empty">این‌جا هنوز خالی است. یادداشت بنویسید یا از صفحهٔ اصلی، مقصد ذخیره را همین پوشه بگذارید.</div>';
}
$('fsMenu').onclick = () => folderMenu(folderById(FS.id));
$('fsNewNote').onclick = () => newNote(typeof FS.id === 'number' ? FS.id : null);
bindList($('fsList'), () => renderFolderScreen());

// ---------- TRASH ----------
function renderTrash() {
  const items = tryCall('list', {trash: true}) || [];
  $('trashCount').textContent = items.length ? `${fa(items.length)} مورد در سطل` : 'سطل زباله';
  $('emptyTrash').classList.toggle('hidden', !items.length);
  $('trashList').dataset.trash = '1';
  $('trashList').innerHTML = items.length ? items.map(it => itemRow(it, {trash: true})).join('') : '<div class="empty">سطل زباله خالی است.</div>';
}
bindList($('trashList'), () => { loadFolders(); updateTrashBadge(); renderTrash(); });
$('emptyTrash').onclick = async () => {
  if (await confirmSheet('خالی کردن سطل؟', 'همهٔ موارد سطل زباله و فایل‌های صوتی‌شان برای همیشه پاک می‌شوند.', 'خالی کن', true)) { const n = tryCall('emptyTrash'); toast(`${fa(n || 0)} مورد پاک شد`); refreshTab(); }
};

// ---------- DETAIL ----------
let playerTimer = 0;
function openDetail(id, opts) {
  opts = opts || {};
  const it = tryCall('get', {id}); if (!it) { toast('پیدا نشد'); return; }
  D.item = it; D.an = null; D.times = null; D.map = null; D.mapKey = null; D.cur = -1; D.editing = false; D.undo = []; D.redo = [];
  $('askQ').value = ''; $('askRes').innerHTML = '';
  // reset the editor UI left from a previous item
  $('dEditor').classList.add('hidden'); $('dText').classList.remove('hidden'); $('edTools').classList.add('hidden');
  $('edToggle').classList.remove('on'); $('edToggle').querySelector('span').textContent = 'ویرایش'; $('edStatus').textContent = '';
  openScreen('detail');
  renderDetailHead();
  if (window.SNAI) window.SNAI.onOpenDetail(it);
  setSeg(opts.seg || 'text');
  setupPlayer();
  if (opts.edit) setEditing(true);
}
function closeDetail() {
  if (D.editing) flushSave();
  clearInterval(playerTimer);
  if (A && A.playerClose) A.playerClose();
  D.item = null; D.map = null;
}
function renderDetailHead() {
  const it = D.item, f = it.folder != null ? folderById(it.folder) : null;
  $('dTitle').textContent = it.title || 'بدون عنوان';
  const m = [fmtDate(it.created)]; if (it.dur) m.push(fmtDur(it.dur)); m.push(f ? `${f.emoji || '📁'} ${f.name}` : 'بدون پوشه');
  $('dMeta').textContent = m.join(' · ');
}
function analysis() {
  const t = D.item.text || '';
  if (!D.an || D.an.text !== t) { D.an = NLP.analyze(t); D.times = D.item.words && D.item.hasAudio ? NLP.sentenceTimes(D.an, D.item.words) : null; D.map = null; }
  return D.an;
}
function setSeg(v) {
  D.seg = v;
  document.querySelectorAll('#dSeg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  ['text', 'sum', 'map', 'ask'].forEach(k => $('p-' + k).classList.toggle('hidden', k !== v));
  if (v !== 'text' && D.editing) setEditing(false);
  if (v === 'text') renderText();
  else if (v === 'sum') renderSummary();
  else if (v === 'map') renderMap();
  else if (v === 'ask') renderAskSugg();
  if (window.SNAI) window.SNAI.onSeg(v);
  $('dBody').scrollTop = 0;
}
$('dSeg').onclick = e => { const b = e.target.closest('button'); if (b) setSeg(b.dataset.v); };
$('dTitleWrap').onclick = async () => { const v = await promptSheet('نام', D.item.title); if (v) { tryCall('update', {id: D.item.id, fields: {title: v}}); D.item.title = v; renderDetailHead(); } };

// text pane
function renderText() {
  const it = D.item, an = analysis(), t = it.text || '';
  const box = $('dText');
  box.classList.toggle('noaudio', !D.times);
  if (!t.trim()) { box.innerHTML = `<span style="color:var(--muted)">${it.kind === 'note' ? 'این یادداشت خالی است؛ «ویرایش» را بزنید.' : 'گفتاری در این فایل پیدا نشد.'}</span>`; }
  else {
    let h = '', pos = 0;
    for (const s of an.sents) { h += esc(t.slice(pos, s.s)) + `<span class="sn" data-i="${s.i}">${esc(t.slice(s.s, s.e))}</span>`; pos = s.e; }
    h += esc(t.slice(pos)); box.innerHTML = h;
  }
  $('edRestore').classList.toggle('hidden', it.original == null);
  $('editedNote').classList.toggle('hidden', !(it.original != null && it.original !== it.text) || D.editing);
  if (D.cur >= 0) markCur(D.cur, false);
}
$('dText').onclick = e => {
  const s = e.target.closest('.sn'); if (!s || !D.times) return;
  if (window.getSelection && String(window.getSelection()).length) return;
  playFrom(+s.dataset.i);
};
function jumpTo(i) {
  if (D.seg !== 'text') setSeg('text');
  if (D.editing) setEditing(false);
  setTimeout(() => {
    const el = $('dText').querySelector(`.sn[data-i="${i}"]`); if (!el) return;
    el.scrollIntoView({block: 'center', behavior: 'smooth'});
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2200);
  }, 20);
}
// editor (autosave, undo/redo, restore original)
let saveTimer = 0, snapTimer = 0;
function setEditing(on) {
  D.editing = on;
  const ed = $('dEditor');
  $('edToggle').classList.toggle('on', on);
  $('edToggle').querySelector('span').textContent = on ? 'پایان ویرایش' : 'ویرایش';
  $('edTools').classList.toggle('hidden', !on);
  ed.classList.toggle('hidden', !on); $('dText').classList.toggle('hidden', on);
  if (on) { ed.value = D.item.text || ''; D.undo = [{v: ed.value, s: 0}]; D.redo = []; updUndo(); $('edStatus').textContent = '';
    autosize(); setTimeout(() => { try { ed.focus({preventScroll: true}); ed.setSelectionRange(0, 0); } catch (e) {} $('dBody').scrollTop = 0; }, 30); }
  else { flushSave(); renderText(); }
  $('editedNote').classList.toggle('hidden', on || !(D.item.original != null && D.item.original !== D.item.text));
}
$('edToggle').onclick = () => { if (D.seg !== 'text') setSeg('text'); setEditing(!D.editing); };
function updUndo() { $('edUndo').disabled = D.undo.length <= 1; $('edRedo').disabled = !D.redo.length; }
function snapshot() { const ed = $('dEditor'); const last = D.undo[D.undo.length - 1]; if (!last || last.v !== ed.value) { D.undo.push({v: ed.value, s: ed.selectionStart}); if (D.undo.length > 200) D.undo.shift(); D.redo = []; } updUndo(); }
function scheduleSave() { $('edStatus').textContent = 'در حال ذخیره…'; clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 700); }
function flushSave() {
  clearTimeout(saveTimer);
  if (!D.item || !D.editing && $('dEditor').classList.contains('hidden') && D.item.text === $('dEditor').value) return;
  const v = $('dEditor').value;
  if (v === D.item.text) { $('edStatus').textContent = D.editing ? 'ذخیره شد ✓' : ''; return; }
  if (tryCall('update', {id: D.item.id, fields: {text: v}}) !== null) { D.item.text = v; $('edStatus').textContent = 'ذخیره شد ✓'; }
}
function autosize() { const ed = $('dEditor'); const y = $('dBody').scrollTop; ed.style.height = 'auto'; ed.style.height = Math.max(ed.scrollHeight + 4, window.innerHeight * 0.55) + 'px'; $('dBody').scrollTop = y; }
$('dEditor').oninput = () => { autosize(); clearTimeout(snapTimer); snapTimer = setTimeout(snapshot, 450); scheduleSave(); };
function applyUndo(st) { const ed = $('dEditor'); ed.value = st.v; autosize(); try { ed.setSelectionRange(st.s, st.s); } catch (e) {} scheduleSave(); updUndo(); }
$('edUndo').onclick = () => { snapshot(); if (D.undo.length <= 1) return; D.redo.push(D.undo.pop()); applyUndo(D.undo[D.undo.length - 1]); };
$('edRedo').onclick = () => { if (!D.redo.length) return; const st = D.redo.pop(); D.undo.push(st); applyUndo(st); };
$('edRestore').onclick = async () => {
  if (!(await confirmSheet('بازگرداندن متن اصلی؟', 'متن به همان شکلی که از صدا تبدیل شده بود برمی‌گردد. (تا وقتی از این صفحه بیرون نرفته‌اید با «واگرد» می‌توانید برگردید.)', 'بازگرداندن'))) return;
  snapshot();
  tryCall('update', {id: D.item.id, fields: {original: 'restore'}});
  D.item.text = D.item.original;
  if (D.editing) { $('dEditor').value = D.item.text; snapshot(); $('edStatus').textContent = 'متن اصلی بازگردانده شد ✓'; }
  else renderText();
};
$('copyBtn').onclick = () => { const t = curText(); if (A) A.copy(t); else navigator.clipboard && navigator.clipboard.writeText(t); toast('متن کپی شد'); };
$('shareBtn').onclick = () => { if (A) A.share(curText()); };
$('saveBtn').onclick = () => { if (A) A.exportDoc('txt', baseName() + '.txt', curText(), 'save'); };
function curText() { if (D.editing) flushSave(); return D.item ? D.item.text || '' : ''; }
function baseName() { return (D.item.title || 'sadanevis').replace(/\.[a-z0-9]{2,4}$/i, '').trim() || 'sadanevis'; }

// summary pane
D.sumMode = 'medium';
function summaryFor(mode) { const an = analysis(); return NLP.summarize(an, mode || D.sumMode); }
function renderSummary() {
  if (window.SNAI) window.SNAI.renderSum();
  const an = analysis();
  document.querySelectorAll('#sumMode button').forEach(b => b.classList.toggle('on', b.dataset.v === D.sumMode));
  $('kwChips').innerHTML = an.kws.slice(0, 10).map(k => `<button data-q="${esc(k.label)}">${esc(k.label)}</button>`).join('');
  if (an.sents.length < 2) { $('sumList').innerHTML = '<div class="empty">متن برای خلاصه‌سازی خیلی کوتاه است.</div>'; return; }
  const sm = summaryFor();
  const N = an.sents.length;
  $('sumList').innerHTML = (sm.all ? '<div class="empty" style="margin-bottom:10px">متن کوتاه است؛ همهٔ جمله‌ها آمده‌اند.</div>' : '') + sm.sents.map((s, k) => {
    const where = `جملهٔ ${fa(s.i + 1)} از ${fa(N)}` + (D.times ? ` · ${faDigits(clock(D.times[s.i]))}` : '');
    return `<div class="sline"><span class="num ${D.sumMode === 'bullets' ? 'dot' : ''}">${D.sumMode === 'bullets' ? '' : fa(k + 1)}</span><div class="st">${esc(s.text)}<span class="where">${where}</span></div>
      <button class="jump" data-j="${s.i}" aria-label="رفتن به متن">${IC.jump}</button></div>`;
  }).join('');
}
$('sumMode').onclick = e => { const b = e.target.closest('button'); if (!b) return; D.sumMode = b.dataset.v; renderSummary(); };
$('sumList').onclick = e => { const j = e.target.closest('[data-j]'); if (j) jumpTo(+j.dataset.j); };
$('kwChips').onclick = e => { const b = e.target.closest('[data-q]'); if (b) { setSeg('ask'); $('askQ').value = b.dataset.q; doAsk(); } };
$('sumCopy').onclick = () => {
  const sm = summaryFor(); const t = sm.sents.map(s => (D.sumMode === 'bullets' ? '• ' : '') + s.text).join(D.sumMode === 'bullets' ? '\n' : ' ');
  if (A) A.copy(t); toast('چکیده کپی شد');
};

// mind map pane
function mapTree() { const t = window.SNAI && window.SNAI.currentTree(); return t || NLP.mindmap(analysis(), D.item.title); }
function renderMap() {
  if (window.SNAI && window.SNAI.renderMap()) return;   // AI mode draws its own map
  const an = analysis();
  if (an.sents.length < 2) { $('mapSvg').innerHTML = '<div class="empty" style="margin:20px">متن برای ساختن نمودار خیلی کوتاه است.</div>'; D.map = null; return; }
  $('mapLabel').textContent = window.SNAI ? 'نمودار آماری از کلیدواژه‌های خود متن (بدون هوش مصنوعی)' : '';
  if (D.map && D.mapKey === an.text) { requestAnimationFrame(() => D.map.fit()); return; }
  const draw = () => { D.map = MindMap.render($('mapSvg'), mapTree(), {onNode: i => jumpTo(i)}); D.mapKey = an.text; D.mapOpen = true; };
  if (document.fonts && document.fonts.load) document.fonts.load('700 14px Vazirmatn').then(draw, draw); else draw();
}
$('mZoomIn').onclick = () => D.map && D.map.zoom(1.25);
$('mZoomOut').onclick = () => D.map && D.map.zoom(0.8);
$('mFit').onclick = () => { if (!D.map) return; D.mapFull = !D.mapFull; D.map.fit(D.mapFull); };
$('mToggle').onclick = () => { if (!D.map) return; D.mapOpen = !D.mapOpen; if (D.mapOpen) D.map.expandAll(); else D.map.collapseAll(); };
$('mPng').onclick = () => { if (!A || analysis().sents.length < 2) return; const p = MindMap.toPNG(mapTree(), 2); A.exportDoc('png', baseName() + ' - نمودار.png', p.b64, 'save'); };

// ask pane
function renderAskSugg() {
  const an = analysis();
  $('askSugg').innerHTML = an.kws.slice(0, 6).map(k => `<button data-q="${esc(k.label)}">${esc(k.label)}</button>`).join('');
  setTimeout(() => { if (!$('askQ').value) $('askQ').focus(); }, 100);
}
$('askSugg').onclick = e => { const b = e.target.closest('[data-q]'); if (b) { $('askQ').value = b.dataset.q; doAsk(); } };
$('askForm').onsubmit = e => { e.preventDefault(); doAsk(); };
function hlSentence(s, match) {
  // <mark> the tokens whose stem matches the question
  const t = s.text; let h = '', pos = 0;
  for (const tk of s.tokens) { if (!match.has(tk.st)) continue; const a = tk.s - s.s, b = tk.e - s.s; h += esc(t.slice(pos, a)) + '<mark>' + esc(t.slice(a, b)) + '</mark>'; pos = b; }
  return h + esc(t.slice(pos));
}
function doAsk() {
  const q = $('askQ').value.trim(); if (!q) return;
  $('askQ').blur();
  if (window.SNAI && window.SNAI.ask(q)) return;   // AI answer mode
  const an = analysis(), r = NLP.bm25(an, q, {limit: 5});
  if (!r.results.length) { $('askRes').innerHTML = `<div class="empty">بخشی از متن با «${esc(q)}» مرتبط نبود. کلمه‌های اصلی سوال را عوض کنید یا کوتاه‌تر بنویسید.</div>`; return; }
  $('askRes').innerHTML = `<div class="count">${fa(r.results.length)} بخش مرتبط از متن:</div>` + r.results.map(x => {
    const first = x.sents[0];
    const body = x.sents.map(i => hlSentence(an.sents[i], r.match)).join(' ');
    const pct = Math.round(x.rel * 100);
    const at = D.times ? faDigits(clock(D.times[first])) : '';
    return `<div class="ans"><div class="rel"><span>ارتباط</span><span class="relbar"><i style="width:${pct}%"></i></span><span>جملهٔ ${fa(first + 1)}${at ? ' · ' + at : ''}</span></div>
      <div class="q">${body}</div><div class="go"><button data-j="${first}">${IC.jump}رفتن به متن</button>${D.times ? `<button data-p="${first}">${IC.play}پخش از اینجا</button>` : ''}</div></div>`;
  }).join('');
}
$('askRes').onclick = e => { const j = e.target.closest('[data-j]'); if (j) { jumpTo(+j.dataset.j); return; } const p = e.target.closest('[data-p]'); if (p) { playFrom(+p.dataset.p); } };

// detail menu
$('dMenu').onclick = () => {
  const it = D.item;
  menuSheet(it.title, [
    {label: 'تغییر نام', icon: IC.edit, run: () => $('dTitleWrap').onclick()},
    {label: 'انتقال به پوشه', icon: IC.folder, run: async () => { const f = await folderPicker('انتقال به پوشه', it.folder); if (f !== undefined) { tryCall('update', {id: it.id, fields: {folder: f}}); it.folder = f; loadFolders(); renderDetailHead(); toast('منتقل شد'); } }},
    {label: 'کپی کل متن', icon: IC.copy, run: () => $('copyBtn').onclick()},
    {label: 'اشتراک متن', icon: IC.share, run: () => $('shareBtn').onclick()},
    {label: 'انتقال به سطل زباله', icon: IC.trash, danger: true, run: () => { const id = it.id; closeScreen('detail'); trashItem(id); refreshAll(); }}
  ]);
};

// ---------- export ----------
const EX = {fmt: localStorage.getItem('ex.fmt') || 'pdf', sum: localStorage.getItem('ex.sum') !== '0', map: localStorage.getItem('ex.map') !== '0'};
$('dExport').onclick = () => {
  if (D.editing) flushSave();
  const short = analysis().sents.length < 2;
  const b = sheet(`<h3>خروجی گرفتن</h3><div class="fmt">
      <button data-f="pdf"><span>PDF</span><small>برای چاپ و ارسال</small></button>
      <button data-f="docx"><span>Word</span><small>‎.docx قابل ویرایش</small></button>
      <button data-f="txt"><span>متن ساده</span><small>‎.txt</small></button>
      <button data-f="png"><span>تصویر نمودار</span><small>‎.png</small></button></div>
    <label class="check" id="exSumL"><input type="checkbox" id="exSum"> چکیده را هم بیاور (${D.sumMode === 'short' ? 'کوتاه' : D.sumMode === 'bullets' ? 'نکته‌وار' : 'متوسط'})</label>
    <label class="check" id="exMapL"><input type="checkbox" id="exMap"> نمودار ذهنی را هم بیاور</label>
    <div class="btns"><button id="exShare">اشتراک</button><button id="exSave" class="primary">ذخیره در فایل</button></div>`);
  const sync = () => {
    b.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === EX.fmt));
    const rich = EX.fmt === 'pdf' || EX.fmt === 'docx';
    b.querySelector('#exSumL').classList.toggle('dis', !rich || short); b.querySelector('#exMapL').classList.toggle('dis', !rich || short);
    b.querySelector('#exSum').disabled = !rich || short; b.querySelector('#exMap').disabled = !rich || short;
    b.querySelector('#exSum').checked = EX.sum; b.querySelector('#exMap').checked = EX.map;
  };
  b.querySelectorAll('[data-f]').forEach(x => x.onclick = () => { EX.fmt = x.dataset.f; if (EX.fmt === 'png' && short) { toast('متن برای نمودار کوتاه است'); EX.fmt = 'pdf'; } localStorage.setItem('ex.fmt', EX.fmt); sync(); });
  b.querySelector('#exSum').onchange = e => { EX.sum = e.target.checked; localStorage.setItem('ex.sum', EX.sum ? '1' : '0'); };
  b.querySelector('#exMap').onchange = e => { EX.map = e.target.checked; localStorage.setItem('ex.map', EX.map ? '1' : '0'); };
  b.querySelector('#exSave').onclick = () => { hideSheet(); doExport('save'); };
  b.querySelector('#exShare').onclick = () => { hideSheet(); doExport('share'); };
  sync();
};
function exportMeta() {
  const it = D.item; const m = [fmtDate(it.created)]; if (it.dur) m.push(fmtDur(it.dur) + ' صدا');
  const f = it.folder != null ? folderById(it.folder) : null; if (f) m.push(f.name);
  return m.join(' · ');
}
function buildExport() {
  const it = D.item, an = analysis(), short = an.sents.length < 2;
  const aiSum = window.SNAI && window.SNAI.exportSummary();
  const sum = !short && EX.sum ? (aiSum || summaryFor().sents.map(s => s.text)) : null;
  const png = !short && EX.map ? MindMap.toPNG(mapTree(), 2) : null;
  return {title: baseName(), meta: exportMeta(), summary: sum, png, text: it.text || ''};
}
function exportHtml(x) {
  const paras = x.text.split(/\n[ \t]*\n+/).filter(p => p.trim()).map(p => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(x.title)}</title><style>
@font-face{font-family:Vazirmatn;src:url("../fonts/Vazirmatn-Regular.ttf") format("truetype");font-weight:400}
@font-face{font-family:Vazirmatn;src:url("../fonts/Vazirmatn-Bold.ttf") format("truetype");font-weight:700 900}
@page{size:A4}
html,body{margin:0;background:#fff}
body{font-family:Vazirmatn,sans-serif;color:#1F2A36;font-size:12pt;line-height:1.95;direction:rtl;text-align:right;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hd{border-bottom:1.5pt solid #C0D5E8;padding-bottom:8pt;margin-bottom:14pt}
h1{font-size:20pt;font-weight:700;margin:0 0 2pt;line-height:1.5}
.meta{color:#5F6B78;font-size:10pt}
h2{font-size:14pt;font-weight:700;color:#2F4B66;margin:16pt 0 6pt;break-after:avoid;page-break-after:avoid}
p{margin:0 0 8pt;text-align:justify}
ul{margin:0 0 6pt;padding:0 16pt 0 0}
li{margin:0 0 4pt;text-align:justify}
.map{text-align:center;break-inside:avoid;page-break-inside:avoid}
.map img{max-width:100%;max-height:235mm;border:0.6pt solid #DDE4EB;border-radius:6pt}
.ft{margin-top:18pt;color:#8C98A4;font-size:8.5pt;text-align:center}
</style></head><body><div class="hd"><h1>${esc(x.title)}</h1><div class="meta">${esc(x.meta)}</div></div>
${x.summary ? `<h2>چکیده</h2><ul>${x.summary.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
${x.png ? `<h2>نمودار ذهنی</h2><div class="map"><img src="data:image/png;base64,${x.png.b64}"></div>` : ''}
<h2>متن کامل</h2>${paras || '<p>—</p>'}<div class="ft">ساخته‌شده با صدانویس · کاملاً آفلاین</div></body></html>`;
}
let exBusy = false;
function doExport(mode) {
  if (!A || exBusy) return;
  const name = baseName();
  if (EX.fmt === 'txt') { A.exportDoc('txt', name + '.txt', curText(), mode); return; }
  if (EX.fmt === 'png') { const p = MindMap.toPNG(mapTree(), 2); A.exportDoc('png', name + ' - نمودار.png', p.b64, mode); return; }
  exBusy = true; toast('در حال ساخت فایل…', 1500);
  setTimeout(() => {
    try {
      const x = buildExport();
      if (EX.fmt === 'pdf') A.exportDoc('pdf', name + '.pdf', exportHtml(x), mode);
      else A.exportDoc('docx', name + '.docx', JSON.stringify({title: x.title, meta: x.meta, summary: x.summary, text: x.text, png: x.png ? x.png.b64 : ''}), mode);
    } catch (e) { toast('ساخت فایل ممکن نشد'); }
    exBusy = false;
  }, 30);
}
window.SN_EXPORT = {buildExport, exportHtml};   // for desktop tests

// ---------- audio player ----------
function setupPlayer() {
  const it = D.item;
  const ok = it.hasAudio && A && A.playerOpen && A.playerOpen(it.id);
  $('player').classList.toggle('hidden', !ok);
  $('dBody').style.paddingBottom = ok ? '150px' : '';
  clearInterval(playerTimer);
  if (!ok) return;
  D.speed = 1; $('pSpeed').textContent = '۱×'; if (A.playerSpeed) A.playerSpeed(1);
  updPlayer();
  playerTimer = setInterval(updPlayer, 250);
}
let seeking = false;
function updPlayer() {
  if (!D.item || !A) return;
  let st; try { st = JSON.parse(A.playerState()); } catch (e) { return; }
  if (!st.open) return;
  $('pPlay').innerHTML = st.playing ? IC.pause : IC.play;
  $('pPlay').setAttribute('aria-label', st.playing ? 'توقف' : 'پخش');
  $('pCur').textContent = clock(st.pos); $('pDur').textContent = clock(st.dur);
  if (!seeking && st.dur > 0) $('pSeek').value = Math.round(st.pos / st.dur * 1000);
  if (D.times) {
    let i = -1; for (let k = 0; k < D.times.length; k++) { if (D.times[k] <= st.pos + 0.05) i = k; else break; }
    if (i !== D.cur && (st.playing || D.cur >= 0)) markCur(i, st.playing);
  }
}
function markCur(i, scroll) {
  D.cur = i;
  const box = $('dText');
  box.querySelectorAll('.sn.cur').forEach(e => e.classList.remove('cur'));
  if (i < 0) return;
  const el = box.querySelector(`.sn[data-i="${i}"]`);
  if (!el) return;
  el.classList.add('cur');
  if (scroll && D.seg === 'text' && !D.editing) {
    const r = el.getBoundingClientRect(), H = window.innerHeight;
    if (r.top < 120 || r.bottom > H - 170) el.scrollIntoView({block: 'center', behavior: 'smooth'});
  }
}
function playFrom(i) {
  if (!D.times || !A) return;
  if ($('player').classList.contains('hidden')) return;
  A.playerSeek(Math.max(0, D.times[i] - 0.15)); A.playerPlay(); markCur(i, false); setTimeout(updPlayer, 80);
}
$('pPlay').onclick = () => { let st = {}; try { st = JSON.parse(A.playerState()); } catch (e) {} if (st.playing) A.playerPause(); else A.playerPlay(); setTimeout(updPlayer, 60); };
$('pSeek').oninput = () => { seeking = true; };
$('pSeek').onchange = e => { let st = {}; try { st = JSON.parse(A.playerState()); } catch (x) {} if (st.dur) A.playerSeek(st.dur * e.target.value / 1000); seeking = false; setTimeout(updPlayer, 60); };
$('pSpeed').onclick = () => { const s = [1, 1.5, 2]; D.speed = s[(s.indexOf(D.speed || 1) + 1) % 3]; $('pSpeed').textContent = (D.speed === 1.5 ? '۱٫۵' : fa(D.speed)) + '×'; A.playerSpeed(D.speed); };

// ---------- recording ----------
let recTimer = 0, recState = 'idle';
const meterBars = []; (function () { const m = $('meter'); for (let i = 0; i < 36; i++) { const b = document.createElement('i'); m.appendChild(b); meterBars.push(b); } })();
const levels = new Array(36).fill(0);
$('recBtn').onclick = () => { if (window.SNLANG && !window.SNLANG.ensure()) return; if (!A || !A.recStart) { toast('فقط در اپ اندروید'); return; } A.recStart(); };
$('recPause').onclick = () => { if (recState === 'recording') A.recPause(); else A.recResume(); setTimeout(pollRec, 80); };
$('recStop').onclick = () => { A.recStop(); $('recState').textContent = 'در حال ذخیره…'; };
$('recCancel').onclick = async () => { if (await confirmSheet('لغو ضبط؟', 'صدای ضبط‌شده دور ریخته می‌شود.', 'لغو ضبط', true)) A.recCancel(); };
function pollRec() {
  let st; try { st = JSON.parse(A.recStatus()); } catch (e) { return; }
  recState = st.state;
  const on = st.state !== 'idle';
  $('recCard').classList.toggle('hidden', !on);
  $('pickCard').classList.toggle('hidden', on || !$('workCard').classList.contains('hidden'));
  if (!on) { clearInterval(recTimer); recTimer = 0; return; }
  const s = Math.floor(st.ms / 1000), p = n => String(n).padStart(2, '0');
  $('recTime').textContent = faDigits(s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`);
  const paused = st.state === 'paused';
  $('recState').textContent = paused ? 'متوقف موقت' : 'در حال ضبط';
  $('recDot').classList.toggle('paused', paused);
  $('recPause').innerHTML = paused ? IC.mic : IC.pauseO; $('recPauseLbl').textContent = paused ? 'ادامه' : 'توقف موقت';
  levels.shift(); levels.push(paused ? 0 : st.level);
  meterBars.forEach((b, i) => { b.style.height = (4 + levels[i] * 50) + 'px'; });
}
function startRecPoll() { if (!recTimer) recTimer = setInterval(pollRec, 120); pollRec(); }

// ---------- transcription events ----------
function joinWords(ws) { return NLP.joinWords(ws).text.replace(/[ \t]+\n/g, '\n').trim(); }
let job = null;
function showWork(on) { $('workCard').classList.toggle('hidden', !on); $('pickCard').classList.toggle('hidden', on || recState !== 'idle'); }
function setP(p, t) { const v = Math.max(0, Math.min(1, p || 0)); $('wBar').style.width = (v * 100).toFixed(1) + '%'; $('wPct').textContent = fa(Math.round(v * 100)) + '٪'; if (t) $('wStage').textContent = t; }
window.sn = {
  back() {
    if (!$('sheet').classList.contains('hidden')) { hideSheet(); return true; }
    if (stack.length) { closeScreen(stack[stack.length - 1]); return true; }
    if (tab !== 'home') { setTab('home'); return true; }
    return false;
  },
  onEvent(ev) {
    switch (ev.type) {
      case 'start': job = {name: ev.name, words: []}; $('wName').textContent = ev.name; $('wMeta').textContent = ev.dur ? fmtDur(ev.dur) : (ev.kind === 'rec' ? 'ضبط مستقیم' : ''); $('wLive').textContent = ''; setP(0, 'آماده‌سازی…'); showWork(true); if (tab !== 'home' && !stack.length) setTab('home'); break;
      case 'busy': if (!job) { job = {name: '', words: []}; $('wName').textContent = 'در حال تبدیل…'; showWork(true); } break;
      case 'stage': if (!job) { job = {name: '', words: []}; showWork(true); } setP(ev.p || 0, ev.text); break;
      case 'words': if (job) { job.words.push(...ev.words); $('wLive').textContent = joinWords(job.words); $('wLive').scrollTop = 1e9; setP(ev.p, 'در حال تبدیل…'); } break;
      case 'progress': setP(ev.p, ev.text || 'در حال تبدیل…'); break;
      case 'done': {
        job = null; showWork(false); loadFolders();
        if (window.SNAI) setTimeout(() => window.SNAI.onTranscribed(ev.id), 600);
        if (ev.note) toast(ev.note, 3000); else toast('متن آماده شد ✓');
        if (!stack.includes('detail')) openDetail(ev.id); else refreshTab();
        break;
      }
      case 'error': job = null; showWork(false); toast(ev.text || 'خطا', 3000); break;
      case 'cancelled': job = null; showWork(false); toast('لغو شد'); break;
      case 'recStarted': startRecPoll(); if (tab !== 'home') setTab('home'); break;
      case 'recDone': pollRec(); break;
      case 'recError': pollRec(); toast(ev.text || 'ضبط ممکن نشد', 3000); break;
      case 'playerEnd': updPlayer(); break;
      case 'export':
        if (ev.state === 'saved') toast('فایل ذخیره شد ✓');
        else if (ev.state === 'fail' || ev.state === 'print') toast(ev.text || 'ناموفق', 3200);
        break;
      case 'needLang': job = null; showWork(false); if (window.SNLANG) window.SNLANG.onEvent(ev); break;
      case 'asrState': case 'asrDl': if (window.SNLANG) window.SNLANG.onEvent(ev); break;
      case 'resume': if (A && A.recStatus) startRecPoll(); if (!stack.length) refreshTab(); if (window.SNAI) window.SNAI.onEvent(ev); if (window.SNLANG) window.SNLANG.onEvent(ev); break;
      default: if (window.SNAI) window.SNAI.onEvent(ev);
    }
  }
};

// ---------- about ----------
$('aboutBtn').onclick = e => {
  e.preventDefault();
  const b = sheet(`<h3>درباره صدانویس</h3>
  <p>صدانویس فایل‌های صوتی و ویدیویی را با مدل‌های TinyASR (فارسی و ده‌ها زبان دیگر)، کاملاً روی گوشی و بدون اینترنت، به متن تبدیل می‌کند. چکیده، نمودار و پرسش‌وپاسخ هم بدون هوش مصنوعی (روش‌های آماری روی خود متن) و هم با یک مدل زبانی کوچک روی خود گوشی (Qwen3، با llama.cpp) ساخته می‌شوند. هر زبان و مدل فقط یک بار دانلود می‌شود و بعد همه‌چیز آفلاین است؛ هیچ متن یا فایلی از گوشی خارج نمی‌شود. اینترنت فقط برای دانلود زبان‌ها و مدل استفاده می‌شود.</p>
  <p>• TinyASR و مدل‌های آن © Dmitry Karaush / Telegram — مجوز GPL-3.0-or-later<br>github.com/dkaraush/tinyasr</p>
  <p>• Silero VAD — مجوز MIT</p>
  <p>• llama.cpp / ggml © The ggml authors — مجوز MIT</p>
  <p>• مدل‌های Qwen3 © Alibaba Cloud (Qwen) — مجوز Apache-2.0؛ فایل‌های GGUF از unsloth</p>
  <p>• فونت وزیرمتن © The Vazirmatn Project Authors — مجوز SIL OFL 1.1</p>
  <p>• صدانویس خودش متن‌باز است و تحت مجوز GPL-3.0-or-later منتشر می‌شود.</p>
  <p style="direction:ltr;text-align:right">v${esc(A && A.version ? A.version() : '3.0')}</p>
  <div class="btns"><button class="primary" id="abOk">باشه</button></div>`);
  b.querySelector('#abOk').onclick = hideSheet;
};

// ---------- internals for aiui.js (AI features) ----------
window.SNAPP = {$, A, D, esc, fa, faDigits, clock, toast, sheet, hideSheet, menuSheet, confirmSheet, promptSheet, call, tryCall, IC,
  analysis, jumpTo, playFrom, renderText, renderDetailHead, setSeg, openDetail, openScreen, closeScreen, stack, loadFolders,
  folders: () => folders, setTab, curText, flushSave, setEditing, refreshTab, fmtDate, renderMap, renderSummary, baseName,
  get tab() { return tab; }, setSheetClose: f => { sheetClose = f; }};

// ---------- start ----------
setTab('home');
if (A && A.recStatus) { try { if (JSON.parse(A.recStatus()).state !== 'idle') startRecPoll(); } catch (e) {} }
if (A && A.ready) A.ready();
})();
