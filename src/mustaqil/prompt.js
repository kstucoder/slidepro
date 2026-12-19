// src/mustaqil/prompt.js
// Mustaqil ish uchun 2 bosqichli LLM strategiyasi:
//   1) outline — tuzilma + so'z maqsadlari + formula/grafik joylar
//   2) chapter — har bir bob uchun to'liq kontent (usedFormulas/usedCharts ban-list bilan)
//
// TAKRORLANISHNI OLDINI OLISH MEXANIZMI:
//   Outline'da har bob uchun formula_latex[] va chart_titles[] OLDINDAN belgilanadi.
//   Har bir bob promtiga boshqa boblarning formula/chart ro'yxati BAN LIST sifatida uzatiladi.
//   → Parallel generatsiyada ham takrorlanish imkonsiz.

// Bitta to'liq matnli betga sig'adigan so'z (TNR 14 pt, 1,5 interval, GOST hoshiyalari;
// pagefit.js dagi WORDS_PER_FULL_PAGE bilan bir xil hisob)
const { rule: langRule, langCode } = require("../lang-check");

const WORDS_PER_PAGE = 318;
// Matn uchun so'z hajmi: so'ralgan betdan xizmat betlari (muqova, reja, adabiyotlar),
// har bob yangi betdan boshlanishidagi bo'sh joy, chizmalar va jadval/formulalar egallaydigan
// joy ayiriladi. Maqsad so'ralgandan ~1 bet ko'proq: ortig'ini dastur bepul qisqartiradi,
// kam chiqsa esa qo'shimcha AI so'rovi kerak bo'lardi.
// noCover: titul (muqova) beti yo'q — matnga bitta bet ko'proq qoladi.
function wordsForPages(pages, { noCover = false } = {}) {
  const p = Math.max(3, Number(pages) || 10);
  const mains = p <= 15 ? 3 : p <= 25 ? 4 : 5;
  const chapters = mains + 2;
  const drawings = p <= 10 ? 3 : p <= 20 ? 4 : p <= 30 ? 5 : 6;
  const textPages = (p + 1) - (noCover ? 2 : 3) - chapters * 0.45 - drawings * 0.45 - 0.5;
  return Math.round(Math.max(textPages, 2) * WORDS_PER_PAGE);
}

// ===================== 1-BOSQICH: OUTLINE =====================
function outlineSystemPrompt() {
  return `Sen akademik mustaqil ish tuzilmasini yaratuvchi mutaxassissan. FAQAT to'g'ri JSON qaytarasan — hech qanday izoh, markdown, backtick yo'q.`;
}

