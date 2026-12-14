// src/lang-check.js
// AI yozgan matn tanlangan tilda ekanini dastur o'zi tekshiradi (AI so'rovisiz, bepul).
// Rus yoki ingliz tilidagi ishda o'zbekcha qolgan sarlavha va paragraflarni topish uchun.
// Topilsa, faqat o'sha qism AI'dan bir marta qayta so'raladi.

function langCode(language) {
  const s = String(language || "").trim().toLowerCase();
  if (s === "ru" || s.startsWith("rus") || s.startsWith("рус")) return "ru";
  if (s === "en" || s.startsWith("ingliz") || s.startsWith("eng")) return "en";
  return "uz";
}

// Ko'p uchraydigan o'zbek so'zlari
const UZ_WORDS = new Set([
  "va", "uchun", "bilan", "hamda", "orqali", "bo'yicha", "ham", "esa", "yoki", "emas", "bu", "shu", "ushbu",
  "bo'lib", "bo'ladi", "qiladi", "etadi", "mumkin", "kerak", "asosida", "asoslari", "jarayon", "jarayoni", "tizim",
  "tizimi", "usul", "usullari", "tahlil", "tahlili", "natija", "natijalari", "samaradorlik", "xulosa", "kirish",
  "reja", "mavzu", "texnologiya", "texnologiyasi", "sohasi", "asosiy", "muhim", "tarkibi", "ma'lumotlari", "rivojlanish",
  "boshqaruv", "boshqaruvi", "ta'lim", "iqtisodiyot", "energetika", "tanlash", "turlari", "omillari",
]);
const UZ_SUFFIX = /(lar|lari|larni|larning|ning|dagi|dan|ga|ni|da|ligi|lik|chilik|siz|ish|ishi|lash|lashi|moqda|adi|gan|viy)$/;

const EN_WORDS = new Set([
  "the", "and", "of", "in", "for", "with", "to", "is", "are", "on", "by", "from", "as", "an", "at", "its", "this",
  "that", "these", "be", "or", "it", "can", "into", "between", "based", "main", "key", "role", "use", "new",
]);
const EN_SUFFIX = /(tion|tions|sion|ing|ness|ment|ments|ity|ies|ed|ly|ous|ive|ance|ence|ship|al|ics)$/;

function words(text) {
  return String(text || "").toLowerCase().replace(/[‘’ʻʼ`´]/g, "'")
    .split(/[^a-zа-яёўқғҳ']+/i).map((w) => w.replace(/^'+|'+$/g, "")).filter((w) => w.length > 1);
}

// Bitta lotin so'z uchun o'zbekcha va inglizcha belgilar (ball)
function scoreWord(w) {
  let uz = 0, en = 0;
  if (/[og]'/.test(w)) uz += 2;
  if (/q(?!u)/.test(w)) uz += 1;
  if (UZ_WORDS.has(w)) uz += 1.5;
  else if (w.length >= 5 && UZ_SUFFIX.test(w)) uz += 0.5;
  if (EN_WORDS.has(w)) en += 1.5;
  if (/w|c(?!h)|th|ph|ck|ee|oo|y$/.test(w)) en += 1;
  if (w.length >= 5 && EN_SUFFIX.test(w)) en += 0.5;
  return { uz, en };
}

// Bitta matn qaysi tilda: "uz" | "ru" | "en" | null (aniqlab bo'lmaydi: raqam, formula, atama)
function detect(text) {
  const s = String(text || "");
  const ws = words(s);
  if (!ws.length) return null;
  const cyr = ws.filter((w) => /[а-яё]/i.test(w)).length;
  const lat = ws.length - cyr;
  if (cyr > lat) return /[ўқғҳ]/i.test(s) ? "uz" : "ru";
  if (!lat) return null;
  let uz = 0, en = 0;
  for (const w of ws.filter((x) => !/[а-яё]/i.test(x))) {
    const r = scoreWord(w);
    uz += r.uz; en += r.en;
  }
  if (uz === 0 && en === 0) return null;
  if (uz > en) return "uz";
  if (en > uz) return "en";
  return null;
}

// Qaysi til "begona" hisoblanadi: o'zbekcha har doim; ingliz ishida ruscha ham.
// Rus ishidagi inglizcha atamalar (SCADA, Machine learning) xato emas.
function wrongFor(detected, lang) {
  if (detected === "uz") return lang !== "uz";
  if (lang === "en" && detected === "ru") return true;
  return false;
}

// Matnlar ro'yxatidan tanlangan tilda BO'LMAGANLAR ulushi (0..1) va o'sha matnlar.
// O'zbek tilidagi ishda tekshiruv o'tkazilmaydi (ichida inglizcha atama bo'lishi tabiiy).
function foreign(texts, language) {
  const lang = langCode(language);
  const list = (texts || []).map((t) => String(t || "").trim()).filter(Boolean);
  if (lang === "uz") return { share: 0, bad: [], total: list.length };
  let total = 0;
  const bad = [];
  for (const t of list) {
    const d = detect(t);
    if (!d) continue;
    total++;
    if (wrongFor(d, lang)) bad.push(t);
  }
  return { share: total ? bad.length / total : 0, bad, total };
}

function isWrong(texts, language, limit = 0.2) {
  const f = foreign(texts, language);
  return f.total > 0 && f.share > limit;
}

// Bitta matn tanlangan tilda emasligi aniq bo'lsa true
function isForeign(text, language) {
  const lang = langCode(language);
  if (lang === "uz") return false;
  const d = detect(text);
  return !!d && wrongFor(d, lang);
}

// Obyekt ichidagi barcha matn qiymatlari (slayd JSON uchun)
const SKIP_KEYS = new Set(["layout", "icon", "color", "type", "chartType", "palette", "id", "role", "unit", "value", "values", "formula", "latex", "omml"]);
function stringsOf(obj) {
  const out = [];
  (function walk(v, key) {
    if (v == null || SKIP_KEYS.has(key)) return;
    if (typeof v === "string") { out.push(v); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, key)); return; }
    if (typeof v === "object") Object.keys(v).forEach((k) => walk(v[k], k));
  })(obj, "");
  return out;
}

// Promptga qo'yiladigan qat'iy til talabi, o'sha tilning o'zida (model aniq tushunadi).
const RULE = {
  ru: (topic) => `ЯЗЫК: пиши ВЕСЬ текст ТОЛЬКО на русском языке: все заголовки, пункты, подписи, описания и выводы. Тема может быть дана на узбекском («${topic}»), переведи её на русский. Ни одного предложения на узбекском.`,
  en: (topic) => `LANGUAGE: write ALL text ONLY in English: every heading, item, caption, description and conclusion. The topic may be given in Uzbek ("${topic}"), translate it into English. Not a single sentence in Uzbek.`,
  uz: () => "",
};
function rule(language, topic) {
  return RULE[langCode(language)](String(topic || "").replace(/["«»]/g, "'"));
}

module.exports = { langCode, detect, foreign, isWrong, isForeign, stringsOf, rule };
