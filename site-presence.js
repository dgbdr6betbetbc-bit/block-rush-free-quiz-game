// Block Rush — anonymous live website presence counter.
//
// Tracks active browser sessions using a random identifier and two timestamps.
// It does not collect names, email addresses, account IDs, IP addresses,
// user-agent strings, page paths, or gameplay data.
//
// Security limitations:
// - Origin is a browser convention, not authentication; scripts can forge it.
// - The 50,000-row ceiling limits stored identifiers only. It does not limit
//   request volume, CPU, Durable Object invocations, or billing.
// - If full, new identifiers receive 429 until expired rows are pruned.
// - If localStorage is blocked, page reloads/tabs may count separately.
//
// Routes: GET /presence.js; POST /api/presence/heartbeat.
// The private count is available only through the existing admin Bearer route.

export const ACTIVE_WINDOW_MS = 90_000;
export const HEARTBEAT_MS = 30_000;
export const MAX_TRACKED_VISITORS = 50_000;
export const MAX_BODY_BYTES = 512;
export const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

const OBJECT_NAME = "site-presence";

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders
    }
  });
}

export class PresenceError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "PresenceError";
    this.code = code;
  }
}

export function isValidVisitorId(value) {
  return typeof value === "string" && VISITOR_ID_PATTERN.test(value);
}

// Reads no more than limit bytes. The stream is cancelled immediately when
// the limit is exceeded; stream failures propagate to the caller.
async function readJson(request, limit = MAX_BODY_BYTES) {
  const stream = request?.body;
  if (!stream || typeof stream.getReader !== "function") return {};

  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        try { await reader.cancel(); } catch { /* best-effort cancellation */ }
        throw new PresenceError("body-too-large", "The request body exceeds " + limit + " bytes.");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already released or cancelled */ }
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (!decoded) return {};
  try { return JSON.parse(decoded); } catch { return {}; }
}

export function buildReport(activeVisitors, collectedAtMs, windowMs = ACTIVE_WINDOW_MS) {
  const windowSeconds = Math.round(windowMs / 1000);
  return {
    activeVisitors,
    collectedAt: new Date(collectedAtMs).toISOString(),
    collectedAtMs,
    windowSeconds,
    heartbeatSeconds: Math.round(HEARTBEAT_MS / 1000),
    explanation: "Counts browser sessions that sent a heartbeat within the last " +
      windowSeconds + " seconds. A closed page expires after that window.",
    disclaimer: "Active browser sessions, not individual humans.",
    deduplication: "Tabs share one count only when localStorage is available. If storage is blocked, each page load or tab can count separately.",
    tracking: "Anonymous random identifier and first/last timestamps only. No names, emails, accounts, IP addresses, user agents, or gameplay data.",
    limitations: "Origin validation is not authentication and can be forged. The " +
      MAX_TRACKED_VISITORS + "-identifier cap limits stored rows only, not request volume, CPU, Durable Object invocations, or billing. At capacity, new visitors receive 429 until expired rows are pruned. Treat this as a rough activity signal, not an audited figure."
  };
}

export class PresenceLedger {
  constructor(storage, windowMs = ACTIVE_WINDOW_MS, maxVisitors = MAX_TRACKED_VISITORS) {
    this.storage = storage;
    this.windowMs = windowMs;
    this.maxVisitors = maxVisitors;
  }

  register(visitorId, now = Date.now()) {
    if (!isValidVisitorId(visitorId)) {
      throw new PresenceError("invalid-visitor-id", "A valid anonymous visitor identifier is required.");
    }
    this.countActive(now);
    if (!this.storage.has(visitorId) && this.storage.size() >= this.maxVisitors) {
      throw new PresenceError("capacity", "The presence table is at capacity. New visitors cannot be counted yet.");
    }
    this.storage.touch(visitorId, now);
    return this.countActive(now);
  }

  countActive(now = Date.now()) {
    const cutoff = now - this.windowMs;
    this.storage.prune(cutoff);
    return this.storage.countSince(cutoff);
  }