function outlineUserPrompt({ topic, pages, language, studentName, studentGroup, org, supervisor, sourceContent, noCover = false }) {
  const totalWords = wordsForPages(pages, { noCover });
  const lang = language || "o'zbek";
  const contentNote = sourceContent
    ? `\n\nFoydalanuvchi quyidagi manba kontentini berdi — asosiy g'oyalar va faktlar SHUNGA asoslansin:\n---\n${sourceContent.slice(0,3000)}\n---`
    : "";

  const strict = langRule(lang, topic);
  const titleRule = langCode(lang) === "uz"
    ? "mavzu AYNAN berilganidek (o'zgartirilmasin)"
    : "mavzuning " + lang + " tiliga aniq tarjimasi (ma'nosi o'zgarmasin)";
  return `${strict ? strict + "\n\n" : ""}Akademik mustaqil ish uchun tuzilma (outline) yarat.

Talablar:
- Mavzu: "${topic}"
- Til: ${lang}
- Barcha sarlavhalar (Kirish va Xulosa ham), meta.title va izohlar faqat ${lang} tilida yozilsin
- Sahifalar soni: ${pages} (jami ≈ ${totalWords} so'z asosiy kontent; bu hajmdan OSHIRMA, chizma va jadvallar qolgan joyni egallaydi)
- Talaba: ${studentName || "F.I.Sh."}, guruh: ${studentGroup || "—"}
- Muassasa: ${org || "O'quv muassasasi"}
- Rahbar: ${supervisor || "O'qituvchi"}${contentNote}

JSON strukturasida qaytargin:
{
  "meta": {
    "title": "${langCode(lang) === "uz" ? String(topic).replace(/"/g, "'") : "<mavzu tarjimasi>"}",
    "type": "MUSTAQIL ISH",
    "org": "${org || "O'quv muassasasi"}",
    "department": "tegishli kafedra yoki bo'lim",
    "student_name": "${studentName || "F.I.Sh."}",
    "student_group": "${studentGroup || "—"}",
    "supervisor": "${supervisor || "O'qituvchi"}",
    "city": "shahar",
    "year": "${new Date().getFullYear()}",
    "language": "${lang}"
  },
  "total_words_target": ${totalWords},
  "chapters": [
    {
      "id": "intro",
      "title": "Kirish",
      "role": "introduction",
      "level": 1,
      "word_target": <150-250>,
      "formula_count": 0,
      "formula_plans": [],
      "chart_count": 0,
      "chart_type": null,
      "chart_plans": [],
      "table_count": 0,
      "sections": []
    },
    {
      "id": "ch1",
      "title": "<asosiy bo'lim nomi — BOB so'zi ISHLATMA>",
      "role": "<theory|analysis|application|comparison|methodology>",
      "level": 1,
      "word_target": <raqam>,
      "formula_count": <0 yoki 1-3>,
      "formula_plans": [
        {"latex": "<to\'g\'ri LaTeX>", "concept": "<bu formula nimani ifodalaydi — boshqa bobda xuddi shu konsept ISHLATILMASIN>"}
      ],
      "chart_count": 1,
      "chart_type": "<bar|line|pie>",
      "chart_plans": [
        {"title": "<grafik sarlavhasi>", "variable": "<qaysi o\'zgaruvchi/ma\'lumot ko\'rsatiladi — boshqa bobda xuddi shu ma\'lumot ISHLATILMASIN>"}
      ],
      "table_count": <0 yoki 1>,
      "sections": [
        {"id":"ch1_1","title":"<kichik bo'lim>","level":2,"word_target":<raqam>}
      ]
    },
    {
      "id": "conclusion",
      "title": "Xulosa",
      "role": "conclusion",
      "level": 1,
      "word_target": <200-350>,
      "formula_count": 0,
      "formula_plans": [],
      "chart_count": 0,
      "chart_type": null,
      "chart_plans": [],
      "table_count": 0,
      "sections": []
    }
  ],
  "references": [
    "<APA: Muallif, A. A. (yil). Asar nomi. Nashriyot.>",
    ...
  ]
}

TUZILMA QOIDALARI:
- DAIM: 1 ta Kirish (id="intro") → asosiy bo'limlar → 1 ta Xulosa (id="conclusion")
- Asosiy bo'limlar (rejalar) soni: KAMIDA 3 ta — ${pages <= 15 ? "aynan 3" : pages <= 25 ? "3-4" : "4-5"} ta (Kirish va Xulosa bunga kirmaydi)
- Kirish va Xulosada "sections" BO'SH bo'lsin — ularda ichki bo'lim yo'q
- Har asosiy bo'limda 2-3 ta kichik bo'lim (sections)
- Har asosiy bo'lim BOSHQA JIHATNI yoritsin: nazariy / amaliy / taqqoslov / prognoz
- "bob" so'zi sarlavhada BO'LMASIN
- word_target yig'indisi ≈ ${totalWords}
- meta.title — ${titleRule}

FORMULALAR (mavzuning tabiatiga qarab):
- ANIQ FANLAR (matematika, fizika, kimyo, muhandislik, iqtisodiyot, CS, biologiya):
  * Har asosiy bob uchun 1-3 ta TURLI formula
  * formula_plans[] da har formula uchun "latex" VA "concept" ko'rsatilsin
  * concept: shu formulaning qanday fizikaviy/matematik hodisani ifodalashini aniq yoz

  ⚠️ MUHIM — FORMULALAR MURAKKAB VA MAVZUGA AYNAN MOS BO'LSIN:
  - Maktabdagi sodda formulalar (F=ma, E=mc², s=vt) YETARLI EMAS
  - Mavzu darajasiga mos professional formulalar kerak:
    * Differensial tenglamalar (dy/dt = f(x,y), ∂²u/∂t² = c²∇²u)
    * Integrallar (∫f(x)dx, ∮F·dr)
    * Matritsalar va vektorlar (A·x = b, det(A))
    * Transfer funksiyalari (G(s) = K/(Ts+1), PID rostlash uchun)
    * Statistik formulalar (regressiya, dispersiya, korrelyatsiya)
    * Soha-spetsifik (Reynolds, Nusselt, Arrhenius, Bernoulli va h.k.)
  - Faqat mavzuga AYNAN mos formula — umumiy "klassik" formulalar emas
  - Misol "Texnologik jarayonlarda rostlash qonuni" → PID rostlagich G(s)=Kp+Ki/s+Kd·s,
    Laplace tenglamasi, transfer funksiyasi — sodda F=ma EMAS

  * KONSEPT DARAJASIDA TAKRORLANMAYDI — notation farq qilsa ham, bir xil hodisa BO'LMASIN
  * Misol ch1: concept="PID rostlagichning uzluksiz vaqt domeni transfer funksiyasi"
            ch2: concept="Laplace tenglamasidan diskret raqamli rostlash algoritmiga o'tish"
- GUMANITAR/IJTIMOIY/EKOLOGIK-UMUMIY: formula_count:0, formula_plans:[]

GRAFIKLAR (har asosiy bob uchun 1 ta, tur TAKRORLANMAYDI):
- "line"  → vaqt dinamikasi, o'zgarish tendensiyasi (X=yillar/oylar)
- "bar"   → kategoriyalar taqqoslash, miqdoriy farqlar
- "pie"   → ulush, foiz taqsimot (max 5 bo'lak)
- 2 bob: "line"+"bar" YOKI "line"+"pie" YOKI "bar"+"pie"
- 3 bob: "line","bar","pie" — har biri boshqasi
- chart_plans[] da har grafik uchun "title" VA "variable" ko\'rsatilsin
  * variable: bu grafikda qaysi ma\'lumot/o\'zgaruvchi tahlil qilinadi
  * VARIABLE DARAJASIDA TAKRORLANMAYDI — sarlavha farq qilsa ham, bir xil ma\'lumot BO\'LMASIN
  * Misol ch1: variable="yillar bo\'yicha harorat o\'zgarishi (°C, 1990-2020)"
            ch2: variable="mintaqalar bo\'yicha yog\'ingarchilik miqdori (mm, 2023)"
  * Bu ikki variable hech qachon bir biriga o\'xshamaydi

JADVALLAR: kamida 1 ta ixtiyoriy bob uchun

ADABIYOTLAR (references): 8-12 ta, APA 7 formatida. FAQAT HAQIQIY, MAVJUD ASARLAR:
- Kitob: Muallif, A. A. (yil). Asar nomi. Nashriyot.
- Jurnal: Muallif, A. A. (yil). Maqola nomi. Jurnal nomi, jild(son), sahifalar.
- 40% o'zbek tilidagi, 60% xorijiy — 40% so'nggi 5 yilda (2020-2025)
- Mavjudligiga 100% ishonch hosil qilingan manbalar

Faqat JSON qaytar`;
}

