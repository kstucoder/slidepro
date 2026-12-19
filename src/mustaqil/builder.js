// src/mustaqil/builder.js
// Mustaqil ish JSON spec → GOST formatli .docx
// Format: rasmlar asosida qayta ishlangan (2-sahifa: REJA, bob yo'q,
// har bo'lim yangi sahifadan, barcha matn qora)

const { orgLine, pickLabel } = require("../profile");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, ImageRun,
  Table, TableRow, TableCell, AlignmentType, PageBreak,
  Header, Footer, PageNumber, convertMillimetersToTwip,
  WidthType, BorderStyle, TableLayoutType, VerticalAlign,
  NumberFormat, SectionType, UnderlineType, TabStopType, Tab,
} = require("docx");
const { labelsFor } = require("./labels");
const { latexToMath } = require("./omml");
const { formatReference } = require("./finalize");

const mm = (n) => Math.round(n * 56.692);

const FONT = "Times New Roman";
const FONT_SIZE = 28;        // 14pt
const SMALL_SIZE = 24;       // 12pt (muqova uchun)
const LINE_SPACING = { line: 360, lineRule: "auto" };  // 1.5
const INDENT = mm(12.5);     // 1.25 sm
const BLACK = "000000";

// ─── inline LaTeX tozalash (sarlavha/izoh uchun — matn qaytaradi) ──
function cleanInlineLatex(text) {
  if (!text) return "";
  let t = String(text);
  t = t.replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\$\$([\s\S]*?)\$\$/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\$([^$]+?)\$/g, (_, m) => latexToUnicode(m));
  if (/\\[a-zA-Z]+|[_^]\{/.test(t)) t = latexToUnicode(t);
  // Qolgan X_n → X₁, X_word → Xword (sarlavha uchun yetarli)
  const subMap = {'0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉'};
  t = t.replace(/([A-Za-z])_([0-9])/g, (_, b, d) => b + (subMap[d] || d));
  t = t.replace(/([A-Za-z])_([a-zA-Z][a-zA-Z0-9]*)/g, '$1$2');
  return t;
}

// ─── paragraf uchun: TextRun[] qaytaradi, X_sub → haqiqiy Word subscript ──
function parseTextRuns(rawText) {
  if (!rawText) return [new TextRun({ text: "", font: FONT, size: FONT_SIZE, color: BLACK })];
  let t = String(rawText);

  // 1) LaTeX delimiter'lar → latexToUnicode
  t = t.replace(/\\\(([\s\S]*?)\\\)/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\$\$([\s\S]*?)\$\$/g, (_, m) => latexToUnicode(m));
  t = t.replace(/\$([^$]+?)\$/g, (_, m) => latexToUnicode(m));
  if (/\\[a-zA-Z]+/.test(t)) t = latexToUnicode(t);

  // 2) X_sub, X_{sub}, X^sup, X^{sup} → Word TextRun with subScript/superScript
  const runs = [];
  // Pattern: base harf + subscript yoki superscript
  const re = /([A-Za-z])(?:_\{([^}]{1,20})\}|_([a-zA-Z][a-zA-Z0-9]{0,15}|[0-9]{1,3})|\^\{([^}]{1,20})\}|\^([a-zA-Z0-9]{1,10}))/g;
  let last = 0, m;
  while ((m = re.exec(t)) !== null) {
    // Mos kelishidan oldingi oddiy matn
    if (m.index > last) {
      runs.push(new TextRun({ text: t.slice(last, m.index), font: FONT, size: FONT_SIZE, color: BLACK }));
    }
    // Asosiy harf
    runs.push(new TextRun({ text: m[1], font: FONT, size: FONT_SIZE, color: BLACK }));
    const sub = m[2] != null ? m[2] : m[3]; // _{ } yoki _x
    const sup = m[4] != null ? m[4] : m[5]; // ^{ } yoki ^x
    if (sub != null) {
      runs.push(new TextRun({ text: sub, font: FONT, size: FONT_SIZE, subScript: true, color: BLACK }));
    } else if (sup != null) {
      runs.push(new TextRun({ text: sup, font: FONT, size: FONT_SIZE, superScript: true, color: BLACK }));
    }
    last = m.index + m[0].length;
  }
  // Qolgan matn
  if (last < t.length) {
    runs.push(new TextRun({ text: t.slice(last), font: FONT, size: FONT_SIZE, color: BLACK }));
  }
  return runs.length > 0 ? runs : [new TextRun({ text: t, font: FONT, size: FONT_SIZE, color: BLACK })];
}

