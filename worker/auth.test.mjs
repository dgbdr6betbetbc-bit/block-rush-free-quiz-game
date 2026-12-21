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
  const originalSession = await readSession(new Request("https://worker.example/api/account", {
    headers: { Authorization: "Bearer " + login.token }
  }), secret);
  assert.equal(originalSession?.userId, "google:google-test-subject");

  const restored = await handleAccountRoute(
    new Request("https://worker.example/api/account", {
      headers: { Authorization: "Bearer " + login.token }
    }),
    env,
    originalSession,
    new URL("https://worker.example/api/account")
  );

  assert.equal(restored.account.coins, 42);
  assert.equal(typeof restored.token, "string");
  assert.notEqual(restored.token, login.token);
  const renewedSession = await readSession(new Request("https://worker.example/api/account", {
    headers: { Authorization: "Bearer " + restored.token }
  }), secret);
  assert.equal(renewedSession?.userId, originalSession.userId);
});
