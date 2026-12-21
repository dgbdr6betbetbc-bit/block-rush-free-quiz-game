import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVE_WINDOW_MS, HEARTBEAT_MS, MAX_TRACKED_VISITORS, MAX_BODY_BYTES,
  PresenceError, PresenceLedger, buildReport, isValidVisitorId,
  PRESENCE_CLIENT_JS, handlePresenceRequest, presenceReport
} from "./site-presence.js";

const ID_A = "0123456789abcdef0123456789abcdef";
const ID_B = "fedcba9876543210fedcba9876543210";
const ORIGIN = "https://dgbdr6betbetbc-bit.github.io";

function memoryStorage() {
  const rows = new Map();
  return {
    rows,
    has: (id) => rows.has(id),
    size: () => rows.size,
    touch(id, now) {
      const row = rows.get(id);
      if (row) row.last_seen = now;
      else rows.set(id, { first_seen: now, last_seen: now });
    },
    prune(cutoff) {
      let n = 0;
      for (const [id, row] of rows) if (row.last_seen < cutoff) { rows.delete(id); n += 1; }
      return n;
    },
    countSince(cutoff) {
      return [...rows.values()].filter((row) => row.last_seen >= cutoff).length;
    }
  };
}

function fakeRequest({ method = "POST", path = "/api/presence/heartbeat", origin = ORIGIN, body = "", stream } = {}) {
  const headers = new Map();
  if (origin !== undefined) headers.set("origin", origin);
  return {
    method,
    url: "https://worker.example" + path,
    headers: { get: (name) => headers.get(String(name).toLowerCase()) || null },
    body: stream || new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(body)); controller.close(); } })
  };
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}
function namespace(responder) {
  return { idFromName: (name) => name, get: () => ({ fetch: async (url, init) => responder(String(url), init) }) };
}
function envWith(responder = async () => jsonResponse({ ok: true, accepted: true }), origins = ORIGIN) {
  return { ALLOWED_ORIGINS: origins, SITE_PRESENCE: namespace(responder) };
}
const validIdBody = JSON.stringify({ visitorId: ID_A });