function latexToUnicode(s) {
  let t = String(s);
  t = t.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)");
  t = t.replace(/\\sqrt\{([^{}]+)\}/g, "√($1)");
  t = t.replace(/\\times/g,"×").replace(/\\cdot/g,"·").replace(/\\div/g,"÷");
  t = t.replace(/\\pm/g,"±").replace(/\\leq/g,"≤").replace(/\\geq/g,"≥")
       .replace(/\\neq/g,"≠").replace(/\\approx/g,"≈").replace(/\\infty/g,"∞");
  t = t.replace(/\\sum/g,"Σ").replace(/\\prod/g,"∏").replace(/\\int/g,"∫")
       .replace(/\\partial/g,"∂").replace(/\\nabla/g,"∇");
  const greek = { alpha:"α",beta:"β",gamma:"γ",delta:"δ",epsilon:"ε",theta:"θ",
    lambda:"λ",mu:"μ",pi:"π",rho:"ρ",sigma:"σ",tau:"τ",phi:"φ",omega:"ω",
    Delta:"Δ",Sigma:"Σ",Omega:"Ω",Pi:"Π",Gamma:"Γ",Theta:"Θ",Lambda:"Λ",Phi:"Φ" };
  Object.keys(greek).forEach((k) => { t = t.replace(new RegExp("\\\\"+k+"\\b","g"), greek[k]); });
  const sub = {"0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉","+":"₊","-":"₋","n":"ₙ","i":"ᵢ","a":"ₐ","x":"ₓ"};
  const sup = {"0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","+":"⁺","-":"⁻","n":"ⁿ","i":"ⁱ"};
  t = t.replace(/_\{([^{}]+)\}/g,(_,m)=>m.split("").map(c=>sub[c]||c).join(""));
  t = t.replace(/_([a-zA-Z0-9])/g,(_,c)=>sub[c]||("_"+c));
  t = t.replace(/\^\{([^{}]+)\}/g,(_,m)=>m.split("").map(c=>sup[c]||c).join(""));
  t = t.replace(/\^([a-zA-Z0-9])/g,(_,c)=>sup[c]||("^"+c));
  t = t.replace(/[{}]/g,"").replace(/\\([a-zA-Z]+)/g,"$1").replace(/\\/g,"");
  return t.replace(/\s+/g," ").trim();
}

