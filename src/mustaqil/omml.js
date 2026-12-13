// src/mustaqil/omml.js
// LaTeX (AI beradigan kichik to'plam) → Word'ning o'z formula formati (OMML).
// Natija Word'da "Tenglama" sifatida ochiladi va tahrir qilinadi.
//
// Ikki bosqich:
//   1) parseLatex(latex) → oddiy AST (testlash va tekshirish oson)
//   2) astToDocx(ast)    → docx kutubxonasining Math* obyektlari
// Tushunilmagan buyruqlar `warnings` ga yoziladi; tuzilma xatosi bo'lsa
// (qavs balansi va h.k.) xato tashlanadi — builder o'shanda eski yo'lga o'tadi.

const {
  Math: DocxMath, MathRun, MathFraction, MathSuperScript, MathSubScript,
  MathSubSuperScript, MathRadical, MathSum, MathIntegral, MathFunction,
  MathRoundBrackets, MathSquareBrackets, MathCurlyBrackets, MathAngledBrackets,
  XmlComponent, XmlAttributeComponent, MathNAryProperties, MathSubScriptElement,
  MathSuperScriptElement, MathBase, MathAccentCharacter,
} = require("docx");

// ─── docx'da yo'q OMML elementlari ──────────────────────────
class ValAttr extends XmlAttributeComponent {
  constructor(o) { super(o); this.xmlKeys = { val: "m:val" }; }
}
class Tag extends XmlComponent {
  constructor(name, children = [], val) {
    super(name);
    if (val !== undefined) this.root.push(new ValAttr({ val }));
    children.forEach((c) => this.root.push(c));
  }
}
class MathText extends XmlComponent {
  constructor(text) { super("m:t"); this.root.push(text); }
}
// Tik (kursivsiz) matn: \text{…}, funksiya nomlari, birliklar
class MathPlainRun extends XmlComponent {
  constructor(text) {
    super("m:r");
    this.root.push(new Tag("m:rPr", [new Tag("m:sty", [], "p")]));
    this.root.push(new MathText(text));
  }
}
// Ustki belgi: x̄, x⃗, x̂ (Word'dagi "Accent")
class MathAccent extends XmlComponent {
  constructor(chr, children) {
    super("m:acc");
    this.root.push(new Tag("m:accPr", [new MathAccentCharacter(chr)]));
    this.root.push(new MathBase(children));
  }
}
// Istalgan n-ar operator: ∏, ∬, ∮ …
class MathNary extends XmlComponent {
  constructor(chr, sub, sup, children) {
    super("m:nary");
    this.root.push(new MathNAryProperties(chr, !!sup, !!sub));
    this.root.push(new MathSubScriptElement(sub || []));
    this.root.push(new MathSuperScriptElement(sup || []));
    this.root.push(new MathBase(children));
  }
}

// ─── belgilar ───────────────────────────────────────────────
const SYMBOLS = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
  zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
  lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ", rho: "ρ",
  varrho: "ϱ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "φ",
  varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈",
  equiv: "≡", sim: "∼", simeq: "≃", propto: "∝", ll: "≪", gg: "≫",
  infty: "∞", partial: "∂", nabla: "∇", forall: "∀", exists: "∃",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", supset: "⊃", cup: "∪",
  cap: "∩", emptyset: "∅", varnothing: "∅",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐",
  leftrightarrow: "↔", Leftrightarrow: "⇔", mapsto: "↦", uparrow: "↑", downarrow: "↓",
  ldots: "…", cdots: "⋯", dots: "…", vdots: "⋮", ddots: "⋱",
  circ: "∘", degree: "°", angle: "∠", perp: "⊥", parallel: "∥", prime: "′",
  ell: "ℓ", hbar: "ℏ", Re: "ℜ", Im: "ℑ", wedge: "∧", vee: "∨", neg: "¬",
  oplus: "⊕", otimes: "⊗", bullet: "•", triangle: "△", square: "□",
  "%": "%", "$": "$", "#": "#", "&": "&", "_": "_", "{": "{", "}": "}",
  "|": "‖", lvert: "|", rvert: "|", vert: "|", Vert: "‖", lVert: "‖", rVert: "‖",
  langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉",
};

