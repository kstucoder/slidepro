// test/til-va-hajm.test.js
// 1) Rus/ingliz tilidagi taqdimot va mustaqil ishda o'zbekcha matn qolmasligi
// 2) Mustaqil ish hajmi so'ralgan bet soniga mos (so'ralgan ≤ bet ≤ so'ralgan + 2)
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const lang = require("../src/lang-check");

const uzPara = "Kimyoviy texnologiya jarayonlarida reaksiya tezligi harorat va bosimga bog'liq bo'lib, bu omillar mahsulot sifatiga bevosita ta'sir qiladi hamda ishlab chiqarish samaradorligini belgilaydi.";
const ruPara = "В химической технологии скорость реакции зависит от температуры и давления, и эти факторы напрямую влияют на качество продукции и эффективность производства.";
const enPara = "In chemical engineering the reaction rate depends on temperature and pressure, and these factors directly affect product quality and production efficiency.";

// ── Til aniqlash ───────────────────────────────────────────
test("til aniqlash: o'zbek, rus va ingliz matnlari ajratiladi", () => {
  assert.strictEqual(lang.detect(uzPara), "uz");
  assert.strictEqual(lang.detect(ruPara), "ru");
  assert.strictEqual(lang.detect(enPara), "en");
  assert.strictEqual(lang.detect("Dolzarblik va muammo: samaradorlik hamda barqarorlik talabi"), "uz");
  assert.strictEqual(lang.detect("Chemical Process Design and Integration"), "en");
  assert.strictEqual(lang.detect("Issiqlik almashinuvi"), "uz");
  assert.strictEqual(lang.detect("92%"), null, "raqam tilga kirmaydi");
  assert.ok(lang.isWrong([uzPara, uzPara, ruPara], "rus"));
  assert.ok(!lang.isWrong([ruPara, ruPara, "SCADA", "92%"], "rus"));
  assert.ok(!lang.isWrong([uzPara], "o'zbek"), "o'zbek ishda tekshiruv yo'q");
  assert.match(lang.rule("ingliz", "Kimyo texnologiya"), /ONLY in English/);
  assert.match(lang.rule("rus", "Kimyo texnologiya"), /ТОЛЬКО на русском/);
  assert.strictEqual(lang.rule("o'zbek", "x"), "");
});

// ── Taqdimot ───────────────────────────────────────────────
test("taqdimot: promptlar qat'iy til talabi bilan, birlik namunasi o'zbekcha emas", () => {
  const { outlineUserPrompt, slideUserPrompt, layoutSchema } = require("../src/generator/prompt2");
  const o = outlineUserPrompt({ topic: "Kimyo texnologiya", contentSlides: 6, language: "rus" });
  assert.match(o, /ТОЛЬКО на русском/);
  assert.match(o, /tarjimasi/);
  const s = slideUserPrompt({ slide: { n: 1, title: "Введение", layout: "metrics", brief: "..." }, outline: {}, topic: "Kimyo texnologiya", language: "ingliz" });
  assert.match(s, /ONLY in English/);
  assert.ok(!/"kun"/.test(layoutSchema("metrics")));
  const u = outlineUserPrompt({ topic: "Kimyo texnologiya", contentSlides: 6, language: "o'zbek" });
  assert.ok(!/ТОЛЬКО|ONLY/.test(u), "o'zbek taqdimot prompti o'zgarmagan");
});

test("taqdimot: titul nomi tanlangan tilda, birlik ikki marta yozilmaydi", () => {
  const { ensureStructure } = require("../src/generator/llm");
  const { unitSuffix } = require("../src/generator/layouts");
  const ru = { title: "Химическая технология", slides: [{ layout: "feature-grid", title: "Введение" }, { layout: "conclusion", title: "x" }] };
  ensureStructure(ru, "Kimyo texnologiya", "rus");
  assert.strictEqual(ru.slides[0].title, "Химическая технология");
  const bad = { title: "Kimyo texnologiyasi asoslari", slides: [{ layout: "feature-grid", title: "x" }] };
  ensureStructure(bad, "Kimyo texnologiya", "rus");
  assert.strictEqual(bad.slides[0].title, "Kimyo texnologiya", "tarjima bo'lmasa — buyurtmadagi mavzu");
  const uz = { title: "Boshqa nom", slides: [{ layout: "feature-grid", title: "x" }] };
  ensureStructure(uz, "Kimyo texnologiya", "o'zbek");
  assert.strictEqual(uz.slides[0].title, "Kimyo texnologiya", "o'zbek tilida mavzu aynan qoladi");
  assert.strictEqual(unitSuffix("92%", "%"), "");
  assert.strictEqual(unitSuffix("92", "%"), " %");
  assert.strictEqual(unitSuffix("3x", "x"), "");
});

