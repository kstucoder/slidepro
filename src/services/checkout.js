// src/services/checkout.js
// Buyurtma yaratish va to'lov: Mini App shu yerdan foydalanadi, botdagi chek
// (karta orqali to'lov) adminlarga ham shu yerdagi funksiya bilan yuboriladi.
// Bot oqimi bilan bir xil qoidalar: narx, bepul foydalanuvchi, ism-guruh, titul.
const { InputFile } = require("grammy");
const { config } = require("../config");
const db = require("../db");
const access = require("./access");
const { calcPrice, calcMustaqilPrice, currency, formatAmount } = require("../pricing");
const { requiresStudentDetails, hasTitlePage } = require("../order-flow");
const profile = require("../profile");

const LANGS = { uz: "o'zbek", ru: "rus", en: "ingliz" };
const MAX_TOPIC = 300;
const MAX_CONTENT = 200_000;   // belgi
const MAX_NAME = 120;

// Og'ir modullar (generator, inPAY) kerak bo'lganda yuklanadi
function lazyFulfill() { return require("../payments/fulfill"); }
function lazyInpay() { return require("../payments/inpay"); }

function clip(s, n) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n); }

function cleanContent(text) {
  const { cleanText } = require("../content/extract");
  return cleanText(String(text || "")).slice(0, MAX_CONTENT);
}

// Yoqilgan to'lov usullari (bot tugmalari bilan bir xil shart)
function paymentMethods({ inpay = lazyInpay() } = {}) {
  const out = [];
  if (db.getSetting("manual_enabled") === "1") out.push({ id: "manual", label: "Karta orqali (chek bilan)" });
  if (db.getSetting("inpay_enabled") === "1" && inpay.isConfigured())
    out.push({ id: "inpay", label: "inPAY (Uzcard, Humo, Click, Payme)", min: inpay.MIN_AMOUNT });
  return out;
}

function lastStudent(userId) {
  const o = db.lastStudentOrder(Number(userId));
  return o ? { name: o.student_name || "", group: o.student_group || "" } : { name: "", group: "" };
}

// Buyurtma formasi uchun hammasi bitta javobda
function options(userId, deps = {}) {
  const id = Number(userId);
  const free = access.isFree(id);
  const needsStudent = requiresStudentDetails({ isFree: free });
  return {
    isFree: free,
    needsStudent,
    // Admin va bepul foydalanuvchi hujjatida titul yo'q — ilova titul bo'limini ko'rsatmaydi
    titlePage: hasTitlePage({ isFree: free }),
    missingProfile: needsStudent ? profile.missingFields(db.getProfile(id)) : [],
    // Ilova formasi uchun: saqlangan titul ma'lumotlari ("-" bo'sh deb beriladi)
    profile: profile.snapshot(db.getProfile(id)),
    lastStudent: needsStudent ? lastStudent(id) : { name: "", group: "" },
    methods: access.isFree(id) ? [] : paymentMethods(deps),
    limits: { minSlides: config.minSlides, maxSlides: config.maxSlides, minPages: config.minPages, maxPages: config.maxPages },
    languages: Object.entries(LANGS).map(([code, name]) => ({ code, name })),
    currency: currency(),
  };
}

// Kiritilganlarni tekshirish. Natija: { ok, errors, clean }
function validateDraft(draft, { isAdmin = false, isFree = false } = {}) {
  const d = draft || {};
  const errors = {};
  const workType = d.workType === "mustaqil" ? "mustaqil" : d.workType === "taqdimot" ? "taqdimot" : null;
  if (!workType) errors.workType = "Ish turini tanlang";

  const topic = clip(d.topic, MAX_TOPIC);
  if (topic.length < 3) errors.topic = "Mavzu juda qisqa. To'liqroq yozing.";

  const count = Number(d.count);
  const [min, max] = workType === "mustaqil" ? [config.minPages, config.maxPages] : [config.minSlides, config.maxSlides];
  if (!Number.isInteger(count) || count < min || count > max) errors.count = min + "–" + max + " oralig'ida son tanlang";

  const language = LANGS[d.language];
  if (!language) errors.language = "Tilni tanlang";

  let studentName = "", studentGroup = "";
  const withTitle = hasTitlePage({ isAdmin, isFree });
  if (requiresStudentDetails({ isAdmin, isFree })) {
    studentName = clip(d.studentName, MAX_NAME);
    studentGroup = clip(d.studentGroup, MAX_NAME);
    if (studentName.length < 3) errors.studentName = "F.I.Sh. ni to'liq yozing";
    if (studentGroup.length < 1) errors.studentGroup = "Guruhingizni yozing";
  }

  let contentText = "";
  if (d.contentText != null && String(d.contentText).trim() !== "") {
    contentText = cleanContent(d.contentText);
    if (contentText.length < 20) errors.contentText = "Kontent juda qisqa. Ko'proq matn kiriting.";
  }

  // Ilovadagi bitta sahifali forma titul maydonlarini ham yuboradi. Ular ixtiyoriy:
  // bo'sh maydon titulda chiqmaydi, to'ldirilgani tekshiriladi.
  let titleProfile = null;
  if (withTitle && d.profile && typeof d.profile === "object") {
    titleProfile = {};
    for (const k of profile.KEYS) {
      const raw = d.profile[k];
      if (raw == null || String(raw).trim() === "") { titleProfile[k] = ""; continue; }
      const val = profile.normalize(raw);
      if (val == null) { errors[k] = "Kamida 2 ta harf yozing yoki bo'sh qoldiring"; continue; }
      titleProfile[k] = val === profile.SKIP ? "" : val;
    }
  }

  const clean = {
    workType, topic, language, studentName, studentGroup, titleProfile,
    slides: workType === "taqdimot" ? count : null,
    pages: workType === "mustaqil" ? count : null,
    hasContent: !!contentText, contentText,
  };
  return { ok: Object.keys(errors).length === 0, errors, clean };
}

