// src/mustaqil/finalize.js
// AI matni tayyor bo'lgach, DASTUR o'zi bajaradigan tekshiruv va tuzatishlar.
// Hech qanday AI so'rovi yo'q — xarajat oshmaydi.
//
//   planDrawingCount(pages)        — hajmga qarab chizmalar soni (3 / 4 / 5–6)
//   allocateDrawings(outline, n)   — chizmalarni boblarga taqsimlash (grafik + blok-sxema)
//   ensureDrawings(chapters, n)    — yetishmasa bo'lim tuzilishidan blok-sxema yasash, ortig'ini olib tashlash
//   ensureCitations(chapters, refs)— har bir adabiyotga matnda [n] havola
//   qualityPass(chapters, lang)    — takror, bo'sh bo'lim, til aralashuvi, formula xatolari, qolib qoldiqlari

const { parseLatex } = require("./omml");
const { normalizeDiagram } = require("./blocksxema");
const { paragraphSimilarity } = require("./prompt");
const { langCode } = require("./labels");

// ─── chizmalar soni ─────────────────────────────────────────
function planDrawingCount(pages) {
  const p = Number(pages) || 10;
  if (p <= 10) return { min: 3, max: 3 };
  if (p <= 20) return { min: 4, max: 4 };
  if (p <= 30) return { min: 5, max: 5 };
  return { min: 6, max: 6 };
}

const isMain = (ch) => ch && ch.id !== "intro" && ch.id !== "conclusion";

// Outline'dagi boblarga: har asosiy bobga 1 grafik (agar AI rejalashtirgan bo'lsa),
// qolgan sonni blok-sxemalar bilan to'ldiramiz.
function allocateDrawings(outline, pages) {
  const { max } = planDrawingCount(pages);
  const mains = (outline.chapters || []).filter(isMain);
  if (!mains.length) return { target: max, charts: 0, diagrams: 0 };
  mains.forEach((ch) => {
    ch.chart_count = Math.min(1, Number(ch.chart_count) || 0);
    if (ch.chart_count && !ch.chart_type) ch.chart_type = "bar";
    ch.diagram_count = 0;
  });
  let charts = mains.reduce((s, ch) => s + ch.chart_count, 0);
  // Grafiklar umumiy sondan oshmasin
  for (let i = mains.length - 1; charts > max && i >= 0; i--) {
    if (mains[i].chart_count) { mains[i].chart_count = 0; mains[i].chart_type = null; charts--; }
  }
  let rest = max - charts, i = 0;
  while (rest > 0) {
    mains[i % mains.length].diagram_count++;
    rest--; i++;
  }
  return { target: max, charts, diagrams: max - charts };
}

function figures(ch) {
  return (ch.content || []).filter((c) => c.type === "chart" || c.type === "diagram");
}

function validChart(c) {
  return Array.isArray(c.values) && c.values.some((v) => Number.isFinite(Number(v))) && c.values.length >= 2;
}

// Dastur o'zi yasaydigan chizma nomlari tanlangan tilda
const AUTO_TITLES = {
  uz: { structure: (t) => `${t} tarkibi`, tableData: "Jadval ma'lumotlari" },
  ru: { structure: (t) => `Структура: ${t}`, tableData: "Данные таблицы" },
  en: { structure: (t) => `Structure of ${t}`, tableData: "Table data" },
};
const autoTitles = (lang) => AUTO_TITLES[langCode(lang)] || AUTO_TITLES.uz;

// Bo'lim sarlavhalaridan tarkibiy blok-sxema (AI'siz, faqat tuzilmadan)
function structuralDiagram(ch, lang) {
  const heads = (ch.content || []).filter((c) => c.type === "heading" && c.level === 2)
    .map((h) => String(h.text || "").replace(/^\d+(\.\d+)*\.?\s*/, "").trim()).filter(Boolean);
  if (heads.length < 2) return null;
  return {
    type: "diagram", layout: "structure", root: String(ch.title || "").replace(/^\d+[\s.-]*bob[\s.]*/i, ""),
    nodes: heads.slice(0, 5).map((t) => ({ text: t })),
    title: autoTitles(lang).structure(String(ch.title || "").replace(/^\d+[\s.-]*bob[\s.]*/i, "")),
    _auto: true,
  };
}

