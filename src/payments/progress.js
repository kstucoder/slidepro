// src/payments/progress.js
// Buyurtma tayyorlanayotganda foydalanuvchiga BITTA xabarda jarayon foizini ko'rsatish.
// Xabar faqat foiz yoki bosqich o'zgarganda tahrirlanadi (Telegram cheklovlari uchun
// tahrirlar orasida kamida minIntervalMs vaqt o'tadi). Ko'rsatkich xatosi hech qachon
// generatsiyani to'xtatmaydi.

const DEFAULT_MIN_INTERVAL_MS = 1500;

function progressBar(percent) {
  const filled = Math.round(Math.max(0, Math.min(100, percent)) / 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

function nouns(workType) {
  return workType === "mustaqil"
    ? { icon: "📝", subject: "Mustaqil ishingiz", genitive: "Mustaqil ishni" }
    : { icon: "🎨", subject: "Taqdimotingiz", genitive: "Taqdimotni" };
}

// state: running | complete | failed
function renderProgressMessage({ workType, percent, phase, state, paid = false }) {
  const n = nouns(workType);
  const pct = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)));
  if (state === "complete") {
    return `✅ ${n.subject} tayyor va yuborildi!\n\n${progressBar(100)} 100%`;
  }
  if (state === "failed") {
    return `⚠️ ${n.genitive} tayyorlashda xatolik yuz berdi.\n\n` +
      `${progressBar(pct)} ${pct}%\nJarayon shu yerda to'xtadi. Administrator tekshirib, qayta yuboradi.`;
  }
  const head = (paid ? "✅ To'lov tasdiqlandi!\n" : "") + `${n.icon} ${n.subject} tayyorlanmoqda, biroz kuting...`;
  return `${head}\n\n${progressBar(pct)} ${pct}%\n⏳ ${phase || "Ish boshlanmoqda..."}`;
}

function noOpReporter() {
  return {
    active: false,
    update: async () => {},
    complete: async () => false,
    fail: async () => false,
    stop: () => {},
  };
}

async function startProgress(api, order, { minIntervalMs = DEFAULT_MIN_INTERVAL_MS, paid = false } = {}) {
  const workType = order.work_type === "mustaqil" ? "mustaqil" : "taqdimot";
  const chatId = order.user_tg_id;
  let percent = 0;
  let phase = "Ish boshlanmoqda...";
  let state = "running";

  let message;
  try {
    message = await api.sendMessage(chatId, renderProgressMessage({ workType, percent, phase, state, paid }));
  } catch (_) {
    return noOpReporter();
  }
  if (!message || !message.message_id) return noOpReporter();
  const messageId = message.message_id;

  let lastShown = renderProgressMessage({ workType, percent, phase, state, paid });
  let lastEditAt = Date.now();
  let timer = null;
  let inFlight = null;

  const render = async () => {
    if (inFlight) await inFlight;
    const text = renderProgressMessage({ workType, percent, phase, state, paid });
    if (text === lastShown) return true;
    lastShown = text;
    lastEditAt = Date.now();
    inFlight = Promise.resolve()
      .then(() => api.editMessageText(chatId, messageId, text))
      .then(() => true, () => false)
      .finally(() => { inFlight = null; });
    return inFlight;
  };

  const schedule = () => {
    if (timer) return;
    const wait = Math.max(0, minIntervalMs - (Date.now() - lastEditAt));
    if (wait === 0) { void render(); return; }
    timer = setTimeout(() => { timer = null; if (state === "running") void render(); }, wait);
    if (timer.unref) timer.unref();
  };

  const finish = async (nextState, reason) => {
    if (state !== "running") return false;
    state = nextState;
    if (reason) phase = String(reason);
    if (nextState === "complete") percent = 100;
    if (timer) { clearTimeout(timer); timer = null; }
    return render();
  };

  return {
    active: true,
    async update(nextPercent, nextPhase) {
      if (state !== "running") return;
      const value = Number(nextPercent);
      if (Number.isFinite(value)) percent = Math.max(percent, Math.min(99, Math.floor(value)));
      if (nextPhase) phase = String(nextPhase);
      schedule();
    },
    complete: () => finish("complete"),
    fail: (reason) => finish("failed", reason),
    stop() {
      if (state === "running") state = "stopped";
      if (timer) { clearTimeout(timer); timer = null; }
    },
  };
}

module.exports = { startProgress, renderProgressMessage, progressBar };
