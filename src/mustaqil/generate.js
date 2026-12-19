// src/mustaqil/generate.js
// 3-pass strategiyasi:
//   Pass 1: outline (tuzilma + formula/grafik rejalashtirish)
//   Pass 2: parallel chapter generation (outline ban-list bilan)
//   Pass 3: qisqa boblarni parallel kengaytirish (haqiqiy ban-list bilan)
//   Media: formula + grafik render
//   Build: docx

const fs   = require("fs");
const path = require("path");
const {
  outlineSystemPrompt, outlineUserPrompt, parseOutline,
  chapterSystemPrompt, chapterUserPrompt, parseChapter, wordsForPages,
  collectUsedFormulasAndCharts,
  normalizeFormula, formulaSignature,
  normalizeChartPurpose,
  paragraphSimilarity,
  detectForbiddenIntroConclusion,
} = require("./prompt");
const { renderFormula } = require("./formula");
const { renderChart }   = require("./chart");
const { renderDiagram } = require("./blocksxema");
const { buildDocument, stripBob } = require("./builder");
const { parseLatex }    = require("./omml");
const { labelsFor }     = require("./labels");
const { allocateDrawings, ensureDrawings, ensureCitations, qualityPass, syncHeadingNumbers, flattenIntroConclusion, ensureMainChapters, formatReference, dedupeReferences } = require("./finalize");
const { estimatePages, countPagesWithLibreOffice, fitToPages, findSoffice, WORDS_PER_FULL_PAGE } = require("./pagefit");
const langCheck = require("../lang-check");

