// fulfill.js: bazaga tegmasdan, AI va Telegram'ni soxta modullar bilan almashtirib sinash.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const { stub } = require("./helpers/sqlite-shim");

const orders = new Map();
const cache = new Map();
const calls = { mustaqil: [], sent: [], messages: [] };
let failNext = false;

// grammy o'rnatilmagan bo'lishi mumkin: kerakli qismini soxtalaymiz
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === "grammy") return "grammy-stub";
  return origResolve.call(this, request, ...rest);
};
require.cache["grammy-stub"] = { id: "grammy-stub", filename: "grammy-stub", loaded: true, exports: { InputFile: class { constructor(p) { this.p = p; } } } };

stub("config.js", { config: { adminIds: [99], deliveryChannelId: "" } });
stub("db.js", {
  getOrder: (id) => (orders.has(id) ? { ...orders.get(id) } : undefined),
  updateOrder: (id, f) => orders.set(id, { ...orders.get(id), ...f }),
  claimOrderForGeneration: (id) => {
    const o = orders.get(id);
    if (!o || o.status !== "paid") return false;
    orders.set(id, { ...o, status: "generating", attempts: (o.attempts || 0) + 1 });
    return true;
  },
  getSetting: (k, d) => d,
  getCache: (k) => cache.get(k),
  setCache: (k, fileId) => cache.set(k, { file_id: fileId }),
  listAdmins: () => [],
});
stub("generator/build.js", { generatePresentation: async () => ({ slideCount: 10 }) });
stub("mustaqil/generate.js", {
  generateMustaqilIsh: async (args) => {
    calls.mustaqil.push(args);
    if (failNext) { failNext = false; throw new Error("AI javob bermadi"); }
    return {};
  },
});
const fulfill = require("../src/payments/fulfill");
Module._resolveFilename = origResolve;

let fileSeq = 0;
fulfill.init({ api: {
  sendDocument: async (chat, file, opts) => { calls.sent.push({ chat, file, opts }); return { document: { file_id: typeof file === "string" ? file : "F" + (++fileSeq) }, message_id: 1 }; },
  sendMessage: async (chat, text, opts) => { calls.messages.push({ chat, text, opts }); },
} });

let nextId = 1;
function addOrder(o) { const id = nextId++; orders.set(id, { id, user_tg_id: 500 + id, status: "paid", work_type: "mustaqil", topic: "Quyosh panellari", pages: 12, ...o }); return id; }

test("mustaqil ish tanlangan tilda yoziladi va xabarlar mustaqil ish haqida", async () => {
  const id = addOrder({ language: "rus", student_name: "Ivanov I." });
  await fulfill.fulfillOrder(id);
  assert.equal(calls.mustaqil.at(-1).language, "rus");
  assert.equal(orders.get(id).status, "done");
  const msg = calls.messages.find((m) => m.chat === orders.get(id).user_tg_id);
  assert.match(msg.text, /Mustaqil ishingiz tayyorlanmoqda/);
  assert.doesNotMatch(msg.text, /Taqdimot/);
});

test("ikki marta chaqirilsa ham bir marta tayyorlanadi", async () => {
  const id = addOrder({ student_name: "A" });
  const before = calls.mustaqil.length;
  await Promise.all([fulfill.fulfillOrder(id), fulfill.fulfillOrder(id)]);
  assert.equal(calls.mustaqil.length - before, 1);
});

test("boshqa talabaga keshdan birovning fayli ketmaydi, o'sha talabaga esa ketadi", async () => {
  const a = addOrder({ topic: "Kesh mavzusi", student_name: "Aliyev", student_group: "G1", language: "o'zbek" });
  await fulfill.fulfillOrder(a);
  const fileA = orders.get(a).file_id;

  const before = calls.mustaqil.length;
  const b = addOrder({ topic: "Kesh mavzusi", student_name: "Karimov", student_group: "G1", language: "o'zbek" });
  await fulfill.fulfillOrder(b);
  assert.equal(calls.mustaqil.length - before, 1, "boshqa talaba uchun yangidan yoziladi");
  assert.notEqual(orders.get(b).file_id, fileA);

  const c = addOrder({ topic: "Kesh mavzusi", student_name: "Aliyev", student_group: "G1", language: "o'zbek" });
  await fulfill.fulfillOrder(c);
  assert.equal(calls.mustaqil.length - before, 1, "o'sha talaba qayta so'rasa keshdan");
  assert.equal(orders.get(c).file_id, fileA);
});

test("xato bo'lsa buyurtma failed bo'ladi va adminga qayta urinish tugmasi boradi", async () => {
  failNext = true;
  const id = addOrder({ student_name: "Xato" });
  await fulfill.fulfillOrder(id);
  assert.equal(orders.get(id).status, "failed");
  const adm = calls.messages.find((m) => m.chat === 99 && m.text.includes("#" + id));
  assert.deepEqual(adm.opts.reply_markup.inline_keyboard[0][0], { text: "🔁 Qayta urinish", callback_data: "retry:" + id });
  const user = calls.messages.find((m) => m.chat === orders.get(id).user_tg_id && m.text.startsWith("⚠️"));
  assert.match(user.text, /Mustaqil ish tayyorlashda xatolik/);
});

test("to'lanmagan buyurtma tayyorlanmaydi", async () => {
  const id = addOrder({ status: "awaiting_payment" });
  const before = calls.mustaqil.length;
  await fulfill.fulfillOrder(id);
  assert.equal(calls.mustaqil.length, before);
  assert.equal(orders.get(id).status, "awaiting_payment");
});