const SPACES = { ",": " ", ";": " ", ":": " ", "!": "", quad: "  ", qquad: "    ", " ": " " };

// \sin x kabi funksiyalar
const FUNCTIONS = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
  "sinh", "cosh", "tanh", "coth", "log", "ln", "lg", "exp", "lim", "max", "min",
  "sup", "inf", "det", "arg", "deg", "dim", "gcd", "ker", "Pr", "liminf", "limsup",
]);

const NARY = { sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂" };

// \bar{x} → x + birikuvchi belgi (Word'da to'g'ri ko'rinadi)
const ACCENTS = { bar: "̅", overline: "̅", vec: "⃗", hat: "̂", widehat: "̂", dot: "̇", ddot: "̈", tilde: "̃", widetilde: "̃" };

// E'tiborsiz qoldiriladigan buyruqlar
const IGNORE = new Set(["displaystyle", "textstyle", "limits", "nolimits", "left", "right", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "nonumber", "notag"]);
const TEXTLIKE = new Set(["text", "mathrm", "textrm", "operatorname", "mathit", "mathbf", "textbf", "boldsymbol", "mathsf", "mathcal", "mathbb", "textit", "mbox"]);

const RELATIONS = new Set(["=", "<", ">", "≤", "≥", "≠", "≈", "≡", "∼", "≃", "∝", "→", "⇒", "⇔", "↔", "∈"]);

class LatexParseError extends Error {}

// ─── tokenizer ──────────────────────────────────────────────
function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      const rest = src.slice(i + 1);
      const m = rest.match(/^[A-Za-z]+/);
      if (m) { toks.push({ k: "cmd", v: m[0] }); i += 1 + m[0].length; continue; }
      if (rest.length) { toks.push({ k: "cmd", v: rest[0] }); i += 2; continue; }
      i++; continue;
    }
    if (c === "{" || c === "}" || c === "^" || c === "_" || c === "&") { toks.push({ k: c }); i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c)) {
      const m = src.slice(i).match(/^[0-9]+(?:[.,][0-9]+)?/);
      toks.push({ k: "num", v: m[0] }); i += m[0].length; continue;
    }
    toks.push({ k: "ch", v: c === "*" ? "∗" : c === "-" ? "−" : c === "'" ? "′" : c });
    i++;
  }
  return toks;
}

// ─── parser ─────────────────────────────────────────────────
function parseLatex(latex) {
  const warnings = [];
  const lines = splitLines(cleanSource(latex));
  const out = lines.map((line) => {
    const p = new Parser(tokenize(line), warnings);
    const nodes = p.parseSeq(null);
    if (p.i < p.toks.length) throw new LatexParseError("ortiqcha '}'");
    return mergeRuns(nodes);
  }).filter((l) => l.length > 0);
  if (!out.length) throw new LatexParseError("bo'sh formula");
  return { lines: out, warnings };
}

function cleanSource(latex) {
  let s = String(latex == null ? "" : latex).trim();
  s = s.replace(/^\$\$([\s\S]*)\$\$$/, "$1").replace(/^\$([\s\S]*)\$$/, "$1")
       .replace(/^\\\[([\s\S]*)\\\]$/, "$1").replace(/^\\\(([\s\S]*)\\\)$/, "$1");
  // tenglama muhitlari: \begin{aligned}…\end{aligned} → qatorlarga bo'lamiz
  s = s.replace(/\\(begin|end)\{(aligned|align\*?|equation\*?|gather\*?|split|eqnarray\*?|multline\*?)\}/g, "");
  s = s.replace(/\\label\{[^{}]*\}|\\tag\{[^{}]*\}/g, "");
  return s.trim();
}

