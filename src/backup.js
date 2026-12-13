// src/backup.js
// Bazaning kunlik zaxira nusxasini yopiq Telegram kanal/chatga yuborish.
// Railway volume buzilsa yoki tasodifan o'chsa, buyurtmalar va sozlamalar yo'qolmaydi.

const fs = require("fs");
const os = require("os");
const path = require("path");

function backupFileName(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `slidepro-${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}.sqlite`;
}

// deps: { backupTo(file), sendDocument(chatId, file, caption) }
async function runBackup(chatId, deps, now = new Date()) {
  const file = path.join(os.tmpdir(), backupFileName(now));
  try {
    await deps.backupTo(file);
    const kb = Math.round(fs.statSync(file).size / 1024);
    await deps.sendDocument(chatId, file, `🗄 Baza zaxirasi — ${now.toISOString().slice(0, 16).replace("T", " ")} UTC, ${kb} KB`);
    return { ok: true, file, kb };
  } finally {
    fs.unlink(file, () => {});
  }
}

// Birinchi nusxa ishga tushgandan 10 daqiqa keyin (har deploy'da kanal to'lib ketmasin),
// keyin har everyHours soatda.
function startBackups({ chatId, everyHours = 24, deps, firstDelayMs = 10 * 60e3 }) {
  if (!chatId) { console.log("[backup] BACKUP_CHAT_ID yo'q — kunlik zaxira o'chiq."); return null; }
  const tick = () => runBackup(chatId, deps)
    .then((r) => console.log(`[backup] yuborildi (${r.kb} KB)`))
    .catch((e) => console.error("[backup] xato:", e.message));
  const first = setTimeout(tick, firstDelayMs);
  const every = setInterval(tick, Math.max(1, everyHours) * 3600e3);
  first.unref && first.unref(); every.unref && every.unref();
  console.log(`[backup] kunlik zaxira yoqildi: har ${everyHours} soatda.`);
  return { first, every };
}

module.exports = { runBackup, startBackups, backupFileName };
