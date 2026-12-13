// Mustaqil ish sifati (2-bosqich): formulalar, chizmalar soni, havolalar,
// dastur tekshiruvi, bet soni va AI'siz qisqartirish.
process.env.MUSTAQIL_NO_SOFFICE = "1";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { parseLatex, latexToMath, LatexParseError } = require("../src/mustaqil/omml");
const {
  planDrawingCount, allocateDrawings, ensureDrawings, ensureCitations,
  qualityPass, syncHeadingNumbers,
} = require("../src/mustaqil/finalize");
const { estimatePages, trimParagraphs } = require("../src/mustaqil/pagefit");
const { renderDiagram } = require("../src/mustaqil/blocksxema");
const { renderChart } = require("../src/mustaqil/chart");
const { buildDocument, cleanCaption } = require("../src/mustaqil/builder");

const para = (n, word = "tahlil") => ({ type: "paragraph", text: Array(n).fill(word).join(" ") + "." });
const words = (n) => Array.from({ length: n }, (_, i) => `so'z${i % 37}`).join(" ");

// ── OMML ───────────────────────────────────────────────────
test("LaTeX formulalar Word tenglamasiga (OMML) aylanadi", () => {
  for (const l of [
    "\\eta = \\frac{P_{max}}{G \\cdot A} \\cdot 100\\%",
    "P(T_c) = P_{STC} \\left[1 + \\gamma \\left(T_c - 25\\right)\\right]",
    "W = \\sum_{i=1}^{n} P_i \\cdot \\Delta t",
    "\\sigma = \\sqrt{\\frac{1}{n}\\sum_{i=1}^{n}(x_i - \\overline{x})^2}",
    "f(x) = \\begin{cases} x^2, & x \\ge 0 \\\\ -x, & x < 0 \\end{cases}",
  ]) {
    const r = latexToMath(l);
    assert.ok(r.maths.length >= 1, l);
    assert.deepStrictEqual(r.warnings, [], l);
  }
  assert.strictEqual(latexToMath("a = b \\\\ c = d").maths.length, 2);
  assert.strictEqual(latexToMath("\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}").maths.length, 2);
});

test("buzilgan LaTeX xato beradi (rasm zaxirasiga o'tiladi)", () => {
  for (const bad of ["\\frac{a}{b", "a}", "\\left( x"]) {
    assert.throws(() => parseLatex(bad), LatexParseError, bad);
  }
});

test("hujjatga formula OMML bo'lib yoziladi va raqam o'ng chetda turadi", async () => {
  const JSZip = require("jszip");
  const spec = {
    meta: { title: "T", language: "o'zbek" },
    chapters: [{ id: "ch1", title: "Bo'lim", content: [{ type: "formula", number: 1, latex: "E = m c^2" }] }],
    references: [],
  };
  const buf = await buildDocument(spec, {});
  const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
  assert.match(xml, /<m:oMath>/);
  assert.match(xml, /\(1\)/);
});

