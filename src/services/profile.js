// src/services/profile.js
// Titul ma'lumotlarini o'qish va saqlash (bot va Mini App uchun umumiy).
const db = require("../db");
const p = require("../profile");

// 5 maydonli obyekt; kiritilmagan maydon = "" ; "-" (kerak emas) shunday qaytadi
function get(tgId) {
  const row = db.getProfile(Number(tgId)) || {};
  const o = {};
  p.KEYS.forEach((k) => { o[k] = row[k] == null ? "" : String(row[k]); });
  return o;
}

// values = { university: "...", ... }. Faqat berilgan maydonlar saqlanadi.
// Bo'sh qiymat — o'zgartirilmaydi. "-" — "kerak emas".
// Natija: { ok, profile, errors: { key: "sabab" } }
function save(tgId, values) {
  const errors = {};
  const clean = {};
  for (const k of p.KEYS) {
    if (!values || !(k in values)) continue;
    const raw = values[k];
    if (raw == null || String(raw).trim() === "") continue;
    const v = p.normalize(raw);
    if (v == null) { errors[k] = "Kamida 2 ta harf yozing yoki \"-\" qo'ying"; continue; }
    clean[k] = v;
  }
  if (Object.keys(errors).length) return { ok: false, errors, profile: get(tgId) };
  for (const [k, v] of Object.entries(clean)) db.saveProfileField(Number(tgId), k, v);
  return { ok: true, errors: {}, profile: get(tgId) };
}

module.exports = { get, save, FIELDS: p.FIELDS.map((f) => ({ key: f.key, name: f.name, icon: f.icon })) };
