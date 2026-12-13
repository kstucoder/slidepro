import React, { useState } from "react";
import { api } from "../api.js";
import { notify } from "../tg.js";
import { Icon } from "../icons.jsx";
import { SectionHead } from "../ui.jsx";

const EXAMPLES = {
  university: "Masalan: Qarshi davlat texnika universiteti",
  faculty: "Masalan: Energetika fakulteti",
  department: "Masalan: Avtomatika kafedrasi",
  teacher: "Masalan: Karimov A.B.",
  city: "Masalan: Qarshi",
};
const isSkip = (v) => /^[-–—]+$/.test(String(v || "").trim());

export default function Profile({ me, onSaved }) {
  const [values, setValues] = useState(() => ({ ...me.profile }));
  const [errors, setErrors] = useState({});
  const [state, setState] = useState("idle"); // idle | saving | saved | error

  const changed = me.profileFields.some((f) => (values[f.key] || "") !== (me.profile[f.key] || ""));
  const initials = (me.user.firstName || "S").slice(0, 1).toUpperCase();

  const save = async () => {
    setState("saving");
    setErrors({});
    try {
      const r = await api.saveProfile(values);
      setValues({ ...r.profile });
      onSaved(r.profile);
      setState("saved");
      notify("success");
    } catch (e) {
      if (e.data && e.data.errors) setErrors(e.data.errors);
      setState("error");
      notify("error");
    }
  };

  return (
    <div className="screen">
      <div className="top-row">
        <div><p className="eyebrow">Profil</p><h1 className="title">{me.user.firstName || "Ma'lumotlarim"}</h1></div>
        <span className="avatar">{initials}</span>
      </div>

      <section className="section">
        <SectionHead title="Titul varag'i" tag="opt" />
        <div className="card stack">
          {me.profileFields.map((f) => (
            <label className="field" key={f.key}>
              <span className="field-label">{f.name}</span>
              <input className={"input" + (errors[f.key] ? " err" : "")} value={isSkip(values[f.key]) ? "" : values[f.key] || ""}
                placeholder={EXAMPLES[f.key] || ""} maxLength={120}
                onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setState("idle"); }} />
              {errors[f.key] && <span className="field-error">{errors[f.key]}</span>}
            </label>
          ))}
          <span className="field-help">Taqdimot titulida va mustaqil ish muqovasida chiqadi. Bo'sh maydon titulda ko'rinmaydi.</span>
        </div>
      </section>

      <button className="btn" disabled={!changed || state === "saving"} onClick={save}>
        {state === "saving" ? "Saqlanmoqda..." : "Saqlash"}
      </button>
      {state === "saved" && <span className="saved-note" style={{ justifyContent: "center" }}><Icon name="check" size={14} stroke={2.6} />Saqlandi. Botdagi «Ma'lumotlarim» ham shuni ko'rsatadi.</span>}
      {state === "error" && !Object.keys(errors).length && <p className="err-text">Saqlab bo'lmadi, qayta urinib ko'ring.</p>}
    </div>
  );
}
