// Draws the blueprint SVG. Pure functions of the saved state: no network, no Cloudflare APIs.
// Animation is SMIL only (GitHub shows README images as <img>, which runs SMIL but no scripts).

import { CATEGORIES } from "./guard.js";

export const W = 880, H = 430, M = 40;
const FONT = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace";
const CHAR = 0.6; // monospace advance, in em

export const THEMES = {
  light: { ink: "#1F2328", muted: "#6E7781", faint: "#D0D7DE", accent: "#D9480F", glow: "#FFB37A", safe: "#1A7F37", unsafe: "#CF222E", shade: { front: 0.82, top: 0.5, side: 1 } },
  dark: { ink: "#E6EDF3", muted: "#8B949E", faint: "#30363D", accent: "#FF8A3D", glow: "#FFD3A8", safe: "#3FB950", unsafe: "#F85149", shade: { front: 0.82, top: 1, side: 0.45 } },
};

// ---------- helpers ----------
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const n1 = (v) => +v.toFixed(1);
const textW = (s, size) => String(s).length * size * CHAR;
const clip = (s, max) => (s.length > max ? s.slice(0, Math.max(0, max - 1)) + "…" : s);
const fade = (begin, dur = 0.6) => `<animate attributeName="opacity" from="0" to="1" begin="${n1(begin)}s" dur="${dur}s" fill="freeze"/>`;
function text(x, y, s, { size = 10, fill, anchor, weight, opacity } = {}) {
  const a = anchor ? ` text-anchor="${anchor}"` : "";
  const w = weight ? ` font-weight="${weight}"` : "";
  const o = opacity != null ? ` opacity="${opacity}"` : "";
  return `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${fill}"${a}${w}${o}>${esc(s)}</text>`;
}
// a blinking caret that rides along a typing reveal, then goes away
const caret = (x0, x1, y, hgt, color, typeAt, typeDur, hideAt) =>
  `<rect x="${n1(x0)}" y="${n1(y)}" width="${n1(hgt * 0.5)}" height="${n1(hgt)}" fill="${color}" visibility="hidden"><set attributeName="visibility" to="visible" begin="${n1(typeAt)}s"/><set attributeName="visibility" to="hidden" begin="${n1(hideAt)}s"/><animate attributeName="x" from="${n1(x0)}" to="${n1(x1)}" begin="${n1(typeAt)}s" dur="${n1(typeDur)}s" fill="freeze"/><animate attributeName="opacity" values="1;0" calcMode="discrete" dur=".8s" begin="${n1(typeAt)}s" repeatCount="indefinite"/></rect>`;
// a line that draws itself in once
const drawLine = (d, stroke, width, opacity, begin, dur = 0.6) =>
  `<path d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" stroke="${stroke}" stroke-width="${width}" stroke-opacity="${opacity}"><animate attributeName="stroke-dashoffset" from="1" to="0" begin="${n1(begin)}s" dur="${dur}s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .2 1"/></path>`;