// AI izohidagi eski raqamni olib tashlash: "3-rasm. X" → "X" (raqamni builder qo'yadi)
function cleanCaption(text) {
  return String(text || "")
    // AI ba'zan "N-jadval." yoki "1-jadval. N-jadval." deb yozadi — hammasi olib tashlanadi
    .replace(/^(?:\s*(?:(?:\d+|[Nn№#])\s*[-–]?\s*(?:rasm|jadval|chizma|grafik)|(?:rasm|jadval|рисунок|таблица|figure|table|fig\.)\s*(?:\d+|[Nn№#](?!\p{L})))\s*[.:–—-]?\s*)+/iu, "")
    .trim();
}

// "1-bob." kabi prefikslarni olib tashlash
function stripNumber(t) {
  return String(t || "").replace(/^\s*\d+(\.\d+)*\.?\s+/, "").trim();
}

// "1-bob.", "BOB:", "I BOB", "2-БОБ", "Глава 1.", "Chapter 1:" kabi prefikslarni olib tashlash
function stripBob(title) {
  return String(title || "")
    .replace(/^\s*(?:[\dIVXivx]+[\s.-]*)?(?:bob|боб|глава|chapter)(?!\p{L})(?:\s*[\dIVXivx]+(?!\p{L}))?\s*[.:–-]*\s*/iu, "")
    .trim();
}

// ─── paragraph helpers ─────────────────────────────────────
function run(text, opts = {}) {
  return new TextRun({ text: cleanInlineLatex(String(text)), font: FONT,
    size: opts.size || FONT_SIZE, bold: opts.bold || false,
    italics: opts.italic || false, color: BLACK, ...opts.extra });
}

function para(text, opts = {}) {
  // parseTextRuns ishlatiladi: X_sub → Word subscript, X^sup → superscript
  const runs = parseTextRuns(String(text || ""));
  // bold/italic opts qo'llash kerak bo'lsa — barcha runlarga qo'shamiz
  if (opts.bold || opts.italic) {
    runs.forEach(r => { if (opts.bold) r.bold = true; if (opts.italic) r.italics = true; });
  }
  return new Paragraph({
    children: runs,
    spacing: LINE_SPACING,
    alignment: opts.align || AlignmentType.JUSTIFIED,
    indent: opts.noIndent ? undefined : { firstLine: INDENT },
  });
}

function centeredPara(text, opts = {}) {
  return new Paragraph({
    children: [run(text, { ...opts })],
    spacing: opts.spacing || LINE_SPACING,
    alignment: AlignmentType.CENTER,
    indent: undefined,
  });
}

function emptyLine(lines = 1) {
  const arr = [];
  for (let i = 0; i < lines; i++) {
    arr.push(new Paragraph({ children: [new TextRun("")], spacing: { line: 240 } }));
  }
  return arr;
}

function pageBreakPara() {
  return new Paragraph({ children: [new PageBreak()], spacing: { line: 240 } });
}

function heading1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    children: [new TextRun({ text: stripBob(text).toUpperCase(), font: FONT, size: FONT_SIZE, bold: true, color: BLACK })],
    spacing: { ...LINE_SPACING, before: mm(4), after: mm(2) },
    alignment: AlignmentType.CENTER,
    indent: undefined,
  });
}

function heading2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    children: [new TextRun({ text: stripBob(text), font: FONT, size: FONT_SIZE, bold: true, color: BLACK })],
    spacing: { ...LINE_SPACING, before: mm(3), after: mm(2) },
    alignment: AlignmentType.LEFT,
    indent: { firstLine: INDENT },
  });
}

function captionPara(text, keepNext = false) {
  return new Paragraph({
    keepNext,
    children: [new TextRun({ text, font: FONT, size: SMALL_SIZE, italics: true, color: BLACK })],
    spacing: { line: 240, before: mm(1), after: mm(2) },
    alignment: AlignmentType.CENTER,
    indent: undefined,
  });
}

// ─── rasm bloki ────────────────────────────────────────────
function imageBlock(media, caption) {
  const buf = media.buf || media;
  const w = media.width || 440;
  const h = media.height || 200;
  const nodes = [];
  nodes.push(new Paragraph({
    children: [new ImageRun({ data: buf, transformation: { width: w, height: h }, type: "png" })],
    spacing: { before: mm(3), after: mm(1) },
    keepNext: !!caption,   // rasm va uning nomi bir betda qolsin
    alignment: AlignmentType.CENTER,
    indent: undefined,
  }));
  if (caption) nodes.push(captionPara(caption));
  return nodes;
}

// ─── formula bloki (Word'ning o'z tenglamasi, OMML) ─────────
// GOST: formula markazda, raqami o'ng chetda qavs ichida: (3)
const TEXT_WIDTH = mm(210 - 30 - 15);
function formulaBlock(item, L) {
  let res;
  try {
    res = latexToMath(item.latex || item.display_text || "");
  } catch (e) {
    return null; // tuzilma xatosi — chaqiruvchi zaxira yo'lga o'tadi
  }
  if (res.warnings.length) console.warn(`[mustaqil] formula #${item.number}: ${res.warnings.join("; ")}`);
  const nodes = [];
  res.maths.forEach((m, i) => {
    const last = i === res.maths.length - 1;
    const children = [new TextRun({ children: [new Tab()] }), m];
    if (last && item.number) {
      children.push(new TextRun({ children: [new Tab(), `(${item.number})`], font: FONT, size: FONT_SIZE, color: BLACK }));
    }
    nodes.push(new Paragraph({
      children,
      tabStops: [
        { type: TabStopType.CENTER, position: Math.round(TEXT_WIDTH / 2) },
        { type: TabStopType.RIGHT, position: TEXT_WIDTH },
      ],
      spacing: { ...LINE_SPACING, before: i === 0 ? mm(2) : 0, after: last ? mm(2) : 0 },
      indent: undefined,
    }));
  });
  return nodes;
}

