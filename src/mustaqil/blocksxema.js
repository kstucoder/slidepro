// src/mustaqil/blocksxema.js
// Blok-sxemalar: sof SVG → PNG (Graphviz kerak emas).
// GOST 19.701 belgilari: terminator (boshlash/tugash), jarayon (to'rtburchak),
// shart (romb), kiritish/chiqarish (parallelogramm).
//
// Spec (AI beradi yoki koddan yasaladi):
//   { type:"diagram", layout:"flow",      nodes:[{text, kind:"start|process|decision|io|end", no:<raqam>}] }
//   { type:"diagram", layout:"chain",     nodes:[{text}] }                  — gorizontal bloklar →
//   { type:"diagram", layout:"structure", root:"…", nodes:[{text, items:[…]}] } — tarkibiy sxema

const { svgToPng, esc, wrap, FONT, FS } = require("./chart");

const INK = "#000";
const LH = FS + 3;            // qator balandligi
const W = 640;

function normText(t) { return String(t == null ? "" : t).replace(/\s+/g, " ").trim(); }

function textBlock(cx, cy, lines, extra = "") {
  const top = cy - ((lines.length - 1) * LH) / 2 + 5;
  return lines.map((l, i) => `<text x="${cx.toFixed(1)}" y="${(top + i * LH).toFixed(1)}" text-anchor="middle" ${extra}>${esc(l)}</text>`).join("");
}

function arrowHead(x, y, dir) {
  const s = 6;
  const pts = {
    down: [[x - s, y - 2 * s], [x, y], [x + s, y - 2 * s]],
    up: [[x - s, y + 2 * s], [x, y], [x + s, y + 2 * s]],
    right: [[x - 2 * s, y - s], [x, y], [x - 2 * s, y + s]],
    left: [[x + 2 * s, y - s], [x, y], [x + 2 * s, y + s]],
  }[dir];
  return `<path d="M${pts.map((p) => p.map((c) => c.toFixed(1)).join(",")).join(" L")} Z" fill="${INK}"/>`;
}