function splitLines(s) {
  // \begin{cases}…\end{cases} ichidagi \\ ni bo'lmaslik uchun vaqtincha almashtiramiz
  const protectedCases = s.replace(/\\begin\{cases\}([\s\S]*?)\\end\{cases\}/g,
    (_, body) => "\\begin{cases}" + body.replace(/\\\\/g, "\u0001") + "\\end{cases}");
  return protectedCases.split(/\\\\/).map((l) => l.replace(/\u0001/g, "\\\\").trim()).filter(Boolean);
}

class Parser {
  constructor(toks, warnings) { this.toks = toks; this.i = 0; this.warnings = warnings; }
  peek() { return this.toks[this.i]; }
  next() { return this.toks[this.i++]; }

  // `stop` — qaysi tokengacha o'qish ('}' yoki ')' yoki null = oxirigacha)
  parseSeq(stop) {
    const nodes = [];
    while (this.i < this.toks.length) {
      const t = this.peek();
      if (stop === "}" && t.k === "}") break;
      if (stop && stop !== "}" && t.k === "ch" && t.v === stop) break;
      if (stop && stop.startsWith("\\right") && t.k === "cmd" && t.v === "right") break;
      if (stop === "\\end" && t.k === "cmd" && t.v === "end") break;
      if (t.k === "}") throw new LatexParseError("ortiqcha '}'");
      const atom = this.parseAtom(nodes);
      if (atom === null) continue;
      nodes.push(...this.parseScripts(atom));
    }
    return nodes;
  }

  // {…} yoki bitta atom — argument
  parseArg() {
    const t = this.peek();
    if (!t) throw new LatexParseError("argument yo'q");
    if (t.k === "{") {
      this.next();
      const inner = this.parseSeq("}");
      if (!this.peek() || this.peek().k !== "}") throw new LatexParseError("yopilmagan '{'");
      this.next();
      return mergeRuns(inner);
    }
    const atom = this.parseAtom([]);
    return atom === null ? [] : mergeRuns(atom);
  }

  // \text{…} uchun xom matn
  rawGroup() {
    const t = this.peek();
    if (!t || t.k !== "{") return t ? (this.next(), tokText(t)) : "";
    this.next();
    let depth = 1, s = "";
    while (this.i < this.toks.length) {
      const x = this.next();
      if (x.k === "{") depth++;
      if (x.k === "}") { depth--; if (depth === 0) return s; }
      s += tokText(x, true);
    }
    throw new LatexParseError("yopilmagan '{'");
  }

  parseScripts(atomNodes) {
    let sub = null, sup = null;
    while (this.peek() && (this.peek().k === "^" || this.peek().k === "_")) {
      const k = this.next().k;
      const arg = this.parseArg();
      if (k === "^") sup = sup ? sup.concat(arg) : arg; else sub = sub ? sub.concat(arg) : arg;
    }
    if (!sub && !sup) return atomNodes;
    // n-ar operatorlar chegarasi
    const last = atomNodes[atomNodes.length - 1];
    if (last && last.t === "nary" && !last.body) {
      last.sub = sub; last.sup = sup;
      return atomNodes;
    }
    if (last && last.t === "func" && last.pending) {
      last.name = [{ t: sub && sup ? "subsup" : sub ? "sub" : "sup", base: last.name, sub, sup }];
      return atomNodes;
    }
    // Asos — oxirgi atom (masalan "ab^2" da faqat b)
    const base = atomNodes.length ? [atomNodes[atomNodes.length - 1]] : [{ t: "run", text: "" }];
    const before = atomNodes.slice(0, -1);
    const node = sub && sup ? { t: "subsup", base, sub, sup } : sub ? { t: "sub", base, sub } : { t: "sup", base, sup };
    return [...before, node];
  }

