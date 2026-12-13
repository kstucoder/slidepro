// src/payments/cache-key.js
// Tayyor faylni qayta ishlatish (kesh) kaliti.
//
// Tayyor faylning muqovasida talabaning ismi, guruhi bor va matn tanlangan tilda yozilgan.
// Shuning uchun kalit ish turi, mavzu, son va kontentdan tashqari shu uch maydonni ham
// o'z ichiga oladi: aks holda bir xil mavzuni so'ragan boshqa talabaga birovning
// ismi yozilgan fayl ketib qoladi.

const crypto = require("crypto");

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

function cacheKey(order) {
  const topic = norm(order.topic);
  const contentHash = order.content_text
    ? crypto.createHash("md5").update(order.content_text).digest("hex").slice(0, 8)
    : "ai";
  const wt = order.work_type || "taqdimot";
  const count = wt === "mustaqil" ? (order.pages || "?") : (order.slides || "?");
  // ism/guruh/til bo'sh qolsa ham kalitda o'z joyi bor, shuning uchun maydonlar aralashmaydi
  const who = crypto.createHash("md5")
    .update(JSON.stringify([norm(order.student_name), norm(order.student_group), norm(order.language)]))
    .digest("hex").slice(0, 10);
  return `${wt}|${topic}|${count}|${contentHash}|${who}`;
}

module.exports = { cacheKey };
