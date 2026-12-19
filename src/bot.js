// src/bot.js
const fs = require("fs");
const path = require("path");
const { Bot, session, InlineKeyboard, Keyboard, InputFile } = require("grammy");
const { config, assertConfig } = require("./config");
const db = require("./db");
const { calcPrice, calcMustaqilPrice, priceSettings, currency, formatAmount } = require("./pricing");
const menus = require("./menus");
const { requiresStudentDetails, hasTitlePage } = require("./order-flow");
const profile = require("./profile");
const { BTN } = menus;
const { extractText, cleanText } = require("./content/extract");
const fulfill = require("./payments/fulfill");
const inpay = require("./payments/inpay");
const { startServer } = require("./server");
const access = require("./services/access");
const ordersSvc = require("./services/orders");
const info = require("./services/info");
const checkout = require("./services/checkout");
const { recoverStuckOrders } = require("./payments/order-recovery");
const { startBackups } = require("./backup");

assertConfig();
db.seedDefaults(config.defaults);

const bot = new Bot(config.botToken);
fulfill.init(bot);
// Suhbat holati bazada: deploy/restartdan keyin foydalanuvchi qolgan joyidan davom etadi
bot.use(session({ initial: () => ({ step: "idle", draft: {} }), storage: db.createSessionStorage() }));

