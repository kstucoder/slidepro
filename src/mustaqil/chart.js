// src/mustaqil/chart.js
// Grafik ma'lumotlardan SVG → sharp → PNG. Native dep yo'q.
// GOST uslubi: oq-qora, serif shrift, o'q nomlari va birliklar,
// sarlavha rasm ichida emas — rasm ostidagi izohda ("1-rasm. …").

const sharp = require("sharp");

const FONT = "Liberation Serif, Times New Roman, DejaVu Serif, serif";
const FS = 17;                 // asosiy shrift (Word'da ~9–10 pt)
const INK = "#000";
// Ustunlar uchun kulrang tuslar (rangsiz chop etishda ham farqlanadi)
const GREYS = ["#4d4d4d", "#a6a6a6", "#d9d9d9", "#808080", "#f2f2f2", "#262626", "#bfbfbf", "#666666"];

function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function fmt(v) {
  if (!isFinite(v)) return "0";
  const a = Math.abs(v);
  if (a >= 100 || Number.isInteger(v)) return String(Math.round(v));
  if (a >= 10) return v.toFixed(1).replace(/\.0$/, "");
  return v.toFixed(2).replace(/0$/, "").replace(/\.0$/, "");
}

// Chiroyli shkala: 0 … max ni 4–6 bo'lakka
function niceScale(min, max) {
  if (max <= min) max = min + 1;
  const span = max - min;
  const raw = span / 5;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => span / s <= 6) || raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo, hi, ticks };
}

// Uzun yozuvni qatorlarga bo'lish
function wrap(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= maxChars) cur += " " + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

function textLines(x, y, lines, opts = "") {
  return lines.map((l, i) => `<text x="${x}" y="${y + i * (FS + 2)}" ${opts}>${esc(l)}</text>`).join("");
}

function frame(W, H, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="${FONT}" font-size="${FS}" fill="${INK}">
<rect width="${W}" height="${H}" fill="#fff"/>${body}</svg>`;
}

// O'qlar, panjara va Y-shkala
function axes({ W, H, PL, PR, PT, PB, scale, yLabel, xLabel }) {
  const cH = H - PT - PB;
  const y = (v) => PT + cH - ((v - scale.lo) / (scale.hi - scale.lo)) * cH;
  let s = "";
  scale.ticks.forEach((t) => {
    const yy = y(t).toFixed(1);
    s += `<line x1="${PL}" y1="${yy}" x2="${W - PR}" y2="${yy}" stroke="#bbb" stroke-width="0.7" stroke-dasharray="4 3"/>`;
    s += `<line x1="${PL - 5}" y1="${yy}" x2="${PL}" y2="${yy}" stroke="${INK}" stroke-width="1"/>`;
    s += `<text x="${PL - 8}" y="${yy}" dy="5" text-anchor="end">${esc(fmt(t))}</text>`;
  });
  // O'qlar strelkalari bilan
  s += `<line x1="${PL}" y1="${PT + cH}" x2="${PL}" y2="${PT - 14}" stroke="${INK}" stroke-width="1.4"/>`;
  s += `<path d="M${PL - 4},${PT - 6} L${PL},${PT - 16} L${PL + 4},${PT - 6} Z" fill="${INK}"/>`;
  s += `<line x1="${PL}" y1="${PT + cH}" x2="${W - PR + 12}" y2="${PT + cH}" stroke="${INK}" stroke-width="1.4"/>`;
  s += `<path d="M${W - PR + 4},${PT + cH - 4} L${W - PR + 14},${PT + cH} L${W - PR + 4},${PT + cH + 4} Z" fill="${INK}"/>`;
  if (yLabel) s += `<text x="${PL + 8}" y="${PT - 6}" font-style="italic">${esc(yLabel)}</text>`;
  if (xLabel) s += `<text x="${W - PR + 12}" y="${PT + cH + 34}" text-anchor="end" font-style="italic">${esc(xLabel)}</text>`;
  return { svg: s, y };
}

function barSVG({ labels, values, unit, xLabel }) {
  const n = labels.length || 1;
  const maxLbl = Math.max(...labels.map((l) => l.length), 1);
  const rot = n > 6 || maxLbl * n > 70;
  const W = 640, PL = 70, PR = 30, PT = 40, PB = rot ? 110 : 70;
  const H = 300 + PB;
  const minV = Math.min(0, ...values);
  const scale = niceScale(minV, Math.max(...values, 0) * 1.08);
  const ax = axes({ W, H, PL, PR, PT, PB, scale, yLabel: unit, xLabel });
  const step = (W - PL - PR) / n;
  const bw = Math.min(step * 0.6, 70);
  let s = ax.svg;
  values.forEach((v, i) => {
    const x = PL + i * step + (step - bw) / 2;
    const y0 = ax.y(Math.max(0, scale.lo)), y1 = ax.y(v);
    const top = Math.min(y0, y1), h = Math.abs(y0 - y1);
    s += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${GREYS[i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 3]}" stroke="${INK}" stroke-width="1"/>`;
    s += `<text x="${(x + bw / 2).toFixed(1)}" y="${(top - 6).toFixed(1)}" text-anchor="middle" font-size="${FS - 2}">${esc(fmt(v))}</text>`;
    const cx = (x + bw / 2).toFixed(1), base = H - PB + 22;
    if (rot) {
      s += `<text transform="translate(${cx},${base - 8}) rotate(-35)" text-anchor="end" font-size="${FS - 2}">${esc(labels[i].slice(0, 28))}</text>`;
    } else {
      s += textLines(cx, base, wrap(labels[i], Math.max(6, Math.floor(step / 9))).slice(0, 3), `text-anchor="middle" font-size="${FS - 2}"`);
    }
  });
  return { svg: frame(W, H, s), w: W, h: H };
}

