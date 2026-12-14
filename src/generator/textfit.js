// src/generator/textfit.js
// Matnni quti ichiga sig'diruvchi hisob-kitob (AI'siz, faqat kod).
// PowerPoint "fit: shrink" ni fayl ochilganda doim ham qo'llamaydi, shuning uchun
// shrift o'lchamini oldindan o'zimiz hisoblab, qutiga sig'adigan qilib beramiz.
// Eng kichik o'lchamda ham sig'masa — matn so'z chegarasida qisqartirilib "…" qo'yiladi.

// Harflar kengligi endi shriftning haqiqiy o'lchovlaridan olinadi (fontmetrics.js):
// kirill va katta harflar keng, shuning uchun eski "0.5 em" taxmini rus/o'zbek
// matnlarida qatorlar sonini kam ko'rsatib, matn qutidan chiqib ketardi.
const { textWidthEm } = require("./fontmetrics");
const LINE_K = 1.2; // qator balandligi = shrift * 1.2 * lineSpacingMultiple
const WIDTH_SAFETY = 0.975; // PowerPoint/LibreOffice'ning ichki yaxlitlashi uchun zaxira

function wordWidthPt(word, fontSize, opts) {
  let w = textWidthEm(word, opts) / 1000 * fontSize;
  if (opts.charSpacing) w += opts.charSpacing * [...word].length; // charSpacing pt da
  return w;
}

// Matn nechta qatorga bo'linishini so'zma-so'z hisoblash (greedy wrap).
// Juda uzun so'z ham bir necha qatorga bo'linadi (PowerPoint shunday qiladi).
function countLines(text, fontSize, widthPt, opts) {
  const maxW = Math.max(1, widthPt * WIDTH_SAFETY);
  const spaceW = wordWidthPt(" ", fontSize, opts);
  let lines = 0;
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    lines++;
    let cur = 0;
    for (const word of words) {
      const ww = wordWidthPt(word, fontSize, opts);
      if (cur > 0 && cur + spaceW + ww <= maxW) { cur += spaceW + ww; continue; }
      if (cur > 0) lines++;
      if (ww <= maxW) { cur = ww; continue; }
      // So'z qatorga sig'maydi: harfma-harf bo'linadi
      cur = 0;
      for (const ch of word) {
        const cw = wordWidthPt(ch, fontSize, opts);
        if (cur > 0 && cur + cw > maxW) { lines++; cur = 0; }
        cur += cw;
      }
    }
  }
  return lines;
}

function longestWordFits(text, fontSize, widthPt, opts) {
  const maxW = widthPt * WIDTH_SAFETY;
  return String(text).split(/\s+/).every((w) => !w || wordWidthPt(w, fontSize, opts) <= maxW);
}

function fits(text, fontSize, box, opts) {
  const widthPt = box.w * 72, heightPt = box.h * 72;
  const lh = fontSize * LINE_K * (opts.lineSpacingMultiple || 1);
  const lines = countLines(text, fontSize, widthPt, opts);
  // Bir qatorli katta raqamlar ("300+") so'z bo'linmasdan sig'ishi kerak
  if (!longestWordFits(text, fontSize, widthPt, opts) && lines > 1) return false;
  return lines * lh <= heightPt + 0.5;
}

// Qutiga sig'adigan shrift o'lchami. minSize'dan pastga tushmaydi.
function fitFontSize(text, box, opts) {
  const start = opts.fontSize || 14;
  const minSize = Math.min(start, Math.max(10, opts.minFontSize || Math.round(start * 0.7)));
  let size = start;
  while (size > minSize && !fits(text, size, box, opts)) size -= 0.5;
  return { size, ok: fits(text, size, box, opts) };
}

// minSize'da ham sig'masa — so'z chegarasida qisqartirish.
function truncateToFit(text, size, box, opts) {
  const words = String(text).split(/(\s+)/);
  let lo = 0, hi = words.length, best = "";
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cand = words.slice(0, mid).join("").replace(/[\s,;:.–-]+$/, "") + "…";
    if (fits(cand, size, box, opts)) { best = cand; lo = mid + 1; } else hi = mid - 1;
  }
  return best || "…";
}

