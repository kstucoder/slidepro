import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { fmt, dateText, statusTone } from "../format.js";
import { notify, showAlert } from "../tg.js";

export default function Orders({ open }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(null);

  useEffect(() => {
    setError(false);
    api.orders(page).then(setData).catch(() => setError(true));
  }, [page]);

  const send = async (o) => {
    setSending(o.id);
    try {
      await api.sendToChat(o.id);
      notify("success");
      showAlert("Fayl bot chatiga yuborildi ✅");
    } catch (e) {
      notify("error");
      showAlert(e.status === 429 ? "Juda ko'p so'rov. Birozdan keyin urinib ko'ring." : "Faylni yuborib bo'lmadi. Admin bilan bog'laning.");
    } finally {
      setSending(null);
    }
  };

  if (error) return <div className="screen"><h2>Buyurtmalarim</h2><p className="hint">Ro'yxatni yuklab bo'lmadi.</p></div>;
  if (!data) return <div className="center"><div className="spinner" /></div>;

  return (
    <div className="screen">
      <h2>Buyurtmalarim</h2>
      {data.total === 0 && <p className="hint">Sizda hali buyurtmalar yo'q.</p>}
      <div className="orders">
        {data.items.map((o) => (
          <div className="order tappable" key={o.id} onClick={() => open(o.id)}>
            <div className="order-top">
              <span className="order-title">{o.workType === "mustaqil" ? "📝" : "🎨"} #{o.id}</span>
              <span className={"status " + statusTone(o.status)}>{o.statusLabel}</span>
            </div>
            <div className="order-topic">{o.topic || "—"}</div>
            <div className="order-meta">
              {o.count ? o.count + (o.workType === "mustaqil" ? " sahifa" : " slayd") : ""}
              {o.amount ? " · " + fmt(o.amount) + " " + o.currency : ""}
              {o.createdAt ? " · " + dateText(o.createdAt) : ""}
            </div>
            {o.status === "awaiting_payment" && <div className="order-action">To'lash yoki chek yuklash ›</div>}
            {(o.status === "generating" || o.status === "paid") && <div className="order-action">{o.progress ? o.progress.percent + "% · " : ""}Jarayonni ko'rish ›</div>}
            {o.hasFile && (
              <button className="btn small" disabled={sending === o.id} onClick={(e) => { e.stopPropagation(); send(o); }}>
                {sending === o.id ? "Yuborilmoqda..." : "📥 Chatga yuborish"}
              </button>
            )}
          </div>
        ))}
      </div>
      {data.pages > 1 && (
        <div className="pager">
          <button className="btn ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>‹ Oldingi</button>
          <span className="hint">{data.page + 1} / {data.pages}</span>
          <button className="btn ghost" disabled={page >= data.pages - 1} onClick={() => setPage(page + 1)}>Keyingi ›</button>
        </div>
      )}
    </div>
  );
}
