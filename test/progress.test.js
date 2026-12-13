// Jarayon ko'rsatkichi: bitta xabar, foiz faqat oshadi, mustaqil ish va taqdimot uchun.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startProgress, renderProgressMessage } = require("../src/payments/progress");

function mockApi() {
  const sent = [], edited = [];
  return { sent, edited,
    async sendMessage(chatId, text) { sent.push({ chatId, text }); return { message_id: 91 }; },
    async editMessageText(chatId, messageId, text) { edited.push({ chatId, messageId, text }); return true; } };
}
const pct = (t) => Number((t.match(/(\d+)%/) || [])[1]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("taqdimot va mustaqil ish uchun so'zlar to'g'ri", () => {
  assert.match(renderProgressMessage({ workType: "taqdimot", percent: 0, state: "running" }), /Taqdimotingiz tayyorlanmoqda/);
  assert.match(renderProgressMessage({ workType: "mustaqil", percent: 0, state: "running", paid: true }), /To'lov tasdiqlandi[\s\S]*Mustaqil ishingiz tayyorlanmoqda/);
  assert.doesNotMatch(renderProgressMessage({ workType: "taqdimot", percent: 0, state: "running" }), /To'lov tasdiqlandi/);
});

test("bitta xabar tahrirlanadi, foiz monoton oshadi va 100% bilan tugaydi", async () => {
  const api = mockApi();
  const p = await startProgress(api, { work_type: "taqdimot", user_tg_id: 7 }, { minIntervalMs: 20 });
  await p.update(20, "Slaydlar yozilmoqda (0/7)...");
  await sleep(30);
  await p.update(60, "Slaydlar yozilmoqda (4/7)...");
  await p.update(10, "eski bosqich");                  // orqaga ketmaydi
  await sleep(30);
  await p.complete();
  assert.equal(api.sent.length, 1);
  assert.ok(api.edited.every((e) => e.chatId === 7 && e.messageId === 91));
  const all = [api.sent[0].text, ...api.edited.map((e) => e.text)].map(pct);
  assert.ok(all.every((v, i) => i === 0 || v >= all[i - 1]), all.join(","));
  assert.equal(all.at(-1), 100);
  assert.match(api.edited.at(-1).text, /Taqdimotingiz tayyor va yuborildi/);
});

test("tez yangilanishlar siqiladi: tahrirlar soni chegaralanadi", async () => {
  const api = mockApi();
  const p = await startProgress(api, { work_type: "mustaqil", user_tg_id: 8 }, { minIntervalMs: 200 });
  for (let i = 1; i <= 20; i++) await p.update(20 + i * 2, "Boblar yozilmoqda (" + i + "/20)...");
  await sleep(250);
  assert.ok(api.edited.length <= 2, "tahrirlar: " + api.edited.length);
  assert.match(api.edited.at(-1).text, /60%[\s\S]*20\/20/);
  p.stop();
});

test("xato 100% ko'rsatmaydi, xabar yuborilmasa jim ishlaydi", async () => {
  const api = mockApi();
  const p = await startProgress(api, { work_type: "mustaqil", user_tg_id: 9 }, { minIntervalMs: 0 });
  await p.update(54, "Boblar yozilmoqda");
  assert.equal(await p.fail(), true);
  assert.match(api.edited.at(-1).text, /xatolik[\s\S]*54%/);
  assert.doesNotMatch(api.edited.at(-1).text, /100%/);

  const dead = await startProgress({ sendMessage: async () => { throw new Error("blok"); } }, { work_type: "taqdimot", user_tg_id: 1 });
  await dead.update(50, "x");
  assert.equal(await dead.fail(), false);
});
