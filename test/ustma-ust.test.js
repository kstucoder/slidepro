// Taqdimotda matnlar ustma-ust tushmasligi (760-buyurtma, rus tili, uzun satrlar).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const JSZip = require("jszip");

const { buildPresentation } = require("../src/generator/build");
const { fitText, fits, countLines } = require("../src/generator/textfit");
const { textWidthEm } = require("../src/generator/fontmetrics");

const S760 = () => JSON.parse(JSON.stringify(require("./fixtures/taqdimot-760")));
const SPEC = () => JSON.parse(JSON.stringify(require("./fixtures/taqdimot-spec")));
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "uu-"));
const EMU = 914400;

// Uzun ruscha matn bilan barcha maydonlarni to'ldirish (stress)
const RU = "Согласованность распределений и проверка сдвига признаков после кодирования данных с контролем качества воспроизводимости преобразований между обучением валидацией и продакшеном модели";
const KEEP = new Set(["layout", "icon", "palette", "color", "type", "values", "formatCode", "unit", "num", "value"]);
function longify(v, k) {
  if (Array.isArray(v)) return v.map((x) => longify(x, k));
  if (v && typeof v === "object") { const o = {}; for (const [kk, vv] of Object.entries(v)) o[kk] = KEEP.has(kk) ? vv : longify(vv, k); return o; }
  if (typeof v === "string") { const n = Math.max(12, Math.round(v.length * k)); let s = ""; while (s.length < n) s += (s ? " " : "") + RU; return s.slice(0, n).replace(/\s+\S*$/, ""); }
  return v;
}

// Slayddagi matn qutilari: joy (dyuym) va eng katta shrift
async function textBoxes(file, slideNo) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file(`ppt/slides/slide${slideNo}.xml`).async("string");
  return xml.split("<p:sp>").slice(1).map((sp) => {
    const t = (sp.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((x) => x.slice(5, -6)).join("");
    const off = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/), ext = sp.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
    if (!t.trim() || !off || !ext) return null;
    // Paragraflar "\n" bilan, shrift esa eng katta run bo'yicha
    const paras = sp.split("<a:p>").slice(1).map((pp) => (pp.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((x) => x.slice(5, -6)).join("")).filter((x) => x.length);
    const sz = Math.max(...(sp.match(/ sz="(\d+)"/g) || [' sz="1400"']).map((x) => Number(x.match(/\d+/)[0]) / 100));
    const ls = sp.match(/<a:lnSpc><a:spcPct val="(\d+)"/);
    return { t, text: paras.join("\n"), sz, bold: / b="1"/.test(sp), italic: / i="1"/.test(sp), lsm: ls ? Number(ls[1]) / 100000 : 1,
      x: off[1] / EMU, y: off[2] / EMU, w: ext[1] / EMU, h: ext[2] / EMU };
  }).filter(Boolean);
}

test("kirill harflari shriftning haqiqiy kengligi bilan o'lchanadi", () => {
  const lat = textWidthEm("abcdefghijklmnopqrstuvwxyz", { fontFace: "Calibri" }) / 26;
  const cyr = textWidthEm("абвгдежзийклмнопрстуфхцчшщъыьэюя", { fontFace: "Calibri" }) / 32;
  assert.ok(cyr > lat, "kirill o'rtacha kengroq");
  assert.ok(textWidthEm("Ж", { bold: true }) > textWidthEm("Ж", {}), "qalin harf kengroq");
  // 760 holati: panel satrlari 13 pt da kamida 5 qator egallaydi
  const lines = S760().panel.lines.join("\n");
  assert.ok(countLines(lines, 13, 3.95 * 72, { bold: true }) >= 5);
});

test("runlar eng kichik shriftda ham sig'masa — qisqartiriladi, qutidan chiqmaydi", () => {
  const box = { w: 3.95, h: 1.0, fontFace: "Calibri", fontSize: 18, lineSpacingMultiple: 1.18 };
  const runs = S760().panel.lines.concat(S760().panel.lines).map((l, i, a) => ({ text: l, options: { bold: true, breakLine: i < a.length - 1 } }));
  const r = fitText(runs, box);
  const text = r.content.map((x) => x.text + (x.options.breakLine ? "\n" : "")).join("");
  assert.ok(text.endsWith("…"));
  assert.ok(fits(text, r.opts.fontSize, box, Object.assign({}, box, { bold: true })));
});

test("760: o'ng ustundagi matnlar bir-biriga tegmaydi va kartadan chiqmaydi", async () => {
  const out = path.join(tmpDir(), "s.pptx");
  await buildPresentation({ palette: "ocean", slides: [S760()] }, out);
  const right = (await textBoxes(out, 1)).filter((b) => b.x >= 8.0).sort((a, b) => a.y - b.y);
  assert.ok(right.length >= 6, "panel + natija matnlari bor");
  // Bir xil ustundagi (gorizontal kesishadigan) qutilar vertikal kesishmasin
  for (let i = 0; i < right.length; i++) for (let j = i + 1; j < right.length; j++) {
    const a = right[i], b = right[j];
    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    assert.ok(!(ix > 0.03 && iy > 0.03), `ustma-ust: "${a.t.slice(0, 25)}" va "${b.t.slice(0, 25)}"`);
  }
  for (const b of right) {
    assert.ok(b.y + b.h <= 6.72, `pastdan chiqdi: ${b.t.slice(0, 25)}`);
    const o = { fontFace: "Calibri", bold: b.bold, italic: b.italic, lineSpacingMultiple: b.lsm };
    if (!/\+18%/.test(b.t)) assert.ok(fits(b.text, b.sz, { w: b.w, h: b.h }, o), `qutiga sig'madi: ${b.t.slice(0, 25)}`);
  }
});

// LibreOffice bilan PDF'ga chizib, so'zlar ustma-ust tushmasligini haqiqiy ko'rinishda tekshirish
function hasTool(cmd) { try { execFileSync("sh", ["-c", `command -v ${cmd}`]); return true; } catch (_) { return false; } }
const canRender = !process.env.MUSTAQIL_NO_SOFFICE && hasTool("soffice") && hasTool("pdftotext");

function wordOverlaps(pdf) {
  const x = execFileSync("pdftotext", ["-bbox", pdf, "-"]).toString();
  const hits = [];
  x.split("<page ").slice(1).forEach((p, pi) => {
    const ws = [...p.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => m.slice(1, 5).map(Number).concat(m[5]));
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      const a = ws[i], b = ws[j];
      const ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
      const iy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (ix > 1.5 && iy > 0.35 * Math.min(a[3] - a[1], b[3] - b[1])) hits.push(`${pi + 1}-slayd: ${a[4]} / ${b[4]}`);
    }
  });
  return hits;
}

test("barcha slayd turlari uzun ruscha matnda ham ustma-ust tushmaydi (LibreOffice render)", { skip: !canRender && "soffice yo'q" }, async () => {
  const dir = tmpDir();
  const spec = SPEC();
  spec.slides = spec.slides.map((s) => longify(s, 6)).concat([S760()]);
  const out = path.join(dir, "stress.pptx");
  await buildPresentation(spec, out);
  execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", dir, out], { stdio: "ignore", timeout: 120000 });
  const hits = wordOverlaps(path.join(dir, "stress.pdf"));
  assert.deepStrictEqual(hits, []);
});
