// src/server.js
// To'lov webhooklari (Click/Payme) va health-check uchun HTTP server.

const express = require("express");
const { config } = require("./config");
const click = require("./payments/click");
const payme = require("./payments/payme");
const inpay = require("./payments/inpay");

function startServer() {
  const app = express();
  // inPAY imzosi xom tana ustida tekshiriladi, shuning uchun uni saqlab qo'yamiz
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf.toString("utf8"); } }));
  app.use(express.urlencoded({ extended: true }));

  app.get("/", (_req, res) => res.send("Taqdimot bot ishlamoqda ✅"));
  app.get("/health", (_req, res) => res.json({ ok: true, ts: Date.now() }));

  // Click callback (Prepare + Complete bitta URL)
  app.post("/payments/click", (req, res) => click.webhook(req, res));

  // Payme JSON-RPC
  app.post("/payments/payme", (req, res) => payme.webhook(req, res));

  // inPAY webhook (ixtiyoriy; asosiy tasdiqlash holat so'rash orqali)
  app.post("/payments/inpay", (req, res) => inpay.webhook(req, res));

  app.listen(config.port, () => {
    console.log(`HTTP server: port ${config.port}`);
    if (config.publicUrl) {
      console.log(`  Click webhook:  ${config.publicUrl}/payments/click`);
      console.log(`  Payme webhook:  ${config.publicUrl}/payments/payme`);
      console.log(`  inPAY webhook:  ${config.publicUrl}/payments/inpay`);
    }
  });
  return app;
}

module.exports = { startServer };
