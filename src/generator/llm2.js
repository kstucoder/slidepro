// src/generator/llm2.js
// Taqdimot uchun 2 bosqichli PARALLEL generatsiya:
//   Pass 1: outline (AYNAN N ta mazmunli slayd rejasi)
//   Pass 2: har bir slayd PARALLEL to'liq kontent
// Bu aniq slayd sonini VA har slaydda to'liq sifatli kontentni kafolatlaydi.

const anthropic = require("./anthropic");
const openai = require("./openai");
const {
  outlineSystemPrompt, outlineUserPrompt, parseOutline,
  slideSystemPrompt, slideUserPrompt, parseSlide,
} = require("./prompt2");
const { labels } = require("./i18n");
const lang = require("../lang-check");

// Bitta so'rov + javobni o'qish; xato yoki buzuq JSON bo'lsa yana bir marta urinadi.
// Qo'shimcha so'rov faqat xato bo'lgandagina ketadi (xarajat oshmaydi).
async function callParsed(args, parse, attempts) {
  let lastErr;
  for (let a = 0; a < (attempts || 2); a++) {
    try {
      const r = await call(args);
      return { value: parse(r.text), provider: r.provider };
    } catch (e) {
      lastErr = e;
      console.warn("[taqdimot] urinish " + (a + 1) + " xato: " + e.message);
    }
  }
  throw lastErr;
}

// Provayder tartibi (failover)
function providerOrder(provider, cfg) {
  const order = provider === "openai" ? ["openai"]
    : provider === "anthropic" ? ["anthropic"] : ["anthropic", "openai"];
  return order.filter(p => (p === "anthropic" && cfg.anthropicKey) || (p === "openai" && cfg.openaiKey));
}

// Bitta LLM chaqiruv (failover bilan)
async function call({ system, user, provider, cfg, maxTokens }) {
  const avail = providerOrder(provider, cfg);
  if (!avail.length) throw new Error("LLM kalit topilmadi.");
  const errs = [];
  for (const name of avail) {
    try {
      if (name === "anthropic") {
        return { text: await anthropic.generate({ system, user, apiKey: cfg.anthropicKey, model: cfg.anthropicModel, maxTokens }), provider: name };
      } else {
        return { text: await openai.generate({ system, user, apiKey: cfg.openaiKey, model: cfg.openaiModel, maxTokens }), provider: name };
      }
    } catch (e) { errs.push(name + ": " + e.message); }
  }
  throw new Error(errs.join(" | "));
}