// Chizmani bob ichida mos joyga qo'yish: o'rtadagi paragrafdan keyin
function insertFigure(ch, fig) {
  const c = ch.content || (ch.content = []);
  const paras = c.map((x, i) => (x.type === "paragraph" ? i : -1)).filter((i) => i >= 0);
  const at = paras.length ? paras[Math.floor(paras.length / 2)] + 1 : c.length;
  c.splice(at, 0, fig);
}

// Jadvaldagi sonli ustundan grafik (faqat jadvalning o'z ma'lumotlari)
function chartFromTable(t, lang) {
  const headers = Array.isArray(t.headers) ? t.headers : [];
  const rows = (Array.isArray(t.rows) ? t.rows : []).filter(Array.isArray);
  if (rows.length < 3 || rows.length > 8) return null;
  const num = (v) => {
    const m = String(v == null ? "" : v).replace(/\s/g, "").replace(",", ".").match(/^-?\d+(\.\d+)?%?$/);
    return m ? parseFloat(m[0]) : null;
  };
  for (let col = 1; col < Math.max(...rows.map((r) => r.length)); col++) {
    const vals = rows.map((r) => num(r[col]));
    if (vals.every((v) => v !== null)) {
      const labels = rows.map((r) => String(r[0] || "").slice(0, 28));
      if (labels.some((l) => !l)) return null;
      const title = String(t.caption || t.title || "")
        .replace(/^\s*\d+[-–]?\s*jadval[.:]?\s*/i, "")
        .replace(/^\s*(таблица|table)\s*\d+[.:]?\s*/i, "").trim();
      return {
        type: "chart", chartType: "bar", labels, values: vals,
        title: `${title || autoTitles(lang).tableData}${headers[col] ? ` (${headers[col]})` : ""}`,
        _auto: true,
      };
    }
  }
  return null;
}

function ensureDrawings(chapters, pages, log = () => {}, lang = "uz") {
  const { min, max } = planDrawingCount(pages);
  // 1) yaroqsiz grafik/sxemalarni olib tashlash, kirish/xulosadan chizmalarni chiqarish
  chapters.forEach((ch) => {
    ch.content = (ch.content || []).filter((c) => {
      if (c.type === "chart" && !validChart(c)) { log("yaroqsiz grafik olib tashlandi"); return false; }
      if (c.type === "diagram") {
        const d = normalizeDiagram(c);
        if (!d) { log("yaroqsiz blok-sxema olib tashlandi"); return false; }
        Object.assign(c, d);
      }
      if (!isMain(ch) && (c.type === "chart" || c.type === "diagram")) return false;
      return true;
    });
  });
  let total = chapters.reduce((s, ch) => s + figures(ch).length, 0);
  // 2) yetishmasa — bo'lim tuzilishidan sxema
  if (total < min) {
    for (const ch of chapters.filter(isMain)) {
      if (total >= min) break;
      if (figures(ch).some((f) => f._auto)) continue;
      const d = structuralDiagram(ch, lang);
      if (d) { insertFigure(ch, d); total++; log(`'${ch.title}' uchun tuzilma sxemasi qo'shildi`); }
    }
  }
  // 2b) hali ham yetishmasa — jadvaldagi sonlardan grafik (jadvaldan keyin)
  if (total < min) {
    for (const ch of chapters.filter(isMain)) {
      const c = ch.content || [];
      for (let i = 0; i < c.length && total < min; i++) {
        if (c[i].type !== "table" || c[i]._charted) continue;
        const g = chartFromTable(c[i], lang);
        if (g) { c[i]._charted = true; c.splice(i + 1, 0, g); total++; log("jadval ma'lumotidan grafik qo'shildi"); }
      }
      if (total >= min) break;
    }
  }
  if (total < min) log(`ogohlantirish: chizmalar ${total} ta (kerak ${min}) — matnda yetarli material yo'q`);
  // 3) ortiqcha — oxirgi boblardan, avval avtomatik sxemalar
  while (total > max) {
    let removedOne = false;
    for (const pass of [(f) => f._auto, (f) => f.type === "diagram", () => true]) {
      for (let ci = chapters.length - 1; ci >= 0 && !removedOne; ci--) {
        const c = chapters[ci].content || [];
        for (let i = c.length - 1; i >= 0; i--) {
          if ((c[i].type === "chart" || c[i].type === "diagram") && pass(c[i])) { c.splice(i, 1); removedOne = true; break; }
        }
      }
      if (removedOne) break;
    }
    if (!removedOne) break;
    total--;
  }
  return total;
}

