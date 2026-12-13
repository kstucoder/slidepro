// Telegram WebApp obyekti bilan ishlash (brauzerda ochilsa — xavfsiz zaxira)
export const tg = typeof window !== "undefined" && window.Telegram ? window.Telegram.WebApp : null;

export const initData = () => (tg && tg.initData) || "";

export function haptic(kind = "light") {
  try { tg && tg.HapticFeedback && tg.HapticFeedback.impactOccurred(kind); } catch (_) {}
}
export function notify(type = "success") {
  try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred(type); } catch (_) {}
}

export function openTelegram(url) {
  if (tg && tg.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, "_blank");
}

// Telegram'ning "Orqaga" tugmasi: onBack berilsa ko'rinadi
export function setBackButton(onBack) {
  if (!tg || !tg.BackButton) return () => {};
  if (!onBack) { tg.BackButton.hide(); return () => {}; }
  tg.BackButton.onClick(onBack);
  tg.BackButton.show();
  return () => { tg.BackButton.offClick(onBack); tg.BackButton.hide(); };
}

export function showAlert(text) {
  if (tg && tg.showAlert) {
    try { tg.showAlert(text); return; } catch (_) {}
  }
  window.alert(text);
}
