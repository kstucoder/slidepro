// src/payments/order-recovery.js
// Bot ishga tushganda yarim yo'lda qolgan buyurtmalarni topish.
//
// Deploy yoki restart tayyorlash vaqtida bo'lsa, to'langan buyurtma 'generating'
// (yoki tayyorlash boshlanmagan bo'lsa 'paid') holatida qolib ketadi va mijoz faylni
// hech qachon olmaydi. Bunday buyurtmalar qayta navbatga qo'yiladi; bir necha marta
// urinib ham chiqmasa, 'failed' qilinadi va admin qo'lda qayta ishga tushiradi.

const STUCK_STATUSES = ["paid", "generating"];
const MAX_ATTEMPTS = 2;

// Faqat qaror qiladi, bazaga tegmaydi: { retry: [buyurtma], fail: [buyurtma] }
function planRecovery(orders, { maxAttempts = MAX_ATTEMPTS } = {}) {
  const retry = [], fail = [];
  for (const o of orders || []) {
    if (!o || !STUCK_STATUSES.includes(o.status)) continue;
    if ((Number(o.attempts) || 0) >= maxAttempts) fail.push(o);
    else retry.push(o);
  }
  // eskisi birinchi
  retry.sort((a, b) => a.id - b.id);
  fail.sort((a, b) => a.id - b.id);
  return { retry, fail };
}

// Bazadagi holatni o'zgartirib, qayta tayyorlashni ketma-ket ishga tushiradi.
// deps: { listOrdersByStatuses, updateOrder, fulfillOrder, notifyAdmins }
async function recoverStuckOrders(deps, opts = {}) {
  const { listOrdersByStatuses, updateOrder, fulfillOrder, notifyAdmins } = deps;
  const { retry, fail } = planRecovery(listOrdersByStatuses(STUCK_STATUSES, 500), opts);

  for (const o of fail) {
    updateOrder(o.id, { status: "failed" });
    notifyAdmins(`⚠️ Buyurtma #${o.id} ${o.attempts} marta urinishda ham tayyor bo'lmadi (restart paytida to'xtagan).`, o.id);
  }
  for (const o of retry) updateOrder(o.id, { status: "paid" });
  if (retry.length) {
    notifyAdmins(`🔁 Restartdan keyin ${retry.length} ta buyurtma qayta tayyorlanmoqda: ${retry.map((o) => "#" + o.id).join(", ")}`);
  }
  // bir vaqtda bittadan: restart paytida AI va xotirani ortiqcha yuklamaslik uchun
  for (const o of retry) {
    try { await fulfillOrder(o.id); }
    catch (e) { console.error(`[recovery] #${o.id}:`, e.message); }
  }
  return { retried: retry.map((o) => o.id), failed: fail.map((o) => o.id) };
}

module.exports = { planRecovery, recoverStuckOrders, STUCK_STATUSES, MAX_ATTEMPTS };
