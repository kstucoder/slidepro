// src/webapp/api.js
// Mini App uchun JSON API. Har so'rov "Authorization: tma <initData>" bilan keladi.
// Bot bilan bir jarayonda ishlaydi (SQLite bitta yozuvchi), mantiq src/services/ da.
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { validateInitData } = require("./auth");
const db = require("../db");
const access = require("../services/access");
const orders = require("../services/orders");
const info = require("../services/info");
const profileSvc = require("../services/profile");
const checkout = require("../services/checkout");
const liveProgress = require("../services/live-progress");

// Oddiy cheklov: har foydalanuvchiga daqiqasiga N ta so'rov
function rateLimiter({ perMinute = 60, now = () => Date.now() } = {}) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const arr = (hits.get(key) || []).filter((x) => t - x < 60_000);
    arr.push(t);
    hits.set(key, arr);
    if (hits.size > 5000) hits.clear();
    return arr.length <= perMinute;
  };
}

// Xato javobi: CheckoutError → { error, ...qo'shimcha }
function sendError(res, e, where) {
  if (e instanceof checkout.CheckoutError) return res.status(e.status).json({ error: e.code, ...e.extra });
  console.error("[api] " + where + ":", e && e.message);
  return res.status(500).json({ error: "server_error" });
}

// Buyurtma ko'rinishi + tayyorlanayotgan bo'lsa jarayon foizi
function orderView(o) {
  const v = orders.publicView(o);
  if (o && (o.status === "generating" || o.status === "paid")) v.progress = liveProgress.get(o.id);
  if (o && o.status === "awaiting_payment" && o.payment_method === "manual") v.card = checkout.cardInfo();
  return v;
}

// Telegram profil rasmi: Bot API orqali olinadi va qisqa vaqt xotirada saqlanadi.
// Fayl manzilida bot tokeni bo'ladi, shuning uchun rasm faqat server orqali beriladi.
const AVATAR_TTL_MS = 6 * 3600 * 1000;
const AVATAR_MAX_BYTES = 1024 * 1024;

function createAvatarLoader(deps) {
  const cache = new Map(); // userId -> { at, buf?, type? }
  const fetchFile = deps.fetchFile || (async (filePath) => {
    const r = await fetch("https://api.telegram.org/file/bot" + deps.botToken + "/" + filePath);
    if (!r.ok) throw new Error("telegram file " + r.status);
    return Buffer.from(await r.arrayBuffer());
  });
  return async function load(userId) {
    const hit = cache.get(userId);
    if (hit && Date.now() - hit.at < AVATAR_TTL_MS) return hit;
    let entry = { at: Date.now() };
    const api = deps.api;
    if (api && typeof api.getUserProfilePhotos === "function" && typeof api.getFile === "function") {
      const r = await api.getUserProfilePhotos(userId, { limit: 1 });
      const sizes = r && Array.isArray(r.photos) && r.photos[0];
      if (sizes && sizes.length) {
        // Kichik, lekin aniq ko'rinadigan o'lcham (odatda 160 yoki 320 px)
        const pick = sizes.find((s) => s.width >= 160) || sizes[sizes.length - 1];
        const f = await api.getFile(pick.file_id);
        if (f && f.file_path && (!f.file_size || f.file_size <= AVATAR_MAX_BYTES)) {
          const buf = await fetchFile(f.file_path);
          if (buf && buf.length && buf.length <= AVATAR_MAX_BYTES) entry = { at: Date.now(), buf, type: "image/jpeg" };
        }
      }
    }
    if (cache.size > 1000) cache.clear();
    cache.set(userId, entry);
    return entry;
  };
}