// ── Chizmalar soni ─────────────────────────────────────────
test("reja sahifasida faqat asosiy bandlar bo'ladi, ichki bo'limlar yo'q", async () => {
  const JSZip = require("jszip");
  const spec = {
    meta: { title: "Mavzu", language: "o'zbek" },
    chapters: [
      { id: "intro", title: "Kirish", content: [para(20)] },
      { id: "ch1", title: "Nazariy asoslar", sections: [{ title: "Tushunchalar" }],
        content: [{ type: "heading", level: 2, text: "2.1. Tushunchalar" }, para(20),
                  { type: "heading", level: 2, text: "2.2. Usullar tahlili" }, para(20)] },
      { id: "ch2", title: "Amaliy qism", content: [{ type: "heading", level: 2, text: "3.1. Hisob-kitob" }, para(20)] },
      { id: "conclusion", title: "Xulosa", content: [para(20)] },
    ],
    references: [],
  };
  const buf = await buildDocument(spec, {});
  const xml = await (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
  const texts = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(m => m[1]);
  const start = texts.indexOf("REJA");
  assert.ok(start >= 0, "REJA sarlavhasi bor");
  const reja = texts.slice(start + 1, start + 7);
  assert.deepStrictEqual(reja, [
    "Kirish", "1. Nazariy asoslar", "2. Amaliy qism", "Xulosa", "Foydalanilgan adabiyotlar ro&apos;yxati", reja[5],
  ]);
  assert.ok(!/^\d+\.\d+\./.test(reja[5] || ""), "reja ichida 2.1. kabi band yo'q");
  // matndagi kichik sarlavhalar o'z joyida qoladi
  assert.ok(texts.includes("2.1. Tushunchalar"));
});

test("chizmalar soni hajmga bog'liq: ≤10 bet 3, 11–20 bet 4, >20 bet 5–6", () => {
  assert.strictEqual(planDrawingCount(8).max, 3);
  assert.strictEqual(planDrawingCount(10).max, 3);
  assert.strictEqual(planDrawingCount(11).max, 4);
  assert.strictEqual(planDrawingCount(20).max, 4);
  assert.strictEqual(planDrawingCount(21).max, 5);
  assert.strictEqual(planDrawingCount(35).max, 6);
});

test("outline'da grafik ko'p bo'lsa kamaytiriladi, qolgani blok-sxemaga beriladi", () => {
  const outline = { chapters: [
    { id: "intro" },
    { id: "ch1", chart_count: 3, chart_type: "bar" },
    { id: "ch2", chart_count: 1 },
    { id: "conclusion" },
  ] };
  const r = allocateDrawings(outline, 12);
  assert.strictEqual(r.target, 4);
  assert.strictEqual(r.charts + r.diagrams, 4);
  assert.strictEqual(outline.chapters[1].chart_count, 1);
  assert.strictEqual(outline.chapters[1].diagram_count + outline.chapters[2].diagram_count, 2);
});

test("chizma yetmasa qo'shiladi, ortiqchasi olib tashlanadi; kirish/xulosada chizma bo'lmaydi", () => {
  const table = { type: "table", caption: "1-jadval. Ko'rsatkichlar", headers: ["Ko'rsatkich", "Qiymat"], rows: [["A", "12"], ["B", "15,5"], ["C", "9"]] };
  const mk = () => [
    { id: "intro", title: "Kirish", content: [para(20), { type: "chart", chartType: "bar", title: "x", labels: ["a", "b"], values: [1, 2] }] },
    { id: "ch1", title: "Asosiy", content: [{ type: "heading", level: 2, text: "1.1. A" }, para(30), para(30), { type: "heading", level: 2, text: "1.2. B" }, para(30)] },
    { id: "ch2", title: "Amaliy", content: [{ type: "heading", level: 2, text: "2.1. C" }, para(30), { type: "chart", chartType: "line", title: "y", labels: ["1", "2", "3"], values: [1, 2, 3] }, JSON.parse(JSON.stringify(table)), para(30)] },
    { id: "conclusion", title: "Xulosa", content: [para(20)] },
  ];
  const few = mk();
  const logs = [];
  assert.strictEqual(ensureDrawings(few, 10, (m) => logs.push(m)), 3);
  assert.ok(!few[0].content.some((c) => c.type === "chart"), "kirishdagi grafik olib tashlanadi");
  assert.ok(few[1].content.some((c) => c.type === "diagram" && c._auto), "bo'limlardan tuzilma sxemasi");
  assert.ok(few[2].content.some((c) => c.type === "chart" && c._auto && c.values[1] === 15.5), "jadvaldan grafik");

  const many = mk();
  for (let i = 0; i < 6; i++) many[1].content.push({ type: "diagram", layout: "chain", title: "s" + i, nodes: [{ text: "a" }, { text: "b" }, { text: "c" }] });
  assert.strictEqual(ensureDrawings(many, 10, () => {}), 3);
  assert.strictEqual(ensureDrawings(mk(), 25, () => {}) <= 5, true);
});

// ── Havolalar ──────────────────────────────────────────────
test("har bobda [n] havola bo'ladi, mavjud bo'lmagan raqamlar olib tashlanadi", () => {
  const chapters = [
    { id: "intro", content: [para(40)] },
    { id: "ch1", content: [{ type: "paragraph", text: "Natija yaxshi [9]." }, para(40), para(40)] },
    { id: "conclusion", content: [para(40)] },
  ];
  const r = ensureCitations(chapters, 3);
  const all = chapters.flatMap((c) => c.content).map((c) => c.text).join(" ");
  assert.ok(!/\[9\]/.test(all), "ro'yxatda yo'q raqam qolmaydi");
  assert.ok((chapters[1].content.map((c) => c.text).join(" ").match(/\[\d/g) || []).length >= 2);
  assert.ok(!/\[\d/.test(chapters[2].content[0].text), "xulosaga havola qo'shilmaydi");
  assert.ok(r.added >= 2);
});

// ── Dastur tekshiruvi ──────────────────────────────────────
test("tekshiruv: takror paragraf, bo'sh bo'lim, markdown, kirillcha va buzuq formula tuzatiladi", () => {
  const dup = "Bu paragraf ikki marta takrorlangan matn bo'lib, tekshiruv uni aniqlashi kerak, chunki u hech qanday yangi fikr bermaydi.";
  const chapters = [
    { id: "ch1", content: [
      { type: "paragraph", text: dup },
      { type: "paragraph", text: dup },
      { type: "heading", level: 2, text: "1.1. Bo'sh bo'lim" },
      { type: "heading", level: 2, text: "1.2. To'liq bo'lim" },
      { type: "paragraph", text: "**Muhim** natija ${x} olindi." },
      { type: "paragraph", text: "Ўзбекистонда энергия тежаш муҳим." },
      { type: "formula", latex: "\\frac{a}{b" },
    ] },
  ];
  const r = qualityPass(chapters, "o'zbek", () => {});
  const c = chapters[0].content;
  assert.strictEqual(r.duplicates, 1);
  assert.strictEqual(r.emptySections, 1);
  assert.ok(!c.some((x) => x.text === "1.1. Bo'sh bo'lim"));
  assert.ok(c.some((x) => x.text === "Muhim natija olindi."));
  assert.ok(c.some((x) => /O'zbekistonda energiya/.test(x.text || "")));
  assert.ok(r.formulaFixed + r.formulaDropped === 1);
});

test("kichik bo'lim raqamlari reja bilan bir xil bo'ladi (faqat rejalar raqamlanadi)", () => {
  const chapters = [
    { id: "intro", content: [] },
    { id: "ch1", content: [{ type: "heading", level: 2, text: "1.1. Birinchi" }, { type: "heading", level: 2, text: "Ikkinchi" }] },
    { id: "ch2", content: [{ type: "heading", level: 2, text: "2.1. Uchinchi" }] },
    { id: "conclusion", content: [] },
  ];
  syncHeadingNumbers(chapters);
  assert.deepStrictEqual(chapters[1].content.map((h) => h.text), ["1.1. Birinchi", "1.2. Ikkinchi"]);
  assert.strictEqual(chapters[2].content[0].text, "2.1. Uchinchi");
});

test("rasm nomidagi ortiqcha '3-rasm.' prefiksi olib tashlanadi", () => {
  assert.strictEqual(cleanCaption("3-rasm. Quvvat grafigi"), "Quvvat grafigi");
  assert.strictEqual(cleanCaption("Рисунок 2. График"), "График");
});

// ── Chizmalar ──────────────────────────────────────────────
test("grafik va blok-sxemalar PNG bo'lib chiziladi", async () => {
  const items = [
    renderChart({ chartType: "bar", labels: ["A", "B", "C"], values: [3, 5, 2], unit: "%" }),
    renderChart({ chartType: "line", labels: ["1", "2", "3"], values: [1, 4, 9] }),
    renderChart({ chartType: "pie", labels: ["A", "B", "C"], values: [50, 30, 20] }),
    renderDiagram({ layout: "flow", nodes: [{ text: "Boshlash", kind: "start" }, { text: "Shart?", kind: "decision", no: 0 }, { text: "Tugash", kind: "end" }] }),
    renderDiagram({ layout: "chain", nodes: [{ text: "A" }, { text: "B" }, { text: "C" }] }),
    renderDiagram({ layout: "structure", root: "Tizim", nodes: [{ text: "Qism", items: ["band"] }, { text: "Qism 2" }] }),
  ];
  for (const p of items) {
    const r = await p;
    assert.ok(r && r.buf && r.buf.length > 1000);
    assert.strictEqual(r.buf.slice(1, 4).toString(), "PNG");
    assert.ok(r.width > 0 && r.height > 0);
  }
});

// ── Bet soni ───────────────────────────────────────────────
test("bet soni matn hajmi bilan o'sadi, qisqartirish AI'siz ishlaydi", () => {
  const mk = (n) => ({
    meta: { title: "T" }, references: ["a"],
    chapters: [
      { id: "intro", title: "Kirish", content: [{ type: "paragraph", text: words(150) }] },
      { id: "ch1", title: "Asosiy", content: Array.from({ length: n }, (_, i) => ({ type: "paragraph", text: words(120 + i) })) },
      { id: "conclusion", title: "Xulosa", content: [{ type: "paragraph", text: words(150) }] },
    ],
  });
  const small = estimatePages(mk(10));
  const big = estimatePages(mk(40));
  assert.ok(big > small + 5, `${small} → ${big}`);
  const spec = mk(40);
  const removed = trimParagraphs(spec.chapters, 1500);
  assert.ok(removed >= 1500);
  assert.ok(estimatePages(spec) < big);
  assert.ok(spec.chapters[1].content.length > 0);
});

// ── To'liq oqim (AI o'rnida tayyor javoblar) ──────────────
test("to'liq oqim: qisqa chiqsa faqat BITTA qo'shimcha so'rov, chizma va havolalar joyida", async () => {
  const { generateMustaqilIsh } = require("../src/mustaqil/generate");
  const { outlineSystemPrompt } = require("../src/mustaqil/prompt");
  const outline = {
    meta: { title: "Boshqa nom" },
    chapters: [
      { id: "intro", title: "Kirish", word_target: 200 },
      { id: "ch1", title: "Nazariya", word_target: 600, chart_count: 1, chart_type: "bar",
        sections: [{ title: "Asoslar" }, { title: "Usullar" }, { title: "Amaliy natijalar" }] },
      { id: "conclusion", title: "Xulosa", word_target: 200 },
    ],
    references: ["1. Muallif A. (2020). Kitob.", { authors: ["Muallif B."], year: 2021, title: "Maqola", journal: "Jurnal" }],
  };
  const chapters = {
    intro: [{ type: "heading", level: 2, text: "1.1. Maqsad va vazifalar" }, { type: "paragraph", text: words(120) }],
    ch1_2: [{ type: "heading", level: 2, text: "Usullar tavsifi" }, { type: "paragraph", text: words(130) }],
    ch1_3: [{ type: "paragraph", text: words(130) }],
    ch1_1: [
      { type: "heading", level: 2, text: "1.1. Asoslar" },
      { type: "paragraph", text: words(130) },
      { type: "diagram", layout: "chain", title: "Jarayon", nodes: [{ text: "Kirish" }, { text: "Ishlov" }, { text: "Natija" }] },
      { type: "heading", level: 2, text: "1.2. Tahlil" },
      { type: "formula", latex: "E = m c^2" },
      { type: "chart", chartType: "bar", title: "Grafik", labels: ["A", "B"], values: [1, 2] },
      { type: "paragraph", text: words(125) },
    ],
    conclusion: [{ type: "heading", level: 2, text: "Asosiy natijalar" }, { type: "paragraph", text: words(110) }],
  };
  const calls = [];
  const realFetch = global.fetch;
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    const user = body.messages[0].content;
    let reply;
    if (body.system === outlineSystemPrompt()) { calls.push("outline"); reply = outline; }
    else if (/"additions"/.test(user)) {
      calls.push("expand");
      reply = { additions: [{ chapter_id: "ch1_1", section: "Asoslar", paragraphs: [words(130), words(128)] }] };
    } else {
      const id = (user.match(/"chapter_id":\s*"([^"]+)"/) || [])[1];
      calls.push("ch:" + id);
      reply = { chapter_id: id, content: JSON.parse(JSON.stringify(chapters[id])) };
    }
    const text = JSON.stringify(reply);
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }), text: async () => text };
  };
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mi-")), "ish.docx");
  const prog = [];
  try {
    const r = await generateMustaqilIsh({
      topic: "Sinov mavzusi", pages: 10, language: "o'zbek", studentName: "Ali Valiyev",
      llm: { provider: "anthropic", anthropicKey: "stub" }, outFile: out,
      onProgress: (p, phase) => prog.push([p, phase]),
    });
    assert.ok(fs.existsSync(out));
    assert.ok(prog.length >= 4, "jarayon bosqichlari xabar qilinadi");
    assert.ok(prog.every(([p], i) => i === 0 || p >= prog[i - 1][0]), "foiz faqat oshadi");
    assert.ok(prog.some(([, ph]) => /Boblar yozilmoqda/.test(ph)) && prog.at(-1)[0] < 100);
    assert.strictEqual(r.title, "Sinov mavzusi", "mavzu aynan buyurtmadagidek");
    assert.strictEqual(calls.filter((c) => c === "expand").length, 1, "qo'shimcha so'rov ko'pi bilan bitta");
    assert.strictEqual(calls.filter((c) => c === "outline").length, 1);
    const JSZip = require("jszip");
    const xml = await (await JSZip.loadAsync(fs.readFileSync(out))).file("word/document.xml").async("string");
    const text = xml.replace(/<[^>]+>/g, " ");
    assert.match(xml, /<m:oMath>/, "formula OMML");
    assert.strictEqual((text.match(/\d-rasm\./g) || []).length, 3, "10 betga 3 ta chizma");
    assert.match(text, /\[1\]|\[2\]/, "matnda havola bor");
    assert.match(text, /Ali Valiyev/);
    // Reja: Kirish, 1-3 rejalar, Xulosa, adabiyotlar — faqat rejalar raqamlangan
    const texts = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
    const i0 = texts.indexOf("REJA");
    assert.deepStrictEqual(texts.slice(i0 + 1, i0 + 7), [
      "Kirish", "1. Nazariya", "2. Usullar", "3. Amaliy natijalar", "Xulosa", "Foydalanilgan adabiyotlar ro&apos;yxati",
    ]);
    // Kirish va Xulosada ichki sarlavha yo'q; rejalar ichida 1.1., 2.1. ...
    assert.ok(!texts.includes("1.1. Maqsad va vazifalar") && !texts.includes("Maqsad va vazifalar"));
    assert.ok(!texts.includes("Asosiy natijalar"));
    assert.ok(texts.includes("1.1. Asoslar") && texts.includes("2.1. Usullar tavsifi"));
    assert.ok(!/object Object/.test(text), "adabiyot obyekt bo'lsa ham matn bo'ladi");
    assert.match(text, /Muallif B\. \(2021\)\. Maqola\. Jurnal\./);
  } finally {
    global.fetch = realFetch;
  }
});

// ── Reja tuzilmasi ─────────────────────────────────────────
test("rejalar kamida 3 ta: bitta rejaning kichik bo'limlari alohida rejalarga bo'linadi", () => {
  const { ensureMainChapters } = require("../src/mustaqil/finalize");
  const o = { chapters: [
    { id: "intro", title: "Kirish" },
    { id: "ch1", title: "Populyatsiya", word_target: 1500, formula_count: 2,
      sections: [{ title: "A" }, { title: "B" }, { title: "C" }, { title: "D" }, { title: "E" }] },
    { id: "conclusion", title: "Xulosa" },
  ] };
  assert.strictEqual(ensureMainChapters(o, 3), 3);
  const mains = o.chapters.filter((c) => c.id !== "intro" && c.id !== "conclusion");
  assert.deepStrictEqual(mains.map((c) => c.title), ["Populyatsiya", "C", "E"]);
  assert.deepStrictEqual(mains.map((c) => c.sections.map((x) => x.title)), [["A", "B"], ["D"], []]);
  assert.strictEqual(mains[0].formula_count, 2);
  assert.strictEqual(mains[1].formula_count, 0, "formula rejasi faqat birinchi qismda qoladi");
  assert.strictEqual(o.chapters[0].id, "intro");
  assert.strictEqual(o.chapters.at(-1).id, "conclusion");
  // bo'linadigan kichik bo'lim bo'lmasa — o'zgarmaydi
  const o2 = { chapters: [{ id: "intro" }, { id: "ch1", title: "X", sections: [{ title: "A" }] }, { id: "conclusion" }] };
  assert.strictEqual(ensureMainChapters(o2, 3), 1);
});

test("Kirish va Xulosadagi ichki sarlavhalar olib tashlanadi, matn qoladi", () => {
  const { flattenIntroConclusion } = require("../src/mustaqil/finalize");
  const chapters = [
    { id: "intro", content: [{ type: "heading", level: 2, text: "1.1. Maqsad" }, { type: "paragraph", text: "Matn" }] },
    { id: "ch1", content: [{ type: "heading", level: 2, text: "1.1. Asos" }] },
    { id: "conclusion", content: [{ type: "heading", level: 2, text: "Natijalar" }, { type: "paragraph", text: "Yakun" }] },
  ];
  assert.strictEqual(flattenIntroConclusion(chapters), 2);
  assert.deepStrictEqual(chapters[0].content, [{ type: "paragraph", text: "Matn" }]);
  assert.deepStrictEqual(chapters[2].content, [{ type: "paragraph", text: "Yakun" }]);
  assert.strictEqual(chapters[1].content.length, 1, "asosiy rejaga tegilmaydi");
});

test("obyekt ko'rinishidagi adabiyot matnga aylanadi ([object Object] emas)", () => {
  const { formatReference } = require("../src/mustaqil/finalize");
  assert.strictEqual(
    formatReference({ authors: ["Smith, J.", "Doe, A."], year: 2020, title: "Rabbit populations", journal: "Ecology", volume: 12, issue: 3, pages: "1-10", doi: "10.1/x" }),
    "Smith, J., Doe, A. (2020). Rabbit populations. Ecology, 12(3), 1-10. https://doi.org/10.1/x");
  assert.strictEqual(formatReference({ text: "Ali V. (2019). Kitob." }), "Ali V. (2019). Kitob.");
  assert.strictEqual(formatReference("  Oddiy  "), "Oddiy");
});

test("jadval/rasm nomidagi 'N-jadval.' takrori va 'BOB:' olib tashlanadi", () => {
  assert.strictEqual(cleanCaption("1-jadval. N-jadval. Quyonlar soni"), "Quyonlar soni");
  assert.strictEqual(cleanCaption("Rasm nomi bu"), "Rasm nomi bu");
  assert.strictEqual(cleanCaption("Рисунок 3 — График"), "График");
});

test("rejalar soni kam va bo'lib bo'lmasa reja bir marta qayta so'raladi", async () => {
  const { generateMustaqilIsh } = require("../src/mustaqil/generate");
  const { outlineSystemPrompt } = require("../src/mustaqil/prompt");
  const bad = { meta: {}, chapters: [
    { id: "intro", title: "Kirish", word_target: 200 },
    { id: "ch1", title: "Yagona", word_target: 600, sections: [{ title: "A" }] },
    { id: "conclusion", title: "Xulosa", word_target: 200 },
  ], references: ["Kitob"] };
  const good = { meta: {}, chapters: [
    { id: "intro", title: "Kirish", word_target: 200 },
    { id: "ch1", title: "Birinchi reja", word_target: 300 },
    { id: "ch2", title: "Ikkinchi reja", word_target: 300 },
    { id: "ch3", title: "Uchinchi reja", word_target: 300 },
    { id: "conclusion", title: "Xulosa", word_target: 200 },
  ], references: ["Kitob"] };
  let outlines = 0;
  const realFetch = global.fetch;
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    const user = body.messages[0].content;
    let reply;
    if (body.system === outlineSystemPrompt()) reply = outlines++ === 0 ? bad : good;
    else if (/"additions"/.test(user)) reply = { additions: [] };
    else {
      const id = (user.match(/"chapter_id":\s*"([^"]+)"/) || [])[1];
      reply = { chapter_id: id, content: [{ type: "paragraph", text: words(200) }] };
    }
    const text = JSON.stringify(reply);
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }), text: async () => text };
  };
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mi-")), "ish.docx");
  try {
    await generateMustaqilIsh({ topic: "T", pages: 8, language: "o'zbek",
      llm: { provider: "anthropic", anthropicKey: "stub" }, outFile: out });
    assert.strictEqual(outlines, 2, "reja ko'pi bilan bir marta qayta so'raladi");
    const JSZip = require("jszip");
    const xml = await (await JSZip.loadAsync(fs.readFileSync(out))).file("word/document.xml").async("string");
    assert.match(xml, /3\. Uchinchi reja/);
  } finally {
    global.fetch = realFetch;
  }
});

