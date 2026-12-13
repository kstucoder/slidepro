// src/webapp/api.js
// Mini App uchun JSON API. Har so'rov "Authorization: tma <initData>" bilan keladi.
// Bot bilan bir jarayonda ishlaydi (SQLite bitta yozuvchi), mantiq src/services/ da.
const express = require("express");
const { validateInitData } = require("./auth");
const db = require("../db");
const access = require("../services/access");
const orders = require("../services/orders");
const info = require("../services/info");
const profileSvc = require("../services/profile");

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

// deps: { botToken, api (bot.api), botUsername(): string, maxAgeSec?, perMinute? }
function createApiRouter(deps) {
  const router = express.Router();
  const allow = rateLimiter({ perMinute: deps.perMinute || 60 });
  const sendLimit = rateLimiter({ perMinute: 5 });

  router.use(express.json({ limit: "100kb" }));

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

  router.get("/me", (req, res) => {
    const u = req.tgUser;
    db.upsertUser(u.id, u.username, u.first_name);
    res.json({
      user: { id: u.id, username: u.username || "", firstName: u.first_name || "" },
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
    res.json({ ...r, items: r.items.map(orders.publicView) });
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
    if (o) res.json({ order: orders.publicView(o) });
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

  router.use((_req, res) => res.status(404).json({ error: "not_found" }));
  return router;
}

module.exports = { createApiRouter, rateLimiter };