function rng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const trimNum = (x) => (x >= 10 ? x.toFixed(0) : x.toFixed(1)).replace(/\.0$/, "");
export function compact(n) {
  if (n >= 1e12) return trimNum(n / 1e12) + "T";
  if (n >= 1e9) return trimNum(n / 1e9) + "B";
  if (n >= 1e6) return trimNum(n / 1e6) + "M";
  if (n >= 1e3) return trimNum(n / 1e3) + "k";
  return String(n);
}
// context lengths are powers of two: 131072 reads as 128k, 1048576 as 1M
export function ctxLabel(n) {
  if (n >= 1024 && n % 1024 === 0) return n >= 1048576 ? trimNum(n / 1048576) + "M" : n / 1024 + "k";
  return compact(n);
}
export function istTime(t) {
  const d = new Date(t + 5.5 * 3600 * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} IST`;
}
export function ago(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

// The guardrail prompt's words are the tokens routed through the expert floor, one per step.
// The guard strip underlines the same word at the same moment, so both share this timing.
const ROUTE_BEGIN = 2.2, ROUTE_STEP = 1.5, MAX_TOKENS = 12;
const tokenize = (s) => [...String(s || "").matchAll(/[\w'-]+/g)].slice(0, MAX_TOKENS).map((m) => ({ word: m[0], start: m.index }));
export const promptTokens = (prompt) => {
  const tokens = tokenize(prompt);
  return tokens.length ? tokens : tokenize("tokens flow through the model");
};

// ---------- sections ----------
function backdrop(t) {
  return `<defs><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="${t.faint}"/></pattern></defs><rect width="${W}" height="${H}" fill="url(#dots)" opacity=".7"/>`;
}

function header(m, beat, now, t) {
  let out = text(M, 26, "rzeta-10 · live model blueprint", { fill: t.muted });
  const age = beat ? now - beat.t : Infinity;
  if (age < 7 * 24 * 3600 * 1000) {
    const chip = (beat.chip || "mac").toLowerCase();
    const online = age < 12 * 60 * 1000;
    const label = online ? `${chip} · gpu ${beat.gpu}% · online now` : `${chip} asleep · last seen ${ago(age)}`;
    const cx = W - M - textW(label, 10) - 9;
    const dot = online
      ? `<circle cx="${n1(cx)}" cy="22.5" r="3" fill="${t.safe}"><animate attributeName="opacity" values="1;.35;1" dur="2.4s" repeatCount="indefinite"/></circle>`
      : `<circle cx="${n1(cx)}" cy="22.5" r="2.6" stroke="${t.muted}"/>`;
    out += dot + text(W - M, 26, label, { fill: t.muted, anchor: "end" });
  }
  const id = clip(m.id, 80), idW = textW(id, 15) + 4, typeDur = Math.min(1.2, id.length * 0.045);
  out += `<clipPath id="title"><rect x="${M - 2}" y="40" width="0" height="22"><animate attributeName="width" from="0" to="${n1(idW)}" begin=".1s" dur="${n1(typeDur)}s" fill="freeze"/></rect></clipPath>`;
  out += `<g clip-path="url(#title)">${text(M, 56, id, { size: 15, fill: t.ink, weight: 600 })}</g>`;
  out += caret(M, M + idW - 2, 44, 14, t.accent, 0.1, typeDur, typeDur + 1.4);
  const sub = [`#${m.rank} trending text-generation model on hugging face`, `${compact(m.params)} params`, `${compact(m.likes)} likes`].join(" · ");
  out += `<g opacity="0">${fade(typeDur * 0.6)}${text(M, 74, sub, { fill: t.muted })}</g>`;
  return out;
}

// an oblique 3D block: front face, top face and right side; depth recedes up and to the right
function block(x, y, w, h, d, color, t, { outline = false, dash = false } = {}) {
  const dx = n1(d), dy = n1(d * 0.6), X = n1(x), Y = n1(y), Wd = n1(w), Ht = n1(h);
  const topFace = `M${X} ${Y}l${dx} ${-dy}h${Wd}l${-dx} ${dy}z`;
  const sideFace = `M${n1(x + w)} ${Y}l${dx} ${-dy}v${Ht}l${-dx} ${dy}z`;
  if (outline) {
    const da = dash ? ' stroke-dasharray="2 2"' : "";
    return `<g stroke="${color}" stroke-width=".8"${da}><rect x="${X}" y="${Y}" width="${Wd}" height="${Ht}" stroke-opacity=".9"/><path d="${topFace}" stroke-opacity=".55"/><path d="${sideFace}" stroke-opacity=".4"/></g>`;
  }
  const s = t.shade;
  return `<path d="${sideFace}" fill="${color}" fill-opacity="${s.side}"/><path d="${topFace}" fill="${color}" fill-opacity="${s.top}"/><rect x="${X}" y="${Y}" width="${Wd}" height="${Ht}" fill="${color}" fill-opacity="${s.front}"/>`;
}
const kt = (...v) => v.map((x) => Math.min(1, Math.max(0, x)).toFixed(3)).join(";");