function lineSVG({ labels, values, unit, xLabel }) {
  const n = labels.length || 1;
  const W = 640, PL = 70, PR = 30, PT = 40, PB = 70, H = 360;
  const scale = niceScale(Math.min(0, ...values), Math.max(...values) * 1.08);
  const ax = axes({ W, H, PL, PR, PT, PB, scale, yLabel: unit, xLabel });
  const xStep = (W - PL - PR - 20) / Math.max(n - 1, 1);
  const pts = values.map((v, i) => [PL + 10 + i * xStep, ax.y(v)]);
  let s = ax.svg;
  s += `<polyline points="${pts.map((p) => p.map((c) => c.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${INK}" stroke-width="2"/>`;
  const every = Math.ceil(n / 10);
  pts.forEach(([x, y], i) => {
    s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#fff" stroke="${INK}" stroke-width="1.6"/>`;
    if (n <= 12) s += `<text x="${x.toFixed(1)}" y="${(y - 10).toFixed(1)}" text-anchor="middle" font-size="${FS - 3}">${esc(fmt(values[i]))}</text>`;
    if (i % every === 0) {
      s += `<line x1="${x.toFixed(1)}" y1="${H - PB}" x2="${x.toFixed(1)}" y2="${H - PB + 5}" stroke="${INK}"/>`;
      s += `<text x="${x.toFixed(1)}" y="${H - PB + 22}" text-anchor="middle" font-size="${FS - 2}">${esc(labels[i].slice(0, 14))}</text>`;
    }
  });
  return { svg: frame(W, H, s), w: W, h: H };
}

function pieSVG({ labels, values }) {
  const n = values.length;
  const W = 640, H = Math.max(340, 80 + n * 34), cx = 180, cy = H / 2, r = 130;
  const total = values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  let a0 = -Math.PI / 2, s = "";
  values.forEach((v, i) => {
    const a = (Math.max(0, v) / total) * Math.PI * 2;
    const x1 = cx + r * Math.cos(a0), y1 = cy + r * Math.sin(a0);
    const x2 = cx + r * Math.cos(a0 + a), y2 = cy + r * Math.sin(a0 + a);
    const fill = GREYS[i % GREYS.length];
    s += n === 1
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="1.2"/>`
      : `<path d="M${cx},${cy} L${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${a > Math.PI ? 1 : 0} 1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${fill}" stroke="${INK}" stroke-width="1.2"/>`;
    const ma = a0 + a / 2, pct = Math.round((Math.max(0, v) / total) * 100);
    if (pct >= 1) {
      // Kichik bo'laklar yozuvi tashqarida, chiziqcha bilan
      const inside = pct >= 9;
      const k = inside ? 0.66 : 1.16;
      const lx = cx + r * k * Math.cos(ma), ly = cy + r * k * Math.sin(ma);
      const dark = [0, 5, 3, 7].includes(i % GREYS.length);
      if (!inside) s += `<line x1="${(cx + r * 0.95 * Math.cos(ma)).toFixed(1)}" y1="${(cy + r * 0.95 * Math.sin(ma)).toFixed(1)}" x2="${(cx + r * 1.05 * Math.cos(ma)).toFixed(1)}" y2="${(cy + r * 1.05 * Math.sin(ma)).toFixed(1)}" stroke="${INK}"/>`;
      s += `<text x="${lx.toFixed(1)}" y="${(ly + 5).toFixed(1)}" text-anchor="middle" font-weight="bold" font-size="${inside ? FS : FS - 3}" fill="${inside && dark ? "#fff" : INK}">${pct}%</text>`;
    }
    const ly2 = cy - (n * 34) / 2 + i * 34 + 17;
    s += `<rect x="335" y="${ly2 - 12}" width="20" height="18" fill="${fill}" stroke="${INK}"/>`;
    s += textLines(365, ly2 + 2, wrap(`${labels[i]} — ${fmt(v)}`, 30).slice(0, 2), "");
    a0 += a;
  });
  return { svg: frame(W, H, s), w: W, h: H };
}

// SVG → PNG (Word uchun). Ko'rsatish kengligi ~12 sm.
async function svgToPng(svg, w, h, dispW = 450) {
  const buf = await sharp(Buffer.from(svg), { density: 192 })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .png()
    .toBuffer();
  return { buf, width: dispW, height: Math.round(dispW * h / w) };
}

// Universal chart renderer
async function renderChart({ chartType, labels, values, unit, xLabel, x_label }) {
  const safeValues = Array.isArray(values) ? values.map((v) => Number(v) || 0) : [];
  const safeLabels = Array.isArray(labels) ? labels.map((l) => String(l == null ? "" : l)) : [];
  if (safeValues.length === 0) throw new Error("chart: values bo'sh — render qilib bo'lmaydi");
  while (safeLabels.length < safeValues.length) safeLabels.push(String(safeLabels.length + 1));

  const type = String(chartType || "bar").toLowerCase();
  const args = { labels: safeLabels.slice(0, safeValues.length), values: safeValues, unit: unit || "", xLabel: xLabel || x_label || "" };
  const r = type === "line" ? lineSVG(args) : type === "pie" ? pieSVG(args) : barSVG(args);
  return svgToPng(r.svg, r.w, r.h);
}

module.exports = { renderChart, svgToPng, esc, wrap, niceScale, FONT, FS };
