// Admin va bepul foydalanuvchi (VIP) buyurtmalari: titul sahifasi/slaydi yaratilmaydi.
const test = require("node:test");
const assert = require("node:assert/strict");

const { cacheKey } = require("../src/payments/cache-key");
const { wordsForPages } = require("../src/mustaqil/prompt");
const { estimatePages } = require("../src/mustaqil/pagefit");
const { buildDocument } = require("../src/mustaqil/builder");
const { removeTitleSlide, applyTitleInfo } = require("../src/generator/build");

const para = (n) => ({ type: "paragraph", text: Array.from({ length: n }, (_, i) => "so'z" + i).join(" ") });
const spec = (noCover) => ({
  meta: { title: "Quyosh energiyasi", language: "o'zbek", student_name: "Valiyev Vali", student_group: "21-MTI", university: "QDTU", noCover },
  chapters: [
    { id: "intro", title: "Kirish", content: [para(200)] },
    { id: "ch1", title: "Nazariy asoslar", content: [para(400)] },
    { id: "conclusion", title: "Xulosa", content: [para(150)] },
  ],
  references: ["Muallif A. Kitob. 2020."],
});
const xmlOf = async (buf) => {
  const JSZip = require("jszip");
  return (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
};
const textsOf = (xml) => [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);

test("mustaqil ish: titulsiz hujjatda muqova yo'q, REJA birinchi betda, raqamlash 1-dan", async () => {
  const withCover = await xmlOf(await buildDocument(spec(false), {}));
  const noCover = await xmlOf(await buildDocument(spec(true), {}));
  // muqovadagi talaba va universitet faqat titulli hujjatda
  assert.ok(withCover.includes("Valiyev Vali") && withCover.includes("QDTU"));
  assert.ok(!noCover.includes("Valiyev Vali") && !noCover.includes("QDTU"));
  // muqovasiz: bitta bo'lim, REJA hujjat boshida, mavzu REJA tepasida turadi
  assert.equal((noCover.match(/<w:sectPr/g) || []).length, 1);
  assert.equal((withCover.match(/<w:sectPr/g) || []).length, 2);
  const t = textsOf(noCover);
  assert.ok(t.indexOf("REJA") >= 0 && t.indexOf("REJA") <= 2, "REJA birinchi betda");
  assert.ok(t.join(" ").includes("Quyosh energiyasi"), "mavzu REJA sahifasida bor");
  assert.match(noCover, /<w:pgNumType [^>]*w:start="1"/);
  assert.match(withCover, /<w:pgNumType [^>]*w:start="2"/);
});

test("mustaqil ish: muqovasiz hujjat taxminan bir bet kam, matnga bir bet ko'proq so'z ajratiladi", () => {
  assert.equal(estimatePages(spec(false)) - estimatePages(spec(true)), 1);
  for (const p of [10, 15, 25]) {
    const diff = wordsForPages(p, { noCover: true }) - wordsForPages(p);
    assert.ok(diff >= 300 && diff <= 340, p + " bet: " + diff);
  }
  assert.equal(wordsForPages(12, { noCover: false }), wordsForPages(12));
});

test("taqdimot: titulsiz bo'lsa titul slaydi olib tashlanadi, qolgan tartib saqlanadi", () => {
  const s = { slides: [
    { layout: "title", title: "Quyosh energiyasi", meta: [{ label: "Bajardi:", value: "F.I.Sh." }] },
    { layout: "agenda", title: "Reja" },
    { layout: "bullets", title: "Asosiy qism" },
    { layout: "references", title: "Adabiyotlar" },
  ] };
  removeTitleSlide(s);
  assert.deepEqual(s.slides.map((x) => x.layout), ["agenda", "bullets", "references"]);
  assert.equal(s.docTitle, "Quyosh energiyasi");
  assert.ok(!JSON.stringify(s.slides).includes("Bajardi"));
  // titulli taqdimotda applyTitleInfo avvalgidek ishlaydi
  const t = applyTitleInfo({ layout: "title", title: "X" }, { studentName: "Vali", studentGroup: "21", titleInfo: {}, L: { student: "Bajardi:", group: "Guruh:", teacher: "Rahbar:" } });
  assert.equal(t.meta[0].value, "Vali");
});

test("kesh: titulsiz fayl titulli fayl bilan aralashmaydi, ism unga ta'sir qilmaydi", () => {
  const base = { work_type: "taqdimot", topic: "Mavzu", slides: 10, language: "o'zbek" };
  const titled = cacheKey({ ...base, student_name: "Ali" });
  const plain = cacheKey({ ...base, student_name: "Ali", no_title: 1 });
  assert.notEqual(titled, plain);
  assert.equal(plain, cacheKey({ ...base, student_name: "Boshqa", university: "QDTU", no_title: 1 }));
  assert.notEqual(plain, cacheKey({ ...base, language: "rus", no_title: 1 }));
  // eski (titulli) kalitlar o'zgarmagan
  assert.equal(titled, cacheKey({ ...base, student_name: "Ali", no_title: 0 }));
});