test("active window is 90 seconds", () => assert.equal(ACTIVE_WINDOW_MS, 90_000));
test("heartbeat interval is 30 seconds", () => assert.equal(HEARTBEAT_MS, 30_000));
test("body limit is exported and equals 512 bytes", () => assert.equal(MAX_BODY_BYTES, 512));
test("visitor cap is 50,000 rows", () => assert.equal(MAX_TRACKED_VISITORS, 50_000));
test("visitor IDs accept the expected safe alphabet", () => assert.equal(isValidVisitorId(ID_A), true));
test("visitor IDs reject invalid values", () => {
  for (const value of [null, undefined, 123, "short", "0123456789abcdef!"]) assert.equal(isValidVisitorId(value), false);
});
test("a new visitor is counted once", () => {
  const ledger = new PresenceLedger(memoryStorage());
  assert.equal(ledger.register(ID_A, 1_000_000), 1);
});
test("repeated heartbeats for the same visitor refresh one row", () => {
  const storage = memoryStorage(); const ledger = new PresenceLedger(storage);
  ledger.register(ID_A, 1_000_000); ledger.register(ID_A, 1_030_000);
  assert.equal(ledger.countActive(1_031_000), 1); assert.equal(storage.rows.size, 1);
});
test("different visitor identifiers count separately", () => {
  const ledger = new PresenceLedger(memoryStorage());
  ledger.register(ID_A, 1_000_000); assert.equal(ledger.register(ID_B, 1_000_000), 2);
});
test("visitor expires after the 90-second window", () => {
  const ledger = new PresenceLedger(memoryStorage());
  ledger.register(ID_A, 1_000_000);
  assert.equal(ledger.countActive(1_090_000), 1);
  assert.equal(ledger.countActive(1_090_001), 0);
});
test("expired rows are removed when counting", () => {
  const storage = memoryStorage(); const ledger = new PresenceLedger(storage);
  ledger.register(ID_A, 1_000_000); ledger.countActive(1_090_001);
  assert.equal(storage.rows.size, 0);
});
test("sweep returns the actual number of deleted rows", () => {
  const storage = memoryStorage(); const ledger = new PresenceLedger(storage);
  ledger.register(ID_A, 1_000_000); ledger.register(ID_B, 1_000_000);
  assert.equal(ledger.sweep(1_090_001), 2);
});
test("a new identifier is refused at capacity", () => {
  const ledger = new PresenceLedger(memoryStorage(), ACTIVE_WINDOW_MS, 1);
  ledger.register(ID_A, 1_000_000);
  assert.throws(() => ledger.register(ID_B, 1_000_001), (e) => e instanceof PresenceError && e.code === "capacity");
});
test("an existing identifier still updates at capacity", () => {
  const ledger = new PresenceLedger(memoryStorage(), ACTIVE_WINDOW_MS, 1);
  ledger.register(ID_A, 1_000_000); assert.equal(ledger.register(ID_A, 1_010_000), 1);
});
test("report explains that it counts sessions rather than humans", () => {
  const report = buildReport(3, 1_700_000_000_000);
  assert.match(report.disclaimer, /not individual humans/i);
  assert.match(report.limitations, /not authentication/i);
  assert.match(report.limitations, /stored rows only/i);
  assert.match(report.deduplication, /localStorage/i);
});
test("public client never contains the admin key or visitor count", () => {
  assert.doesNotMatch(PRESENCE_CLIENT_JS, /KNOWLEDGE_LIBRARY_ADMIN_KEY|SESSION_SECRET|Bearer|activeVisitors/i);
  assert.match(PRESENCE_CLIENT_JS, /\/api\/presence\/heartbeat/);
  assert.match(PRESENCE_CLIENT_JS, /localStorage/);
});
test("missing Origin is rejected", async () => {
  const response = await handlePresenceRequest(fakeRequest({ origin: null, body: validIdBody }), envWith());
  assert.equal(response.status, 403);
});
test("disallowed Origin is rejected", async () => {
  const response = await handlePresenceRequest(fakeRequest({ origin: "https://bad.example", body: validIdBody }), envWith());
  assert.equal(response.status, 403);
});
test("allowed Origin is accepted with a receipt", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), envWith());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).accepted, true);
});
test("public heartbeat receipt never exposes the count", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), envWith());
  const body = await response.json();
  assert.equal("activeVisitors" in body, false);
  assert.equal("count" in body, false);
});
test("OPTIONS preflight returns the matching CORS origin", async () => {
  const response = await handlePresenceRequest(fakeRequest({ method: "OPTIONS", body: "" }), envWith());
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
});
test("invalid visitor ID is rejected", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: JSON.stringify({ visitorId: "bad" }) }), envWith());
  assert.equal(response.status, 400);
});
test("oversized body returns 413", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: "x".repeat(MAX_BODY_BYTES + 1) }), envWith());
  assert.equal(response.status, 413);
});
test("byte limit counts multibyte characters as bytes", async () => {
  const body = JSON.stringify({ visitorId: "😀".repeat(150) });
  assert.ok(body.length < MAX_BODY_BYTES);
  assert.ok(new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES);
  const response = await handlePresenceRequest(fakeRequest({ body }), envWith());
  assert.equal(response.status, 413);
});
test("a body within the byte limit is accepted", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), envWith());
  assert.equal(response.status, 200);
});
test("a body of exactly 512 bytes is accepted", async () => {
  const body = validIdBody.padEnd(MAX_BODY_BYTES, " ");
  const response = await handlePresenceRequest(fakeRequest({ body }), envWith());
  assert.equal(response.status, 200);
});
test("an oversized stream is cancelled as soon as its byte limit is crossed", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(MAX_BODY_BYTES + 1)); },
    cancel() { cancelled = true; }
  });
  const response = await handlePresenceRequest(fakeRequest({ stream }), envWith());
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
});
test("a failing request stream returns a controlled 400", async () => {
  const broken = new ReadableStream({ start(controller) { controller.error(new Error("stream failed")); } });
  const response = await handlePresenceRequest(fakeRequest({ stream: broken }), envWith());
  assert.equal(response.status, 400);
});
test("a Durable Object invocation failure returns 502", async () => {
  const failing = { ALLOWED_ORIGINS: ORIGIN, SITE_PRESENCE: { idFromName: (n) => n, get: () => ({ fetch: async () => { throw new Error("offline"); } }) } };
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), failing);
  assert.equal(response.status, 502);
});
test("an invalid Durable Object JSON response returns 502", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), envWith(async () => new Response("not-json")));
  assert.equal(response.status, 502);
});
test("missing Durable Object binding returns 503", async () => {
  const response = await handlePresenceRequest(fakeRequest({ body: validIdBody }), { ALLOWED_ORIGINS: ORIGIN });
  assert.equal(response.status, 503);
});
test("presence report returns the protected report data", async () => {
  const response = await presenceReport(envWith(async () => jsonResponse({ ok: true, activeVisitors: 4, collectedAt: "2026-12-21T00:00:00.000Z" })));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).activeVisitors, 4);
});
test("presence report does not report failed storage as success", async () => {
  const response = await presenceReport(envWith(async () => jsonResponse({ ok: false, error: "failed" }, 500)));
  assert.equal(response.status, 500);
});
test("public script endpoint is available without an Origin header", async () => {
  const response = await handlePresenceRequest(fakeRequest({ method: "GET", path: "/presence.js", origin: undefined }), envWith());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /javascript/);
});
test("the public router does not expose the internal count route", async () => {
  assert.equal(await handlePresenceRequest(fakeRequest({ method: "GET", path: "/count" }), envWith()), null);
});