  sweep(now = Date.now()) {
    return this.storage.prune(now - this.windowMs);
  }
}

export class SitePresence {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS visitors (" +
      "id TEXT PRIMARY KEY, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)"
    );
    this.sql.exec("CREATE INDEX IF NOT EXISTS visitors_last_seen ON visitors (last_seen)");

    this.ledger = new PresenceLedger({
      has: (id) => Boolean(this.sql.exec("SELECT 1 AS present FROM visitors WHERE id = ?", id).one()),
      size: () => {
        const row = this.sql.exec("SELECT COUNT(*) AS n FROM visitors").one();
        return row ? row.n : 0;
      },
      touch: (id, now) => {
        this.sql.exec(
          "INSERT INTO visitors (id, first_seen, last_seen) VALUES (?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen",
          id, now, now
        );
      },
      prune: (cutoff) => {
        const row = this.sql.exec("SELECT COUNT(*) AS n FROM visitors WHERE last_seen < ?", cutoff).one();
        const removed = row ? row.n : 0;
        if (removed > 0) this.sql.exec("DELETE FROM visitors WHERE last_seen < ?", cutoff);
        return removed;
      },
      countSince: (cutoff) => {
        const row = this.sql.exec("SELECT COUNT(*) AS n FROM visitors WHERE last_seen >= ?", cutoff).one();
        return row ? row.n : 0;
      }
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    try {
      if (url.pathname === "/heartbeat" && request.method === "POST") {
        const body = await readJson(request);
        this.ledger.register(body.visitorId, now);
        await this.scheduleSweep(now);
        return json({ ok: true, accepted: true, collectedAt: new Date(now).toISOString() });
      }
      if (url.pathname === "/count" && request.method === "GET") {
        return json({ ok: true, ...buildReport(this.ledger.countActive(now), now) });
      }
      if (url.pathname === "/sweep" && request.method === "POST") {
        return json({ ok: true, removed: this.ledger.sweep(now) });
      }
      return json({ ok: false, error: "Not found." }, 404);
    } catch (error) {
      if (error instanceof PresenceError) {
        const status = error.code === "body-too-large" ? 413 : error.code === "capacity" ? 429 : 400;
        return json({ ok: false, error: error.message, code: error.code }, status);
      }
      return json({ ok: false, error: "The presence store could not be read." }, 500);
    }
  }

  async scheduleSweep(now) {
    try {
      const current = await this.ctx.storage.getAlarm();
      const target = now + ACTIVE_WINDOW_MS + 5_000;
      if (current === null || current > target) await this.ctx.storage.setAlarm(target);
    } catch { /* alarms are housekeeping only */ }
  }

  async alarm() {
    const now = Date.now();
    this.ledger.sweep(now);
    if (this.ledger.countActive(now) > 0) await this.scheduleSweep(now);
  }
}

const BINDING_MISSING = "The SITE_PRESENCE Durable Object binding is not connected to this Worker. Add the binding and v3 migration, then deploy.";

function presenceStub(env) {
  const namespace = env?.SITE_PRESENCE;
  if (!namespace || typeof namespace.idFromName !== "function") return null;
  return namespace.get(namespace.idFromName(OBJECT_NAME));
}

export async function presenceReport(env) {
  const stub = presenceStub(env);
  if (!stub) return json({ ok: false, error: BINDING_MISSING }, 503);

  let upstream;
  try { upstream = await stub.fetch("https://presence/count"); }
  catch { return json({ ok: false, error: "The presence store could not be reached." }, 502); }

  let report = null;
  try { report = await upstream.json(); } catch { report = null; }
  if (!upstream.ok || !report || report.ok !== true) {
    const status = upstream.ok ? 502 : (upstream.status || 502);
    return json({ ok: false, error: report?.error || "The presence store could not be read.", code: report?.code || null }, status);
  }
  return json({
    ...report,
    source: "SITE_PRESENCE Durable Object",
    endpoint: "GET /api/knowledge-library/admin/presence-report"
  });
}

function allowedOrigins(env) {
  return String(env?.ALLOWED_ORIGINS || "").split(",").map((v) => v.trim()).filter(Boolean);
}

function originAllowed(origin, env) {
  return Boolean(origin) && allowedOrigins(env).includes(origin);
}

function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}

