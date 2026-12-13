// src/db.js'ning yangi qismlari haqiqiy SQLite (node:sqlite) bilan sinaladi.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadDb } = require("./helpers/sqlite-shim");

const db = loadDb();
const newOrder = (status, extra = {}) => db.createOrder({ user_tg_id: 7, topic: "T", amount: 1000, currency: "so'm", status, ...extra });

test("eski bazaga attempts ustuni qo'shiladi", () => {
  const id = newOrder("paid");
  assert.equal(db.getOrder(id).attempts, 0);
});

test("faqat to'langan buyurtma tayyorlashga olinadi va faqat bir marta", () => {
  const id = newOrder("paid");
  assert.equal(db.claimOrderForGeneration(id, 111), true);
  assert.equal(db.claimOrderForGeneration(id, 222), false);
  const o = db.getOrder(id);
  assert.equal(o.status, "generating");
  assert.equal(o.paid_at, 111);
  assert.equal(o.attempts, 1);
  for (const st of ["awaiting_payment", "awaiting_approval", "rejected", "done", "failed"])
    assert.equal(db.claimOrderForGeneration(newOrder(st)), false, st);
});

test("qayta urinishda to'lov vaqti saqlanadi, urinishlar soni oshadi", () => {
  const id = newOrder("paid");
  db.claimOrderForGeneration(id, 100);
  db.updateOrder(id, { status: "paid" });
  db.claimOrderForGeneration(id, 200);
  const o = db.getOrder(id);
  assert.equal(o.paid_at, 100);
  assert.equal(o.attempts, 2);
});

test("suhbat holati bazada saqlanadi va qayta o'qiladi", () => {
  const s = db.createSessionStorage();
  assert.equal(s.read("42"), undefined);
  s.write(42, { step: "await_receipt", draft: { orderId: 5, topic: "Ko'mir" } });
  const s2 = db.createSessionStorage(); // restartdan keyingi kabi yangi obyekt
  assert.deepEqual(s2.read("42"), { step: "await_receipt", draft: { orderId: 5, topic: "Ko'mir" } });
  s2.write("42", { step: "idle", draft: {} });
  assert.equal(s.read(42).step, "idle");
  s2.delete(42);
  assert.equal(s.read(42), undefined);
});

test("zaxira nusxa fayli yoziladi", async () => {
  const file = path.join(os.tmpdir(), `slidepro-test-${process.pid}.sqlite`);
  try {
    await db.backupTo(file);
    assert.ok(fs.statSync(file).size > 0);
  } finally { fs.rmSync(file, { force: true }); }
});
