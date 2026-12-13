export const fmt = (n) => String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export function priceLine(base, per, cur, unit) {
  return (base ? fmt(base) + " " + cur + " + " : "") + fmt(per) + " " + cur + " / " + unit;
}

export function dateText(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, "0");
  return p(d.getDate()) + "." + p(d.getMonth() + 1) + "." + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

// Holat belgisi uchun rang guruhi
export function statusTone(s) {
  if (s === "done") return "ok";
  if (s === "failed" || s === "rejected") return "bad";
  if (s === "cancelled" || s === "draft") return "muted";
  return "wait";
}
