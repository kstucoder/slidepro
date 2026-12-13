// src/services/access.js
// Kim admin, kim bosh admin, kim bepul foydalanadi. Bot ham, Mini App API ham shu yerdan so'raydi.
const { config } = require("../config");
const db = require("../db");

const isSuperAdmin = (id) => config.adminIds.includes(Number(id));
const isAdmin = (id) => isSuperAdmin(id) || db.isDbAdmin(Number(id));
const isFree = (id) => isAdmin(id) || db.isFreeUser(Number(id));

module.exports = { isSuperAdmin, isAdmin, isFree };
