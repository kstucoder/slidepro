// Mini App: buyurtma berish, to'lov usullari, chek va kontent yuklash.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadDb, stub } = require("./helpers/sqlite-shim");

const db = loadDb();
const TOKEN = "123456:ABC-test";
const ADMIN = 100, USER = 200, OTHER = 300, NEWBIE = 400;
stub("config.js", { config: {
  botToken: TOKEN, adminIds: [ADMIN], minSlides: 6, maxSlides: 20, minPages: 10, maxPages: 40,
  port: 0, publicUrl: "",
} });

const fulfilled = [], adminNotes = [], payments = [];
let inpayFails = false;
stub("payments/fulfill.js", {
  fulfillOrder: async (id) => { fulfilled.push(Number(id)); },
  notifyAdmins: (t) => adminNotes.push(t),
});
stub("payments/inpay.js", {
  MIN_AMOUNT: 1000,
  isConfigured: () => true,
  webhook: (_q, res) => res.json({ ok: true }),
  createPayment: async (order, { returnUrl } = {}) => {
    if (inpayFails) throw new Error("tarmoq");
    payments.push({ id: order.id, amount: order.amount, returnUrl });
    return { id: "pay_" + order.id, checkoutUrl: "https://checkout.example/pay_" + order.id };
  },
});

const { createApp } = require("../src/server");
const { signInitData } = require("../src/webapp/auth");
const liveProgress = require("../src/services/live-progress");

const sentToAdmins = [];
const fakeApi = {
  sendDocument: async (chatId, file, opts) => { sentToAdmins.push({ type: "doc", chatId, file, opts }); return { document: { file_id: "DOC1" } }; },
  sendPhoto: async (chatId, file, opts) => { sentToAdmins.push({ type: "photo", chatId, file, opts }); return { photo: [{ file_id: "PH_small" }, { file_id: "PH1" }] }; },
};
const dist = fs.mkdtempSync(path.join(os.tmpdir(), "webapp-dist-"));
fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>SlidePro</title>");
const app = createApp({ webapp: {
  api: fakeApi, botUsername: () => "slide_test_bot",
  extractText: async (file, name) => name.endsWith(".txt") ? fs.readFileSync(file, "utf8") : "",
}, distDir: dist });

let base, server;
test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
  db.setSetting("price_per_slide", "5000");
  db.setSetting("base_price", "0");
  db.setSetting("mustaqil_price_per_page", "3000");
  db.setSetting("manual_enabled", "1");
  db.setSetting("inpay_enabled", "1");
  db.setSetting("card_number", "8600 1234 5678 9012");
  db.setSetting("card_holder", "Test Karta");
  for (const k of ["university", "faculty", "department", "teacher", "city"]) db.saveProfileField(USER, k, k === "city" ? "Qarshi" : "-");
  db.saveProfileField(OTHER, "university", "QDTU");
});
test.after(() => server.close());

