// Taqdimot sifati (3-bosqich): reja, diagramma kasrlari, matn sig'ishi, til,
// manba matni slaydlarga kirishi va xato slaydni qayta so'rash.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const JSZip = require("jszip");

const { ensureStructure } = require("../src/generator/llm");
const { buildPresentation, generatePresentation } = require("../src/generator/build");
const { normalizeChartData } = require("../src/generator/layouts");
const { fitText, fits } = require("../src/generator/textfit");
const { labels } = require("../src/generator/i18n");
const {
  outlineUserPrompt, slideUserPrompt, outlineSystemPrompt, layoutSchema,
  pickSourceForSlide, sourceOverview,
} = require("../src/generator/prompt2");
const { fallbackSlide } = require("../src/generator/llm2");

const SPEC = () => JSON.parse(JSON.stringify(require("./fixtures/taqdimot-spec")));
const tmp = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tq-")), name);

async function slideXml(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const names = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const out = [];
  for (const n of names) out.push(await zip.file(n).async("string"));
  const charts = [];
  for (const n of Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))) {
    charts.push(await zip.file(n).async("string"));
  }
  return { slides: out, charts };
}
const unesc = (s) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const texts = (xml) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unesc(m[1]));

// ── 1. REJA ────────────────────────────────────────────────
test("reja barcha mazmunli slaydlarni va xulosani slaydlar tartibida ko'rsatadi", () => {
  const spec = ensureStructure(SPEC(), "Quyosh energetikasi", "o'zbek");
  const agenda = spec.slides[1];
  assert.strictEqual(agenda.layout, "agenda");
  const content = spec.slides.filter((s) => !["title", "agenda", "references"].includes(s.layout));
  assert.strictEqual(content.length, 10);
  assert.deepStrictEqual(agenda.items.map((i) => i.title),
    content.map((s) => (s.layout === "conclusion" ? "Xulosa" : s.title)));
});

test("reja 17 bandgacha ham slaydga sig'adi va hammasi chiqadi", async () => {
  const spec = SPEC();
  const extra = [];
  for (let i = 0; i < 7; i++) extra.push({ layout: ["steps", "feature-grid", "layers"][i % 3], title: "Qo'shimcha bo'lim " + (i + 1), items: [{ title: "a", desc: "b" }] });
  spec.slides.splice(5, 0, ...extra);
  ensureStructure(spec, "Quyosh", "o'zbek");
  assert.strictEqual(spec.slides[1].items.length, 17);
  const out = tmp("r.pptx");
  await buildPresentation(spec, out);
  const { slides } = await slideXml(out);
  const t = texts(slides[1]);
  for (let i = 1; i <= 7; i++) assert.ok(t.includes("Qo'shimcha bo'lim " + i), "rejada yo'q: " + i);
  assert.ok(t.includes("17"));
});

// ── 2. DIAGRAMMA ───────────────────────────────────────────
test("diagramma qiymatlari tozalanadi va kasrlar yaxlitlanmaydi", async () => {
  const n = normalizeChartData({ labels: ["2010", "2013", "2016"], values: ["1,8", 0.25, "x"] });
  assert.deepStrictEqual(n.values, [1.8, 0.25, 0]);
  assert.strictEqual(n.formatCode, "#,##0.00");
  assert.strictEqual(normalizeChartData({ labels: ["a", "b"], values: [3, 4, 5] }).formatCode, "#,##0");
  assert.strictEqual(normalizeChartData({ labels: ["a", "b"], values: [3, 4, 5] }).values.length, 2);

  const spec = ensureStructure(SPEC(), "Quyosh", "o'zbek");
  const out = tmp("c.pptx");
  await buildPresentation(spec, out);
  const { charts } = await slideXml(out);
  assert.strictEqual(charts.length, 1);
  assert.match(charts[0], /formatCode="#,##0\.00"/);
  assert.match(charts[0], /<c:v>0\.25<\/c:v>/);
});

// ── 3. MATN SIG'ISHI ───────────────────────────────────────
test("uzun matn qutiga sig'adigan shriftga tushiriladi, juda uzuni qisqartiriladi", () => {
  const box = { w: 3, h: 0.6, fontFace: "Calibri", fontSize: 14 };
  const long = Array(30).fill("energiya").join(" ");
  const r = fitText(long, box);
  assert.ok(r.opts.fontSize < 14);
  assert.ok(r.opts.fontSize >= 9);
  assert.ok(fits(r.content, r.opts.fontSize, box, r.opts));
  const huge = Array(200).fill("energiya").join(" ");
  const r2 = fitText(huge, box);
  assert.ok(r2.content.endsWith("…"));
  assert.ok(fits(r2.content, r2.opts.fontSize, box, r2.opts));
  // qisqa matnga tegilmaydi
  assert.deepStrictEqual(fitText("Qisqa", box), { content: "Qisqa", opts: Object.assign({}, box, { fontSize: 14 }) });
  // katta raqam maydoniga so'z tushsa — shrift kichrayadi
  const big = fitText("300 dan ortiq ko'rsatkich", { w: 3.5, h: 1.05, fontFace: "Cambria", fontSize: 48, bold: true });
  assert.ok(big.opts.fontSize < 48);
  // runlar mutanosib kichrayadi
  const runs = [{ text: "2,5 dan ortiq ko'rsatkich", options: { fontSize: 40 } }, { text: " GVt", options: { fontSize: 15 } }];
  const rr = fitText(runs, { w: 2.2, h: 0.75, fontFace: "Cambria", fontSize: 40 });
  assert.ok(rr.content[0].options.fontSize < 40);
  assert.ok(rr.content[1].options.fontSize < 15);
});

