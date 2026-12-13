// src/webapp/auth.js
// Telegram Mini App initData imzosini tekshirish.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
// Ilova yuborgan foydalanuvchi ID'siga hech qachon ishonilmaydi: faqat bot tokeni bilan
// tasdiqlangan initData ichidagi user.id ishlatiladi.
const crypto = require("crypto");

const MAX_AGE_SEC = 24 * 60 * 60;

class AuthError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

function secretKey(botToken) {
  return crypto.createHmac("sha256", "WebAppData").update(String(botToken)).digest();
}

// initData satridan kutilgan hash (testlar va imzolash uchun ham)
function dataCheckString(params) {
  return [...params.entries()]
    .filter(([k]) => k !== "hash")
    .map(([k, v]) => k + "=" + v)
    .sort()
    .join("\n");
}
function computeHash(params, botToken) {
  return crypto.createHmac("sha256", secretKey(botToken)).update(dataCheckString(params)).digest("hex");
}

// Natija: { user: { id, username, first_name, ... }, authDate, startParam }
function validateInitData(initData, botToken, { maxAgeSec = MAX_AGE_SEC, now = Date.now() } = {}) {
  if (!botToken) throw new AuthError("no_token", "BOT_TOKEN yo'q");
  if (!initData || typeof initData !== "string") throw new AuthError("missing", "initData yo'q");
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) throw new AuthError("bad_hash", "imzo yo'q");
  const expected = computeHash(params, botToken);
  const a = Buffer.from(hash.toLowerCase(), "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new AuthError("bad_hash", "imzo noto'g'ri");
  const authDate = parseInt(params.get("auth_date"), 10);
  if (!Number.isFinite(authDate)) throw new AuthError("bad_date", "auth_date yo'q");
  if (now / 1000 - authDate > maxAgeSec) throw new AuthError("expired", "initData eskirgan");
  let user;
  try { user = JSON.parse(params.get("user") || "null"); } catch (_) { user = null; }
  if (!user || !Number.isSafeInteger(user.id)) throw new AuthError("no_user", "foydalanuvchi yo'q");
  return { user, authDate, startParam: params.get("start_param") || null };
}

// Testlar uchun: berilgan maydonlarni imzolab, initData satrini yasaydi
function signInitData(fields, botToken) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) params.set(k, typeof v === "string" ? v : JSON.stringify(v));
  params.set("hash", computeHash(params, botToken));
  return params.toString();
}

module.exports = { validateInitData, signInitData, AuthError, MAX_AGE_SEC };