export async function handlePresenceRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/presence.js") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed." }, 405);
    }
    return new Response(request.method === "HEAD" ? null : PRESENCE_CLIENT_JS, {
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-content-type-options": "nosniff"
      }
    });
  }
  if (url.pathname !== "/api/presence/heartbeat") return null;

  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (!originAllowed(origin, env)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!originAllowed(origin, env)) return json({ error: "This website is not allowed to report presence." }, 403);

  const stub = presenceStub(env);
  if (!stub) return json({ error: BINDING_MISSING }, 503);

  let body;
  try {
    body = await readJson(request);
  } catch (error) {
    if (error instanceof PresenceError && error.code === "body-too-large") {
      return json({ error: error.message, code: error.code }, 413, corsHeaders(origin));
    }
    return json({ error: "The request body could not be read." }, 400, corsHeaders(origin));
  }
  if (!isValidVisitorId(body.visitorId)) {
    return json({ error: "A valid anonymous visitor identifier is required." }, 400, corsHeaders(origin));
  }

  let upstream;
  try {
    upstream = await stub.fetch("https://presence/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: body.visitorId })
    });
  } catch {
    return json({ error: "The presence store could not be reached." }, 502, corsHeaders(origin));
  }

  let data = null;
  try { data = await upstream.json(); } catch { data = null; }
  if (!upstream.ok || !data || data.ok !== true) {
    const status = upstream.ok ? 502 : (upstream.status || 502);
    return json({ error: data?.error || "The presence store could not be read." }, status, corsHeaders(origin));
  }
  return json(data, 200, corsHeaders(origin));
}

export const PRESENCE_CLIENT_JS = [
  "(function () {",
  "  \"use strict\";",
  "  var HEARTBEAT_MS = 30000;",
  "  var STORAGE_KEY = \"br-visitor-id\";",
  "  var current = document.currentScript;",
  "  var base = \"\";",
  "  try { base = current && current.src ? new URL(current.src).origin : \"\"; } catch (e) { base = \"\"; }",
  "  var memoryId = \"\";",
  "  function makeId() {",
  "    var bytes = new Uint8Array(16);",
  "    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);",
  "    else for (var i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);",
  "    var out = \"\";",
  "    for (var j = 0; j < bytes.length; j += 1) out += (\"0\" + bytes[j].toString(16)).slice(-2);",
  "    return out;",
  "  }",
  "  function storageWorks() {",
  "    try { var probe = \"__br_probe__\"; window.localStorage.setItem(probe, \"1\"); window.localStorage.removeItem(probe); return true; }",
  "    catch (e) { return false; }",
  "  }",
  "  function visitorId() {",
  "    if (storageWorks()) {",
  "      try { var saved = window.localStorage.getItem(STORAGE_KEY); if (saved && /^[A-Za-z0-9_-]{16,64}$/.test(saved)) return saved; var fresh = makeId(); window.localStorage.setItem(STORAGE_KEY, fresh); return fresh; } catch (e) {}",
  "    }",
  "    if (!memoryId) memoryId = makeId();",
  "    return memoryId;",
  "  }",
  "  function beat() {",
  "    if (document.visibilityState === \"hidden\") return;",
  "    try { fetch(base + \"/api/presence/heartbeat\", { method: \"POST\", mode: \"cors\", credentials: \"omit\", cache: \"no-store\", keepalive: true, headers: { \"content-type\": \"text/plain;charset=UTF-8\" }, body: JSON.stringify({ visitorId: visitorId() }) }).catch(function () {}); }",
  "    catch (e) {}",
  "  }",
  "  document.addEventListener(\"visibilitychange\", function () { if (document.visibilityState === \"visible\") beat(); });",
  "  beat();",
  "  window.setInterval(beat, HEARTBEAT_MS);",
  "})();"
].join("\n");