test("taqdimot: o'zbekcha chiqqan reja va slayd faqat bir marta qayta so'raladi", async () => {
  const { generateSpecParallel } = require("../src/generator/llm2");
  const { outlineSystemPrompt } = require("../src/generator/prompt2");
  const uzOutline = { title: "Kimyo texnologiya", slides: [
    { n: 1, title: "Dolzarblik va muammo", layout: "feature-grid", brief: "Sanoatda samaradorlik va barqarorlik talabi" },
    { n: 2, title: "Xulosa va tavsiyalar", layout: "conclusion", brief: "Asosiy natijalar va takliflar" },
  ], references: [] };
  const ruOutline = { title: "Химическая технология", slides: [
    { n: 1, title: "Актуальность и проблема", layout: "feature-grid", brief: "Требования к эффективности и устойчивости в промышленности" },
    { n: 2, title: "Выводы и рекомендации", layout: "conclusion", brief: "Основные результаты и предложения" },
  ], references: [] };
  const uzSlide = { layout: "feature-grid", title: "Dolzarblik va muammo", intro: uzPara, items: [{ title: "Reaktor tanlash", desc: uzPara }, { title: "Issiqlik almashinuvi", desc: uzPara }] };
  const ruSlide = { layout: "feature-grid", title: "Актуальность и проблема", intro: ruPara, items: [{ title: "Выбор реактора", desc: ruPara }, { title: "Теплообмен", desc: ruPara }] };
  const ruConcl = { layout: "conclusion", title: "Выводы", summary: ruPara, points: [{ text: ruPara }] };
  let outlineCalls = 0, slideCalls = 0;
  const realFetch = global.fetch;
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    const user = body.messages[0].content;
    let reply;
    if (body.system === outlineSystemPrompt()) { outlineCalls++; reply = outlineCalls === 1 ? uzOutline : ruOutline; }
    else {
      slideCalls++;
      if (/Layout: conclusion/.test(user)) reply = ruConcl;
      else reply = /Актуальность/.test(user) && slideCalls <= 2 ? uzSlide : ruSlide;
    }
    const text = JSON.stringify(reply);
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }), text: async () => text };
  };
  try {
    const { spec } = await generateSpecParallel({ topic: "Kimyo texnologiya", slides: 5, language: "rus", provider: "anthropic", anthropicKey: "stub" });
    assert.strictEqual(outlineCalls, 2, "reja bir marta qayta so'raldi");
    assert.strictEqual(spec.title, "Химическая технология");
    assert.deepStrictEqual(spec.slides.map((s) => s.title), ["Актуальность и проблема", "Выводы"]);
    assert.ok(!lang.isWrong(lang.stringsOf(spec.slides), "rus"), "slaydlarda o'zbekcha qolmadi");
    assert.ok(slideCalls <= 4, "ortiqcha so'rov yo'q: " + slideCalls);
  } finally { global.fetch = realFetch; }
});

// ── Mustaqil ish: til ──────────────────────────────────────
test("mustaqil ish: avtomatik chizma nomlari tanlangan tilda", () => {
  const { structuralDiagram, chartFromTable } = require("../src/mustaqil/finalize");
  const ch = { title: "Теплообмен", content: [{ type: "heading", level: 2, text: "1.1. Основы" }, { type: "heading", level: 2, text: "1.2. Методы" }] };
  assert.strictEqual(structuralDiagram(ch, "rus").title, "Структура: Теплообмен");
  assert.strictEqual(structuralDiagram({ ...ch, title: "Heat transfer" }, "ingliz").title, "Structure of Heat transfer");
  assert.strictEqual(structuralDiagram({ ...ch, title: "Issiqlik" }).title, "Issiqlik tarkibi");
  const t = { headers: ["", "Value"], rows: [["A", "1"], ["B", "2"], ["C", "3"]] };
  assert.match(chartFromTable(t, "ingliz").title, /^Table data/);
  assert.match(chartFromTable(t, "rus").title, /^Данные таблицы/);
});

