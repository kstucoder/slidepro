import { initData } from "./tg.js";

export class ApiError extends Error {
  constructor(status, data) { super((data && data.error) || "HTTP " + status); this.status = status; this.data = data; }
}

async function request(method, path, body) {
  const res = await fetch("/api" + path, {
    method,
    headers: { "content-type": "application/json", authorization: "tma " + initData() },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  me: () => request("GET", "/me"),
  profile: () => request("GET", "/profile"),
  saveProfile: (profile) => request("PUT", "/profile", { profile }),
  orders: (page = 0) => request("GET", "/orders?page=" + page),
  order: (id) => request("GET", "/orders/" + id),
  sendToChat: (id) => request("POST", "/orders/" + id + "/send"),
  orderOptions: () => request("GET", "/order-options"),
  quote: (draft) => request("POST", "/orders/quote", { draft }),
  createOrder: (draft, method) => request("POST", "/orders", { draft, method }),
  repay: (id) => request("POST", "/orders/" + id + "/pay"),
  cancel: (id) => request("POST", "/orders/" + id + "/cancel"),
  uploadReceipt: (id, file) => upload("/orders/" + id + "/receipt", file, { "content-type": file.type }),
  uploadContent: (file) => upload("/content", file, { "content-type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) }),
};

// Telegram profil rasmi: bir marta yuklanadi, keyin xotiradan olinadi.
// Natija: blob manzil, yoki rasm bo'lmasa "".
let avatarPromise = null;
export function loadAvatar() {
  if (!avatarPromise) {
    avatarPromise = fetch("/api/avatar", { headers: { authorization: "tma " + initData() } })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => (b && b.size ? URL.createObjectURL(b) : ""))
      .catch(() => "");
  }
  return avatarPromise;
}

async function upload(path, file, headers) {
  const res = await fetch("/api" + path, {
    method: "POST",
    headers: { ...headers, authorization: "tma " + initData() },
    body: file,
  });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
