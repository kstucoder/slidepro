import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { notify, showAlert } from "../tg.js";
import { Icon } from "../icons.jsx";
import { Bar, Loading, Pill, orderMeta, workIcon } from "../ui.jsx";

const FILTERS = [
  { key: "all", label: "Hammasi", test: () => true },
  { key: "live", label: "Jarayonda", test: (o) => ["awaiting_payment", "awaiting_approval", "paid", "generating"].includes(o.status) },
  { key: "done", label: "Tayyor", test: (o) => o.status === "done" },
];

export default function Orders({ open, newOrder }) {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState("all");
  const [sending, setSending] = useState(null);

  useEffect(() => {
    let stop = false;
    const load = () => api.orders(page).then((r) => { if (!stop) { setData(r); setError(false); } }).catch(() => { if (!stop) setError(true); });
    load();
    const t = setInterval(load, 6000);
    return () => { stop = true; clearInterval(t); };
  }, [page]);

  const send = async (o) => {
    setSending(o.id);
    try {
      await api.sendToChat(o.id);
      notify("success");
      showAlert("Fayl bot chatiga yuborildi");
    } catch (e) {
      notify("error");
      showAlert(e.status === 429 ? "Juda ko'p so'rov. Birozdan keyin urinib ko'ring." : "Faylni yuborib bo'lmadi. Admin bilan bog'laning.");
    } finally { setSending(null); }
  };

  const head = (
    <div className="top-row">
      <h1 className="title">Buyurtmalar</h1>
      <button className="round-btn tap" onClick={newOrder} aria-label="Yangi buyurtma"><Icon name="plus" size={20} stroke={2.4} /></button>
    </div>
  );

  if (error && !data) return <div className="screen">{head}<p className="hint">Ro'yxatni yuklab bo'lmadi. Internetni tekshiring.</p></div>;
  if (!data) return <Loading />;

  const f = FILTERS.find((x) => x.key === filter);
  const items = data.items.filter(f.test);

  return (
    <div className="screen">
      {head}
      <div className="seg">
        {FILTERS.map((x) => <button key={x.key} className={filter === x.key ? "on" : ""} onClick={() => setFilter(x.key)}>{x.label}</button>)}
      </div>

      {items.length === 0 && (
        <div className="card empty">
          <span className="ic blue"><Icon name="list" size={26} /></span>
          <b>{data.total === 0 ? "Hali buyurtmalar yo'q" : "Bu bo'limda buyurtma yo'q"}</b>
          <p className="hint">Yangi buyurtma uchun yuqoridagi ko'k tugmani bosing.</p>
        </div>
      )}

      <div className="orders">
        {items.map((o) => {
          const w = workIcon(o.workType);
          const live = o.progress && (o.status === "paid" || o.status === "generating");
          return (
            <div className="card order-card tap" key={o.id} onClick={() => open(o.id)} role="button">
              <div className="order-row">
                <span className={"ic " + w.cls}><Icon name={w.name} /></span>
                <span className="order-main">
                  <span className="order-name">{o.topic || w.title}</span>
                  <span className="order-meta">{orderMeta(o)}</span>
                </span>
                <Pill order={o} />
              </div>
              {live && <Bar pct={o.progress.percent} thin />}
              {o.status === "awaiting_payment" && <span className="link">To'lovni yakunlash</span>}
              {o.status === "done" && o.hasFile && (
                <button className="btn soft small" disabled={sending === o.id} onClick={(e) => { e.stopPropagation(); send(o); }}>
                  <Icon name="send" size={18} />{sending === o.id ? "Yuborilmoqda..." : "Chatga yuborish"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {data.pages > 1 && (
        <div className="pager">
          <button className="link" disabled={page === 0} style={{ opacity: page === 0 ? .4 : 1 }} onClick={() => setPage(page - 1)}>Oldingi</button>
          <span className="hint">{data.page + 1} / {data.pages}</span>
          <button className="link" disabled={page >= data.pages - 1} style={{ opacity: page >= data.pages - 1 ? .4 : 1 }} onClick={() => setPage(page + 1)}>Keyingi</button>
        </div>
      )}
    </div>
  );
}
