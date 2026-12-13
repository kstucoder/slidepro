import React from "react";
import { Icon } from "./icons.jsx";
import { fmt, dateText } from "./format.js";
import { loadAvatar } from "./api.js";

// Holat belgisi rangi
export function tone(status) {
  if (status === "done") return "ok";
  if (status === "paid" || status === "generating") return "live";
  if (status === "failed" || status === "rejected") return "bad";
  if (status === "cancelled" || status === "draft") return "muted";
  return "wait";
}

export const workIcon = (workType) => (workType === "mustaqil"
  ? { name: "doc", cls: "green", unit: "sahifa", title: "Mustaqil ish" }
  : { name: "slides", cls: "blue", unit: "slayd", title: "Taqdimot" });

export function Pill({ order }) {
  const live = order.progress && (order.status === "paid" || order.status === "generating");
  return <span className={"pill " + tone(order.status)}>{live ? order.progress.percent + "%" : order.statusLabel}</span>;
}

export function orderMeta(o) {
  const w = workIcon(o.workType);
  return ["#" + o.id, o.count ? o.count + " " + w.unit : "", o.amount ? fmt(o.amount) + " " + o.currency : "", o.createdAt ? dateText(o.createdAt) : ""]
    .filter(Boolean).join(" · ");
}

export function OrderRow({ o, onOpen }) {
  const w = workIcon(o.workType);
  return (
    <button className="order-row tap" onClick={() => onOpen(o.id)}>
      <span className={"ic " + w.cls}><Icon name={w.name} /></span>
      <span className="order-main">
        <span className="order-name">{o.topic || w.title}</span>
        <span className="order-meta">{orderMeta(o)}</span>
      </span>
      <Pill order={o} />
    </button>
  );
}

export function Bar({ pct, thin }) {
  return <div className={"bar" + (thin ? " thin" : "")}><div style={{ width: Math.max(3, Math.min(100, pct || 0)) + "%" }} /></div>;
}

export function Loading() {
  return <div className="center"><div className="spinner" /></div>;
}

export function SectionHead({ title, tag, action }) {
  return (
    <div className="section-head">
      <span className="label">{title}</span>
      {tag === "req" && <span className="tag req">Majburiy</span>}
      {tag === "opt" && <span className="tag opt">Ixtiyoriy</span>}
      {action}
    </div>
  );
}

// Profil rasmi: Telegram akkauntidagi rasm, bo'lmasa bosh harflar.
export function Avatar({ user, size = 44, onClick }) {
  const [src, setSrc] = React.useState("");
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => {
    let alive = true;
    loadAvatar().then((url) => { if (alive) setSrc(url || (user && user.photoUrl) || ""); });
    return () => { alive = false; };
  }, [user && user.photoUrl]);
  const initials = ((user && user.firstName) || "S").slice(0, 1).toUpperCase()
    + ((user && user.lastName) || "").slice(0, 1).toUpperCase();
  const style = { width: size, height: size, borderRadius: size / 2, fontSize: Math.round(size * 0.36) };
  const inner = src && !broken
    ? <img src={src} alt="" onError={() => setBroken(true)} />
    : initials;
  return onClick
    ? <button className="avatar tap" style={style} onClick={onClick} aria-label="Profil">{inner}</button>
    : <span className="avatar" style={style}>{inner}</span>;
}
