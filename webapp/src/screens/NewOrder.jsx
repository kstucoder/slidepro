import React, { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { fmt } from "../format.js";
import { haptic, notify, openLink, setBackButton, showAlert } from "../tg.js";
import { Icon } from "../icons.jsx";
import { Loading, SectionHead } from "../ui.jsx";

const PRESETS = { taqdimot: [8, 10, 12, 15], mustaqil: [10, 15, 20, 25, 30] };
const DEFAULT_COUNT = { taqdimot: 10, mustaqil: 15 };
const WORK = {
  taqdimot: { name: "Taqdimot", unit: "slayd", units: "Slaydlar soni" },
  mustaqil: { name: "Mustaqil ish", unit: "sahifa", units: "Sahifalar soni" },
};
const EXAMPLES = {
  university: "Masalan: Qarshi davlat texnika universiteti",
  faculty: "Masalan: Energetika fakulteti",
  department: "Masalan: Avtomatika kafedrasi",
  teacher: "Masalan: Karimov A.B.",
  city: "Masalan: Qarshi",
};
const SOURCES = [
  { key: "ai", title: "AI o'zi yozadi", sub: "Mavzu bo'yicha matnni o'zim tayyorlayman", icon: "sparkle" },
  { key: "text", title: "O'z matnim bor", sub: "Asosiy fikrlar yoki tayyor matn", icon: "pen" },
  { key: "file", title: "Fayl yuklash", sub: "Word, PDF yoki TXT", icon: "paperclip" },
];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isSkip = (v) => /^[-–—]+$/.test(String(v || "").trim());

// Buyurtma berish: hamma ma'lumot bitta sahifada. Majburiylari to'ldirilsa yetarli,
// ixtiyoriylari (titul, matn manbasi) bo'sh qolishi mumkin.
export default function NewOrder({ me, workType: initialType, onClose, onCreated }) {
  const [opts, setOpts] = useState(null);
  const [loadErr, setLoadErr] = useState(false);
  const [workType, setWorkType] = useState(initialType === "mustaqil" ? "mustaqil" : "taqdimot");
  const [d, setD] = useState({ topic: "", count: DEFAULT_COUNT[initialType] || 10, language: "uz", studentName: "", studentGroup: "", contentText: "" });
  const [customCount, setCustomCount] = useState(false);
  const [source, setSource] = useState("ai");
  const [prof, setProf] = useState({});
  const [method, setMethod] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const fileRef = useRef(null);
  const w = WORK[workType];

  useEffect(() => setBackButton(onClose), [onClose]);

  useEffect(() => {
    api.orderOptions().then((o) => {
      setOpts(o);
      setD((x) => ({ ...x, studentName: o.lastStudent.name, studentGroup: o.lastStudent.group }));
      setProf({ ...(o.profile || {}) });
      if (o.methods.length) setMethod(o.methods[0].id);
    }).catch(() => setLoadErr(true));
  }, []);

  const lim = opts ? opts.limits : me.limits;
  const [min, max] = workType === "mustaqil" ? [lim.minPages, lim.maxPages] : [lim.minSlides, lim.maxSlides];
  const presets = PRESETS[workType].filter((n) => n >= min && n <= max);
  const countOk = Number.isInteger(d.count) && d.count >= min && d.count <= max;
  const free = opts ? opts.isFree : me.isFree;
  // Admin va bepul foydalanuvchi hujjatida titul yo'q — titul bo'limi ko'rsatilmaydi
  const withTitle = opts ? opts.titlePage !== false : !me.isFree;
  const p = me.prices;
  const amount = free || !countOk ? (free ? 0 : null)
    : workType === "mustaqil" ? p.pageBase + p.perPage * d.count : p.slideBase + p.perSlide * d.count;

  // Summa inPAY chegarasidan kichik bo'lsa boshqa usul tanlanadi
  useEffect(() => {
    if (!opts || amount == null) return;
    const m = opts.methods.find((x) => x.id === method);
    if (m && m.min && amount < m.min) {
      const alt = opts.methods.find((x) => !x.min || amount >= x.min);
      setMethod(alt ? alt.id : null);
    }
  }, [amount, opts]);

  const set = (k, v) => { setD((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  const switchType = (t) => {
    if (t === workType) return;
    haptic();
    setWorkType(t);
    setCustomCount(false);
    setD((x) => ({ ...x, count: DEFAULT_COUNT[t] }));
    setErrors((e) => ({ ...e, count: undefined }));
  };

  // Brauzer tomonida tekshirish (server ham baribir tekshiradi)
  const check = () => {
    const e = {};
    if (d.topic.trim().length < 3) e.topic = "Mavzuni to'liqroq yozing";
    if (!countOk) e.count = min + "–" + max + " oralig'ida son tanlang";
    if (opts.needsStudent) {
      if (d.studentName.trim().length < 3) e.studentName = "F.I.Sh. ni to'liq yozing";
      if (!d.studentGroup.trim()) e.studentGroup = "Guruhingizni yozing";
    }
    if (withTitle) for (const f of me.profileFields) {
      const v = String(prof[f.key] || "").trim();
      if (v && !isSkip(v) && v.length < 2) e[f.key] = "Kamida 2 ta harf yozing yoki bo'sh qoldiring";
    }
    if (source !== "ai" && d.contentText.trim().length < 20)
      e.contentText = source === "file" ? "Fayl yuklang yoki «AI o'zi yozadi»ni tanlang" : "Matn juda qisqa: kamida bir-ikki gap yozing";
    if (!free && !method) e.method = "To'lov usulini tanlang";
    return e;
  };

  const showErrors = (e) => {
    setErrors(e);
    notify("error");
    const first = ["topic", "count", "studentName", "studentGroup", ...me.profileFields.map((f) => f.key), "contentText", "method"].find((k) => e[k]);
    const el = first && document.getElementById("f-" + first);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const pickFile = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return showAlert("Fayl juda katta (eng ko'pi 15 MB).");
    setReading(true);
    try {
      const r = await api.uploadContent(f);
      set("contentText", r.text);
      notify("success");
    } catch (e) {
      notify("error");
      showAlert(e.status === 415 ? "Faqat .docx, .txt yoki .pdf fayl." : "Fayldan matn topilmadi. Boshqa fayl tanlang yoki matnni yozing.");
    } finally { setReading(false); }
  };

  const submit = async () => {
    const e = check();
    if (Object.keys(e).length) return showErrors(e);
    haptic("medium");
    setBusy(true);
    const profile = {};
    for (const f of me.profileFields) { const v = String(prof[f.key] || "").trim(); profile[f.key] = isSkip(v) ? "" : v; }
    const draft = { workType, topic: d.topic, count: d.count, language: d.language, studentName: d.studentName, studentGroup: d.studentGroup,
      contentText: source === "ai" ? "" : d.contentText, ...(withTitle ? { profile } : {}) };
    try {
      const r = await api.createOrder(draft, free ? undefined : method);
      notify("success");
      if (r.payment.kind === "inpay") openLink(r.payment.checkoutUrl);
      onCreated(r.orderId);
    } catch (err) {
      const code = err.data && err.data.error;
      if (code === "invalid" && err.data.errors) { setBusy(false); return showErrors(err.data.errors); }
      notify("error");
      showAlert({
        method_unavailable: "Bu to'lov usuli hozir o'chirilgan. Boshqasini tanlang.",
        amount_too_small: "inPAY orqali eng kam to'lov " + fmt(err.data && err.data.min) + " so'm. Boshqa usulni tanlang.",
        payment_failed: "inPAY hozir javob bermadi. Birozdan keyin urinib ko'ring yoki karta orqali to'lang.",
        too_many_requests: "Juda ko'p urinish. Bir daqiqadan keyin qayta urinib ko'ring.",
      }[code] || "Buyurtma yaratilmadi. Qayta urinib ko'ring.");
    }
    setBusy(false);
  };

  const savedStudent = useMemo(() => opts && opts.lastStudent.name && d.studentName === opts.lastStudent.name, [opts, d.studentName]);

  if (loadErr) return <div className="screen"><h1 className="title md">Yangi buyurtma</h1><p className="hint">Ma'lumotlarni yuklab bo'lmadi. Ilovani qayta oching.</p></div>;
  if (!opts) return <Loading />;
  if (!free && !opts.methods.length)
    return <div className="screen"><h1 className="title md">Yangi buyurtma</h1><p className="hint">Hozir to'lov usullari yoqilmagan. Admin bilan bog'laning.</p></div>;

  const Err = ({ k }) => (errors[k] ? <span className="field-error">{errors[k]}</span> : null);

  return (
    <div className="screen">
      <div>
        <p className="eyebrow">Yangi buyurtma</p>
        <h1 className="title md">Buyurtma ma'lumotlari</h1>
        <p className="hint" style={{ marginTop: 6 }}>Hammasi shu sahifada. <b className="c-blue">*</b> belgilisi majburiy, qolganini bo'sh qoldirsangiz ham bo'ladi.</p>
      </div>

      <div className="seg">
        <button className={workType === "taqdimot" ? "on" : ""} onClick={() => switchType("taqdimot")}>Taqdimot</button>
        <button className={workType === "mustaqil" ? "on" : ""} onClick={() => switchType("mustaqil")}>Mustaqil ish</button>
      </div>

      <section className="section">
        <SectionHead title="Ish haqida" tag="req" />
        <div className="card stack">
          <label className="field" id="f-topic">
            <span className="field-label">Mavzu <span className="star">*</span></span>
            <textarea className={"input" + (errors.topic ? " err" : "")} rows={3} maxLength={300} value={d.topic}
              placeholder="Masalan: Quyosh energiyasidan foydalanish istiqbollari" onChange={(e) => set("topic", e.target.value)} />
            <Err k="topic" />
          </label>
          <div className="field" id="f-count">
            <span className="field-label">{w.units} <span className="star">*</span></span>
            <div className="chips">
              {presets.map((n) => (
                <button key={n} className={"chip" + (!customCount && d.count === n ? " on" : "")} onClick={() => { setCustomCount(false); set("count", n); }}>{n}</button>
              ))}
              <button className={"chip" + (customCount ? " on" : "")} onClick={() => { setCustomCount(true); set("count", null); }}>Boshqa</button>
            </div>
            {customCount && (
              <input className={"input" + (errors.count ? " err" : "")} type="number" inputMode="numeric" min={min} max={max} autoFocus
                placeholder={min + "–" + max + " oralig'ida"} value={d.count ?? ""}
                onChange={(e) => set("count", e.target.value === "" ? null : parseInt(e.target.value, 10))} />
            )}
            <Err k="count" />
          </div>
          <div className="field">
            <span className="field-label">Til <span className="star">*</span></span>
            <div className="seg">
              {opts.languages.map((l) => (
                <button key={l.code} className={d.language === l.code ? "on" : ""} onClick={() => set("language", l.code)}>{cap(l.name)}</button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {opts.needsStudent && (
        <section className="section">
          <SectionHead title="Talaba" tag="req" />
          <div className="card stack">
            <label className="field" id="f-studentName">
              <span className="field-label">F.I.Sh. <span className="star">*</span></span>
              <input className={"input" + (errors.studentName ? " err" : "")} value={d.studentName} maxLength={80} autoComplete="name"
                placeholder="Masalan: Toshmatov Jasur Hamidovich" onChange={(e) => set("studentName", e.target.value)} />
              <Err k="studentName" />
            </label>
            <label className="field" id="f-studentGroup">
              <span className="field-label">Guruh <span className="star">*</span></span>
              <input className={"input" + (errors.studentGroup ? " err" : "")} value={d.studentGroup} maxLength={40}
                placeholder="Masalan: 21-MTI-1" onChange={(e) => set("studentGroup", e.target.value)} />
              <Err k="studentGroup" />
            </label>
            {savedStudent && <span className="saved-note"><Icon name="check" size={14} stroke={2.6} />Oldingi buyurtmadan eslab qolindi</span>}
          </div>
        </section>
      )}

      {withTitle && <section className="section">
        <SectionHead title="Titul varag'i" tag="opt" />
        <div className="card stack">
          {me.profileFields.map((f) => (
            <label className="field" key={f.key} id={"f-" + f.key}>
              <span className="field-label">{f.name}</span>
              <input className={"input" + (errors[f.key] ? " err" : "")} value={isSkip(prof[f.key]) ? "" : prof[f.key] || ""} maxLength={120}
                placeholder={EXAMPLES[f.key] || "Bo'sh qolsa titulda chiqmaydi"}
                onChange={(e) => { setProf((x) => ({ ...x, [f.key]: e.target.value })); setErrors((x) => ({ ...x, [f.key]: undefined })); }} />
              <Err k={f.key} />
            </label>
          ))}
          <span className="field-help">To'ldirganlaringiz keyingi buyurtmalar uchun eslab qolinadi. Bo'sh maydon titulda chiqmaydi.</span>
        </div>
      </section>}

      <section className="section" id="f-contentText">
        <SectionHead title="Matn manbasi" tag="opt" />
        <div className="card list">
          {SOURCES.map((s) => (
            <button key={s.key} className="radio-row" onClick={() => { setSource(s.key); setErrors((x) => ({ ...x, contentText: undefined })); }}>
              <span className="radio-text"><span className="radio-title">{s.title}</span><span className="radio-sub">{s.sub}</span></span>
              <span className={"dot" + (source === s.key ? " on" : "")}>{source === s.key && <Icon name="check" size={12} stroke={3} />}</span>
            </button>
          ))}
        </div>
        {source === "text" && (
          <textarea className={"input" + (errors.contentText ? " err" : "")} rows={7} value={d.contentText}
            placeholder="Ma'ruza matni yoki asosiy fikrlar..." onChange={(e) => set("contentText", e.target.value)} />
        )}
        {source === "file" && (
          <>
            <input ref={fileRef} type="file" accept=".docx,.txt,.pdf,.md" hidden onChange={pickFile} />
            <button className="btn soft small" disabled={reading} onClick={() => fileRef.current && fileRef.current.click()}>
              <Icon name="upload" size={18} />{reading ? "O'qilmoqda..." : d.contentText ? "Boshqa fayl tanlash" : "Fayl tanlash"}
            </button>
            {d.contentText && <span className="saved-note"><Icon name="check" size={14} stroke={2.6} />{fmt(d.contentText.length)} belgi matn olindi</span>}
          </>
        )}
        <Err k="contentText" />
      </section>

      {!free && (
        <section className="section" id="f-method">
          <SectionHead title="To'lov usuli" />
          {opts.methods.map((m) => {
            const tooSmall = m.min && amount != null && amount < m.min;
            const inpay = m.id === "inpay";
            return (
              <button key={m.id} disabled={tooSmall} className={"pay-opt" + (method === m.id ? " on" : "")} onClick={() => { setMethod(m.id); setErrors((x) => ({ ...x, method: undefined })); }}>
                <span className={"ic " + (inpay ? "blue" : "green")}><Icon name={inpay ? "bolt" : "card"} size={20} /></span>
                <span className="radio-text">
                  <span className="radio-title">{inpay ? "Onlayn to'lov" : "Kartaga o'tkazma"}</span>
                  <span className="radio-sub">{tooSmall ? "Eng kam summa " + fmt(m.min) + " so'm" : inpay ? "inPAY orqali, darhol tasdiqlanadi" : "Chek rasmini yuklaysiz, admin tasdiqlaydi"}</span>
                </span>
                <span className={"dot" + (method === m.id ? " on" : "")}>{method === m.id && <Icon name="check" size={12} stroke={3} />}</span>
              </button>
            );
          })}
          <Err k="method" />
        </section>
      )}

      <div className="bottom-bar">
        <div className="bottom-inner">
          <div className="total-row">
            <span>Narxi</span>
            <b>{free ? "Bepul" : amount != null ? fmt(amount) + " " + opts.currency : "—"}</b>
          </div>
          <button className="btn" disabled={busy || reading} onClick={submit}>
            {busy ? "Kuting..." : free ? "Tayyorlashni boshlash" : method === "inpay" ? "Buyurtma berish va to'lash" : "Buyurtma berish"}
          </button>
        </div>
      </div>
    </div>
  );
}
