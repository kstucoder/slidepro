// src/services/orders.js
// Buyurtmalar: holat nomlari, foydalanuvchi ro'yxati, tayyor faylni chatga yuborish.
// Bot ("📂 Buyurtmalarim", dl: tugmasi) va Mini App API bir xil funksiyalarni ishlatadi.
const fs = require("fs");
const { InputFile } = require("grammy");
const db = require("../db");

const STATUS_LABELS = {
  draft: "qoralama", awaiting_payment: "⏳ to'lov kutilmoqda", awaiting_approval: "🔄 tasdiq kutilmoqda",
  paid: "💰 to'langan", generating: "⚙️ tayyorlanmoqda", done: "✅ tayyor",
  rejected: "❌ rad", failed: "⚠️ xato", free: "🎁 bepul", cancelled: "🚫 bekor qilingan",
};
function statusLabel(s) { return STATUS_LABELS[s] || s; }

// Tayyor fayl hali bormi (Telegram file_id yoki diskdagi fayl)
function hasFile(o) {
  return !!(o && o.status === "done" && (o.file_id || (o.file_path && fs.existsSync(o.file_path))));
}

// Egasi yoki admin ko'ra oladi
function canSee(o, userId, isAdmin) {
  return !!o && (o.user_tg_id === Number(userId) || !!isAdmin);
}

// Mini App uchun xavfsiz ko'rinish (content_text, file_path, provider_tx tashqariga chiqmaydi)
function publicView(o) {
  if (!o) return null;
  return {
    id: o.id,
    workType: o.work_type === "mustaqil" ? "mustaqil" : "taqdimot",
    topic: o.topic || "",
    count: o.work_type === "mustaqil" ? (o.pages || null) : (o.slides || null),
    language: o.language || null,
    amount: o.amount || 0,
    currency: o.currency || "so'm",
    status: o.status,
    statusLabel: statusLabel(o.status),
    paymentMethod: o.payment_method || null,
    createdAt: o.created_at || null,
    paidAt: o.paid_at || null,
    hasFile: hasFile(o),
  };
}

// Sahifalab: { items, page, pages, total }
function listForUser(userId, page = 0, perPage = 10) {
  const total = db.countOrdersByUser(userId);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const p = Math.min(Math.max(0, page | 0), pages - 1);
  const items = db.listOrdersByUserPage(userId, perPage, p * perPage);
  return { items, page: p, pages, total };
}

// Tayyor faylni chatga yuborish (api = bot.api)
async function sendOrderFile(api, chatId, order) {
  const cap = "#" + order.id + " — " + (order.topic || "").slice(0, 200);
  if (order.file_id) return api.sendDocument(chatId, order.file_id, { caption: cap });
  if (order.file_path && fs.existsSync(order.file_path)) return api.sendDocument(chatId, new InputFile(order.file_path), { caption: cap });
  throw new Error("fayl saqlanmagan");
}

module.exports = { STATUS_LABELS, statusLabel, hasFile, canSee, publicView, listForUser, sendOrderFile };