function shape(kind, x, y, w, h) {
  const st = `fill="#fff" stroke="${INK}" stroke-width="1.6"`;
  if (kind === "start" || kind === "end") return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" ${st}/>`;
  if (kind === "decision") {
    const cx = x + w / 2, cy = y + h / 2;
    return `<path d="M${cx},${y} L${x + w},${cy} L${cx},${y + h} L${x},${cy} Z" ${st}/>`;
  }
  if (kind === "io") {
    const k = 18;
    return `<path d="M${x + k},${y} L${x + w},${y} L${x + w - k},${y + h} L${x},${y + h} Z" ${st}/>`;
  }
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${st}/>`;
}

// ── 1) algoritm (vertikal) ─────────────────────────────────
function flowSVG(spec, L) {
  const nodes = spec.nodes.slice(0, 9);
  const BW = 300, CX = 250, GAP = 34;
  const layout = [];
  let y = 20;
  nodes.forEach((n) => {
    const kind = ["start", "end", "decision", "io", "process"].includes(n.kind) ? n.kind : "process";
    const lines = wrap(normText(n.text), kind === "decision" ? 22 : 32).slice(0, kind === "decision" ? 3 : 4);
    const h = kind === "decision" ? Math.max(90, lines.length * LH + 50) : Math.max(46, lines.length * LH + 20);
    const w = kind === "decision" ? BW + 40 : kind === "start" || kind === "end" ? 220 : BW;
    layout.push({ ...n, kind, lines, x: CX - w / 2, y, w, h });
    y += h + GAP;
  });
  const H = y - GAP + 24;
  let s = "";
  layout.forEach((b, i) => {
    s += shape(b.kind, b.x, b.y, b.w, b.h);
    s += textBlock(CX, b.y + b.h / 2, b.lines);
    const nx = layout[i + 1];
    if (nx) {
      s += `<line x1="${CX}" y1="${b.y + b.h}" x2="${CX}" y2="${nx.y}" stroke="${INK}" stroke-width="1.4"/>` + arrowHead(CX, nx.y, "down");
      if (b.kind === "decision") s += `<text x="${CX + 8}" y="${b.y + b.h + 18}">${esc(L.yes)}</text>`;
    }
    // "Yo'q" tarmog'i: o'ngga chiqib, maqsad blokka qaytadi
    if (b.kind === "decision") {
      const t = layout[Math.max(0, Math.min(layout.length - 1, Number(b.no) || 0))];
      const xr = b.x + b.w, cy = b.y + b.h / 2, lane = 560;
      const ty = t.y + t.h / 2;
      if (t !== b) {
        s += `<polyline points="${xr},${cy} ${lane},${cy} ${lane},${ty} ${t.x + t.w},${ty}" fill="none" stroke="${INK}" stroke-width="1.4"/>`;
        s += arrowHead(t.x + t.w, ty, "left");
      }
      s += `<text x="${xr + 8}" y="${cy - 8}">${esc(L.no)}</text>`;
    }
  });
  return { svg: frameSvg(W, H, s), w: W, h: H };
}

// ── 2) zanjir (gorizontal, qatorlarga bo'linadi) ───────────
function chainSVG(spec) {
  const nodes = spec.nodes.slice(0, 8);
  const perRow = nodes.length <= 4 ? nodes.length : Math.ceil(nodes.length / 2);
  const GAPX = 34, BW = Math.min(170, (W - 40 - GAPX * (perRow - 1)) / perRow);
  const rows = [];
  for (let i = 0; i < nodes.length; i += perRow) rows.push(nodes.slice(i, i + perRow));
  const chars = Math.max(8, Math.floor(BW / 9));
  const rowH = rows.map((r) => Math.max(...r.map((n) => wrap(normText(n.text), chars).slice(0, 5).length)) * LH + 24);
  let y = 20, s = "", prev = null;
  rows.forEach((row, ri) => {
    const totalW = row.length * BW + (row.length - 1) * GAPX;
    const x0 = (W - totalW) / 2;
    row.forEach((n, i) => {
      const lines = wrap(normText(n.text), chars).slice(0, 5);
      const x = x0 + i * (BW + GAPX);
      s += shape("process", x, y, BW, rowH[ri]) + textBlock(x + BW / 2, y + rowH[ri] / 2, lines);
      const cur = { x, y, w: BW, h: rowH[ri] };
      if (prev) {
        if (prev.y === y) {
          s += `<line x1="${prev.x + prev.w}" y1="${y + cur.h / 2}" x2="${x}" y2="${y + cur.h / 2}" stroke="${INK}" stroke-width="1.4"/>` + arrowHead(x, y + cur.h / 2, "right");
        } else {
          // keyingi qatorga o'tish
          const mid = prev.y + prev.h + 14;
          s += `<polyline points="${prev.x + prev.w / 2},${prev.y + prev.h} ${prev.x + prev.w / 2},${mid} ${x + BW / 2},${mid} ${x + BW / 2},${y}" fill="none" stroke="${INK}" stroke-width="1.4"/>` + arrowHead(x + BW / 2, y, "down");
        }
      }
      prev = cur;
    });
    y += rowH[ri] + 34;
  });
  const H = y - 34 + 20;
  return { svg: frameSvg(W, H, s), w: W, h: H };
}

// ── 3) tarkibiy sxema (ildiz → bo'limlar → bandlar) ────────
function structureSVG(spec) {
  const kids = spec.nodes.slice(0, 5);
  const n = kids.length;
  const GAPX = 14, BW = (W - 30 - GAPX * (n - 1)) / n;
  const chars = Math.max(8, Math.floor(BW / 9));
  const rootLines = wrap(normText(spec.root), 46).slice(0, 3);
  const RH = rootLines.length * LH + 24, RW = Math.min(440, W - 60);
  let s = shape("process", (W - RW) / 2, 18, RW, RH) + textBlock(W / 2, 18 + RH / 2, rootLines, `font-weight="bold"`);
  const busY = 18 + RH + 22, kidY = busY + 22;
  const kidLines = kids.map((k) => wrap(normText(k.text), chars).slice(0, 4));
  const KH = Math.max(...kidLines.map((l) => l.length)) * LH + 22;
  const x0 = 15;
  const centers = kids.map((_, i) => x0 + i * (BW + GAPX) + BW / 2);
  s += `<line x1="${W / 2}" y1="${18 + RH}" x2="${W / 2}" y2="${busY}" stroke="${INK}" stroke-width="1.4"/>`;
  if (n > 1) s += `<line x1="${centers[0]}" y1="${busY}" x2="${centers[n - 1]}" y2="${busY}" stroke="${INK}" stroke-width="1.4"/>`;
  let maxY = kidY + KH;
  kids.forEach((k, i) => {
    const x = x0 + i * (BW + GAPX);
    s += `<line x1="${centers[i]}" y1="${busY}" x2="${centers[i]}" y2="${kidY}" stroke="${INK}" stroke-width="1.4"/>` + arrowHead(centers[i], kidY, "down");
    s += shape("process", x, kidY, BW, KH) + textBlock(centers[i], kidY + KH / 2, kidLines[i], `font-weight="bold"`);
    // bandlar: chap tomondagi vertikal chiziqqa ulangan kichik bloklar
    let iy = kidY + KH + 16;
    const items = (Array.isArray(k.items) ? k.items : []).slice(0, 4);
    if (items.length) {
      const sx = x + 10;
      const lastLines = [];
      items.forEach((it) => {
        const lines = wrap(normText(it), Math.max(6, chars - 2)).slice(0, 3);
        const ih = lines.length * LH + 14, iw = BW - 20;
        s += shape("process", sx + 10, iy, iw - 10, ih) + textBlock(sx + 10 + (iw - 10) / 2, iy + ih / 2, lines, `font-size="${FS - 2}"`);
        s += `<line x1="${sx}" y1="${iy + ih / 2}" x2="${sx + 10}" y2="${iy + ih / 2}" stroke="${INK}" stroke-width="1.2"/>`;
        lastLines.push(iy + ih / 2);
        iy += ih + 10;
      });
      s += `<line x1="${sx}" y1="${kidY + KH}" x2="${sx}" y2="${lastLines[lastLines.length - 1]}" stroke="${INK}" stroke-width="1.2"/>`;
      maxY = Math.max(maxY, iy - 10);
    }
  });
  const H = maxY + 20;
  return { svg: frameSvg(W, H, s), w: W, h: H };
}

function frameSvg(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="${FONT}" font-size="${FS}" fill="${INK}">
<rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;
}

const DEFAULT_L = { yes: "Ha", no: "Yo'q" };

// Spec'ni tekshirish va tozalash: yaroqsiz bo'lsa null
function normalizeDiagram(item) {
  if (!item || typeof item !== "object") return null;
  const nodes = (Array.isArray(item.nodes) ? item.nodes : [])
    .map((n) => (typeof n === "string" ? { text: n } : n))
    .filter((n) => n && normText(n.text));
  let layout = String(item.layout || "").toLowerCase();
  if (!["flow", "chain", "structure"].includes(layout)) {
    layout = item.root ? "structure" : nodes.some((n) => n.kind) ? "flow" : "chain";
  }
  if (layout === "structure") {
    if (!normText(item.root) || nodes.length < 2) return null;
  } else if (nodes.length < 3) return null;
  return { ...item, layout, nodes };
}

async function renderDiagram(item, labels = DEFAULT_L) {
  const spec = normalizeDiagram(item);
  if (!spec) throw new Error("diagram: yaroqsiz tuzilma");
  const r = spec.layout === "flow" ? flowSVG(spec, labels) : spec.layout === "structure" ? structureSVG(spec) : chainSVG(spec);
  // Juda baland sxemalar betga sig'ishi uchun kichraytiriladi
  const dispW = r.h / r.w > 1.25 ? Math.round(450 * 1.25 * r.w / r.h) : 450;
  return svgToPng(r.svg, r.w, r.h, dispW);
}

module.exports = { renderDiagram, normalizeDiagram };
