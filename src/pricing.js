// src/pricing.js
const { getSetting } = require("./db");

function calcPrice(slides) {
  const base = parseInt(getSetting("base_price", "0"), 10) || 0;
  const perSlide = parseInt(getSetting("price_per_slide", "5000"), 10) || 0;
  return base + perSlide * slides;
}

// Mustaqil ish uchun sahifaga asoslangan narx
// Agar alohida sozlanmagan bo'lsa, slayd narxi bilan bir xil (per unit)
function calcMustaqilPrice(pages) {
  // Alohida bazaviy narx sozlanmagan bo'lsa, taqdimotnikidan olinadi
  const base = parseInt(getSetting("mustaqil_base_price", getSetting("base_price", "0")), 10) || 0;
  const perPage = parseInt(getSetting("mustaqil_price_per_page", getSetting("price_per_slide", "5000")), 10) || 0;
  return base + perPage * pages;
}

// Narxlar sahifasi va admin panel uchun hozirgi sozlamalar
function priceSettings() {
  const n = (k, d) => parseInt(getSetting(k, d), 10) || 0;
  const slideBase = n("base_price", "0");
  const perSlide = n("price_per_slide", "5000");
  return {
    slideBase, perSlide,
    pageBase: n("mustaqil_base_price", String(slideBase)),
    perPage: n("mustaqil_price_per_page", String(perSlide)),
  };
}

function currency() {
  return getSetting("currency", "so'm");
}

function formatAmount(amount) {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

module.exports = { calcPrice, calcMustaqilPrice, priceSettings, currency, formatAmount };