// ─── jadval bloki ──────────────────────────────────────────
function tableBlock(data, caption) {
  const headers = Array.isArray(data.headers) ? data.headers : [];
  const rows = Array.isArray(data.rows) ? data.rows : [];
  // Jadval bo'sh bo'lsa — umuman chiqarmaymiz
  if (headers.length === 0 && rows.length === 0) return [];
  const nodes = [];
  if (caption) nodes.push(captionPara(caption, true));   // jadval nomi jadval bilan bir betda
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map((h) => new TableCell({
      children: [new Paragraph({
        children: [new TextRun({ text: h, font: FONT, size: FONT_SIZE, bold: true, color: BLACK })],
        alignment: AlignmentType.CENTER, spacing: { line: 240 }, indent: undefined,
      })],
      shading: { fill: "EAF2F6" }, verticalAlign: VerticalAlign.CENTER,
      margins: { top: mm(1.5), bottom: mm(1.5), left: mm(2), right: mm(2) },
    })),
  });
  const dataRows = rows.filter(row => Array.isArray(row)).map((row) => new TableRow({
    children: row.map((cell) => new TableCell({
      children: [new Paragraph({
        children: [new TextRun({ text: cell == null ? "" : String(cell), font: FONT, size: FONT_SIZE, color: BLACK })],
        spacing: { line: 240 }, indent: undefined,
      })],
      margins: { top: mm(1.5), bottom: mm(1.5), left: mm(2), right: mm(2) },
    })),
  }));
  nodes.push(new Table({
    rows: [headerRow, ...dataRows],
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top:     { style: BorderStyle.SINGLE, size: 6, color: "999999" },
      bottom:  { style: BorderStyle.SINGLE, size: 6, color: "999999" },
      left:    { style: BorderStyle.SINGLE, size: 6, color: "999999" },
      right:   { style: BorderStyle.SINGLE, size: 6, color: "999999" },
      insideH: { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC" },
      insideV: { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC" },
    },
  }));
  return nodes;
}