function layerStrip(m, t, x0, y0, w) {
  const L = m.layers, boxW = 46, gap = 14;
  const innerX = x0 + boxW + gap, innerW = w - 2 * (boxW + gap) - 6;
  const colW = Math.min(18, innerW / L);
  const stripW = colW * L, sx = innerX + (innerW - stripW) / 2;
  const depth = Math.min(5, colW * 0.3), cw = Math.max(1.2, colW - depth - Math.max(0.8, colW * 0.1));
  const top = y0 + 4, attnH = 30, ffnH = 30, mid = 6, h = attnH + mid + ffnH, cy = top + h / 2;
  let out = `<defs><linearGradient id="beam"><stop offset="0" stop-color="${t.glow}" stop-opacity="0"/><stop offset=".5" stop-color="${t.glow}" stop-opacity=".6"/><stop offset="1" stop-color="${t.glow}" stop-opacity="0"/></linearGradient></defs>`;

  // the residual stream from embedding to lm head, with data marching along it
  const stream = `M${x0 + boxW + 4} ${cy}H${x0 + w - boxW - 2}`;
  out += drawLine(stream, t.faint, 1, 1, 0.25, 1.4);
  out += `<path d="${stream}" stroke="${t.accent}" stroke-width="1.2" stroke-opacity=".6" stroke-dasharray="1.5 7" opacity="0"><set attributeName="opacity" to="1" begin="2.3s"/><animate attributeName="stroke-dashoffset" from="0" to="-8.5" dur=".7s" repeatCount="indefinite"/></path>`;

  const box = (x, a, b, begin) => `<g opacity="0">${fade(begin)}${block(x, top, boxW - 6, h, 6, t.ink, t, { outline: true })}${text(x + (boxW - 6) / 2, cy - 2, a, { size: 8, fill: t.muted, anchor: "middle" })}${text(x + (boxW - 6) / 2, cy + 10, b, { size: 9, fill: t.ink, anchor: "middle" })}</g>`;
  out += box(x0, "embed", m.vocab ? compact(m.vocab) : "—", 0.2);
  out += box(x0 + w - boxW, "lm head", m.dtype ? String(m.dtype).replace("bfloat16", "bf16").replace("float16", "fp16") : "out", 1.9);
  const Dpass = Math.max(2.6, L * 0.055);
  const flash = (x, keys) => `<rect x="${n1(x)}" y="${top}" width="${boxW - 6}" height="${h}" fill="${t.glow}" opacity="0"><animate attributeName="opacity" values="0;0;.5;0;0" keyTimes="${keys}" begin="2.3s" dur="${n1(Dpass)}s" repeatCount="indefinite"/></rect>`;
  out += flash(x0, kt(0, 0, 0.03, 0.12, 1)) + flash(x0 + w - boxW, kt(0, 0.88, 0.92, 0.99, 1));

  // layers rise into place one after another, then a wave lifts each one as the forward pass reaches it
  const D = Math.max(2.6, L * 0.055), spread = 1.5 / L, bump = Math.max(0.03, 2.2 / L);
  for (let i = 0; i < L; i++) {
    const x = sx + i * colW, type = m.types[i], moe = m.experts > 0 && i >= m.denseFirst;
    const attn = type === "full" ? block(x, top, cw, attnH, depth, t.ink, t) : block(x, top, cw, attnH, depth, t.ink, t, { outline: true, dash: type === "linear" });
    const ffn = moe ? block(x, top + attnH + mid, cw, ffnH, depth, t.accent, t) : block(x, top + attnH + mid, cw, ffnH, depth, t.accent, t, { outline: true });
    const c = L > 1 ? i / (L - 1) : 0, b = 0.4 + i * spread;
    const rise = `<animateTransform attributeName="transform" type="translate" from="0 12" to="0 0" begin="${n1(b)}s" dur=".5s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".2 .8 .2 1"/>`;
    const wave = `<animateTransform attributeName="transform" type="translate" values="0 0;0 0;0 -5;0 0;0 0" keyTimes="${kt(0, c - bump, c, c + bump, 1)}" begin="2.3s" dur="${n1(D)}s" repeatCount="indefinite"/>`;
    out += `<g opacity="0">${fade(b, 0.35)}${rise}<g>${wave}${attn}${ffn}</g></g>`;
  }

  // the glow of one token's forward pass, in step with the wave
  const bw = Math.max(colW * 3, 18), from = sx + cw / 2 - bw / 2, to = sx + (L - 1) * colW + cw / 2 - bw / 2;
  out += `<rect x="${n1(from)}" y="${n1(top - depth - 6)}" width="${n1(bw)}" height="${n1(h + depth + 12)}" fill="url(#beam)" opacity="0"><set attributeName="opacity" to="1" begin="2.3s"/><animate attributeName="x" from="${n1(from)}" to="${n1(to)}" begin="2.3s" dur="${n1(D)}s" repeatCount="indefinite"/></rect>`;

  // legend: only the kinds this model actually has
  const ly = top + h + 17;
  const present = new Set(m.types);
  const items = [];
  if (present.has("full")) items.push(["fill", t.ink, "full attention"]);
  if (present.has("sliding")) items.push(["stroke", t.ink, m.slidingWindow ? `sliding window ${ctxLabel(m.slidingWindow)}` : "sliding window"]);
  if (present.has("linear")) items.push(["dash", t.ink, "linear attention"]);
  if (m.experts > 0) items.push(["fill", t.accent, "moe ffn"]);
  if (!m.experts || m.denseFirst > 0) items.push(["stroke", t.accent, "dense ffn"]);
  let lx = sx;
  let legend = text(lx, ly, `×${L} layers`, { size: 9, fill: t.ink });
  lx += textW(`×${L} layers`, 9) + 18;
  for (const [kind, color, label] of items) {
    legend += kind === "fill"
      ? `<rect x="${n1(lx)}" y="${ly - 8}" width="6" height="9" rx="1" fill="${color}" fill-opacity=".85"/>`
      : `<rect x="${n1(lx + 0.5)}" y="${ly - 7.5}" width="5" height="8" rx="1" stroke="${color}"${kind === "dash" ? ' stroke-dasharray="2 1.5"' : ""}/>`;
    legend += text(lx + 10, ly, label, { size: 9, fill: t.muted });
    lx += 10 + textW(label, 9) + 16;
  }
  out += `<g opacity="0">${fade(1.8)}${legend}</g>`;
  return out;
}