const initFor = (id) => signInitData({
  auth_date: String(Math.floor(Date.now() / 1000)),
  user: { id, first_name: "U" + id, username: "u" + id },
}, TOKEN);
async function call(method, url, { id = USER, body, raw, type } = {}) {
  const headers = { authorization: "tma " + initFor(id) };
  let payload;
  if (raw) { payload = raw; headers["content-type"] = type || "application/octet-stream"; }
  else if (body) { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
  if (type && raw && type.startsWith("x-name:")) { headers["content-type"] = "application/octet-stream"; headers["x-file-name"] = type.slice(7); }
  const r = await fetch(base + url, { method, headers, body: payload });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (_) {}
  return { status: r.status, json, text };
}

const draft = (x = {}) => ({ workType: "taqdimot", topic: "Quyosh energiyasi", count: 10, language: "uz",
  studentName: "Toshmatov Jasur", studentGroup: "21-MTI-1", ...x });

test("order-options: to'lov usullari, cheklovlar, yetishmagan titul maydonlari", async () => {
  const u = await call("GET", "/api/order-options");
  assert.equal(u.status, 200);
  assert.deepEqual(u.json.methods.map((m) => m.id), ["manual", "inpay"]);
  assert.equal(u.json.needsStudent, true);
  assert.deepEqual(u.json.missingProfile, []);
  assert.equal(u.json.limits.maxSlides, 20);
  const o = await call("GET", "/api/order-options", { id: OTHER });
  assert.deepEqual(o.json.missingProfile, ["faculty", "department", "teacher", "city"]);
  const a = await call("GET", "/api/order-options", { id: ADMIN });
  assert.equal(a.json.needsStudent, false);
  assert.equal(a.json.isFree, true);
  assert.equal(a.json.titlePage, false);        // admin hujjatida titul yo'q
  assert.equal(u.json.titlePage, true);         // oddiy foydalanuvchida bor
  assert.deepEqual(a.json.methods, []);
});

test("quote: narx botdagi bilan bir xil; noto'g'ri qiymatlar xato bilan", async () => {
  const q = await call("POST", "/api/orders/quote", { body: { draft: draft() } });
  assert.equal(q.json.ok, true);
  assert.equal(q.json.amount, 50000);
  const m = await call("POST", "/api/orders/quote", { body: { draft: draft({ workType: "mustaqil", count: 15 }) } });
  assert.equal(m.json.amount, 45000);
  const bad = await call("POST", "/api/orders/quote", { body: { draft: draft({ topic: "ab", count: 99, language: "de", studentName: "" }) } });
  assert.equal(bad.json.ok, false);
  assert.deepEqual(Object.keys(bad.json.errors).sort(), ["count", "language", "studentName", "topic"]);
});

test("karta orqali: buyurtma yaratiladi, karta ko'rsatiladi, chek adminlarga boradi", async () => {
  const r = await call("POST", "/api/orders", { body: { draft: draft({ contentText: "Bu yuklangan kontent matni, yigirma belgidan uzun." }), method: "manual" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.payment.kind, "manual");
  assert.equal(r.json.payment.cardNumber, "8600 1234 5678 9012");
  assert.equal(r.json.order.status, "awaiting_payment");
  const o = db.getOrder(r.json.orderId);
  assert.equal(o.amount, 50000);
  assert.equal(o.language, "o'zbek");
  assert.equal(o.student_group, "21-MTI-1");
  assert.equal(o.city, "Qarshi");
  assert.equal(o.has_content, 1);
  assert.equal(o.payment_method, "manual");
  // Buyurtma sahifasi karta ma'lumotini qayta beradi
  assert.equal((await call("GET", "/api/orders/" + o.id)).json.order.card.cardHolder, "Test Karta");

  // Begona chek yubora olmaydi; noto'g'ri tur rad etiladi
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  assert.equal((await call("POST", "/api/orders/" + o.id + "/receipt", { id: OTHER, raw: png, type: "image/png" })).status, 404);
  assert.equal((await call("POST", "/api/orders/" + o.id + "/receipt", { raw: Buffer.from("x"), type: "text/plain" })).status, 415);

  sentToAdmins.length = 0;
  const rc = await call("POST", "/api/orders/" + o.id + "/receipt", { raw: png, type: "image/png" });
  assert.equal(rc.status, 200);
  assert.equal(db.getOrder(o.id).status, "awaiting_approval");
  assert.equal(sentToAdmins.length, 1);
  assert.equal(sentToAdmins[0].chatId, ADMIN);
  assert.equal(sentToAdmins[0].type, "photo");
  assert.match(sentToAdmins[0].opts.caption, new RegExp("Buyurtma: #" + o.id));
  assert.deepEqual(sentToAdmins[0].opts.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ["approve:" + o.id, "reject:" + o.id]);
  // Ikkinchi marta yuborib bo'lmaydi
  assert.equal((await call("POST", "/api/orders/" + o.id + "/receipt", { raw: png, type: "image/png" })).status, 409);
});

test("inPAY: havola qaytadi, bot manziliga qaytish; xato bo'lsa buyurtma 'failed'", async () => {
  const r = await call("POST", "/api/orders", { body: { draft: draft({ workType: "mustaqil", count: 12 }), method: "inpay" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.payment.kind, "inpay");
  assert.equal(r.json.payment.checkoutUrl, "https://checkout.example/pay_" + r.json.orderId);
  assert.equal(payments.at(-1).returnUrl, "https://t.me/slide_test_bot");
  assert.equal(payments.at(-1).amount, 36000);
  // Qayta havola olish
  const again = await call("POST", "/api/orders/" + r.json.orderId + "/pay");
  assert.equal(again.status, 200);
  assert.match(again.json.checkoutUrl, /checkout\.example/);

  inpayFails = true;
  const f = await call("POST", "/api/orders", { body: { draft: draft(), method: "inpay" } });
  inpayFails = false;
  assert.equal(f.status, 502);
  assert.equal(f.json.error, "payment_failed");
  assert.ok(adminNotes.some((t) => /inPAY/.test(t)));
});

test("bekor qilish faqat to'lanmagan o'z buyurtmasiga", async () => {
  const r = await call("POST", "/api/orders", { body: { draft: draft(), method: "manual" } });
  assert.equal((await call("POST", "/api/orders/" + r.json.orderId + "/cancel", { id: OTHER })).status, 404);
  assert.equal((await call("POST", "/api/orders/" + r.json.orderId + "/cancel")).status, 200);
  assert.equal(db.getOrder(r.json.orderId).status, "cancelled");
  assert.equal((await call("POST", "/api/orders/" + r.json.orderId + "/cancel")).status, 409);
});

test("titul ma'lumoti yetishmasa buyurtma yaratilmaydi; o'chirilgan usul rad etiladi", async () => {
  const r = await call("POST", "/api/orders", { id: OTHER, body: { draft: draft(), method: "manual" } });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "profile_missing");
  assert.deepEqual(r.json.missing, ["faculty", "department", "teacher", "city"]);
  db.setSetting("manual_enabled", "0");
  const m = await call("POST", "/api/orders", { body: { draft: draft(), method: "manual" } });
  db.setSetting("manual_enabled", "1");
  assert.equal(m.json.error, "method_unavailable");
});

test("bepul (admin): to'lovsiz darhol tayyorlashga yuboriladi, ism-guruh so'ralmaydi", async () => {
  fulfilled.length = 0;
  const r = await call("POST", "/api/orders", { id: ADMIN, body: { draft: { workType: "taqdimot", topic: "Admin sinovi", count: 8, language: "ru" } } });
  assert.equal(r.status, 201);
  assert.equal(r.json.payment.kind, "free");
  await new Promise((res) => setImmediate(res));
  assert.deepEqual(fulfilled, [r.json.orderId]);
  const o = db.getOrder(r.json.orderId);
  assert.equal(o.status, "paid");
  assert.equal(o.amount, 0);
  assert.equal(o.language, "rus");
  assert.equal(o.no_title, 1);
});

test("bepul foydalanuvchi (VIP): titul bo'limi yo'q, ism-guruh va titul so'ralmaydi, buyurtma titulsiz", async () => {
  const VIP = 450;
  db.addFreeUser(VIP, "", ADMIN);
  const opt = await call("GET", "/api/order-options", { id: VIP });
  assert.equal(opt.json.titlePage, false);
  assert.equal(opt.json.needsStudent, false);
  assert.deepEqual(opt.json.missingProfile, []);
  // titul maydonlari yuborilsa ham saqlanmaydi va buyurtmaga yozilmaydi
  const r = await call("POST", "/api/orders", { id: VIP, body: { draft: { workType: "mustaqil", topic: "VIP sinovi", count: 12, language: "uz",
    profile: { university: "QDTU", faculty: "Energetika", department: "", teacher: "", city: "Qarshi" } } } });
  assert.equal(r.status, 201);
  assert.equal(r.json.payment.kind, "free");
  const o = db.getOrder(r.json.orderId);
  assert.equal(o.no_title, 1);
  assert.equal(o.university, null);
  assert.equal(o.student_name, null);
});

test("oddiy foydalanuvchi buyurtmalari titulli qoladi (no_title = 0)", async () => {
  const mine = db.listOrdersByUser(USER, 20);
  assert.ok(mine.length > 0);
  for (const o of mine) assert.equal(o.no_title, 0);
});

test("tayyorlanayotgan buyurtmada jarayon foizi ko'rinadi", async () => {
  const id = db.createOrder({ user_tg_id: USER, topic: "Jarayon", slides: 8, amount: 40000, currency: "so'm", status: "generating" });
  liveProgress.set(id, 42, "Slaydlar yozilmoqda");
  const r = await call("GET", "/api/orders/" + id);
  assert.deepEqual(r.json.order.progress, { percent: 42, phase: "Slaydlar yozilmoqda" });
});

test("kontent fayli: .txt dan matn olinadi; boshqa tur rad etiladi", async () => {
  const txt = Buffer.from("Birinchi bob. Quyosh energiyasi haqida batafsil ma'lumot.", "utf8");
  const ok = await call("POST", "/api/content", { raw: txt, type: "x-name:" + encodeURIComponent("ma'ruza.txt") });
  assert.equal(ok.status, 200);
  assert.match(ok.json.text, /Quyosh energiyasi/);
  assert.equal((await call("POST", "/api/content", { raw: txt, type: "x-name:rasm.exe" })).status, 415);
  const empty = await call("POST", "/api/content", { raw: Buffer.from("abc"), type: "x-name:a.docx" });
  assert.equal(empty.status, 422);
});

test("oxirgi buyurtmadagi ism-guruh formaga taklif qilinadi", async () => {
  const u = await call("GET", "/api/order-options");
  assert.deepEqual(u.json.lastStudent, { name: "Toshmatov Jasur", group: "21-MTI-1" });
  const n = await call("GET", "/api/order-options", { id: NEWBIE });
  assert.deepEqual(n.json.lastStudent, { name: "", group: "" });
});

test("bitta sahifali forma: titul maydonlari ixtiyoriy, to'ldirilgani eslab qolinadi", async () => {
  const NEW2 = 500;
  const opts = await call("GET", "/api/order-options", { id: NEW2 });
  assert.deepEqual(opts.json.profile, { university: "", faculty: "", department: "", teacher: "", city: "" });
  const bad = await call("POST", "/api/orders", { id: NEW2, body: { draft: { ...draft(), profile: { university: "Q" } }, method: "manual" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "invalid");
  assert.ok(bad.json.errors.university);
  const r = await call("POST", "/api/orders", { id: NEW2, body: { draft: { ...draft(), profile: { university: "QDTU", faculty: "", teacher: "  " } }, method: "manual" } });
  assert.equal(r.status, 201);
  const o = db.getOrder(r.json.orderId);
  assert.equal(o.university, "QDTU");
  assert.equal(o.faculty || "", "");
  assert.equal(o.teacher || "", "");
  const again = await call("GET", "/api/order-options", { id: NEW2 });
  assert.equal(again.json.profile.university, "QDTU");
  assert.equal(again.json.profile.faculty, "");
});
