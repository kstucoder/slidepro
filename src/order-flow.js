// src/order-flow.js
// Buyurtma jarayonidagi qoidalar.

// Oddiy foydalanuvchidan boshqalar (adminlar va bepul foydalanuvchilar) buyurtma qilgan
// hujjatda titul sahifasi (taqdimotda titul slaydi) yaratilmaydi. Shuning uchun ulardan
// ism, guruh va titul ma'lumotlari ham so'ralmaydi.
// privileged: access.isFree(id) — adminlar va «🎁 Bepul users» ro'yxatidagilar.
function isPrivileged({ isAdmin = false, isFree = false } = {}) {
  return !!(isAdmin || isFree);
}

// Titul sahifasi yaratiladimi
function hasTitlePage(opts = {}) {
  return !isPrivileged(opts);
}

// Ism, guruh va titul ma'lumotlari so'raladimi (titul bo'lsagina kerak)
function requiresStudentDetails(opts = {}) {
  return hasTitlePage(opts);
}

module.exports = { requiresStudentDetails, hasTitlePage, isPrivileged };
