// src/services/info.js
// Narxlar, aloqa va yordam ma'lumotlari: bot matnlari va Mini App ekranlari uchun umumiy manba.
const { config } = require("../config");
const db = require("../db");
const { priceSettings, currency } = require("../pricing");

// Aloqa: admin kiritgan username; bo'lmasa bosh adminning username'i
function supportUsername() {
  const set = db.getSetting("support_username", "");
  if (set) return set;
  for (const id of config.adminIds) {
    const u = db.getUser(id);
    if (u && u.username) return u.username;
  }
  return "";
}

function prices() {
  return { ...priceSettings(), currency: currency() };
}

function limits() {
  return { minSlides: config.minSlides, maxSlides: config.maxSlides, minPages: config.minPages, maxPages: config.maxPages };
}

// Ish qadamlari (Yordam ekrani va bot matni bir xil tartibda)
const HELP_STEPS = {
  taqdimot: ["Mavzu", "Slaydlar soni", "Til", "Ism va guruh", "Kontent", "To'lov", "Fayl"],
  mustaqil: ["Mavzu", "Sahifalar", "Til", "Ism va guruh", "Kontent", "To'lov", "Fayl"],
};

module.exports = { supportUsername, prices, limits, HELP_STEPS };
