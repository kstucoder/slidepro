const test = require("node:test");
const assert = require("node:assert/strict");
const { requiresStudentDetails } = require("../src/order-flow");

test("oddiy va bepul foydalanuvchidan ism-guruh so'raladi", () => {
  assert.equal(requiresStudentDetails(), true);
  assert.equal(requiresStudentDetails({ isAdmin: false }), true);
});

test("admindan ism-guruh so'ralmaydi", () => {
  assert.equal(requiresStudentDetails({ isAdmin: true }), false);
});
