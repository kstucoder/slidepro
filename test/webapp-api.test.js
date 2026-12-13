// Mini App API: haqiqiy Express server, xotiradagi SQLite, tarmoqsiz bot API.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadDb, stub } = require("./helpers/sqlite-shim");

const db = loadDb();
const TOKEN = "123456:ABC-test";
const ADMIN = 100, USER = 200, OTHER = 300;
stub("config.js", { config: {
  botToken: TOKEN, adminIds: [ADMIN], minSlides: 6, maxSlides: 20, minPages: 10, maxPages: 40,
  port: 0, publicUrl: "",
} });
stub("payments/inpay.js", { webhook: (_q, res) => res.json({ ok: true }) });

const { createApp } = require("../src/server");
const { signInitData } = require("../src/webapp/auth");

const sent = [];
const fakeApi = {
  sendDocument: async (chatId, file, opts) => { sent.push({ chatId, file, opts }); return {}; },
  // Profil rasmi: faqat OTHER foydalanuvchida rasm bor
  getUserProfilePhotos: async (id) => (id === OTHER
    ? { total_count: 1, photos: [[{ file_id: "small", width: 160, height: 160 }, { file_id: "big", width: 640, height: 640 }]] }
    : { total_count: 0, photos: [] }),
  getFile: async (fileId) => ({ file_id: fileId, file_path: "photos/" + fileId + ".jpg", file_size: 4 }),
};
const fetchedFiles = [];
const fetchFile = async (p) => { fetchedFiles.push(p); return Buffer.from([0xff, 0xd8, 0xff, 0xd9]); };
const dist = fs.mkdtempSync(path.join(os.tmpdir(), "webapp-dist-"));
fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>SlidePro</title>");
const app = createApp({ webapp: { api: fakeApi, botUsername: () => "slide_test_bot", fetchFile }, distDir: dist });

let base, server;
test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.after(() => server.close());

const initFor = (id, extra = {}) => signInitData({
  auth_date: String(Math.floor(Date.now() / 1000)),
  user: { id, first_name: "U" + id, username: "u" + id }, ...extra,
}, TOKEN);
async function call(method, url, { id = USER, body, auth } = {}) {
  const headers = { "content-type": "application/json" };
  if (auth !== null) headers.authorization = auth || "tma " + initFor(id);
  const r = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (_) {}
  return { status: r.status, json, text };
}

test("imzosiz yoki soxta so'rov 401", async () => {
  assert.equal((await call("GET", "/api/me", { auth: null })).status, 401);
  assert.equal((await call("GET", "/api/me", { auth: "tma auth_date=1&hash=" + "0".repeat(64) })).status, 401);
});

test("/api/me: foydalanuvchi, admin belgisi va sozlamalar; users jadvaliga yoziladi", async () => {
  db.setSetting("price_per_slide", "5000");
  const u = await call("GET", "/api/me", { id: USER });
  assert.equal(u.status, 200);
  assert.equal(u.json.user.id, USER);
  assert.equal(u.json.isAdmin, false);
  assert.equal(u.json.botUsername, "slide_test_bot");
  assert.equal(u.json.prices.perSlide, 5000);
  assert.equal(u.json.limits.maxPages, 40);
  assert.equal(u.json.profileFields.length, 5);
  assert.ok(db.getUser(USER));
  const a = await call("GET", "/api/me", { id: ADMIN });
  assert.equal(a.json.isAdmin, true);
  assert.equal(a.json.isSuperAdmin, true);
  assert.equal(a.json.isFree, true);
});

test("profil: saqlash, '-' kerak emas, qisqa qiymat xato; bot ham shu ma'lumotni ko'radi", async () => {
  const bad = await call("PUT", "/api/profile", { body: { profile: { university: "Q" } } });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.errors.university);
  const ok = await call("PUT", "/api/profile", { body: { profile: { university: "QDTU", faculty: "—", city: "Qarshi", hack: "x" } } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.profile.university, "QDTU");
  assert.equal(ok.json.profile.faculty, "-");
  const row = db.getProfile(USER);
  assert.equal(row.university, "QDTU");
  assert.equal(row.city, "Qarshi");
  const g = await call("GET", "/api/profile");
  assert.equal(g.json.profile.city, "Qarshi");
});

