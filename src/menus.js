// src/menus.js
// Bot menyulari uchun sof funksiyalar: tugma nomlari, qadamlar tartibi, matnlar.
// Botga (grammY) bog'liq emas, shuning uchun alohida sinaladi.

// ── Foydalanuvchi tugmalari ───────────────────────────────
// Eski nomlar ham qoladi: foydalanuvchining telefonidagi eski klaviatura ishlayversin.
const BTN = {
  taqdimot: ["🎨 Taqdimot", "🎨 Taqdimot yaratish"],
  mustaqil: ["📝 Mustaqil ish", "📝 Mustaqil ish yaratish"],
  orders: ["📂 Buyurtmalarim", "📂 Mening buyurtmalarim"],
  profile: ["👤 Ma'lumotlarim"],
  prices: ["💰 Narxlar"],
  help: ["ℹ️ Yordam"],
  contact: ["📞 Admin bilan aloqa"],
  admin: ["🛠 Admin panel"],
  back: ["⬅️ Orqaga"],
  cancel: ["❌ Bekor qilish"],
  oldFree: ["🎁 Bepul rejim"],
};

// Asosiy menyu qatorlari (har qator — tugma nomlari ro'yxati)
function mainMenuRows({ isAdmin = false } = {}) {
  const rows = [
    [BTN.taqdimot[0], BTN.mustaqil[0]],
    [BTN.orders[0], BTN.profile[0]],
    [BTN.prices[0], BTN.help[0]],
    [BTN.contact[0]],
  ];
  if (isAdmin) rows.push([BTN.admin[0]]);
  return rows;
}

// Buyurtma jarayonidagi klaviatura
function flowMenuRows() {
  return [[BTN.back[0], BTN.cancel[0]]];
}

// ── Buyurtma qadamlari ────────────────────────────────────
const PROFILE_KEYS = ["university", "faculty", "department", "teacher", "city"];
const PROFILE_ASK_STEPS = PROFILE_KEYS.map((k) => "await_prof_" + k);
const FLOW_STEPS = [
  "await_topic", "await_slides", "await_pages", "await_custom_slides", "await_custom_pages",
  "await_lang", "await_student_name", "await_student_group", ...PROFILE_ASK_STEPS,
  "await_content_choice", "await_content_upload", "await_payment_method", "await_receipt",
];
function isFlowStep(step) { return FLOW_STEPS.includes(step); }

// "Orqaga" bosilganda qaysi qadamga qaytiladi. null = jarayondan chiqish (bosh menyu).
// skipStudent: ism-guruh so'ralmagan bo'lsa (admin), kontent bosqichidan tilga qaytiladi
// askedProfile: shu buyurtmada titul ma'lumotlari so'ralgan bo'lsa, kontentdan oxirgi
// so'ralgan maydonga (lastProfileStep) qaytiladi
function prevStep(step, workType, { skipStudent = false, askedProfile = false, lastProfileStep = null } = {}) {
  const countStep = workType === "mustaqil" ? "await_pages" : "await_slides";
  const pi = PROFILE_ASK_STEPS.indexOf(step);
  if (pi === 0) return "await_student_group";
  if (pi > 0) return PROFILE_ASK_STEPS[pi - 1];
  switch (step) {
    case "await_topic": return null;
    case "await_slides": case "await_pages":
    case "await_custom_slides": case "await_custom_pages": return "await_topic";
    case "await_lang": return countStep;
    case "await_student_name": return "await_lang";
    case "await_student_group": return "await_student_name";
    case "await_content_choice":
      if (skipStudent) return "await_lang";
      if (askedProfile) return lastProfileStep || PROFILE_ASK_STEPS[PROFILE_ASK_STEPS.length - 1];
      return "await_student_group";
    case "await_content_upload": return "await_content_choice";
    case "await_payment_method": return "await_content_choice";
    case "await_receipt": return "await_payment_method";
    default: return null;
  }
}

// ── Narxlar ───────────────────────────────────────────────
function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " "); }

