const test = require("node:test");
const assert = require("node:assert/strict");
const { labelsFor, langCode } = require("../src/mustaqil/labels");

test("botdagi til nomlari to'g'ri kodga o'tadi", () => {
  assert.equal(langCode("o'zbek"), "uz");
  assert.equal(langCode("rus"), "ru");
  assert.equal(langCode("ingliz"), "en");
  assert.equal(langCode("en"), "en");
  assert.equal(langCode(undefined), "uz");
});

test("o'zbekcha yozuvlar avvalgidek qoladi", () => {
  const L = labelsFor("o'zbek");
  assert.equal(L.workType, "MUSTAQIL ISH");
  assert.equal(L.plan, "REJA");
  assert.equal(L.references, "FOYDALANILGAN ADABIYOTLAR RO'YXATI");
  assert.equal(L.figure(2, "Sxema"), "2-rasm. Sxema");
  assert.equal(L.table(1, "Natijalar"), "1-jadval. Natijalar");
  assert.equal(L.formula(3), "3-formula");
});

test("rus va ingliz tilidagi ishda yozuvlar o'sha tilda", () => {
  assert.equal(labelsFor("rus").plan, "ПЛАН");
  assert.equal(labelsFor("rus").figure(1, "Схема"), "Рисунок 1. Схема");
  assert.equal(labelsFor("ingliz").references, "REFERENCES");
  for (const lang of ["o'zbek", "rus", "ingliz"]) {
    const L = labelsFor(lang);
    for (const k of ["university", "faculty", "department", "workType", "topic", "doneBy", "group", "checkedBy", "plan", "intro", "conclusion", "references", "chartText"])
      assert.ok(typeof L[k] === "string" && L[k].length, `${lang}.${k}`);
    assert.equal(L.ministry.length, 2);
  }
});
