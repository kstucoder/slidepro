import React, { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { fmt } from "../format.js";
import { haptic, notify, openLink, setBackButton, showAlert } from "../tg.js";

const PRESETS = { taqdimot: [8, 10, 12, 14], mustaqil: [10, 15, 20, 25, 30, 40] };
const WORK = {
  taqdimot: { icon: "🎨", name: "Taqdimot", unit: "slayd", file: "PowerPoint (.pptx)" },
  mustaqil: { icon: "📝", name: "Mustaqil ish", unit: "sahifa", file: "Word (.docx)" },
};

// Buyurtma berish: bot savollari bilan bir xil tartibda, bitta ekranda qadamma-qadam
export default function NewOrder({ me, workType, onClose, onCreated }) {
  const w = WORK[workType];
  const [opts, setOpts] = useState(null);
  const [loadErr, setLoadErr] = useState(false);
  const [step, setStep] = useState(0);
  const [d, setD] = useState({ workType, topic: "", count: null, language: "uz", studentName: "", studentGroup: "", contentText: "" });
  const [contentMode, setContentMode] = useState("ai");
  const [profileVals, setProfileVals] = useState({});
  const [errors, setErrors] = useState({});
  const [amount, setAmount] = useState(null);
  const [method, setMethod] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    api.orderOptions().then((o) => {
      setOpts(o);
      setD((x) => ({ ...x, studentName: o.lastStudent.name, studentGroup: o.lastStudent.group }));
      if (o.methods.length) setMethod(o.methods[0].id);
    }).catch(() => setLoadErr(true));
  }, []);

  // Qadamlar ro'yxati foydalanuvchiga qarab (admin: ism-guruh yo'q; titul to'liq bo'lsa so'ralmaydi)
  const steps = useMemo(() => {
    if (!opts) return [];
    const s = ["topic", "count", "lang"];
    if (opts.needsStudent) s.push("student");
    if (opts.missingProfile.length) s.push("title");
    s.push("content", "summary");
    return s;
  }, [opts]);
  const cur = steps[step];

  const back = () => { if (step > 0) { setErrors({}); setStep(step - 1); } else onClose(); };
  useEffect(() => setBackButton(back), [step, steps]);

  const set = (k, v) => { setD((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  const min = workType === "mustaqil" ? opts?.limits.minPages : opts?.limits.minSlides;
  const max = workType === "mustaqil" ? opts?.limits.maxPages : opts?.limits.maxSlides;

  // Har qadamda o'sha qadam maydonlarini tekshiramiz (server ham baribir tekshiradi)
  const check = () => {
    const e = {};
    if (cur === "topic" && d.topic.trim().length < 3) e.topic = "Mavzu juda qisqa. To'liqroq yozing.";
    if (cur === "count" && !(Number.isInteger(d.count) && d.count >= min && d.count <= max)) e.count = min + "–" + max + " oralig'ida son tanlang";
    if (cur === "student") {
      if (d.studentName.trim().length < 3) e.studentName = "F.I.Sh. ni to'liq yozing";
      if (!d.studentGroup.trim()) e.studentGroup = "Guruhingizni yozing";
    }
    if (cur === "title") {
      for (const k of opts.missingProfile) {
        const v = (profileVals[k] || "").trim();
        if (!v) e[k] = "To'ldiring yoki «-» qo'ying";
        else if (!/^[-–—]+$/.test(v) && v.length < 2) e[k] = "Kamida 2 ta harf yozing yoki «-» qo'ying";
      }
    }
    if (cur === "content" && contentMode !== "ai" && d.contentText.trim().length < 20) e.contentText = "Kontent juda qisqa. Ko'proq matn kiriting.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const draft = () => ({ ...d, contentText: contentMode === "ai" ? "" : d.contentText });

  const next = async () => {
    if (!check()) { notify("error"); return; }
    haptic();
    if (cur === "title") {
      setBusy(true);
      try {
        const r = await api.saveProfile(profileVals);
        setOpts((o) => ({ ...o, missingProfile: o.missingProfile.filter((k) => !r.profile[k]) }));
      } catch (e) {
        setBusy(false);
        if (e.data && e.data.errors) { setErrors(e.data.errors); return; }
        return showAlert("Saqlab bo'lmadi. Qayta urinib ko'ring.");
      }
      setBusy(false);
    }
    if (steps[step + 1] === "summary") {
      setBusy(true);
      try {
        const q = await api.quote(draft());
        if (!q.ok) { setErrors(q.errors); setBusy(false); return showAlert(Object.values(q.errors)[0]); }
        setAmount(q.amount);
      } catch (_) { setBusy(false); return showAlert("Narxni hisoblab bo'lmadi. Internetni tekshiring."); }
      setBusy(false);
    }
    setStep(step + 1);
  };

  // Summa inPAY chegarasidan kichik bo'lsa boshqa usul tanlanadi
  useEffect(() => {
    if (!opts || amount == null) return;
    const m = opts.methods.find((x) => x.id === method);
    if (m && m.min && amount < m.min) {
      const alt = opts.methods.find((x) => !x.min || amount >= x.min);
      setMethod(alt ? alt.id : null);
    }
  }, [amount]);

  const pickFile = async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return showAlert("Fayl juda katta (eng ko'pi 15 MB).");
    setBusy(true);
    try {
      const r = await api.uploadContent(f);
      set("contentText", r.text);
      notify("success");
    } catch (e) {
      notify("error");
      showAlert(e.status === 415 ? "Faqat .docx, .txt yoki .pdf fayl." : "Fayldan matn topilmadi. Boshqa fayl tanlang yoki matnni yozing.");
    } finally { setBusy(false); }
  };

  const submit = async () => {
    const free = opts.isFree;
    if (!free && !method) return showAlert("To'lov usulini tanlang.");
    setBusy(true);
    try {
      const r = await api.createOrder(draft(), free ? undefined : method);
      notify("success");
      if (r.payment.kind === "inpay") openLink(r.payment.checkoutUrl);
      onCreated(r.orderId);
    } catch (e) {
      notify("error");
      const code = e.data && e.data.error;
      const msg = {
        profile_missing: "Titul ma'lumotlari to'liq emas. «Ma'lumotlarim» bo'limida to'ldiring.",
        method_unavailable: "Bu to'lov usuli hozir o'chirilgan. Boshqasini tanlang.",
        amount_too_small: "inPAY orqali eng kam to'lov " + fmt(e.data && e.data.min) + " so'm. Boshqa usulni tanlang.",
        payment_failed: "inPAY hozir javob bermadi. Birozdan keyin urinib ko'ring yoki karta orqali to'lang.",
        too_many_requests: "Juda ko'p urinish. Bir daqiqadan keyin qayta urinib ko'ring.",
        invalid: e.data && e.data.errors ? Object.values(e.data.errors)[0] : "Ma'lumotlarni tekshiring.",
      }[code] || "Buyurtma yaratilmadi. Qayta urinib ko'ring.";
      showAlert(msg);
    } finally { setBusy(false); }
  };

  if (loadErr) return <div className="screen"><h2>{w.icon} {w.name}</h2><p className="hint">Ma'lumotlarni yuklab bo'lmadi. Ilovani qayta oching.</p></div>;
  if (!opts) return <div className="center"><div className="spinner" /></div>;
  if (!opts.isFree && !opts.methods.length)
    return <div className="screen"><h2>{w.icon} {w.name}</h2><p className="hint">Hozir to'lov usullari yoqilmagan. Admin bilan bog'laning.</p></div>;

  const langName = (opts.languages.find((l) => l.code === d.language) || {}).name;
  const fieldName = (k) => (me.profileFields.find((f) => f.key === k) || { name: k }).name;

  return (
    <div className="screen">
      <div className="wizard-head">
        <h2>{w.icon} {w.name}</h2>
        <span className="hint">{step + 1} / {steps.length}</span>
      </div>
      <div className="wizard-bar"><div style={{ width: ((step + 1) / steps.length) * 100 + "%" }} /></div>

      {cur === "topic" && (
        <Section title="Mavzuni yozing">
          <textarea className="input" rows={3} maxLength={300} autoFocus value={d.topic}
            placeholder="Masalan: Quyosh energiyasidan foydalanish" onChange={(e) => set("topic", e.target.value)} />
          <Err text={errors.topic} />
        </Section>
      )}

      {cur === "count" && (
        <Section title={"Necha " + w.unit + "?"}>
          <div className="chips">
            {PRESETS[workType].filter((n) => n >= min && n <= max).map((n) => (
              <button key={n} className={"chip" + (d.count === n ? " on" : "")} onClick={() => set("count", n)}>{n}</button>
            ))}
          </div>
          <label className="field-label">Boshqa son ({min}–{max})</label>
          <input className="input" type="number" inputMode="numeric" min={min} max={max} value={d.count ?? ""}
            onChange={(e) => set("count", e.target.value === "" ? null : parseInt(e.target.value, 10))} />
          {!opts.isFree && d.count >= min && d.count <= max && (
            <p className="hint top">Taxminiy narx: {fmt((workType === "mustaqil" ? me.prices.pageBase + me.prices.perPage * d.count : me.prices.slideBase + me.prices.perSlide * d.count))} {opts.currency}</p>
          )}
          <Err text={errors.count} />
        </Section>
      )}

      {cur === "lang" && (
        <Section title={w.name + " tili"}>
          <div className="options">
            {opts.languages.map((l) => (
              <button key={l.code} className={"option" + (d.language === l.code ? " on" : "")} onClick={() => set("language", l.code)}>
                <span>{{ uz: "🇺🇿", ru: "🇷🇺", en: "🇬🇧" }[l.code]} {l.name[0].toUpperCase() + l.name.slice(1)}</span>
                {d.language === l.code && <span className="tick">✓</span>}
              </button>
            ))}
          </div>
        </Section>
      )}

      {cur === "student" && (
        <Section title="Titulga yoziladigan ma'lumot">
          <label className="field-label">F.I.Sh.</label>
          <input className="input" value={d.studentName} placeholder="Toshmatov Jasur Hamidovich" onChange={(e) => set("studentName", e.target.value)} />
          <Err text={errors.studentName} />
          <label className="field-label top">Guruh</label>
          <input className="input" value={d.studentGroup} placeholder="21-MTI-1" onChange={(e) => set("studentGroup", e.target.value)} />
          <Err text={errors.studentGroup} />
        </Section>
      )}

      {cur === "title" && (
        <Section title="Titul sahifa uchun">
          <p className="hint">Bir marta so'raladi va saqlanadi. Kerak bo'lmasa «-» qo'ying.</p>
          {opts.missingProfile.map((k) => (
            <div key={k} className="stack">
              <label className="field-label">{fieldName(k)}</label>
              <input className="input" value={profileVals[k] || ""} onChange={(e) => { setProfileVals((p) => ({ ...p, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); }} />
              <Err text={errors[k]} />
            </div>
          ))}
        </Section>
      )}

      {cur === "content" && (
        <Section title="Kontent">
          <div className="options">
            {[["ai", "🤖 AI mavzudan o'zi yozsin"], ["text", "✍️ Matnni o'zim yozaman"], ["file", "📎 Fayl yuklayman (.docx, .txt, .pdf)"]].map(([k, label]) => (
              <button key={k} className={"option" + (contentMode === k ? " on" : "")} onClick={() => { setContentMode(k); setErrors({}); }}>
                <span>{label}</span>{contentMode === k && <span className="tick">✓</span>}
              </button>
            ))}
          </div>
          {contentMode === "text" && (
            <textarea className="input top" rows={7} value={d.contentText} placeholder="Ma'ruza matni yoki asosiy fikrlar..."
              onChange={(e) => set("contentText", e.target.value)} />
          )}
          {contentMode === "file" && (
            <div className="top">
              <input ref={fileRef} type="file" accept=".docx,.txt,.pdf,.md" hidden onChange={pickFile} />
              <button className="btn ghost wide" disabled={busy} onClick={() => fileRef.current && fileRef.current.click()}>
                {busy ? "O'qilmoqda..." : d.contentText ? "Boshqa fayl tanlash" : "Fayl tanlash"}
              </button>
              {d.contentText && <p className="ok-text top">✅ {fmt(d.contentText.length)} belgi matn olindi</p>}
            </div>
          )}
          <Err text={errors.contentText} />
        </Section>
      )}

      {cur === "summary" && (
        <>
          <Section title="Buyurtma">
            <dl className="summary">
              <dt>Mavzu</dt><dd>{d.topic.trim()}</dd>
              <dt>Hajm</dt><dd>{d.count} {w.unit}, {w.file}</dd>
              <dt>Til</dt><dd>{langName}</dd>
              {opts.needsStudent && <><dt>Talaba</dt><dd>{d.studentName.trim()} — {d.studentGroup.trim()}</dd></>}
              <dt>Kontent</dt><dd>{contentMode === "ai" ? "AI yaratadi" : "yuklangan (" + fmt(d.contentText.length) + " belgi)"}</dd>
            </dl>
            <div className="total">{opts.isFree ? "🎁 Bepul" : <>Narx: <b>{fmt(amount)} {opts.currency}</b></>}</div>
          </Section>
          {!opts.isFree && (
            <Section title="To'lov usuli">
              <div className="options">
                {opts.methods.map((m) => {
                  const tooSmall = m.min && amount < m.min;
                  return (
                    <button key={m.id} disabled={tooSmall} className={"option" + (method === m.id ? " on" : "")} onClick={() => setMethod(m.id)}>
                      <span>{m.id === "manual" ? "💳 " : "⚡ "}{m.label}{tooSmall ? " (eng kami " + fmt(m.min) + ")" : ""}</span>
                      {method === m.id && <span className="tick">✓</span>}
                    </button>
                  );
                })}
              </div>
              <p className="hint top">{method === "inpay" ? "To'lov sahifasi ochiladi. To'lov o'tgach ish avtomatik tayyorlanadi." : "Karta raqami ko'rsatiladi. O'tkazib, chek rasmini shu yerga yuklaysiz."}</p>
            </Section>
          )}
        </>
      )}

      <button className="btn wide" disabled={busy} onClick={cur === "summary" ? submit : next}>
        {busy ? "Kuting..." : cur === "summary" ? (opts.isFree ? "Tayyorlashni boshlash" : method === "inpay" ? "To'lovga o'tish" : "Buyurtma berish") : "Keyingi"}
      </button>
    </div>
  );
}

function Section({ title, children }) {
  return <section className="section"><div className="section-title">{title}</div>{children}</section>;
}
function Err({ text }) { return text ? <div className="field-error">{text}</div> : null; }
