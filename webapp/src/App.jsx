import React, { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import { tg, initData } from "./tg.js";
import Home from "./screens/Home.jsx";
import Orders from "./screens/Orders.jsx";
import Profile from "./screens/Profile.jsx";
import More from "./screens/More.jsx";
import NewOrder from "./screens/NewOrder.jsx";
import OrderDetail from "./screens/OrderDetail.jsx";

const TABS = [
  { key: "home", label: "Bosh", icon: "🏠" },
  { key: "orders", label: "Buyurtmalarim", icon: "📂" },
  { key: "profile", label: "Ma'lumotlarim", icon: "👤" },
  { key: "more", label: "Yana", icon: "☰" },
];

export default function App() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("home");
  // Ustma-ust ekran: { kind: "new", workType } yoki { kind: "order", id }
  const [view, setView] = useState(null);
  const closeView = useCallback(() => setView(null), []);

  const load = useCallback(() => {
    setError(null);
    api.me().then(setMe).catch((e) => setError(e));
  }, []);

  useEffect(() => {
    if (tg) {
      tg.ready();
      tg.expand();
      try { tg.setHeaderColor("secondary_bg_color"); } catch (_) {}
    }
    if (!initData()) { setError({ status: "no_tg" }); return; }
    load();
  }, [load]);

  // Profil saqlangach bosh ekrandagi ma'lumot ham yangilansin
  const onProfileSaved = (profile) => setMe((m) => (m ? { ...m, profile } : m));

  if (error) return <ErrorScreen error={error} onRetry={load} />;
  if (!me) return <div className="center"><div className="spinner" /></div>;

  if (view && view.kind === "new") {
    return (
      <div className="app"><main className="content solo">
        <NewOrder me={me} workType={view.workType} onClose={closeView}
          onCreated={(id) => { setTab("orders"); setView({ kind: "order", id }); }} />
      </main></div>
    );
  }
  if (view && view.kind === "order") {
    return <div className="app"><main className="content solo"><OrderDetail key={view.id} id={view.id} onClose={closeView} /></main></div>;
  }

  return (
    <div className="app">
      <main className="content">
        {tab === "home" && <Home me={me} go={setTab} newOrder={(workType) => setView({ kind: "new", workType })} />}
        {tab === "orders" && <Orders me={me} open={(id) => setView({ kind: "order", id })} />}
        {tab === "profile" && <Profile me={me} onSaved={onProfileSaved} />}
        {tab === "more" && <More me={me} />}
      </main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.key} className={"tab" + (tab === t.key ? " active" : "")} onClick={() => setTab(t.key)}>
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function ErrorScreen({ error, onRetry }) {
  let title = "Ulanib bo'lmadi";
  let text = "Internetni tekshirib, qayta urinib ko'ring.";
  if (error.status === "no_tg") {
    title = "Telegram ichida oching";
    text = "Bu ilova faqat Telegram'dagi bot orqali ishlaydi.";
  } else if (error.status === 401) {
    title = "Seans eskirgan";
    text = "Ilovani yopib, bot menyusidan qayta oching.";
  }
  return (
    <div className="center column">
      <div className="big-icon">⚠️</div>
      <h2>{title}</h2>
      <p className="hint">{text}</p>
      {error.status !== "no_tg" && <button className="btn" onClick={onRetry}>Qayta urinish</button>}
    </div>
  );
}
