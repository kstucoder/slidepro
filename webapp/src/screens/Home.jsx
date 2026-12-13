import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { fmt } from "../format.js";
import { haptic } from "../tg.js";
import { Icon } from "../icons.jsx";
import { Bar, OrderRow, SectionHead } from "../ui.jsx";

const ACTIVE = ["paid", "generating", "awaiting_approval"];

export default function Home({ me, go, open, newOrder }) {
  const p = me.prices;
  const cur = p.currency;
  const name = me.user.firstName || "do'st";
  const initials = (me.user.firstName || "S").slice(0, 1).toUpperCase() + (me.user.lastName || "").slice(0, 1).toUpperCase();
  const [orders, setOrders] = useState(null);

  // So'nggi buyurtmalar; tayyorlanayotgan ish bo'lsa foizi o'zi yangilanadi
  useEffect(() => {
    let stop = false;
    const load = () => api.orders(0).then((r) => { if (!stop) setOrders(r.items); }).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { stop = true; clearInterval(t); };
  }, []);

  const start = (workType) => { haptic(); newOrder(workType); };
  const active = orders && orders.find((o) => ACTIVE.includes(o.status));
  const recent = orders ? orders.filter((o) => o !== active).slice(0, 3) : [];

  return (
    <div className="screen">
      <header className="top-row">
        <div>
          <p className="eyebrow">Assalomu alaykum, {name}</p>
          <h1 className="title">SlidePro</h1>
        </div>
        <button className="avatar tap" onClick={() => go("profile")} aria-label="Profil">{initials}</button>
      </header>

      {me.isFree && <span className="free-badge"><Icon name="gift" size={16} />Sizda bepul foydalanish huquqi bor</span>}

      <section className="section">
        <SectionHead title="Yangi buyurtma" />
        <div className="services">
          <button className="service tap" onClick={() => start("taqdimot")}>
            <span className="ic blue"><Icon name="slides" /></span>
            <span className="service-title">Taqdimot</span>
            <span className="service-sub">PowerPoint, {me.limits.minSlides}–{me.limits.maxSlides} slayd</span>
            <span className="service-price c-blue">{me.isFree ? "Bepul" : fmt(p.perSlide) + " " + cur + " / slayd"}</span>
          </button>
          <button className="service tap" onClick={() => start("mustaqil")}>
            <span className="ic green"><Icon name="doc" /></span>
            <span className="service-title">Mustaqil ish</span>
            <span className="service-sub">Word, GOST, {me.limits.minPages}–{me.limits.maxPages} sahifa</span>
            <span className="service-price c-green">{me.isFree ? "Bepul" : fmt(p.perPage) + " " + cur + " / sahifa"}</span>
          </button>
        </div>
      </section>

      {active && (
        <section className="section">
          <SectionHead title={active.status === "awaiting_approval" ? "Chek tekshirilmoqda" : "Hozir tayyorlanmoqda"} />
          <button className="card stack tap" style={{ textAlign: "left" }} onClick={() => open(active.id)}>
            <div className="live-top">
              <span className="order-meta">{active.workType === "mustaqil" ? "Mustaqil ish" : "Taqdimot"} · #{active.id}</span>
              {active.progress && <span className="live-pct">{active.progress.percent}%</span>}
            </div>
            <span className="live-topic">{active.topic}</span>
            {active.progress ? <Bar pct={active.progress.percent} /> : <Bar pct={6} />}
            <span className="live-phase">{active.progress && active.progress.phase ? active.progress.phase
              : active.status === "awaiting_approval" ? "Administrator to'lovni tekshiryapti" : "Ish boshlanmoqda"}</span>
          </button>
        </section>
      )}

      {recent.length > 0 && (
        <section className="section">
          <SectionHead title="So'nggi buyurtmalar" action={<button className="link" onClick={() => go("orders")}>Hammasi</button>} />
          <div className="card list">
            {recent.map((o) => <div className="list-row" key={o.id}><OrderRow o={o} onOpen={open} /></div>)}
          </div>
        </section>
      )}

      {orders && orders.length === 0 && (
        <div className="card notice">
          <span className="ic purple" style={{ width: 40, height: 40, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="sparkle" /></span>
          <span className="notice-text"><b>Birinchi buyurtmangizni bering</b>Mavzuni yozing, qolganini o'zim tayyorlayman. Tayyor fayl bot chatiga keladi.</span>
        </div>
      )}
    </div>
  );
}
