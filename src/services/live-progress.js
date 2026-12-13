// src/services/live-progress.js
// Tayyorlanayotgan buyurtmalarning jarayoni (foiz va bosqich) xotirada.
// Mini App buyurtma sahifasi shu yerdan o'qiydi; bot xabari progress.js da alohida.
const live = new Map();
const TTL_MS = 2 * 60 * 60 * 1000;

function set(orderId, percent, phase) {
  const prev = live.get(Number(orderId));
  const p = Math.max(prev ? prev.percent : 0, Math.min(99, Math.floor(Number(percent) || 0)));
  live.set(Number(orderId), { percent: p, phase: phase ? String(phase) : (prev ? prev.phase : ""), at: Date.now() });
  if (live.size > 500) prune();
}
function get(orderId) {
  const v = live.get(Number(orderId));
  if (!v) return null;
  if (Date.now() - v.at > TTL_MS) { live.delete(Number(orderId)); return null; }
  return { percent: v.percent, phase: v.phase };
}
function clear(orderId) { live.delete(Number(orderId)); }
function prune(now = Date.now()) { for (const [k, v] of live) if (now - v.at > TTL_MS) live.delete(k); }

module.exports = { set, get, clear };
