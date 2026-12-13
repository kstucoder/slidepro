// src/order-flow.js
// Buyurtma jarayonidagi qoidalar.

// Ism va guruh faqat adminlardan so'ralmaydi (ular odatda sinov uchun buyurtma qiladi).
// Bepul foydalanuvchilar ham talaba bo'lishi mumkin, shuning uchun ulardan so'raladi.
function requiresStudentDetails({ isAdmin = false } = {}) {
  return !isAdmin;
}

module.exports = { requiresStudentDetails };