// ── LLM chaqiruv (anthropic → openai failover) ─────────────
async function callLLM({ system, user, llm, maxTokens = 6000 }) {
  const { provider, anthropicKey, anthropicModel, openaiKey, openaiModel } = llm;
  const order = provider === "openai" ? ["openai"]
    : provider === "anthropic" ? ["anthropic"] : ["anthropic","openai"];
  const avail = order.filter(p=>(p==="anthropic"&&anthropicKey)||(p==="openai"&&openaiKey));
  if (!avail.length) throw new Error("LLM kalit topilmadi.");
  const errs = [];
  for (const name of avail) {
    try {
      if (name === "anthropic") {
        const r = await fetch("https://api.anthropic.com/v1/messages",{
          method:"POST",
          headers:{"content-type":"application/json","x-api-key":anthropicKey,"anthropic-version":"2023-06-01"},
          body: JSON.stringify({ model:anthropicModel||"claude-sonnet-4-6", max_tokens:maxTokens,
            system, messages:[{role:"user",content:user}] }),
        });
        if(!r.ok) throw new Error("Anthropic "+r.status+": "+(await r.text()).slice(0,200));
        const d = await r.json();
        return (d.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("").trim();
      } else {
        const r = await fetch("https://api.openai.com/v1/chat/completions",{
          method:"POST",
          headers:{"content-type":"application/json","authorization":"Bearer "+openaiKey},
          body: JSON.stringify({ model:openaiModel||"gpt-5-nano", max_completion_tokens:maxTokens,
            temperature:0.7, response_format:{type:"json_object"},
            messages:[{role:"system",content:system},{role:"user",content:user}] }),
        });
        if(!r.ok) throw new Error("OpenAI "+r.status+": "+(await r.text()).slice(0,200));
        const d = await r.json();
        return (d.choices?.[0]?.message?.content||"").trim();
      }
    } catch(e) { errs.push(name+": "+e.message); }
  }
  throw new Error(errs.join(" | "));
}

// So'zlarni sanash
function countWords(content) {
  return (content||[])
    .filter(b=>b.type==="paragraph")
    .reduce((s,b)=>s+(String(b.text||"").split(/\s+/).filter(Boolean).length),0);
}

// Outline'dan KONSEPT darajasida ban-list qurish
// formula_plans: [{latex, concept}] — notation emas, MA'NO darajasida ban
// chart_plans:   [{title, variable}] — sarlavha emas, MA'LUMOT darajasida ban
function buildBanLists(outline, chapterIdx) {
  const formulas = [], charts = [];
  outline.chapters.forEach((c, j) => {
    if (j === chapterIdx) return;
    // Formula ban: "latex — concept" formatida → LLM notationni o'zgartirib aldolmaydi
    if (Array.isArray(c.formula_plans)) {
      c.formula_plans.forEach(f => {
        const latex   = typeof f === "string" ? f : (f.latex || "");
        const concept = typeof f === "object" && f.concept ? ` (${f.concept})` : "";
        if (latex) formulas.push(latex + concept);
      });
    } else if (Array.isArray(c.formula_latex)) {
      c.formula_latex.forEach(f => f && formulas.push(f));
    }
    // Chart ban: "title — variable" formatida → sarlavha o'zgartirib aldolmaydi
    if (Array.isArray(c.chart_plans)) {
      c.chart_plans.forEach(g => {
        const title    = typeof g === "string" ? g : (g.title || "");
        const variable = typeof g === "object" && g.variable ? ` [ma'lumot: ${g.variable}]` : "";
        if (title) charts.push(title + variable);
      });
    } else if (Array.isArray(c.chart_titles)) {
      c.chart_titles.forEach(t => t && charts.push(t));
    }
  });
  return {
    usedFormulas: [...new Set(formulas)],
    usedCharts:   [...new Set(charts)],
  };
}

// Formulalar va grafiklarni QAYTA RAQAMLASH:
// LLM har bob uchun mustaqil ravishda number:1, number:2 qaytaradi —
// natijada bir xil kesh kaliti ("c_1") bir nechta turli rasmga ishora qiladi.
// Bu funksiya butun hujjat bo'ylab unikal raqamlar beradi: 1, 2, 3, ...
function renumberMedia(chapters) {
  // GOST: grafik va blok-sxemalar bitta "rasm" raqamlashida
  let fNum = 0, figNum = 0, tNum = 0;
  chapters.forEach(ch => {
    (ch.content || []).forEach(item => {
      if (item.type === "formula") item.number = ++fNum;
      else if (item.type === "chart" || item.type === "diagram") item.number = ++figNum;
      else if (item.type === "table") item.number = ++tNum;
    });
  });
  syncMediaRefs(chapters);
}

// Rasm/jadval yonidagi paragrafda AI yozgan raqam ("1-rasmda", "Рисунок 1", "Table 1")
// haqiqiy raqamga moslanadi. Paragrafda shu turdagi bitta raqam bo'lsagina o'zgartiriladi.
const REF_PATTERNS = {
  fig: [/(\d+)(\s*[-–]\s*rasm)/gi, /(рис(?:унок|унке|унка|унку|\.)?\s*)(\d+)/gi, /((?:figure|fig\.)\s*)(\d+)/gi],
  tab: [/(\d+)(\s*[-–]\s*jadval)/gi, /(таблиц[аеуыи]?\s*)(\d+)/gi, /(table\s*)(\d+)/gi],
};
function fixRefNumber(text, kind, num) {
  let out = text;
  REF_PATTERNS[kind].forEach((re, k) => {
    const found = new Set();
    String(out).replace(re, (m, a, b) => { found.add(k === 0 ? a : b); return m; });
    if (found.size !== 1) return;
    out = out.replace(re, (m, a, b) => (k === 0 ? `${num}${b}` : `${a}${num}`));
  });
  return out;
}
function syncMediaRefs(chapters) {
  chapters.forEach(ch => {
    const c = ch.content || [];
    c.forEach((item, i) => {
      const kind = item.type === "table" ? "tab" : (item.type === "chart" || item.type === "diagram") ? "fig" : null;
      if (!kind || !item.number) return;
      [c[i - 1], c[i + 1]].forEach(p => {
        if (p && p.type === "paragraph" && p.text) p.text = fixRefNumber(p.text, kind, item.number);
      });
    });
  });
}

// Bobdagi tilni tekshiriladigan matnlar (paragraf va sarlavhalar)
function chapterTexts(ch) {
  return [ch.title].concat((ch.content || [])
    .filter(c => c.type === "paragraph" || c.type === "heading")
    .map(c => c.text)).filter(Boolean);
}
function outlineTexts(outline) {
  const out = [];
  (outline.chapters || []).forEach(c => {
    if (c.id !== "intro" && c.id !== "conclusion") out.push(c.title);
    (c.sections || []).forEach(x => out.push(x && x.title));
  });
  return out.filter(Boolean);
}

// Formula va jadvallar soni hajmga mos: kichik ishda ko'p formula/jadval sahifalarni egallaydi
function capMedia(outline, pages) {
  const mains = (outline.chapters || []).filter(c => c.id !== "intro" && c.id !== "conclusion");
  const fMax = pages <= 12 ? 1 : pages <= 20 ? 2 : 3;
  const tTotal = pages <= 12 ? 1 : pages <= 20 ? 2 : mains.length;
  let tables = 0;
  mains.forEach(c => {
    const plans = Array.isArray(c.formula_plans) ? c.formula_plans : null;
    if (plans && plans.length > fMax) c.formula_plans = plans.slice(0, fMax);
    if (Array.isArray(c.formula_latex) && c.formula_latex.length > fMax) c.formula_latex = c.formula_latex.slice(0, fMax);
    c.formula_count = Math.min(Number(c.formula_count) || 0, fMax);
    const t = Math.min(Number(c.table_count) || 0, 1, Math.max(0, tTotal - tables));
    c.table_count = t; tables += t;
  });
}

// Boblar so'z maqsadlari yig'indisi umumiy hajmga teng bo'lsin (AI ko'pincha oshirib yuboradi)
function scaleWordTargets(outline, total) {
  const ch = outline.chapters || [];
  const sum = ch.reduce((s, c) => s + (Number(c.word_target) || 0), 0);
  if (!sum) {
    ch.forEach(c => { c.word_target = Math.round(total / Math.max(1, ch.length)); });
  } else if (Math.abs(sum - total) / total > 0.1) {
    const k = total / sum;
    ch.forEach(c => { c.word_target = Math.max(80, Math.round((Number(c.word_target) || total / ch.length) * k)); });
  }
  ch.forEach(c => (c.sections || []).forEach(sx => {
    if (sx && sx.word_target) sx.word_target = Math.max(60, Math.round(sx.word_target * (c.word_target / Math.max(1, (c.sections || []).reduce((a, y) => a + (Number(y && y.word_target) || 0), 0) || c.word_target))));
  }));
}

// Media pre-render (formula + grafik parallel)
async function prerenderMedia(chapters, language) {
  const L = labelsFor(language);
  const yesNo = { uz: { yes: "Ha", no: "Yo'q" }, ru: { yes: "Да", no: "Нет" }, en: { yes: "Yes", no: "No" } }[L === labelsFor("ru") ? "ru" : L === labelsFor("en") ? "en" : "uz"];
  const tasks = [];
  chapters.forEach((ch, chIdx) => {
    (ch.content || []).forEach(item => {
      // KESH KALITI: faqat raqam (renumberMedia butun hujjat bo'ylab
      // unikal raqam bergan — chIdx ga hojat yo'q).
      // MUHIM: builder.js ham "f_<number>" / "c_<number>" qidiradi —
      // kalitlar MOS bo'lishi shart, aks holda rasm hujjatga chiqmaydi.
      if (item.type === "formula") {
        // Formula Word tenglamasi (OMML) bo'lib chiqadi; rasm faqat zaxira uchun
        let ommlOk = true;
        try { parseLatex(item.latex || item.display_text || ""); } catch (_) { ommlOk = false; }
        if (!ommlOk) {
          const key = `f_${item.number}`;
          item._mediaKey = key;
          tasks.push({ key, fn: () => renderFormula(item.latex || item.display_text || "") });
        }
      }
      if (item.type === "diagram") {
        const key = `d_${item.number}`;
        item._mediaKey = key;
        tasks.push({ key, fn: () => renderDiagram(item, yesNo) });
      }
      if (item.type === "chart") {
        const key = `c_${item.number}`;
        item._mediaKey = key;
        tasks.push({ key, fn: () => renderChart(item) });
      }
    });
  });
  if (!tasks.length) return new Map();
  const res = await Promise.allSettled(tasks.map(t => t.fn()));
  const cache = new Map();
  tasks.forEach((t, i) => { if (res[i].status === "fulfilled" && res[i].value) cache.set(t.key, res[i].value); });
  console.log("[mustaqil] render:", cache.size + "/" + tasks.length);
  return cache;
}

// Qo'shimcha paragraf qo'yiladigan joy: ko'rsatilgan kichik bo'lim oxiri
// (keyingi sarlavhadan oldin), topilmasa — bob oxiri
function sectionEnd(content, section) {
  const norm = (t) => String(t || "").toLowerCase().replace(/^\s*\d+(\.\d+)*\.?\s*/, "").replace(/[^a-z0-9а-яёўқғҳ']+/gi, " ").trim();
  const want = norm(section);
  if (want) {
    const h = content.findIndex(c => c.type === "heading" && norm(c.text) === want);
    if (h >= 0) {
      const next = content.findIndex((c, i) => i > h && c.type === "heading");
      return next >= 0 ? next : content.length;
    }
  }
  return content.length;
}

// ── Bitta umumiy kengaytirish so'rovi (faqat hujjat qisqa chiqqanda) ──
async function expandOnce({ chapters, outline, topic, lang, refs, needWords, llm }) {
  const mains = chapters.filter(ch => ch.id !== "intro" && ch.id !== "conclusion");
  if (!mains.length || needWords <= 0) return 0;
  const per = Math.ceil(needWords / mains.length);
  const outlineText = mains.map(ch => {
    const heads = (ch.content||[]).filter(c=>c.type==="heading").map(h=>h.text).join("; ");
    return `- id="${ch.id}" "${ch.title}"${heads ? " (bo'limlar: "+heads+")" : ""}`;
  }).join("\n");
  console.log("[mustaqil] qisqa — bitta qo'shimcha so'rov:", needWords, "so'z");
  let text;
  try {
    text = await callLLM({
      system: "Sen akademik mustaqil ish yozuvchisi mutaxassissan. FAQAT JSON qaytarasan.",
      user: `${langCheck.rule(lang, outline.meta?.title || topic) ? langCheck.rule(lang, outline.meta?.title || topic) + "\n\n" : ""}"${outline.meta?.title || topic}" mustaqil ishi hajmi yetmayapti. Quyidagi bo'limlarning har biriga taxminan ${per} so'zdan YANGI paragraflar yoz (har paragraf 100-140 so'z).
Til: ${lang}. Akademik, rasmiy uslub. Mavjud fikrlarni takrorlama — yangi misollar, raqamlar, tahlil.
Xalqaro atamalar (Cloud, IoT, SCADA va h.k.) tarjima qilinmasin.
${refs.length ? "Manbaga tayangan jumlada ro'yxat raqami bilan havola qo'y: [n] (1–" + refs.length + ")." : ""}
Bo'limlar:
${outlineText}
Har bir qo'shimchani mos kichik bo'lim oxiriga qo'yish uchun "section" ga o'sha bo'lim sarlavhasini aynan yoz (bo'lim bo'lmasa bo'sh qoldir).
FAQAT JSON: {"additions":[{"chapter_id":"<id>","section":"<kichik bo'lim sarlavhasi>","paragraphs":["...","..."]}]}`,
      llm, maxTokens: Math.min(8000, Math.max(2000, Math.round(needWords * 2.6))),
    });
  } catch (e) {
    console.warn("[mustaqil] kengaytirish xato:", e.message);
    return 0;
  }
  let added = 0;
  try {
    const data = parseChapter(text);
    (Array.isArray(data.additions) ? data.additions : []).forEach(a => {
      const ch = mains.find(c => c.id === a.chapter_id) || null;
      if (!ch) return;
      const paras = (Array.isArray(a.paragraphs) ? a.paragraphs : [])
        .map(t => String(t || "").trim()).filter(Boolean)
        .map(t => ({ type: "paragraph", text: t }));
      if (!paras.length) return;
      ch.content.splice(sectionEnd(ch.content, a.section), 0, ...paras);
      added += paras.length;
    });
  } catch (e) { console.warn("[mustaqil] kengaytirish JSON xato:", e.message); }
  return added;
}

// ── ASOSIY GENERATSIYA ─────────────────────────────────────
async function generateMustaqilIsh({ topic, pages, language, studentName, studentGroup, org, supervisor, titleInfo, noTitle = false, sourceContent, llm, outFile, onProgress }) {
  // Jarayon ko'rsatkichi: xato bo'lsa ham generatsiyani to'xtatmaydi
  const progress = (pct, phase) => { try { if (onProgress) Promise.resolve(onProgress(pct, phase)).catch(() => {}); } catch (_) {} };
  console.log("[mustaqil] boshlandi:", topic, pages+"bet");
  const lang    = language || "o'zbek";
  const noCover = !!noTitle;   // admin/bepul foydalanuvchi: muqova (titul) beti yo'q
  const totalWt = wordsForPages(pages, { noCover });

  // ── PASS 1: OUTLINE ───────────────────────────────────────
  console.log("[mustaqil] 1-pass: outline...");
  progress(5, "Reja tuzilmoqda...");
  let outline = parseOutline(await callLLM({
    system: outlineSystemPrompt(),
    user:   outlineUserPrompt({ topic, pages, language:lang, studentName, studentGroup, org, supervisor, sourceContent, noCover }),
    llm, maxTokens: 6000, // S2-T4: outline keng budget (JSON uzilishi oldini oladi)
  }));
  if (outline.meta) outline.meta.year = String(new Date().getFullYear());
  outline.total_words_target = outline.total_words_target || totalWt;

  // Tuzilma tekshiruvi — soxta qo'shish yo'q, zarur bo'lsa qayta so'rash
  const hasIntro = outline.chapters.some(c=>c.id==="intro");
  const hasConc  = outline.chapters.some(c=>c.id==="conclusion");
  if (!hasIntro || !hasConc) {
    console.log("[mustaqil] tuzilma noto'g'ri (intro/xulosa yo'q), qayta so'ralmoqda...");
    const retry = parseOutline(await callLLM({
      system: outlineSystemPrompt(),
      user:   outlineUserPrompt({ topic, pages, language:lang, studentName, studentGroup, org, supervisor, sourceContent, noCover }),
      llm, maxTokens: 6000, // S2-T4: outline keng budget (JSON uzilishi oldini oladi)
    }));
    if (retry.chapters.some(c=>c.id==="intro") && retry.chapters.some(c=>c.id==="conclusion")) {
      if (retry.meta) retry.meta.year = String(new Date().getFullYear());
      outline = retry;
      console.log("[mustaqil] outline qayta olindi ✅");
    } else {
      console.warn("[mustaqil] ikkinchi urinishda ham tuzilma noto'g'ri — mavjud bilan davom");
    }
  }

  // Til tekshiruvi (dastur o'zi, bepul): rus/ingliz ishda rejalar o'zbekcha chiqsa — bir marta qayta so'rash
  if (langCheck.isWrong(outlineTexts(outline), lang)) {
    console.log("[mustaqil] reja tanlangan tilda emas (" + lang + "), qayta so'ralmoqda...");
    try {
      const again = parseOutline(await callLLM({
        system: outlineSystemPrompt(),
        user:   langCheck.rule(lang, topic) + "\n\n" + outlineUserPrompt({ topic, pages, language:lang, studentName, studentGroup, org, supervisor, sourceContent, noCover }),
        llm, maxTokens: 6000,
      }));
      const ok = again.chapters && again.chapters.some(c=>c.id==="intro") && again.chapters.some(c=>c.id==="conclusion");
      if (ok && langCheck.foreign(outlineTexts(again), lang).share < langCheck.foreign(outlineTexts(outline), lang).share) {
        if (again.meta) again.meta.year = String(new Date().getFullYear());
        outline = again;
      }
    } catch (e) { console.warn("[mustaqil] reja (til) qayta olinmadi:", e.message); }
  }

  // Bir nechta intro/conclusion bo'lsa, ortiqchasini olib tashlash
  let seenI=false, seenC=false;
  outline.chapters = outline.chapters.filter(c=>{
    if(c.id==="intro")      { if(seenI) return false; seenI=true; }
    if(c.id==="conclusion") { if(seenC) return false; seenC=true; }
    return true;
  });

  // Reja tuzilmasi: Kirish → kamida 3 ta asosiy reja → Xulosa.
  // Kirish/Xulosada ichki bo'lim yo'q. Kam bo'lsa — kichik bo'limlar alohida rejaga bo'linadi.
  outline.chapters.forEach(c => { if (c.id === "intro" || c.id === "conclusion") c.sections = []; });
  // "BOB:", "1-bob." kabi prefikslar sarlavhadan olib tashlanadi (rasm nomlariga ham tushmasin)
  outline.chapters.forEach(c => { const t = stripBob(c.title || ""); if (t) c.title = t; });
  let mainCount = ensureMainChapters(outline, 3);
  if (mainCount < 3) {
    console.log(`[mustaqil] rejalar soni ${mainCount} — reja qayta so'ralmoqda...`);
    try {
      const again = parseOutline(await callLLM({
        system: outlineSystemPrompt(),
        user:   outlineUserPrompt({ topic, pages, language:lang, studentName, studentGroup, org, supervisor, sourceContent, noCover }),
        llm, maxTokens: 6000,
      }));
      const ok = again.chapters.some(c=>c.id==="intro") && again.chapters.some(c=>c.id==="conclusion");
      if (ok) {
        again.chapters.forEach(c => { if (c.id === "intro" || c.id === "conclusion") c.sections = []; });
        const n2 = ensureMainChapters(again, 3);
        if (n2 > mainCount) { again.meta = outline.meta; outline = again; mainCount = n2; }
      }
    } catch (e) { console.warn("[mustaqil] reja qayta olinmadi:", e.message); }
  }
  console.log("[mustaqil] rejalar soni:", mainCount);

  // Formula va grafik rejalashtirishini loglash
  const fLog = outline.chapters
    .filter(c=>(c.formula_plans||c.formula_latex||[]).length>0)
    .map(c=>{
      const plans = c.formula_plans || (c.formula_latex||[]).map(l=>({latex:l}));
      return `'${c.title}': [${plans.map(f=>(f.concept||f.latex||f)).join(", ")} ]`;
    });
  const gLog = outline.chapters
    .filter(c=>(c.chart_plans||c.chart_titles||[]).length>0)
    .map(c=>{
      const plans = c.chart_plans || (c.chart_titles||[]).map(t=>({title:t}));
      return `'${c.title}' (${c.chart_type}): [${plans.map(g=>(g.variable||g.title||g)).join(", ")} ]`;
    });
  // Muqova ma'lumotlari — buyurtmadagidek (AI o'zgartirmasin)
  // Muqovadagi mavzu: o'zbek tilida — foydalanuvchi yozgani; rus/ingliz tilida — AI tarjimasi
  // (agar u haqiqatan shu tilda bo'lsa), aks holda foydalanuvchi yozgani.
  const aiTitle = String((outline.meta && outline.meta.title) || "").trim();
  const coverTitle = (langCheck.langCode(lang) !== "uz" && aiTitle && !/^<.*>$/.test(aiTitle)
    && langCheck.detect(aiTitle) && !langCheck.isForeign(aiTitle, lang)) ? aiTitle : topic;
  outline.meta = { ...(outline.meta || {}), title: coverTitle, year: String(new Date().getFullYear()) };
  if (studentName)  outline.meta.student_name  = studentName;
  if (studentGroup) outline.meta.student_group = studentGroup;
  if (supervisor)   outline.meta.supervisor    = supervisor;
  if (org)          outline.meta.org           = org;
  // Muqova: universitet, fakultet, kafedra, shahar — faqat foydalanuvchi kiritganidan
  // (AI taxmin qilgan nomlar muqovaga tushmaydi)
  const ti = titleInfo || {};
  outline.meta.university = ti.university || "";
  outline.meta.faculty    = ti.faculty || "";
  outline.meta.department = ti.department || "";
  outline.meta.city       = ti.city || "";
  if (ti.teacher) outline.meta.supervisor = ti.teacher;
  ["student_name", "student_group", "supervisor"].forEach(k => {
    if (/^(f\.?i\.?sh\.?|—|-|o'qituvchi|shahar)$/i.test(String(outline.meta[k] || "").trim())) outline.meta[k] = "";
  });
  outline.references = dedupeReferences((Array.isArray(outline.references) ? outline.references : [])
    .map(r => formatReference(r).replace(/^\s*\[?\d+[\].)]\s*/, "").trim()));
  const drawPlan = allocateDrawings(outline, pages);
  capMedia(outline, pages);
  scaleWordTargets(outline, totalWt);
  outline.total_words_target = totalWt;
  console.log("[mustaqil] chizmalar rejasi:", drawPlan.target, "ta (grafik", drawPlan.charts + ", blok-sxema", drawPlan.diagrams + ")");

  if(fLog.length) console.log("[mustaqil] formulalar:", fLog.join(" | "));
  if(gLog.length) console.log("[mustaqil] grafiklar:", gLog.join(" | "));
  console.log("[mustaqil] outline:", outline.chapters.length+" bob, target="+outline.total_words_target+" so'z");

  // ── PASS 2: PARALLEL CHAPTER GENERATION ───────────────────
  console.log("[mustaqil] 2-pass: boblar parallel...");
  const chTotal = outline.chapters.length || 1;
  let chDone = 0;
  const chapterDone = () => { chDone++; progress(20 + Math.round(50 * chDone / chTotal), `Boblar yozilmoqda (${chDone}/${chTotal})...`); };
  progress(20, `Boblar yozilmoqda (0/${chTotal})...`);
  const results = await Promise.allSettled(
    outline.chapters.map((ch, i) => {
      // Ban-list: boshqa boblarning rejalashtirilgan formula/chart'lari
      const { usedFormulas, usedCharts } = buildBanLists(outline, i);
      return callLLM({
        system: chapterSystemPrompt(),
        user:   chapterUserPrompt({
          chapter:ch, outline, language:lang, sourceContent,
          chapterIndex:i, totalChapters:outline.chapters.length,
          usedFormulas, usedCharts,
        }),
        llm, maxTokens: 6000,
      }).then(t => {
        const p = parseChapter(t);
        let content = p.content || [];
        // Asosiy boblarda "Kirish/Xulosa/Yakun" kichik bo'limlari TA'QIQLANGAN
        const isMain = ch.id !== "intro" && ch.id !== "conclusion";
        if (isMain) {
          content = content.filter(item => {
            if (item.type === "heading") {
              const t = String(item.text || "").toLowerCase().replace(/^\d+(\.\d+)?\.\s*/, "");
              if (/^(kirish|xulosa|yakun|umumlashtirish)\b/i.test(t)) {
                console.log(`[mustaqil] '${ch.title}' ichidan "${item.text}" sarlavhasi olib tashlandi`);
                return false;
              }
            }
            return true;
          });
        }
        chapterDone();
        return { ...ch, content };
      }).catch(e => {
        console.warn("[mustaqil] bob #"+i+" xato:", e.message);
        chapterDone();
        return { ...ch, content:[] };
      });
    })
  );
  let chapters = results.map((r,i) => r.status==="fulfilled" ? r.value : {...outline.chapters[i],content:[]});

  // ── VALIDATSIYA: takror formula/grafik, asosiy bobda kirish/xulosa ──
  // State tracking (faqat shu generatsiya uchun):
  const state = {
    usedFormulaSigs:  new Map(),  // signature → {chIdx, latex}
    usedChartKeys:    new Map(),  // purpose key → {chIdx, title}
    paragraphPool:    [],          // {chIdx, text}
    violations:       [],
  };

  function scanChapter(ch, chIdx) {
    const issues = [];
    (ch.content || []).forEach((item, i) => {
      if (item.type === "formula" && item.latex) {
        const sig = normalizeFormula(item.latex);
        if (sig && state.usedFormulaSigs.has(sig)) {
          const prev = state.usedFormulaSigs.get(sig);
          issues.push({ kind: "formula_dup", item, prev, idx: i });
        } else if (sig) {
          state.usedFormulaSigs.set(sig, { chIdx, latex: item.latex });
        }
      }
      if (item.type === "chart") {
        const purpose = normalizeChartPurpose(item);
        if (purpose && state.usedChartKeys.has(purpose)) {
          const prev = state.usedChartKeys.get(purpose);
          issues.push({ kind: "chart_dup", item, prev, idx: i });
        } else if (purpose) {
          state.usedChartKeys.set(purpose, { chIdx, title: item.title });
        }
      }
      if (item.type === "paragraph" && item.text) {
        // Boshqa bob paragraflari bilan o'xshashlik
        for (const p of state.paragraphPool) {
          if (p.chIdx !== chIdx) {
            const sim = paragraphSimilarity(item.text, p.text);
            if (sim > 0.55) {  // 55%+ o'xshashlik = takror
              issues.push({ kind: "paragraph_dup", item, prev: p, similarity: sim, idx: i });
              break;
            }
          }
        }
        state.paragraphPool.push({ chIdx, text: item.text });
      }
    });
    // Forbidden intro/conclusion in main chapter
    const role = ch.role || (ch.id==="intro"?"introduction":ch.id==="conclusion"?"conclusion":"theory");
    const forbidden = detectForbiddenIntroConclusion(ch.content, role);
    forbidden.forEach(v => issues.push({ kind: "forbidden_intro_conclusion", item: v, role }));
    return issues;
  }

  // 1-VALIDATSIYA: barcha boblarni skanlash
  chapters.forEach((ch, idx) => {
    const issues = scanChapter(ch, idx);
    if (issues.length > 0) {
      state.violations.push({ chIdx: idx, title: ch.title, issues });
    }
  });

  // QAYTA GENERATSIYA: faqat muammoli boblarni
  if (state.violations.length > 0) {
    console.log("[mustaqil] validatsiya:", state.violations.length, "ta bobda muammo topildi");
    state.violations.forEach(v => {
      const types = v.issues.map(i => i.kind).join(", ");
      console.log(`  - '${v.title}': ${v.issues.length} ta muammo (${types})`);
    });

    // Faqat takrorli formula/chart bo'lgan boblarni qayta so'rash (forbidden intro/conclusion filterlanadi)
    const needRegen = state.violations.filter(v =>
      v.issues.some(i => i.kind === "formula_dup" || i.kind === "chart_dup" || i.kind === "paragraph_dup")
    );

    if (needRegen.length > 0) {
      console.log("[mustaqil] qayta generatsiya:", needRegen.length, "ta bob");
      progress(72, "Takrorlar tuzatilmoqda...");

      // To'liq ban-list (barcha boblardagi haqiqiy formula/chart)
      const allFormulas = [...state.usedFormulaSigs.values()].map(v=>v.latex);
      const allCharts   = [...state.usedChartKeys.values()].map(v=>v.title);

      const regenRes = await Promise.allSettled(
        needRegen.map(({ chIdx, title }) => {
          const ch = chapters[chIdx];
          // Bu bobning o'z formula/chart'ini ban-listdan chiqarish
          const thisCh = chapters[chIdx];
          const thisF = (thisCh.content||[]).filter(b=>b.type==="formula").map(b=>b.latex);
          const thisC = (thisCh.content||[]).filter(b=>b.type==="chart").map(b=>b.title);
          const finalFBan = allFormulas.filter(f => !thisF.includes(f));
          const finalCBan = allCharts.filter(c => !thisC.includes(c));

          // Kuchaytirilgan ban-list bilan qayta chaqirish
          return callLLM({
            system: chapterSystemPrompt(),
            user: chapterUserPrompt({
              chapter: ch, outline, language: lang, sourceContent,
              chapterIndex: chIdx, totalChapters: outline.chapters.length,
              usedFormulas: finalFBan, usedCharts: finalCBan,
            }) + `\n\n⚠️ AVVALGI URINISH MUAMMOLI EDI — quyidagi formula/grafiklar BOSHQA boblarda ishlatilgan, AYNAN SHULARNI ISHLATMA:\n${finalFBan.length?"Formulalar: "+finalFBan.join(","):""}`,
            llm, maxTokens: 6000,
          }).then(t => {
            const p = parseChapter(t);
            let content = p.content || [];
            // Yana intro/conclusion filtri (asosiy boblar uchun)
            const role = ch.role || (ch.id==="intro"?"introduction":ch.id==="conclusion"?"conclusion":"theory");
            if (role !== "introduction" && role !== "conclusion") {
              content = content.filter(item => {
                if (item.type === "heading") {
                  const t = String(item.text||"").replace(/^\d+(\.\d+)?\.\s*/, "");
                  if (/^(kirish|xulosa|yakun|umumlashtirish)\b/i.test(t)) return false;
                }
                return true;
              });
            }
            return { chIdx, content };
          }).catch(e => {
            console.warn("[mustaqil] qayta gen #"+chIdx+" xato:", e.message);
            return { chIdx, content: null };
          });
        })
      );

      // Natijalarni qo'llash
      regenRes.forEach(r => {
        if (r.status === "fulfilled" && r.value.content) {
          chapters[r.value.chIdx] = { ...chapters[r.value.chIdx], content: r.value.content };
        }
      });

      // State'ni qayta qurish (qayta gen'dan keyin)
      state.usedFormulaSigs.clear();
      state.usedChartKeys.clear();
      state.paragraphPool.length = 0;
      state.violations.length = 0;
      chapters.forEach((ch, idx) => {
        const issues = scanChapter(ch, idx);
        if (issues.length > 0) state.violations.push({ chIdx: idx, title: ch.title, issues });
      });

      if (state.violations.length > 0) {
        console.warn("[mustaqil] qayta gen'dan keyin ham", state.violations.length, "ta bobda muammo qoldi (davom etilmoqda)");
      } else {
        console.log("[mustaqil] qayta gen muvaffaqiyatli — takrorlar yo'q ✅");
      }
    }

    // Forbidden intro/conclusion'ni har holda filtrlash (regen bo'lmasa ham)
    chapters.forEach(ch => {
      const role = ch.role || (ch.id==="intro"?"introduction":ch.id==="conclusion"?"conclusion":"theory");
      if (role !== "introduction" && role !== "conclusion" && Array.isArray(ch.content)) {
        ch.content = ch.content.filter(item => {
          if (item.type === "heading") {
            const t = String(item.text||"").replace(/^\d+(\.\d+)?\.\s*/, "");
            if (/^(kirish|xulosa|yakun|umumlashtirish)\b/i.test(t)) {
              console.log(`[mustaqil] '${ch.title}'dan "${item.text}" sarlavhasi olib tashlandi`);
              return false;
            }
          }
          return true;
        });
      }
    });
  } else {
    console.log("[mustaqil] validatsiya: takror yo'q ✅");
  }

  // ── TIL: tanlangan tilda yozilmagan boblarni bir marta qayta so'rash ──
  const wrongLang = chapters.map((ch, i) => i).filter(i => langCheck.isWrong(chapterTexts(chapters[i]), lang));
  if (wrongLang.length) {
    console.log("[mustaqil] tanlangan tilda emas:", wrongLang.length, "ta bob — qayta so'ralmoqda");
    progress(74, "Tarjima tekshirilmoqda...");
    const again = await Promise.allSettled(wrongLang.map(i => {
      const { usedFormulas, usedCharts } = buildBanLists(outline, i);
      return callLLM({
        system: chapterSystemPrompt(),
        user: langCheck.rule(lang, outline.meta?.title || topic) + "\n\n" + chapterUserPrompt({
          chapter: chapters[i], outline, language: lang, sourceContent,
          chapterIndex: i, totalChapters: outline.chapters.length, usedFormulas, usedCharts,
        }),
        llm, maxTokens: 6000,
      }).then(t => ({ i, content: parseChapter(t).content || [] }));
    }));
    again.forEach(r => {
      if (r.status !== "fulfilled" || !r.value.content.length) return;
      const { i, content } = r.value;
      const cand = { ...chapters[i], content };
      if (langCheck.foreign(chapterTexts(cand), lang).share < langCheck.foreign(chapterTexts(chapters[i]), lang).share) chapters[i] = cand;
    });
  }

  // ── PASS 3: DASTUR TEKSHIRUVI (AI'siz) ─────────────────────
  progress(78, "Matn, formulalar va chizmalar tekshirilmoqda...");
  const refs = outline.references || [];
  const qlog = (m) => console.log("[mustaqil] tekshiruv:", m);
  const finalize = () => {
    const flat = flattenIntroConclusion(chapters);  // Kirish/Xulosada ichki bo'lim yo'q
    if (flat) qlog(`Kirish/Xulosadan ${flat} ta ichki sarlavha olib tashlandi`);
    const q = qualityPass(chapters, lang, qlog);
    const figs = ensureDrawings(chapters, pages, qlog, lang);
    const cites = ensureCitations(chapters, refs.length);
    syncHeadingNumbers(chapters);
    renumberMedia(chapters);  // formula/rasm/jadval raqamlari butun hujjat bo'ylab
    return { q, figs, cites };
  };
  let fin = finalize();
  console.log("[mustaqil] tekshiruv:", JSON.stringify(fin.q), "| rasmlar:", fin.figs, "| havolalar qo'shildi:", fin.cites.added);

  const specOf = () => ({ meta:{ ...(outline.meta||{}), language: lang, noCover }, chapters, references: refs });
  let pngCache = await prerenderMedia(chapters, lang);
  let est = estimatePages(specOf(), pngCache);
  console.log("[mustaqil] taxminiy bet:", est, "/ so'ralgan:", pages);

  // ── PASS 4: QISQA BO'LSA — BITTA qo'shimcha so'rov ─────────
  if (est < pages) {
    progress(83, "Hajm to'ldirilmoqda...");
    // biroz ortig'i bilan so'raladi: AI odatda kamroq yozadi, ortiqchasini dastur o'zi qisqartiradi
    const needWords = Math.round((pages + 1 - est) * WORDS_PER_FULL_PAGE * 1.3);
    const extra = await expandOnce({ chapters, outline, topic, lang, refs, needWords, llm });
    if (extra > 0) {
      fin = finalize();
      pngCache = await prerenderMedia(chapters, lang);
      est = estimatePages(specOf(), pngCache);
      console.log("[mustaqil] kengaytirishdan keyin taxminiy bet:", est);
    }
  }

  // ── PASS 5: UZUN BO'LSA — dastur o'zi qisqartiradi (AI'siz) ──
  // Bosqichma-bosqich: ortiqcha paragraflar → uzun paragraflarning oxirgi jumlalari →
  // ortiqcha jadval/formula (chizmalarga tegilmaydi). Har qadamdan keyin bet qayta
  // sanaladi; so'ralgandan kam bo'lib qolsa qadam bekor qilinadi.
  // Natija: so'ralgan bet ≤ hujjat ≤ so'ralgan + 1 (foydalanuvchi qoidasi).
  const maxPages = pages + 1;
  const fullSnapshot = JSON.stringify(chapters);
  const afterShrink = () => { ensureCitations(chapters, refs.length); renumberMedia(chapters); };
  const hasLO = !!findSoffice();
  // Taxminiy hisob odatda haqiqiydan ~1 bet ko'p chiqadi; LibreOffice bo'lmasa
  // pastki chegara bir bet yuqori olinadi (hujjat so'ralgandan kam chiqmasin).
  const estMin = hasLO ? pages : pages + 1;
  const estMax = estMin + 1;   // taxminiy hisob yaqinlashtiradi, aniq moslashni haqiqiy sanoq qiladi
  let trimmed = false;
  if (est > estMax) {
    progress(88, "Hajm so'ralgan betga moslanmoqda...");
    const r = await fitToPages(chapters, {
      pages: estMin, maxOver: estMax - estMin, current: est, stepWords: WORDS_PER_FULL_PAGE,
      count: async () => estimatePages(specOf(), pngCache), after: afterShrink,
    });
    est = r.current;
    trimmed = r.removedTotal > 0;
    if (trimmed) pngCache = await prerenderMedia(chapters, lang);
    console.log("[mustaqil] qisqartirildi:", r.removedTotal, "so'z, taxminiy bet:", est);
  }

  // ── BUILD + haqiqiy bet soni (LibreOffice: Word bilan bir xil shrift o'lchamlari) ──
  console.log("[mustaqil] docx...");
  progress(92, "Word fayli yig'ilmoqda...");
  let buf = await buildDocument(specOf(), pngCache);
  let realPages = await countPagesWithLibreOffice(buf);
  if (realPages && realPages < pages && trimmed) {
    // taxminiy hisob bo'yicha ko'p qisqardi — asl matnga qaytib, haqiqiy sanoq bilan moslaymiz
    chapters.splice(0, chapters.length, ...JSON.parse(fullSnapshot));
    afterShrink();
    pngCache = await prerenderMedia(chapters, lang);
    buf = await buildDocument(specOf(), pngCache);
    realPages = (await countPagesWithLibreOffice(buf)) || realPages;
  }
  if (realPages && realPages > maxPages) {
    const countReal = async () => {
      pngCache = await prerenderMedia(chapters, lang);
      buf = await buildDocument(specOf(), pngCache);
      return (await countPagesWithLibreOffice(buf)) || estimatePages(specOf(), pngCache);
    };
    const r = await fitToPages(chapters, {
      pages, maxOver: 1, current: realPages, stepWords: WORDS_PER_FULL_PAGE, maxSteps: 10,
      count: countReal, after: afterShrink,
    });
    realPages = await countReal();   // oxirgi holat (qadam bekor qilingan bo'lishi mumkin)
    console.log("[mustaqil] haqiqiy sanoq bilan qisqartirildi:", r.removedTotal, "so'z");
  }
  if (realPages) console.log("[mustaqil] haqiqiy bet (LibreOffice):", realPages);
  const dir  = path.dirname(outFile);
  if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(outFile, buf);
  console.log("[mustaqil] tayyor:", outFile, Math.round(buf.length/1024)+"KB");

  // CLEANUP: state ma'lumotlari faqat shu generatsiya uchun ishlatildi
  // DB'ga saqlanmaydi, har generatsiya mustaqil
  state.usedFormulaSigs.clear();
  state.usedChartKeys.clear();
  state.paragraphPool.length = 0;
  state.violations.length = 0;

  return { outFile, pageCount: realPages || est, requestedPages: pages, title: outline.meta?.title || topic };
}

module.exports = { generateMustaqilIsh, _internal: { prerenderMedia, renumberMedia } };
