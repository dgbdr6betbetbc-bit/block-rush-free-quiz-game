#!/usr/bin/env node
// Block Rush SitePresence pre-deployment checks. This script never deploys.
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const problems = [];
const check = (name, ok) => {
  console.log((ok ? "PASS " : "FAIL ") + name);
  if (!ok) problems.push(name);
};
const read = (path) => existsSync(path) ? readFileSync(path, "utf8") : null;

const config = read(resolve(root, "wrangler.toml"));
const worker = read(resolve(root, "worker.js"));
const presence = read(resolve(root, "site-presence.js"));
const store = read(resolve(root, "knowledge-library/store.js"));
const index = read(resolve(root, "index.html"));

check("wrangler.toml exists", !!config);
check("worker.js exists", !!worker);
check("site-presence.js exists", !!presence);
check("knowledge-library/store.js exists", !!store);
check("index.html exists", !!index);

if (config) {
  check("existing Worker name preserved", /^name\s*=\s*"nameless-boat-62e5"/m.test(config));
  check("existing D1 database binding and ID preserved", /binding\s*=\s*"ACCOUNTS"[\s\S]*?database_id\s*=\s*"2aa3e997-bcf3-4591-a6f8-e55526768ef5"/.test(config));
  check("AI binding preserved", /\[ai\][\s\S]*?binding\s*=\s*"AI"/.test(config));
  check("ROOMS class preserved", /name\s*=\s*"ROOMS"[\s\S]*?class_name\s*=\s*"BlockRushRoom"/.test(config));
  check("Knowledge Store class preserved", /name\s*=\s*"KNOWLEDGE_STORE"[\s\S]*?class_name\s*=\s*"KnowledgeLibraryStore"/.test(config));
  check("v1 migration preserved", /tag\s*=\s*"v1"[\s\S]*?new_sqlite_classes\s*=\s*\["BlockRushRoom"\]/.test(config));
  check("v2 migration preserved", /tag\s*=\s*"v2"[\s\S]*?new_sqlite_classes\s*=\s*\["KnowledgeLibraryStore"\]/.test(config));
  check("v3 adds only SitePresence", /tag\s*=\s*"v3"[\s\S]*?new_sqlite_classes\s*=\s*\["SitePresence"\]/.test(config));
  check("secrets are not committed to wrangler.toml", !/KNOWLEDGE_LIBRARY_ADMIN_KEY\s*=|SESSION_SECRET\s*=/.test(config));
}
if (worker) {
  const mount = worker.indexOf("handlePresenceRequest(request, env)");
  const gate = worker.indexOf("This website is not allowed to use the AI service");
  check("Worker retains its default export", worker.includes("export default"));
  check("Worker exports SitePresence", /export\s*\{\s*SitePresence\s*\}/.test(worker));
  check("presence route mounts before origin gate", mount >= 0 && gate > mount);
}
if (presence) {
  check("MAX_BODY_BYTES is exported", /export const MAX_BODY_BYTES\s*=\s*512/.test(presence));
  check("body reader enforces streaming byte ceiling", /stream\.getReader\(\)/.test(presence) && /reader\.cancel\(\)/.test(presence));
  check("body reader does not use request.text()", !/request\.text\(\)/.test(presence));
  check("heartbeat maps oversized body to 413", /body-too-large[\s\S]{0,180}413|413[\s\S]{0,180}body-too-large/.test(presence));
  check("cap limitation is accurately documented", /stored rows only/.test(presence) && /not authentication/.test(presence));
  check("public heartbeat does not return count", /accepted: true/.test(presence) && !/activeVisitors/.test(presence.slice(presence.indexOf("export const PRESENCE_CLIENT_JS"))));
}
if (store) {
  const authAt = store.indexOf("safeEqual(suppliedKey, env.KNOWLEDGE_LIBRARY_ADMIN_KEY)");
  const routeAt = store.indexOf("/api/knowledge-library/admin/presence-report");
  check("admin report route follows the Bearer key check", authAt >= 0 && routeAt > authAt);
  check("admin presence panel exists", store.includes('id="presence-stats"') && store.includes('id="presence-refresh"'));
}
if (index) {
  const matches = [...index.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']*presence\.js[^"']*)["'][^>]*>/gi)];
  check("index.html contains exactly one presence.js script", matches.length === 1);
  check("presence script points to the current Worker", matches.length === 1 && matches[0][1] === "https://nameless-boat-62e5.dgbdr6betbetbc.workers.dev/presence.js");
  const tagAt = matches.length === 1 ? index.indexOf(matches[0][0]) : -1;
  const bodyEnd = index.lastIndexOf("</body>");
  check("presence script is deferred and before body close", matches.length === 1 && /\bdefer\b/i.test(matches[0][0]) && tagAt >= 0 && bodyEnd > tagAt);
}
if (problems.length) {
  console.error("\n" + problems.length + " preflight check(s) failed. Do not deploy.");
  process.exit(1);
}
console.log("\nAll SitePresence preflight checks passed.");
