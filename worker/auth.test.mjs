import test from "node:test";
import assert from "node:assert/strict";
import { handleAccountRoute, handleAuthRoute, readSession } from "./auth.js";

test("a returning account receives a renewed rolling session", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /^https:\/\/oauth2\.googleapis\.com\/tokeninfo\?/);
    return new Response(JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "block-rush-test-client",
      email_verified: "true",
      sub: "google-test-subject",
      exp: String(Math.floor(Date.now() / 1000) + 3600),
      email: "player@example.com",
      name: "Test Player",
      picture: "https://example.com/player.png"
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const secret = "test-session-secret-that-is-long-enough";
  const env = {
    GOOGLE_CLIENT_ID: "block-rush-test-client",
    SESSION_SECRET: secret,
    ACCOUNTS: {
      prepare(sql) {
        return {
          bind() {
            return {
              run: async () => ({ success: true }),
              first: async () => ({
                coins: 42,
                display_name: "Test Player",
                email: "player@example.com",
                picture_url: "https://example.com/player.png"
              })
            };
          }
        };
      }
    }
  };

  const login = await handleAuthRoute(new Request("https://worker.example/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential: "mock-google-id-token" })
  }), env);

  assert.equal(login.status, undefined);
  assert.equal(typeof login.token, "string");
  const loginSession = await readSession(new Request("https://worker.example/api/account", {
    headers: { Authorization: "Bearer " + login.token }
  }), secret);
  assert.equal(loginSession?.userId, "google:google-test-subject");

  // Simulate a valid session close to its expiry rather than relying on clock timing.
  const nearExpiryPayload = Buffer.from(JSON.stringify({
    sub: loginSession.userId,
    exp: Math.floor(Date.now() / 1000) + 60
  })).toString("base64url");
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const nearExpirySignature = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(nearExpiryPayload));
  const nearExpiryToken = nearExpiryPayload + "." + Buffer.from(nearExpirySignature).toString("base64url");
  const originalSession = await readSession(new Request("https://worker.example/api/account", {
    headers: { Authorization: "Bearer " + nearExpiryToken }
  }), secret);
  assert.equal(originalSession?.userId, loginSession.userId);

  const restored = await handleAccountRoute(
    new Request("https://worker.example/api/account", {
      headers: { Authorization: "Bearer " + nearExpiryToken }
    }),
    env,
    originalSession,
    new URL("https://worker.example/api/account")
  );

  assert.equal(restored.account.coins, 42);
  assert.equal(typeof restored.token, "string");
  const renewedPayload = JSON.parse(Buffer.from(restored.token.split(".")[0], "base64url").toString("utf8"));
  assert.ok(renewedPayload.exp > Math.floor(Date.now() / 1000) + 60);
  const renewedSession = await readSession(new Request("https://worker.example/api/account", {
    headers: { Authorization: "Bearer " + restored.token }
  }), secret);
  assert.equal(renewedSession?.userId, originalSession.userId);
});