// Runlar massivini so'z chegarasida qisqartirish: birinchi N so'z qoladi, oxiriga "…".
function runsText(runs) {
  return runs.map(r => String(r.text || "") + (r.options && r.options.breakLine ? "\n" : "")).join("");
}
function keepWords(content, n) {
  const out = [];
  let left = n;
  for (const r of content) {
    if (left <= 0) break;
    const parts = String(r.text || "").split(/(\s+)/);
    const words = parts.filter((p) => p && !/^\s+$/.test(p)).length;
    if (words <= left) { out.push(r); left -= words; continue; }
    let seen = 0, cut = 0;
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] && !/^\s+$/.test(parts[i])) { seen++; if (seen === left) { cut = i + 1; break; } }
    }
    out.push({ text: parts.slice(0, cut).join(""), options: Object.assign({}, r.options || {}, { breakLine: false }) });
    left = 0;
  }
  if (!out.length) return [{ text: "…", options: Object.assign({}, (content[0] && content[0].options) || {}, { breakLine: false }) }];
  const last = out[out.length - 1];
  out[out.length - 1] = { text: String(last.text || "").replace(/[\s,;:.–-]+$/, "") + "…", options: Object.assign({}, last.options || {}, { breakLine: false }) };
  return out;
}
function truncateRuns(content, box, opts) {
  const total = runsText(content).split(/\s+/).filter(Boolean).length;
  let lo = 1, hi = total, best = keepWords(content, 1);
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cand = keepWords(content, mid);
    if (fits(runsText(cand), opts.fontSize, box, opts)) { best = cand; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}

// Asosiy funksiya: matn (string yoki pptxgenjs runlar massivi) va opts'ni olib,
// sig'adigan fontSize bilan (kerak bo'lsa qisqartirilgan matn bilan) qaytaradi.
function fitText(content, opts) {
  if (!opts || !opts.w || !opts.h) return { content, opts };
  const box = { w: opts.w, h: opts.h };

  if (typeof content === "string" || typeof content === "number") {
    const text = String(content);
    if (!text.trim()) return { content: text, opts };
    const { size, ok } = fitFontSize(text, box, opts);
    const outOpts = Object.assign({}, opts, { fontSize: size });
    delete outOpts.minFontSize;
    return { content: ok ? text : truncateToFit(text, size, box, outOpts), opts: outOpts };
  }

  if (Array.isArray(content)) {
    // Runlar: umumiy matn bo'yicha masshtab koeffitsiyentini topib, har bir runga qo'llaymiz.
    const base = opts.fontSize || 14;
    const maxRun = content.reduce((m, r) => Math.max(m, (r.options && r.options.fontSize) || base), base);
    const joined = content.map(r => String(r.text || "") + (r.options && r.options.breakLine ? "\n" : "")).join("");
    if (!joined.trim()) return { content, opts };
    const anyBold = opts.bold || content.some(r => r.options && r.options.bold);
    const probe = Object.assign({}, opts, { fontSize: maxRun, bold: anyBold });
    const { size, ok } = fitFontSize(joined, box, probe);
    const k = size / maxRun;
    let runs = content;
    // Eng kichik o'lchamda ham sig'masa — oxiridan so'z chegarasida qisqartiramiz
    // (avval runlar qisqartirilmasdi va matn qutidan chiqib, pastdagi matnga tushardi).
    if (!ok) runs = truncateRuns(content, box, Object.assign({}, probe, { fontSize: size }));
    if (k >= 0.999 && runs === content) return { content, opts };
    const scaled = runs.map(r => {
      const o = Object.assign({}, r.options || {});
      if (o.fontSize) o.fontSize = Math.round(o.fontSize * k * 2) / 2;
      return { text: r.text, options: o };
    });
    const outOpts = Object.assign({}, opts, { fontSize: Math.round(base * k * 2) / 2 });
    delete outOpts.minFontSize;
    return { content: scaled, opts: outOpts };
  }
  return { content, opts };
}

// Bo'sh joy ko'p bo'lsa shriftni kattalashtirish: [base, max] oralig'ida sig'adigan
// eng katta o'lcham. Matn base'da ham sig'masa — base qaytadi (keyin fitText kichraytiradi).
function growFontSize(text, box, opts, base, max) {
  let size = base;
  if (!String(text || "").trim()) return base;
  if (!fits(text, base, box, opts)) {
    // base'da sig'masa — kichraytirilgan o'lcham (guruhdagi boshqa kartalar ham shu o'lchamni oladi)
    return fitFontSize(text, box, Object.assign({}, opts, { fontSize: base })).size;
  }
  while (size + 0.5 <= max && fits(text, size + 0.5, box, opts)) size += 0.5;
  return size;
}

// Bir slayddagi bir xil turdagi matnlar (masalan barcha kartalar izohi) uchun
// UMUMIY o'lcham: hammasiga sig'adigan eng katta o'lcham — kartalar bir xil ko'rinadi
// va matn kartani to'ldiradi (yarim bo'sh kartalar qolmaydi).
// list: [{ text, w, h }], opts: fontFace/bold/lineSpacingMultiple.
function groupFontSize(list, opts, base, max) {
  let size = max;
  let any = false;
  for (const it of list) {
    const text = String(it.text || "");
    if (!text.trim()) continue;
    any = true;
    const o = Object.assign({}, opts);
    size = Math.min(size, growFontSize(text, { w: it.w, h: it.h }, o, base, max));
  }
  // Bitta juda uzun matn tufayli butun guruh mayda bo'lib ketmasin:
  // guruh base'dan ko'pi bilan 1.5 pt kichrayadi, qolganini o'sha matn o'zi kichrayib oladi.
  return any ? Math.max(size, base - 1.5) : base;
}

// Matnning quti kengligida egallaydigan balandligi (dyuym).
function textHeight(text, fontSize, wIn, opts) {
  const o = opts || {};
  const lines = countLines(String(text || ""), fontSize, wIn * 72, o);
  return lines * fontSize * LINE_K * (o.lineSpacingMultiple || 1) / 72;
}

module.exports = { textHeight, fitText, fitFontSize, countLines, fits, growFontSize, groupFontSize };