// p = { slideBase, perSlide, pageBase, perPage, currency, isFree, examples: {slides, pages} }
function pricesText(p) {
  const cur = p.currency || "so'm";
  const ex = p.examples || { slides: 10, pages: 15 };
  const slideTotal = p.slideBase + p.perSlide * ex.slides;
  const pageTotal = p.pageBase + p.perPage * ex.pages;
  const line = (base, per, unit) => (base ? fmt(base) + " " + cur + " + " : "") + fmt(per) + " " + cur + " / " + unit;
  let t = "💰 <b>Narxlar</b>\n\n" +
    "🎨 <b>Taqdimot</b> (.pptx): " + line(p.slideBase, p.perSlide, "slayd") + "\n" +
    "   Masalan, " + ex.slides + " slayd — <b>" + fmt(slideTotal) + " " + cur + "</b>\n\n" +
    "📝 <b>Mustaqil ish</b> (.docx): " + line(p.pageBase, p.perPage, "sahifa") + "\n" +
    "   Masalan, " + ex.pages + " sahifa — <b>" + fmt(pageTotal) + " " + cur + "</b>";
  if (p.isFree) t += "\n\n🎁 Siz uchun barcha buyurtmalar <b>bepul</b>.";
  return t;
}

// ── Admin statistikasi ────────────────────────────────────
// Kun boshi (ms) berilgan vaqt mintaqasi bo'yicha. offsetMin: UTC'dan farq (Toshkent = 300).
function dayStart(now, offsetMin = 300) {
  const off = offsetMin * 60000;
  const local = now + off;
  return local - (local % 86400000) - off;
}

// s = { today, week, all } — har biri statsSince() natijasi; pending, failed — sonlar
function statsText(s, currency = "so'm") {
  const row = (title, x) => "<b>" + title + "</b>\n" +
    "👤 Yangi foydalanuvchilar: " + x.users + "\n" +
    "🧾 Buyurtmalar: " + x.orders + " (tayyor: " + x.done + ")\n" +
    "💵 Tushum: " + fmt(x.revenue) + " " + currency + " (" + x.paid + " ta to'lov)";
  return "📈 <b>Statistika</b>\n\n" +
    row("Bugun", s.today) + "\n\n" +
    row("Oxirgi 7 kun", s.week) + "\n\n" +
    row("Jami", s.all) + "\n\n" +
    "🔄 Tasdiq kutayotgan cheklar: " + (s.pending || 0) + "\n" +
    "⚠️ Xato bergan buyurtmalar: " + (s.failed || 0);
}

// Admin buyurtmalar ro'yxati filtrlari
const ORDER_FILTERS = {
  done: { title: "✅ Tasdiqlangan", statuses: ["paid", "generating", "done"] },
  pending: { title: "⏳ Tasdiqlanmagan", statuses: ["awaiting_payment", "awaiting_approval"] },
  failed: { title: "⚠️ Xato / rad", statuses: ["failed", "rejected"] },
  all: { title: "📋 Hammasi", statuses: null },
};

// Sahifalash: { page, pages, offset, hasPrev, hasNext }
function pageInfo(total, page, perPage = 10) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  const p = Math.min(Math.max(0, page | 0), pages - 1);
  return { page: p, pages, offset: p * perPage, hasPrev: p > 0, hasNext: p < pages - 1 };
}

// "@user", "user", "https://t.me/user" → "user"; noto'g'ri bo'lsa null
function parseUsername(text) {
  const m = String(text || "").trim().match(/^(?:https?:\/\/)?(?:t\.me\/|@)?([A-Za-z][A-Za-z0-9_]{4,31})$/);
  return m ? m[1] : null;
}

// "12", "#12" → 12; aks holda null
function parseOrderId(text) {
  const m = String(text || "").trim().match(/^#?(\d{1,10})$/);
  return m ? parseInt(m[1], 10) : null;
}

module.exports = {
  BTN, mainMenuRows, flowMenuRows, FLOW_STEPS, PROFILE_ASK_STEPS, isFlowStep, prevStep,
  pricesText, dayStart, statsText, ORDER_FILTERS, pageInfo, parseUsername, parseOrderId,
};
