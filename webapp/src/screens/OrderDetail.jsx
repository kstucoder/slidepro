import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { fmt, dateText, statusTone } from "../format.js";
import { copyText, haptic, notify, openLink, setBackButton, showAlert, showConfirm } from "../tg.js";

// Holat o'zgarishi kutiladigan paytlarda sahifa o'zi yangilanadi
const LIVE = ["awaiting_payment", "awaiting_approval", "paid", "generating"];
const RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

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

  if (err && !o) return <div className="screen"><h2>Buyurtma #{id}</h2><p className="hint">Buyurtmani yuklab bo'lmadi.</p></div>;
  if (!o) return <div className="center"><div className="spinner" /></div>;

  const isM = o.workType === "mustaqil";
  const unit = isM ? "sahifa" : "slayd";

  const copy = async (text) => { if (await copyText(text)) { notify("success"); showAlert("Nusxa olindi ✅"); } };

  const uploadReceipt = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (!RECEIPT_TYPES.includes(f.type)) return showAlert("Chekni rasm (JPG, PNG) yoki PDF qilib yuklang.");
    if (f.size > 10 * 1024 * 1024) return showAlert("Fayl juda katta (eng ko'pi 10 MB).");
    setBusy(true);
    try {
      await api.uploadReceipt(o.id, f);
      notify("success");
      await load();
    } catch (e) {
      notify("error");
      showAlert(e.status === 409 ? "Bu buyurtma uchun chek allaqachon yuborilgan." : "Chekni yuborib bo'lmadi. Qayta urinib ko'ring.");
    } finally { setBusy(false); }
  };

  const pay = async () => {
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
    try { await api.sendToChat(o.id); notify("success"); showAlert("Fayl bot chatiga yuborildi ✅"); }
    catch (e) { notify("error"); showAlert(e.status === 429 ? "Juda ko'p so'rov. Birozdan keyin urinib ko'ring." : "Faylni yuborib bo'lmadi. Admin bilan bog'laning."); }
    finally { setBusy(false); }
  };

  const pct = o.progress ? o.progress.percent : 0;

  return (
    <div className="screen">
      <div className="order-head">
        <h2>{isM ? "📝" : "🎨"} Buyurtma #{o.id}</h2>
        <span className={"status " + statusTone(o.status)}>{o.statusLabel}</span>
      </div>

      <section className="section">
        <div className="order-topic big">{o.topic}</div>
        <div className="order-meta">
          {o.count ? o.count + " " + unit : ""}{o.amount ? " · " + fmt(o.amount) + " " + o.currency : ""}{o.createdAt ? " · " + dateText(o.createdAt) : ""}
        </div>
      </section>

      {o.status === "awaiting_payment" && o.paymentMethod === "manual" && (
        <section className="section">
          <div className="section-title">💳 Karta orqali to'lov</div>
          <p>Quyidagi kartaga <b>{fmt(o.amount)} {o.currency}</b> o'tkazing:</p>
          {o.card && o.card.cardNumber ? (
            <button className="card-number" onClick={() => copy(o.card.cardNumber.replace(/\s+/g, ""))}>
              <span className="mono">{o.card.cardNumber}</span><span className="hint">nusxa</span>
            </button>
          ) : <p className="err-text">Karta raqami sozlanmagan. Admin bilan bog'laning.</p>}
          {o.card && o.card.cardHolder && <p className="hint">{o.card.cardHolder}</p>}
          <p className="hint">To'lovdan keyin chek rasmini (skrinshot) yuklang. Admin tasdiqlagach ish tayyorlanadi.</p>
          <input ref={fileRef} type="file" accept={RECEIPT_TYPES.join(",")} hidden onChange={uploadReceipt} />
          <button className="btn wide" disabled={busy} onClick={() => { haptic(); fileRef.current && fileRef.current.click(); }}>
            {busy ? "Yuborilmoqda..." : "🧾 Chekni yuklash"}
          </button>
          <button className="btn ghost wide" disabled={busy} onClick={cancel}>Bekor qilish</button>
        </section>
      )}

      {o.status === "awaiting_payment" && o.paymentMethod === "inpay" && (
        <section className="section">
          <div className="section-title">⚡ inPAY orqali to'lov</div>
          <p className="hint">To'lov o'tgach bu sahifa o'zi yangilanadi va ish tayyorlana boshlaydi. Havola 15 daqiqa amal qiladi.</p>
          <button className="btn wide" disabled={busy} onClick={pay}>{busy ? "Kuting..." : "💳 To'lash"}</button>
          <button className="btn ghost wide" disabled={busy} onClick={cancel}>Bekor qilish</button>
        </section>
      )}

      {o.status === "awaiting_approval" && (
        <section className="section">
          <div className="section-title">🔄 Chek yuborildi</div>
          <p className="hint">Administrator to'lovni tekshiryapti. Tasdiqlangach ish avtomatik tayyorlanadi, shu sahifada ko'rinadi.</p>
        </section>
      )}

      {(o.status === "paid" || o.status === "generating") && (
        <section className="section">
          <div className="section-title">⚙️ Tayyorlanmoqda</div>
          <div className="progress"><div style={{ width: Math.max(4, pct) + "%" }} /></div>
          <div className="progress-text"><span>{o.progress && o.progress.phase ? o.progress.phase : "Ish boshlanmoqda..."}</span><b>{pct}%</b></div>
          <p className="hint top">Ilovani yopsangiz ham bo'ladi: tayyor fayl bot chatiga keladi.</p>
        </section>
      )}

      {o.status === "done" && (
        <section className="section">
          <div className="section-title">✅ Tayyor</div>
          <p className="hint">Fayl bot chatiga yuborilgan. Kerak bo'lsa yana yuborish mumkin.</p>
          {o.hasFile && <button className="btn wide" disabled={busy} onClick={send}>{busy ? "Yuborilmoqda..." : "📥 Chatga yuborish"}</button>}
        </section>
      )}

      {o.status === "failed" && (
        <section className="section">
          <div className="section-title">⚠️ Xatolik</div>
          <p className="hint">Tayyorlashda xato bo'ldi. Administrator tekshirib, qayta tayyorlaydi.</p>
        </section>
      )}
      {o.status === "rejected" && (
        <section className="section"><p className="hint">To'lov tasdiqlanmadi. Savol bo'lsa admin bilan bog'laning.</p></section>
      )}
      {o.status === "cancelled" && (
        <section className="section"><p className="hint">Bu buyurtma bekor qilingan.</p></section>
      )}
    </div>
  );
}