  // bitta atom → node massivi (null = hech narsa)
  parseAtom(prevNodes) {
    const t = this.next();
    switch (t.k) {
      case "num": return [{ t: "run", text: t.v }];
      case "&": return null;
      case "^": case "_": {
        // asossiz daraja: "^{2}" → bo'sh asos
        this.i--;
        return [{ t: "run", text: "" }];
      }
      case "{": {
        const inner = this.parseSeq("}");
        if (!this.peek() || this.peek().k !== "}") throw new LatexParseError("yopilmagan '{'");
        this.next();
        return inner.length ? [{ t: "group", body: mergeRuns(inner) }] : null;
      }
      case "ch": {
        const open = { "(": ")", "[": "]" }[t.v];
        if (open) {
          const save = this.i;
          try {
            const body = this.parseSeq(open);
            const end = this.peek();
            if (end && end.k === "ch" && end.v === open) {
              this.next();
              return [{ t: "brackets", kind: t.v === "(" ? "round" : "square", body: mergeRuns(body) }];
            }
          } catch (e) { if (!(e instanceof LatexParseError)) throw e; }
          this.i = save;
        }
        return [{ t: "run", text: t.v }];
      }
      case "cmd": return this.parseCommand(t.v, prevNodes);
      default: return null;
    }
  }

  parseCommand(name, prevNodes) {
    if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") {
      const num = this.parseArg();
      const den = this.parseArg();
      return [{ t: "frac", num, den }];
    }
    if (name === "sqrt") {
      let deg = null;
      if (this.peek() && this.peek().k === "ch" && this.peek().v === "[") {
        this.next();
        deg = mergeRuns(this.parseSeq("]"));
        this.next();
      }
      return [{ t: "sqrt", body: this.parseArg(), deg }];
    }
    if (NARY[name]) {
      const node = { t: "nary", op: name, sub: null, sup: null, body: null };
      // chegaralar parseScripts'da qo'shiladi; tana — keyingi bog'lovchigacha
      const scripted = this.parseScripts([node]);
      node.body = this.parseNaryBody();
      return scripted;
    }
    if (FUNCTIONS.has(name)) {
      const fn = { t: "func", name: [{ t: "run", text: name, plain: true }], body: null, pending: true };
      this.parseScripts([fn]);
      fn.pending = false;
      fn.body = this.parseFuncBody();
      return [fn];
    }
    if (name === "left") {
      const d = this.next();
      const open = d ? tokText(d) : "(";
      const body = this.parseSeq("\\right");
      if (!this.peek()) throw new LatexParseError("\\right yo'q");
      this.next(); // \right
      const c = this.next();
      const close = c ? tokText(c) : ")";
      return [bracketNode(open, close, mergeRuns(body))];
    }
    if (name === "right") throw new LatexParseError("ortiqcha \\right");
    if (name === "begin") {
      const env = this.rawGroup();
      if (env === "cases") {
        const rows = [];
        let cur = [];
        while (this.peek() && !(this.peek().k === "cmd" && this.peek().v === "end")) {
          const t = this.peek();
          if (t.k === "cmd" && t.v === "\\") { this.next(); rows.push(cur); cur = []; continue; }
          if (t.k === "&") { this.next(); cur.push({ t: "run", text: "  " }); continue; }
          const a = this.parseAtom(cur);
          if (a) cur.push(...this.parseScripts(a));
        }
        rows.push(cur);
        if (!this.peek()) throw new LatexParseError("\\end yo'q");
        this.next(); this.rawGroup();
        const body = [];
        rows.filter((r) => r.length).forEach((r, i) => { if (i) body.push({ t: "run", text: ";  " }); body.push(...r); });
        return [{ t: "brackets", kind: "curly-left", body: mergeRuns(body) }];
      }
      if (env === "pmatrix" || env === "bmatrix" || env === "matrix" || env === "vmatrix") {
        const body = this.parseSeq("\\end");
        this.next(); this.rawGroup();
        return [{ t: "brackets", kind: env === "bmatrix" ? "square" : "round", body: mergeRuns(body) }];
      }
      this.warnings.push(`muhit: ${env}`);
      return null;
    }
    if (name === "end") { this.rawGroup(); return null; }
    if (TEXTLIKE.has(name)) {
      const txt = this.rawGroup();
      const plain = name === "text" || name === "textrm" || name === "mathrm" || name === "operatorname" || name === "mbox";
      return [{ t: "run", text: txt, plain }];
    }
    if (ACCENTS[name]) {
      const arg = this.parseArg();
      return [applyAccent(arg, ACCENTS[name])];
    }
    if (name === "mathrm" || name === "underline") return this.parseArg();
    if (Object.prototype.hasOwnProperty.call(SPACES, name)) return [{ t: "run", text: SPACES[name] }];
    if (IGNORE.has(name)) {
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(SYMBOLS, name)) return [{ t: "run", text: SYMBOLS[name] }];
    if (name === "\\") return null;
    this.warnings.push(`noma'lum buyruq: \\${name}`);
    return [{ t: "run", text: name }];
  }

  // ∑ yoki ∫ tanasi: keyingi yuqori darajali +, −, = gacha
  parseNaryBody() {
    const body = [];
    while (this.i < this.toks.length) {
      const t = this.peek();
      if (t.k === "}" || t.k === "&") break;
      if (t.k === "ch" && (t.v === "+" || t.v === "−" || t.v === ")" || t.v === "]" || RELATIONS.has(t.v)) && body.length) break;
      if (t.k === "cmd" && (t.v === "right" || t.v === "end" || t.v === "\\")) break;
      if (t.k === "cmd" && Object.prototype.hasOwnProperty.call(SYMBOLS, t.v) && RELATIONS.has(SYMBOLS[t.v]) && body.length) break;
      const a = this.parseAtom(body);
      if (a) body.push(...this.parseScripts(a));
    }
    return mergeRuns(body);
  }

  // \sin x, \log_2 (n), \exp{…} — tana bitta atom (skriptlari bilan)
  parseFuncBody() {
    const t = this.peek();
    if (!t || t.k === "}" || t.k === "&") return [];
    if (t.k === "ch" && (RELATIONS.has(t.v) || t.v === "+" || t.v === "−" || t.v === ")" || t.v === ",")) return [];
    if (t.k === "cmd" && (t.v === "right" || t.v === "\\")) return [];
    const a = this.parseAtom([]);
    return a ? mergeRuns(this.parseScripts(a)) : [];
  }
}