test("mustaqil ish (rus): o'zbekcha reja va bob qayta so'raladi, muqovada tarjima qilingan mavzu", async () => {
  const { generateMustaqilIsh } = require("../src/mustaqil/generate");
  const { outlineSystemPrompt } = require("../src/mustaqil/prompt");
  const mk = (title, secs) => ({
    meta: { title },
    chapters: [
      { id: "intro", title: "Введение", word_target: 150 },
      ...secs.map((t, i) => ({ id: "ch" + (i + 1), title: t, word_target: 300, sections: [{ title: t + " A" }, { title: t + " B" }] })),
      { id: "conclusion", title: "Заключение", word_target: 150 },
    ],
    references: ["Иванов И. И. (2020). Химическая технология. Москва: Химия."],
  });
  const uzOutline = mk("Kimyo texnologiya", ["Reaksiya kinetikasi asoslari", "Issiqlik almashinuvi jarayoni", "Jarayonni boshqarish tizimi"]);
  const ruOutline = mk("Химическая технология", ["Основы кинетики реакций", "Процессы теплообмена", "Управление процессом"]);
  const RU = {
    ch1: ["Скорость реакции определяется энергией активации и температурой процесса, что подтверждают кинетические измерения.", "Константа скорости растёт экспоненциально, поэтому контроль нагрева важен для селективности."],
    ch2: ["Теплообменники рекуперируют энергию горячих потоков и снижают расход пара на заводе.", "Загрязнение поверхностей уменьшает коэффициент теплопередачи и требует регулярной очистки."],
    ch3: ["Регуляторы поддерживают заданные параметры, а датчики передают сигналы в систему управления.", "Модель объекта позволяет прогнозировать отклонения и заранее менять режим работы установки."],
    intro: ["Работа посвящена основным процессам химической отрасли и их значению для экономики страны.", "Цель исследования состоит в анализе ключевых методов и выборе эффективных решений."],
    conclusion: ["Проведённый анализ показал связь кинетики, теплообмена и управления в единой системе.", "Полученные выводы можно использовать при проектировании новых производственных линий."],
  };
  const ruContent = (h) => [
    { type: "heading", level: 2, text: "Основные положения раздела" }, { type: "paragraph", text: RU[h][0] + " " + RU[h][1] },
    { type: "heading", level: 2, text: "Методы и результаты раздела" }, { type: "paragraph", text: RU[h][1] + " " + RU[h][0] },
  ];
  const uzContent = [
    { type: "heading", level: 2, text: "Asosiy tushunchalar" }, { type: "paragraph", text: (uzPara + " ").repeat(4) },
    { type: "heading", level: 2, text: "Usullar tahlili" }, { type: "paragraph", text: (uzPara + " ").repeat(4) },
  ];
  let outlineCalls = 0;
  const chCalls = {};
  const realFetch = global.fetch;
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    const user = body.messages[0].content;
    let reply;
    if (body.system === outlineSystemPrompt()) { outlineCalls++; reply = outlineCalls === 1 ? uzOutline : ruOutline; }
    else if (/"additions"/.test(user)) reply = { additions: [] };
    else {
      const id = (user.match(/"chapter_id":\s*"([^"]+)"/) || [])[1];
      chCalls[id] = (chCalls[id] || 0) + 1;
      // 2-bob birinchi urinishda o'zbekcha yozilgan
      const content = id === "ch2" && chCalls[id] === 1 ? uzContent : ruContent(id);
      reply = { chapter_id: id, content: JSON.parse(JSON.stringify(content)) };
    }
    const text = JSON.stringify(reply);
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }), text: async () => text };
  };
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mi-ru-")), "ish.docx");
  try {
    const r = await generateMustaqilIsh({
      topic: "Kimyo texnologiya", pages: 10, language: "rus", studentName: "Ali Valiyev",
      llm: { provider: "anthropic", anthropicKey: "stub" }, outFile: out,
    });
    assert.strictEqual(outlineCalls, 2, "reja bir marta qayta so'raldi");
    assert.strictEqual(chCalls.ch2, 2, "o'zbekcha bob bir marta qayta so'raldi");
    assert.strictEqual(chCalls.ch1, 1, "to'g'ri bob qayta so'ralmaydi");
    assert.strictEqual(r.title, "Химическая технология");
    const JSZip = require("jszip");
    const xml = await (await JSZip.loadAsync(fs.readFileSync(out))).file("word/document.xml").async("string");
    const text = xml.replace(/<[^>]+>/g, " ");
    assert.match(text, /Химическая технология/);
    assert.ok(!/tarkibi|Jadval ma|Asosiy tushunchalar|Usullar tahlili/.test(text), "hujjatda o'zbekcha qolmadi");
    assert.match(text, /ПЛАН/);
  } finally { global.fetch = realFetch; }
});

