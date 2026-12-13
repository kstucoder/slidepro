const test = require("node:test");
const assert = require("node:assert/strict");
const m = require("../src/menus");
const { loadDb } = require("./helpers/sqlite-shim");

test("Orqaga: har qadam oldingisiga qaytadi", () => {
  assert.equal(m.prevStep("await_topic", "taqdimot"), null);
  assert.equal(m.prevStep("await_lang", "taqdimot"), "await_slides");
  assert.equal(m.prevStep("await_lang", "mustaqil"), "await_pages");
  assert.equal(m.prevStep("await_custom_pages", "mustaqil"), "await_topic");
  assert.equal(m.prevStep("await_receipt"), "await_payment_method");
  assert.equal(m.prevStep("idle"), null);
});

test("kun boshi Toshkent vaqti bo'yicha", () => {
  const now = Date.UTC(2026, 11, 13, 20, 30);        // 14-dekabr 01:30 Toshkent
  assert.equal(m.dayStart(now, 300), Date.UTC(2026, 11, 13, 19, 0));
});

test("sahifalash, username va buyurtma raqami", () => {
  assert.deepEqual(m.pageInfo(0, 3, 8), { page: 0, pages: 1, offset: 0, hasPrev: false, hasNext: false });
  assert.deepEqual(m.pageInfo(17, 1, 8), { page: 1, pages: 3, offset: 8, hasPrev: true, hasNext: true });
  assert.equal(m.parseUsername("@slide_admin"), "slide_admin");
  assert.equal(m.parseUsername("https://t.me/slide_admin"), "slide_admin");
  assert.equal(m.parseUsername("a b"), null);
  assert.equal(m.parseOrderId("#125"), 125);
  assert.equal(m.parseOrderId("abc"), null);
});

test("statistika: tushum faqat to'langan, bepul bo'lmaganlardan", () => {
  const db = loadDb();
  db.upsertUser(1, "a", "A"); db.upsertUser(2, "b", "B");
  const paid = db.createOrder({ user_tg_id: 1, topic: "x", amount: 50000, currency: "so'm", status: "done", payment_method: "inpay" });
  db.updateOrder(paid, { paid_at: Date.now() });
  const free = db.createOrder({ user_tg_id: 2, topic: "y", amount: 0, currency: "so'm", status: "done", payment_method: "free" });
  db.updateOrder(free, { paid_at: Date.now() });
  db.createOrder({ user_tg_id: 2, topic: "z", amount: 30000, currency: "so'm", status: "awaiting_approval", payment_method: "manual" });
  const s = db.statsSince(0);
  assert.equal(s.users, 2); assert.equal(s.orders, 3); assert.equal(s.done, 2);
  assert.equal(s.revenue, 50000); assert.equal(s.paid, 1);
  assert.equal(db.countOrders(["awaiting_approval"]), 1);
  assert.equal(db.listOrdersPage(null, 2, 0).length, 2);
  assert.deepEqual(db.listAllUserIds(), [1, 2]);
});