function tokText(t, raw) {
  if (!t) return "";
  if (t.k === "cmd") {
    if (Object.prototype.hasOwnProperty.call(SYMBOLS, t.v)) return SYMBOLS[t.v];
    if (Object.prototype.hasOwnProperty.call(SPACES, t.v)) return SPACES[t.v] || "";
    return raw ? t.v : "";
  }
  if (t.k === "num" || t.k === "ch") return t.v === "−" && raw ? "-" : t.v;
  if (t.k === "^" || t.k === "_" || t.k === "&") return raw ? t.k : "";
  return "";
}

function bracketNode(open, close, body) {
  const o = open === "." ? "" : open;
  const c = close === "." ? "" : close;
  if (o === "(" && c === ")") return { t: "brackets", kind: "round", body };
  if (o === "[" && c === "]") return { t: "brackets", kind: "square", body };
  if (o === "{" && c === "}") return { t: "brackets", kind: "curly", body };
  if (o === "⟨" && c === "⟩") return { t: "brackets", kind: "angle", body };
  if (o === "{" && !c) return { t: "brackets", kind: "curly-left", body };
  return { t: "group", body: [{ t: "run", text: o }, ...body, { t: "run", text: c }] };
}

function applyAccent(arg, mark) {
  return { t: "acc", chr: mark, body: arg };
}

// Ketma-ket matn bo'laklarini bitta run qilib birlashtirish
function mergeRuns(nodes) {
  const out = [];
  for (const n of nodes) {
    if (!n) continue;
    if (n.t === "group" && n.body) { out.push(...mergeRuns(n.body)); continue; }
    const last = out[out.length - 1];
    if (n.t === "run" && last && last.t === "run" && !!last.plain === !!n.plain) last.text += n.text;
    else out.push(n.t === "run" ? { ...n } : n);
  }
  return out.filter((n) => !(n.t === "run" && n.text === ""));
}

