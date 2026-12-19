const test = require("node:test");
const assert = require("node:assert/strict");
const { requiresStudentDetails, hasTitlePage, isPrivileged } = require("../src/order-flow");

test("oddiy foydalanuvchi: titul bor, ism-guruh so'raladi", () => {
  assert.equal(hasTitlePage(), true);
  assert.equal(requiresStudentDetails(), true);
  assert.equal(requiresStudentDetails({ isAdmin: false, isFree: false }), true);
  assert.equal(isPrivileged(), false);
});

test("admin: titul yo'q, ism-guruh so'ralmaydi", () => {
  assert.equal(hasTitlePage({ isAdmin: true }), false);
  assert.equal(requiresStudentDetails({ isAdmin: true }), false);
});

test("bepul foydalanuvchi (VIP): titul yo'q, ism-guruh so'ralmaydi", () => {
  assert.equal(hasTitlePage({ isFree: true }), false);
  assert.equal(requiresStudentDetails({ isFree: true }), false);
  assert.equal(isPrivileged({ isFree: true }), true);
});
