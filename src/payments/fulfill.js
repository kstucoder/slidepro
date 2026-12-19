// src/payments/fulfill.js
// To'lov tasdiqlangach: taqdimotni yaratib (yoki keshdan olib), foydalanuvchiga yuborish.
// + Tayyor faylni kanalga joylash. + Bir xil taqdimot qayta so'ralsa keshdan beradi.

const fs = require("fs");
const path = require("path");
const { InputFile } = require("grammy");
const { getOrder, updateOrder, getSetting, getCache, setCache, claimOrderForGeneration } = require("../db");
const { cacheKey } = require("./cache-key");
const { generatePresentation } = require("../generator/build");
const { generateMustaqilIsh } = require("../mustaqil/generate");
const { config } = require("../config");
const { startProgress } = require("./progress");
const liveProgress = require("../services/live-progress");

let _bot = null;
function init(bot) { _bot = bot; }

function slug(s) {
  return (s || "taqdimot").toLowerCase().replace(/[^a-z0-9\u0400-\u04FF]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "taqdimot";
}

// Ish turiga mos so'zlar (mustaqil ish uchun "taqdimot" deb yozilmasin)
function workGenitive(order) {
  return order.work_type === "mustaqil" ? "Mustaqil ish" : "Taqdimot";
}

async function fulfillOrder(orderId) {
  // Faqat to'langan ('paid') buyurtma tayyorlanadi; bir vaqtda ikki marta chaqirilsa
  // ham ikkinchisi shu yerda to'xtaydi.
  if (!claimOrderForGeneration(orderId)) return;
  const order = getOrder(orderId);
  if (!order) return;
  const key = cacheKey(order);

  // 1) KESH TEKSHIRUVI — bir xil ish avval yaratilganmi?
  try {
    const cached = getCache(key);
    if (cached && cached.file_id) {
      const isMustaqilC = order.work_type === "mustaqil";
      const capC = isMustaqilC
        ? `📄 Mustaqil ishingiz tayyor!\n\n📌 Mavzu: ${order.topic}\n📋 Sahifalar: ${order.pages || "?"} ta\n\n(Tezkor yetkazildi)`
        : `🎉 Taqdimotingiz tayyor!\n\n📌 Mavzu: ${order.topic}\n📄 Slaydlar: ${order.slides || "?"} ta\n\n(Tezkor yetkazildi)`;
      await _bot.api.sendDocument(order.user_tg_id, cached.file_id, { caption: capC });
      updateOrder(orderId, { status: "done", file_id: cached.file_id });
      console.log(`[fulfill] #${orderId} KESHDAN yetkazildi (key=${key})`);
      return;
    }
  } catch (e) {
    console.error(`[fulfill] kesh tekshiruvida xato:`, e.message);
  }

  // 2) YANGI GENERATSIYA
  // Jarayon ko'rsatkichi: bitta xabar, foiz va bosqich bilan yangilanadi
  const paid = !!order.payment_method && order.payment_method !== "free";
  const progress = await startProgress(_bot.api, order, { paid });
  liveProgress.set(orderId, 0, "Ish boshlanmoqda...");
  const onProgress = (pct, phase) => { liveProgress.set(orderId, pct, phase); return progress.update(pct, phase); };

  const outDir = path.join(__dirname, "..", "..", "output");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  const isMustaqil = order.work_type === "mustaqil";
  const ext = isMustaqil ? ".docx" : ".pptx";
  const outFile = path.join(outDir, "order_" + orderId + "_" + slug(order.topic) + ext);
  const mustaqilProv = getSetting("mustaqil_llm_provider", "");
  const llmProvider = (isMustaqil && mustaqilProv) ? mustaqilProv : getSetting("llm_provider", "anthropic");
  const llmCfg = { provider: llmProvider, anthropicKey: config.anthropicApiKey, anthropicModel: config.model, openaiKey: config.openaiApiKey, openaiModel: config.openaiModel };

  // Titul ma'lumotlari — buyurtma paytidagi nusxa
  const titleInfo = { university: order.university || "", faculty: order.faculty || "",
    department: order.department || "", teacher: order.teacher || "", city: order.city || "" };
  // Admin va bepul foydalanuvchi buyurtmasi: titul sahifasi/slaydi yaratilmaydi
  const noTitle = !!order.no_title;

  try {
    let res;
    if (isMustaqil) {
      res = await generateMustaqilIsh({ topic: order.topic, pages: order.pages || 15,
        language: order.language || "o'zbek", studentName: order.student_name || "", studentGroup: order.student_group || "",
        org: titleInfo.university, supervisor: titleInfo.teacher, titleInfo, noTitle,
        sourceContent: order.content_text || "", llm: llmCfg, outFile, onProgress });
      res.slideCount = order.pages || 15;
    } else {
      res = await generatePresentation({ topic: order.topic, slides: order.slides,
        sourceContent: order.content_text || "", language: order.language || "o'zbek",
        studentName: order.student_name || "", studentGroup: order.student_group || "", titleInfo, noTitle,
        llm: llmCfg, outFile, onProgress });
    }
    await onProgress(95, "Fayl yuborilmoqda...");

    const caption = isMustaqil
      ? "📄 Mustaqil ishingiz tayyor!\n\n📌 Mavzu: " + order.topic + "\n📋 Sahifalar: " + (order.pages||15) + " ta"
      : "🎉 Taqdimot tayyor!\n\n📌 Mavzu: " + order.topic + "\n📄 Slaydlar: " + res.slideCount + " ta";

    // 3) KANALGA YUBORISH (kesh uchun file_id olamiz)
    let fileId = null, channelMsgId = null;
    if (config.deliveryChannelId) {
      try {
        const channelCap = isMustaqil
          ? `🆕 #${orderId} | 📝 Mustaqil ish | ${order.topic} | ${order.pages || "?"} bet`
          : `🆕 #${orderId} | 🎨 Taqdimot | ${order.topic} | ${res.slideCount} slayd`;
        const sent = await _bot.api.sendDocument(config.deliveryChannelId, new InputFile(outFile), {
          caption: channelCap,
        });
        fileId = sent.document && sent.document.file_id;
        channelMsgId = sent.message_id;
        console.log(`[fulfill] #${orderId} kanalga yuborildi (msg=${channelMsgId})`);
      } catch (e) {
        console.error(`[fulfill] kanalga yuborishda xato:`, e.message);
      }
    }

    // 4) FOYDALANUVCHIGA YUBORISH
    let userSent;
    if (fileId) {
      userSent = await _bot.api.sendDocument(order.user_tg_id, fileId, { caption: `${caption}\n\nBuyurtmangiz uchun rahmat!` });
    } else {
      userSent = await _bot.api.sendDocument(order.user_tg_id, new InputFile(outFile), { caption: `${caption}\n\nBuyurtmangiz uchun rahmat!` });
      fileId = userSent.document && userSent.document.file_id;
    }

    // 5) KESHGA SAQLASH
    if (fileId) {
      try { setCache(key, fileId, order.topic, order.slides, channelMsgId); }
      catch (e) { console.error("[fulfill] kesh saqlashda xato:", e.message); }
    }

    updateOrder(orderId, { status: "done", file_path: outFile, file_id: fileId || null });
    liveProgress.clear(orderId);
    await progress.complete();
    console.log(`[fulfill] #${orderId} muvaffaqiyatli yetkazildi (provider=${res.usedProvider || llmProvider})`);
  } catch (e) {
    updateOrder(orderId, { status: "failed" });
    liveProgress.clear(orderId);
    console.error(`[fulfill] #${orderId} GENERATSIYA XATOSI:`, e.message);
    const shown = await progress.fail().catch(() => false);
    if (!shown) {
      try {
        await _bot.api.sendMessage(order.user_tg_id, `⚠️ ${workGenitive(order)} tayyorlashda xatolik yuz berdi. Administrator tekshirib, qayta yuboradi.`);
      } catch (_) {}
    }
    notifyAdmins(`❌ Buyurtma #${orderId} generatsiyada xato: ${e.message}`, orderId);
  }
}

// retryOrderId berilsa, xabar ostida admin uchun "Qayta urinish" tugmasi chiqadi
function notifyAdmins(text, retryOrderId) {
  let ids = [...config.adminIds];
  try { const { listAdmins } = require("../db"); ids = ids.concat(listAdmins().map((a) => a.tg_id)); } catch (_) {}
  ids = [...new Set(ids)];
  const opts = retryOrderId
    ? { reply_markup: { inline_keyboard: [[{ text: "🔁 Qayta urinish", callback_data: "retry:" + retryOrderId }]] } }
    : undefined;
  for (const id of ids) { _bot.api.sendMessage(id, text, opts).catch(() => {}); }
}

module.exports = { init, fulfillOrder, notifyAdmins, cacheKey };
