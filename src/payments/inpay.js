// src/payments/inpay.js
// inPAY (REST API v2, Hosted Checkout) integratsiyasi.
// Hujjat: https://inpay.uz/api/v2/
//
// Oqim: createPayment (POST /payments/) → foydalanuvchi checkout_url da to'laydi →
//   1) asosiy yo'l: pollPending() GET /payments/{id} bilan holatni o'zi so'raydi
//      (Railway servisi tashqi domensiz ham ishlaydi);
//   2) ixtiyoriy: PUBLIC_URL va INPAY_WEBHOOK_SECRET berilsa, inPAY imzolangan
//      payment.succeeded webhook'ini /payments/inpay ga yuboradi.
// Webhook imzosi: X-Inpay-Signature: t=<unix>,v1=HMAC_SHA256(sir, t + "." + xom_tana), 5 daqiqa tolerans.
//
// Kalitlar (INPAY_SECRET_KEY, INPAY_WEBHOOK_SECRET) faqat Railway Variables'da turadi.

const crypto = require("crypto");
const { config } = require("../config");
const { getOrder, updateOrder, findOrderByProviderTx, listOrdersByStatuses } = require("../db");
const fulfill = require("./fulfill");

const API_BASE = "https://inpay.uz/api/v2";
const SIGNATURE_TOLERANCE_S = 300;
const REQUEST_TIMEOUT_MS = 15_000;
const MIN_AMOUNT = 1000;
const POLL_MAX_AGE_MS = 24 * 3600 * 1000;
// Holat so'rash oralig'i buyurtma yoshiga qarab: yangisi tez, eskisi sekin
function pollIntervalMs(ageMs) { return ageMs < 10 * 60e3 ? 5_000 : ageMs < 60 * 60e3 ? 30_000 : 5 * 60e3; }
const lastPolled = new Map();

function isConfigured() { return !!(config.inpay && config.inpay.secretKey); }
function isTestKey() { return String((config.inpay && config.inpay.secretKey) || "").startsWith("sk_test_"); }

// ── API so'rovlari ─────────────────────────────────────────
async function apiRequest(method, path, body, extraHeaders = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(API_BASE + path, {
      method,
      headers: { Authorization: "Bearer " + config.inpay.secretKey, "Content-Type": "application/json", Accept: "application/json", ...extraHeaders },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.success === false) {
      const msg = json && json.error ? `${json.error.code || res.status}: ${json.error.message || ""}` : `HTTP ${res.status}`;
      throw new Error("inPAY: " + msg);
    }
    return json.data;
  } finally { clearTimeout(timer); }
}

// To'lov yaratish → { id, checkoutUrl }. inPAY to'lov id'si buyurtmaning provider_tx ustuniga yoziladi.
async function createPayment(order, { returnUrl } = {}) {
  if (!isConfigured()) throw new Error("inPAY sozlanmagan");
  const amount = Math.round(Number(order.amount));
  if (!(amount >= MIN_AMOUNT)) throw new Error("inPAY: summa " + MIN_AMOUNT + " dan kam");
  const body = {
    amount, currency: "UZS",
    description: "Buyurtma #" + order.id,
    metadata: { order_id: String(order.id) },
  };
  if (returnUrl) body.return_url = returnUrl;
  // Webhook faqat sir sozlangan bo'lsa so'raladi; aks holda holat so'rash ishlaydi
  if (config.publicUrl && config.inpay.webhookSecret) body.webhook_url = config.publicUrl.replace(/\/+$/, "") + "/payments/inpay";
  const data = await apiRequest("POST", "/payments/", body, { "Idempotency-Key": "order-" + order.id });
  if (!data || !data.id || !data.checkout_url) throw new Error("inPAY: checkout_url qaytmadi");
  updateOrder(order.id, { payment_method: "inpay", provider_tx: String(data.id) });
  return { id: String(data.id), checkoutUrl: data.checkout_url };
}

async function getPayment(id) {
  return apiRequest("GET", "/payments/" + encodeURIComponent(id));
}