function priceFor(userId, clean) {
  if (access.isFree(Number(userId))) return 0;
  return clean.workType === "mustaqil" ? calcMustaqilPrice(clean.pages) : calcPrice(clean.slides);
}

class CheckoutError extends Error {
  constructor(code, status = 400, extra = {}) { super(code); this.code = code; this.status = status; this.extra = extra; }
}

function cardInfo() {
  return { cardNumber: db.getSetting("card_number") || "", cardHolder: db.getSetting("card_holder") || "" };
}

// Buyurtma yaratish. method: "manual" | "inpay" (bepul foydalanuvchida e'tiborsiz).
// Natija: { orderId, amount, payment: { kind: "free" | "manual" | "inpay", ... } }
async function createOrder(userId, draft, method, deps = {}) {
  const id = Number(userId);
  const free = access.isFree(id);
  const v = validateDraft(draft, { isFree: free });
  if (!v.ok) throw new CheckoutError("invalid", 400, { errors: v.errors });
  const c = v.clean;

  const needsStudent = requiresStudentDetails({ isFree: free });
  const noTitle = !hasTitlePage({ isFree: free });
  const prof = db.getProfile(id);
  if (c.titleProfile) {
    // To'ldirilgan maydonlar keyingi buyurtmalar uchun eslab qolinadi
    for (const [k, v] of Object.entries(c.titleProfile)) if (v) db.saveProfileField(id, k, v);
  } else if (needsStudent) {
    const missing = profile.missingFields(prof);
    if (missing.length) throw new CheckoutError("profile_missing", 400, { missing });
  }

  const amount = priceFor(id, c);
  const base = {
    user_tg_id: id, work_type: c.workType, topic: c.topic, slides: c.slides, pages: c.pages,
    student_name: c.studentName, student_group: c.studentGroup, language: c.language,
    ...(noTitle ? {} : (c.titleProfile || profile.snapshot(prof))),
    has_content: c.hasContent, content_text: c.contentText,
    amount, currency: currency(), no_title: noTitle,
  };

  if (free) {
    const orderId = Number(db.createOrder({ ...base, amount: 0, status: "paid", payment_method: "free" }));
    const fulfill = deps.fulfill || lazyFulfill();
    setImmediate(() => Promise.resolve(fulfill.fulfillOrder(orderId)).catch((e) => console.error("[checkout] free #" + orderId + ":", e.message)));
    return { orderId, amount: 0, payment: { kind: "free" } };
  }

  const methods = paymentMethods(deps).map((m) => m.id);
  if (!methods.includes(method)) throw new CheckoutError("method_unavailable");
  const inpay = deps.inpay || lazyInpay();
  if (method === "inpay" && !(amount >= inpay.MIN_AMOUNT))
    throw new CheckoutError("amount_too_small", 400, { min: inpay.MIN_AMOUNT });

  const orderId = Number(db.createOrder({ ...base, status: "awaiting_payment", payment_method: method }));
  if (method === "manual") return { orderId, amount, payment: { kind: "manual", ...cardInfo() } };

  const pay = await startInpay(orderId, deps);
  return { orderId, amount, payment: { kind: "inpay", checkoutUrl: pay.checkoutUrl } };
}

// inPAY havolasi (yangi buyurtma yoki to'lanmagan buyurtma uchun qayta)
async function startInpay(orderId, deps = {}) {
  const inpay = deps.inpay || lazyInpay();
  const returnUrl = deps.botUsername ? "https://t.me/" + deps.botUsername : undefined;
  try {
    return await inpay.createPayment(db.getOrder(orderId), { returnUrl });
  } catch (e) {
    console.error("[checkout] inpay #" + orderId + ":", e.message);
    db.updateOrder(orderId, { status: "failed" });
    try { (deps.fulfill || lazyFulfill()).notifyAdmins("⚠️ inPAY to'lov yaratilmadi (#" + orderId + "): " + e.message); } catch (_) {}
    throw new CheckoutError("payment_failed", 502);
  }
}

