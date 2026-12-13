import React, { useState } from "react";
import { api } from "../api.js";
import { notify } from "../tg.js";

const EXAMPLES = {
  university: "Qarshi davlat texnika universiteti",
  faculty: "Energetika fakulteti",
  department: "Avtomatika va boshqaruv kafedrasi",
  teacher: "Karimov A.B.",
  city: "Qarshi",
};

export default function Profile({ me, onSaved }) {
  const [values, setValues] = useState(() => ({ ...me.profile }));
  const [errors, setErrors] = useState({});
  const [state, setState] = useState("idle"); // idle | saving | saved | error

  const changed = me.profileFields.some((f) => (values[f.key] || "") !== (me.profile[f.key] || ""));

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
      <h2>Ma'lumotlarim</h2>
      <p className="hint">Taqdimot titulida va mustaqil ish muqovasida chiqadi. Kerak bo'lmagan maydonga "-" yozing.</p>
      <div className="form">
        {me.profileFields.map((f) => (
          <label className="field" key={f.key}>
            <span className="field-label">{f.icon} {f.name}</span>
            <input
              value={values[f.key] || ""}
              placeholder={EXAMPLES[f.key] || ""}
              maxLength={120}
              onChange={(e) => { setValues({ ...values, [f.key]: e.target.value }); setState("idle"); }}
            />
            {errors[f.key] && <span className="field-error">{errors[f.key]}</span>}
          </label>
        ))}
      </div>
      <button className="btn wide" disabled={!changed || state === "saving"} onClick={save}>
        {state === "saving" ? "Saqlanmoqda..." : "Saqlash"}
      </button>
      {state === "saved" && <p className="ok-text">Saqlandi ✅ Botdagi "👤 Ma'lumotlarim" ham shu ma'lumotni ko'rsatadi.</p>}
      {state === "error" && !Object.keys(errors).length && <p className="err-text">Saqlab bo'lmadi, qayta urinib ko'ring.</p>}
    </div>
  );
}
