import React, { useEffect, useState } from "react";
import { fmt, priceLine } from "../format.js";
import { openTelegram, setBackButton } from "../tg.js";

export default function More({ me }) {
  const [view, setView] = useState(null); // null | prices | help | contact

  useEffect(() => setBackButton(view ? () => setView(null) : null), [view]);

  if (view === "prices") return <Prices me={me} />;
  if (view === "help") return <Help me={me} />;
  if (view === "contact") return <Contact me={me} />;

  return (
    <div className="screen">
      <h2>Yana</h2>
      <div className="list">
        <button className="row" onClick={() => setView("prices")}><span>💰 Narxlar</span><span className="chev">›</span></button>
        <button className="row" onClick={() => setView("help")}><span>ℹ️ Yordam</span><span className="chev">›</span></button>
        <button className="row" onClick={() => setView("contact")}><span>📞 Admin bilan aloqa</span><span className="chev">›</span></button>
      </div>
      <p className="hint center-text">Telegram ID: <b className="mono">{me.user.id}</b></p>
    </div>
  );
}

function Prices({ me }) {
  const p = me.prices;
  const cur = p.currency;
  const ex = { slides: 10, pages: 15 };
  return (
    <div className="screen">
      <h2>Narxlar</h2>
      <div className="price-card">
        <div className="price-head">🎨 Taqdimot <span className="hint">.pptx</span></div>
        <div className="price-line">{priceLine(p.slideBase, p.perSlide, cur, "slayd")}</div>
        <div className="hint">Masalan, {ex.slides} slayd — <b>{fmt(p.slideBase + p.perSlide * ex.slides)} {cur}</b></div>
      </div>
      <div className="price-card">
        <div className="price-head">📝 Mustaqil ish <span className="hint">.docx</span></div>
        <div className="price-line">{priceLine(p.pageBase, p.perPage, cur, "sahifa")}</div>
        <div className="hint">Masalan, {ex.pages} sahifa — <b>{fmt(p.pageBase + p.perPage * ex.pages)} {cur}</b></div>
      </div>
      {me.isFree && <div className="badge free">🎁 Siz uchun barcha buyurtmalar bepul</div>}
    </div>
  );
}

function Help({ me }) {
  const steps = me.helpSteps;
  return (
    <div className="screen">
      <h2>Yordam</h2>
      <Steps title="🎨 Taqdimot (.pptx)" items={steps.taqdimot} />
      <Steps title="📝 Mustaqil ish (.docx, GOST)" items={steps.mustaqil} />
      <div className="faq">
        <p>📌 Formulalar, grafiklar va jadvallar avtomatik qo'shiladi.</p>
        <p>📂 Tayyor faylni "Buyurtmalarim" bo'limidan istalgan vaqt chatga qayta olasiz.</p>
        <p>👤 Titul ma'lumotlari bir marta kiritiladi va keyingi buyurtmalarda o'zi qo'yiladi.</p>
      </div>
    </div>
  );
}

function Steps({ title, items }) {
  return (
    <div className="steps-card">
      <div className="price-head">{title}</div>
      <ol className="steps">
        {items.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
    </div>
  );
}

function Contact({ me }) {
  const u = me.support;
  return (
    <div className="screen">
      <h2>Admin bilan aloqa</h2>
      {u ? (
        <>
          <p className="hint">Savol yoki muammo bo'lsa, adminga yozing: <b>@{u}</b></p>
          <button className="btn wide" onClick={() => openTelegram("https://t.me/" + u)}>✍️ Adminga yozish</button>
        </>
      ) : (
        <p className="hint">Aloqa manzili hali kiritilmagan. Birozdan keyin qayta urinib ko'ring.</p>
      )}
    </div>
  );
}