function esc(s) { return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

// ── RUXSATLAR ─────────────────────────────────────────────
const { isSuperAdmin, isAdmin, isFree } = access;

// ── MINI APP ──────────────────────────────────────────────
// Ilova manzili PUBLIC_URL bo'lsa yoqiladi. WEBAPP_PUBLIC=true bo'lmaguncha
// "📱 Ilova" tugmasi faqat adminlarga ko'rinadi (sinov davri).
function webappUrl() { return config.publicUrl ? config.publicUrl.replace(/\/+$/, "") + "/app" : ""; }
function webappVisibleTo(id) { return !!webappUrl() && (config.webappPublic || isAdmin(id)); }
function webappMenuButton() { return { type:"web_app", text:"📱 Ilova", web_app:{ url: webappUrl() } }; }

// ── MENYULAR ───────────────────────────────────────────────
function keyboardFrom(rows) {
  const kb = new Keyboard();
  rows.forEach((r, i) => { if (i) kb.row(); for (const t of r) kb.text(t); });
  return kb.resized();
}
function mainMenu(id) { return keyboardFrom(menus.mainMenuRows({ isAdmin: isAdmin(id) })); }
function flowMenu() { return keyboardFrom(menus.flowMenuRows()); }
function slidesInline() {
  return new InlineKeyboard()
    .text("8","slides:8").text("10","slides:10").row()
    .text("12","slides:12").text("14","slides:14").row()
    .text("✏️ Boshqa son","slides:custom");
}
function pagesInline() {
  return new InlineKeyboard()
    .text("10","pages:10").text("15","pages:15").row()
    .text("20","pages:20").text("25","pages:25").row()
    .text("30","pages:30").text("40","pages:40").row()
    .text("✏️ Boshqa son","pages:custom");
}
function langInline() {
  return new InlineKeyboard()
    .text("🇺🇿 O'zbek","lang:uz").row()
    .text("🇷🇺 Rus","lang:ru").row()
    .text("🇬🇧 Ingliz","lang:en");
}
function contentInline() {
  return new InlineKeyboard()
    .text("📎 Kontent yuklayman","content:yes").row()
    .text("🤖 AI o'zi yozsin","content:no");
}
function formulaInline() {
  return new InlineKeyboard()
    .text("✅ Ha, kerak","formula:yes").text("❌ Yo'q","formula:no");
}
function paymentMethodsInline() {
  const kb = new InlineKeyboard();
  if (db.getSetting("manual_enabled")==="1") kb.text("💳 Karta orqali (chek bilan)","pay:manual").row();
  if (db.getSetting("inpay_enabled")==="1" && inpay.isConfigured()) kb.text("⚡ inPAY (Uzcard, Humo, Click, Payme)","pay:inpay").row();
  return kb;
}

// ── /start ─────────────────────────────────────────────────
async function sendStart(ctx) {
  db.upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  ctx.session.step = "idle"; ctx.session.draft = {};
  const freeNote = isFree(ctx.from.id) ? "\n\n🎁 Sizda <b>bepul foydalanish</b> huquqi bor!" : "";
  await ctx.reply(
    "Assalomu alaykum, "+esc(ctx.from.first_name||"do'st")+"! 👋\n\n"+
    "Men <b>Sessiya Yordamchi</b> — <b>taqdimot</b> (.pptx) va <b>mustaqil ish</b> (.docx) yaratuvchi botman.\n\n"+
    "Mavzu bering — siz uchun professional hujjat tayyorlayman."+freeNote+"\n\nMenyudan tanlang 👇",
    { parse_mode:"HTML", reply_markup: mainMenu(ctx.from.id) }
  );
  if (webappVisibleTo(ctx.from.id)) {
    await ctx.reply("📱 Endi ilova orqali ham foydalanishingiz mumkin:",
      { reply_markup: new InlineKeyboard().webApp("📱 Ilovani ochish", webappUrl()) });
    // Sinov davrida tugma faqat shu (admin) chatida chiqadi
    if (!config.webappPublic) {
      try { await bot.api.setChatMenuButton({ chat_id: ctx.chat.id, menu_button: webappMenuButton() }); } catch (_) {}
    }
  }
}
bot.command("start", sendStart);

// Jarayonni bekor qilish: karta orqali yaratilgan, hali to'lanmagan buyurtma ham bekor bo'ladi
function dropPendingOrder(ctx) {
  const id = ctx.session.draft && ctx.session.draft.orderId;
  if (!id) return;
  const o = db.getOrder(id);
  if (o && o.status === "awaiting_payment" && o.payment_method === "manual") db.updateOrder(id, { status:"cancelled" });
  delete ctx.session.draft.orderId;
}
async function cancelFlow(ctx) {
  dropPendingOrder(ctx);
  ctx.session.step = "idle"; ctx.session.draft = {};
  await ctx.reply("Bekor qilindi. Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
}
bot.command("cancel", cancelFlow);
bot.command("id", async (ctx) => {
  await ctx.reply("Sizning Telegram ID: <code>"+ctx.from.id+"</code>", { parse_mode:"HTML" });
});

// ── ASOSIY MENYU ───────────────────────────────────────────
bot.hears(BTN.taqdimot, async (ctx) => {
  db.upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  ctx.session.step = "await_topic"; ctx.session.draft = { workType:"taqdimot" };
  await ctx.reply("📝 Taqdimot mavzusini yozing:", { reply_markup: flowMenu() });
});

bot.hears(BTN.mustaqil, async (ctx) => {
  db.upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  ctx.session.step = "await_topic"; ctx.session.draft = { workType:"mustaqil" };
  await ctx.reply("📝 Mustaqil ish mavzusini yozing:", { reply_markup: flowMenu() });
});

// Eski "Bepul rejim" tugmasi: telefonida eski klaviatura qolganlar uchun
bot.hears(BTN.oldFree, sendStart);

bot.hears(BTN.cancel, async (ctx) => {
  if (menus.isFlowStep(ctx.session.step)) return cancelFlow(ctx);
  ctx.session.step = "idle";
  await ctx.reply("Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
});

bot.hears(BTN.back, async (ctx) => {
  const step = ctx.session.step;
  // Titul ma'lumotini tahrirlashdan: buyurtma xulosasidan kelgan bo'lsa — o'sha yerga
  if (profile.EDIT_STEPS.includes(step)) {
    if (ctx.session.draft.editFromPayment) return askStep(ctx, "await_payment_method");
    ctx.session.step = "idle";
    return showProfile(ctx);
  }
  if (!menus.isFlowStep(step)) {
    ctx.session.step = "idle";
    return ctx.reply("Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
  }
  const prev = menus.prevStep(step, ctx.session.draft.workType,
    { skipStudent: !requiresStudentDetails({ isFree: isFree(ctx.from.id) }),
      askedProfile: !!ctx.session.draft.askedProfile, lastProfileStep: ctx.session.draft.lastProfileStep });
  if (!prev) return cancelFlow(ctx);
  if (step === "await_receipt") dropPendingOrder(ctx);
  return askStep(ctx, prev);
});

async function showMyOrders(ctx) {
  const orders = db.listOrdersByUser(ctx.from.id, 10);
  if (!orders.length) return ctx.reply("Sizda hali buyurtmalar yo'q.", { reply_markup: mainMenu(ctx.from.id) });
  const lines = orders.map((o) => {
    const type = o.work_type === "mustaqil" ? "📝" : "🎨";
    const cnt = o.work_type === "mustaqil" ? (o.pages||"?")+" bet" : (o.slides||"?")+" slayd";
    return type+" #"+o.id+" — "+esc((o.topic||"").slice(0,30))+" ("+cnt+") — "+statusLabel(o.status);
  });
  const kb = new InlineKeyboard();
  let n = 0;
  for (const o of orders) {
    if (!ordersSvc.hasFile(o)) continue;
    kb.text("📥 #"+o.id+" ni yuklab olish", "dl:"+o.id); if (++n % 2 === 0) kb.row();
  }
  await ctx.reply("📂 <b>Buyurtmalaringiz:</b>\n\n"+lines.join("\n")+
    (n ? "\n\nTayyor faylni qayta olish uchun tugmani bosing 👇" : ""),
    { parse_mode:"HTML", reply_markup: n ? kb : undefined });
}
bot.hears(BTN.orders, showMyOrders);
bot.command("orders", showMyOrders);

// Tayyor faylni qayta yuborish (egasiga yoki adminga)
function sendOrderFile(chatId, order) { return ordersSvc.sendOrderFile(bot.api, chatId, order); }
bot.callbackQuery(/^dl:(\d+)$/, async (ctx) => {
  const order = db.getOrder(parseInt(ctx.match[1],10));
  if (!order || (order.user_tg_id !== ctx.from.id && !isAdmin(ctx.from.id)))
    return ctx.answerCallbackQuery({ text:"Buyurtma topilmadi", show_alert:true });
  if (order.status !== "done") return ctx.answerCallbackQuery({ text:"Fayl hali tayyor emas", show_alert:true });
  await ctx.answerCallbackQuery("Yuborilmoqda...");
  try { await sendOrderFile(ctx.from.id, order); }
  catch (e) { await ctx.reply("⚠️ Faylni topib bo'lmadi. Admin bilan bog'laning."); }
});

bot.hears(BTN.prices, async (ctx) => {
  const p = priceSettings();
  await ctx.reply(menus.pricesText({ ...p, currency: currency(), isFree: isFree(ctx.from.id) }),
    { parse_mode:"HTML", reply_markup: mainMenu(ctx.from.id) });
});

// Aloqa: admin kiritgan username; bo'lmasa bosh adminning username'i
const supportUsername = info.supportUsername;
bot.hears(BTN.contact, async (ctx) => {
  const u = supportUsername();
  if (!u) return ctx.reply("📞 Aloqa manzili hali kiritilmagan. Birozdan keyin qayta urinib ko'ring.");
  await ctx.reply("📞 Savol yoki muammo bo'lsa, adminga yozing:\n\n@"+esc(u),
    { parse_mode:"HTML", reply_markup: new InlineKeyboard().url("✍️ Adminga yozish", "https://t.me/"+u) });
});

async function showHelp(ctx) {
  await ctx.reply(
    "ℹ️ <b>Qanday ishlaydi:</b>\n\n"+
    "🎨 <b>Taqdimot</b> (.pptx):\n"+
    "  Mavzu → Slaydlar soni → Til → Ism+Guruh → Kontent → To'lov → Fayl\n\n"+
    "📝 <b>Mustaqil ish</b> (.docx, GOST formati):\n"+
    "  Mavzu → Sahifalar → Til → Ism+Guruh → Kontent → To'lov → Fayl\n\n"+
    "📌 Formulalar, grafiklar, jadvallar avtomatik qo'shiladi.\n"+
    "⬅️ Orqaga — oldingi qadamga qaytish, ❌ Bekor qilish — buyurtmani to'xtatish.\n\n"+
    "📂 Buyurtmalarim — tayyor faylni qayta yuklab olish.\n"+
    "/start — bosh menyu\n/id — Telegram ID",
    { parse_mode:"HTML" }
  );
}
bot.hears(BTN.help, showHelp);

// ── TITUL MA'LUMOTLARI (👤 Ma'lumotlarim) ─────────────────
function profileInline({ fromPayment = false } = {}) {
  const kb = new InlineKeyboard();
  profile.FIELDS.forEach((f, i) => { kb.text(f.icon+" "+f.name, "prof:edit:"+f.key); if (i % 2 === 1) kb.row(); });
  if (fromPayment) kb.row().text("⬅️ Buyurtmaga qaytish", "prof:back");
  return kb;
}
async function showProfile(ctx, { fromPayment = false } = {}) {
  const p = db.getProfile(ctx.from.id);
  return ctx.reply(profile.profileText(p), { parse_mode:"HTML", reply_markup: profileInline({ fromPayment }) });
}
bot.hears(BTN.profile, async (ctx) => {
  db.upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  // Buyurtma o'rtasida bosilsa ham jarayon to'xtaydi (bosh menyudagi boshqa tugmalar kabi)
  ctx.session.step = "idle"; ctx.session.draft = {};
  await showProfile(ctx);
});
// Buyurtma xulosasidagi "✏️ Titul ma'lumotlari" tugmasi
bot.callbackQuery("prof:card", async (ctx) => {
  await ctx.answerCallbackQuery();
  const inPayment = ctx.session.step === "await_payment_method";
  ctx.session.draft.editFromPayment = inPayment;
  await showProfile(ctx, { fromPayment: inPayment });
});
bot.callbackQuery(/^prof:edit:(\w+)$/, async (ctx) => {
  const f = profile.field(ctx.match[1]);
  if (!f) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const inFlow = ctx.session.step === "await_payment_method" || (profile.EDIT_STEPS.includes(ctx.session.step) && ctx.session.draft.editFromPayment);
  if (!inFlow) { ctx.session.draft = {}; }
  ctx.session.draft.editFromPayment = inFlow;
  ctx.session.step = profile.editStepOf(f.key);
  const cur = profile.value(db.getProfile(ctx.from.id), f.key);
  await ctx.reply(f.ask + (cur ? "\n\nHozirgi: <b>"+esc(cur)+"</b>" : "") + "\n\nKerak bo'lmasa «-» yozing.",
    { parse_mode:"HTML", reply_markup: flowMenu() });
});
bot.callbackQuery("prof:back", async (ctx) => {
  await ctx.answerCallbackQuery();
  if (!ctx.session.draft.workType) return ctx.reply("Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
  return askStep(ctx, "await_payment_method");
});

// Ism-guruhdan keyin: titul ma'lumotlarining yetishmaganlarini bir marta so'raymiz
async function afterStudentDetails(ctx) {
  const d = ctx.session.draft;
  const missing = requiresStudentDetails({ isFree: isFree(ctx.from.id) })
    ? profile.missingFields(db.getProfile(ctx.from.id)) : [];
  if (missing.length) {
    if (!d.askedProfile) {
      d.askedProfile = true;
      await ctx.reply("🎓 Titul sahifa uchun bir necha ma'lumot kerak. Ular bir marta so'raladi va saqlanadi, "+
        "keyin «👤 Ma'lumotlarim» orqali o'zgartirsa bo'ladi.");
    }
    return askProfileField(ctx, missing[0]);
  }
  ctx.session.step = "await_content_choice";
  return askContent(ctx);
}
async function askProfileField(ctx, key) {
  const f = profile.field(key);
  ctx.session.step = profile.askStepOf(key);
  ctx.session.draft.lastProfileStep = ctx.session.step;
  const cur = profile.value(db.getProfile(ctx.from.id), key);
  return ctx.reply(f.ask + (cur ? "\n\n<i>Avvalgi: "+esc(cur)+"</i>" : "") + "\n\nKerak bo'lmasa «-» yozing.",
    { parse_mode:"HTML", reply_markup: flowMenu() });
}
bot.command("help", showHelp);

// ── ADMIN PANEL ────────────────────────────────────────────
bot.hears(BTN.admin, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  ctx.session.step = "idle";
  await ctx.reply("🛠 <b>Admin panel</b>", { parse_mode:"HTML", reply_markup: adminMain(ctx.from.id) });
});

function adminMain(id) {
  const kb = new InlineKeyboard()
    .text("📈 Statistika","adm:stats").text("📊 Buyurtmalar","adm:orders").row()
    .text("🔍 Buyurtma topish","adm:find");
  if (isSuperAdmin(id)) kb.text("📣 Hammaga xabar","adm:bc");
  kb.row()
    .text("💰 Narxlar","adm:price").text("💳 To'lov","adm:pay").row()
    .text("🤖 AI sozlamalari","adm:ai").text("📞 Aloqa","adm:support").row()
    .text("🎁 Bepul users","adm:free");
  if (isSuperAdmin(id)) kb.text("👥 Adminlar","adm:admins");
  return kb.row();
}
const backToPanel = () => new InlineKeyboard().text("⬅️ Orqaga","adm:back");
// Admin matn kutayotgan qadamni bekor qilish tugmasi
const inputCancel = () => new InlineKeyboard().text("❌ Bekor qilish","adm:inputcancel");
bot.callbackQuery("adm:inputcancel", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  ctx.session.step = "idle"; delete ctx.session.draft.broadcast;
  await ctx.answerCallbackQuery("Bekor qilindi");
  try { await ctx.editMessageText("❌ Bekor qilindi.", { reply_markup: backToPanel() }); } catch(_){}
});

// --- Statistika ---
const TZ_OFFSET_MIN = parseInt(process.env.TZ_OFFSET_MIN || "300", 10) || 300;
bot.callbackQuery("adm:stats", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const today = menus.dayStart(Date.now(), TZ_OFFSET_MIN);
  const s = {
    today: db.statsSince(today),
    week: db.statsSince(today - 6*86400000),
    all: db.statsSince(0),
    pending: db.countOrdersByStatuses(["awaiting_approval"]),
    failed: db.countOrdersByStatuses(["failed"]),
  };
  await ctx.editMessageText(menus.statsText(s, currency()), { parse_mode:"HTML", reply_markup: new InlineKeyboard()
    .text("🔄 Yangilash","adm:stats:r").row().text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery("adm:stats:r", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery("Yangilandi");
  const today = menus.dayStart(Date.now(), TZ_OFFSET_MIN);
  const s = {
    today: db.statsSince(today), week: db.statsSince(today - 6*86400000), all: db.statsSince(0),
    pending: db.countOrdersByStatuses(["awaiting_approval"]), failed: db.countOrdersByStatuses(["failed"]),
  };
  try {
    await ctx.editMessageText(menus.statsText(s, currency()), { parse_mode:"HTML", reply_markup: new InlineKeyboard()
      .text("🔄 Yangilash","adm:stats:r").row().text("⬅️ Orqaga","adm:back") });
  } catch(_){} // o'zgarmagan bo'lsa Telegram xato beradi
});

// --- Buyurtmalar (filtr + sahifalash + har biriga tugma) ---
bot.callbackQuery("adm:orders", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const kb = new InlineKeyboard();
  for (const [k, f] of Object.entries(menus.ORDER_FILTERS))
    kb.text(f.title+" ("+db.countOrders(f.statuses)+")","adm:ol:"+k+":0").row();
  kb.text("⬅️ Orqaga","adm:back");
  await ctx.editMessageText("📊 <b>Buyurtmalar</b>", { parse_mode:"HTML", reply_markup: kb });
});
function orderLine(o) {
  const type = o.work_type==="mustaqil" ? "📝" : "🎨";
  const cnt = o.work_type==="mustaqil" ? (o.pages||"?")+" bet" : (o.slides||"?")+" sl";
  return type+" #"+o.id+" | "+statusLabel(o.status)+" | "+cnt+" | "+formatAmount(o.amount||0)+"\n   "+esc((o.topic||"").slice(0,40));
}
bot.callbackQuery(/^adm:ol:(\w+):(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const key = ctx.match[1], f = menus.ORDER_FILTERS[key];
  if (!f) return;
  const pi = menus.pageInfo(db.countOrders(f.statuses), parseInt(ctx.match[2],10), 8);
  const orders = db.listOrdersPage(f.statuses, 8, pi.offset);
  const kb = new InlineKeyboard();
  orders.forEach((o, i) => { kb.text("#"+o.id, "adm:o:"+o.id+":"+key+":"+pi.page); if (i % 4 === 3) kb.row(); });
  kb.row();
  if (pi.hasPrev) kb.text("◀️","adm:ol:"+key+":"+(pi.page-1));
  if (pi.pages > 1) kb.text((pi.page+1)+"/"+pi.pages,"adm:noop");
  if (pi.hasNext) kb.text("▶️","adm:ol:"+key+":"+(pi.page+1));
  kb.row().text("⬅️ Orqaga","adm:orders");
  const body = orders.length ? orders.map(orderLine).join("\n") : "Bo'sh.";
  await ctx.editMessageText("<b>"+f.title+"</b>\n\n"+body+(orders.length ? "\n\nBatafsil ko'rish uchun raqamni bosing 👇" : ""),
    { parse_mode:"HTML", reply_markup: kb });
});
bot.callbackQuery("adm:noop", (ctx) => ctx.answerCallbackQuery());

// Bitta buyurtma kartasi va amallar
function orderCard(o) {
  const u = db.getUser(o.user_tg_id);
  const who = u ? esc(u.first_name||"")+(u.username ? " (@"+esc(u.username)+")" : "") : "";
  const t = (ms) => ms ? new Date(ms + TZ_OFFSET_MIN*60000).toISOString().slice(0,16).replace("T"," ") : "—";
  return "🧾 <b>Buyurtma #"+o.id+"</b>\n\n"+
    (o.work_type==="mustaqil" ? "📝 Mustaqil ish, "+(o.pages||"?")+" sahifa" : "🎨 Taqdimot, "+(o.slides||"?")+" slayd")+"\n"+
    "📌 "+esc(o.topic||"—")+"\n"+
    "🌐 "+esc(o.language||"—")+"\n"+
    "👤 "+esc(o.student_name||"—")+" — "+esc(o.student_group||"—")+"\n"+
    "🙋 Foydalanuvchi: "+who+" id:<code>"+o.user_tg_id+"</code>\n"+
    "💰 "+formatAmount(o.amount||0)+" "+esc(o.currency||currency())+" ("+esc(o.payment_method||"—")+")\n"+
    "📍 Holat: "+statusLabel(o.status)+"\n"+
    "🕒 Yaratilgan: "+t(o.created_at)+", to'langan: "+t(o.paid_at);
}
function orderActions(o, back) {
  const kb = new InlineKeyboard();
  if (["awaiting_approval","awaiting_payment"].includes(o.status))
    kb.text("✅ Tasdiqlash","approve:"+o.id).text("❌ Rad etish","reject:"+o.id).row();
  if (o.status === "failed" && o.paid_at) kb.text("🔁 Qayta tayyorlash","retry:"+o.id).row();
  if (o.status === "done") kb.text("📥 Faylni ko'rish","dl:"+o.id).text("📨 Mijozga qayta yuborish","adm:resend:"+o.id).row();
  kb.text("⬅️ Orqaga", back || "adm:back");
  return kb;
}
bot.callbackQuery(/^adm:o:(\d+)(?::(\w+):(\d+))?$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const o = db.getOrder(parseInt(ctx.match[1],10));
  if (!o) return ctx.answerCallbackQuery({ text:"Topilmadi", show_alert:true });
  await ctx.answerCallbackQuery();
  const back = ctx.match[2] ? "adm:ol:"+ctx.match[2]+":"+ctx.match[3] : "adm:back";
  await ctx.editMessageText(orderCard(o), { parse_mode:"HTML", reply_markup: orderActions(o, back) });
});
bot.callbackQuery(/^adm:resend:(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const o = db.getOrder(parseInt(ctx.match[1],10));
  if (!o || o.status !== "done") return ctx.answerCallbackQuery({ text:"Tayyor fayl yo'q", show_alert:true });
  try { await sendOrderFile(o.user_tg_id, o); await ctx.answerCallbackQuery({ text:"Mijozga yuborildi ✅", show_alert:true }); }
  catch (e) { await ctx.answerCallbackQuery({ text:"Yuborilmadi: "+String(e.message).slice(0,150), show_alert:true }); }
});

// --- Buyurtma topish ---
bot.callbackQuery("adm:find", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  ctx.session.step = "admin_find"; await ctx.answerCallbackQuery();
  await ctx.reply("🔍 Buyurtma raqamini (masalan <code>#125</code>) yoki foydalanuvchining Telegram ID'sini yuboring:",
    { parse_mode:"HTML", reply_markup: inputCancel() });
});
async function adminFind(ctx, text) {
  const n = menus.parseOrderId(text);
  if (n === null) return ctx.reply("Raqam yuboring: buyurtma raqami yoki Telegram ID.", { reply_markup: inputCancel() });
  ctx.session.step = "idle";
  const o = db.getOrder(n);
  const t = text.trim();
  const looksLikeUserId = !t.startsWith("#") && t.length > 7; // Telegram ID odatda uzun bo'ladi
  if (o && !looksLikeUserId) return ctx.reply(orderCard(o), { parse_mode:"HTML", reply_markup: orderActions(o) });
  const list = db.listOrdersByUser(n, 10);
  if (list.length) {
    const kb = new InlineKeyboard();
    list.forEach((x, i) => { kb.text("#"+x.id, "adm:o:"+x.id); if (i % 4 === 3) kb.row(); });
    kb.row().text("⬅️ Admin panel","adm:back");
    return ctx.reply("🙋 Foydalanuvchi <code>"+n+"</code> buyurtmalari:\n\n"+list.map(orderLine).join("\n"), { parse_mode:"HTML", reply_markup: kb });
  }
  if (o) return ctx.reply(orderCard(o), { parse_mode:"HTML", reply_markup: orderActions(o) });
  return ctx.reply("Hech narsa topilmadi: "+esc(text), { parse_mode:"HTML", reply_markup: backToPanel() });
}

// --- Hammaga xabar (faqat bosh admin, yuborishdan oldin tasdiq) ---
bot.callbackQuery("adm:bc", async (ctx) => {
  if (!isSuperAdmin(ctx.from.id)) return ctx.answerCallbackQuery({ text:"Faqat bosh admin", show_alert:true });
  ctx.session.step = "admin_broadcast"; await ctx.answerCallbackQuery();
  await ctx.reply("📣 Barcha foydalanuvchilarga yuboriladigan xabar matnini yozing.\n\nYuborishdan oldin sizdan yana bir bor tasdiq so'rayman.",
    { reply_markup: inputCancel() });
});
let broadcastRunning = false;
bot.callbackQuery("adm:bc:go", async (ctx) => {
  if (!isSuperAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const text = ctx.session.draft && ctx.session.draft.broadcast;
  if (!text) return ctx.answerCallbackQuery({ text:"Xabar topilmadi, qaytadan boshlang", show_alert:true });
  if (broadcastRunning) return ctx.answerCallbackQuery({ text:"Boshqa xabar hali yuborilmoqda", show_alert:true });
  delete ctx.session.draft.broadcast;
  await ctx.answerCallbackQuery("Yuborish boshlandi");
  const ids = db.listAllUserIds();
  try { await ctx.editMessageText("📣 Yuborilmoqda: "+ids.length+" ta foydalanuvchi..."); } catch(_){}
  broadcastRunning = true;
  const adminChat = ctx.from.id;
  (async () => {
    let ok = 0, fail = 0;
    for (const id of ids) {
      try { await bot.api.sendMessage(id, text); ok++; } catch (_) { fail++; }
      await new Promise((r) => setTimeout(r, 50)); // Telegram cheklovi: sekundiga ~30 xabar
    }
    broadcastRunning = false;
    try { await bot.api.sendMessage(adminChat, "📣 Xabar yuborildi: "+ok+" ta yetib bordi, "+fail+" ta yetmadi (botni bloklaganlar)."); } catch(_){}
  })().catch((e) => { broadcastRunning = false; console.error("[broadcast]", e.message); });
});

// --- Narxlar (taqdimot va mustaqil ish alohida) ---
function priceText() {
  const p = priceSettings(), cur = currency();
  return "💰 <b>Narxlar</b>\n\n"+
    "🎨 Taqdimot: bazaviy "+formatAmount(p.slideBase)+" + "+formatAmount(p.perSlide)+" "+cur+" / slayd\n"+
    "📝 Mustaqil ish: bazaviy "+formatAmount(p.pageBase)+" + "+formatAmount(p.perPage)+" "+cur+" / sahifa";
}
bot.callbackQuery("adm:price", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(priceText(), { parse_mode:"HTML", reply_markup: new InlineKeyboard()
    .text("🎨 Taqdimot narxi","adm:price:slide").row()
    .text("📝 Mustaqil ish narxi","adm:price:page").row()
    .text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery(/^adm:price:(slide|page)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const slide = ctx.match[1] === "slide";
  ctx.session.step = slide ? "admin_price_slide" : "admin_price_page"; await ctx.answerCallbackQuery();
  await ctx.reply((slide ? "🎨 Taqdimot" : "📝 Mustaqil ish")+" narxini yuboring: <code>bazaviy "+(slide ? "slayd_narxi" : "sahifa_narxi")+"</code>\nMasalan: <code>0 5000</code>",
    { parse_mode:"HTML", reply_markup: inputCancel() });
});

// --- To'lov (usullar + karta bir joyda) ---
function payText() {
  return "💳 <b>To'lov sozlamalari</b>\n\n"+
    "Karta: <code>"+esc(db.getSetting("card_number")||"—")+"</code> "+esc(db.getSetting("card_holder")||"")+"\n"+
    "inPAY kaliti: "+(inpay.isConfigured() ? "✅ bor" : "❌ yo'q (Railway Variables'ga INPAY_SECRET_KEY qo'shing)")+"\n"+
    "Chek MXIK: <code>"+esc(inpay.fiscalSettings().mxik)+"</code>"+(inpay.validateFiscal(inpay.fiscalSettings()) ? " ⚠️ xato" : " ✅");
}
bot.callbackQuery("adm:pay", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(payText(), { parse_mode:"HTML", reply_markup: payInline() });
});
function payInline() {
  const m = (k) => db.getSetting(k)==="1" ? "✅" : "❌";
  return new InlineKeyboard()
    .text(m("inpay_enabled")+" inPAY","adm:toggle:inpay_enabled").row()
    .text(m("manual_enabled")+" Karta (chek bilan)","adm:toggle:manual_enabled").row()
    .text("✏️ Karta raqamini o'zgartirish","adm:card").row()
    .text("🧾 MXIK (inPAY chek kodi)","adm:mxik").row()
    .text("⬅️ Orqaga","adm:back");
}
// inPAY fiskal chek kodlari: 20.12.2026 dan har to'lovda yuboriladi (src/payments/inpay.js)
function mxikText() {
  const fs = inpay.fiscalSettings(), bad = inpay.validateFiscal(fs);
  return "🧾 <b>inPAY fiskal chek (MXIK)</b>\n\n"+
    "MXIK: <code>"+esc(fs.mxik)+"</code>\nQadoq kodi: <code>"+esc(fs.packageCode)+"</code>\nQQS: <b>"+esc(String(fs.vatPercent))+"%</b>\n\n"+
    (bad ? "⚠️ "+esc(bad)+" — inPAY to'lovlari yaratilmaydi!\n\n" : "")+
    "Har inPAY to'lovida shu kodlar yuboriladi (inPAY kabineti: Kassalar → MXIK).";
}
bot.callbackQuery("adm:mxik", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  ctx.session.step = "admin_mxik"; await ctx.answerCallbackQuery();
  await ctx.reply(mxikText()+"\n\nO'zgartirish uchun yuboring: <code>MXIK qadoq_kodi QQS</code>\nMasalan: <code>10305008002000000 1514295 0</code>",
    { parse_mode:"HTML", reply_markup: inputCancel() });
});
bot.callbackQuery(/^adm:toggle:(manual_enabled|inpay_enabled)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const k = ctx.match[1];
  if (k==="inpay_enabled" && db.getSetting(k)!=="1" && !inpay.isConfigured())
    return ctx.answerCallbackQuery({ text:"inPAY sozlanmagan: Railway'da INPAY_SECRET_KEY qo'shing.", show_alert:true });
  db.setSetting(k, db.getSetting(k)==="1" ? "0" : "1");
  await ctx.answerCallbackQuery(db.getSetting(k)==="1" ? "Yoqildi ✅" : "O'chirildi ❌");
  await ctx.editMessageReplyMarkup({ reply_markup: payInline() });
});
bot.callbackQuery("adm:card", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  ctx.session.step = "admin_card"; await ctx.answerCallbackQuery();
  await ctx.reply("Yangi karta: <code>8600xxxxxxxxxxxx Familiya Ism</code>", { parse_mode:"HTML", reply_markup: inputCancel() });
});

// --- AI sozlamalari (taqdimot va mustaqil ish bir joyda) ---
const provName = (p) => ({ anthropic:"Anthropic (Claude)", openai:"OpenAI (GPT)", both:"Ikkalasi (zaxirali)" })[p] || "Anthropic (Claude)";
bot.callbackQuery("adm:ai", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const a=config.anthropicApiKey?"✅":"❌", o=config.openaiApiKey?"✅":"❌";
  await ctx.editMessageText(
    "🤖 <b>AI sozlamalari</b>\n\nKalitlar: Anthropic "+a+"  OpenAI "+o+"\n\n"+
    "🎨 Taqdimot: "+provName(db.getSetting("llm_provider","anthropic"))+"\n"+
    "📝 Mustaqil ish: "+provName(db.getSetting("mustaqil_llm_provider","") || db.getSetting("llm_provider","anthropic")),
    { parse_mode:"HTML", reply_markup: new InlineKeyboard()
      .text("🎨 Taqdimot uchun","adm:provider").row()
      .text("📝 Mustaqil ish uchun","adm:mustaqil_provider").row()
      .text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery("adm:provider", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  await ctx.editMessageText("🎨 <b>Taqdimot uchun AI:</b>",
    { parse_mode:"HTML", reply_markup: providerInline("llm_provider","prov") });
});
bot.callbackQuery("adm:mustaqil_provider", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  await ctx.editMessageText("📝 <b>Mustaqil ish uchun AI:</b>\n\n<i>Tavsiya: mustaqil ish uchun Claude (Anthropic) kontent sifati yaxshiroq.</i>",
    { parse_mode:"HTML", reply_markup: providerInline("mustaqil_llm_provider","mprov") });
});
function providerInline(settingKey, prefix) {
  const cur = db.getSetting(settingKey, "anthropic") || "anthropic";
  const m = (p) => cur===p ? "🔘 " : "⚪️ ";
  return new InlineKeyboard()
    .text(m("anthropic")+"Anthropic (Claude)", prefix+":anthropic").row()
    .text(m("openai")+"OpenAI (GPT)", prefix+":openai").row()
    .text(m("both")+"Ikkalasi (zaxirali)", prefix+":both").row()
    .text("⬅️ Orqaga","adm:ai");
}
async function setProvider(ctx, key, prefix) {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  const p = ctx.match[1];
  if ((p==="anthropic"||p==="both") && !config.anthropicApiKey) return ctx.answerCallbackQuery({text:"ANTHROPIC_API_KEY yo'q!",show_alert:true});
  if ((p==="openai"||p==="both") && !config.openaiApiKey) return ctx.answerCallbackQuery({text:"OPENAI_API_KEY yo'q!",show_alert:true});
  db.setSetting(key, p);
  await ctx.answerCallbackQuery("Saqlandi ✅");
  await ctx.editMessageReplyMarkup({ reply_markup: providerInline(key, prefix) });
}
bot.callbackQuery(/^prov:(anthropic|openai|both)$/, (ctx) => setProvider(ctx, "llm_provider", "prov"));
bot.callbackQuery(/^mprov:(anthropic|openai|both)$/, (ctx) => setProvider(ctx, "mustaqil_llm_provider", "mprov"));

// --- Aloqa (foydalanuvchilar "Admin bilan aloqa" tugmasida ko'radi) ---
bot.callbackQuery("adm:support", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const set = db.getSetting("support_username", ""), eff = supportUsername();
  await ctx.editMessageText("📞 <b>Aloqa</b>\n\nFoydalanuvchilar \"Admin bilan aloqa\" tugmasini bosganda shu manzilni ko'radi.\n\n"+
    "Hozir: "+(eff ? "@"+esc(eff)+(set ? "" : " (bosh adminning username'i)") : "kiritilmagan"),
    { parse_mode:"HTML", reply_markup: new InlineKeyboard()
      .text("✏️ O'zgartirish","adm:support:set").row()
      .text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery("adm:support:set", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  ctx.session.step = "admin_support"; await ctx.answerCallbackQuery();
  await ctx.reply("Aloqa uchun Telegram username yuboring (masalan <code>@slide_admin</code>). O'chirish uchun <code>-</code> yuboring.",
    { parse_mode:"HTML", reply_markup: inputCancel() });
});

// --- Bepul users ---
bot.callbackQuery("adm:free", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const list = db.listFreeUsers();
  const body = list.length ? list.map((u)=>"• "+u.tg_id+(u.username?" (@"+esc(u.username)+")":"")).join("\n") : "Bo'sh.";
  await ctx.editMessageText("🎁 <b>Bepul users:</b>\n\n"+body, { parse_mode:"HTML", reply_markup: new InlineKeyboard()
    .text("➕ Qo'shish","adm:free:add").text("➖ O'chirish","adm:free:del").row()
    .text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery("adm:free:add", async (ctx) => { if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery(); ctx.session.step="admin_add_free"; await ctx.answerCallbackQuery(); await ctx.reply("Bepul huquq beriladigan Telegram ID:", { reply_markup: inputCancel() }); });
bot.callbackQuery("adm:free:del", async (ctx) => { if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery(); ctx.session.step="admin_del_free"; await ctx.answerCallbackQuery(); await ctx.reply("O'chiriladigan Telegram ID:", { reply_markup: inputCancel() }); });

// --- Adminlar ---
bot.callbackQuery("adm:admins", async (ctx) => {
  if (!isSuperAdmin(ctx.from.id)) return ctx.answerCallbackQuery({text:"Faqat bosh admin",show_alert:true});
  await ctx.answerCallbackQuery();
  const supers = config.adminIds.map((id)=>"• "+id+" (bosh)");
  const dbAdmins = db.listAdmins().map((a)=>"• "+a.tg_id+(a.username?" (@"+esc(a.username)+")":""));
  await ctx.editMessageText("👥 <b>Adminlar:</b>\n\n"+supers.concat(dbAdmins).join("\n"), { parse_mode:"HTML", reply_markup: new InlineKeyboard()
    .text("➕ Qo'shish","adm:admins:add").text("➖ O'chirish","adm:admins:del").row()
    .text("⬅️ Orqaga","adm:back") });
});
bot.callbackQuery("adm:admins:add", async (ctx) => { if (!isSuperAdmin(ctx.from.id)) return ctx.answerCallbackQuery(); ctx.session.step="admin_add_admin"; await ctx.answerCallbackQuery(); await ctx.reply("Yangi admin Telegram ID:", { reply_markup: inputCancel() }); });
bot.callbackQuery("adm:admins:del", async (ctx) => { if (!isSuperAdmin(ctx.from.id)) return ctx.answerCallbackQuery(); ctx.session.step="admin_del_admin"; await ctx.answerCallbackQuery(); await ctx.reply("O'chiriladigan admin ID:", { reply_markup: inputCancel() }); });
bot.callbackQuery("adm:back", async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  ctx.session.step = "idle";
  try { await ctx.editMessageText("🛠 <b>Admin panel</b>", { parse_mode:"HTML", reply_markup: adminMain(ctx.from.id) }); }
  catch (_) { await ctx.reply("🛠 <b>Admin panel</b>", { parse_mode:"HTML", reply_markup: adminMain(ctx.from.id) }); }
});

// ── UMUMIY OQIM ────────────────────────────────────────────

// Sahifalar soni (mustaqil ish)
bot.callbackQuery(/^pages:(.+)$/, async (ctx) => {
  if (ctx.session.step !== "await_pages") return ctx.answerCallbackQuery();
  const val = ctx.match[1]; await ctx.answerCallbackQuery();
  if (val === "custom") {
    ctx.session.step = "await_custom_pages";
    return ctx.reply("Sahifalar sonini yozing ("+config.minPages+"–"+config.maxPages+"):");
  }
  ctx.session.draft.pages = parseInt(val, 10);
  ctx.session.step = "await_lang";
  await ctx.editMessageText("✅ Sahifalar: "+val+" ta");
  await askLang(ctx);
});

// Slaydlar soni (taqdimot)
bot.callbackQuery(/^slides:(.+)$/, async (ctx) => {
  if (ctx.session.step !== "await_slides") return ctx.answerCallbackQuery();
  const val = ctx.match[1]; await ctx.answerCallbackQuery();
  if (val === "custom") {
    ctx.session.step = "await_custom_slides";
    return ctx.reply("Slaydlar sonini yozing ("+config.minSlides+"–"+config.maxSlides+"):");
  }
  ctx.session.draft.slides = parseInt(val, 10);
  ctx.session.step = "await_lang";
  await ctx.editMessageText("✅ Slaydlar soni: "+val);
  await askLang(ctx);
});

// Til tanlash (mustaqil ish va taqdimot)
bot.callbackQuery(/^lang:(uz|ru|en)$/, async (ctx) => {
  if (ctx.session.step !== "await_lang") return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  const langMap = { uz:"o'zbek", ru:"rus", en:"ingliz" };
  ctx.session.draft.language = langMap[ctx.match[1]];
  await ctx.editMessageText("✅ Til: "+langMap[ctx.match[1]]);
  // Admin va bepul foydalanuvchidan ism-guruh so'ralmaydi (ularning hujjatida titul yo'q)
  if (!requiresStudentDetails({ isFree: isFree(ctx.from.id) })) {
    ctx.session.draft.studentName = ""; ctx.session.draft.studentGroup = "";
    ctx.session.step = "await_content_choice";
    return askContent(ctx);
  }
  ctx.session.step = "await_student_name";
  await ctx.reply("👤 Ismingizni kiriting (F.I.Sh.):\n\n<i>Masalan: Toshmatov Jasur Hamidovich</i>", { parse_mode:"HTML" });
});

// Kontent tanlash
bot.callbackQuery(/^content:(yes|no)$/, async (ctx) => {
  if (ctx.session.step !== "await_content_choice") return ctx.answerCallbackQuery();
  await ctx.answerCallbackQuery();
  if (ctx.match[1] === "yes") {
    ctx.session.step = "await_content_upload";
    await ctx.editMessageText("📎 Kontentni yuboring: matn yozing yoki .docx/.txt/.pdf fayl jo'nating.");
  } else {
    ctx.session.draft.has_content = false; ctx.session.draft.content_text = "";
    await ctx.editMessageText("🤖 AI mavzudan o'zi yozadi.");
    await proceedToPayment(ctx);
  }
});

async function askLang(ctx) {
  const what = ctx.session.draft.workType === "mustaqil" ? "Mustaqil ish" : "Taqdimot";
  await ctx.reply("🌐 "+what+" tilini tanlang:", { reply_markup: langInline() });
}
async function askContent(ctx) {
  await ctx.reply(
    "📎 Kontent bormi?\n\n"+
    "• <b>Yuklayman</b> — .docx/.txt/.pdf yoki matn berasiz\n"+
    "• <b>AI yozsin</b> — mavzudan avtomatik yaratiladi",
    { parse_mode:"HTML", reply_markup: contentInline() }
  );
}

// "Orqaga" bosilganda shu qadam savolini qayta beradi
async function askStep(ctx, step) {
  const d = ctx.session.draft;
  ctx.session.step = step;
  switch (step) {
    case "await_topic":
      return ctx.reply("📝 "+(d.workType==="mustaqil" ? "Mustaqil ish" : "Taqdimot")+" mavzusini yozing:"+
        (d.topic ? "\n\n<i>Avvalgi: "+esc(d.topic)+"</i>" : ""), { parse_mode:"HTML", reply_markup: flowMenu() });
    case "await_slides":
      return ctx.reply("🎨 Necha slaydli taqdimot kerak?", { reply_markup: slidesInline() });
    case "await_pages":
      return ctx.reply("📄 Necha sahifalik mustaqil ish kerak?", { reply_markup: pagesInline() });
    case "await_lang":
      return askLang(ctx);
    case "await_student_name":
      return ctx.reply("👤 Ismingizni kiriting (F.I.Sh.):\n\n<i>Masalan: Toshmatov Jasur Hamidovich</i>", { parse_mode:"HTML" });
    case "await_student_group":
      return ctx.reply("🎓 Guruhingizni kiriting:\n\n<i>Masalan: 21-MTI-1 yoki AT-22</i>", { parse_mode:"HTML" });
    case "await_content_choice":
      return askContent(ctx);
    case "await_prof_university": case "await_prof_faculty": case "await_prof_department":
    case "await_prof_teacher": case "await_prof_city":
      return askProfileField(ctx, profile.keyOfStep(step));
    case "await_payment_method":
      return proceedToPayment(ctx);
    default:
      ctx.session.step = "idle";
      return ctx.reply("Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
  }
}

// ── MATN KIRITISH ──────────────────────────────────────────
bot.on("message:text", async (ctx) => {
  const text = ctx.message.text.trim();
  const step = ctx.session.step;
  const wt = ctx.session.draft.workType;

  if (step === "await_topic") {
    if (text.length < 3) return ctx.reply("Mavzu juda qisqa. To'liqroq yozing.");
    ctx.session.draft.topic = text;
    if (wt === "mustaqil") {
      ctx.session.step = "await_pages";
      return ctx.reply("📄 Necha sahifalik mustaqil ish kerak?", { reply_markup: pagesInline() });
    } else {
      ctx.session.step = "await_slides";
      return ctx.reply("🎨 Necha slaydli taqdimot kerak?", { reply_markup: slidesInline() });
    }
  }

  if (step === "await_custom_pages") {
    const n = parseInt(text, 10);
    if (!Number.isFinite(n)||n<config.minPages||n>config.maxPages)
      return ctx.reply("Iltimos "+config.minPages+"–"+config.maxPages+" oralig'ida son kiriting.");
    ctx.session.draft.pages = n;
    ctx.session.step = "await_lang";
    await ctx.reply("✅ Sahifalar: "+n);
    return askLang(ctx);
  }

  if (step === "await_custom_slides") {
    const n = parseInt(text, 10);
    if (!Number.isFinite(n)||n<config.minSlides||n>config.maxSlides)
      return ctx.reply("Iltimos "+config.minSlides+"–"+config.maxSlides+" oralig'ida son kiriting.");
    ctx.session.draft.slides = n;
    ctx.session.step = "await_lang";
    await ctx.reply("✅ Slaydlar soni: "+n);
    return askLang(ctx);
  }

  if (step === "await_student_name") {
    ctx.session.draft.studentName = text;
    ctx.session.step = "await_student_group";
    return ctx.reply("🎓 Guruhingizni kiriting:\n\n<i>Masalan: 21-MTI-1 yoki AT-22</i>", { parse_mode:"HTML" });
  }

  if (step === "await_student_group") {
    ctx.session.draft.studentGroup = text;
    await ctx.reply("✅ "+esc(ctx.session.draft.studentName)+" — "+esc(text));
    return afterStudentDetails(ctx);
  }

  // Titul ma'lumotlari: buyurtma jarayonida so'ralganda yoki tahrirlanganda
  const profKey = profile.keyOfStep(step);
  if (profKey) {
    const v = profile.normalize(text);
    if (v === null) return ctx.reply("Juda qisqa. To'liqroq yozing yoki kerak bo'lmasa «-» yuboring.");
    db.saveProfileField(ctx.from.id, profKey, v);
    if (profile.ASK_STEPS.includes(step)) return afterStudentDetails(ctx);
    // tahrirlash
    await ctx.reply("✅ "+profile.field(profKey).name+": "+esc(v === profile.SKIP ? "—" : v));
    if (ctx.session.draft.editFromPayment && ctx.session.draft.workType) return askStep(ctx, "await_payment_method");
    ctx.session.step = "idle";
    await ctx.reply("Saqlandi.", { reply_markup: mainMenu(ctx.from.id) });
    return showProfile(ctx);
  }

  if (step === "await_content_upload") {
    const cleaned = cleanText(text);
    if (cleaned.length < 20) return ctx.reply("Kontent juda qisqa. Ko'proq matn yuboring.");
    ctx.session.draft.has_content = true; ctx.session.draft.content_text = cleaned;
    await ctx.reply("✅ Kontent qabul qilindi ("+cleaned.length+" belgi).");
    return proceedToPayment(ctx);
  }

  // Admin kiritishlari
  if ((step === "admin_price_slide" || step === "admin_price_page") && isAdmin(ctx.from.id)) {
    const pts = text.split(/\s+/).map(Number);
    if (pts.length<2||!pts.every((x)=>Number.isInteger(x)&&x>=0))
      return ctx.reply("Format: <code>bazaviy narx</code>, masalan <code>0 5000</code>", { parse_mode:"HTML", reply_markup: inputCancel() });
    if (step === "admin_price_slide") { db.setSetting("base_price", pts[0]); db.setSetting("price_per_slide", pts[1]); }
    else { db.setSetting("mustaqil_base_price", pts[0]); db.setSetting("mustaqil_price_per_page", pts[1]); }
    ctx.session.step = "idle";
    return ctx.reply("✅ Narx yangilandi\n\n"+priceText(), { parse_mode:"HTML", reply_markup: backToPanel() });
  }
  if (step === "admin_find" && isAdmin(ctx.from.id)) return adminFind(ctx, text);
  if (step === "admin_broadcast" && isSuperAdmin(ctx.from.id)) {
    if (text.length < 2) return ctx.reply("Xabar juda qisqa.", { reply_markup: inputCancel() });
    ctx.session.draft.broadcast = text; ctx.session.step = "idle";
    const n = db.listAllUserIds().length;
    await ctx.reply("📣 <b>Shu xabar "+n+" ta foydalanuvchiga yuboriladi:</b>\n\n"+esc(text), { parse_mode:"HTML" });
    return ctx.reply("Yuboraymi?", { reply_markup: new InlineKeyboard()
      .text("✅ Ha, "+n+" kishiga yuborish","adm:bc:go").row().text("❌ Bekor qilish","adm:inputcancel") });
  }
  if (step === "admin_support" && isAdmin(ctx.from.id)) {
    if (text === "-") { db.setSetting("support_username", ""); ctx.session.step = "idle"; return ctx.reply("✅ Aloqa manzili o'chirildi.", { reply_markup: backToPanel() }); }
    const u = menus.parseUsername(text);
    if (!u) return ctx.reply("Username noto'g'ri. Masalan: <code>@slide_admin</code>", { parse_mode:"HTML", reply_markup: inputCancel() });
    db.setSetting("support_username", u); ctx.session.step = "idle";
    return ctx.reply("✅ Aloqa: @"+esc(u), { parse_mode:"HTML", reply_markup: backToPanel() });
  }
  if (step === "admin_mxik" && isAdmin(ctx.from.id)) {
    const pts = text.trim().split(/\s+/);
    const next = { mxik: pts[0] || "", packageCode: pts[1] || "", vatPercent: Number(pts[2]) };
    const bad = pts.length === 3 ? inpay.validateFiscal(next) : "3 ta qiymat kerak";
    if (bad) return ctx.reply("⚠️ "+esc(bad)+"\nFormat: <code>MXIK qadoq_kodi QQS</code> (QQS 0 yoki 12)", { parse_mode:"HTML" });
    db.setSetting("inpay_mxik", next.mxik); db.setSetting("inpay_package_code", next.packageCode); db.setSetting("inpay_vat_percent", String(next.vatPercent));
    ctx.session.step = "idle";
    return ctx.reply("✅ Yangilandi\n\n"+mxikText(), { parse_mode:"HTML", reply_markup: backToPanel() });
  }
  if (step === "admin_card" && isAdmin(ctx.from.id)) {
    const m = text.match(/^([\d\s]{8,})\s+(.+)$/);
    if (!m) return ctx.reply("Format: <code>raqam Familiya Ism</code>", { parse_mode:"HTML" });
    db.setSetting("card_number",m[1].trim()); db.setSetting("card_holder",m[2].trim());
    ctx.session.step = "idle";
    return ctx.reply("✅ Karta yangilandi", { reply_markup: backToPanel() });
  }
  if (step === "admin_add_admin" && isSuperAdmin(ctx.from.id)) {
    const id = parseInt(text,10); if (!Number.isFinite(id)) return ctx.reply("Raqam yuboring.");
    db.addAdmin(id,"",ctx.from.id); ctx.session.step="idle"; return ctx.reply("✅ Admin qo'shildi: "+id);
  }
  if (step === "admin_del_admin" && isSuperAdmin(ctx.from.id)) {
    const id = parseInt(text,10); if (!Number.isFinite(id)) return ctx.reply("Raqam yuboring.");
    db.removeAdmin(id); ctx.session.step="idle"; return ctx.reply("✅ O'chirildi: "+id);
  }
  if (step === "admin_add_free" && isAdmin(ctx.from.id)) {
    const id = parseInt(text,10); if (!Number.isFinite(id)) return ctx.reply("Raqam yuboring.");
    db.addFreeUser(id,"",ctx.from.id); ctx.session.step="idle";
    try { await bot.api.sendMessage(id,"🎁 Sizga bepul foydalanish huquqi berildi! /start bosing."); } catch(_){}
    return ctx.reply("✅ Bepul user qo'shildi: "+id);
  }
  if (step === "admin_del_free" && isAdmin(ctx.from.id)) {
    const id = parseInt(text,10); if (!Number.isFinite(id)) return ctx.reply("Raqam yuboring.");
    db.removeFreeUser(id); ctx.session.step="idle"; return ctx.reply("✅ O'chirildi: "+id);
  }

  if (step === "await_receipt")
    return ctx.reply("🧾 To'lov chekini <b>rasm</b> (skrinshot) sifatida yuboring.\n\nTo'lov usulini o'zgartirish: ⬅️ Orqaga", { parse_mode:"HTML" });
  if (BUTTON_STEPS.includes(step))
    return ctx.reply("👆 Yuqoridagi tugmalardan birini tanlang yoki ⬅️ Orqaga bosing.", { reply_markup: flowMenu() });

  if (step === "idle") return ctx.reply("Menyudan tanlang 👇", { reply_markup: mainMenu(ctx.from.id) });
});

// Javob sifatida tugma kutiladigan qadamlar (matn yozilsa yo'l-yo'riq beriladi)
const BUTTON_STEPS = ["await_pages","await_slides","await_lang","await_content_choice","await_payment_method"];

// ── FAYL ───────────────────────────────────────────────────
bot.on("message:document", async (ctx) => {
  // Chekni rasm emas, fayl qilib yuborishsa ham qabul qilamiz
  if (ctx.session.step === "await_receipt") {
    const d = ctx.message.document;
    if (/^image\//.test(d.mime_type || "") || /\.(jpe?g|png|webp|heic|pdf)$/i.test(d.file_name || ""))
      return handleReceipt(ctx, { kind: "document", fileId: d.file_id });
    return ctx.reply("🧾 Chekni rasm (skrinshot) yoki PDF sifatida yuboring.");
  }
  if (ctx.session.step !== "await_content_upload") return;
  const doc = ctx.message.document, name = doc.file_name||"file", ext = path.extname(name).toLowerCase();
  if (![".txt",".md",".docx",".pdf"].includes(ext)) return ctx.reply("Faqat .txt, .docx yoki .pdf.");
  if (doc.file_size > 15*1024*1024) return ctx.reply("Fayl juda katta (maks 15MB).");
  await ctx.reply("⏳ Fayl o'qilmoqda...");
  try {
    const file = await ctx.getFile();
    const url = "https://api.telegram.org/file/bot"+config.botToken+"/"+file.file_path;
    const tmpDir = path.join(__dirname,"..","tmp");
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir,{recursive:true});
    const tmp = path.join(tmpDir, ctx.from.id+"_"+Date.now()+ext);
    fs.writeFileSync(tmp, Buffer.from(await (await fetch(url)).arrayBuffer()));
    const raw = await extractText(tmp, name);
    fs.unlink(tmp, ()=>{});
    const cleaned = cleanText(raw);
    if (cleaned.length < 20) return ctx.reply("Matn topilmadi. Boshqa fayl yuboring.");
    ctx.session.draft.has_content = true; ctx.session.draft.content_text = cleaned;
    await ctx.reply("✅ "+cleaned.length+" belgi matn olindi.");
    return proceedToPayment(ctx);
  } catch(e) { return ctx.reply("⚠️ "+esc(e.message||"Xato")); }
});

// ── TO'LOV / BEPUL ─────────────────────────────────────────
async function proceedToPayment(ctx) {
  const d = ctx.session.draft;
  delete d.editFromPayment;
  const prof = db.getProfile(ctx.from.id);
  const isMustaqil = d.workType === "mustaqil";
  const amount = isFree(ctx.from.id) ? 0 : (isMustaqil ? calcMustaqilPrice(d.pages||15) : calcPrice(d.slides||10));
  d.amount = amount;

  if (isFree(ctx.from.id)) {
    const orderId = db.createOrder({
      user_tg_id: ctx.from.id, work_type: d.workType||"taqdimot",
      topic: d.topic, slides: d.slides, pages: d.pages,
      student_name: d.studentName||"", student_group: d.studentGroup||"",
      language: d.language||"o'zbek",   // titulsiz: titul ma'lumotlari yozilmaydi
      has_content: d.has_content, content_text: d.content_text,
      amount: 0, currency: currency(), status: "paid", payment_method: "free",
      no_title: !hasTitlePage({ isFree: true }),
    });
    ctx.session.step = "idle";
    await ctx.reply(
      "🎁 Bepul rejim — to'lovsiz!\n\n📌 "+esc(d.topic)+"\n"+
      (isMustaqil ? "📄 "+d.pages+" sahifa" : "🎨 "+d.slides+" slayd")+
      "\n\nTayyorlanmoqda... Tayyor bo'lgach fayl shu yerga keladi.",
      { parse_mode:"HTML", reply_markup: mainMenu(ctx.from.id) }
    );
    fulfill.fulfillOrder(orderId).catch((e)=>console.error(e));
    return;
  }

  ctx.session.step = "await_payment_method";
  const methods = paymentMethodsInline();
  if (!methods.inline_keyboard.flat().length) return ctx.reply("⚠️ To'lov usullari mavjud emas.");
  methods.row().text("✏️ Titul ma'lumotlari", "prof:card");
  const titleLines = profile.summaryLines(prof);

  await ctx.reply(
    "🧾 <b>Buyurtma:</b>\n\n"+
    "📌 Mavzu: "+esc(d.topic)+"\n"+
    (isMustaqil ? "📄 Sahifalar: "+(d.pages||15)+" ta (Word .docx)\n" : "🎨 Slaydlar: "+(d.slides||10)+" ta (PowerPoint)\n")+
    "🌐 Til: "+esc(d.language||"o'zbek")+"\n"+
    ((d.studentName||d.studentGroup) ? "👤 "+esc(d.studentName||"—")+" — "+esc(d.studentGroup||"—")+"\n" : "")+
    (titleLines.length ? titleLines.join("\n")+"\n" : "")+
    "📎 Kontent: "+(d.has_content ? "yuklangan" : "AI yaratadi")+"\n\n"+
    "💰 <b>Narx: "+formatAmount(amount)+" "+currency()+"</b>\n\nTo'lov usuli:",
    { parse_mode:"HTML", reply_markup: methods }
  );
}

bot.callbackQuery(/^pay:(manual|inpay)$/, async (ctx) => {
  if (ctx.session.step !== "await_payment_method") return ctx.answerCallbackQuery();
  const method = ctx.match[1], d = ctx.session.draft;
  if (method === "inpay" && !(Number(d.amount) >= inpay.MIN_AMOUNT))
    return ctx.answerCallbackQuery({ text:"inPAY orqali eng kam to'lov "+formatAmount(inpay.MIN_AMOUNT)+" so'm. Boshqa usulni tanlang.", show_alert:true });
  await ctx.answerCallbackQuery();
  const orderId = db.createOrder({
    user_tg_id: ctx.from.id, work_type: d.workType||"taqdimot",
    topic: d.topic, slides: d.slides, pages: d.pages,
    student_name: d.studentName||"", student_group: d.studentGroup||"",
    language: d.language||"o'zbek", ...profile.snapshot(db.getProfile(ctx.from.id)),
    has_content: d.has_content, content_text: d.content_text,
    amount: d.amount, currency: currency(), status: "awaiting_payment", payment_method: method,
    no_title: !hasTitlePage({ isFree: isFree(ctx.from.id) }),
  });
  ctx.session.draft.orderId = orderId;
  const isMustaqil = d.workType === "mustaqil";

  if (method === "manual") {
    ctx.session.step = "await_receipt";
    const cardNum = db.getSetting("card_number")||"— (karta sozlanmagan)";
    const cardHolder = db.getSetting("card_holder")||"—";
    await ctx.editMessageText(
      "💳 <b>Karta orqali to'lov</b>\n\nQuyidagi kartaga <b>"+formatAmount(d.amount)+" "+currency()+"</b> o'tkazing:\n\n"+
      "<code>"+esc(cardNum)+"</code>\n"+esc(cardHolder)+"\n\n"+
      "To'lovdan so'ng <b>chek/skrinshot</b> (rasm) yuboring.\n\n"+
      "Buyurtma: <b>#"+orderId+"</b>",
      { parse_mode:"HTML" }
    );
  } else if (method === "inpay") {
    let pay;
    try {
      const me = ctx.me && ctx.me.username ? "https://t.me/"+ctx.me.username : undefined;
      pay = await inpay.createPayment(db.getOrder(orderId), { returnUrl: me });
    } catch (e) {
      console.error("[inpay] create #"+orderId+":", e.message);
      db.updateOrder(orderId, { status:"failed" });
      ctx.session.step = "await_payment_method";
      fulfill.notifyAdmins("⚠️ inPAY to'lov yaratilmadi (#"+orderId+"): "+e.message);
      return ctx.editMessageText("⚠️ inPAY hozir javob bermadi. Birozdan keyin qayta urinib ko'ring:",
        { reply_markup: paymentMethodsInline() });
    }
    ctx.session.step = "idle";
    await ctx.editMessageText("⚡ <b>inPAY</b> — #"+orderId+", "+formatAmount(d.amount)+" "+currency()+
      "\n\nUzcard, Humo, Click yoki Payme orqali to'lashingiz mumkin. Havola 15 daqiqa amal qiladi.",
      { parse_mode:"HTML", reply_markup: new InlineKeyboard().url("💳 To'lash",pay.checkoutUrl) });
    await ctx.reply(isMustaqil ? "To'lov tasdiqlangach mustaqil ish avtomatik yuboriladi." : "To'lov tasdiqlangach taqdimot avtomatik yuboriladi.",
      { reply_markup: mainMenu(ctx.from.id) });
  }
});

// ── CHEK (RASM) ────────────────────────────────────────────
bot.on("message:photo", async (ctx) => {
  if (ctx.session.step !== "await_receipt") { console.log("[photo] step="+ctx.session.step); return; }
  const photo = ctx.message.photo[ctx.message.photo.length-1].file_id;
  return handleReceipt(ctx, { kind: "photo", fileId: photo });
});

async function handleReceipt(ctx, receipt) {
  const orderId = ctx.session.draft.orderId;
  const order = orderId ? db.getOrder(orderId) : null;
  if (!order) return ctx.reply("Buyurtma topilmadi. /start bilan qaytadan.");
  db.updateOrder(orderId, { status:"awaiting_approval" });
  ctx.session.step = "idle";
  const kb = new InlineKeyboard().text("✅ Tasdiqlash","approve:"+orderId).text("❌ Rad etish","reject:"+orderId);
  await checkout.notifyReceipt(bot.api, db.getOrder(orderId), ctx.from, receipt);
  if (isAdmin(ctx.from.id)) {
    await ctx.reply("✅ Chek qabul qilindi.", { reply_markup: mainMenu(ctx.from.id) });
    await ctx.reply("Admin sifatida #"+orderId+" ni tasdiqlashingiz mumkin:", { reply_markup: kb });
  } else {
    await ctx.reply("✅ Chek qabul qilindi. Administrator tasdiqlaydi ⏳", { reply_markup: mainMenu(ctx.from.id) });
  }
}

// ── TASDIQLASH / RAD ───────────────────────────────────────
bot.callbackQuery(/^approve:(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery({text:"Ruxsat yo'q",show_alert:true});
  const orderId = parseInt(ctx.match[1],10);
  const order = db.getOrder(orderId);
  if (!order) return ctx.answerCallbackQuery({text:"Topilmadi",show_alert:true});
  if (["done","paid","generating"].includes(order.status)) return ctx.answerCallbackQuery({text:"Allaqachon ishlangan ✅",show_alert:true});
  db.updateOrder(orderId, { status:"paid" });
  await ctx.answerCallbackQuery({text:"Tasdiqlandi ✅"});
  fulfill.fulfillOrder(orderId).catch((e)=>console.error("[approve]:",e.message));
  const addText = "\n\n✅ TASDIQLANDI (admin: "+ctx.from.id+")";
  try {
    const msg = ctx.callbackQuery.message;
    if (msg?.caption !== undefined) await ctx.editMessageCaption({ caption: (msg.caption||"")+addText });
    else if (msg?.text) await ctx.editMessageText(msg.text+addText);
  } catch(e) { console.log("[approve] tahrir xato (e'tiborsiz):", e.message); }
});

bot.callbackQuery(/^reject:(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery({text:"Ruxsat yo'q",show_alert:true});
  const orderId = parseInt(ctx.match[1],10);
  const order = db.getOrder(orderId);
  if (!order) return ctx.answerCallbackQuery({text:"Topilmadi",show_alert:true});
  // To'langan, tayyorlanayotgan yoki tayyor buyurtmani rad etib bo'lmaydi
  if (!["awaiting_approval","awaiting_payment"].includes(order.status))
    return ctx.answerCallbackQuery({text:"Bu buyurtma holati: "+statusLabel(order.status)+". Rad etib bo'lmaydi.",show_alert:true});
  db.updateOrder(orderId, { status:"rejected" });
  await ctx.answerCallbackQuery({text:"Rad etildi ❌"});
  const addText = "\n\n❌ RAD ETILDI (admin: "+ctx.from.id+")";
  try {
    const msg = ctx.callbackQuery.message;
    if (msg?.caption !== undefined) await ctx.editMessageCaption({ caption: (msg.caption||"")+addText });
    else if (msg?.text) await ctx.editMessageText(msg.text+addText);
  } catch(_){}
  try { await bot.api.sendMessage(order.user_tg_id, "❌ Buyurtma #"+orderId+" rad etildi. Administrator bilan bog'laning."); } catch(_){}
});

// ── QAYTA URINISH (admin) ──────────────────────────────────
// Faqat to'lovi tasdiqlangan (paid_at bor), lekin tayyorlashda xato bergan buyurtma uchun
bot.callbackQuery(/^retry:(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCallbackQuery({text:"Ruxsat yo'q",show_alert:true});
  const orderId = parseInt(ctx.match[1],10);
  const order = db.getOrder(orderId);
  if (!order) return ctx.answerCallbackQuery({text:"Topilmadi",show_alert:true});
  if (order.status !== "failed" || !order.paid_at)
    return ctx.answerCallbackQuery({text:"Holati: "+statusLabel(order.status)+". Qayta urinish faqat to'langan va xato bergan buyurtmaga.",show_alert:true});
  db.updateOrder(orderId, { status:"paid" });
  await ctx.answerCallbackQuery({text:"Qayta tayyorlanmoqda 🔁"});
  try { await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }); } catch(_){}
  fulfill.fulfillOrder(orderId).catch((e)=>console.error("[retry]:",e.message));
});

// ── STATUS ─────────────────────────────────────────────────
const statusLabel = ordersSvc.statusLabel;

// Eski xabarlardagi endi ishlamaydigan tugmalar: yuklanish belgisi osilib qolmasin
bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text:"Bu tugma eskirgan. Menyudan qaytadan tanlang." }));

bot.catch((err) => { console.error("Bot xatosi:", err.error||err); });

async function main() {
  startServer({ webapp: { api: bot.api, botUsername: () => { try { return bot.botInfo.username; } catch (_) { return ""; } } } });
  await bot.api.setMyCommands([
    { command:"start", description:"Boshlash / Bosh menyu" },
    { command:"orders", description:"Buyurtmalarim va tayyor fayllar" },
    { command:"help", description:"Yordam" },
    { command:"cancel", description:"Bekor qilish" },
    { command:"id", description:"Telegram ID'imni ko'rsatish" },
  ]);
  if (webappUrl() && config.webappPublic) {
    try { await bot.api.setChatMenuButton({ menu_button: webappMenuButton() }); console.log("Mini App: menyu tugmasi hamma uchun."); }
    catch (e) { console.error("Mini App menyu tugmasi:", e.message); }
  } else if (webappUrl()) {
    for (const id of config.adminIds) {
      try { await bot.api.setChatMenuButton({ chat_id: id, menu_button: webappMenuButton() }); } catch (_) {}
    }
    console.log("Mini App: sinov rejimi (tugma faqat adminlarda).");
  }
  console.log("Bot ishga tushdi.");
  console.log("Super adminlar:", config.adminIds.join(", "));
  if (inpay.isConfigured()) { inpay.startPolling(); console.log("inPAY: holat so'rash yoqildi."); }
  startBackups({
    chatId: config.backupChatId, everyHours: config.backupEveryHours,
    deps: {
      backupTo: db.backupTo,
      sendDocument: (chatId, file, caption) => bot.api.sendDocument(chatId, new InputFile(file), { caption }),
    },
  });
  // Restart paytida yarim yo'lda qolgan buyurtmalar (fon rejimida, botni to'xtatmaydi)
  setTimeout(() => {
    recoverStuckOrders({
      listOrdersByStatuses: db.listOrdersByStatuses, updateOrder: db.updateOrder,
      fulfillOrder: fulfill.fulfillOrder, notifyAdmins: fulfill.notifyAdmins,
    }).then((r) => { if (r.retried.length || r.failed.length) console.log("[recovery]", JSON.stringify(r)); })
      .catch((e) => console.error("[recovery] xato:", e.message));
  }, 5_000);
  bot.start();
}
main().catch((e) => { console.error(e); process.exit(1); });