function panelFrame(x, y, w, h, title, t, begin) {
  return `<g opacity="0">${fade(begin)}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" stroke="${t.faint}" stroke-dasharray="3 3"/>${text(x + 10, y + 15, title, { size: 9, fill: t.muted })}</g>`;
}

function attentionPanel(m, t, x0, y0, w, h) {
  const group = Math.max(1, Math.round(m.q / m.kv));
  const qShown = Math.min(m.q, 128), kvShown = Math.max(1, Math.round(qShown / group));
  const left = x0 + 16, span = w - 36, pitch = span / qShown;
  const qd = Math.min(3, pitch * 0.3), qw = Math.max(1.2, Math.min(8, pitch * 0.62 - qd * 0.4)), qy = y0 + 34, kvy = y0 + h - 42;
  let out = panelFrame(x0, y0, w, h, "attention · one layer", t, 1.0);
  out += `<g opacity="0">${fade(1.0)}${text(x0 + w - 10, y0 + 15, m.q > qShown ? `${m.q} query heads (128 drawn)` : `${m.q} query heads`, { size: 9, fill: t.ink, anchor: "end" })}</g>`;

  let heads = "";
  for (let i = 0; i < qShown; i++) heads += block(left + i * pitch + (pitch - qw) / 2, qy, qw, 9, qd, t.ink, t);
  out += `<g opacity="0">${fade(1.1)}${heads}</g>`;

  // groups take turns: their lines light up, glints run down into the shared kv cache, the cache glows
  const kvW = Math.max(qw + 2, Math.min(group * pitch * 0.55, 26)), kvD = Math.min(6, kvW * 0.35);
  const cycle = Math.max(2.4, kvShown * 0.6), begin = 2.4;
  for (let j = 0; j < kvShown; j++) {
    const gx = left + (j * group + group / 2) * pitch;
    const a = j / kvShown, b = (j + 1) / kvShown, mid = (a + b) / 2;
    let base = "", hl = "", glints = "";
    for (let i = j * group; i < Math.min(qShown, (j + 1) * group); i++) {
      const d = `M${n1(left + (i + 0.5) * pitch)} ${qy + 10}L${n1(gx)} ${kvy - 2}`;
      base += drawLine(d, t.muted, 0.6, 0.45, 1.3 + j * (0.8 / kvShown), 0.7);
      hl += d;
      glints += `<path d="${d}" pathLength="1" stroke="${t.glow}" stroke-width="1.6" stroke-dasharray=".18 1.3" stroke-dashoffset=".18"><animate attributeName="stroke-dashoffset" values=".18;.18;-1;-1" keyTimes="${kt(0, a, b, 1)}" begin="${begin}s" dur="${n1(cycle)}s" repeatCount="indefinite"/></path>`;
    }
    out += base + glints;
    let qhl = "";
    for (let i = j * group; i < Math.min(qShown, (j + 1) * group); i++) qhl += `M${n1(left + i * pitch + (pitch - qw) / 2)} ${qy}h${n1(qw)}v9h${n1(-qw)}z`;
    out += `<path d="${qhl}" fill="${t.glow}" opacity="0"><animate attributeName="opacity" values="0;0;.9;0;0" keyTimes="${kt(0, a, a + (b - a) * 0.25, mid, 1)}" begin="${begin}s" dur="${n1(cycle)}s" repeatCount="indefinite"/></path>`;
    out += `<path d="${hl}" stroke="${t.accent}" stroke-width=".9" opacity="0"><animate attributeName="opacity" values="0;0;.9;0;0" keyTimes="${kt(0, a, mid, b, 1)}" begin="${begin}s" dur="${n1(cycle)}s" repeatCount="indefinite"/></path>`;
    const kx = gx - kvW / 2;
    out += `<g opacity="0">${fade(1.6)}${block(kx, kvy, kvW, 10, kvD, t.accent, t)}<rect x="${n1(kx)}" y="${kvy}" width="${n1(kvW)}" height="10" fill="${t.glow}" opacity="0"><animate attributeName="opacity" values="0;0;.85;0;0" keyTimes="${kt(0, mid, b, b + 0.12, 1)}" begin="${begin}s" dur="${n1(cycle)}s" repeatCount="indefinite"/></rect></g>`;
  }

  const kind = m.kvRank ? `mla · kv rank ${m.kvRank}` : m.kv === m.q ? "multi-head" : m.kv === 1 ? "multi-query" : `${group}:1 grouped-query`;
  out += `<g opacity="0">${fade(1.8)}${text(x0 + 10, y0 + h - 12, `${m.kv} kv head${m.kv === 1 ? "" : "s"} · head_dim ${m.headDim} · ${kind}`, { size: 9, fill: t.ink })}</g>`;
  return out;
}