function repairTruncatedJson(s) {
  // S2-T4: token limitiga urilib kesilgan JSON ni yopish
  let inStr = false, esc = false;
  const stack = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (esc) { esc = false; continue; }
    if (ch === "\\") { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = s;
  out = out.replace(/,\s*$/, "").replace(/:\s*$/, ": null");
  if (inStr) out += '"';
  while (stack.length) out += stack.pop();
  return out;
}
function parseOutline(text) {
  const clean = text.replace(/^```json\s*/i,"").replace(/^```\s*/i,"").replace(/```\s*$/i,"").trim();
  try { return JSON.parse(clean); }
  catch(e) {
    const s=clean.indexOf("{"), end=clean.lastIndexOf("}");
    if(s>=0&&end>s) { try { return JSON.parse(clean.slice(s,end+1)); } catch(_) {} }
    // S2-T4: kesilgan JSON tiklovchi (token limit)
    if (s>=0) { try { return JSON.parse(repairTruncatedJson(clean.slice(s))); } catch(_) {} }
    throw new Error("Outline JSON o'qilmadi: "+clean.slice(0,200));
  }
}

// ===================== 2-BOSQICH: CHAPTER CONTENT =====================
function chapterSystemPrompt() {
  return `Sen akademik mustaqil ish yozuvchisi mutaxassissan. FAQAT to'g'ri JSON qaytarasan — hech qanday izoh, markdown, backtick yo'q. Akademik, rasmiy, chuqur tahliliy uslubda yoz.`;
}

function chapterUserPrompt({ chapter, outline, language, sourceContent, chapterIndex, totalChapters, usedFormulas = [], usedCharts = [] }) {
  const refs = Array.isArray(outline.references) ? outline.references : [];
  const { formatReference } = require("./finalize"); // finalize prompt.js'ni talab qiladi — shu sabab ichkarida
  const refList = refs.length
    ? `\nADABIYOTLAR RO'YXATI (matnda shu raqamlar bilan havola qil):\n${refs.map((r, i) => `  [${i + 1}] ${formatReference(r).replace(/^\s*\[?\d+[\].)]\s*/, "")}`).join("\n")}`
    : "";
  const diagramCount = Number(chapter.diagram_count) || 0;
  const lang = language || "o'zbek";
  const wt = chapter.word_target || 400;
  const paraCount = Math.max(2, Math.round(wt / 105));
  const contentNote = sourceContent
    ? `\nManba kontent (asosiy g'oyalar shunga asoslansin):\n---\n${sourceContent.slice(0,2000)}\n---`
    : "";
  // Faqat asosiy rejalar raqamlanadi: Kirish, 1., 2., 3., Xulosa
  const isMainCh = (c) => c && c.id !== "intro" && c.id !== "conclusion" && c.role !== "introduction" && c.role !== "conclusion";
  const mainList = outline.chapters.filter(isMainCh);
  const allTitles = outline.chapters.map((c) => isMainCh(c) ? `${mainList.indexOf(c) + 1}. ${c.title}` : c.title).join("\n");
  const mainNo = mainList.findIndex((c) => c === chapter || (c.id && c.id === chapter.id)) + 1;
  const subTitles = (Array.isArray(chapter.sections) ? chapter.sections : []).map((x) => String((x && x.title) || "").trim()).filter(Boolean);

  const role = chapter.role || (chapter.id === "intro" ? "introduction" : chapter.id === "conclusion" ? "conclusion" : "theory");
  const isIntro      = role === "introduction";
  const isConclusion = role === "conclusion";
  const isMain       = !isIntro && !isConclusion;

  // BAN LIST: boshqa boblarda allaqachon rejalashtirilgan + generatsiya qilingan
  // Ban-list: string + konsept/variable darajasida tekshiruv
  // Bu boshqa notation bilan bir xil konseptni oldini oladi
  const formulaBan = usedFormulas.length > 0
    ? `\n\n🚫 TAKRORLANISHI MUMKIN BO'LMAGAN FORMULALAR (boshqa boblarda allaqachon qoplangan):\n${usedFormulas.map((f,i)=>`  ${i+1}. ${f}`).join("\n")}\n\n⚠️ MUHIM: Yuqoridagi formulalarni VA shu KONSEPTLARGA YAQIN formulalarni ISHLATMA.\nNotatsiya o'zgartirib ham bo'lmaydi — matematik ma'no bir xil bo'lsa TAQIQLANADi.`
    : "";

  const chartBan = usedCharts.length > 0
    ? `\n\n🚫 TAKRORLANISHI MUMKIN BO'LMAGAN GRAFIK MA'LUMOTLAR (boshqa boblarda allaqachon ko'rsatilgan):\n${usedCharts.map((c,i)=>`  ${i+1}. ${c}`).join("\n")}\n\n⚠️ MUHIM: Yuqoridagi VARIABLE/MA'LUMOT TURINI ham ishlatma — sarlavha o'zgartirib ham bo'lmaydi.\nBIR XIL MA'LUMOTNI boshqa sarlavha bilan ko'rsatish ham TAKROR hisoblanadi.`
    : "";

  // Chart type from outline
  const chartTypeGuide = chapter.chart_type
    ? `\nGrafik turi: "${chapter.chart_type}" (outline'da belgilangan, o'zgartirma)\n- "line": X=vaqt/davr, Y=o'zgaruvchan miqdor — tendensiya\n- "bar": kategoriyalar taqqoslash — miqdoriy farqlar\n- "pie": ulush/foiz taqsimot, max 5 bo'lak, jami=100%`
    : "";

  // Chapter type instructions
  let typeGuide = "";
  if (isIntro) {
    typeGuide = `\n\n=== BOB TURI: KIRISH ===
Yozish kerak:
- Mavzuning dolzarbligi va ahamiyati (aniq faktlar, statistika bilan)
- Tadqiqot ob'ekti va predmeti
- Maqsad va vazifalar (3-5 ta, ro'yxat shaklida)
- Tadqiqot uslubi
- Ishning tuzilmasi (Kirish, ${mainList.length} ta reja, Xulosa va adabiyotlar)
KIRISH DA BO'LMAYDI: formula, grafik, jadval, xulosa, tavsiya
🚫 KIRISHDA ICHKI SARLAVHA (heading) YO'Q — faqat paragraflar. Yuqoridagi bandlar sarlavha emas, paragraflar ichida ochib berilsin
🚫 "bob" so'zini ishlatma: "ushbu ish", "ishning birinchi rejasi" de; Kirishni raqamlama`;
  } else if (isConclusion) {
    typeGuide = `\n\n=== BOB TURI: XULOSA ===
Yozish kerak:
- Asosiy natijalar (3-5 ta, ro'yxat shaklida)
- Tadqiqot xulosasi (qisqa, aniq, isbotlangan)
- Amaliy tavsiyalar
- Kelajakdagi rivojlanish istiqbollari
XULOSA DA BO'LMAYDI: formula, grafik, jadval, yangi nazariy ma'lumotlar, ta'riflar
🚫 XULOSADA ICHKI SARLAVHA (heading) YO'Q — faqat paragraflar. Natijalar ro'yxatini ham paragraf matni ichida ber`;
  } else {
    typeGuide = `\n\n=== BOB TURI: ASOSIY BOB ===
Yozish kerak:
- Bu bobning o'ziga xos jihatini chuqur tahlil qilish
- Aniq faktlar, statistika, ilmiy ma'lumotlar
- Formulalar, grafiklar, jadvallar (rejaga ko'ra)
- Boshqa boblardan FARQLI yangi kontent
- Kichik bo'lim sarlavhalari: ${mainNo || 1}.1., ${mainNo || 1}.2. ...${subTitles.length >= 2 ? ` — aynan shular: ${subTitles.map((t, k) => `${mainNo || 1}.${k + 1}. ${t}`).join("; ")}` : " (2-3 ta)"}

🚫 ASOSIY BOB ICHIDA QAT'IY TA'QIQLANGAN:
- "Kirish", "Xulosa", "Yakun", "Umumlashtirish" kabi kichik bo'limlar BO'LMASIN
- "Kirishda aytilganidek", "xulosa qilib aytganda", "yakunda" iboralar BO'LMASIN
- 1.1., 1.2., 1.3. nomli bo'limlar bevosita MAVZUNI yoritsin —
  ularda "kirish" yoki "xulosa" so'zi sarlavhada ham, matnda ham ISHLATILMAYDI
- Bu bob alohida hujjat emas — Kirish va Xulosa alohida boblarda berilgan, takrorlash kerak emas`;
  }

  // Outline-planned formulas + chart_plans for this chapter
  const plans = Array.isArray(chapter.formula_plans) ? chapter.formula_plans
    : (Array.isArray(chapter.formula_latex) ? chapter.formula_latex.map(l=>({latex:l,concept:""})) : []);
  const plannedFormulas = plans.length > 0
    ? `\nBu bob uchun rejalashtirilgan formulalar (AYNAN SHULARNI ishlatgin):\n${plans.map((f,i)=>{const l=typeof f==="string"?f:f.latex; const c=typeof f==="object"&&f.concept?` — ${f.concept}`:""; return `  ${i+1}. ${l}${c}`;}).join("\n")}`
    : "";

  const strict = langRule(lang, outline.meta?.title || "");
  return `${strict ? strict + "\n\n" : ""}Mustaqil ish uchun bob kontentini yarat.

Ish: "${outline.meta?.title || "Mavzu"}" (${lang} tilida)
Bob: "${chapter.title}" (${chapterIndex+1}/${totalChapters})
So'z maqsadi: taxminan ${wt} so'z (±10%; ish so'ralgan bet soniga sig'ishi kerak, OSHIRIB YUBORMA)
Paragraflar: taxminan ${paraCount} ta, har biri 90-120 so'z

Formulalar: ${chapter.formula_count || 0} ta${plannedFormulas}
Grafiklar: ${chapter.chart_count || 0} ta${chartTypeGuide}
Blok-sxemalar: ${diagramCount} ta
Jadvallar: ${chapter.table_count || 0} ta
${refList}

Umumiy tuzilma:
${allTitles}
${contentNote}${formulaBan}${chartBan}${typeGuide}

JSON qaytargin:
{
  "chapter_id": "${chapter.id}",
  "title": "${chapter.title}",
  "content": [ <content bloklari> ]
}

CONTENT BLOKLARI:
1. Paragraf: {"type":"paragraph","text":"..."}
   - FAKT/STATISTIKA → TAHLIL → XULOSA (har paragraf 3 qism)
   - Misol: "2023-yil NASA ma'lumotiga ko'ra, CO₂ 421 ppm ga yetdi — bu 800 ming yil ichidagi eng yuqori..."
   - Har paragraf YANGI g'oya — avvalgini boshqacha aytib yurish TA'QIQLANGAN

2. Sarlavha${isMain ? `: {"type":"heading","level":2,"text":"${mainNo || 1}.1. ..."}` : " — BU BOBDA ISHLATILMAYDI (faqat paragraf)"}

3. Formula (formula_count > 0, faqat aniq fan mavzusi):
   {"type":"formula","latex":"<yuqorida rejalashtirilgan latex>","display_text":"<inson o'qiydigan>","number":1}
   - latex: standart LaTeX (\\frac, \\sqrt, \\sum_{}^{}, \\int_{}^{}, ^, _, \\left( \\right), \\text{}) — Word tenglamasiga aylantiriladi
   - Formuladan OLDIN 2-3 jumla kontekst; KEYINGI paragraf "bu yerda" bilan boshlanib, har bir belgini izohlasin (GOST)
   - FAQAT rejalashtirilgan formulalar — o'zboshimchalik bilan boshqa formula qo'shma

4. Grafik (chart_count > 0):
   {"type":"chart","chartType":"${chapter.chart_type || "bar"}","title":"<yangi sarlavha>","labels":["..."],"values":[...],"unit":"","caption":"N-rasm. ...","number":1}
   - Realistik raqamlar — mavzuga aniq aloqador
   - labels: 4-6 ta, qisqa (1-3 so'z)
   - GRAFIKDAN OLDIN 1-2 jumla, KEYIN 1-2 jumla tahlil

4a. Blok-sxema (Blok-sxemalar > 0) — quyidagi uch ko'rinishdan mosini tanla:
   - algoritm/jarayon: {"type":"diagram","layout":"flow","title":"<sarlavha>","nodes":[{"text":"Boshlash","kind":"start"},{"text":"<qadam>","kind":"process"},{"text":"<shart?>","kind":"decision","no":1},{"text":"Tugash","kind":"end"}]}
     (kind: start|process|io|decision|end; decision uchun "no" — "Yo'q" javobida qaytiladigan blok tartib raqami, 0 dan)
   - funksional zanjir: {"type":"diagram","layout":"chain","title":"<sarlavha>","nodes":[{"text":"<blok>"},{"text":"<blok>"},{"text":"<blok>"}]}
   - tarkibiy tuzilma: {"type":"diagram","layout":"structure","title":"<sarlavha>","root":"<asosiy tushuncha>","nodes":[{"text":"<qism>","items":["<band>","<band>"]},{"text":"<qism>","items":[]}]}
   - 3-8 ta blok, har blok matni 2-6 so'z; sxema shu bobning mazmunini aks ettirsin
   - SXEMADAN OLDIN 1-2 jumla, KEYIN 1-2 jumla tahlil

5. Jadval (table_count > 0):
   {"type":"table","caption":"N-jadval. ...","number":1,"headers":["..."],"rows":[["..."]]}
   - Kamida 3 ustun, 3-6 qator

SIFAT QOIDALARI:
- ${lang} tilida, rasmiy akademik uslub
- Mavzuning asosiy atamasi HADDAN ORTIQ TAKRORLANMASIN
- TO'LDIRUVCHI IBORALAR minimal: "shuningdek", "shu bilan birga", "muhim rol o'ynaydi", "hisoblanadi" — har biridan max 1 ta
- Muallif ovozi: kuzatuv, taqqoslash, tanqidiy baho
- Paragraf matni: LaTeX VA PASTKI CHIZIQ (_) BO'LMASIN
- Xalqaro atamalar (Cloud, IoT, SCADA, API, Big Data va h.k.) TARJIMA QILINMASIN — asl holida yozilsin
- Manbaga tayangan jumla oxirida ro'yxatdagi raqam bilan havola: [3] yoki [2, 5]${refs.length && !isConclusion ? " — bu bobda kamida 2 ta turli manbaga havola bo'lsin" : ""}
- Faqat JSON qaytar`;
}

function parseChapter(text) {
  const clean = text.replace(/^```json\s*/i,"").replace(/^```\s*/i,"").replace(/```\s*$/i,"").trim();
  try { return JSON.parse(clean); }
  catch(e) {
    const s=clean.indexOf("{"), end=clean.lastIndexOf("}");
    if(s>=0&&end>s) { try { return JSON.parse(clean.slice(s,end+1)); } catch(_) {} }
    // S2-T4: kesilgan JSON tiklovchi (token limit)
    if (s>=0) { try { return JSON.parse(repairTruncatedJson(clean.slice(s))); } catch(_) {} }
    throw new Error("Chapter JSON o'qilmadi: "+e.message+" | "+clean.slice(0,200));
  }
}

// ===================== YORDAMCHI FUNKSIYALAR =====================
function extractFormulasFromContent(content) {
  if (!Array.isArray(content)) return [];
  return content.filter(b => b.type === "formula" && b.latex).map(b => b.latex);
}

function extractChartTitlesFromContent(content) {
  if (!Array.isArray(content)) return [];
  return content.filter(b => b.type === "chart" && b.title).map(b => b.title);
}

function collectUsedFormulasAndCharts(chapters) {
  const usedFormulas = [], usedCharts = [];
  for (const ch of chapters) {
    usedFormulas.push(...extractFormulasFromContent(ch.content));
    usedCharts.push(...extractChartTitlesFromContent(ch.content));
  }
  return {
    usedFormulas: [...new Set(usedFormulas)],
    usedCharts:   [...new Set(usedCharts)],
  };
}

module.exports = {
  outlineSystemPrompt, outlineUserPrompt, parseOutline,
  chapterSystemPrompt, chapterUserPrompt, parseChapter,
  wordsForPages,
  extractFormulasFromContent, extractChartTitlesFromContent, collectUsedFormulasAndCharts,
  // Yangi: normalizatsiya va o'xshashlik tekshiruvi
  normalizeFormula, formulaSignature,
  normalizeChartPurpose,
  normalizeParagraph, paragraphSimilarity,
  detectForbiddenIntroConclusion,
};

// ─── FORMULA NORMALIZATSIYASI ──────────────────────────────
// LaTeX o'zgaruvchi nomlari va format'idan qat'i nazar bir xil formulani aniqlash
function normalizeFormula(latex) {
  if (!latex) return "";
  let n = String(latex).toLowerCase();
  // LaTeX buyruqlarini olib tashlash
  n = n.replace(/\\(frac|cdot|times|sum|int|partial|nabla|sqrt|left|right|bigl|bigr|mathbf|mathrm|text|operatorname)\b/g, "");
  n = n.replace(/\\[a-z]+/g, "");          // boshqa buyruqlar
  // Unicode matematik operatorlar (· × ⋅ ÷)
  n = n.replace(/[·×⋅÷∗]/g, "");
  n = n.replace(/[{}\\,;:\s]/g, "");        // qavslar, bo'shliqlar
  n = n.replace(/[_^]/g, "");                // sub/super indekslar
  return n;
}

// Formula "imzosi" — konsept tushib qolsa ham operatorlar to'plami
function formulaSignature(latex) {
  if (!latex) return "";
  const n = normalizeFormula(latex);
  // Operatorlar va son turi (= + - * / ^ ∫ Σ)
  const ops = (n.match(/[=+\-*/^]/g) || []).sort().join("");
  const nums = (n.match(/\d+/g) || []).length;
  return `ops:${ops}|n:${nums}|len:${n.length}`;
}

// ─── CHART MAQSADI NORMALIZATSIYASI ─────────────────────────
// Grafik MA'NOSI bo'yicha tekshirish — sarlavhasi farq qilsa ham
function normalizeChartPurpose(chart) {
  if (!chart) return "";
  // Variable + chart type + labels + values diapazoni
  const labels = (chart.labels || []).map(l => String(l).toLowerCase().trim()).sort().join("|");
  const values = chart.values || [];
  const valRange = values.length ? `${Math.min(...values)}-${Math.max(...values)}` : "";
  const title = String(chart.title || "").toLowerCase().replace(/[^a-z0-9а-яўғҳ\s]/gi, "").trim();
  // 5 ta birinchi muhim so'z
  const titleWords = title.split(/\s+/).filter(w => w.length > 3).slice(0, 5).sort().join("|");
  return `t:${titleWords}|lbl:${labels}|rng:${valRange}|type:${chart.chartType||"bar"}`;
}

// ─── PARAGRAF O'XSHASHLIGI (mazmun darajasida) ──────────────
function normalizeParagraph(text) {
  if (!text) return "";
  return String(text).toLowerCase()
    .replace(/[.,;:!?"'`«»()\[\]{}—–-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Jaccard koeffitsienti (so'z to'plamlari bo'yicha)
function paragraphSimilarity(textA, textB) {
  const a = new Set(normalizeParagraph(textA).split(" ").filter(w => w.length > 4));
  const b = new Set(normalizeParagraph(textB).split(" ").filter(w => w.length > 4));
  if (a.size === 0 || b.size === 0) return 0;
  let intersect = 0;
  for (const w of a) if (b.has(w)) intersect++;
  const union = a.size + b.size - intersect;
  return union > 0 ? intersect / union : 0;
}

// ─── ASOSIY BOB ICHIDA KIRISH/XULOSA ANIQLASH ───────────────
function detectForbiddenIntroConclusion(content, role) {
  if (role === "introduction" || role === "conclusion") return [];
  if (!Array.isArray(content)) return [];
  const violations = [];
  const forbidden = /^(kirish|xulosa|yakun|umumlashtirish|introduction|conclusion)\b/i;
  content.forEach((item, i) => {
    if (item.type === "heading") {
      const t = String(item.text || "").replace(/^\d+(\.\d+)?\.\s*/, "").trim();
      if (forbidden.test(t)) violations.push({ idx: i, type: "heading", text: item.text });
    }
    if (item.type === "paragraph") {
      const txt = String(item.text || "");
      // Asosiy bob ichida "xulosa qilib aytganda" kabi iboralar
      if (/^(xulosa qilib aytganda|demak,? umuman olganda|umuman olganda|yakunda|xulosa o'rnida)/i.test(txt.trim())) {
        violations.push({ idx: i, type: "paragraph_conclusion_phrase", text: txt.slice(0, 80) });
      }
      // Kirish darajasidagi iboralar asosiy bob boshida
      if (i < 2 && /^(ushbu bo'lim|bu bo'limda biz|mavzuning dolzarbligi|ushbu ishning maqsadi)/i.test(txt.trim())) {
        violations.push({ idx: i, type: "paragraph_intro_phrase", text: txt.slice(0, 80) });
      }
    }
  });
  return violations;
}
