import React from "react";
import { fmt } from "../format.js";
import { openTelegram, haptic } from "../tg.js";

export default function Home({ me, go }) {
  const p = me.prices;
  const cur = p.currency;
  const name = me.user.firstName || "do'st";
  const missing = me.profileFields.filter((f) => !me.profile[f.key]).length;

  const orderInBot = () => {
    haptic();
    if (me.botUsername) openTelegram("https://t.me/" + me.botUsername);
  };

  return (
    <div className="screen">
      <header className="hello">
        <h1>Assalomu alaykum, {name}! 👋</h1>
        <p className="hint">Taqdimot (.pptx) va mustaqil ish (.docx) tayyorlab beraman.</p>
        {me.isFree && <div className="badge free">🎁 Sizda bepul foydalanish huquqi bor</div>}
      </header>

      <div className="cards">
        <button className="service" onClick={orderInBot}>
          <span className="service-icon">🎨</span>
          <span className="service-title">Taqdimot</span>
          <span className="service-sub">{me.limits.minSlides}–{me.limits.maxSlides} slayd</span>
          <span className="service-price">{me.isFree ? "Bepul" : fmt(p.perSlide) + " " + cur + " / slayd"}</span>
        </button>
        <button className="service" onClick={orderInBot}>
          <span className="service-icon">📝</span>
          <span className="service-title">Mustaqil ish</span>
          <span className="service-sub">{me.limits.minPages}–{me.limits.maxPages} sahifa, GOST</span>
          <span className="service-price">{me.isFree ? "Bepul" : fmt(p.perPage) + " " + cur + " / sahifa"}</span>
        </button>
      </div>
      <p className="note">Hozircha buyurtma bot chatida beriladi. Kartani bossangiz, bot ochiladi.</p>

      {missing > 0 && (
        <button className="banner" onClick={() => go("profile")}>
          <span>👤</span>
          <span>Titul ma'lumotlari to'liq emas ({missing} ta maydon). Bir marta to'ldirsangiz, har buyurtmada o'zi qo'yiladi.</span>
        </button>
      )}

      <div className="list">
        <button className="row" onClick={() => go("orders")}><span>📂 Buyurtmalarim</span><span className="chev">›</span></button>
        <button className="row" onClick={() => go("more")}><span>💰 Narxlar va yordam</span><span className="chev">›</span></button>
      </div>
    </div>
  );
}
