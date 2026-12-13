// Bot menyulari: haqiqiy grammY bot, tarmoqsiz (API chaqiruvlari yoziladi).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadDb, stub } = require("./helpers/sqlite-shim");

const db = loadDb();
const ADMIN = 100, USER = 200;

const calls = [];
let botInstance = null;
const grammy = require("grammy");
class TestBot extends grammy.Bot {
  constructor(token, opts) {
    super(token, opts);
    this.botInfo = { id: 1, is_bot: true, first_name: "Slide", username: "slide_test_bot",
      can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false };
    this.api.config.use(async (prev, method, payload) => {
      calls.push({ method, payload });
      if (method === "sendDocument" || method === "sendMessage" || method === "sendPhoto")
        return { ok: true, result: { message_id: calls.length, date: 0, chat: { id: payload.chat_id, type: "private" } } };
      return { ok: true, result: true };
    });
    botInstance = this;
  }
  start() {}
}
const grammyFile = require.resolve("grammy");
require.cache[grammyFile] = { id: grammyFile, filename: grammyFile, loaded: true, exports: { ...grammy, Bot: TestBot } };

stub("config.js", { assertConfig() {}, config: {
  botToken: "1:x", adminIds: [ADMIN], minSlides: 6, maxSlides: 20, minPages: 10, maxPages: 40,
  defaults: { base_price: 0, price_per_slide: 5000, currency: "so'm", manual_enabled: "1", inpay_enabled: "0" },
  anthropicApiKey: "k", openaiApiKey: "", backupChatId: "", backupEveryHours: 24,
} });
const fulfilled = [];
stub("payments/fulfill.js", { init() {}, fulfillOrder: async (id) => { fulfilled.push(id); }, notifyAdmins() {} });
stub("payments/inpay.js", { isConfigured: () => false, MIN_AMOUNT: 1000, createPayment: async () => ({}), startPolling() {} });
stub("server.js", { startServer() {} });
stub("payments/order-recovery.js", { recoverStuckOrders: async () => ({ retried: [], failed: [] }) });
stub("backup.js", { startBackups() {} });
stub("content/extract.js", { extractText: async () => "", cleanText: (t) => t });

require(path.join(__dirname, "..", "src", "bot.js"));

let uid = 1;
const from = (id) => ({ id, is_bot: false, first_name: id === ADMIN ? "Admin" : "Ali", username: id === ADMIN ? "boss" : "ali" });
async function say(id, text) {
  calls.length = 0;
  await botInstance.handleUpdate({ update_id: uid++, message: { message_id: uid, date: 0, chat: { id, type: "private" }, from: from(id), text,
    ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] } : {}) } });
  return calls.slice();
}
async function press(id, data) {
  calls.length = 0;
  await botInstance.handleUpdate({ update_id: uid++, callback_query: { id: String(uid), from: from(id), chat_instance: "c", data,
    message: { message_id: 5, date: 0, chat: { id, type: "private" }, text: "x" } } });
  return calls.slice();
}
const texts = (cs) => cs.filter((c) => c.payload && c.payload.text).map((c) => c.payload.text);
const keyboardOf = (cs) => { const c = cs.filter((x) => x.payload && x.payload.reply_markup && x.payload.reply_markup.keyboard).pop(); return c && c.payload.reply_markup.keyboard.map((r) => r.map((b) => b.text)); };
const inlineOf = (cs) => { const c = cs.filter((x) => x.payload && x.payload.reply_markup && x.payload.reply_markup.inline_keyboard).pop(); return c ? c.payload.reply_markup.inline_keyboard.flat().map((b) => b.text + "|" + (b.callback_data || b.url)) : []; };

test("/start: yangi menyu, 'Bepul rejim' tugmasi yo'q", async () => {
  const cs = await say(USER, "/start");
  assert.deepEqual(keyboardOf(cs), [["🎨 Taqdimot", "📝 Mustaqil ish"], ["📂 Buyurtmalarim", "💰 Narxlar"], ["ℹ️ Yordam", "📞 Admin bilan aloqa"]]);
  const adm = await say(ADMIN, "/start");
  assert.deepEqual(keyboardOf(adm).pop(), ["🛠 Admin panel"]);
  db.addFreeUser(300, "", ADMIN);
  const fr = await say(300, "/start");
  assert.ok(!keyboardOf(fr).flat().includes("🎁 Bepul rejim"));
  assert.match(texts(fr)[0], /bepul foydalanish/);
});