// ─── adabiyotlarga havolalar ────────────────────────────────
const CITE_RE = /\[(\d+(?:\s*[,;–-]\s*\d+)*)\]/g;

function parseCite(inner) {
  const nums = [];
  inner.split(/[,;]/).forEach((part) => {
    const m = part.trim().match(/^(\d+)\s*[–-]\s*(\d+)$/);
    if (m) { for (let k = +m[1]; k <= +m[2] && k - +m[1] < 20; k++) nums.push(k); }
    else if (/^\d+$/.test(part.trim())) nums.push(+part.trim());
  });
  return nums;
}

function ensureCitations(chapters, refCount) {
  const cited = new Set();
  const paras = [];
  chapters.forEach((ch) => (ch.content || []).forEach((c) => {
    if (c.type !== "paragraph" || !c.text) return;
    // ro'yxatdan tashqari raqamlarni tozalash
    c.text = c.text.replace(CITE_RE, (all, inner) => {
      const ok = parseCite(inner).filter((n) => n >= 1 && n <= refCount);
      ok.forEach((n) => cited.add(n));
      return ok.length ? `[${[...new Set(ok)].join(", ")}]` : "";
    }).replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ");
    if (ch.id !== "conclusion") paras.push({ c, hasCite: /\[\d/.test(c.text), main: isMain(ch) });
  }));
  if (!refCount) return { added: 0, cited: 0 };
  const missing = [];
  for (let n = 1; n <= refCount; n++) if (!cited.has(n)) missing.push(n);
  // havolasiz paragraflarga, avval asosiy boblarda, bir tekis taqsimlab
  const pool = [...paras.filter((p) => p.main && !p.hasCite), ...paras.filter((p) => !p.main && !p.hasCite), ...paras];
  if (!pool.length) return { added: 0, cited: cited.size };
  const step = Math.max(1, Math.floor(pool.length / Math.max(missing.length, 1)));
  missing.forEach((n, k) => {
    const p = pool[Math.min(pool.length - 1, k * step)];
    p.c.text = appendCite(p.c.text, n);
  });
  return { added: missing.length, cited: cited.size + missing.length };
}

function appendCite(text, n) {
  const t = String(text).trimEnd();
  const m = t.match(/^([\s\S]*?)(\s*\[(\d+(?:,\s*\d+)*)\])?([.!?…]*)$/);
  if (m && m[2]) return `${m[1]} [${m[3]}, ${n}]${m[4]}`;
  const end = t.match(/[.!?…]+$/);
  return end ? `${t.slice(0, -end[0].length)} [${n}]${end[0]}` : `${t} [${n}].`;
}

// ─── o'zbek kirill → lotin ──────────────────────────────────
const CYR = {
  а: "a", б: "b", в: "v", г: "g", д: "d", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "s", ч: "ch",
  ш: "sh", щ: "sh", ъ: "'", ь: "", ы: "i", э: "e", ю: "yu", я: "ya", ў: "o'", қ: "q", ғ: "g'", ҳ: "h",
};
function uzCyrToLat(text) {
  return String(text).replace(/[А-Яа-яЁёЎўҚқҒғҲҳ]+/g, (word) => {
    let out = "";
    for (let i = 0; i < word.length; i++) {
      const ch = word[i], low = ch.toLowerCase();
      let r;
      if (low === "е") r = i === 0 || /[аеёиоуўэюяъь]/i.test(word[i - 1]) ? "ye" : "e";
      else r = CYR[low] != null ? CYR[low] : ch;
      if (ch !== low && r) r = r.length > 1 && word.length > 1 && word === word.toUpperCase() ? r.toUpperCase() : r[0].toUpperCase() + r.slice(1);
      out += r;
    }
    return out;
  });
}

// ─── qolib qoldiqlari va markdown ───────────────────────────
function cleanText(t) {
  return String(t == null ? "" : t)
    .replace(/\$\{[^}]*\}|\{\{[^}]*\}\}/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1").replace(/__([^_]+)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\[(?:manba|source|citation|havola|ссылка)[^\]]*\]/gi, "")
    .replace(/\b(?:lorem ipsum|TODO|TBD|XXX)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const LATIN_WORD = /\b[A-Za-z][A-Za-z'’‘-]{2,}\b/g;
const CYR_WORD = /[А-Яа-яЁё]{3,}/g;

function qualityPass(chapters, language, log = () => {}) {
  const lang = langCode(language);
  const report = { duplicates: 0, emptySections: 0, transliterated: 0, formulaFixed: 0, formulaDropped: 0, cleaned: 0, langWarnings: 0 };
  const seen = [];
  chapters.forEach((ch) => {
    ch.title = cleanText(ch.title);
    if (lang === "uz" && /[А-Яа-я]/.test(ch.title)) ch.title = uzCyrToLat(ch.title);
    const out = [];
    (ch.content || []).forEach((item) => {
      if (!item || !item.type) return;
      if (item.type === "paragraph" || item.type === "heading") {
        const before = String(item.text || "");
        let t = cleanText(before);
        if (t !== before.trim()) report.cleaned++;
        if (lang === "uz" && /[А-Яа-яЎўҚқҒғҲҳ]/.test(t)) { t = uzCyrToLat(t); report.transliterated++; }
        if (lang === "ru") {
          const lat = (t.match(LATIN_WORD) || []).length, cyr = (t.match(CYR_WORD) || []).length;
          if (lat > cyr && t.length > 120) { report.langWarnings++; log("rus matnda lotincha paragraf"); }
        }
        if (lang === "en" && (t.match(CYR_WORD) || []).length > 3) { report.langWarnings++; log("ingliz matnda kirillcha so'zlar"); }
        if (!t) return;
        item.text = t;
        if (item.type === "paragraph") {
          if (seen.some((p) => paragraphSimilarity(p, t) > 0.8)) { report.duplicates++; return; }
          seen.push(t);
        }
        out.push(item);
        return;
      }
      if (item.type === "formula") {
        const fixed = checkFormula(item);
        if (fixed === null) { report.formulaDropped++; log(`formula olib tashlandi: ${item.latex}`); return; }
        if (fixed) report.formulaFixed++;
        out.push(item);
        return;
      }
      if (item.type === "table") {
        const rows = Array.isArray(item.rows) ? item.rows.filter((r) => Array.isArray(r) && r.some((x) => String(x || "").trim())) : [];
        if (!rows.length) return;
        item.rows = rows.map((r) => r.map((x) => cleanText(x)));
        if (Array.isArray(item.headers)) item.headers = item.headers.map((x) => cleanText(x));
        out.push(item);
        return;
      }
      out.push(item);
    });
    // bo'sh bo'limlar: sarlavhadan keyin darhol boshqa sarlavha yoki bob oxiri
    ch.content = out.filter((item, i) => {
      if (item.type !== "heading") return true;
      const next = out[i + 1];
      const empty = !next || next.type === "heading";
      if (empty) report.emptySections++;
      return !empty;
    });
  });
  return report;
}

// Formula: to'g'ri bo'lsa false, tuzatilgan bo'lsa true, tuzatib bo'lmasa null
function checkFormula(item) {
  const src = String(item.latex || item.display_text || "").trim();
  if (!src) return null;
  try { parseLatex(src); return false; } catch (_) {}
  // eng ko'p uchraydigan xato — qavslar balansi
  let fixed = src, depth = 0;
  for (const ch of src.replace(/\\[{}]/g, "")) { if (ch === "{") depth++; else if (ch === "}") depth--; }
  if (depth > 0) fixed = src + "}".repeat(depth);
  else if (depth < 0) { let extra = -depth; fixed = src.split("").reverse().filter((c) => (c === "}" && extra > 0 ? (extra--, false) : true)).reverse().join(""); }
  fixed = fixed.replace(/\\left(?![([{|.\\])/g, "").replace(/\\right(?![)\]}|.\\])/g, "");
  try { parseLatex(fixed); item.latex = fixed; return true; } catch (_) { return null; }
}

// Matndagi kichik bo'lim raqamlarini reja bilan moslash:
// faqat asosiy rejalar raqamlanadi (1, 2, 3, ...) → sarlavhalar "1.1.", "1.2." ...
// Kirish va Xulosa raqamsiz, ularda ichki sarlavha bo'lmaydi.
function syncHeadingNumbers(chapters) {
  let num = 0, changed = 0;
  (chapters || []).forEach((ch) => {
    if (!isMain(ch)) return;
    num++;
    let k = 0;
    (ch.content || []).forEach((item) => {
      if (item.type !== "heading" || Number(item.level) !== 2) return;
      k++;
      const bare = String(item.text || "").replace(/^\s*\d+(\.\d+)*\.?\s+/, "").trim();
      const text = `${num}.${k}. ${bare}`;
      if (text !== item.text) { item.text = text; changed++; }
    });
  });
  return changed;
}

// Kirish va Xulosada ichki bo'limlar bo'lmaydi: sarlavhalar olib tashlanadi, matn qoladi
function flattenIntroConclusion(chapters) {
  let removed = 0;
  (chapters || []).forEach((ch) => {
    if (isMain(ch) || !Array.isArray(ch.content)) return;
    const before = ch.content.length;
    ch.content = ch.content.filter((c) => c && c.type !== "heading");
    removed += before - ch.content.length;
    ch.sections = [];
  });
  return removed;
}

// Rejada kamida `min` ta asosiy band bo'lsin. AI kamroq bersa, eng ko'p kichik
// bo'limli bandning kichik bo'limlari alohida rejalarga bo'linadi (AI so'rovisiz).
// Qaytaradi: asosiy bandlar soni (min dan kam bo'lsa — bo'lib bo'lmadi).
function ensureMainChapters(outline, min = 3) {
  const chapters = (outline && outline.chapters) || [];
  for (let guard = 0; guard < 10; guard++) {
    const mains = chapters.filter(isMain);
    if (mains.length >= min) return mains.length;
    const need = min - mains.length;
    const src = mains.slice().sort((x, y) => (y.sections || []).length - (x.sections || []).length)[0];
    const secs = ((src && src.sections) || []).filter((t) => t && String(t.title || "").trim());
    if (!src || secs.length < 2) return mains.length;
    const parts = Math.min(secs.length, need + 1);
    const groups = [];
    let i = 0;
    for (let gi = 0; gi < parts; gi++) {
      const size = Math.floor(secs.length / parts) + (gi < secs.length % parts ? 1 : 0);
      groups.push(secs.slice(i, i + size));
      i += size;
    }
    const wt = Number(src.word_target) || 0;
    const made = groups.map((g, gi) => {
      const base = gi === 0 ? { ...src }
        : { ...src, formula_count: 0, formula_plans: [], chart_count: 0, chart_type: null, chart_plans: [], table_count: 0 };
      return {
        ...base,
        id: `${src.id || "ch"}_${gi + 1}`,
        title: gi === 0 ? src.title : String(g[0].title).trim(),
        sections: gi === 0 ? g : g.slice(1),
        word_target: wt ? Math.max(200, Math.round(wt / groups.length)) : base.word_target,
      };
    });
    chapters.splice(chapters.indexOf(src), 1, ...made);
  }
  return chapters.filter(isMain).length;
}

// AI ba'zan adabiyotni obyekt ko'rinishida beradi ("[object Object]" chiqmasin)
// Muallif obyekt bo'lib kelsa ({family, given} / {last, first} / {name}) — matnga aylantiradi
function personName(a) {
  if (a == null) return "";
  if (typeof a !== "object") return String(a).trim();
  if (typeof a.name === "string" && a.name.trim()) return a.name.trim();
  const last = a.family || a.last || a.lastName || a.surname || a.familiya || "";
  const first = a.given || a.first || a.firstName || a.ism || a.initials || "";
  return [last, first].filter(Boolean).join(", ").trim();
}

function textOf(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(", ");
  if (typeof v === "object") return personName(v) || Object.values(v).filter((x) => typeof x === "string" || typeof x === "number").join(" ");
  return String(v).trim();
}

function formatReference(r) {
  if (r == null) return "";
  if (typeof r === "string") {
    const t = r.trim();
    // AI ba'zan manbani JSON matn ko'rinishida qaytaradi
    if (/^\{[\s\S]*\}$/.test(t)) {
      try { const o = JSON.parse(t); if (o && typeof o === "object") return formatReference(o); } catch (_) {}
    }
    return t.replace(/\[object Object\]/g, "").replace(/\s{2,}/g, " ").trim();
  }
  if (typeof r !== "object") return String(r).trim();
  if (typeof r.text === "string" && r.text.trim()) return r.text.trim();
  if (typeof r.citation === "string" && r.citation.trim()) return r.citation.trim();
  const authors = textOf(r.authors || r.author || r.muallif || r.mualliflar);
  const year = textOf(r.year || r.yil || r.date);
  const title = textOf(r.title || r.nomi || r.name);
  const src = textOf(r.journal || r.publisher || r.source || r.nashriyot || r.container);
  const vol = r.volume ? textOf(r.volume) + (r.issue ? `(${textOf(r.issue)})` : "") : "";
  const pages = textOf(r.pages);
  const doi = textOf(r.doi);
  const link = doi ? (doi.startsWith("http") ? doi : `https://doi.org/${doi}`) : textOf(r.url);
  let out = "";
  if (authors) out += authors.replace(/\.?$/, ".") + " ";
  if (year) out += `(${year}). `;
  if (title) out += title.replace(/\.?$/, ".") + " ";
  if (src) out += [src, vol, pages].filter(Boolean).join(", ") + ". ";
  if (link) out += link;
  out = out.trim();
  if (out) return out;
  return textOf(Object.values(r)).trim();
}

// Bir xil manbani ikki marta yozmaslik (kichik-katta harf, tinish belgilari farqi hisobga olinmaydi)
function dedupeReferences(refs) {
  const seen = new Set();
  const out = [];
  for (const r of refs || []) {
    const t = String(r || "").trim();
    if (!t) continue;
    const k = t.toLowerCase().replace(/https?:\/\/\S+/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

module.exports = {
  flattenIntroConclusion, ensureMainChapters, formatReference, dedupeReferences,
  syncHeadingNumbers,
  planDrawingCount, allocateDrawings, ensureDrawings, ensureCitations, qualityPass,
  uzCyrToLat, cleanText, checkFormula, structuralDiagram, chartFromTable,
};
