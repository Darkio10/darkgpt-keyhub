const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";
const ENC_HEX = process.env.ENCRYPTION_KEY || "";
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "store.json");

if (ADMIN_TOKEN.length < 32) {
  console.error("ADMIN_TOKEN must be at least 32 characters. Set it in .env.");
  process.exit(1);
}
if (!/^[0-9a-fA-F]{64}$/.test(ENC_HEX)) {
  console.error("ENCRYPTION_KEY must be exactly 64 hexadecimal characters. Set it in .env.");
  process.exit(1);
}
const ENC_KEY = Buffer.from(ENC_HEX, "hex");
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({ providers: {}, clients: [] }, null, 2), { mode: 0o600 });

function loadStore() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); }
  catch { throw new Error("Cannot read data/store.json; restore a valid backup."); }
}
function saveStore(store) {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DATA_FILE);
}
function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), encrypted.toString("base64")].join(".");
}
function decrypt(value) {
  const [iv, tag, data] = value.split(".").map(x => Buffer.from(x, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function adminOnly(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(token, ADMIN_TOKEN)) return res.status(401).json({ error: { message: "Admin authentication required", type: "authentication_error" } });
  next();
}
function clientAuth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token.startsWith("dgh_")) return res.status(401).json({ error: { message: "Use Authorization: Bearer dgh_...", type: "authentication_error" } });
  const digest = crypto.createHash("sha256").update(token).digest("hex");
  const client = loadStore().clients.find(c => c.hash === digest && c.active);
  if (!client) return res.status(401).json({ error: { message: "Invalid or revoked DarkGPT key", type: "authentication_error" } });
  req.client = client;
  next();
}
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
const origins = (process.env.CORS_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (!origins.length || origins.includes(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origins.length ? origin : "null");
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use("/v1", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => res.json({ ok: true, service: "DarkGPT KeyHub" }));

app.get("/admin/api/providers", adminOnly, (_req, res) => {
  const store = loadStore();
  res.json(Object.entries(store.providers).map(([id, p]) => ({ id, baseUrl: p.baseUrl, models: p.models, configured: !!p.secret })));
});
app.post("/admin/api/providers", adminOnly, (req, res) => {
  const { id, baseUrl, apiKey, models } = req.body || {};
  if (!/^[a-z0-9_-]{2,30}$/.test(id || "")) return res.status(400).json({ error: "Provider id: 2-30 lowercase letters, digits, _ or -." });
  let parsed;
  try { parsed = new URL(baseUrl); } catch { return res.status(400).json({ error: "Invalid baseUrl." }); }
  if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return res.status(400).json({ error: "Provider URL must use HTTPS." });
  if (typeof apiKey !== "string" || apiKey.length < 8) return res.status(400).json({ error: "A valid provider API key is required." });
  const modelList = Array.isArray(models) ? models.map(String).filter(Boolean).slice(0, 100) : [];
  const store = loadStore();
  store.providers[id] = { baseUrl: baseUrl.replace(/\/+$/, ""), secret: encrypt(apiKey), models: modelList };
  saveStore(store);
  res.json({ ok: true, id, configured: true });
});
app.delete("/admin/api/providers/:id", adminOnly, (req, res) => {
  const store = loadStore(); delete store.providers[req.params.id]; saveStore(store); res.json({ ok: true });
});
app.get("/admin/api/clients", adminOnly, (_req, res) => {
  const store = loadStore();
  res.json(store.clients.map(c => ({ id: c.id, label: c.label, createdAt: c.createdAt, active: c.active })));
});
app.post("/admin/api/clients", adminOnly, (req, res) => {
  const label = String((req.body || {}).label || "API client").slice(0, 60);
  const key = "dgh_" + crypto.randomBytes(32).toString("base64url");
  const store = loadStore();
  const client = { id: crypto.randomUUID(), label, hash: crypto.createHash("sha256").update(key).digest("hex"), createdAt: new Date().toISOString(), active: true };
  store.clients.push(client); saveStore(store);
  res.json({ ok: true, key, client: { id: client.id, label, createdAt: client.createdAt, active: true } });
});
app.post("/admin/api/clients/:id/revoke", adminOnly, (req, res) => {
  const store = loadStore(); const c = store.clients.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: "Client key not found." });
  c.active = false; saveStore(store); res.json({ ok: true });
});

app.get("/v1/models", clientAuth, (_req, res) => {
  const store = loadStore(); const data = [];
  for (const [provider, p] of Object.entries(store.providers))
    for (const model of p.models) data.push({ id: `${provider}/${model}`, object: "model", owned_by: provider });
  res.json({ object: "list", data });
});

app.post("/v1/chat/completions", clientAuth, async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body.model !== "string" || !body.model.includes("/")) return res.status(400).json({ error: { message: "Use model format provider/model, e.g. groq/llama-3.3-70b-versatile", type: "invalid_request_error" } });
    const slash = body.model.indexOf("/");
    const providerId = body.model.slice(0, slash);
    const upstreamModel = body.model.slice(slash + 1);
    const store = loadStore();
    const provider = store.providers[providerId];
    if (!provider) return res.status(400).json({ error: { message: `Provider '${providerId}' is not configured`, type: "invalid_request_error" } });
    if (provider.models.length && !provider.models.includes(upstreamModel)) return res.status(400).json({ error: { message: "Model is not enabled for this provider", type: "invalid_request_error" } });
    const apiKey = decrypt(provider.secret);
    const upstream = await fetch(provider.baseUrl + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, model: upstreamModel })
    });
    const contentType = upstream.headers.get("content-type") || "application/json";
    res.status(upstream.status);
    res.setHeader("Content-Type", contentType);
    if (!upstream.body) return res.end();
    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (res.destroyed) { await reader.cancel(); break; }
      if (!res.write(Buffer.from(value))) await new Promise(resolve => res.once("drain", resolve));
    }
    res.end();
  } catch (err) {
    console.error("Proxy error:", err.message);
    if (!res.headersSent) res.status(502).json({ error: { message: "Upstream provider request failed", type: "upstream_error" } });
    else res.end();
  }
});

app.listen(PORT, HOST, () => console.log(`DarkGPT KeyHub listening on http://${HOST}:${PORT}`));