test("adabiyot: ichki obyekt mualliflar, JSON matn va takrorlar to'g'ri chiqadi", () => {
  const { formatReference, dedupeReferences } = require("../src/mustaqil/finalize");
  const a = formatReference({ authors: [{ family: "Karimov", given: "A." }, { name: "Smith J." }], year: 2020, title: "Ekologiya", publisher: "Fan" });
  assert.equal(a, "Karimov, A., Smith J. (2020). Ekologiya. Fan.");
  assert.ok(!/object Object/.test(a));
  const j = formatReference('{"author":"Aliyev B.","year":2019,"title":"Quyonlar","journal":"Biologiya","volume":3,"issue":2,"pages":"10-15"}');
  assert.equal(j, "Aliyev B. (2019). Quyonlar. Biologiya, 3(2), 10-15.");
  assert.equal(formatReference("[object Object]"), "");
  const d = dedupeReferences(["Aliyev B. (2019). Quyonlar.", "aliyev b (2019) quyonlar", "", "Boshqa C. (2021). Kitob."]);
  assert.deepEqual(d, ["Aliyev B. (2019). Quyonlar.", "Boshqa C. (2021). Kitob."]);
});

test("adabiyot: bob so'rovida AI manbalarning haqiqiy nomini ko'radi", () => {
  const { chapterUserPrompt } = require("../src/mustaqil/prompt");
  const outline = { meta: { title: "T" }, chapters: [{ id: "intro", title: "Kirish", sections: [] }, { id: "ch1", title: "A", sections: [] }, { id: "conclusion", title: "Xulosa", sections: [] }],
    references: [{ author: "Karimov A.", year: 2020, title: "Kitob", publisher: "Fan" }] };
  const p = chapterUserPrompt({ outline, chapter: outline.chapters[1], language: "uz", chapterIndex: 1, totalChapters: 3 });
  assert.ok(p.includes("[1] Karimov A. (2020). Kitob. Fan."));
  assert.ok(!p.includes("object Object"));
});
