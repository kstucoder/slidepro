// inPAY integratsiyasi testlari. DB, config va fulfill xotiradagi soxta modullar bilan
// almashtiriladi, shuning uchun test tarmoqqa ham, SQLite'ga ham murojaat qilmaydi.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");

const SECRET = "whsec_test";
const orders = new Map();
const calls = { fulfilled: [], notified: [] };

function stub(rel, exportsObj) {
  const file = require.resolve(path.join(__dirname, "..", "src", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
}
const config = { publicUrl: "", inpay: { secretKey: "sk_test_abc", webhookSecret: SECRET } };
stub("config.js", { config });
stub("db.js", {
  getOrder: (id) => (orders.has(id) ? { ...orders.get(id) } : undefined),
  updateOrder: (id, f) => orders.set(id, { ...orders.get(id), ...f }),
  findOrderByProviderTx: (tx) => [...orders.values()].find((o) => o.provider_tx === tx),
  listOrdersByStatuses: (st) => [...orders.values()].filter((o) => st.includes(o.status)),
});
stub("payments/fulfill.js", {
  fulfillOrder: async (id) => { calls.fulfilled.push(id); },
  notifyAdmins: (t) => { calls.notified.push(t); },
});
const inpay = require("../src/payments/inpay");

let nextId = 1;
function newOrder(over = {}) {
  const id = nextId++;
  orders.set(id, { id, amount: 15000, status: "awaiting_payment", payment_method: "inpay", provider_tx: "pay_" + id, created_at: Date.now(), ...over });
  return id;
}
function sign(raw, t = Math.floor(Date.now() / 1000), secret = SECRET) {
  return `t=${t},v1=` + crypto.createHmac("sha256", secret).update(t + "." + raw).digest("hex");
}
function fakeRes() {
  return { code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
}
function evt(orderId, over = {}, type = "payment.succeeded") {
  const o = orders.get(orderId);
  return { id: "evt_" + orderId, object: "event", type, livemode: false,
    data: { object: { id: o.provider_tx, amount: o.amount, currency: "UZS", status: "succeeded", metadata: { order_id: String(orderId) }, ...over } } };
}
function send(body, header) {
  const raw = JSON.stringify(body);
  const res = fakeRes();
  inpay.webhook({ rawBody: raw, body: JSON.parse(raw), headers: { "x-inpay-signature": header === undefined ? sign(raw) : header } }, res);
  return res;
}
const tick = () => new Promise((r) => setImmediate(r));

test("imzo: to'g'ri imzo qabul qilinadi", () => {
  const raw = '{"a":1}', t = 1_700_000_000;
  assert.equal(inpay.verifySignature(raw, sign(raw, t), SECRET, t), true);
});
test("imzo: boshqa sir, o'zgartirilgan tana va eskirgan vaqt rad etiladi", () => {
  const raw = '{"a":1}', t = 1_700_000_000;
  assert.equal(inpay.verifySignature(raw, sign(raw, t, "boshqa"), SECRET, t), false);
  assert.equal(inpay.verifySignature('{"a":2}', sign(raw, t), SECRET, t), false);
  assert.equal(inpay.verifySignature(raw, sign(raw, t), SECRET, t + 301), false);
  assert.equal(inpay.verifySignature(raw, "buzuq", SECRET, t), false);
  assert.equal(inpay.verifySignature(raw, undefined, SECRET, t), false);
});

test("webhook: imzosiz so'rov 401, buyurtma o'zgarmaydi", () => {
  const id = newOrder();
  const res = send(evt(id), "t=1,v1=00");
  assert.equal(res.code, 401);
  assert.equal(orders.get(id).status, "awaiting_payment");
});
test("webhook: payment.succeeded buyurtmani to'langan qiladi va tayyorlashni boshlaydi", async () => {
  const id = newOrder();
  const res = send(evt(id));
  assert.equal(res.code, 200);
  assert.equal(orders.get(id).status, "paid");
  await tick();
  assert.ok(calls.fulfilled.includes(id));
});
test("webhook: takroriy hodisa ikkinchi marta tayyorlamaydi", async () => {
  const id = newOrder();
  send(evt(id)); await tick();
  const before = calls.fulfilled.filter((x) => x === id).length;
  send(evt(id)); await tick();
  assert.equal(calls.fulfilled.filter((x) => x === id).length, before);
});
test("webhook: summa mos kelmasa to'lanmaydi va adminga xabar ketadi", () => {
  const id = newOrder();
  send(evt(id, { amount: 1000 }));
  assert.equal(orders.get(id).status, "awaiting_payment");
  assert.ok(calls.notified.some((t) => t.includes("#" + id)));
});
test("webhook: boshqa hodisalar e'tiborsiz qoldiriladi", () => {
  const id = newOrder();
  const res = send(evt(id, { status: "failed" }, "payment.failed"));
  assert.equal(res.code, 200);
  assert.equal(orders.get(id).status, "awaiting_payment");
});
test("webhook: jonli kalit bilan sinov (livemode:false) to'lovi qabul qilinmaydi", () => {
  const id = newOrder();
  config.inpay.secretKey = "sk_live_xyz";
  try { send(evt(id)); } finally { config.inpay.secretKey = "sk_test_abc"; }
  assert.equal(orders.get(id).status, "awaiting_payment");
});
test("webhook: sir sozlanmagan bo'lsa 503", () => {
  config.inpay.webhookSecret = "";
  try { assert.equal(send(evt(newOrder())).code, 503); } finally { config.inpay.webhookSecret = SECRET; }
});

test("polling: succeeded to'lov buyurtmani yopadi, kutayotgani o'zgarmaydi", async () => {
  orders.clear();
  const a = newOrder(), b = newOrder();
  const get = async (tx) => ({ id: tx, amount: 15000, status: tx === "pay_" + a ? "succeeded" : "requires_payment_method" });
  const paid = await inpay.pollPending(Date.now(), get);
  assert.equal(paid, 1);
  assert.equal(orders.get(a).status, "paid");
  assert.equal(orders.get(b).status, "awaiting_payment");
});
test("polling: boshqa usuldagi va 24 soatdan eski buyurtmalar so'ralmaydi", async () => {
  orders.clear();
  newOrder({ payment_method: "click" });
  newOrder({ created_at: Date.now() - 25 * 3600e3 });
  let asked = 0;
  await inpay.pollPending(Date.now(), async () => { asked++; return { status: "succeeded" }; });
  assert.equal(asked, 0);
});
test("polling oralig'i buyurtma yoshiga qarab uzayadi", () => {
  assert.equal(inpay.pollIntervalMs(60e3), 5000);
  assert.equal(inpay.pollIntervalMs(20 * 60e3), 30000);
  assert.equal(inpay.pollIntervalMs(2 * 3600e3), 300000);
});

test("createPayment: to'g'ri so'rov yuboradi va provider_tx saqlaydi", async () => {
  const id = newOrder({ provider_tx: null });
  const orig = global.fetch; let seen;
  global.fetch = async (url, opts) => { seen = { url, opts }; return { ok: true, status: 201, json: async () => ({ success: true, data: { id: "pay_new", checkout_url: "https://inpay.uz/checkout/pay_new" } }) }; };
  try {
    const r = await inpay.createPayment(orders.get(id), { returnUrl: "https://t.me/bot" });
    assert.equal(r.checkoutUrl, "https://inpay.uz/checkout/pay_new");
  } finally { global.fetch = orig; }
  assert.equal(seen.url, "https://inpay.uz/api/v2/payments/");
  assert.equal(seen.opts.headers.Authorization, "Bearer sk_test_abc");
  assert.equal(seen.opts.headers["Idempotency-Key"], "order-" + id);
  const body = JSON.parse(seen.opts.body);
  assert.equal(body.amount, 15000); assert.equal(body.currency, "UZS");
  assert.equal(body.metadata.order_id, String(id));
  assert.equal(body.webhook_url, undefined); // PUBLIC_URL yo'q — faqat polling
  assert.equal(orders.get(id).provider_tx, "pay_new");
});
test("createPayment: 1000 so'mdan kam summa rad etiladi", async () => {
  await assert.rejects(inpay.createPayment({ id: 999, amount: 500 }), /kam/);
});
test("createPayment: inPAY xatosi aniq xabar bilan qaytadi", async () => {
  const orig = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ success: false, error: { code: "invalid_api_key", message: "Bad key" } }) });
  try { await assert.rejects(inpay.createPayment({ id: 1000, amount: 5000 }), /invalid_api_key/); }
  finally { global.fetch = orig; }
});
