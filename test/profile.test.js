const test = require("node:test");
const assert = require("node:assert/strict");
const p = require("../src/profile");

test("normalize: tire o'tkazib yuborish, qisqa rad, uzun kesiladi", () => {
  assert.equal(p.normalize(" — "), p.SKIP);
  assert.equal(p.normalize("a"), null);
  assert.equal(p.normalize("  Energetika  "), "Energetika");
  assert.equal(p.normalize("x".repeat(300)).length, 120);
});

test("missingFields: tire to'ldirilgan hisoblanadi", () => {
  assert.deepEqual(p.missingFields(null), p.KEYS);
  const prof = { university: "QDTU", faculty: "-", department: null, teacher: "", city: "Qarshi" };
  assert.deepEqual(p.missingFields(prof), ["department", "teacher"]);
  assert.equal(p.value(prof, "faculty"), "");
});

test("orgLine: kerakli so'zni qo'shadi, takrorlamaydi", () => {
  assert.equal(p.orgLine("Qarshi davlat texnika universiteti", "university", "universiteti"), "QARSHI DAVLAT TEXNIKA UNIVERSITETI");
  assert.equal(p.orgLine("Energetika", "faculty", "fakulteti", { upper: false }), "Energetika fakulteti");
  assert.equal(p.orgLine("Energetika fakulteti", "faculty", "fakulteti", { upper: false }), "Energetika fakulteti");
  assert.equal(p.orgLine("", "faculty", "fakulteti"), "");
});

test("pickLabel: yozuv qiymat alifbosiga moslanadi", () => {
  const alt = { uz: "fakulteti", ru: "факультет" };
  assert.equal(p.pickLabel("Energetika", "факультет", alt), "fakulteti");
  assert.equal(p.pickLabel("Энергетический", "fakulteti", alt), "факультет");
  assert.equal(p.pickLabel("Energetika", "fakulteti", alt), "fakulteti");
  assert.equal(p.pickLabel("Energetics", "Faculty", alt), "Faculty");
});