// ─── MUQOVA SAHIFASI ────────────────────────────────────────
// A4 kontent maydoni: 257mm balandlik
// Bloklar: Vazirlik(top) → Org chiziqlar → [bo'shliq] →
//          MUSTAQIL ISH(markazga) → Mavzu 18pt → Talaba(o'ng) → [bo'shliq] → Shahar chiziq(pastda)
function buildCoverPage(meta, L = labelsFor(meta && meta.language)) {
  const year  = String(new Date().getFullYear());
  const UL28  = "_____________________________";   // 29 belgi ≈ 65mm (org chiziqlari uchun)
  const UL22  = "_____________________";            // 22 belgi ≈ 50mm (shahar uchun)
  const SZ14  = FONT_SIZE;                          // 14pt
  const SZ18  = 36;                                 // 18pt = 36 half-point

  // Qator yordamchi: font, o'lcham, qalinlik, rang
  const r = (text, bold = false, size = SZ14) =>
    new TextRun({ text, font: FONT, size, bold, color: BLACK });

  // Markazlangan paragraf
  const cp = (children, spacingOpts = {}) => new Paragraph({
    children,
    alignment: AlignmentType.CENTER,
    indent: undefined,
    spacing: { line: 280, ...spacingOpts },
  });

  // O'ng tomonlama paragraf
  const rp = (children) => new Paragraph({
    children,
    alignment: AlignmentType.RIGHT,
    indent: undefined,
    spacing: { line: 320 },
  });

  // Kiritilgan bo'lsa: "QARSHI DAVLAT TEXNIKA UNIVERSITETI" (qalin, markazda);
  // aks holda avvalgidek chiziq + label: "_____________ UNIVERSITETI"
  const ulLine = (label, key) => {
    const v = orgLine(meta[key], key, pickLabel(meta[key], label, { uz: labelsFor("o'zbek")[key], ru: labelsFor("rus")[key] }));
    if (v) return cp([r(v, true, SZ14)]);
    return cp([r(UL28 + "  "), r(label, true, SZ14)]);
  };
  const city = String(meta.city || "").trim();

  return [
    // ── 1. VAZIRLIK (yuqorida, 14pt qalin) ──────────────────
    cp([r(L.ministry[0], true)],
      { before: mm(8) }),
    cp([r(L.ministry[1], true)], { after: mm(10) }),

    // ── 2. TASHKILOT CHIZIQLARI ──────────────────────────────
    ulLine(L.university, "university"),
    ulLine(L.faculty, "faculty"),
    ulLine(L.department, "department"),

    // ── 3. MUSTAQIL ISH — sahifa markazida (before = katta) ──
    // Yuqori blok ≈ 55mm → MUSTAQIL ISH ≈ 120mm dan boshlaydi (markazga yaqin)
    cp([r(L.workType, true, 36)], { before: mm(44), after: mm(14) }),

    // ── 4. MAVZU — 18pt ──────────────────────────────────────
    cp([r(L.topic, false, SZ18)], { before: mm(0) }),
    cp([r('"' + (meta.title || "") + '"', true, SZ18)],
      { before: mm(4), after: mm(18) }),

    // ── 5. TALABA MA'LUMOTLARI (o'ng tomondan) ───────────────
    rp([r(L.doneBy), r(meta.student_name || "____________________", true)]),
    rp([r(L.group), r(meta.student_group || "____________________", true)]),
    rp([r(L.checkedBy), r("  " + (meta.supervisor || "____________________"), true)]),

    // ── 6. SHAHAR + YIL — sahifa pastida ─────────────────────
    // before = katta qiymat → yil sahifa pastiga siqadi
    // pageBreakPara yo'q — section2 NEXT_PAGE o'zi sahifa almashtiradi
    cp([r((city || UL22) + " — " + year)], { before: mm(70) }),
  ];
}

// Rejadagi adabiyotlar bandi: "FOYDALANILGAN ADABIYOTLAR RO'YXATI" → "Foydalanilgan adabiyotlar ro'yxati"
function refsTitle(L) {
  const t = String((L && L.references) || "Foydalanilgan adabiyotlar");
  if (t !== t.toUpperCase()) return t;
  const low = t.toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
}

// ─── REJA SAHIFASI ──────────────────────────────────────────
// 2-sahifa: "Mavzu: ..." + "REJA" + raqamlangan bo'limlar ro'yxati
function buildReja(chapters, meta, L = labelsFor(meta && meta.language)) {
  const nodes = [];
  // Mavzu takrorlanadi
  nodes.push(new Paragraph({
    children: [new TextRun({ text: `${L.topic} ${meta.title || ""}`, font: FONT, size: FONT_SIZE, bold: true, color: BLACK })],
    alignment: AlignmentType.CENTER, spacing: { line: 280, after: mm(4) }, indent: undefined,
  }));
  // REJA sarlavhasi
  nodes.push(new Paragraph({
    children: [new TextRun({ text: L.plan, font: FONT, size: FONT_SIZE, bold: true, color: BLACK })],
    alignment: AlignmentType.CENTER, spacing: { line: 280, after: mm(4) }, indent: undefined,
  }));

  // Bo'limlar ro'yxati: Kirish (raqamsiz) → 1., 2., 3. ... (faqat rejalar raqamlanadi)
  // → Xulosa (raqamsiz) → Foydalanilgan adabiyotlar (raqamsiz)
  const list = [];
  let mainNum = 0;
  chapters.forEach((ch) => {
    const title = stripBob(ch.title || "");
    if (ch.id === "intro") list.push({ num: "", text: title || L.intro, level: 1 });
    else if (ch.id === "conclusion") list.push({ num: "", text: title || L.conclusion, level: 1 });
    else list.push({ num: String(++mainNum), text: title, level: 1 });
  });
  list.push({ num: "", text: refsTitle(L), level: 1 });

  list.forEach((item) => {
    nodes.push(new Paragraph({
      children: [new TextRun({
        text: item.num ? `${item.num}. ${item.text}` : item.text,
        font: FONT, size: FONT_SIZE, color: BLACK,
        bold: item.level === 1,
      })],
      // Rejada qatorlar orasi kengroq: 1,5 interval + har banddan keyin 6 mm
      spacing: { line: 360, after: mm(6) },
      indent: item.level === 2 ? { left: mm(10) } : undefined,
    }));
  });

  nodes.push(pageBreakPara());
  return nodes;
}

