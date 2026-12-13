// src/mustaqil/pagefit.js
// Hujjat necha bet bo'lishini hisoblash va hajmni talabga moslash.
//
// 1) estimatePages(spec, mediaCache) — Word sahifalashini taqlid qiluvchi
//    hisob (Times New Roman 14 pt, 1,5 interval, GOST hoshiyalari).
//    Koeffitsientlar LibreOffice bilan haqiqiy hujjatlarda sozlangan.
// 2) countPagesWithLibreOffice(buf) — serverda LibreOffice bo'lsa aniq son.
// 3) trimParagraphs(chapters, n) — ortiqcha paragraflarni dastur o'zi qisqartiradi
//    (AI so'rovisiz).

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const PT_PER_MM = 72 / 25.4;
const PAGE_H = (297 - 40) * PT_PER_MM;          // matn maydoni balandligi, pt
const TEXT_W = (210 - 30 - 15) * PT_PER_MM;     // matn kengligi, pt
const LINE = 24.15;                             // 14 pt, 1,5 interval (Word "auto 360")
const CHAR_W = 5.78;                            // o'rtacha belgi kengligi (TNR 14, lotin; LibreOffice bilan sozlangan)
const CPL = Math.floor(TEXT_W / CHAR_W);        // qatordagi belgilar
const INDENT_CH = Math.round((12.5 * PT_PER_MM) / CHAR_W);
const SMALL_LINE = 13.8;                        // 12 pt, yakka interval (izohlar)
const PX = 0.75;                                // docx px → pt

function lines(text, cpl = CPL, firstIndent = INDENT_CH) {
  const len = String(text || "").length + firstIndent;
  return Math.max(1, Math.ceil(len / cpl));
}

// Sahifa oqimi taqlidi
class Flow {
  constructor() { this.pages = 1; this.y = 0; }
  newPage() { if (this.y > 0) { this.pages++; this.y = 0; } }
  space(pt) { this.y += pt; if (this.y > PAGE_H) { this.pages++; this.y = this.y - PAGE_H; } }
  text(nLines, lh = LINE) {
    for (let i = 0; i < nLines; i++) {
      if (this.y + lh > PAGE_H + 0.5) { this.pages++; this.y = 0; }
      this.y += lh;
    }
  }
  block(h) {                       // bo'linmaydigan blok (rasm, formula)
    if (this.y + h > PAGE_H && this.y > 0) { this.pages++; this.y = 0; }
    this.y += Math.min(h, PAGE_H);
  }
}

function formulaHeight(item) {
  const src = String(item.latex || item.display_text || "");
  const tall = /\\(frac|dfrac|sum|int|prod|sqrt|begin|lim)/.test(src);
  const rows = (src.match(/\\\\/g) || []).length + 1;
  return rows * (tall ? LINE * 1.9 : LINE) + 4 * PT_PER_MM;
}

function tableHeight(item) {
  const headers = Array.isArray(item.headers) ? item.headers : [];
  const rows = Array.isArray(item.rows) ? item.rows : [];
  const cols = Math.max(headers.length, ...rows.map((r) => (Array.isArray(r) ? r.length : 0)), 1);
  const colCpl = Math.max(4, Math.floor((TEXT_W / cols - 11) / CHAR_W));
  const rowH = (cells) => Math.max(...(cells || [""]).map((c) => lines(String(c == null ? "" : c), colCpl, 0))) * 16.1 + 3 * PT_PER_MM;
  return rowH(headers) + rows.reduce((s, r) => s + rowH(Array.isArray(r) ? r : []), 0);
}

function mediaHeight(media) {
  return (media.height || 200) * PX + 4 * PT_PER_MM;
}

function captionHeight(text) {
  return lines(text, Math.floor(TEXT_W / 5.2), 0) * SMALL_LINE + 3 * PT_PER_MM;
}