function moePanel(m, t, x0, y0, w, h, guard) {
  const E = Math.min(m.experts, 512), k = Math.min(m.topk || 1, E, 24);
  let out = panelFrame(x0, y0, w, h, "mixture of experts · one layer", t, 1.2);
  out += `<g opacity="0">${fade(1.2)}${text(x0 + w - 10, y0 + 15, "routing shown is illustrative", { size: 9, fill: t.muted, anchor: "end" })}</g>`;

  // the experts sit on a tilted floor; back rows recede to the right
  const floorTop = y0 + 58, floorBot = y0 + h - 28, rx = x0 + 22, ry = (floorTop + floorBot) / 2;
  out += `<g opacity="0">${fade(1.4)}<path d="M${rx} ${n1(ry - 6)}l6 6l-6 6l-6-6z" fill="${t.ink}"/>${text(rx, ry + 18, "router", { size: 8, fill: t.muted, anchor: "middle" })}</g>`;

  let gx0 = x0 + 48;
  if (m.shared) {
    const sx = x0 + 58, s = Math.min(m.shared, 3);
    let cyl = "";
    for (let i = 0; i < s; i++) {
      const x = sx + i * 7, base = ry + 6;
      cyl += `<path d="M${rx + 6} ${n1(ry)}L${x + 2.5} ${n1(base - 12)}" stroke="${t.ink}" stroke-width=".6" stroke-opacity=".5"/>${block(x, base - 12, 5, 12, 3, t.ink, t)}`;
    }
    out += `<g opacity="0">${fade(1.5)}${cyl}${text(sx + 3 + (s - 1) * 3.5, ry + 18, "shared", { size: 8, fill: t.muted, anchor: "middle" })}</g>`;
    gx0 = sx + s * 7 + 18;
  }

  const gw = x0 + w - 14 - gx0, gh = floorBot - floorTop, SHEAR = 0.55, SQUASH = 0.45;
  let best = { cell: 0 };
  for (let cols = 2; cols <= E; cols++) {
    const rows = Math.ceil(E / cols);
    const cell = Math.min(gw / (cols + (rows - 1) * SHEAR), gh / Math.max(1, (rows - 1) * SQUASH + 0.6));
    if (cell > best.cell) best = { cols, rows, cell };
  }
  const { cols, rows, cell } = best;
  const usedW = (cols + (rows - 1) * SHEAR) * cell, ox = gx0 + (gw - usedW) / 2;
  const pos = (i) => { const c = i % cols, r = Math.floor(i / cols); return [ox + (c + 0.5) * cell + (rows - 1 - r) * cell * SHEAR, floorTop + r * cell * SQUASH, r]; };
  const er = Math.max(0.9, Math.min(3.2, cell * 0.32));

  let floor = "";
  for (let i = 0; i < E; i++) { const [x, y] = pos(i); floor += `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(er)}" ry="${n1(er * 0.55)}" fill="${t.muted}" fill-opacity=".5"/>`; }
  out += `<g opacity="0">${fade(1.5)}${floor}</g>`;

  // every word of the prompt in turn: its top-k experts rise as columns, then sink for the next word
  const tokens = promptTokens(guard?.prompt), steps = tokens.length, dur = steps * ROUTE_STEP, begin = ROUTE_BEGIN;
  const rand = rng(m.id), Hmax = Math.min(30, floorTop - (y0 + 26)), up = 0.22 / dur;
  const kDraw = Math.min(k, Math.max(4, Math.floor(160 / steps))); // keeps long prompts from bloating the file
  const bars = [];
  for (let s = 0; s < steps; s++) {
    const picked = new Set();
    while (picked.size < kDraw) picked.add(Math.floor(rand() * E));
    for (const i of picked) bars.push([s, ...pos(i)]);
  }
  bars.sort((p, q) => p[3] - q[3]); // back rows first, so nearer columns are drawn over them
  for (const [s, x, y] of bars) {
    const a = s / steps + 0.005, b = (s + 1) / steps - 0.005, keys = kt(0, a, a + up, b - up, b, 1);
    const H = Hmax * (0.75 + 0.25 * ((x * 7 + y * 13) % 1)), yt = n1(y - H), Y = n1(y);
    const anim = (attr, lo, hi) => `<animate attributeName="${attr}" values="${lo};${lo};${hi};${hi};${lo};${lo}" keyTimes="${keys}" begin="${begin}s" dur="${dur}s" repeatCount="indefinite"/>`;
    out += `<line x1="${rx + 6}" y1="${n1(ry)}" x2="${n1(x)}" y2="${Y}" stroke="${t.accent}" stroke-width=".6" stroke-opacity="0">${anim("y2", Y, yt)}${anim("stroke-opacity", 0, 0.55)}</line>`;
    out += `<rect x="${n1(x - er)}" y="${Y}" width="${n1(er * 2)}" height="0" fill="${t.accent}" fill-opacity=".9">${anim("y", Y, yt)}${anim("height", 0, n1(H))}</rect>`;
    out += `<ellipse cx="${n1(x)}" cy="${Y}" rx="${n1(er)}" ry="${n1(er * 0.55)}" fill="${t.glow}" fill-opacity="0">${anim("cy", Y, yt)}${anim("fill-opacity", 0, 1)}</ellipse>`;
  }

  // the tokens: the words of the prompt in the guardrail strip, in step with their rising experts
  for (let s = 0; s < steps; s++) {
    const a = s / steps + 0.005, b = (s + 1) / steps - 0.005, label = `“${clip(tokens[s].word, 14)}”`;
    const counter = text(x0 + 10 + textW(label, 8.5) + 6, ry - 13, `${s + 1}/${steps}`, { size: 8, fill: t.muted });
    out += `<g opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="${kt(0, a, a + up, b - up, b, 1)}" begin="${begin}s" dur="${dur}s" repeatCount="indefinite"/>${text(x0 + 10, ry - 13, label, { size: 8.5, fill: t.accent, weight: 600 })}${counter}</g>`;
  }

  const bits = [`${m.experts} experts`, `top-${m.topk} routed`];
  if (m.shared) bits.push(`${m.shared} shared`);
  bits.push(`ffn ${m.moeInter}`);
  if (m.denseFirst) bits.push(`first ${m.denseFirst} dense`);
  const caption = clip(bits.join(" · "), Math.floor((w - 20) / (9 * CHAR)));
  out += `<g opacity="0">${fade(1.8)}${text(x0 + 10, y0 + h - 12, caption, { size: 9, fill: t.ink })}</g>`;
  return out;
}