// deps: { botToken, api (bot.api), botUsername(): string, maxAgeSec?, perMinute?, checkoutDeps?, fetchFile? }
function createApiRouter(deps) {
  const router = express.Router();
  const allow = rateLimiter({ perMinute: deps.perMinute || 60 });
  const sendLimit = rateLimiter({ perMinute: 5 });
  const createLimit = rateLimiter({ perMinute: 6 });
  const uploadLimit = rateLimiter({ perMinute: 6 });
  const botUsername = () => { try { return deps.botUsername ? deps.botUsername() : ""; } catch (_) { return ""; } };
  const coDeps = () => ({ ...(deps.checkoutDeps || {}), botUsername: botUsername() });
  const loadAvatar = createAvatarLoader(deps);

  // Buyurtma tanasida yuklangan matn bo'lishi mumkin: shu yo'lga kattaroq chegara
  const jsonSmall = express.json({ limit: "100kb" });
  const jsonOrder = express.json({ limit: "1mb" });

  // Kirish: imzo tekshiruvi
  router.use((req, res, next) => {
    const h = req.get("authorization") || "";
    const m = h.match(/^tma\s+(.+)$/i);
    try {
      const auth = validateInitData(m ? m[1] : "", deps.botToken, deps.maxAgeSec ? { maxAgeSec: deps.maxAgeSec } : {});
      req.tgUser = auth.user;
      req.startParam = auth.startParam;
    } catch (e) {
      return res.status(401).json({ error: "unauthorized", reason: e.code || "bad" });
    }
    if (!allow(req.tgUser.id)) return res.status(429).json({ error: "too_many_requests" });
    next();
  });

  // Tana imzo tekshiruvidan keyin o'qiladi
  router.use((req, res, next) => (req.method === "POST" && (req.path === "/orders" || req.path === "/orders/quote") ? jsonOrder : jsonSmall)(req, res, next));

  router.get("/me", (req, res) => {
    const u = req.tgUser;
    db.upsertUser(u.id, u.username, u.first_name);
    res.json({
      user: { id: u.id, username: u.username || "", firstName: u.first_name || "", lastName: u.last_name || "",
        photoUrl: typeof u.photo_url === "string" && /^https:\/\//.test(u.photo_url) ? u.photo_url : "" },
      isAdmin: access.isAdmin(u.id),
      isSuperAdmin: access.isSuperAdmin(u.id),
      isFree: access.isFree(u.id),
      profile: profileSvc.get(u.id),
      profileFields: profileSvc.FIELDS,
      prices: info.prices(),
      limits: info.limits(),
      support: info.supportUsername(),
      botUsername: deps.botUsername ? deps.botUsername() : "",
      helpSteps: info.HELP_STEPS,
      startParam: req.startParam,
    });
  });

  // Profil rasmi (Telegram akkauntidagi). Rasm bo'lmasa yoki yopiq bo'lsa 404.
  router.get("/avatar", async (req, res) => {
    try {
      const a = await loadAvatar(req.tgUser.id);
      if (!a.buf) return res.status(404).json({ error: "no_photo" });
      res.set("content-type", a.type).set("cache-control", "private, max-age=3600").send(a.buf);
    } catch (e) {
      const msg = String((e && e.message) || e).replace(/bot\d+:[\w-]+/g, "bot***");
      console.error("[api] avatar:", msg);
      res.status(404).json({ error: "no_photo" });
    }
  });

  router.get("/prices", (req, res) => {
    res.json({ ...info.prices(), isFree: access.isFree(req.tgUser.id) });
  });

  router.get("/profile", (req, res) => {
    res.json({ profile: profileSvc.get(req.tgUser.id), fields: profileSvc.FIELDS });
  });

  router.put("/profile", (req, res) => {
    const u = req.tgUser;
    db.upsertUser(u.id, u.username, u.first_name);
    const r = profileSvc.save(u.id, req.body && req.body.profile);
    res.status(r.ok ? 200 : 400).json(r);
  });

  router.get("/orders", (req, res) => {
    const page = parseInt(req.query.page, 10) || 0;
    const r = orders.listForUser(req.tgUser.id, page, 10);
    res.json({ ...r, items: r.items.map(orderView) });
  });

  function loadOrder(req, res) {
    const id = parseInt(req.params.id, 10);
    const o = Number.isSafeInteger(id) ? db.getOrder(id) : null;
    if (!orders.canSee(o, req.tgUser.id, access.isAdmin(req.tgUser.id))) {
      res.status(404).json({ error: "not_found" });
      return null;
    }
    return o;
  }

  router.get("/orders/:id", (req, res) => {
    const o = loadOrder(req, res);
    if (o) res.json({ order: orderView(o) });
  });

  // Tayyor faylni so'rovchining o'z chatiga yuborish
  router.post("/orders/:id/send", async (req, res) => {
    const o = loadOrder(req, res);
    if (!o) return;
    if (!orders.hasFile(o)) return res.status(409).json({ error: "not_ready" });
    if (!sendLimit(req.tgUser.id)) return res.status(429).json({ error: "too_many_requests" });
    try {
      await orders.sendOrderFile(deps.api, req.tgUser.id, o);
      res.json({ ok: true });
    } catch (e) {
      console.error("[api] send:", e.message);
      res.status(502).json({ error: "send_failed" });
    }
  });

  // ── Buyurtma berish ──
  router.get("/order-options", (req, res) => {
    try { res.json(checkout.options(req.tgUser.id, deps.checkoutDeps || {})); }
    catch (e) { sendError(res, e, "options"); }
  });

  // Narxni oldindan hisoblash (va xatolarni ko'rsatish)
  router.post("/orders/quote", (req, res) => {
    const id = req.tgUser.id;
    const v = checkout.validateDraft(req.body && req.body.draft, { isAdmin: access.isAdmin(id) });
    const amount = v.clean.workType && (v.clean.slides || v.clean.pages) ? checkout.priceFor(id, v.clean) : null;
    res.json({ ok: v.ok, errors: v.errors, amount });
  });

  router.post("/orders", async (req, res) => {
    const u = req.tgUser;
    if (!createLimit(u.id)) return res.status(429).json({ error: "too_many_requests" });
    db.upsertUser(u.id, u.username, u.first_name);
    try {
      const r = await checkout.createOrder(u.id, req.body && req.body.draft, req.body && req.body.method, coDeps());
      res.status(201).json({ ...r, order: orderView(db.getOrder(r.orderId)) });
    } catch (e) { sendError(res, e, "create"); }
  });

  // To'lanmagan inPAY buyurtmasi uchun yangi havola
  router.post("/orders/:id/pay", async (req, res) => {
    if (!createLimit(req.tgUser.id)) return res.status(429).json({ error: "too_many_requests" });
    try { res.json(await checkout.repay(req.tgUser.id, req.params.id, coDeps())); }
    catch (e) { sendError(res, e, "repay"); }
  });

  router.post("/orders/:id/cancel", (req, res) => {
    try { res.json(checkout.cancel(req.tgUser.id, req.params.id)); }
    catch (e) { sendError(res, e, "cancel"); }
  });

  // Karta orqali to'lov cheki (rasm yoki PDF, xom tana)
  router.post("/orders/:id/receipt",
    express.raw({ type: ["image/*", "application/pdf"], limit: "10mb" }),
    async (req, res) => {
      if (!uploadLimit(req.tgUser.id)) return res.status(429).json({ error: "too_many_requests" });
      if (!Buffer.isBuffer(req.body)) return res.status(415).json({ error: "bad_file" });
      try { res.json(await checkout.submitReceipt(deps.api, req.tgUser, req.params.id, req.body, req.get("content-type"))); }
      catch (e) { sendError(res, e, "receipt"); }
    });

  // Kontent fayli (.docx/.txt/.pdf) → matn
  router.post("/content",
    express.raw({ type: () => true, limit: "15mb" }),
    async (req, res) => {
      if (!uploadLimit(req.tgUser.id)) return res.status(429).json({ error: "too_many_requests" });
      const name = decodeURIComponent(req.get("x-file-name") || "fayl");
      const ext = path.extname(name).toLowerCase();
      if (![".txt", ".md", ".docx", ".pdf"].includes(ext)) return res.status(415).json({ error: "bad_file" });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "empty_file" });
      const extract = deps.extractText || require("../content/extract").extractText;
      const tmp = path.join(os.tmpdir(), "sp_" + req.tgUser.id + "_" + Date.now() + ext);
      try {
        fs.writeFileSync(tmp, req.body);
        const raw = await extract(tmp, name);
        const text = checkout.validateDraft({ contentText: raw }).clean.contentText;
        if (text.length < 20) return res.status(422).json({ error: "no_text" });
        res.json({ text, length: text.length });
      } catch (e) {
        console.error("[api] content:", e.message);
        res.status(422).json({ error: "read_failed" });
      } finally { fs.unlink(tmp, () => {}); }
    });

  router.use((_req, res) => res.status(404).json({ error: "not_found" }));
  return router;
}

module.exports = { createApiRouter, rateLimiter };
