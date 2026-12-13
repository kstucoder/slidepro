import React, { useEffect, useState } from "react";
import { fmt, priceLine } from "../format.js";
import { openTelegram, setBackButton } from "../tg.js";
import { Icon } from "../icons.jsx";

export default function More({ me }) {
  const [view, setView] = useState(null); // null | prices | help | contact

  useEffect(() => setBackButton(view ? () => setView(null) : null), [view]);

  if (view === "prices") return <Prices me={me} />;
  if (view === "help") return <Help me={me} />;
  if (view === "contact") return <Contact me={me} />;

  const Row = ({ k, icon, cls, label }) => (
    <button className="menu-row" onClick={() => setView(k)}>
      <span className={"ic " + cls}><Icon name={icon} size={20} /></span>
      <span className="grow">{label}</span>
      <span className="chev"><Icon name="chevron" size={18} /></span>
    </button>
  );

  return (
    <div className="screen">
      <h1 className="title">Yana</h1>
      <div className="card list">
        <Row k="prices" icon="price" cls="blue" label="Narxlar" />
        <Row k="help" icon="help" cls="green" label="Yordam" />
        <Row k="contact" icon="chat" cls="purple" label="Admin bilan aloqa" />
      </div>
      <p className="hint" style={{ textAlign: "center" }}>Telegram ID: <b className="mono">{me.user.id}</b></p>
    </div>
  );
}

function Prices({ me }) {
  const p = me.prices;
  const cur = p.currency;
  return (
    <div className="screen">
      <h1 className="title">Narxlar</h1>
      {me.isFree && <span className="free-badge"><Icon name="gift" size={16} />Siz uchun barcha buyurtmalar bepul</span>}
      <div className="card stack">
        <div className="order-row">
          <span className="ic blue"><Icon name="slides" /></span>
          <span className="order-main"><span className="order-name">Taqdimot</span><span className="order-meta">PowerPoint (.pptx)</span></span>
        </div>
        <span className="price-big">{priceLine(p.slideBase, p.perSlide, cur, "slayd")}</span>
        <span className="hint">Masalan, 10 slayd: <b>{fmt(p.slideBase + p.perSlide * 10)} {cur}</b></span>
      </div>
      <div className="card stack">
        <div className="order-row">
          <span className="ic green"><Icon name="doc" /></span>
          <span className="order-main"><span className="order-name">Mustaqil ish</span><span className="order-meta">Word (.docx), GOST</span></span>
        </div>
        <span className="price-big">{priceLine(p.pageBase, p.perPage, cur, "sahifa")}</span>
        <span className="hint">Masalan, 15 sahifa: <b>{fmt(p.pageBase + p.perPage * 15)} {cur}</b></span>
      </div>
    </div>
  );
}

function Help({ me }) {
  const steps = me.helpSteps;
  return (
    <div className="screen">
      <h1 className="title">Yordam</h1>
      <Steps title="Taqdimot (.pptx)" items={steps.taqdimot} />
      <Steps title="Mustaqil ish (.docx, GOST)" items={steps.mustaqil} />
      <div className="card">
        <ul className="faq">
          <li>Formulalar, grafiklar va jadvallar avtomatik qo'shiladi.</li>
          <li>Tayyor faylni «Buyurtmalar» bo'limidan istalgan vaqt chatga qayta olasiz.</li>
          <li>Titul ma'lumotlari bir marta kiritiladi va keyingi buyurtmalarda o'zi qo'yiladi.</li>
        </ul>
      </div>
    </div>
  );
}

function Steps({ title, items }) {
  return (
    <div className="card stack">
      <span className="radio-title">{title}</span>
      <ol className="steps">{items.map((s, i) => <li key={i}>{s}</li>)}</ol>
    </div>
  );
}

function Contact({ me }) {
  const u = me.support;
  return (
    <div className="screen">
      <h1 className="title">Admin bilan aloqa</h1>
      {u ? (
        <>
          <p className="hint">Savol yoki muammo bo'lsa, adminga yozing: <b>@{u}</b></p>
          <button className="btn" onClick={() => openTelegram("https://t.me/" + u)}><Icon name="chat" size={18} />Adminga yozish</button>
        </>
      ) : (
        <p className="hint">Aloqa manzili hali kiritilmagan. Birozdan keyin qayta urinib ko'ring.</p>
      )}
    </div>
  );
}
