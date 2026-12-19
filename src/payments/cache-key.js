// src/payments/cache-key.js
// Tayyor faylni qayta ishlatish (kesh) kaliti.
//
// Tayyor faylning muqovasida talabaning ismi, guruhi, universitet, fakultet, kafedra,
// o'qituvchi va shahar bor, matn esa tanlangan tilda yozilgan.
// Shuning uchun kalit ish turi, mavzu, son va kontentdan tashqari shu maydonlarni ham
// o'z ichiga oladi: aks holda bir xil mavzuni so'ragan boshqa talabaga birovning
// ismi yozilgan fayl ketib qoladi.

const crypto = require("crypto");

// Fayl tuzilishi o'zgarganda shu raqam oshiriladi: eski versiyada yaratilgan
// (masalan, adabiyotlari "[object Object]" bo'lib chiqqan) fayllar qayta yuborilmaydi.
const GEN_VERSION = "g5";

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

// Titul maydonlari bo'sh bo'lsa kalit avvalgidek qoladi (eski kesh yozuvlari ishlayveradi)
const TITLE_KEYS = ["university", "faculty", "department", "teacher", "city"];
function whoFields(order) {
  // Titulsiz fayl (admin/bepul foydalanuvchi): ism va titul yo'q, faqat til muhim.
  // Alohida belgi bilan — titulli fayl bilan aralashmaydi.
  if (order.no_title) return ["notitle", norm(order.language)];
  const base = [norm(order.student_name), norm(order.student_group), norm(order.language)];
  const title = TITLE_KEYS.map((k) => norm(order[k]));
  return title.some(Boolean) ? base.concat(title) : base;
}

function cacheKey(order) {
  const topic = norm(order.topic);
  const contentHash = order.content_text
    ? crypto.createHash("md5").update(order.content_text).digest("hex").slice(0, 8)
    : "ai";
  const wt = order.work_type || "taqdimot";
  const count = wt === "mustaqil" ? (order.pages || "?") : (order.slides || "?");
  // ism/guruh/til bo'sh qolsa ham kalitda o'z joyi bor, shuning uchun maydonlar aralashmaydi
  const who = crypto.createHash("md5")
    .update(JSON.stringify(whoFields(order)))
    .digest("hex").slice(0, 10);
  return `${wt}|${topic}|${count}|${contentHash}|${who}|${GEN_VERSION}`;
}

module.exports = { cacheKey, GEN_VERSION };