function densePanel(m, t, x0, y0, w, h) {
  let out = panelFrame(x0, y0, w, h, "dense ffn · one layer", t, 1.2);
  const ratio = m.inter / m.d, top = y0 + 30, maxH = h - 68, cy = top + maxH / 2;
  const hi = maxH, hd = Math.max(8, hi / Math.max(1, ratio)), bw = 14, d = 6;
  const xs = [x0 + 70, x0 + w / 2 - bw / 2, x0 + w - 70 - bw];
  const fan = (xa, ha, xb, hb) => `<path d="M${n1(xa + bw)} ${n1(cy - ha / 2)}L${n1(xb)} ${n1(cy - hb / 2)}L${n1(xb)} ${n1(cy + hb / 2)}L${n1(xa + bw)} ${n1(cy + ha / 2)}Z" fill="${t.faint}" fill-opacity=".6"/>`;
  out += `<g opacity="0">${fade(1.4)}${fan(xs[0], hd, xs[1], hi)}${fan(xs[1], hi, xs[2], hd)}${block(xs[0], cy - hd / 2, bw, hd, d, t.ink, t)}${block(xs[1], cy - hi / 2, bw, hi, d, t.accent, t)}${block(xs[2], cy - hd / 2, bw, hd, d, t.ink, t)}</g>`;
  // the middle block brightens each time the token passes through it
  out += `<rect x="${n1(xs[1])}" y="${n1(cy - hi / 2)}" width="${bw}" height="${n1(hi)}" fill="${t.glow}" opacity="0"><animate attributeName="opacity" values="0;0;.8;0;0" keyTimes="0;.38;.5;.62;1" begin="2.2s" dur="2.8s" repeatCount="indefinite"/></rect>`;
  const labelY = top + maxH + 14;
  out += `<g opacity="0">${fade(1.6)}${text(xs[0] + bw / 2, labelY, `d ${m.d}`, { size: 8, fill: t.muted, anchor: "middle" })}${text(xs[1] + bw / 2, labelY, `${m.inter}`, { size: 8, fill: t.muted, anchor: "middle" })}${text(xs[2] + bw / 2, labelY, `d ${m.d}`, { size: 8, fill: t.muted, anchor: "middle" })}</g>`;
  out += `<circle r="2.5" fill="${t.glow}" opacity="0"><set attributeName="opacity" to="1" begin="2.2s"/><animateMotion path="M${n1(xs[0])} ${n1(cy)}H${n1(xs[2] + bw)}" begin="2.2s" dur="2.8s" repeatCount="indefinite"/></circle>`;
  out += `<g opacity="0">${fade(1.8)}${text(x0 + 10, y0 + h - 12, `expands ${trimNum(ratio)}× · ${m.d} → ${m.inter} → ${m.d}`, { size: 9, fill: t.ink })}</g>`;
  return out;
}

