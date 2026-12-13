// src/profile.js
// Titul ma'lumotlari: universitet, fakultet, kafedra, o'qituvchi, shahar.
// Foydalanuvchidan bir marta so'raladi va saqlanadi; "👤 Ma'lumotlarim" orqali
// yoki buyurtma xulosasidagi tugma orqali o'zgartiriladi.
// Botga (grammY) bog'liq emas, shuning uchun alohida sinaladi.

const FIELDS = [
  { key: "university", icon: "🏫", name: "Universitet",
    ask: "🏫 Universitetingiz nomini yozing:\n\n<i>Masalan: Qarshi davlat texnika universiteti</i>" },
  { key: "faculty", icon: "🏛", name: "Fakultet",
    ask: "🏛 Fakultetingiz nomini yozing:\n\n<i>Masalan: Energetika fakulteti</i>" },
  { key: "department", icon: "📚", name: "Kafedra",
    ask: "📚 Kafedra nomini yozing:\n\n<i>Masalan: Avtomatika va boshqaruv kafedrasi</i>" },
  { key: "teacher", icon: "👨‍🏫", name: "O'qituvchi",
    ask: "👨‍🏫 Ishni tekshiradigan o'qituvchi F.I.Sh.:\n\n<i>Masalan: Karimov A.B.</i>" },
  { key: "city", icon: "🏙", name: "Shahar",
    ask: "🏙 Shahringiz:\n\n<i>Masalan: Qarshi</i>" },
];
const KEYS = FIELDS.map((f) => f.key);
const SKIP = "-";   // "bilmayman / kerak emas" — muqovada bo'sh chiziq qoladi
const MAX_LEN = 120;

function field(key) { return FIELDS.find((f) => f.key === key) || null; }

// Buyurtma jarayonidagi qadam nomi va tahrirlash qadami nomi
const askStepOf = (key) => "await_prof_" + key;
const editStepOf = (key) => "edit_prof_" + key;
function keyOfStep(step) {
  const m = String(step || "").match(/^(?:await|edit)_prof_(\w+)$/);
  return m && KEYS.includes(m[1]) ? m[1] : null;
}
const ASK_STEPS = KEYS.map(askStepOf);
const EDIT_STEPS = KEYS.map(editStepOf);

// Kiritilgan matnni tozalash. null = yaroqsiz.
function normalize(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (/^[-–—]+$/.test(s)) return SKIP;
  if (s.length < 2) return null;
  return s.slice(0, MAX_LEN);
}

// Hali kiritilmagan maydonlar (SKIP kiritilgan hisoblanadi)
function missingFields(p) {
  return KEYS.filter((k) => !p || p[k] == null || String(p[k]).trim() === "");
}
function isComplete(p) { return missingFields(p).length === 0; }

// Hujjatga tushadigan qiymat: SKIP yoki bo'sh → ""
function value(p, key) {
  const v = p && p[key] != null ? String(p[key]).trim() : "";
  return v === SKIP ? "" : v;
}

// Buyurtmaga yoziladigan nusxa (buyurtma paytidagi holat saqlanadi)
function snapshot(p) {
  const o = {};
  KEYS.forEach((k) => { o[k] = value(p, k); });
  return o;
}

function display(p, key) { return value(p, key) || "—"; }

// "👤 Ma'lumotlarim" kartasi
function profileText(p) {
  return "👤 <b>Titul ma'lumotlari</b>\n" +
    "<i>Taqdimot titulida va mustaqil ish muqovasida chiqadi.</i>\n\n" +
    FIELDS.map((f) => f.icon + " " + f.name + ": <b>" + esc(display(p, f.key)) + "</b>").join("\n") +
    "\n\nO'zgartirish uchun tugmani bosing 👇";
}

// Buyurtma xulosasidagi qisqa qatorlar
function summaryLines(p) {
  const uni = [value(p, "university"), value(p, "faculty")].filter(Boolean).join(", ");
  const lines = [];
  if (uni) lines.push("🏫 " + esc(uni));
  if (value(p, "teacher")) lines.push("👨‍🏫 " + esc(value(p, "teacher")));
  return lines;
}

// Muqova qatori: foydalanuvchi "universiteti" so'zini yozmagan bo'lsa, qo'shib qo'yamiz.
// label — "UNIVERSITETI" / "УНИВЕРСИТЕТ" / "UNIVERSITY" kabi.
const STEMS = {
  university: /univers|универс|institut|институт|akadem|академ/i,
  faculty: /fakult|факульт|facult/i,
  department: /kafedr|кафедр|depart/i,
};
function orgLine(v, key, label, { upper = true } = {}) {
  const s = String(v || "").trim();
  if (!s) return "";
  const stem = STEMS[key];
  const withLabel = stem && !stem.test(s) && label ? s + " " + label : s;
  return upper ? withLabel.toLocaleUpperCase() : withLabel;
}

// Yozuv qiymat bilan bir alifboda bo'lsin: lotincha nomga "факультет" emas, "fakulteti" qo'shiladi
const CYR = /[\u0400-\u04FF]/;
function pickLabel(v, label, { uz, ru } = {}) {
  const s = String(v || "");
  if (!s || !label) return label;
  if (CYR.test(label) && !CYR.test(s) && uz) return uz;
  if (!CYR.test(label) && CYR.test(s) && ru) return ru;
  return label;
}

function esc(s) { return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

module.exports = {
  FIELDS, KEYS, SKIP, field, askStepOf, editStepOf, keyOfStep, ASK_STEPS, EDIT_STEPS,
  normalize, missingFields, isComplete, value, snapshot, profileText, summaryLines, orgLine, pickLabel,
};
