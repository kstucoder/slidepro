// /start dagi "📱 Ilovani ochish" tugmasi: sinov davrida faqat adminlarga.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { loadDb, stub } = require("./helpers/sqlite-shim");

loadDb();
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
      if (method === "sendMessage") return { ok: true, result: { message_id: calls.length, date: 0, chat: { id: payload.chat_id, type: "private" } } };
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
  publicUrl: "https://slide.example.app/", webappPublic: false,
  defaults: { base_price: 0, price_per_slide: 5000, currency: "so'm", manual_enabled: "0", inpay_enabled: "0" },
  anthropicApiKey: "k", openaiApiKey: "", backupChatId: "", backupEveryHours: 24,
} });
stub("payments/fulfill.js", { init() {}, fulfillOrder: async () => {}, notifyAdmins() {} });
stub("payments/inpay.js", { isConfigured: () => false, MIN_AMOUNT: 1000, createPayment: async () => ({}), startPolling() {} });
stub("server.js", { startServer() {} });
stub("payments/order-recovery.js", { recoverStuckOrders: async () => ({ retried: [], failed: [] }) });
stub("backup.js", { startBackups() {} });
stub("content/extract.js", { extractText: async () => "", cleanText: (t) => t });

require(path.join(__dirname, "..", "src", "bot.js"));

let uid = 1;
async function start(id) {
  calls.length = 0;
  await botInstance.handleUpdate({ update_id: uid++, message: { message_id: uid, date: 0, chat: { id, type: "private" },
    from: { id, is_bot: false, first_name: "X" }, text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] } });
  return calls.slice();
}
const webAppButtons = (cs) => cs.flatMap((c) => ((c.payload.reply_markup || {}).inline_keyboard || []).flat()).filter((b) => b.web_app);

test("admin: /start da ilova tugmasi va shu chat uchun menyu tugmasi", async () => {
  const cs = await start(ADMIN);
  const btns = webAppButtons(cs);
  assert.equal(btns.length, 1);
  assert.equal(btns[0].web_app.url, "https://slide.example.app/app");
  const menu = cs.find((c) => c.method === "setChatMenuButton");
  assert.equal(menu.payload.chat_id, ADMIN);
  assert.equal(menu.payload.menu_button.web_app.url, "https://slide.example.app/app");
});

test("oddiy foydalanuvchi: sinov davrida ilova tugmasi ko'rinmaydi", async () => {
  const cs = await start(USER);
  assert.equal(webAppButtons(cs).length, 0);
  assert.ok(!cs.some((c) => c.method === "setChatMenuButton"));
  assert.ok(cs.some((c) => /Assalomu alaykum/.test(c.payload.text || "")));
});
