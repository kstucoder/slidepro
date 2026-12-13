// src/generator/textfit.js
// Matnni quti ichiga sig'diruvchi hisob-kitob (AI'siz, faqat kod).
// PowerPoint "fit: shrink" ni fayl ochilganda doim ham qo'llamaydi, shuning uchun
// shrift o'lchamini oldindan o'zimiz hisoblab, qutiga sig'adigan qilib beramiz.
// Eng kichik o'lchamda ham sig'masa — matn so'z chegarasida qisqartirilib "…" qo'yiladi.

// O'rtacha belgi kengligi (shrift o'lchamiga nisbatan). Calibri/Carlito va
// Cambria/Caladea uchun biroz zaxira bilan olingan.
const CHAR_W = { body: 0.5, head: 0.56 };
const BOLD_K = 1.07;
const LINE_K = 1.2; // qator balandligi = shrift * 1.2 * lineSpacingMultiple

function charWidthPt(fontSize, opts) {
  const head = /cambria|georgia|times|serif/i.test(String(opts.fontFace || ""));
  let w = fontSize * (head ? CHAR_W.head : CHAR_W.body);
  if (opts.bold) w *= BOLD_K;
  if (opts.charSpacing) w += opts.charSpacing; // charSpacing pt da
  return w;
}

// Matn nechta qatorga bo'linishini so'zma-so'z hisoblash (greedy wrap).
// Juda uzun so'z ham bir necha qatorga bo'linadi (PowerPoint shunday qiladi).
function countLines(text, fontSize, widthPt, opts) {
  const cw = charWidthPt(fontSize, opts);
  const maxChars = Math.max(1, Math.floor(widthPt / cw));
  let lines = 0;
  for (const para of String(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines++; continue; }
    let cur = 0;
    lines++;
    for (const w of words) {
      const len = w.length;
      if (cur === 0) {
        if (len > maxChars) { lines += Math.ceil(len / maxChars) - 1; cur = len % maxChars || maxChars; }
        else cur = len;
      } else if (cur + 1 + len <= maxChars) {
        cur += 1 + len;
      } else {
        lines++;
        if (len > maxChars) { lines += Math.ceil(len / maxChars) - 1; cur = len % maxChars || maxChars; }
        else cur = len;
      }
    }
  }
  return lines;
}

function longestWordFits(text, fontSize, widthPt, opts) {
  const longest = String(text).split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0);
  return longest * charWidthPt(fontSize, opts) <= widthPt;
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
  const minSize = Math.min(start, Math.max(9, opts.minFontSize || Math.round(start * 0.6)));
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
    const { size } = fitFontSize(joined, box, probe);
    const k = size / maxRun;
    if (k >= 0.999) return { content, opts };
    const scaled = content.map(r => {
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

module.exports = { fitText, fitFontSize, countLines, fits };
