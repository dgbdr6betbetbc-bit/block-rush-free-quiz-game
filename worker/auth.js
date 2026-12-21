const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign","verify"]);
}
async function createSession(userId, secret) {
  const payload = base64url(encoder.encode(JSON.stringify({sub:userId,exp:Math.floor(Date.now()/1000)+30*86400})));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}
export async function readSession(request, secret) {
  if (!secret) return null;
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
  if (!match) return null;
  const parts = match[1].split(".");
  if (parts.length !== 2) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromBase64url(parts[1]), encoder.encode(parts[0]));
    if (!valid) return null;
    const payload = JSON.parse(decoder.decode(fromBase64url(parts[0])));
    if (typeof payload.sub !== "string" || !Number.isInteger(payload.exp) || payload.exp <= Date.now()/1000) return null;
    return {userId:payload.sub};
  } catch { return null; }
}
export async function handleAuthRoute(request, env) {
  if (request.method !== "POST") return {error:"Method not allowed.",status:405};
  if (!env.ACCOUNTS || !env.GOOGLE_CLIENT_ID || !env.SESSION_SECRET) {
    return {error:"Account sign-in is not configured yet.",status:503};
  }
  let body;
  try { body = await request.json(); } catch { return {error:"Send a valid JSON request.",status:400}; }
  if (typeof body.credential !== "string" || body.credential.length > 10000) {
    return {error:"A valid Google sign-in credential is required.",status:400};
  }
  const verifyResponse = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(body.credential));
  if (!verifyResponse.ok) return {error:"Google could not verify this sign-in. Please try again.",status:401};
  const claims = await verifyResponse.json();
  const issuerOk = claims.iss === "accounts.google.com" || claims.iss === "https://accounts.google.com";
  if (!issuerOk || claims.aud !== env.GOOGLE_CLIENT_ID || claims.email_verified !== true && claims.email_verified !== "true" ||
      typeof claims.sub !== "string" || !claims.sub || !Number.isFinite(Number(claims.exp)) ||
      Number(claims.exp) <= Date.now()/1000) {
    return {error:"The Google sign-in could not be verified for this app.",status:401};
  }
  const userId = "google:" + claims.sub;
  await env.ACCOUNTS.prepare(
    "INSERT INTO users (id,google_sub,email,display_name,picture_url) VALUES (?1,?2,?3,?4,?5) " +
    "ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,display_name=excluded.display_name,picture_url=excluded.picture_url,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')"
  ).bind(userId,claims.sub,claims.email || null,claims.name || null,claims.picture || null).run();
  const row = await env.ACCOUNTS.prepare("SELECT coins,display_name,email,picture_url FROM users WHERE id=?1").bind(userId).first();
  const token = await createSession(userId,env.SESSION_SECRET);
  return {account:{name:row.display_name,email:row.email,picture:row.picture_url,coins:row.coins},token};
}
export async function handleAccountRoute(request, env, session, url) {
  if (!session || !env.ACCOUNTS) return {error:"Please sign in again.",status:401};
  if (url.pathname === "/api/account" && request.method === "GET") {
    const row = await env.ACCOUNTS.prepare("SELECT coins,display_name,email,picture_url FROM users WHERE id=?1").bind(session.userId).first();
    if (!row) return {error:"Account not found.",status:404};
    // Refresh the signed session whenever the player successfully restores their account.
    // This gives returning players a rolling 30-day session without weakening token validation.
    const token = await createSession(session.userId, env.SESSION_SECRET);
    return {account:{name:row.display_name,email:row.email,picture:row.picture_url,coins:row.coins},token};
  }
  if (url.pathname === "/api/progress" && request.method === "GET") {
    const row = await env.ACCOUNTS.prepare(
      "SELECT COUNT(*) AS gamesPlayed, COALESCE(SUM(total_questions),0) AS questionsPlayed " +
      "FROM game_sessions WHERE user_id=?1 AND completed_at IS NOT NULL"
    ).bind(session.userId).first();
    const score = await env.ACCOUNTS.prepare(
      "SELECT (SELECT COUNT(*) FROM game_answers WHERE user_id=?1 AND is_correct=1) + " +
      "(SELECT COUNT(*) FROM local_game_answers a JOIN game_sessions s ON s.id=a.game_id WHERE s.user_id=?1 AND a.is_correct=1) AS correctAnswers"
    ).bind(session.userId).first();
    return {progress:{gamesPlayed:row?.gamesPlayed || 0,questionsPlayed:row?.questionsPlayed || 0,correctAnswers:score?.correctAnswers || 0}};
  }
  if (url.pathname === "/api/account/coins" && request.method === "POST") {
    return {error:"Coins are awarded only after the server verifies a quiz answer.",status:410};
  }
  return {error:"Method not allowed.",status:405};
}