// spec: { chapters, references, meta }; mediaCache: Map("c_1" → {height})
function estimatePages(spec, mediaCache = new Map()) {
  const f = new Flow();
  // 1-bet: muqova
  f.pages = 1; f.y = 0;
  // 2-bet: REJA
  f.pages++; f.y = 0;
  const reja = [];
  (spec.chapters || []).forEach((ch) => {
    reja.push(ch.title);
    (ch.content || []).filter((c) => c.type === "heading" && c.level === 2).forEach((h) => reja.push(h.text));
  });
  f.text(2, 20 * 1.15 * 1.4);
  reja.forEach((t) => f.text(lines(t, CPL - 8, 0), 14 * 1.15 * 1.25));
  f.text(1, 14 * 1.15 * 1.25);

  (spec.chapters || []).forEach((ch) => {
    f.newPage();
    f.space(6 * PT_PER_MM);
    f.text(lines(String(ch.title || ""), Math.floor(CPL * 0.82), 0));
    (ch.content || []).forEach((item) => {
      if (!item || !item.type) return;
      switch (item.type) {
        case "paragraph": f.text(lines(item.text)); break;
        case "heading":
          f.space((item.level === 2 ? 3 : 4) * PT_PER_MM);
          f.text(lines(item.text, Math.floor(CPL * 0.92)));
          f.space(2 * PT_PER_MM);
          break;
        case "formula": f.block(formulaHeight(item)); break;
        case "chart":
        case "diagram": {
          const m = mediaCache.get((item.type === "chart" ? "c_" : "d_") + item.number);
          const cap = captionHeight(item.caption || item.title || "");
          f.block((m ? mediaHeight(m) : LINE * 2) + cap);
          break;
        }
        case "table":
          f.block(Math.min(tableHeight(item), PAGE_H * 0.6) + captionHeight(item.caption || item.title || ""));
          if (tableHeight(item) > PAGE_H * 0.6) f.space(tableHeight(item) - PAGE_H * 0.6);
          break;
      }
    });
  });
  // Adabiyotlar
  f.newPage();
  f.text(2);
  (spec.references || []).forEach((r) => f.text(lines(r, CPL - 4, 0)));
  return f.pages;
}

// So'zlar bo'yicha bitta bet sig'imi (kengaytirish uchun)
const WORDS_PER_FULL_PAGE = Math.round((PAGE_H / LINE) * CPL / 7.6);

// LibreOffice bilan aniq bet soni (bo'lmasa null)
function findSoffice() {
  if (process.env.MUSTAQIL_NO_SOFFICE) return null;   // testlar uchun
  for (const p of ["/usr/bin/soffice", "/usr/bin/libreoffice", "/usr/lib/libreoffice/program/soffice"]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function countPagesWithLibreOffice(buf, timeoutMs = 90000) {
  const bin = findSoffice();
  if (!bin) return Promise.resolve(null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-pages-"));
  const docx = path.join(dir, "doc.docx");
  fs.writeFileSync(docx, buf);
  return new Promise((resolve) => {
    execFile(bin, ["--headless", `-env:UserInstallation=file://${dir}/profile`, "--convert-to", "pdf", "--outdir", dir, docx],
      { timeout: timeoutMs }, (err) => {
        let pages = null;
        try {
          const pdf = fs.readFileSync(path.join(dir, "doc.pdf")).toString("latin1");
          const m = pdf.match(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/);
          pages = m ? Number(m[1]) : (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length || null;
        } catch (_) { pages = null; }
        fs.rm(dir, { recursive: true, force: true }, () => {});
        resolve(err && !pages ? null : pages);
      });
  });
}

// Ortiqcha hajmni kesish: eng uzun asosiy boblardan oxirgi paragraflarni olib tashlaydi.
// Rasm/formula/jadval atrofidagi va bo'limdagi yagona paragraflarga tegmaydi.
function trimParagraphs(chapters, wordsToRemove) {
  let removed = 0;
  const words = (t) => String(t || "").split(/\s+/).filter(Boolean).length;
  const removable = (content, i) => {
    const it = content[i];
    if (!it || it.type !== "paragraph") return false;
    const prev = content[i - 1], next = content[i + 1];
    const media = (x) => x && ["formula", "chart", "diagram", "table"].includes(x.type);
    if (media(prev) || media(next)) return false;
    if (!prev || prev.type === "heading") {
      // bo'limning birinchi paragrafi — faqat keyingisi ham paragraf bo'lsa
      if (!next || next.type !== "paragraph") return false;
    }
    if ((!next || next.type === "heading") && prev && prev.type === "heading") return false;
    return true;
  };
  let guard = 200;
  while (removed < wordsToRemove && guard-- > 0) {
    const main = chapters
      .map((ch, idx) => ({ ch, idx, w: (ch.content || []).reduce((s, c) => s + (c.type === "paragraph" ? words(c.text) : 0), 0) }))
      .filter((x) => x.ch.id !== "intro" && x.ch.id !== "conclusion")
      .sort((a, b) => b.w - a.w);
    let done = false;
    for (const { ch } of main) {
      const c = ch.content || [];
      for (let i = c.length - 1; i >= 0; i--) {
        if (removable(c, i)) {
          removed += words(c[i].text);
          c.splice(i, 1);
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) break;
  }
  return removed;
}

module.exports = {
  estimatePages, countPagesWithLibreOffice, trimParagraphs, findSoffice,
  WORDS_PER_FULL_PAGE, _consts: { PAGE_H, TEXT_W, LINE, CPL },
};