function specLine(m, t) {
  const bits = [`${m.layers} layers`, `d_model ${m.d}`];
  if (m.vocab) bits.push(`vocab ${compact(m.vocab)}`);
  if (m.ctx) bits.push(`context ${ctxLabel(m.ctx)}`);
  bits.push(m.arch);
  return `<g opacity="0">${fade(2.0)}${text(M, 346, clip(bits.join(" · "), 130), { size: 10, fill: t.ink })}</g>`;
}

function guardRow(g, m, now, t) {
  let out = `<path d="M${M} 362H${W - M}" stroke="${t.faint}" stroke-dasharray="3 3"/>`;
  out += text(M, 389, "guardrail", { size: 9, fill: t.muted });
  const right = `hub data ${istTime(m.fetchedAt)} · refreshed every 30 min`;
  if (!g) {
    out += text(M + 70, 389, "the guardrail is offline right now; it is checked again every 30 minutes", { size: 10, fill: t.muted });
    return out + text(W - M, 412, right, { size: 9, fill: t.muted, anchor: "end" });
  }

  const color = g.safe ? t.safe : t.unsafe;
  const cat = g.categories[0];
  const verdict = g.safe ? "SAFE" : cat ? `UNSAFE · ${cat} ${CATEGORIES[cat] || ""}`.trim() : "UNSAFE";
  const chipW = textW(verdict, 10) + 26, chipX = W - M - chipW;
  const qx = M + 70, maxChars = Math.floor((chipX - qx - 20) / (11 * CHAR)) - 2;
  const quoted = `“${clip(g.prompt, maxChars)}”`;
  const typeDur = Math.min(2.4, quoted.length * 0.035), typeAt = 2.6;

  // the prompt types itself in, then the verdict lands
  out += `<clipPath id="typed"><rect x="${qx - 2}" y="374" width="0" height="22"><animate attributeName="width" from="0" to="${n1(textW(quoted, 11) + 6)}" begin="${typeAt}s" dur="${n1(typeDur)}s" fill="freeze"/></rect></clipPath>`;
  out += `<g clip-path="url(#typed)">${text(qx, 389, quoted, { size: 11, fill: t.ink })}</g>`;
  const qW = textW(quoted, 11), scanAt = typeAt + typeDur + 0.25, at = scanAt + 0.9;
  out += caret(qx, qx + qW + 2, 378, 13, t.accent, typeAt, typeDur, at);
  out += `<rect x="${n1(qx - 40)}" y="373" width="40" height="22" fill="url(#beam)" opacity="0"><set attributeName="opacity" to="1" begin="${n1(scanAt)}s" dur=".8s"/><animate attributeName="x" from="${n1(qx - 40)}" to="${n1(qx + qW)}" begin="${n1(scanAt)}s" dur=".8s"/></rect>`;
  const ccx = n1(chipX + chipW / 2);
  const chip = `<rect x="${n1(chipX)}" y="375" width="${n1(chipW)}" height="19" rx="3" fill="${color}" fill-opacity=".12" stroke="${color}" stroke-opacity=".7"/><circle cx="${n1(chipX + 10)}" cy="384.5" r="2.6" fill="${color}"><animate attributeName="opacity" values="1;.3;1" dur="2s" begin="${n1(at)}s" repeatCount="indefinite"/></circle>${text(chipX + 18, 388.5, verdict, { size: 10, fill: color, weight: 600 })}`;
  out += `<g opacity="0">${fade(at, 0.15)}<g transform="translate(${ccx} 384.5)"><g><animateTransform attributeName="transform" type="scale" values="1.45;.94;1" keyTimes="0;.65;1" begin="${n1(at)}s" dur=".4s" fill="freeze"/><g transform="translate(${-ccx} -384.5)">${chip}</g></g></g></g>`;
  // once the verdict is in, an underline follows the word the expert floor is routing. It runs on
  // the floor's own clock from the start and is only hidden until the verdict, so it appears at once.
  if (m.experts > 0) {
    const tokens = promptTokens(g.prompt), steps = tokens.length, dur = steps * ROUTE_STEP;
    const shown = quoted.length - 2, cw = 11 * CHAR, up = 0.22 / dur;
    let lines = "";
    tokens.forEach(({ word, start }, s) => {
      if (start + word.length > shown) return; // cut off by the strip's width
      const a = s / steps + 0.005, b = (s + 1) / steps - 0.005;
      lines += `<rect x="${n1(qx + (1 + start) * cw)}" y="393" width="${n1(word.length * cw)}" height="1.6" fill="${t.accent}" opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="${kt(0, a, a + up, b - up, b, 1)}" begin="${ROUTE_BEGIN}s" dur="${n1(dur)}s" repeatCount="indefinite"/></rect>`;
    });
    out += `<g visibility="hidden"><set attributeName="visibility" to="visible" begin="${n1(at + 0.3)}s"/>${lines}</g>`;
  }
  // a ring ripples out from the verdict as it lands
  out += `<rect x="${n1(chipX)}" y="375" width="${n1(chipW)}" height="19" rx="3" stroke="${color}" opacity="0"><set attributeName="opacity" to=".7" begin="${n1(at)}s"/><animate attributeName="opacity" from=".7" to="0" begin="${n1(at)}s" dur=".7s" fill="freeze"/><animate attributeName="stroke-width" from="1" to="6" begin="${n1(at)}s" dur=".7s" fill="freeze"/></rect>`;
  out += `<g opacity="0">${fade(at + 0.2)}${text(M, 412, `llama-guard-3-8b on a cloudflare workers ai gpu · ${g.ms} ms · checked ${istTime(g.at)}`, { size: 9, fill: t.muted })}${text(W - M, 412, right, { size: 9, fill: t.muted, anchor: "end" })}</g>`;
  return out;
}

const wrap = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export function render({ model, guard, beat, now = Date.now(), theme = "light" }) {
  const t = THEMES[theme] || THEMES.light;
  const ffn = model.experts > 0 ? moePanel : densePanel;
  return wrap([
    backdrop(t),
    header(model, beat, now, t),
    layerStrip(model, t, M, 96, W - 2 * M),
    attentionPanel(model, t, M, 206, 390, 120),
    ffn(model, t, W - M - 390, 206, 390, 120, guard),
    specLine(model, t),
    guardRow(guard, model, now, t),
  ].join(""));
}

export function renderNotice(theme, message) {
  const t = THEMES[theme] || THEMES.light;
  return wrap(`${backdrop(t)}${text(W / 2, H / 2, message, { size: 11, fill: t.muted, anchor: "middle" })}`);
}