// ── Mustaqil ish: hajm ─────────────────────────────────────
test("so'z hajmi bet soniga mos: 10 bet uchun ~1250 so'z (avval 2100 edi)", () => {
  const { wordsForPages } = require("../src/mustaqil/prompt");
  const w10 = wordsForPages(10);
  assert.ok(w10 >= 1000 && w10 <= 1400, String(w10));
  assert.ok(wordsForPages(20) < 4600 && wordsForPages(20) > wordsForPages(15));
});

// 758-buyurtmaga o'xshash: har bo'limda paragraf + media, 7 formula, 3 jadval, 3 grafik
function bigSpec() {
  const p = (n) => ({ type: "paragraph", text: Array.from({ length: n }, (_, i) => (i % 9 === 8 ? "tahlil." : "so'z" + (i % 23))).join(" ").replace(/\.?$/, ".") });
  const sec = (t, media) => [{ type: "heading", level: 2, text: t }, p(90), ...media, p(90)];
  const F = () => ({ type: "formula", latex: "r = k \\exp\\left(-\\frac{E_a}{R T}\\right)" });
  const T = () => ({ type: "table", caption: "Jadval", headers: ["A", "B", "C"], rows: [["x", "1", "2"], ["y", "3", "4"], ["z", "5", "6"]] });
  const C = (n) => ({ type: "chart", chartType: "bar", title: "Grafik " + n, labels: ["A", "B", "C"], values: [1, 2, 3], number: n });
  return {
    meta: { title: "Sinov", language: "o'zbek" },
    references: ["Muallif A. (2020). Kitob."],
    chapters: [
      { id: "intro", title: "Kirish", content: [p(110), p(110), p(105), p(110), p(108)] },
      { id: "c1", title: "Birinchi", content: [p(90), ...sec("1.1. A", [F()]), ...sec("1.2. B", [C(1)]), ...sec("1.3. C", [F(), T()])] },
      { id: "c2", title: "Ikkinchi", content: [...sec("2.1. A", [F()]), ...sec("2.2. B", [F(), C(2)]), ...sec("2.3. C", [T()])] },
      { id: "c3", title: "Uchinchi", content: [p(70), ...sec("3.1. A", [F()]), ...sec("3.2. B", [F()]), ...sec("3.3. C", [F(), C(3), T()])] },
      { id: "conclusion", title: "Xulosa", content: [p(91), p(91), p(94), p(86)] },
    ],
  };
}

test("hajmga moslash: 10 bet so'ralganda 20 betlik hujjat 10–12 betga keladi, chizmalarga tegilmaydi", async () => {
  const { estimatePages, fitToPages, WORDS_PER_FULL_PAGE } = require("../src/mustaqil/pagefit");
  const spec = bigSpec();
  const media = new Map([["c_1", { height: 253 }], ["c_2", { height: 260 }], ["c_3", { height: 239 }]]);
  const before = estimatePages(spec, media);
  assert.ok(before >= 15, "boshlang'ich hujjat katta: " + before);
  const r = await fitToPages(spec.chapters, { pages: 10, maxOver: 2, stepWords: WORDS_PER_FULL_PAGE, count: async () => estimatePages(spec, media) });
  assert.ok(r.current >= 10 && r.current <= 12, `${before} → ${r.current}`);
  const all = spec.chapters.flatMap((c) => c.content);
  assert.strictEqual(all.filter((x) => x.type === "chart").length, 3, "chizmalar soni o'zgarmadi");
  assert.ok(all.filter((x) => x.type === "table").length >= 1);
  spec.chapters.filter((c) => /^c\d/.test(c.id)).forEach((c) => {
    assert.ok(c.content.some((x) => x.type === "formula"), "har bobda kamida 1 formula");
    assert.ok(c.content.some((x) => x.type === "paragraph"));
  });
  assert.ok(spec.chapters[0].content.length >= 2 && spec.chapters.at(-1).content.length >= 2, "Kirish/Xulosada kamida 2 paragraf");
});

