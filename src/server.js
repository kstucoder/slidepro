// src/server.js
// HTTP server: to'lov webhooki (inPAY), health-check, Mini App API (/api) va ilova (/app).

const path = require("path");
const fs = require("fs");
const express = require("express");
const { config } = require("./config");
const inpay = require("./payments/inpay");

// Vite yig'gan ilova fayllari (Dockerfile'da "npm run build" bilan yaratiladi)
const WEBAPP_DIST = path.join(__dirname, "..", "webapp", "dist");

// webapp: { api, botUsername } — berilsa /api va /app yoqiladi
function createApp({ webapp = null, distDir = WEBAPP_DIST } = {}) {
  const app = express();
  app.disable("x-powered-by");

  // Mini App API o'z tana chegaralari bilan (buyurtma matni, chek rasmi), shuning uchun
  // umumiy JSON o'quvchidan oldin ulanadi
  if (webapp) {
    const { createApiRouter } = require("./webapp/api");
    app.use("/api", createApiRouter({ botToken: config.botToken, ...webapp }));
  }

  // inPAY imzosi xom tana ustida tekshiriladi, shuning uchun uni saqlab qo'yamiz
  app.use(express.json({ limit: "100kb", verify: (req, _res, buf) => { req.rawBody = buf.toString("utf8"); } }));
  app.use(express.urlencoded({ extended: true }));

  app.get("/", (_req, res) => res.send("Taqdimot bot ishlamoqda ✅"));
  app.get("/health", (_req, res) => res.json({ ok: true, ts: Date.now() }));

  // inPAY webhook (ixtiyoriy; asosiy tasdiqlash holat so'rash orqali)
  app.post("/payments/inpay", (req, res) => inpay.webhook(req, res));

  if (webapp) {
    const index = path.join(distDir, "index.html");
    // Fayl nomlarida hash bor: uzoq keshlanadi; index.html esa har safar yangidan
    app.use("/app/assets", express.static(path.join(distDir, "assets"), { immutable: true, maxAge: "30d", fallthrough: false }));
    app.use("/app", express.static(distDir, { index: false, maxAge: 0 }));
    app.get(["/app", "/app/*"], (_req, res) => {
      if (!fs.existsSync(index)) return res.status(503).send("Ilova hali yig'ilmagan (webapp/dist yo'q).");
      res.set("Cache-Control", "no-store");
      res.sendFile(index);
    });
  }
  return app;
}

function startServer(opts = {}) {
  const app = createApp(opts);
  app.listen(config.port, () => {
    console.log(`HTTP server: port ${config.port}`);
    if (config.publicUrl) {
      console.log(`  inPAY webhook:  ${config.publicUrl}/payments/inpay`);
      if (opts.webapp) console.log(`  Mini App:       ${config.publicUrl}/app`);
    }
  });
  return app;
}

module.exports = { startServer, createApp, WEBAPP_DIST };