// ── Imzo ───────────────────────────────────────────────────
// header: "t=1727685600,v1=<hex>". Yaroqli bo'lsa true.
function verifySignature(rawBody, header, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || !header || rawBody == null) return false;
  const parts = {};
  for (const p of String(header).split(",")) {
    const i = p.indexOf("=");
    if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  }
  const t = parts.t, v1 = parts.v1;
  if (!/^\d+$/.test(t || "") || !/^[a-f0-9]+$/i.test(v1 || "")) return false;
  if (Math.abs(nowSec - Number(t)) > SIGNATURE_TOLERANCE_S) return false;
  const expected = crypto.createHmac("sha256", secret).update(t + "." + rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8"), b = Buffer.from(v1.toLowerCase(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── To'lovni yakunlash (webhook va polling uchun umumiy, takroriy chaqiruvga chidamli) ──
// Natija: "paid" | "already" | "ignored" | "amount_mismatch" | "not_found"
function settle(order, payment) {
  if (!order) return "not_found";
  if (["done", "paid", "generating"].includes(order.status)) return "already";
  // Faqat to'lov kutilayotgan buyurtma yopiladi (inPAY muddati o'tgan to'lov keyin ham
  // succeeded bo'lishi mumkin; bizdagi buyurtma awaiting_payment holatida qoladi)
  if (order.status !== "awaiting_payment") return "ignored";
  if (Math.round(Number(payment.amount)) !== Math.round(Number(order.amount))) return "amount_mismatch";
  updateOrder(order.id, { status: "paid", payment_method: "inpay", provider_tx: String(payment.id) });
  setImmediate(() => fulfill.fulfillOrder(order.id).catch(() => {}));
  return "paid";
}

function findOrder(payment) {
  const byTx = payment.id ? findOrderByProviderTx(String(payment.id)) : null;
  if (byTx) return byTx;
  const oid = parseInt(payment.metadata && payment.metadata.order_id, 10);
  return oid ? getOrder(oid) : null;
}

// ── Webhook (Express handler; req.rawBody server.js da saqlanadi) ──
function webhook(req, res) {
  if (!config.inpay.webhookSecret) return res.status(503).json({ received: false, error: "inPAY webhook is not configured" });
  const raw = req.rawBody;
  if (raw == null) return res.status(400).json({ received: false, error: "no body" });
  if (!verifySignature(raw, req.headers["x-inpay-signature"], config.inpay.webhookSecret)) {
    return res.status(401).json({ received: false, error: "invalid signature" });
  }
  try {
    const ev = req.body || {};
    if (ev.type !== "payment.succeeded") return res.json({ received: true });
    const p = (ev.data && ev.data.object) || {};
    // Sinov to'lovi jonli kalit bilan ishlayotgan botda buyurtmani yopib yubormasin
    if ((ev.livemode === false || p.livemode === false) && !isTestKey()) return res.json({ received: true, ignored: "test" });
    if (p.status && p.status !== "succeeded") return res.json({ received: true });
    const order = findOrder(p);
    const result = settle(order, p);
    if (result === "amount_mismatch") fulfill.notifyAdmins(`⚠️ inPAY #${order.id} summa mos emas: kelgan ${p.amount}, kutilgan ${order.amount}. Qo'lda tekshiring.`);
    if (result === "not_found") console.warn("[inpay] buyurtma topilmadi:", p.id);
    return res.json({ received: true });
  } catch (e) {
    console.error("[inpay] webhook xato:", e.message);
    return res.status(500).json({ received: false });
  }
}

// ── Holat so'rash: webhook bo'lmasa yoki kelmay qolsa to'lovni o'zimiz tekshiramiz ──
async function pollPending(now = Date.now(), get = getPayment) {
  if (!isConfigured()) return 0;
  const orders = listOrdersByStatuses(["awaiting_payment"], 100)
    .filter(o => o.payment_method === "inpay" && o.provider_tx && now - (o.created_at || 0) < POLL_MAX_AGE_MS)
    .filter(o => now - (lastPolled.get(o.id) || 0) >= pollIntervalMs(now - (o.created_at || 0)))
    .slice(0, 20);
  let paid = 0;
  for (const o of orders) {
    lastPolled.set(o.id, now);
    try {
      const p = await get(o.provider_tx);
      if (p && p.status === "succeeded") {
        const r = settle(getOrder(o.id), p);
        if (r === "paid") { paid++; lastPolled.delete(o.id); }
        else if (r === "amount_mismatch") { fulfill.notifyAdmins(`⚠️ inPAY #${o.id} summa mos emas: kelgan ${p.amount}, kutilgan ${o.amount}. Qo'lda tekshiring.`); updateOrder(o.id, { status: "failed" }); }
      }
    } catch (e) { console.warn("[inpay] poll #" + o.id + ":", e.message); }
  }
  return paid;
}

let _polling = false;
function startPolling(everyMs = 5_000) {
  const t = setInterval(() => {
    if (_polling) return; // oldingi tekshiruv tugamagan bo'lsa takrorlamaymiz
    _polling = true;
    pollPending().catch(() => {}).finally(() => { _polling = false; });
  }, everyMs);
  if (t.unref) t.unref();
  return t;
}

module.exports = {
  MIN_AMOUNT, isConfigured, createPayment, getPayment, verifySignature, settle, webhook, pollPending, startPolling, pollIntervalMs,
};