test("hajmga moslash: so'ralgandan kam bo'lib qolmaydi", async () => {
  const { estimatePages, fitToPages, WORDS_PER_FULL_PAGE } = require("../src/mustaqil/pagefit");
  for (const pages of [12, 15]) {
    const spec = bigSpec();
    const r = await fitToPages(spec.chapters, { pages, maxOver: 2, stepWords: WORDS_PER_FULL_PAGE, count: async () => estimatePages(spec) });
    assert.ok(r.current >= pages && r.current <= pages + 2, `${pages}: ${r.current}`);
  }
});

test("rasm/jadval yonidagi matnda raqam haqiqiysiga moslanadi", () => {
  const { _internal } = require("../src/mustaqil/generate");
  const chapters = [{ id: "c1", content: [
    { type: "chart", labels: ["a", "b"], values: [1, 2] },
    { type: "paragraph", text: "x" },
    { type: "paragraph", text: "Quyidagi 1-rasmda natija ko'rsatilgan." },
    { type: "diagram", nodes: [] },
    { type: "paragraph", text: "1-jadvalda va 1-rasmda farq." },
    { type: "table", headers: [], rows: [] },
    { type: "table", headers: [], rows: [] },
    { type: "paragraph", text: "На рисунке 1 и в таблице 1 показано." },
  ] }];
  _internal.renumberMedia(chapters);
  const c = chapters[0].content;
  assert.strictEqual(c[2].text, "Quyidagi 2-rasmda natija ko'rsatilgan.");
  assert.strictEqual(c[4].text, "1-jadvalda va 2-rasmda farq.");
  assert.match(c[7].text, /таблице 2/);
});

test("aniq bet: oxirgi chora sifatida chizmasiz kichik bo'lim olib tashlanadi", () => {
  const { stepRemoveSection } = require("../src/mustaqil/pagefit");
  const P = (t) => ({ type: "paragraph", text: t });
  const H = (t) => ({ type: "heading", level: 2, text: t });
  const chs = [
    { id: "intro", content: [P("a b c")] },
    { id: "c1", content: [H("1.1. A"), P("x ".repeat(50)), { type: "formula", omml: "f" }, H("1.2. B"), P("y ".repeat(40)), H("1.3. C"), P("z ".repeat(60))] },
    { id: "c2", content: [H("2.1. A"), P("x"), H("2.2. B"), P("y"), H("2.3. C"), { type: "chart", values: [1] }, P("z ".repeat(90))] },
    { id: "conclusion", content: [P("q")] },
  ];
  const got = stepRemoveSection(chs);
  assert.ok(got > 0);
  assert.equal(chs[1].content.filter((x) => x.type === "heading").length, 2, "c1 dan 1.3 olib tashlandi");
  assert.equal(chs[2].content.filter((x) => x.type === "heading").length, 3, "chizmali bo'limga tegilmadi");
  assert.equal(stepRemoveSection(chs), 0, "endi 3 tadan ortiq bo'limli bob yo'q");
});

test("aniq bet: fitToPages maxOver=0 so'ralgan betning o'ziga tushadi", async () => {
  const { fitToPages } = require("../src/mustaqil/pagefit");
  const S = (n) => Array.from({ length: n }, (_, i) => `so'z${i}`).join(" ");
  const P = (n) => ({ type: "paragraph", text: `Birinchi ${S(n / 3)}. Ikkinchi ${S(n / 3)}. Uchinchi ${S(n / 3)}.` });
  const chs = [
    { id: "intro", content: [P(120), P(120), P(120)] },
    ...[1, 2, 3].map((k) => ({ id: "c" + k, content: [
      { type: "heading", level: 2, text: `${k}.1. A` }, P(150), P(150), P(150),
      { type: "heading", level: 2, text: `${k}.2. B` }, P(150), P(150), P(150),
      { type: "heading", level: 2, text: `${k}.3. C` }, P(150), P(150) ] })),
    { id: "conclusion", content: [P(120), P(120), P(120)] },
  ];
  const words = () => chs.reduce((s, c) => s + c.content.filter((x) => x.type === "paragraph").reduce((a, p) => a + p.text.split(/\s+/).length, 0), 0);
  const count = async () => 7 + Math.ceil(words() / 400);
  const r = await fitToPages(chs, { pages: 10, maxOver: 0, count, stepWords: 318, maxSteps: 30 });
  assert.equal(r.current, 10);
  assert.ok((await count()) >= 10, "so'ralgandan kam emas");
});
