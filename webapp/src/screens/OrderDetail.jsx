import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { fmt, dateText } from "../format.js";
import { copyText, haptic, notify, openLink, setBackButton, showAlert, showConfirm } from "../tg.js";
import { Icon } from "../icons.jsx";
import { Loading, Pill, workIcon } from "../ui.jsx";

// Holat o'zgarishi kutiladigan paytlarda sahifa o'zi yangilanadi
const LIVE = ["awaiting_payment", "awaiting_approval", "paid", "generating"];
const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export default function OrderDetail({ id, onClose }) {
  const [o, setO] = useState(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => setBackButton(onClose), [onClose]);

  const load = useCallback(() => api.order(id).then((r) => { setO(r.order); setErr(false); }).catch(() => setErr(true)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!o || !LIVE.includes(o.status)) return;
    const t = setInterval(load, o.status === "generating" || o.status === "paid" ? 3000 : 6000);
    return () => clearInterval(t);
  }, [o && o.status, load]);

  if (err && !o) return <div className="screen"><h1 className="title md">Buyurtma #{id}</h1><p className="hint">Buyurtmani yuklab bo'lmadi.</p></div>;
  if (!o) return <Loading />;

  const w = workIcon(o.workType);
  const copy = async (text) => { if (await copyText(text)) { notify("success"); showAlert("Karta raqami nusxalandi"); } };

  const uploadReceipt = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (!RECEIPT_TYPES.includes(f.type)) return showAlert("Chekni rasm (JPG, PNG) yoki PDF qilib yuklang.");
    if (f.size > 10 * 1024 * 1024) return showAlert("Fayl juda katta (eng ko'pi 10 MB).");
    setBusy(true);
    try { await api.uploadReceipt(o.id, f); notify("success"); await load(); }
    catch (e) { notify("error"); showAlert(e.status === 409 ? "Bu buyurtma uchun chek allaqachon yuborilgan." : "Chekni yuborib bo'lmadi. Qayta urinib ko'ring."); }
    finally { setBusy(false); }
  };

  const pay = async () => {
    haptic("medium");
    setBusy(true);
    try { const r = await api.repay(o.id); openLink(r.checkoutUrl); }
    catch (_) { notify("error"); showAlert("To'lov havolasini olib bo'lmadi. Birozdan keyin urinib ko'ring."); }
    finally { setBusy(false); load(); }
  };

  const cancel = async () => {
    if (!(await showConfirm("Buyurtma #" + o.id + " bekor qilinsinmi?"))) return;
    setBusy(true);
    try { await api.cancel(o.id); await load(); }
    catch (_) { showAlert("Bekor qilib bo'lmadi."); }
    finally { setBusy(false); }
  };

  const send = async () => {
    setBusy(true);
    try { await api.sendToChat(o.id); notify("success"); showAlert("Fayl bot chatiga yuborildi"); }
    catch (e) { notify("error"); showAlert(e.status === 429 ? "Juda ko'p so'rov. Birozdan keyin urinib ko'ring." : "Faylni yuborib bo'lmadi. Admin bilan bog'laning."); }
    finally { setBusy(false); }
  };

  const summary = (
    <div className="card list">
      <div className="kv"><span>Turi</span><b>{w.title}</b></div>
      <div className="kv"><span>Mavzu</span><b>{o.topic}</b></div>
      <div className="kv"><span>Hajm va til</span><b>{[o.count ? o.count + " " + w.unit : "", cap(o.language || "")].filter(Boolean).join(" · ")}</b></div>
      {o.createdAt && <div className="kv"><span>Sana</span><b>{dateText(o.createdAt)}</b></div>}
    </div>
  );
  const head = (title) => (
    <div className="top-row">
      <div><p className="eyebrow">Buyurtma #{o.id}</p><h1 className="title md">{title}</h1></div>
      <Pill order={o} />
    </div>
  );

  // ── To'lov kutilmoqda ──
  if (o.status === "awaiting_payment") {
    const manual = o.paymentMethod === "manual";
    return (
      <div className="screen">
        {head("To'lov")}
        <span className="status-line ok"><Icon name="check" size={16} stroke={2.4} />Buyurtma qabul qilindi, to'lovdan keyin ish boshlanadi</span>
        {summary}
        {manual ? (
          <section className="section">
            <span className="label">Kartaga o'tkazma</span>
            <div className="card stack">
              <p className="hint">Quyidagi kartaga <b style={{ color: "var(--text)" }}>{fmt(o.amount)} {o.currency}</b> o'tkazing va chek rasmini yuklang.</p>
              {o.card && o.card.cardNumber ? (
                <button className="card-number tap" onClick={() => copy(o.card.cardNumber.replace(/\s+/g, ""))}>
                  <span className="mono">{o.card.cardNumber}</span><small>Nusxalash</small>
                </button>
              ) : <p className="err-text">Karta raqami sozlanmagan. Admin bilan bog'laning.</p>}
              {o.card && o.card.cardHolder && <p className="hint">{o.card.cardHolder}</p>}
              <p className="hint">Admin chekni tasdiqlagach ish avtomatik tayyorlanadi.</p>
            </div>
          </section>
        ) : (
          <section className="section">
            <span className="label">Onlayn to'lov</span>
            <div className="card notice">
              <span className="ic blue" style={{ width: 40, height: 40, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="bolt" size={20} /></span>
              <span className="notice-text"><b>inPAY orqali</b>To'lov o'tgach sahifa o'zi yangilanadi. Havola 15 daqiqa amal qiladi.</span>
            </div>
          </section>
        )}
        <button className="text-btn danger" disabled={busy} onClick={cancel}>Buyurtmani bekor qilish</button>
        <input ref={fileRef} type="file" accept={RECEIPT_TYPES.join(",")} hidden onChange={uploadReceipt} />
        <div className="bottom-bar">
          <div className="bottom-inner">
            <div className="total-row"><span>Jami</span><b>{fmt(o.amount)} {o.currency}</b></div>
            {manual ? (
              <button className="btn" disabled={busy} onClick={() => { haptic(); fileRef.current && fileRef.current.click(); }}>
                <Icon name="receipt" size={18} />{busy ? "Yuborilmoqda..." : "Chekni yuklash"}
              </button>
            ) : (
              <button className="btn" disabled={busy} onClick={pay}><Icon name="lock" size={18} />{busy ? "Kuting..." : "To'lash"}</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Tayyorlanmoqda yoki chek tekshirilmoqda ──
  if (["awaiting_approval", "paid", "generating"].includes(o.status)) {
    const checking = o.status === "awaiting_approval";
    const pct = checking ? 0 : o.progress ? o.progress.percent : 2;
    const r = 78, C = 2 * Math.PI * r;
    const steps = checking
      ? [["done", "Chek yuborildi", "Rahmat, chek qabul qilindi"], ["now", "To'lov tekshirilmoqda", "Administrator tasdiqlashi kutilmoqda"],
         ["todo", "Tayyorlash", "Tasdiqdan keyin avtomatik boshlanadi"], ["todo", "Faylni yuborish", "Tayyor bo'lgach chatga keladi"]]
      : [["done", "To'lov qabul qilindi", o.paymentMethod === "inpay" ? "inPAY orqali" : o.paymentMethod === "free" ? "Bepul" : "Karta orqali"],
         ["now", o.workType === "mustaqil" ? "Ish yozilmoqda" : "Tayyorlanmoqda", o.progress && o.progress.phase ? o.progress.phase : "Ish boshlanmoqda"],
         ["todo", "Faylni yuborish", "Tayyor bo'lgach chatga keladi"]];
    return (
      <div className="screen">
        {head(checking ? "Chek tekshirilmoqda" : "Tayyorlanmoqda")}
        <div className="card ring-card">
          <div className="ring">
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2563eb" /><stop offset="1" stopColor="#7c3aed" /></linearGradient></defs>
              <circle cx="90" cy="90" r={r} fill="none" stroke="#f1ebfe" strokeWidth="14" />
              <circle className="ring-arc" cx="90" cy="90" r={r} fill="none" stroke="url(#rg)" strokeWidth="14" strokeLinecap="round"
                strokeDasharray={C.toFixed(1)} strokeDashoffset={(C * (1 - Math.max(0.02, pct / 100))).toFixed(1)} transform="rotate(-90 90 90)" />
            </svg>
            <div className="ring-center">
              {checking ? <span style={{ color: "var(--purple)" }}><Icon name="clock" size={40} /></span> : <><b>{pct}%</b><span>tayyor</span></>}
            </div>
          </div>
          <span className="ring-title">{o.topic}</span>
          <span className="ring-sub">{w.title} · {o.count} {w.unit}{o.language ? " · " + cap(o.language) : ""}</span>
        </div>
        <div className="card timeline">
          {steps.map(([st, t, sub], i) => (
            <div className="tl-step" key={i}>
              <div className="tl-rail">
                <span className={"tl-dot " + st}>{st === "done" && <Icon name="check" size={14} stroke={3} />}</span>
                {i < steps.length - 1 && <span className={"tl-line" + (st === "done" ? " done" : "")} />}
              </div>
              <div className="tl-text"><span className={"tl-title " + st}>{t}</span><span className="tl-sub">{sub}</span></div>
            </div>
          ))}
        </div>
        <p className="hint" style={{ textAlign: "center" }}>Ilovani yopsangiz ham ish davom etadi, tayyor fayl bot chatiga keladi.</p>
      </div>
    );
  }

  // ── Tayyor ──
  if (o.status === "done") {
    return (
      <div className="screen">
        {head("Tayyor")}
        <div className="card ring-card">
          <span className="done-badge"><Icon name="check" size={44} stroke={2.6} /></span>
          <span className="ring-title">{o.topic}</span>
          <span className="ring-sub">{w.title} · {o.count} {w.unit} · fayl bot chatiga yuborilgan</span>
        </div>
        {summary}
        {o.hasFile && (
          <div className="bottom-bar"><div className="bottom-inner">
            <button className="btn" disabled={busy} onClick={send}><Icon name="send" size={18} />{busy ? "Yuborilmoqda..." : "Chatga qayta yuborish"}</button>
          </div></div>
        )}
      </div>
    );
  }

  // ── Xato, rad etilgan yoki bekor qilingan ──
  const msg = {
    failed: ["Tayyorlashda xato bo'ldi", "Administrator tekshirib, ishni qayta tayyorlaydi."],
    rejected: ["To'lov tasdiqlanmadi", "Savol bo'lsa admin bilan bog'laning."],
    cancelled: ["Buyurtma bekor qilingan", "Yangi buyurtma berishingiz mumkin."],
  }[o.status] || [o.statusLabel, ""];
  return (
    <div className="screen">
      {head(msg[0])}
      <div className="card notice">
        <span className={"ic " + (o.status === "cancelled" ? "blue" : "purple")} style={{ width: 40, height: 40, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="alert" size={20} /></span>
        <span className="notice-text">{msg[1]}</span>
      </div>
      {summary}
    </div>
  );
}