test("haqiqiy taqdimotda hech bir matn 9 pt dan mayda emas (maqsadlar slaydi ham)", async () => {
  const spec = ensureStructure(SPEC(), "Quyosh", "o'zbek");
  const out = tmp("f.pptx");
  await buildPresentation(spec, out);
  const { slides } = await slideXml(out);
  for (const [i, xml] of slides.entries()) {
    for (const m of xml.matchAll(/<a:rPr[^>]*\ssz="(\d+)"/g)) {
      assert.ok(Number(m[1]) >= 900, `${i + 1}-slaydda ${m[1] / 100} pt matn bor`);
    }
  }
  // maqsadlar slaydidagi izoh to'liq (qisqartirilmagan) chiqadi
  const obj = slides[spec.slides.findIndex((s) => s.layout === "objectives")];
  assert.ok(texts(obj).includes("Fotoelektr effekt va panel tuzilishini tushuntirish."));
});

// ── 4-5. TIL VA MANBA ──────────────────────────────────────
test("rus tilida doimiy yozuvlar ham ruscha bo'ladi", async () => {
  const spec = ensureStructure(SPEC(), "Солнечная энергетика", "rus");
  const L = labels("rus");
  assert.strictEqual(spec.slides[1].title, "План");
  assert.strictEqual(spec.slides.find((s) => s.layout === "conclusion").title, "ЗАКЛЮЧЕНИЕ");
  const ref = spec.slides[spec.slides.length - 1];
  assert.strictEqual(ref.title, L.references);
  assert.strictEqual(ref.thanks, "Спасибо за внимание!");
  assert.strictEqual(spec.slides[0].kicker, "ПРЕЗЕНТАЦИЯ");
  assert.strictEqual(spec.slides[1].items[spec.slides[1].items.length - 1].title, "Заключение");
  assert.strictEqual(labels("ingliz").agenda, "Outline");
  assert.strictEqual(labels(undefined).agenda, "Reja");
});

test("AI so'rovlarida til va foydalanuvchi manbasi bor", () => {
  const src = "Kirish qismi.\n" + "Umumiy gap. ".repeat(400) + "\nInverterlar doimiy tokni o'zgaruvchan tokka aylantiradi. Inverter turlari: tarmoqli, avtonom va gibrid.";
  const o = outlineUserPrompt({ topic: "Quyosh", contentSlides: 6, sourceContent: src, language: "ingliz" });
  assert.match(o, /Til: ingliz/);
  assert.ok(o.includes("Inverter turlari"), "outline manbaning oxirini ham ko'rishi kerak");
  const sp = slideUserPrompt({ slide: { n: 3, title: "Inverter turlari", layout: "steps", brief: "inverterlar" }, topic: "Quyosh", language: "rus", sourceContent: src });
  assert.match(sp, /Til: rus/);
  assert.ok(sp.includes("tarmoqli, avtonom va gibrid"));
  assert.ok(sp.length < 6000, "slayd so'rovi juda uzun bo'lmasin");
  // manbasiz so'rov o'zgarmaydi
  assert.ok(!slideUserPrompt({ slide: { n: 1, title: "A", layout: "steps", brief: "" }, topic: "Q" }).includes("MANBA"));
  assert.ok(pickSourceForSlide("qisqa matn", { title: "x" }, 1500) === "qisqa matn");
  assert.ok(sourceOverview(src, 5000).length <= 5000);
});

