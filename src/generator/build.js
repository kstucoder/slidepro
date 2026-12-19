// src/generator/build.js
// Taqdimotni qurish: spec (JSON) -> .pptx fayl. Hamda mavzudan generatsiya.

const { orgLine, pickLabel } = require("../profile");
const fs = require("fs");
const path = require("path");
const pptxgen = require("pptxgenjs");

const { getPalette } = require("./theme");
const { generateAll, iconPath } = require("./icons");
const { render } = require("./layouts");
const { labels, LABELS } = require("./i18n");
const { generateSpec, ensureStructure } = require("./llm");
const { generateSpecParallel } = require("./llm2");

const ICONS_DIR = path.join(__dirname, "..", "..", "icons");

function paletteColors(t) {
  return [...new Set([t.primary, t.secondary, t.accent, t.good, t.bad, t.dark, "FFFFFF"])];
}

async function ensureIcons(t) {
  await generateAll(ICONS_DIR, paletteColors(t));
}

function makeCtx(t) {
  return {
    t,
    icon: (name, color) => {
      const safeColor = (color || t.secondary).replace("#", "");
      const p = iconPath(ICONS_DIR, name, safeColor);
      if (!fs.existsSync(p)) return iconPath(ICONS_DIR, name, t.secondary);
      return p;
    },
  };
}

// spec -> .pptx faylga yozish
async function buildPresentation(spec, outFile) {
  const palName = spec.palette || "ocean";
  const t = getPalette(palName);
  await ensureIcons(t);

  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE";
  pres.author = "Sessiya Yordamchi";
  pres.title = spec.docTitle || (spec.slides && spec.slides[0] && spec.slides[0].title) || "Taqdimot";

  const ctx = makeCtx(t);
  spec.slides.forEach((sd, i) => {
    sd.number = i + 1;
    const slide = pres.addSlide();
    render(pres, slide, sd, ctx);
  });

  await pres.writeFile({ fileName: outFile });
  return outFile;
}

// mavzu (+ ixtiyoriy kontent) -> 2-bosqichli PARALLEL LLM -> spec -> .pptx
// Pass1: outline (aniq N slayd), Pass2: har slayd parallel to'liq kontent
async function generatePresentation({ topic, slides, sourceContent, extra, palette, language, studentName, studentGroup, titleInfo, noTitle = false, llm, outFile, onProgress }) {
  const L = labels(language);
  const { spec, usedProvider } = await generateSpecParallel({
    topic, slides, sourceContent, language, studentName, studentGroup, noTitle,
    provider: (llm && llm.provider) || "anthropic",
    anthropicKey: llm && llm.anthropicKey,
    anthropicModel: (llm && llm.anthropicModel) || process.env.MODEL || "claude-sonnet-4-6",
    openaiKey: llm && llm.openaiKey,
    openaiModel: (llm && llm.openaiModel) || process.env.OPENAI_MODEL || "gpt-4o",
    onProgress,
  });

  // Tuzilma kafolati: titul + reja + xulosa + adabiyotlar qo'shiladi
  ensureStructure(spec, topic, language);

  if (palette) spec.palette = palette;
  if (!spec.slides || !Array.isArray(spec.slides) || spec.slides.length === 0) {
    throw new Error("Yaroqsiz spec: 'slides' massivi topilmadi.");
  }

  if (noTitle) {
    // Admin/bepul foydalanuvchi: titul slaydi yaratilmaydi (taqdimot reja slaydidan boshlanadi)
    removeTitleSlide(spec);
  } else {
    // Titul slaydiga joriy yil va talaba ma'lumotlarini majburiy o'rnatish
    const titleSlide = spec.slides.find((s) => s.layout === "title");
    if (titleSlide) applyTitleInfo(titleSlide, { studentName, studentGroup, titleInfo, L });
  }

  if (onProgress) { try { await onProgress(90, "PowerPoint fayli yig'ilmoqda..."); } catch (_) {} }
  await buildPresentation(spec, outFile);
  return { outFile, slideCount: spec.slides.length, palette: spec.palette || "ocean", usedProvider };
}

// Titulsiz taqdimot: titul slayd(lar)i olib tashlanadi, qolgan tartib o'zgarmaydi
function removeTitleSlide(spec) {
  const t = (spec.slides || []).find((s) => s && s.layout === "title");
  if (t && t.title) spec.docTitle = t.title;   // fayl xossalaridagi nom uchun
  spec.slides = (spec.slides || []).filter((s) => s && s.layout !== "title");
  return spec;
}

// Titul slaydi: universitet/fakultet/kafedra tepada, talaba va o'qituvchi pastda,
// shahar va yil o'ng burchakda. Bo'sh maydon chiqmaydi. AI yozgan org/fakultet
// (taxminiy bo'lishi mumkin) foydalanuvchi ma'lumoti bilan almashtiriladi.
function applyTitleInfo(slide, { studentName, studentGroup, titleInfo, L }) {
  const t = titleInfo || {};
  const year = String(new Date().getFullYear());
  const lab = (v, k) => pickLabel(v, L[k], { uz: LABELS.uz[k], ru: LABELS.ru[k] });
  slide.org = orgLine(t.university, "university", lab(t.university, "university"));
  const fac = orgLine(t.faculty, "faculty", lab(t.faculty, "faculty"), { upper: false });
  const dep = orgLine(t.department, "department", lab(t.department, "department"), { upper: false });
  slide.faculty = [fac, dep].filter(Boolean).join(" · ");
  const meta = [];
  if (studentName) meta.push({ label: L.student, value: studentName });
  if (studentGroup) meta.push({ label: L.group, value: studentGroup });
  if (t.teacher) meta.push({ label: L.teacher, value: t.teacher });
  if (meta.length) slide.meta = meta;
  slide.date = t.city ? String(t.city).trim() + " — " + year : year;
  return slide;
}

module.exports = { buildPresentation, generatePresentation, ensureIcons, ICONS_DIR, applyTitleInfo, removeTitleSlide };
