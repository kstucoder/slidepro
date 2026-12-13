const test = require("node:test");
const assert = require("node:assert/strict");
const { planRecovery, recoverStuckOrders } = require("../src/payments/order-recovery");

test("qotib qolgan buyurtmalar qayta navbatga, ko'p urinilganlari xatoga", () => {
  const { retry, fail } = planRecovery([
    { id: 3, status: "generating", attempts: 1 },
    { id: 1, status: "paid", attempts: 0 },
    { id: 2, status: "generating", attempts: 2 },
    { id: 4, status: "done", attempts: 1 },
    { id: 5, status: "awaiting_payment" },
  ]);
  assert.deepEqual(retry.map((o) => o.id), [1, 3]);
  assert.deepEqual(fail.map((o) => o.id), [2]);
});

test("recoverStuckOrders holatni yangilaydi va buyurtmalarni ketma-ket tayyorlaydi", async () => {
  const orders = new Map([
    [1, { id: 1, status: "generating", attempts: 1 }],
    [2, { id: 2, status: "generating", attempts: 2 }],
    [3, { id: 3, status: "paid", attempts: 0 }],
  ]);
  const events = [];
  let running = 0, maxRunning = 0;
  const r = await recoverStuckOrders({
    listOrdersByStatuses: (st) => [...orders.values()].filter((o) => st.includes(o.status)),
    updateOrder: (id, f) => { orders.set(id, { ...orders.get(id), ...f }); events.push(`upd ${id} ${f.status}`); },
    fulfillOrder: async (id) => {
      running++; maxRunning = Math.max(maxRunning, running);
      assert.equal(orders.get(id).status, "paid");
      await new Promise((res) => setTimeout(res, 5));
      running--; events.push(`ful ${id}`);
    },
    notifyAdmins: (t, retryId) => events.push(`adm ${retryId || "-"}`),
  });
  assert.deepEqual(r, { retried: [1, 3], failed: [2] });
  assert.equal(orders.get(2).status, "failed");
  assert.equal(maxRunning, 1);
  assert.ok(events.includes("adm 2"), "xato bergan buyurtma uchun admin qayta urinish tugmasini oladi");
  assert.deepEqual(events.filter((e) => e.startsWith("ful")), ["ful 1", "ful 3"]);
});

test("bitta buyurtma xatosi qolganlarini to'xtatmaydi", async () => {
  const done = [];
  await recoverStuckOrders({
    listOrdersByStatuses: () => [{ id: 1, status: "paid", attempts: 0 }, { id: 2, status: "paid", attempts: 0 }],
    updateOrder: () => {},
    fulfillOrder: async (id) => { if (id === 1) throw new Error("x"); done.push(id); },
    notifyAdmins: () => {},
  });
  assert.deepEqual(done, [2]);
});
