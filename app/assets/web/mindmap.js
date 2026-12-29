// صدانویس — GPL-3.0-or-later. Interactive RTL mind map (SVG): root on the right, branches grow to the left.
// Zoom (wheel / pinch / buttons), pan (drag), collapse (the small +/− knob), tap a label -> onNode(sentenceIndex).
// toPNG() redraws the fully expanded map on a canvas (same layout) for saving / exports.
(function (root) {
'use strict';
// muted tones around the brand blue #C0D5E8: slate, dusty teal, muted sage, soft sand, dusty rose, steel, mauve, clay
const PALETTE = ['#4F6D8A', '#4E8582', '#6F8A62', '#A88A5A', '#A86F78', '#5E86A8', '#7E7397', '#9A7663'];
const ROOT = {light: '#2F4B66', dark: '#C0D5E8'};
const STY = {
  root:   {font: 800, size: 17, padX: 18, padY: 12, maxW: 230, lines: 3, rx: 14},
  branch: {font: 700, size: 14.5, padX: 14, padY: 9, maxW: 210, lines: 2, rx: 12},
  leaf:   {font: 500, size: 13, padX: 14, padY: 8, maxW: 250, lines: 3, rx: 10}
};
const GAP_X = {branch: 64, leaf: 46}, GAP_Y = {leaf: 10, branch: 26};
const LINE = 1.55;
let mctx = null;
function measure(txt, st) {
  if (!mctx) mctx = document.createElement('canvas').getContext('2d');
  mctx.font = `${st.font} ${st.size}px Vazirmatn, system-ui, sans-serif`;
  return mctx.measureText(txt).width;
}
function wrap(txt, st) {
  const words = String(txt).split(/\s+/).filter(Boolean);
  const lines = []; let cur = '';
  const maxW = st.maxW - st.padX * 2;
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (measure(t, st) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > st.lines) { lines.length = st.lines; lines[st.lines - 1] = lines[st.lines - 1].replace(/…?$/, '…'); }
  return lines;
}
function prep(node, depth, color, ids) {
  node.id = ids.n++;
  node.depth = depth;
  node.color = color;
  const st = STY[node.kind] || STY.leaf;
  node.lines = wrap(node.label, st);
  node.w = Math.min(st.maxW, Math.max(...node.lines.map(l => measure(l, st))) + st.padX * 2);
  node.w = Math.max(node.w, node.kind === 'root' ? 90 : 56);
  node.h = node.lines.length * st.size * LINE + st.padY * 2;
  (node.children || []).forEach((c, i) => prep(c, depth + 1, depth === 0 ? PALETTE[i % PALETTE.length] : color, ids));
}
// tidy vertical layout; x = right edge (RTL: children to the left, x negative)
function layout(tree, collapsed, expandAll) {
  const vis = n => (!expandAll && collapsed.has(n.id)) ? [] : (n.children || []);
  function size(n) {
    const ch = vis(n);
    if (!ch.length) return (n._h = n.h);
    let t = 0; ch.forEach((c, i) => { t += size(c) + (i ? (c.kind === 'leaf' ? GAP_Y.leaf : GAP_Y.branch) : 0); });
    return (n._h = Math.max(n.h, t));
  }
  function place(n, right, top) {
    n.x = right; n.y = top + n._h / 2 - n.h / 2;
    const ch = vis(n);
    if (!ch.length) return;
    let t = 0; ch.forEach((c, i) => { t += c._h + (i ? (c.kind === 'leaf' ? GAP_Y.leaf : GAP_Y.branch) : 0); });
    let y = top + (n._h - t) / 2;
    ch.forEach((c, i) => {
      if (i) y += c.kind === 'leaf' ? GAP_Y.leaf : GAP_Y.branch;
      place(c, right - n.w - GAP_X[c.kind === 'leaf' ? 'leaf' : 'branch'], y);
      y += c._h;
    });
  }
  size(tree); place(tree, 0, 0);
  const all = []; (function walk(n) { all.push(n); vis(n).forEach(walk); })(tree);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  all.forEach(n => { x0 = Math.min(x0, n.x - n.w - 14); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y + n.h); });
  return {nodes: all, vis, box: {x: x0 - 16, y: y0 - 16, w: x1 - x0 + 32, h: y1 - y0 + 32}};
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])); }
function deepen(hex, f) { const n = parseInt(hex.slice(1), 16), m = (c, t) => Math.round(c + (t - c) * f); return `rgb(${m(n >> 16, 0x1F)},${m((n >> 8) & 255, 0x2A)},${m(n & 255, 0x36)})`; }   // toward #1F2A36: AA text contrast
function alpha(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function count(n) { let c = 0; (n.children || []).forEach(x => { c += 1 + count(x); }); return c; }

function render(container, tree, opts) {
  opts = opts || {};
  const ids = {n: 0};
  prep(tree, 0, PALETTE[0], ids);
  const collapsed = new Set();
  const dark = () => document.documentElement.dataset.theme === 'dark';
  container.innerHTML = '';
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'mm-svg');
  svg.style.touchAction = 'none';
  container.appendChild(svg);
  const vp = document.createElementNS(NS, 'g');
  svg.appendChild(vp);
  let tx = 0, ty = 0, sc = 1, L;

  function nodeSvg(n) {
    const st = STY[n.kind] || STY.leaf, d = dark();
    const x = n.x - n.w, y = n.y;
    let fill, stroke, txt, extra = '';
    if (n.kind === 'root') { fill = d ? ROOT.dark : ROOT.light; stroke = 'none'; txt = d ? '#13202B' : '#ffffff'; }
    else if (n.kind === 'branch') { fill = alpha(n.color, d ? 0.24 : 0.12); stroke = n.color; txt = d ? '#E6EDF3' : deepen(n.color, 0.45); }
    else { fill = d ? '#202D3A' : '#ffffff'; stroke = d ? '#33465A' : '#DDE4EB'; txt = d ? '#E6EDF3' : '#1F2A36';
      extra = `<rect x="${n.x - 5}" y="${y + 6}" width="3.5" height="${n.h - 12}" rx="2" fill="${n.color}"/>`; }
    const lh = st.size * LINE;
    const tsp = n.lines.map((l, i) => `<tspan x="${n.x - st.padX}" y="${y + st.padY + lh * i + lh * 0.72}">${esc(l)}</tspan>`).join('');
    let knob = '';
    if ((n.children || []).length) {
      const c = collapsed.has(n.id), kx = x - 1, ky = y + n.h / 2;
      knob = `<g class="mm-knob" data-k="${n.id}"><circle cx="${kx}" cy="${ky}" r="11" fill="${d ? '#1A2530' : '#fff'}" stroke="${n.kind === 'root' ? (d ? ROOT.dark : ROOT.light) : n.color}" stroke-width="1.6"/>` +
        `<text x="${kx}" y="${ky + 4.5}" text-anchor="middle" font-size="${c ? 11 : 15}" font-weight="700" fill="${n.kind === 'root' ? (d ? ROOT.dark : ROOT.light) : n.color}" direction="ltr">${c ? fa(count(n)) : '−'}</text></g>`;
    }
    return `<g class="mm-node mm-${n.kind}" data-n="${n.id}"><rect x="${x}" y="${y}" width="${n.w}" height="${n.h}" rx="${st.rx}" fill="${fill}" stroke="${stroke}" stroke-width="${n.kind === 'leaf' ? 1 : 1.6}"/>${extra}` +
      `<text direction="rtl" text-anchor="start" font-family="Vazirmatn, system-ui, sans-serif" font-size="${st.size}" font-weight="${st.font}" fill="${txt}">${tsp}</text>` +
      (n.full ? `<title>${esc(n.full)}</title>` : '') + `</g>` + knob;
  }
  function edges() {
    let s = '';
    for (const n of L.nodes) for (const c of L.vis(n)) {
      const px = n.x - n.w, py = n.y + n.h / 2, cx = c.x, cy = c.y + c.h / 2, dx = Math.max(18, (px - cx) * 0.5);
      s += `<path d="M${px},${py} C${px - dx},${py} ${cx + dx},${cy} ${cx},${cy}" fill="none" stroke="${n.kind === 'root' ? c.color : n.color}" stroke-opacity="${c.kind === 'leaf' ? 0.55 : 0.85}" stroke-width="${c.kind === 'leaf' ? 1.6 : 2.6}" stroke-linecap="round"/>`;
    }
    return s;
  }
  function draw() {
    L = layout(tree, collapsed, false);
    vp.innerHTML = `` +
      edges() + L.nodes.map(nodeSvg).join('');
    apply();
  }
  function apply() { vp.setAttribute('transform', `translate(${tx},${ty}) scale(${sc})`); }
  // full = whole map in view; otherwise a readable scale (>= 0.62) anchored on the root at the right edge
  function fit(full) {
    const r = svg.getBoundingClientRect(); const b = L.box;
    if (!r.width || !r.height) return;
    sc = Math.min(1.25, Math.min(r.width / b.w, r.height / b.h));
    sc = Math.max(sc, 0.2);
    tx = (r.width - b.w * sc) / 2 - b.x * sc;
    ty = (r.height - b.h * sc) / 2 - b.y * sc;
    if (full !== true && sc < 0.62) {
      sc = 0.62;
      tx = r.width - 12 - (b.x + b.w) * sc;
      ty = r.height / 2 - (tree.y + tree.h / 2) * sc;
    }
    apply();
  }
  function zoomAt(f, cx, cy) {
    const ns = Math.max(0.2, Math.min(3.5, sc * f));
    tx = cx - (cx - tx) * ns / sc; ty = cy - (cy - ty) * ns / sc; sc = ns; apply();
  }
  // gestures
  const pts = new Map(); let moved = false, start = null, pinch = null;
  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pts.size === 1) { moved = false; start = {x: e.clientX, y: e.clientY, tx, ty, target: e.target}; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), sc, tx, ty, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2}; moved = true; }
  });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, {x: e.clientX, y: e.clientY});
    const r = svg.getBoundingClientRect();
    if (pts.size === 2 && pinch) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ns = Math.max(0.2, Math.min(3.5, pinch.sc * d / pinch.d));
      const mx = pinch.mx - r.left, my = pinch.my - r.top;
      tx = mx - (mx - pinch.tx) * ns / pinch.sc + ((a.x + b.x) / 2 - pinch.mx);
      ty = my - (my - pinch.ty) * ns / pinch.sc + ((a.y + b.y) / 2 - pinch.my);
      sc = ns; apply();
    } else if (pts.size === 1 && start) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) > 6) moved = true;
      if (moved) { tx = start.tx + dx; ty = start.ty + dy; apply(); }
    }
  });
  const up = e => {
    const was = pts.has(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (was && pts.size === 0 && !moved && start && e.type === 'pointerup') {
      const t = start.target;
      const k = t.closest && t.closest('.mm-knob');
      if (k) { const id = +k.dataset.k; if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id); draw(); }
      else {
        const g = t.closest && t.closest('.mm-node');
        if (g) { const n = L.nodes.find(x => x.id === +g.dataset.n); if (n && opts.onNode && n.s != null) opts.onNode(n.s, n); }
      }
    }
    if (pts.size === 0) start = null;
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left, e.clientY - r.top); }, {passive: false});

  draw();
  requestAnimationFrame(fit);

  return {
    fit, redraw: draw,
    zoom(f) { const r = svg.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); },
    expandAll() { collapsed.clear(); draw(); fit(); },
    collapseAll() { (tree.children || []).forEach(c => { if ((c.children || []).length) collapsed.add(c.id); }); draw(); fit(); },
    toPNG(scale) { return toPNG(tree, scale || 2); }
  };
}

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
/** Fully expanded map, light colours, as PNG base64 (no data: prefix). Prepares the tree if render() hasn't. */
function toPNG(tree, scale) {
  if (tree.id == null) prep(tree, 0, PALETTE[0], {n: 0});
  const L = layout(tree, new Set(), true);
  const b = L.box;
  let s = scale;
  if (b.w * s > 4200) s = 4200 / b.w;
  if (b.h * s > 6000) s = Math.min(s, 6000 / b.h);
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(b.w * s); cv.height = Math.ceil(b.h * s);
  const ctx = cv.getContext('2d');
  ctx.scale(s, s); ctx.translate(-b.x, -b.y);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(b.x, b.y, b.w, b.h);
  for (const n of L.nodes) for (const c of L.vis(n)) {
    const px = n.x - n.w, py = n.y + n.h / 2, cx = c.x, cy = c.y + c.h / 2, dx = Math.max(18, (px - cx) * 0.5);
    ctx.beginPath(); ctx.moveTo(px, py); ctx.bezierCurveTo(px - dx, py, cx + dx, cy, cx, cy);
    ctx.strokeStyle = n.kind === 'root' ? c.color : n.color; ctx.globalAlpha = c.kind === 'leaf' ? 0.55 : 0.85;
    ctx.lineWidth = c.kind === 'leaf' ? 1.6 : 2.6; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalAlpha = 1;
  }
  for (const n of L.nodes) {
    const st = STY[n.kind] || STY.leaf, x = n.x - n.w, y = n.y;
    rr(ctx, x, y, n.w, n.h, st.rx);
    let txt;
    if (n.kind === 'root') {
      ctx.fillStyle = ROOT.light; ctx.fill(); txt = '#fff';
    } else if (n.kind === 'branch') {
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.fillStyle = alpha(n.color, 0.12); ctx.fill();
      ctx.strokeStyle = n.color; ctx.lineWidth = 1.6; ctx.stroke(); txt = deepen(n.color, 0.45);
    } else {
      ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#DDE4EB'; ctx.lineWidth = 1; ctx.stroke();
      rr(ctx, n.x - 5, y + 6, 3.5, n.h - 12, 2); ctx.fillStyle = n.color; ctx.fill(); txt = '#1F2A36';
    }
    ctx.fillStyle = txt; ctx.font = `${st.font} ${st.size}px Vazirmatn, system-ui, sans-serif`;
    ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    const lh = st.size * LINE;
    n.lines.forEach((l, i) => ctx.fillText(l, n.x - st.padX, y + st.padY + lh * i + lh * 0.72));
  }
  return {b64: cv.toDataURL('image/png').split(',')[1], w: cv.width, h: cv.height};
}
function fa(n) { return Number(n).toLocaleString('fa-IR'); }

root.MindMap = {render, toPNG};
})(typeof window !== 'undefined' ? window : globalThis);
