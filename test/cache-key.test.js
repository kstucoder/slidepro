const test = require("node:test");
const assert = require("node:assert/strict");
const { cacheKey } = require("../src/payments/cache-key");

const base = { work_type: "mustaqil", topic: "Quyosh energetikasi", pages: 15, student_name: "Aliyev Vali", student_group: "21-MTI-1", language: "o'zbek" };

test("bir xil buyurtma bir xil kalit beradi (bo'shliq va katta-kichik harf farqi hisobga olinmaydi)", () => {
  assert.equal(cacheKey(base), cacheKey({ ...base, topic: "  quyosh   ENERGETIKASI ", student_name: "aliyev  vali" }));
});

test("boshqa talaba ismi, guruhi yoki tili boshqa kalit beradi", () => {
  const k = cacheKey(base);
  assert.notEqual(k, cacheKey({ ...base, student_name: "Karimov Ali" }));
  assert.notEqual(k, cacheKey({ ...base, student_group: "22-AT-2" }));
  assert.notEqual(k, cacheKey({ ...base, language: "rus" }));
});

test("ish turi, son va kontent kalitni ajratadi", () => {
  const k = cacheKey(base);
  assert.notEqual(k, cacheKey({ ...base, work_type: "taqdimot", slides: 15 }));
  assert.notEqual(k, cacheKey({ ...base, pages: 20 }));
  assert.notEqual(k, cacheKey({ ...base, content_text: "manba matni" }));
});

test("maydonlar aralashib bir xil kalit chiqmaydi", () => {
  assert.notEqual(
    cacheKey({ ...base, student_name: "A B", student_group: "" }),
    cacheKey({ ...base, student_name: "A", student_group: "B" }),
  );
});

test("titul ma'lumotlari: boshqa universitet yoki o'qituvchi boshqa kalit, bo'sh bo'lsa eski kalit", () => {
  const k = cacheKey(base);
  assert.equal(k, cacheKey({ ...base, university: "", teacher: null }));
  const withUni = { ...base, university: "QDTU", faculty: "Energetika", department: "Avtomatika", teacher: "Karimov A.", city: "Qarshi" };
  assert.notEqual(k, cacheKey(withUni));
  assert.notEqual(cacheKey(withUni), cacheKey({ ...withUni, teacher: "Rahimov B." }));
  assert.notEqual(cacheKey(withUni), cacheKey({ ...withUni, city: "Toshkent" }));
});

test("kalitda fayl versiyasi bor: eski (buzuq) fayllar keshdan qayta yuborilmaydi", () => {
  const { GEN_VERSION } = require("../src/payments/cache-key");
  assert.ok(cacheKey(base).endsWith("|" + GEN_VERSION));
});