// ── 7. QAYTA URINISH ───────────────────────────────────────
function stubFetch({ failSlide = 0, failTimes = 0 } = {}) {
  const spec = SPEC();
  const contents = spec.slides;
  let failed = 0;
  const calls = [];
  global.fetch = async (url, opt) => {
    const body = JSON.parse(opt.body);
    const user = body.messages[0].content;
    let text;
    if (body.system === outlineSystemPrompt()) {
      calls.push("outline");
      const n = Number(user.match(/AYNAN (\d+) ta/)[1]);
      text = JSON.stringify({ title: spec.title, palette: "ocean", references: spec.references,
        slides: contents.slice(0, n).map((s, i) => ({ n: i + 1, title: s.title, layout: s.layout, brief: s.title + " haqida qisqa ma'lumot, asosiy jihatlar." })) });
    } else {
      const n = Number(user.match(/\((\d+)-slayd\)/)[1]);
      calls.push("slide" + n);
      if (n === failSlide && failed < failTimes) { failed++; return { ok: false, status: 529, text: async () => "overloaded" }; }
      text = JSON.stringify(contents[n - 1]);
    }
    return { ok: true, json: async () => ({ content: [{ type: "text", text }] }), text: async () => text };
  };
  return calls;
}

test("bir marta xato bergan slayd qayta so'raladi va to'liq chiqadi", async () => {
  const calls = stubFetch({ failSlide: 3, failTimes: 1 });
  const out = tmp("e.pptx");
  const r = await generatePresentation({ topic: "Quyosh energetikasi", slides: 13, language: "o'zbek", studentName: "Ali", studentGroup: "221", llm: { provider: "anthropic", anthropicKey: "x" }, outFile: out });
  assert.strictEqual(r.slideCount, 13);
  assert.strictEqual(calls.filter((c) => c === "slide3").length, 2);
  assert.strictEqual(calls.length, 1 + 10 + 1, "faqat xato slayd qayta so'raladi");
  const { slides } = await slideXml(out);
  assert.ok(texts(slides.join("")).some((t) => t.includes("Monokristall panellar") || t.includes("Joyni o'rganish")));
});

test("ikki marta xato bergan slayd bo'sh karta emas, ro'yxatli slayd bo'ladi", async () => {
  const calls = stubFetch({ failSlide: 2, failTimes: 5 });
  const out = tmp("g.pptx");
  const prog = [];
  const r = await generatePresentation({ topic: "Quyosh energetikasi", slides: 13, language: "o'zbek", llm: { provider: "anthropic", anthropicKey: "x" }, outFile: out,
    onProgress: (p, phase) => prog.push([p, phase]) });
  assert.strictEqual(r.slideCount, 13);
  assert.strictEqual(calls.filter((c) => c === "slide2").length, 2);
  assert.ok(prog.some(([, ph]) => /Slaydlar yozilmoqda \(10\/10\)/.test(ph)), "xato bergan slayd ham sanaladi: " + prog.map((x) => x[1]).join(" | "));
  assert.ok(prog.every(([p], i) => i === 0 || p >= prog[i - 1][0]));
  const fb = fallbackSlide({ title: "Maqsadlar", layout: "objectives", brief: "Ishlash tamoyili, samaradorlik va muammolar tahlili." });
  assert.strictEqual(fb.layout, "split-list");
  assert.ok(fb.items.length >= 2);
  assert.strictEqual(fallbackSlide({ title: "X", layout: "conclusion", brief: "Yakun." }).layout, "conclusion");
});

test("slayd so'rovi raqam maydonlariga faqat son yozishni talab qiladi", () => {
  const p = slideUserPrompt({ slide: { n: 1, title: "A", layout: "metrics", brief: "" }, topic: "Q" });
  assert.match(p, /"value" maydonlariga FAQAT qisqa son/);
  assert.ok(layoutSchema("metrics").includes('"stats"'));
});

test("titul slayd: universitet, fakultet, kafedra, o'qituvchi va shahar", () => {
  const { applyTitleInfo } = require("../src/generator/build");
  const ti = { university: "Qarshi davlat texnika universiteti", faculty: "Energetika", department: "", teacher: "Karimov A.B.", city: "Qarshi" };
  const s = applyTitleInfo({ org: "AI o'ylab topgan" }, { studentName: "Ali", studentGroup: "AT-22", titleInfo: ti, L: labels("o'zbek") });
  assert.strictEqual(s.org, "QARSHI DAVLAT TEXNIKA UNIVERSITETI");
  assert.strictEqual(s.faculty, "Energetika fakulteti");
  assert.deepStrictEqual(s.meta.map((m) => m.value), ["Ali", "AT-22", "Karimov A.B."]);
  assert.match(s.date, /^Qarshi — \d{4}$/);
  const ru = applyTitleInfo({}, { titleInfo: ti, L: labels("rus") });
  assert.strictEqual(ru.faculty, "Energetika fakulteti", "lotincha nomga ruscha so'z qo'shilmaydi");
  const ru2 = applyTitleInfo({}, { titleInfo: { faculty: "Энергетический" }, L: labels("rus") });
  assert.strictEqual(ru2.faculty, "Энергетический факультет");
  const none = applyTitleInfo({ org: "AI o'ylab topgan" }, { titleInfo: {}, L: labels("o'zbek") });
  assert.strictEqual(none.org, "", "AI o'ylab topgan universitet chiqmaydi");
  assert.match(none.date, /^\d{4}$/);
});