function ownPending(userId, orderId) {
  const o = db.getOrder(Number(orderId));
  if (!o || o.user_tg_id !== Number(userId)) throw new CheckoutError("not_found", 404);
  if (o.status !== "awaiting_payment") throw new CheckoutError("wrong_status", 409, { status: o.status });
  return o;
}

// To'lanmagan inPAY buyurtmasi uchun havolani qayta olish
async function repay(userId, orderId, deps = {}) {
  const o = ownPending(userId, orderId);
  if (o.payment_method !== "inpay") throw new CheckoutError("wrong_method", 409);
  const pay = await startInpay(o.id, deps);
  return { checkoutUrl: pay.checkoutUrl };
}

// Foydalanuvchi to'lanmagan buyurtmasini bekor qiladi
function cancel(userId, orderId) {
  const o = ownPending(userId, orderId);
  db.updateOrder(o.id, { status: "cancelled" });
  return { ok: true };
}

// ── Chek: adminlarga tasdiqlash tugmalari bilan yuborish ──
function receiptCaption(order, from) {
  const isMustaqil = order.work_type === "mustaqil";
  return (isMustaqil ? "📝 Mustaqil ish cheki" : "🧾 Taqdimot cheki") + "\n\n" +
    "Buyurtma: #" + order.id + "\nMavzu: " + order.topic + "\n" +
    (isMustaqil ? "Sahifalar: " + (order.pages || "?") + "\n" : "Slaydlar: " + (order.slides || "?") + "\n") +
    "Summa: " + formatAmount(order.amount) + " " + currency() + "\n" +
    "Talaba: " + (order.student_name || "—") + " " + (order.student_group || "") + "\n" +
    "Foydalanuvchi: " + ((from && from.first_name) || "") + " (@" + ((from && from.username) || "—") + ", id:" + order.user_tg_id + ")";
}

function adminIds() {
  return [...new Set([...config.adminIds, ...db.listAdmins().map((a) => a.tg_id)])];
}

// receipt: { kind: "photo"|"document", fileId } yoki { kind: "photo"|"document", buffer, filename }
// Natija: nechta adminga yetgani
async function notifyReceipt(api, order, from, receipt) {
  const caption = receiptCaption(order, from);
  const reply_markup = { inline_keyboard: [[
    { text: "✅ Tasdiqlash", callback_data: "approve:" + order.id },
    { text: "❌ Rad etish", callback_data: "reject:" + order.id },
  ]] };
  let n = 0;
  let fileRef = receipt.fileId || null;
  for (const admin of adminIds()) {
    try {
      const file = fileRef || new InputFile(receipt.buffer, receipt.filename || "chek.jpg");
      const sent = receipt.kind === "photo"
        ? await api.sendPhoto(admin, file, { caption, reply_markup })
        : await api.sendDocument(admin, file, { caption, reply_markup });
      // Bir marta yuklangan faylni keyingi adminlarga file_id bilan yuboramiz
      if (!fileRef && sent) {
        if (sent.photo && sent.photo.length) fileRef = sent.photo[sent.photo.length - 1].file_id;
        else if (sent.document) fileRef = sent.document.file_id;
      }
      n++;
    } catch (e) { console.error("[receipt] admin " + admin + ":", e.message); }
  }
  if (!n) console.error("[receipt] DIQQAT: chek hech bir adminga yetmadi. ids=" + JSON.stringify(adminIds()));
  return n;
}

const RECEIPT_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

// Mini App'dan yuklangan chek
async function submitReceipt(api, user, orderId, buffer, mime) {
  const o = ownPending(user.id, orderId);
  if (o.payment_method !== "manual") throw new CheckoutError("wrong_method", 409);
  const ext = RECEIPT_TYPES[String(mime || "").split(";")[0].trim().toLowerCase()];
  if (!ext) throw new CheckoutError("bad_file", 415);
  if (!buffer || !buffer.length) throw new CheckoutError("empty_file");
  const kind = ext === "pdf" ? "document" : "photo";
  const n = await notifyReceipt(api, o, user, { kind, buffer, filename: "chek_" + o.id + "." + ext });
  if (!n) throw new CheckoutError("notify_failed", 502);
  db.updateOrder(o.id, { status: "awaiting_approval" });
  return { ok: true, isAdmin: access.isAdmin(user.id) };
}

module.exports = {
  LANGS, MAX_CONTENT, CheckoutError,
  paymentMethods, options, validateDraft, priceFor, createOrder, repay, cancel,
  receiptCaption, notifyReceipt, submitReceipt, cardInfo,
};
