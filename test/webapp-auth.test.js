// Mini App initData imzosi: to'g'ri, buzilgan, eskirgan, boshqa token.
const test = require("node:test");
const assert = require("node:assert/strict");
const { validateInitData, signInitData } = require("../src/webapp/auth");

const TOKEN = "123456:ABC-test";
const now = Date.now();
const fields = (over = {}) => ({
  auth_date: String(Math.floor(now / 1000) - 60),
  query_id: "AAE1",
  user: { id: 42, first_name: "Ali", username: "ali" },
  ...over,
});

test("to'g'ri imzo: foydalanuvchi qaytadi", () => {
  const r = validateInitData(signInitData(fields({ start_param: "order_7" }), TOKEN), TOKEN, { now });
  assert.equal(r.user.id, 42);
  assert.equal(r.user.username, "ali");
  assert.equal(r.startParam, "order_7");
});

test("Telegram hujjatidagi tartib: maydonlar alifbo bo'yicha, hash chiqarib tashlanadi", () => {
  // maydonlar tartibi aralash bo'lsa ham bir xil natija
  const a = signInitData({ user: fields().user, auth_date: fields().auth_date }, TOKEN);
  const b = signInitData({ auth_date: fields().auth_date, user: fields().user }, TOKEN);
  assert.equal(new URLSearchParams(a).get("hash"), new URLSearchParams(b).get("hash"));
});

test("buzilgan ma'lumot (boshqa user.id) rad etiladi", () => {
  const s = signInitData(fields(), TOKEN);
  const p = new URLSearchParams(s);
  p.set("user", JSON.stringify({ id: 1, first_name: "Admin" }));
  assert.throws(() => validateInitData(p.toString(), TOKEN, { now }), { code: "bad_hash" });
});

test("boshqa bot tokeni bilan imzolangan rad etiladi", () => {
  assert.throws(() => validateInitData(signInitData(fields(), "999:other"), TOKEN, { now }), { code: "bad_hash" });
});

test("24 soatdan eski initData rad etiladi", () => {
  const old = signInitData(fields({ auth_date: String(Math.floor(now / 1000) - 25 * 3600) }), TOKEN);
  assert.throws(() => validateInitData(old, TOKEN, { now }), { code: "expired" });
});

test("bo'sh, hashsiz yoki foydalanuvchisiz satr rad etiladi", () => {
  assert.throws(() => validateInitData("", TOKEN), { code: "missing" });
  assert.throws(() => validateInitData("auth_date=1&user=%7B%7D", TOKEN), { code: "bad_hash" });
  const noUser = signInitData({ auth_date: String(Math.floor(now / 1000)) }, TOKEN);
  assert.throws(() => validateInitData(noUser, TOKEN, { now }), { code: "no_user" });
});
