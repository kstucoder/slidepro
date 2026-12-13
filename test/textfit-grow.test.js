// Yozuvni bo'sh joyga qarab kattalashtirish (growFontSize / groupFontSize) testlari
const test = require("node:test");
const assert = require("node:assert");
const { growFontSize, groupFontSize, fits } = require("../src/generator/textfit");

const opts = { fontFace: "Calibri" };

test("qisqa matn katta qutida maksimal o'lchamgacha kattalashadi", () => {
  const size = growFontSize("Qisqa izoh.", { w: 5, h: 1.5 }, opts, 14, 17);
  assert.strictEqual(size, 17);
});

test("kattalashtirilgan o'lcham baribir qutiga sig'adi", () => {
  const text = "Fotoelektr panellar quyosh nurini to'g'ridan-to'g'ri elektr energiyasiga aylantiradi.";
  const box = { w: 3.3, h: 0.9 };
  const size = growFontSize(text, box, opts, 13, 18);
  assert.ok(size >= 13);
  assert.ok(fits(text, size, box, opts));
});

test("guruhdagi kartalar bir xil o'lcham oladi va uzun matn guruhni 1.5 pt dan ortiq kichraytirmaydi", () => {
  const long = "so'z ".repeat(80).trim();
  const size = groupFontSize([
    { text: "Qisqa.", w: 3.3, h: 1.0 },
    { text: long, w: 3.3, h: 1.0 },
  ], opts, 13, 15.5);
  assert.strictEqual(size, 11.5);
});

test("bo'sh ro'yxatda base qaytadi", () => {
  assert.strictEqual(groupFontSize([{ text: "", w: 3, h: 1 }], opts, 14, 17), 14);
});
