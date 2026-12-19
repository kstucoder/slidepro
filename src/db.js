// src/db.js
// SQLite (better-sqlite3) — foydalanuvchilar, buyurtmalar, sozlamalar.

const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const { config } = require("./config");

// DB papkasini yaratish
const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS users (
  tg_id INTEGER PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_tg_id INTEGER,
  work_type TEXT DEFAULT 'taqdimot',
  topic TEXT,
  slides INTEGER,
  pages INTEGER,
  student_name TEXT,
  student_group TEXT,
  has_content INTEGER DEFAULT 0,
  content_text TEXT,
  amount INTEGER,
  currency TEXT,
  status TEXT,
  payment_method TEXT,
  provider_tx TEXT,
  file_id TEXT,
  file_path TEXT,
  created_at INTEGER,
  paid_at INTEGER
);
CREATE TABLE IF NOT EXISTS admins (
  tg_id INTEGER PRIMARY KEY,
  username TEXT,
  added_by INTEGER,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS free_users (
  tg_id INTEGER PRIMARY KEY,
  username TEXT,
  granted_by INTEGER,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS profiles (
  tg_id INTEGER PRIMARY KEY,
  university TEXT,
  faculty TEXT,
  department TEXT,
  teacher TEXT,
  city TEXT,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS cache (
  cache_key TEXT PRIMARY KEY,
  file_id TEXT,
  topic TEXT,
  slides INTEGER,
  channel_msg_id INTEGER,
  created_at INTEGER
);
`);

// eski bazaga yangi ustunlar qo'shish (migratsiya)
const migrate = (col, def="TEXT") => { try { db.prepare("SELECT "+col+" FROM orders LIMIT 1").get(); } catch(e) { try { db.exec("ALTER TABLE orders ADD COLUMN "+col+" "+def); } catch(_) {} } };
migrate("file_id"); migrate("work_type"); migrate("pages","INTEGER"); migrate("student_name"); migrate("student_group"); migrate("language");
migrate("attempts","INTEGER DEFAULT 0");
// titul ma'lumotlari: buyurtma paytidagi nusxa (keyin profil o'zgarsa ham shu buyurtma o'zgarmaydi)
["university","faculty","department","teacher","city"].forEach((c) => migrate(c));
// titulsiz buyurtma (admin va bepul foydalanuvchilar): 1 = titul sahifasi/slaydi yaratilmaydi
migrate("no_title","INTEGER DEFAULT 0");


// ---- settings ----
function getSetting(key, def = null) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : def;
}
function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, String(value));
}
function getAllSettings() {
  const rows = db.prepare("SELECT key,value FROM settings").all();
  const o = {};
  rows.forEach((r) => (o[r.key] = r.value));
  return o;
}
// standart qiymatlarni birinchi marta o'rnatish
function seedDefaults(defaults) {
  for (const [k, v] of Object.entries(defaults)) {
    if (getSetting(k) === null) setSetting(k, v);
  }
}

// ---- users ----
function upsertUser(tgId, username, firstName) {
  db.prepare(`INSERT INTO users(tg_id,username,first_name,created_at) VALUES(?,?,?,?)
    ON CONFLICT(tg_id) DO UPDATE SET username=excluded.username, first_name=excluded.first_name`)
    .run(tgId, username || "", firstName || "", Date.now());
}

// ---- titul ma'lumotlari (profil) ----
const PROFILE_KEYS = ["university", "faculty", "department", "teacher", "city"];
function getProfile(tgId) {
  return db.prepare("SELECT * FROM profiles WHERE tg_id = ?").get(tgId) || null;
}
function saveProfileField(tgId, key, value) {
  if (!PROFILE_KEYS.includes(key)) throw new Error("Noma'lum maydon: " + key);
  db.prepare(`INSERT INTO profiles(tg_id, ${key}, updated_at) VALUES(?,?,?)
    ON CONFLICT(tg_id) DO UPDATE SET ${key}=excluded.${key}, updated_at=excluded.updated_at`)
    .run(tgId, value, Date.now());
}

// ---- orders ----
function createOrder(o) {
  const info = db.prepare(`INSERT INTO orders
    (user_tg_id,work_type,topic,slides,pages,student_name,student_group,language,
     university,faculty,department,teacher,city,
     has_content,content_text,amount,currency,status,payment_method,no_title,created_at)
    VALUES(@user_tg_id,@work_type,@topic,@slides,@pages,@student_name,@student_group,@language,
           @university,@faculty,@department,@teacher,@city,
           @has_content,@content_text,@amount,@currency,@status,@payment_method,@no_title,@created_at)`)
    .run({
      user_tg_id: o.user_tg_id, work_type: o.work_type||"taqdimot",
      topic: o.topic, slides: o.slides||null, pages: o.pages||null,
      student_name: o.student_name||null, student_group: o.student_group||null,
      language: o.language||null,
      university: o.university||null, faculty: o.faculty||null, department: o.department||null,
      teacher: o.teacher||null, city: o.city||null,
      has_content: o.has_content ? 1 : 0, content_text: o.content_text || null,
      amount: o.amount, currency: o.currency, status: o.status || "draft",
      payment_method: o.payment_method || null, no_title: o.no_title ? 1 : 0, created_at: Date.now(),
    });
  return info.lastInsertRowid;
}
function getOrder(id) {
  return db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
}
function updateOrder(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const set = keys.map((k) => `${k} = @${k}`).join(", ");
  db.prepare(`UPDATE orders SET ${set} WHERE id = @id`).run({ ...fields, id });
}
function listOrdersByUser(tgId, limit = 10) {
  return db.prepare("SELECT * FROM orders WHERE user_tg_id = ? ORDER BY id DESC LIMIT ?").all(tgId, limit);
}
// Mini App "Buyurtmalarim": sahifalab, eng yangisi birinchi
function listOrdersByUserPage(tgId, limit = 10, offset = 0) {
  return db.prepare("SELECT * FROM orders WHERE user_tg_id = ? ORDER BY id DESC LIMIT ? OFFSET ?").all(tgId, limit, offset);
}
function countOrdersByUser(tgId) {
  return db.prepare("SELECT COUNT(*) AS n FROM orders WHERE user_tg_id = ?").get(tgId).n;
}
// Oxirgi buyurtmadagi ism va guruh (Mini App formasini oldindan to'ldirish uchun)
function lastStudentOrder(tgId) {
  return db.prepare(`SELECT student_name, student_group FROM orders
    WHERE user_tg_id = ? AND student_name IS NOT NULL AND student_name <> '' ORDER BY id DESC LIMIT 1`).get(tgId) || null;
}
function listRecentOrders(limit = 20) {
  return db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT ?").all(limit);
}
function findOrderByProviderTx(tx) {
  return db.prepare("SELECT * FROM orders WHERE provider_tx = ?").get(tx);
}
// To'langan buyurtmani tayyorlashga "band qilish": faqat holati 'paid' bo'lsa o'tadi.
// Bir vaqtda ikki joydan chaqirilsa ham buyurtma faqat bir marta tayyorlanadi.
function claimOrderForGeneration(id, now = Date.now()) {
  const info = db.prepare(`UPDATE orders
    SET status = 'generating', paid_at = COALESCE(paid_at, ?), attempts = COALESCE(attempts, 0) + 1
    WHERE id = ? AND status = 'paid'`).run(now, id);
  return info.changes === 1;
}
// status bo'yicha buyurtmalar (tasdiqlangan / tasdiqlanmagan ajratish uchun)
function listOrdersByStatuses(statuses, limit = 20) {
  const ph = statuses.map(() => "?").join(",");
  return db.prepare(`SELECT * FROM orders WHERE status IN (${ph}) ORDER BY id DESC LIMIT ?`).all(...statuses, limit);
}

// ---- admin panel: statistika, sahifalash, xabar yuborish ----
function getUser(tgId) {
  return db.prepare("SELECT * FROM users WHERE tg_id = ?").get(tgId);
}
function listAllUserIds() {
  return db.prepare("SELECT tg_id FROM users ORDER BY tg_id").all().map((r) => r.tg_id);
}
// since (ms) dan beri: yangi foydalanuvchilar, buyurtmalar, tayyorlari va tushum.
// Tushum = to'lovi qabul qilingan (paid_at bor), bepul bo'lmagan buyurtmalar summasi.
function statsSince(since = 0) {
  const users = db.prepare("SELECT COUNT(*) AS n FROM users WHERE COALESCE(created_at,0) >= ?").get(since).n;
  const o = db.prepare(`SELECT COUNT(*) AS orders,
      SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done
    FROM orders WHERE created_at >= ?`).get(since);
  const r = db.prepare(`SELECT COALESCE(SUM(amount),0) AS revenue, COUNT(*) AS paid FROM orders
    WHERE paid_at IS NOT NULL AND paid_at >= ? AND COALESCE(payment_method,'') <> 'free'`).get(since);
  return { users, orders: o.orders || 0, done: o.done || 0, paid: r.paid || 0, revenue: r.revenue || 0 };
}
function countOrdersByStatuses(statuses) {
  const ph = statuses.map(() => "?").join(",");
  return db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE status IN (${ph})`).get(...statuses).n;
}
// statuses = null bo'lsa hammasi. Eng yangisi birinchi.
function listOrdersPage(statuses, limit = 10, offset = 0) {
  if (!statuses) return db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT ? OFFSET ?").all(limit, offset);
  const ph = statuses.map(() => "?").join(",");
  return db.prepare(`SELECT * FROM orders WHERE status IN (${ph}) ORDER BY id DESC LIMIT ? OFFSET ?`).all(...statuses, limit, offset);
}
function countOrders(statuses) {
  if (!statuses) return db.prepare("SELECT COUNT(*) AS n FROM orders").get().n;
  return countOrdersByStatuses(statuses);
}

// ---- admins (env'dan tashqari, dinamik) ----
function addAdmin(tgId, username, addedBy) {
  db.prepare("INSERT INTO admins(tg_id,username,added_by,created_at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET username=excluded.username")
    .run(tgId, username || "", addedBy || null, Date.now());
}
function removeAdmin(tgId) { db.prepare("DELETE FROM admins WHERE tg_id = ?").run(tgId); }
function isDbAdmin(tgId) { return !!db.prepare("SELECT 1 FROM admins WHERE tg_id = ?").get(tgId); }
function listAdmins() { return db.prepare("SELECT * FROM admins ORDER BY created_at DESC").all(); }

// ---- bepul foydalanuvchilar ----
function addFreeUser(tgId, username, grantedBy) {
  db.prepare("INSERT INTO free_users(tg_id,username,granted_by,created_at) VALUES(?,?,?,?) ON CONFLICT(tg_id) DO UPDATE SET username=excluded.username")
    .run(tgId, username || "", grantedBy || null, Date.now());
}
function removeFreeUser(tgId) { db.prepare("DELETE FROM free_users WHERE tg_id = ?").run(tgId); }
function isFreeUser(tgId) { return !!db.prepare("SELECT 1 FROM free_users WHERE tg_id = ?").get(tgId); }
function listFreeUsers() { return db.prepare("SELECT * FROM free_users ORDER BY created_at DESC").all(); }

// ---- kesh (bir xil taqdimotni qayta yaratmaslik) ----
function getCache(key) { return db.prepare("SELECT * FROM cache WHERE cache_key = ?").get(key); }
function setCache(key, fileId, topic, slides, channelMsgId) {
  db.prepare(`INSERT INTO cache(cache_key,file_id,topic,slides,channel_msg_id,created_at)
    VALUES(?,?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET file_id=excluded.file_id, channel_msg_id=excluded.channel_msg_id, created_at=excluded.created_at`)
    .run(key, fileId, topic, slides, channelMsgId || null, Date.now());
}
function deleteCache(key) { db.prepare("DELETE FROM cache WHERE cache_key = ?").run(key); }

// ---- suhbat holati (grammY sessiyasi) ----
// Xotirada emas, bazada saqlanadi: deploy yoki restartdan keyin foydalanuvchi
// (masalan, chek yuborayotgan) qayerda qolgan bo'lsa, o'sha joydan davom etadi.
function createSessionStorage(database = db) {
  const readStmt = database.prepare("SELECT value FROM sessions WHERE key = ?");
  const writeStmt = database.prepare(`INSERT INTO sessions(key,value,updated_at) VALUES(?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`);
  const deleteStmt = database.prepare("DELETE FROM sessions WHERE key = ?");
  return {
    read(key) {
      const row = readStmt.get(String(key));
      if (!row) return undefined;
      try { return JSON.parse(row.value); } catch (_) { return undefined; }
    },
    write(key, value) { writeStmt.run(String(key), JSON.stringify(value), Date.now()); },
    delete(key) { deleteStmt.run(String(key)); },
  };
}

// ---- zaxira nusxa ----
// Ishlayotgan bazadan izchil nusxa (WAL bilan ham to'g'ri ishlaydi).
async function backupTo(filePath) {
  await db.backup(filePath);
  return filePath;
}

module.exports = {
  db, getSetting, setSetting, getAllSettings, seedDefaults,
  upsertUser, createOrder, getOrder, updateOrder,
  listOrdersByUser, listOrdersByUserPage, lastStudentOrder, countOrdersByUser, listRecentOrders, findOrderByProviderTx, listOrdersByStatuses,
  addAdmin, removeAdmin, isDbAdmin, listAdmins,
  addFreeUser, removeFreeUser, isFreeUser, listFreeUsers,
  getCache, setCache, deleteCache,
  claimOrderForGeneration, createSessionStorage, backupTo,
  getProfile, saveProfileField,
  getUser, listAllUserIds, statsSince, countOrdersByStatuses, listOrdersPage, countOrders,
};
