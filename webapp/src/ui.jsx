import React from "react";
import { Icon } from "./icons.jsx";
import { fmt, dateText } from "./format.js";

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
