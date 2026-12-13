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
};