// 2-bosqichli parallel spec generatsiya
async function generateSpecParallel({ topic, slides, sourceContent, language, studentName, studentGroup, noTitle = false, provider, anthropicKey, anthropicModel, openaiKey, openaiModel, onProgress }) {
  const progress = (pct, phase) => { try { if (onProgress) Promise.resolve(onProgress(pct, phase)).catch(() => {}); } catch (_) {} };
  const L = labels(language);
  const cfg = { anthropicKey, anthropicModel, openaiKey, openaiModel };
  // ensureStructure 3 ta slayd qo'shadi: titul + reja(agenda) + adabiyotlar(references)
  // Xulosa esa mazmunli slaydlar qatorida bo'ladi (outline uni ham yaratadi)
  // Titulsiz taqdimotda (admin/bepul foydalanuvchi) titul slaydi o'rniga bitta mazmunli slayd ko'proq
  const contentSlides = Math.max(2, slides - (noTitle ? 2 : 3));

  // ── PASS 1: OUTLINE ─────────────────────────────────────
  console.log("[taqdimot] 1-pass: outline (" + contentSlides + " mazmunli slayd)...");
  progress(5, "Reja tuzilmoqda...");
  const o = await callParsed({
    system: outlineSystemPrompt(),
    user: outlineUserPrompt({ topic, contentSlides, sourceContent, language }),
    provider, cfg, maxTokens: 2000,
  }, parseOutline, 2);
  let usedProvider = o.provider;
  let outline = o.value;

  // Til tekshiruvi (dastur o'zi, bepul): rus/ingliz taqdimotda sarlavhalar o'zbekcha chiqsa,
  // rejani faqat bir marta qayta so'raymiz.
  if (outlineWrongLang(outline, language)) {
    console.warn("[taqdimot] reja tanlangan tilda emas, qayta so'ralmoqda (" + language + ")");
    try {
      const o2 = await callParsed({
        system: outlineSystemPrompt(),
        user: lang.rule(language, topic) + "\n\n" + outlineUserPrompt({ topic, contentSlides, sourceContent, language }),
        provider, cfg, maxTokens: 2000,
      }, parseOutline, 1);
      if (!outlineWrongLang(o2.value, language) || lang.foreign(outlineTexts(o2.value), language).share < lang.foreign(outlineTexts(outline), language).share) {
        outline = o2.value; usedProvider = o2.provider;
      }
    } catch (e) { console.warn("[taqdimot] reja qayta so'rovi xato: " + e.message); }
  }
  let outlineSlides = Array.isArray(outline.slides) ? outline.slides : [];

  // Outline aniq songa keltirish (LLM 1-2 ta adashishi mumkin)
  if (outlineSlides.length > contentSlides) {
    outlineSlides = outlineSlides.slice(0, contentSlides);
  } else while (outlineSlides.length < contentSlides) {
    // Kam bo'lsa — oxirgi mavzuni davom ettiruvchi slayd qo'shamiz (lekin alohida kontent oladi)
    const idx = outlineSlides.length + 1;
    const LAYOUTS = ["feature-grid", "metrics", "objectives", "steps", "layers", "split-list", "dual-column"];
    outlineSlides.push({
      n: idx,
      title: topic + " — " + L.extra,
      layout: LAYOUTS[outlineSlides.length % LAYOUTS.length],
      brief: topic + " " + L.extraBrief,
    });
  }
  outlineSlides.forEach((s, i) => { s.n = i + 1; });
  console.log("[taqdimot] outline: " + outlineSlides.length + " slayd: " + outlineSlides.map(s => s.layout).join(", "));

  // ── PASS 2: HAR SLAYD PARALLEL ──────────────────────────
  console.log("[taqdimot] 2-pass: " + outlineSlides.length + " slayd parallel...");
  const slTotal = outlineSlides.length || 1;
  let slDone = 0;
  const slideDone = () => { slDone++; progress(20 + Math.round(65 * slDone / slTotal), `Slaydlar yozilmoqda (${slDone}/${slTotal})...`); };
  progress(20, `Slaydlar yozilmoqda (0/${slTotal})...`);

  // Agar biror matnda qolgan placeholder bo'lsa tozalash
  const PLACEHOLDER_RE = /^(karta|panel|element|tavsif|kirish|maqsad|qadam|xususiyat|qatlam|band|bosqich|ustun|ko'rsatkich)\s*\d+$/i;
  function cleanPlaceholders(obj) {
    if (!obj || typeof obj !== "object") return;
    Object.keys(obj).forEach(k => {
      const v = obj[k];
      if (typeof v === "string" && PLACEHOLDER_RE.test(v.trim())) {
        obj[k] = "";  // Bo'sh qoldiramiz — layout o'zi yashiradi
      } else if (typeof v === "object") {
        cleanPlaceholders(v);
      }
    });
  }
  const results = await Promise.allSettled(
    outlineSlides.map(slide =>
      callParsed({
        system: slideSystemPrompt(),
        user: slideUserPrompt({ slide, outline, topic, language, sourceContent }),
        provider, cfg, maxTokens: 2000,
      }, parseSlide, 2).then(async r => {
        let parsed = r.value;
        // Slayd matni tanlangan tilda emas bo'lsa, faqat shu slaydni bir marta qayta so'raymiz
        if (lang.isWrong(lang.stringsOf(parsed), language)) {
          console.warn("[taqdimot] slayd #" + slide.n + " tanlangan tilda emas, qayta so'ralmoqda");
          try {
            const r2 = await callParsed({
              system: slideSystemPrompt(),
              user: lang.rule(language, topic) + "\n\n" + slideUserPrompt({ slide, outline, topic, language, sourceContent }),
              provider, cfg, maxTokens: 2000,
            }, parseSlide, 1);
            if (lang.foreign(lang.stringsOf(r2.value), language).share < lang.foreign(lang.stringsOf(parsed), language).share) parsed = r2.value;
          } catch (e) { console.warn("[taqdimot] slayd qayta so'rovi xato: " + e.message); }
        }
        cleanPlaceholders(parsed);
        parsed.layout = slide.layout;
        if (!parsed.title) parsed.title = slide.title;
        slideDone();
        return parsed;
      }, e => { slideDone(); throw e; })
    )
  );

  const contentSpecs = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value) {
      contentSpecs.push(r.value);
    } else {
      console.warn("[taqdimot] slayd #" + (i + 1) + " xato:", r.reason?.message);
      // Ikki urinishdan keyin ham xato — outline tavsifidan ro'yxatli slayd yasaymiz
      contentSpecs.push(fallbackSlide(outlineSlides[i]));
    }
  });

  // Spec yig'ish (ensureStructure titul/reja/xulosa/adabiyotlarni qo'shadi)
  const spec = {
    palette: outline.palette || "ocean",
    title: outline.title || topic,
    slides: contentSpecs,
    // Outline'dan haqiqiy APA adabiyotlarni references slaydiga uzatamiz
    references: Array.isArray(outline.references) ? outline.references : [],
  };

  console.log("[taqdimot] " + contentSpecs.length + " mazmunli slayd tayyor");
  return { spec, usedProvider };
}

// Reja (outline) dagi tilni tekshiriladigan matnlar
function outlineTexts(outline) {
  const sl = Array.isArray(outline && outline.slides) ? outline.slides : [];
  return [outline && outline.title].concat(sl.map((x) => x && x.title), sl.map((x) => x && x.brief)).filter(Boolean);
}
function outlineWrongLang(outline, language) {
  return lang.isWrong(outlineTexts(outline), language);
}

// AI slaydni bera olmaganda: bitta bo'sh karta emas, tavsifdan tuzilgan ro'yxat.
function fallbackSlide(s) {
  if (s.layout === "conclusion") {
    return { layout: "conclusion", title: s.title, summary: s.brief || s.title, points: [] };
  }
  const parts = String(s.brief || s.title || "")
    .split(/(?<=[.!?;])\s+|,\s+/).map((x) => x.trim().replace(/[.;,]$/, "")).filter((x) => x.length > 3);
  return {
    layout: "split-list", title: s.title, icon: "list",
    intro: s.brief || "",
    items: (parts.length ? parts : [s.title]).slice(0, 5).map((text) => ({ text })),
  };
}

module.exports = { generateSpecParallel, fallbackSlide, outlineWrongLang };