test("buyurtmalar: faqat o'ziniki, sahifalab, maxfiy maydonlarsiz", async () => {
  for (let i = 0; i < 12; i++) db.createOrder({ user_tg_id: USER, topic: "Mavzu " + i, slides: 10, amount: 50000, currency: "so'm", status: "awaiting_payment" });
  const done = db.createOrder({ user_tg_id: USER, work_type: "mustaqil", topic: "Tayyor ish", pages: 12, amount: 0, currency: "so'm", status: "done", content_text: "MAXFIY" });
  db.updateOrder(done, { file_id: "FILE1" });
  const otherId = db.createOrder({ user_tg_id: OTHER, topic: "Begona", slides: 8, amount: 1, currency: "so'm", status: "done" });

  const p0 = await call("GET", "/api/orders");
  assert.equal(p0.json.total, 13);
  assert.equal(p0.json.pages, 2);
  assert.equal(p0.json.items.length, 10);
  assert.equal(p0.json.items[0].id, Number(done));
  assert.equal(p0.json.items[0].workType, "mustaqil");
  assert.equal(p0.json.items[0].count, 12);
  assert.equal(p0.json.items[0].hasFile, true);
  assert.ok(!("content_text" in p0.json.items[0]) && !JSON.stringify(p0.json).includes("MAXFIY"));
  const p1 = await call("GET", "/api/orders?page=1");
  assert.equal(p1.json.items.length, 3);

  assert.equal((await call("GET", "/api/orders/" + otherId)).status, 404);
  assert.equal((await call("GET", "/api/orders/" + otherId, { id: ADMIN })).status, 200);
  assert.equal((await call("GET", "/api/orders/abc")).status, 404);
});

test("Chatga yuborish: tayyor fayl so'rovchining chatiga, tayyor bo'lmasa 409, begonaga 404", async () => {
  const list = await call("GET", "/api/orders");
  const ready = list.json.items.find((o) => o.hasFile);
  const notReady = list.json.items.find((o) => !o.hasFile);
  sent.length = 0;
  const r = await call("POST", "/api/orders/" + ready.id + "/send");
  assert.equal(r.status, 200);
  assert.deepEqual(sent.map((s) => [s.chatId, s.file]), [[USER, "FILE1"]]);
  assert.equal((await call("POST", "/api/orders/" + notReady.id + "/send")).status, 409);
  assert.equal((await call("POST", "/api/orders/" + ready.id + "/send", { id: OTHER })).status, 404);
});

test("/app: ilova sahifasi va ichki yo'llar index.html qaytaradi; /health o'zgarmagan", async () => {
  const a = await fetch(base + "/app");
  assert.equal(a.status, 200);
  assert.match(await a.text(), /SlidePro/);
  const b = await fetch(base + "/app/orders");
  assert.match(await b.text(), /SlidePro/);
  const h = await fetch(base + "/health");
  assert.equal((await h.json()).ok, true);
  assert.equal((await call("GET", "/api/nope")).status, 404);
});

test("/api/avatar: Telegram profil rasmi, rasm yo'q bo'lsa 404, kesh ishlaydi", async () => {
  const none = await call("GET", "/api/avatar", { id: USER });
  assert.equal(none.status, 404);
  assert.equal(none.json.error, "no_photo");
  const r = await fetch(base + "/api/avatar", { headers: { authorization: "tma " + initFor(OTHER) } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /image\/jpeg/);
  assert.match(r.headers.get("cache-control"), /private/);
  assert.equal(Buffer.from(await r.arrayBuffer()).length, 4);
  assert.deepEqual(fetchedFiles, ["photos/small.jpg"]);
  await call("GET", "/api/avatar", { id: OTHER });
  assert.equal(fetchedFiles.length, 1, "ikkinchi marta keshdan beriladi");
  assert.equal((await call("GET", "/api/avatar", { auth: null })).status, 401);
});

test("/api/me: photoUrl faqat https bo'lsa beriladi", async () => {
  const good = await call("GET", "/api/me", { auth: "tma " + signInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: { id: USER, first_name: "U", photo_url: "https://t.me/i/userpic/320/a.jpg" },
  }, TOKEN) });
  assert.equal(good.json.user.photoUrl, "https://t.me/i/userpic/320/a.jpg");
  const bad = await call("GET", "/api/me", { auth: "tma " + signInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: { id: USER, first_name: "U", photo_url: "javascript:alert(1)" },
  }, TOKEN) });
  assert.equal(bad.json.user.photoUrl, "");
});