// ─── BOB KONTENTI ──────────────────────────────────────────
function buildChapterContent(chapter, pngCache, isFirst, L = labelsFor()) {
  const nodes = [];
  // Har bir bo'lim (kirish, xulosa, asosiy) yangi sahifadan boshlanadi
  // isFirst = true bo'lsa — REJA'dan keyin birinchi bo'lim, pageBreak allaqachon bor
  if (!isFirst) nodes.push(pageBreakPara());

  // Sarlavha
  const bare = stripBob(chapter.title || "");
  // Asosiy rejalar matnda ham raqamli: "1. NOMI"; Kirish/Xulosa raqamsiz
  const title = chapter._mainNo ? `${chapter._mainNo}. ${stripNumber(bare)}` : bare;
  // Kirish, rejalar va Xulosa — hammasi 1-darajali sarlavha
  nodes.push(heading1(title));

  (chapter.content || []).forEach((item) => {
    if (!item || !item.type) return;
    switch (item.type) {
      case "paragraph":
        if (item.text != null && String(item.text).trim()) nodes.push(para(String(item.text).trim()));
        break;
      case "heading":
        nodes.push(item.level === 2 ? heading2(item.text || "") : heading1(item.text || ""));
        break;
      case "formula": {
        const omml = formulaBlock(item, L);
        if (omml) {
          nodes.push(...omml);
          break;
        }
        const media = pngCache && pngCache.get("f_" + item.number);
        if (media) {
          nodes.push(...imageBlock(media,
            `(${L.formula(item.number || "")}. ${item.caption || item.display_text || ""})`));
        } else {
          nodes.push(new Paragraph({
            children: [new TextRun({ text: item.display_text || item.latex || "", font: FONT, size: FONT_SIZE, italics: true, color: BLACK })],
            spacing: { ...LINE_SPACING, before: mm(3), after: mm(3) },
            alignment: AlignmentType.CENTER, indent: undefined,
          }));
          if (item.caption) nodes.push(captionPara(`(${L.formula(item.number || "")}. ${item.caption})`));
        }
        break;
      }
      case "chart":
      case "diagram": {
        const key = (item.type === "chart" ? "c_" : "d_") + item.number;
        const media = pngCache && pngCache.get(key);
        const capText = L.figure(item.number || "", cleanCaption(item.title || item.caption || ""));
        if (media) {
          nodes.push(...imageBlock(media, capText));
        } else if (item.type === "chart") {
          // Render qilinmagan bo'lsa — ma'lumotni matn ko'rinishida ko'rsatamiz,
          // hech bo'lmaganda grafik ma'lumoti hujjatda yo'qolmaydi
          console.warn(`[mustaqil] chart #${item.number} render qilinmagan — matn ko'rinishida chiqariladi`);
          const labels = Array.isArray(item.labels) ? item.labels : [];
          const values = Array.isArray(item.values) ? item.values : [];
          const dataStr = labels.map((l, i) => `${l}: ${values[i] != null ? values[i] : "?"}`).join("; ");
          nodes.push(captionPara(capText));
          nodes.push(new Paragraph({
            children: [new TextRun({ text: `[${L.chartText}: ${dataStr}]`, font: FONT, size: FONT_SIZE, italics: true, color: BLACK })],
            spacing: { ...LINE_SPACING, before: mm(2), after: mm(2) },
            alignment: AlignmentType.CENTER, indent: undefined,
          }));
        }
        break;
      }
      case "table":
        nodes.push(...tableBlock(item, L.table(item.number || "", cleanCaption(item.title || item.caption || ""))));
        break;
    }
  });
  return nodes;
}

