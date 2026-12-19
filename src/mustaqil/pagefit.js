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
  // 1-bet: muqova (titulsiz hujjatda yo'q — REJA 1-betdan boshlanadi)
  f.pages = 1; f.y = 0;
  // REJA: yangi bet
  if (!(spec.meta && spec.meta.noCover)) f.pages++;
  f.y = 0;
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

// ─── Hajmni kamaytirish bosqichlari (AI'siz) ───────────────────────────
// Har chaqiruvda eng "yumshoq" usuldan boshlab bitta qadam qilinadi:
//   1) bo'limda kamida 2 ta paragraf qolishi sharti bilan butun paragrafni olib tashlash
//      (Kirish/Xulosada ham — kamida 2 ta paragraf qoladi);
//   2) uzun paragraflarning oxirgi jumlasini olib tashlash (kamida 2 jumla qoladi,
//      [n] havolali va rasm/jadval/formula tilga olingan jumlalarga tegilmaydi);
//   3) ortiqcha jadval (hujjatda kamida 1 ta qoladi) va unga ishora qilgan jumla;
//   4) bobdagi ortiqcha formula (har asosiy bobda kamida 1 ta qoladi) va uning
//      "Bu yerda ..." izohi.
// Chizmalarga tegilmaydi: ularning soni foydalanuvchi qoidasi bo'yicha belgilangan.
const countWords = (t) => String(t || "").split(/\s+/).filter(Boolean).length;
const isMainCh = (ch) => ch && ch.id !== "intro" && ch.id !== "conclusion" && ch.role !== "introduction" && ch.role !== "conclusion";
const MEDIA_MENTION = /(\d+\s*[-–]?\s*(rasm|jadval|formula)|rasm|jadval|formul|tenglama|рис|таблиц|формул|уравнен|figure|table|formula|equation|\(\d+\))/i;
const CITE = /\[\d+/;
const TABLE_MENTION = /(jadval|таблиц|table)/i;
const FORMULA_MENTION = /(formul|tenglama|формул|уравнен|formula|equation|\(\d+\))/i;
const WHERE_START = /^\s*(bu yerda|bunda|где|здесь|where|here)\b/i;

function splitSentences(text) {
  return String(text || "").split(/(?<=[.!?…])\s+(?=["«(]?[A-ZА-ЯЁЎҚҒҲ0-9])/).filter((x) => x.trim());
}

// Bo'lim (sarlavhalar orasidagi qism) dagi paragraflar soni
function sectionParagraphs(content, i) {
  let a = i, b = i;
  while (a > 0 && content[a - 1].type !== "heading") a--;
  while (b < content.length - 1 && content[b + 1].type !== "heading") b++;
  let n = 0;
  for (let k = a; k <= b; k++) if (content[k].type === "paragraph") n++;
  return n;
}

function stepRemoveParagraph(chapters, minPerSection = 2) {
  const cands = [];
  chapters.forEach((ch, ci) => {
    const c = ch.content || [];
    const main = isMainCh(ch);
    const total = c.filter((x) => x.type === "paragraph").length;
    c.forEach((it, i) => {
      if (it.type !== "paragraph") return;
      if (!main && total <= 2) return;
      if (main && sectionParagraphs(c, i) <= minPerSection) return;
      const prev = c[i - 1];
      if (prev && prev.type === "formula") return;            // formula izohi
      const w = countWords(it.text);
      cands.push({ ci, i, w, score: (main ? 0 : 1000) + (c.length - i) });
    });
  });
  if (!cands.length) return 0;
  // avval Kirish/Xulosaning ortiqcha paragraflari, keyin asosiy boblar oxiridan
  cands.sort((a, b) => b.score - a.score || b.w - a.w);
  const { ci, i, w } = cands[0];
  chapters[ci].content.splice(i, 1);
  return w;
}

function stepShortenParagraph(chapters) {
  let best = null;
  chapters.forEach((ch, ci) => {
    (ch.content || []).forEach((it, i) => {
      if (it.type !== "paragraph") return;
      const sents = splitSentences(it.text);
      if (sents.length < 3) return;
      // oxiridan olib tashlasa bo'ladigan jumla
      for (let k = sents.length - 1; k >= 1; k--) {
        if (CITE.test(sents[k]) || MEDIA_MENTION.test(sents[k])) continue;
        const w = countWords(it.text);
        if (!best || w > best.w) best = { ci, i, k, w, sents };
        break;
      }
    });
  });
  if (!best) return 0;
  const { ci, i, k, sents } = best;
  const removed = countWords(sents[k]);
  sents.splice(k, 1);
  chapters[ci].content[i].text = sents.join(" ");
  return removed;
}

function dropMentioningSentences(item, re) {
  if (!item || item.type !== "paragraph") return 0;
  const sents = splitSentences(item.text);
  const keep = sents.filter((x) => !re.test(x));
  if (!keep.length || keep.length === sents.length) return 0;
  const removed = countWords(item.text) - countWords(keep.join(" "));
  item.text = keep.join(" ");
  return removed;
}

function stepRemoveTable(chapters) {
  const tables = [];
  chapters.forEach((ch, ci) => (ch.content || []).forEach((it, i) => { if (it.type === "table") tables.push({ ci, i, it }); }));
  if (tables.length <= 1) return 0;
  // chizma yasalgan jadvalga tegilmaydi
  const cand = tables.slice().reverse().find((t) => !t.it._charted);
  if (!cand) return 0;
  const c = chapters[cand.ci].content;
  const removed = 120 + (Array.isArray(cand.it.rows) ? cand.it.rows.length * 15 : 0);  // jadval egallagan joy, so'z hisobida
  c.splice(cand.i, 1);
  dropMentioningSentences(c[cand.i - 1], TABLE_MENTION);
  dropMentioningSentences(c[cand.i], TABLE_MENTION);
  return removed;
}

function stepRemoveFormula(chapters) {
  for (let ci = chapters.length - 1; ci >= 0; ci--) {
    const ch = chapters[ci];
    if (!isMainCh(ch)) continue;
    const c = ch.content || [];
    const idx = c.map((x, i) => (x.type === "formula" ? i : -1)).filter((i) => i >= 0);
    if (idx.length <= 1) continue;
    const i = idx[idx.length - 1];
    let removed = 60;
    c.splice(i, 1);
    const next = c[i];
    if (next && next.type === "paragraph" && WHERE_START.test(next.text) && countWords(next.text) < 70) {
      removed += countWords(next.text);
      c.splice(i, 1);
    }
    removed += dropMentioningSentences(c[i - 1], FORMULA_MENTION);
    return removed;
  }
  return 0;
}

// oxirgi chora: bo'limda 1 ta paragraf qolguncha
const stepRemoveParagraphLast = (chapters) => stepRemoveParagraph(chapters, 1);

// Juda oxirgi chora (kichik hajmli ishlar uchun): 3+ kichik bo'limli bobdan oxirgi
// kichik bo'limni butunlay olib tashlash. Chizma bor bo'limga tegilmaydi, bobda
// kamida 1 ta formula qoladi; eng ko'p so'zli bob tanlanadi.
const DRAWING = new Set(["chart", "diagram", "image", "figure"]);
function stepRemoveSection(chapters) {
  let best = null;
  chapters.forEach((ch, ci) => {
    if (!isMainCh(ch)) return;
    const c = ch.content || [];
    const heads = c.map((x, i) => (x.type === "heading" ? i : -1)).filter((i) => i >= 0);
    if (heads.length < 3) return;
    const a = heads[heads.length - 1];
    const part = c.slice(a);
    if (part.some((x) => DRAWING.has(x.type) || (x.type === "table" && x._charted))) return;
    const formulasLeft = c.slice(0, a).filter((x) => x.type === "formula").length;
    if (part.some((x) => x.type === "formula") && formulasLeft < 1) return;
    const words = c.reduce((s, x) => s + (x.type === "paragraph" ? countWords(x.text) : 0), 0);
    if (!best || words > best.words) best = { ci, a, words, part };
  });
  if (!best) return 0;
  const removed = 25 + best.part.reduce((s, x) => s + (x.type === "paragraph" ? countWords(x.text) : x.type === "table" ? 120 : x.type === "formula" ? 60 : 0), 0);
  chapters[best.ci].content.splice(best.a);
  return removed;
}
const SHRINK_STEPS = [stepRemoveParagraph, stepShortenParagraph, stepRemoveTable, stepRemoveFormula, stepRemoveParagraphLast, stepRemoveSection];

// Kamida wordsToRemove so'zga teng joy bo'shatilguncha qadamlar; nechta so'z bo'shagani qaytadi.
function shrinkContent(chapters, wordsToRemove) {
  let removed = 0;
  for (let guard = 0; removed < wordsToRemove && guard < 400; guard++) {
    let got = 0;
    for (const step of SHRINK_STEPS) { got = step(chapters); if (got) break; }
    if (!got) break;
    removed += got;
  }
  return removed;
}

// So'ralgan bet soniga moslash: har qadamdan keyin bet qayta sanaladi (count — async yoki sync).
// Natija: [pages, pages+maxOver] oralig'i; so'ralgandan kam bo'lib qolsa oxirgi qadam bekor.
async function fitToPages(chapters, { pages, maxOver = 2, count, after = () => {}, current, stepWords, maxSteps = 60 }) {
  let est = current != null ? current : await count();
  const max = pages + maxOver;
  let removedTotal = 0, steps = 0;
  while (est > max && steps < maxSteps) {
    const snapshot = JSON.stringify(chapters);
    // katta farqda katta qadam, yaqinlashganda yarim bet
    const over = est - max;
    const want = Math.max(Math.round(stepWords / 2), Math.round(stepWords * Math.min(over, 3) * 0.8));
    const removed = shrinkContent(chapters, want);
    if (!removed) break;
    after();
    const next = await count();
    steps++;
    if (next < pages) {
      chapters.splice(0, chapters.length, ...JSON.parse(snapshot));
      after();
      // kichikroq qadam bilan yana bir urinish
      const small = shrinkContent(chapters, Math.round(stepWords / 4));
      if (small) {
        after();
        const n2 = await count();
        if (n2 >= pages) { est = n2; removedTotal += small; continue; }
        chapters.splice(0, chapters.length, ...JSON.parse(snapshot));
        after();
      }
      break;
    }
    removedTotal += removed;
    est = next;
  }
  return { removedTotal, current: est, steps };
}

module.exports = {
  shrinkContent, fitToPages, splitSentences, stepRemoveSection,
  estimatePages, countPagesWithLibreOffice, trimParagraphs, findSoffice,
  WORDS_PER_FULL_PAGE, _consts: { PAGE_H, TEXT_W, LINE, CPL },
};
