// better-sqlite3 o'rnatilmagan muhitda src/db.js ni haqiqiy SQLite bilan sinash uchun:
// Node'ning o'zidagi node:sqlite ustida better-sqlite3'ning kerakli qismi.
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

class Database {
  constructor(file) { this.d = new DatabaseSync(file); }
  pragma() {}
  exec(sql) { this.d.exec(sql); }
  prepare(sql) { return this.d.prepare(sql); }
  async backup(file) { this.d.exec(`VACUUM INTO '${String(file).replace(/'/g, "''")}'`); }
}

function stub(rel, exportsObj) {
  const file = require.resolve(path.join(__dirname, "..", "..", "src", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exportsObj };
}

// src/db.js ni xotiradagi SQLite bilan yuklaydi
function loadDb() {
  const Module = require("node:module");
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    if (request === "better-sqlite3") return "better-sqlite3-shim";
    return origResolve.call(this, request, ...rest);
  };
  require.cache["better-sqlite3-shim"] = { id: "better-sqlite3-shim", filename: "better-sqlite3-shim", loaded: true, exports: Database };
  stub("config.js", { config: { dbPath: ":memory:", adminIds: [] } });
  const dbFile = require.resolve(path.join(__dirname, "..", "..", "src", "db.js"));
  delete require.cache[dbFile];
  const db = require(dbFile);
  Module._resolveFilename = origResolve;
  return db;
}

module.exports = { Database, stub, loadDb };