test("taqdimot oqimi: slayd so'zi, Orqaga va Bekor qilish", async () => {
  let cs = await say(USER, "🎨 Taqdimot");
  assert.deepEqual(keyboardOf(cs), [["⬅️ Orqaga", "❌ Bekor qilish"]]);
  cs = await say(USER, "Quyosh energetikasi");
  assert.match(texts(cs)[0], /Necha slaydli taqdimot/);
  cs = await press(USER, "slides:10");
  assert.ok(texts(cs).some((t) => /Slaydlar soni: 10/.test(t)));
  assert.ok(texts(cs).some((t) => /tilini tanlang/.test(t)));
  cs = await say(USER, "⬅️ Orqaga");                 // tildan → slayd soniga
  assert.match(texts(cs)[0], /Necha slaydli/);
  cs = await say(USER, "⬅️ Orqaga");                 // slayd sonidan → mavzuga
  assert.match(texts(cs)[0], /mavzusini yozing[\s\S]*Avvalgi: Quyosh energetikasi/);
  cs = await say(USER, "❌ Bekor qilish");
  assert.match(texts(cs)[0], /Bekor qilindi/);
  assert.equal(keyboardOf(cs)[0][0], "🎨 Taqdimot");
});

test("karta to'lovi: Orqaga chekdan to'lov usuliga qaytaradi va buyurtmani bekor qiladi", async () => {
  await say(USER, "📝 Mustaqil ish");
  await say(USER, "Issiqxona");
  await press(USER, "pages:15");
  await press(USER, "lang:uz");
  await say(USER, "Aliyev Ali");
  await say(USER, "AT-22");
  let cs = await press(USER, "content:no");
  assert.ok(texts(cs).some((t) => /Narx: 75 000/.test(t)));
  await press(USER, "pay:manual");
  const orderId = db.listOrdersByUser(USER, 1)[0].id;
  assert.equal(db.getOrder(orderId).status, "awaiting_payment");
  cs = await say(USER, "⬅️ Orqaga");
  assert.equal(db.getOrder(orderId).status, "cancelled");
  assert.ok(texts(cs).some((t) => /To'lov usuli/.test(t)));
  await say(USER, "❌ Bekor qilish");
});

test("Buyurtmalarim: tayyor fayl uchun yuklab olish tugmasi, faqat egasiga", async () => {
  const id = db.createOrder({ user_tg_id: USER, topic: "Tayyor ish", amount: 0, currency: "so'm", status: "done", slides: 8 });
  db.updateOrder(id, { file_id: "FILE123" });
  let cs = await say(USER, "📂 Buyurtmalarim");
  assert.ok(inlineOf(cs).includes("📥 #"+id+" ni yuklab olish|dl:"+id));
  cs = await say(USER, "📂 Mening buyurtmalarim");      // eski tugma ham ishlaydi
  assert.ok(inlineOf(cs).length);
  cs = await press(USER, "dl:"+id);
  assert.ok(cs.some((c) => c.method === "sendDocument" && c.payload.document === "FILE123" && c.payload.chat_id === USER));
  cs = await press(999, "dl:"+id);                       // begona
  assert.ok(!cs.some((c) => c.method === "sendDocument"));
});

test("Narxlar va aloqa", async () => {
  let cs = await say(USER, "💰 Narxlar");
  assert.match(texts(cs)[0], /5 000 so'm \/ slayd[\s\S]*10 slayd — <b>50 000/);
  cs = await say(USER, "📞 Admin bilan aloqa");          // admin /start bosgan, username'i bor
  assert.ok(inlineOf(cs).includes("✍️ Adminga yozish|https://t.me/boss"));
});

test("admin: panel, statistika, alohida narxlar, aloqa username", async () => {
  let cs = await say(ADMIN, "🛠 Admin panel");
  const btns = inlineOf(cs).map((b) => b.split("|")[0]);
  for (const b of ["📈 Statistika", "📊 Buyurtmalar", "🔍 Buyurtma topish", "📣 Hammaga xabar", "💰 Narxlar", "💳 To'lov", "🤖 AI sozlamalari", "📞 Aloqa", "🎁 Bepul users", "👥 Adminlar"])
    assert.ok(btns.includes(b), b);
  cs = await press(ADMIN, "adm:stats");
  assert.match(texts(cs)[0], /Statistika[\s\S]*Bugun[\s\S]*Jami/);
  await press(ADMIN, "adm:price:page");
  cs = await say(ADMIN, "1000 3000");
  assert.match(texts(cs)[0], /Mustaqil ish: bazaviy 1 000 \+ 3 000/);
  assert.match(texts(cs)[0], /Taqdimot: bazaviy 0 \+ 5 000/);  // taqdimot narxi o'zgarmadi
  await press(ADMIN, "adm:support:set");
  await say(ADMIN, "@slide_help");
  cs = await say(USER, "📞 Admin bilan aloqa");
  assert.ok(inlineOf(cs).includes("✍️ Adminga yozish|https://t.me/slide_help"));
});

test("admin: buyurtma topish va kartasidagi amallar", async () => {
  const id = db.createOrder({ user_tg_id: USER, topic: "Chek kutilmoqda", amount: 50000, currency: "so'm", status: "awaiting_approval", slides: 10 });
  await press(ADMIN, "adm:find");
  let cs = await say(ADMIN, "#"+id);
  assert.match(texts(cs)[0], new RegExp("Buyurtma #"+id));
  assert.ok(inlineOf(cs).includes("✅ Tasdiqlash|approve:"+id));
  cs = await press(ADMIN, "adm:ol:pending:0");
  assert.ok(inlineOf(cs).some((b) => b.startsWith("#"+id+"|adm:o:"+id)));
  cs = await press(USER, "adm:stats");                    // oddiy foydalanuvchiga yopiq
  assert.ok(!texts(cs).length);
});

test("hammaga xabar faqat tasdiqdan keyin yuboriladi", async () => {
  await press(ADMIN, "adm:bc");
  let cs = await say(ADMIN, "Yangilik: botda yangi menyu");
  assert.ok(!cs.some((c) => c.method === "sendMessage" && c.payload.chat_id === USER));
  assert.ok(inlineOf(cs).some((b) => b.endsWith("|adm:bc:go")));
  cs = await press(USER, "adm:bc:go");                   // oddiy foydalanuvchi bosa olmaydi
  assert.ok(!cs.some((c) => c.method === "sendMessage" && c.payload.chat_id === USER));
  calls.length = 0;
  await press(ADMIN, "adm:bc:go");
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(calls.some((c) => c.method === "sendMessage" && c.payload.chat_id === USER && /Yangilik/.test(c.payload.text)));
  assert.ok(calls.some((c) => c.method === "sendMessage" && c.payload.chat_id === ADMIN && /Xabar yuborildi/.test(c.payload.text)));
});

test("ism-guruh: admindan so'ralmaydi, bepul foydalanuvchidan so'raladi", async () => {
  await say(ADMIN, "🎨 Taqdimot");
  await say(ADMIN, "Sinov mavzusi");
  await press(ADMIN, "slides:10");
  let cs = await press(ADMIN, "lang:uz");
  assert.ok(!texts(cs).some((t) => /Ismingizni kiriting/.test(t)));
  assert.ok(texts(cs).some((t) => /Kontent bormi/.test(t)));
  cs = await say(ADMIN, "⬅️ Orqaga");                 // kontentdan → tilga
  assert.ok(texts(cs).some((t) => /tilini tanlang/.test(t)));
  await say(ADMIN, "❌ Bekor qilish");

  db.addFreeUser(301, "", ADMIN);
  await say(301, "🎨 Taqdimot");
  await say(301, "Bepul mavzu");
  await press(301, "slides:10");
  cs = await press(301, "lang:uz");
  assert.ok(texts(cs).some((t) => /Ismingizni kiriting/.test(t)));
  await say(301, "❌ Bekor qilish");
});