// AST → oddiy matn (zaxira va tekshiruv uchun)
function flatText(nodes) {
  return (nodes || []).map((n) => {
    switch (n.t) {
      case "run": return n.text;
      case "group": return flatText(n.body);
      case "frac": return `(${flatText(n.num)})/(${flatText(n.den)})`;
      case "sup": return `${flatText(n.base)}^${flatText(n.sup)}`;
      case "sub": return `${flatText(n.base)}_${flatText(n.sub)}`;
      case "subsup": return `${flatText(n.base)}_${flatText(n.sub)}^${flatText(n.sup)}`;
      case "sqrt": return `√(${flatText(n.body)})`;
      case "nary": return `${NARY[n.op]}${n.sub ? "_" + flatText(n.sub) : ""}${n.sup ? "^" + flatText(n.sup) : ""} ${flatText(n.body)}`;
      case "func": return `${flatText(n.name)} ${flatText(n.body)}`;
      case "brackets": return `(${flatText(n.body)})`;
      case "acc": return flatText(n.body) + n.chr;
      default: return "";
    }
  }).join("");
}

// ─── AST → docx Math ────────────────────────────────────────
function toDocx(nodes) {
  const out = [];
  for (const n of nodes || []) {
    switch (n.t) {
      case "run": if (n.text) out.push(n.plain ? new MathPlainRun(n.text) : new MathRun(n.text)); break;
      case "acc": out.push(new MathAccent(n.chr, nonEmpty(toDocx(n.body)))); break;
      case "group": out.push(...toDocx(n.body)); break;
      case "frac": out.push(new MathFraction({ numerator: nonEmpty(toDocx(n.num)), denominator: nonEmpty(toDocx(n.den)) })); break;
      case "sup": out.push(new MathSuperScript({ children: nonEmpty(toDocx(n.base)), superScript: nonEmpty(toDocx(n.sup)) })); break;
      case "sub": out.push(new MathSubScript({ children: nonEmpty(toDocx(n.base)), subScript: nonEmpty(toDocx(n.sub)) })); break;
      case "subsup": out.push(new MathSubSuperScript({ children: nonEmpty(toDocx(n.base)), subScript: nonEmpty(toDocx(n.sub)), superScript: nonEmpty(toDocx(n.sup)) })); break;
      case "sqrt": out.push(new MathRadical({ children: nonEmpty(toDocx(n.body)), degree: n.deg && n.deg.length ? toDocx(n.deg) : undefined })); break;
      case "nary": {
        const opts = { children: nonEmpty(toDocx(n.body)) };
        if (n.sub) opts.subScript = nonEmpty(toDocx(n.sub));
        if (n.sup) opts.superScript = nonEmpty(toDocx(n.sup));
        if (n.op === "sum") out.push(new MathSum(opts));
        else if (n.op === "int") out.push(new MathIntegral(opts));
        else out.push(new MathNary(NARY[n.op], opts.subScript, opts.superScript, opts.children));
        break;
      }
      case "func": out.push(new MathFunction({ name: nonEmpty(toDocx(n.name)), children: nonEmpty(toDocx(n.body)) })); break;
      case "brackets": {
        const children = nonEmpty(toDocx(n.body));
        if (n.kind === "round") out.push(new MathRoundBrackets({ children }));
        else if (n.kind === "square") out.push(new MathSquareBrackets({ children }));
        else if (n.kind === "curly") out.push(new MathCurlyBrackets({ children }));
        else if (n.kind === "angle") out.push(new MathAngledBrackets({ children }));
        else { out.push(new MathRun("{")); out.push(...children); }
        break;
      }
    }
  }
  return out;
}

function nonEmpty(arr) { return arr.length ? arr : [new MathRun("")]; }

// Asosiy API: LaTeX → [docx Math, …] (har qator uchun bittadan)
function latexToMath(latex) {
  const { lines, warnings } = parseLatex(latex);
  return { maths: lines.map((l) => new DocxMath({ children: toDocx(l) })), lines, warnings };
}

module.exports = { parseLatex, latexToMath, flatText, LatexParseError, tokenize };