// ─── ADABIYOTLAR RO'YXATI ──────────────────────────────────
function buildReferences(refs = [], L = labelsFor()) {
  const nodes = [
    pageBreakPara(),
    heading1(L.references),
    ...emptyLine(1),
  ];
  refs.forEach((ref, i) => {
    nodes.push(new Paragraph({
      children: [
        new TextRun({ text: `${i + 1}. `, font: FONT, size: FONT_SIZE, bold: true, color: BLACK }),
        new TextRun({ text: cleanInlineLatex(formatReference(ref).replace(/^\s*\[?\d+[\].)]\s*/, "")), font: FONT, size: FONT_SIZE, color: BLACK }),
      ],
      alignment: AlignmentType.JUSTIFIED,
      spacing: { ...LINE_SPACING, before: mm(1) },
      indent: { left: mm(10), hanging: mm(10) },
    }));
  });
  return nodes;
}

// ─── ASOSIY BUILDER ────────────────────────────────────────
async function buildDocument(fullSpec, pngCache) {
  const { meta, chapters = [], references = [] } = fullSpec;

  // Joriy yilni majburiy o'rnatish (LLM eski yil yozishi mumkin)
  if (meta) meta.year = String(new Date().getFullYear());

  const L = labelsFor(meta && meta.language);
  // Titulsiz hujjat (admin/bepul foydalanuvchi): muqova beti umuman yaratilmaydi
  const noCover = !!(meta && meta.noCover);
  const coverNodes = noCover ? [] : buildCoverPage(meta, L);
  const rejaNodes  = buildReja(chapters, meta, L);

  const contentNodes = [];
  let mainNo = 0;
  chapters.forEach((ch, i) => {
    if (ch.id !== "intro" && ch.id !== "conclusion") ch._mainNo = ++mainNo;
    // Birinchi bo'lim REJA'dan keyin keladi — pageBreak allaqachon REJA oxirida bor
    const chNodes = buildChapterContent(ch, pngCache, i === 0, L);
    contentNodes.push(...chNodes);
  });

  const refNodes = buildReferences(references, L);

  const footerPara = new Paragraph({
    children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 24, color: BLACK })],
    alignment: AlignmentType.CENTER, indent: undefined,
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run:       { font: FONT, size: FONT_SIZE, color: BLACK },
          paragraph: { spacing: LINE_SPACING },
        },
      },
    },
    sections: [
      // 1-sahifa: Muqova — raqamsiz (titulsiz hujjatda bu bo'lim yo'q)
      ...(noCover ? [] : [{
        properties: {
          page: {
            margin: { left: mm(30), right: mm(15), top: mm(20), bottom: mm(20) },
          },
        },
        footers: { default: new Footer({ children: [] }) },
        children: coverNodes,
      }]),
      // REJA + kontent — raqamlash muqovadan keyin 2-dan, muqovasiz hujjatda 1-dan
      {
        properties: {
          ...(noCover ? {} : { type: SectionType.NEXT_PAGE }),
          page: {
            margin: { left: mm(30), right: mm(15), top: mm(20), bottom: mm(20) },
            pageNumbers: { start: noCover ? 1 : 2, formatType: NumberFormat.DECIMAL },
          },
        },
        footers: { default: new Footer({ children: [footerPara] }) },
        children: [...rejaNodes, ...contentNodes, ...refNodes],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

module.exports = { buildDocument, buildCoverPage, buildReja, buildReferences, formulaBlock, cleanCaption, stripBob };
