import { presenceReport } from "../site-presence.js";
import {
  hasValidApprovalSource,
  matchApprovedRecords,
  normalizeTopic,
  resolveGradeBand,
  validateKnowledgeRecord
} from "./record-schema.js";

export const KNOWLEDGE_LIBRARY_LIMIT_BYTES = 500_000_000;
const MAX_IMPORT_RECORDS = 100;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function byteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

function totalBytes(sql) {
  const row = sql.exec(
    "SELECT COALESCE(SUM(length(CAST(record_json AS BLOB))), 0) AS bytes FROM knowledge_records"
  ).toArray()[0];
  return Number(row?.bytes || 0);
}

export class KnowledgeLibraryStore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_records (
        id TEXT PRIMARY KEY,
        topic_key TEXT NOT NULL,
        grade_band TEXT NOT NULL,
        grade_level TEXT,
        difficulty TEXT NOT NULL,
        review_status TEXT NOT NULL,
        record_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    this.sql.exec("CREATE INDEX IF NOT EXISTS idx_knowledge_match ON knowledge_records(review_status, topic_key, grade_band, grade_level, difficulty)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS idx_knowledge_updated ON knowledge_records(updated_at DESC)");
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/internal/summary" && request.method === "GET") {
        const counts = this.sql.exec(
          "SELECT review_status AS status, COUNT(*) AS count FROM knowledge_records GROUP BY review_status"
        ).toArray();
        const byStatus = Object.fromEntries(counts.map((row) => [row.status, Number(row.count)]));
        const pendingRows = this.sql.exec(
          "SELECT record_json FROM knowledge_records WHERE review_status = 'needs-review'"
        ).toArray();
        const eligibleForBulkApproval = pendingRows.filter((row) =>
          hasValidApprovalSource(JSON.parse(row.record_json))
        ).length;
        return json({
          byStatus,
          totalRecords: Object.values(byStatus).reduce((sum, value) => sum + value, 0),
          eligibleForBulkApproval,
          missingSourceForBulkApproval: pendingRows.length - eligibleForBulkApproval,
          contentBytes: totalBytes(this.sql),
          contentLimitBytes: KNOWLEDGE_LIBRARY_LIMIT_BYTES
        });
      }

      if (url.pathname === "/internal/approve-all" && request.method === "POST") {
        const pendingRows = this.sql.exec(
          "SELECT id, record_json FROM knowledge_records WHERE review_status = 'needs-review' ORDER BY id ASC"
        ).toArray();
        let approved = 0;
        let skippedMissingSource = 0;
        this.ctx.storage.transactionSync(() => {
          for (const row of pendingRows) {
            const record = JSON.parse(row.record_json);
            if (!hasValidApprovalSource(record)) {
              skippedMissingSource += 1;
              continue;
            }
            record.reviewStatus = "approved";
            record.updatedAt = new Date().toISOString();
            this.sql.exec(
              "UPDATE knowledge_records SET review_status = 'approved', record_json = ?, updated_at = ? WHERE id = ? AND review_status = 'needs-review'",
              JSON.stringify(record),
              record.updatedAt,
              row.id
            );
            approved += 1;
          }
        });
        return json({
          approved,
          skippedMissingSource,
          totalPendingAtStart: pendingRows.length
        });
      }

      if (url.pathname === "/internal/records" && request.method === "GET") {
        const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 50));
        const rows = this.sql.exec(
          "SELECT record_json FROM knowledge_records ORDER BY updated_at DESC, id ASC LIMIT ?",
          limit
        ).toArray();
        return json({ records: rows.map((row) => JSON.parse(row.record_json)) });
      }

      if (url.pathname === "/internal/import" && request.method === "POST") {
        const body = await request.json();
        const records = Array.isArray(body) ? body : body?.records;
        if (!Array.isArray(records) || records.length < 1 || records.length > MAX_IMPORT_RECORDS) {
          return json({ error: `Import between 1 and ${MAX_IMPORT_RECORDS} records at a time.` }, 400);
        }
        const clean = records.map((record) => validateKnowledgeRecord(record));
        let inserted = 0;
        this.ctx.storage.transactionSync(() => {
          let bytes = totalBytes(this.sql);
          for (const record of clean) {
            const payload = JSON.stringify(record);
            const size = byteLength(payload);
            const exists = this.sql.exec("SELECT id FROM knowledge_records WHERE id = ?", record.id).toArray().length > 0;
            if (exists) continue;
            if (bytes + size > KNOWLEDGE_LIBRARY_LIMIT_BYTES) {
              throw new Error("The Knowledge Library reached its 500 MB safety limit. No records in this import were saved.");
            }
            this.sql.exec(
              "INSERT INTO knowledge_records (id, topic_key, grade_band, grade_level, difficulty, review_status, record_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
              record.id,
              normalizeTopic(record.topic),
              record.gradeBand,
              record.gradeLevel,
              record.difficulty,
              "needs-review",
              payload,
              record.createdAt,
              record.updatedAt
            );
            bytes += size;
            inserted += 1;
          }
        });
        return json({
          inserted,
          skippedExistingIds: clean.length - inserted,
          reviewStatus: "needs-review",
          contentBytes: totalBytes(this.sql),
          contentLimitBytes: KNOWLEDGE_LIBRARY_LIMIT_BYTES
        });
      }

      if (url.pathname === "/internal/update" && request.method === "POST") {
        const body = await request.json();
        if (typeof body?.id !== "string" || !body.record || typeof body.record !== "object") {
          return json({ error: "Provide a record id and corrected record object." }, 400);
        }
        const row = this.sql.exec("SELECT record_json FROM knowledge_records WHERE id = ?", body.id).toArray()[0];
        if (!row) return json({ error: "Knowledge Library record not found." }, 404);
        const previous = JSON.parse(row.record_json);
        const corrected = validateKnowledgeRecord({
          ...previous,
          ...body.record,
          id: previous.id,
          createdAt: previous.createdAt
        });
        const payload = JSON.stringify(corrected);
        const currentBytes = byteLength(row.record_json);
        const nextBytes = byteLength(payload);
        if (totalBytes(this.sql) - currentBytes + nextBytes > KNOWLEDGE_LIBRARY_LIMIT_BYTES) {
          return json({ error: "The correction would exceed the 500 MB Knowledge Library safety limit." }, 413);
        }
        this.ctx.storage.transactionSync(() => {
          this.sql.exec(
            "UPDATE knowledge_records SET topic_key = ?, grade_band = ?, grade_level = ?, difficulty = ?, review_status = 'needs-review', record_json = ?, updated_at = ? WHERE id = ?",
            normalizeTopic(corrected.topic),
            corrected.gradeBand,
            corrected.gradeLevel,
            corrected.difficulty,
            payload,
            corrected.updatedAt,
            corrected.id
          );
        });
        return json({ record: corrected, reviewStatus: "needs-review" });
      }

      if (url.pathname === "/internal/review" && request.method === "POST") {
        const body = await request.json();
        if (typeof body?.id !== "string" || !["approved", "rejected", "needs-review"].includes(body.reviewStatus)) {
          return json({ error: "Provide a record id and an approved, rejected, or needs-review status." }, 400);
        }
        const row = this.sql.exec("SELECT record_json FROM knowledge_records WHERE id = ?", body.id).toArray()[0];
        if (!row) return json({ error: "Knowledge Library record not found." }, 404);
        const record = JSON.parse(row.record_json);
        if (body.reviewStatus === "approved" && (!record.sourceTitle || !record.sourceUrl)) {
          return json({ error: "Add a source title and HTTPS source URL before approving this record." }, 400);
        }
        record.reviewStatus = body.reviewStatus;
        record.reviewNotes = typeof body.reviewNotes === "string" ? body.reviewNotes.slice(0, 2000) : record.reviewNotes;
        record.updatedAt = new Date().toISOString();
        const payload = JSON.stringify(record);
        this.sql.exec(
          "UPDATE knowledge_records SET review_status = ?, record_json = ?, updated_at = ? WHERE id = ?",
          record.reviewStatus,
          payload,
          record.updatedAt,
          record.id
        );
        return json({ record });
      }

      if (url.pathname === "/internal/quiz" && request.method === "POST") {
        const requestBody = await request.json();
        const topicKey = normalizeTopic(requestBody.topic);
        const gradeBand = resolveGradeBand(requestBody.gradeLevel, requestBody.gradeBand);
        if (!topicKey || !gradeBand) return json({ error: "A valid topic and education level are required." }, 400);
        const rows = this.sql.exec(
          "SELECT record_json FROM knowledge_records WHERE review_status = 'approved' AND grade_band = ? AND difficulty = ? ORDER BY id ASC LIMIT 500",
          gradeBand,
          requestBody.difficulty
        ).toArray();
        const records = rows.map((row) => JSON.parse(row.record_json));
        const match = matchApprovedRecords(records, requestBody);
        if (!match.questions) {
          return json({
            error: "There are not enough approved Knowledge Library questions for this exact topic, difficulty, education level, and question count.",
            matched: match.matched,
            required: Number(requestBody.count) || null
          }, 503);
        }
        return json({
          questions: match.questions,
          source: "knowledge_library",
          notice: "AI generation was unavailable, so this quiz was created using approved Knowledge Library questions."
        });
      }

      return json({ error: "Not found." }, 404);
    } catch (error) {
      console.error("Knowledge Library request failed", String(error?.message || error).slice(0, 300));
      return json({ error: String(error?.message || "Knowledge Library request failed.").slice(0, 500) }, 500);
    }
  }
}

function safeEqual(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  if (a.length !== b.length) return false;
  let result = 0;
  for (let index = 0; index < a.length; index += 1) result |= a[index] ^ b[index];
  return result === 0;
}

async function storeRequest(env, path, init = {}) {
  if (!env.KNOWLEDGE_STORE) {
    return json({ error: "The Knowledge Library storage binding is not configured." }, 503);
  }
  const id = env.KNOWLEDGE_STORE.idFromName("block-rush-approved-knowledge");
  const stub = env.KNOWLEDGE_STORE.get(id);
  return stub.fetch(new Request(`https://knowledge-library.internal${path}`, init));
}

export async function getApprovedKnowledgeQuiz(body, env) {
  return storeRequest(env, "/internal/quiz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

export async function handleKnowledgeLibraryAdminRoute(request, env, url) {
  if (!env.KNOWLEDGE_LIBRARY_ADMIN_KEY) {
    return json({ error: "The Knowledge Library admin key has not been configured yet." }, 503);
  }
  const authorization = request.headers.get("Authorization") || "";
  const suppliedKey = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!safeEqual(suppliedKey, env.KNOWLEDGE_LIBRARY_ADMIN_KEY)) {
    return json({ error: "Admin authorization is required." }, 401);
  }

  if (url.pathname === "/api/knowledge-library/admin/presence-report" && request.method === "GET") {
    return presenceReport(env);
  }

  if (url.pathname === "/api/knowledge-library/admin/summary" && request.method === "GET") {
    return storeRequest(env, "/internal/summary");
  }
  if (url.pathname === "/api/knowledge-library/admin/approve-all" && request.method === "POST") {
    return storeRequest(env, "/internal/approve-all", { method: "POST" });
  }
  if (url.pathname === "/api/knowledge-library/admin/records" && request.method === "GET") {
    const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 50));
    return storeRequest(env, `/internal/records?limit=${limit}`);
  }
  if (url.pathname === "/api/knowledge-library/admin/records" && request.method === "POST") {
    return storeRequest(env, "/internal/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text()
    });
  }

  const editMatch = url.pathname.match(/^\/api\/knowledge-library\/admin\/records\/([A-Za-z0-9._:-]+)$/);
  if (editMatch && request.method === "PUT") {
    const body = await request.json();
    return storeRequest(env, "/internal/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record: body.record || body, id: editMatch[1] })
    });
  }

  const reviewMatch = url.pathname.match(/^\/api\/knowledge-library\/admin\/records\/([A-Za-z0-9._:-]+)\/review$/);
  if (reviewMatch && request.method === "POST") {
    const body = await request.json();
    return storeRequest(env, "/internal/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, id: reviewMatch[1] })
    });
  }

  return json({ error: "Not found." }, 404);
}

export function knowledgeLibraryAdminPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Block Rush · Knowledge Library Admin</title>
<style>
:root{color-scheme:light;font-family:system-ui,sans-serif;background:#f4f5fb;color:#20243b}
body{margin:0;padding:24px}.wrap{max-width:1000px;margin:auto}.panel{background:white;border:1px solid #e2e5ef;border-radius:16px;padding:20px;margin:16px 0;box-shadow:0 4px 18px #20243b0b}
h1{margin:0 0 8px}label{display:block;font-weight:700;margin:12px 0 6px}input,textarea{box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd0df;border-radius:9px;font:inherit}textarea{min-height:170px;font-family:ui-monospace,monospace}button{border:0;border-radius:9px;padding:10px 14px;font-weight:700;cursor:pointer;background:#263a8b;color:white;margin:6px 6px 6px 0}button:disabled{opacity:.45;cursor:not-allowed}.muted{color:#68708a}.status{min-height:24px}.record{border:1px solid #e5e7ef;border-radius:12px;padding:14px;margin:12px 0}.record h3{margin:0 0 6px}.pill{display:inline-block;padding:3px 8px;border-radius:20px;background:#edf0fb;font-size:12px}
</style>
</head>
<body><main class="wrap">
<h1>Block Rush Knowledge Library</h1>
<p class="muted">Admin review only. Imported records start as needs-review and are never used in player quizzes until approved.</p>
<section class="panel">
<label for="key">Knowledge Library admin key</label>
<input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="Enter the Worker secret">
<button id="connect">Connect to review library</button>
<p id="status" class="status" role="status" aria-live="polite"></p>
<div id="summary" class="muted"></div>
</section>
<section class="panel">
<h2>Live website visitors</h2>
<div id="presence-stats" class="muted">Connect with the admin key to load the live count.</div>
<p id="presence-note" class="muted"></p>
<p id="presence-explain" class="muted"></p>
<button id="presence-refresh" disabled>Refresh now</button>
<span class="muted">Refreshes every 20 seconds. Counts browser sessions, not necessarily individual people.</span>
</section>
<section class="panel">
<h2>Import question records</h2>
<p class="muted">Paste a JSON array of records. Imports are capped at 100 records per batch. All imported records are forced to needs-review.</p>
<textarea id="records" spellcheck="false" placeholder='[{"id":"science-cell-001","subject":"Science","topic":"Cells","gradeBand":"middle-school","gradeLevel":null,"difficulty":"easy","question":"...","answers":["...","...","...","..."],"correctIndex":0,"explanation":"...","sourceTitle":"...","sourceUrl":"https://..."}]'></textarea>
<button id="import">Import as needs-review</button>
</section>
<section class="panel">
<h2>Review records</h2>
<p class="muted">Bulk approval checks only that each pending question has a source title and an HTTPS source link. It does not verify the answer or confirm that the source supports it. Review the batch yourself before using this action.</p>
<button id="approve-all" disabled>Approve all eligible questions (0)</button>
<div id="list" class="muted">Connect with the admin key to load records.</div>
</section>
</main>
<script>
let adminKey="";
let latestSummary=null;
const statusNode=document.getElementById("status");
const approveAllButton=document.getElementById("approve-all");
async function api(path,init={}){const response=await fetch(path,{...init,headers:{...(init.headers||{}),Authorization:"Bearer "+adminKey}});const data=await response.json();if(!response.ok)throw new Error(data.error||"Request failed.");return data;}
async function refresh(){const [summary,items]=await Promise.all([api("/api/knowledge-library/admin/summary"),api("/api/knowledge-library/admin/records?limit=100")]);latestSummary=summary;document.getElementById("summary").textContent="Records: "+summary.totalRecords+" · Approved: "+(summary.byStatus.approved||0)+" · Needs review: "+(summary.byStatus["needs-review"]||0)+" · Eligible for bulk approval: "+(summary.eligibleForBulkApproval||0)+" · Missing source details: "+(summary.missingSourceForBulkApproval||0)+" · Content: "+summary.contentBytes+" / "+summary.contentLimitBytes+" bytes";approveAllButton.textContent="Approve all eligible questions ("+(summary.eligibleForBulkApproval||0)+")";approveAllButton.disabled=!(summary.eligibleForBulkApproval>0);const list=document.getElementById("list");list.replaceChildren();for(const item of items.records){const card=document.createElement("article");card.className="record";const title=document.createElement("h3");title.textContent=item.question;const meta=document.createElement("p");meta.className="muted";meta.textContent=item.subject+" · "+item.topic+" · "+item.gradeBand+" · "+item.difficulty+" · "+item.reviewStatus;const choices=document.createElement("p");choices.textContent="Choices: "+item.answers.map((answer,index)=>(index===item.correctIndex?"✓ ":"")+String.fromCharCode(65+index)+". "+answer).join(" | ");const explanation=document.createElement("p");explanation.textContent="Explanation: "+item.explanation;const source=document.createElement("p");source.className="muted";source.textContent="Source: "+(item.sourceTitle||"Not provided")+" · "+(item.sourceUrl||"No URL");const editor=document.createElement("textarea");editor.value=JSON.stringify(item,null,2);editor.setAttribute("aria-label","Edit or correct "+item.id);card.append(title,meta,choices,explanation,source,editor);const save=document.createElement("button");save.textContent="Save correction (needs review)";save.addEventListener("click",async()=>{try{const corrected=JSON.parse(editor.value);await api("/api/knowledge-library/admin/records/"+encodeURIComponent(item.id),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({record:corrected})});statusNode.textContent="Correction saved. The record returned to needs-review.";await refresh();}catch(error){statusNode.textContent=error.message;}});card.append(save);if(item.reviewStatus!=="approved"&&item.reviewStatus!=="rejected"){const approve=document.createElement("button");approve.textContent="Approve";approve.addEventListener("click",()=>review(item.id,"approved"));const reject=document.createElement("button");reject.textContent="Reject";reject.addEventListener("click",()=>review(item.id,"rejected"));card.append(approve,reject);}list.append(card);}}
async function review(id,reviewStatus){try{await api("/api/knowledge-library/admin/records/"+encodeURIComponent(id)+"/review",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reviewStatus})});statusNode.textContent="Record updated.";await refresh();}catch(error){statusNode.textContent=error.message;}}
approveAllButton.addEventListener("click",async()=>{const eligible=latestSummary?.eligibleForBulkApproval||0;if(!eligible)return;const confirmed=window.confirm("Approve all "+eligible+" pending questions that have a source title and an HTTPS source link? This checks source formatting only; it does NOT verify the answers or confirm that the sources support them. Continue only if you have reviewed this batch. Questions without source details will remain needs-review.");if(!confirmed)return;approveAllButton.disabled=true;try{const result=await api("/api/knowledge-library/admin/approve-all",{method:"POST"});statusNode.textContent="Bulk approval complete: "+result.approved+" approved; "+result.skippedMissingSource+" left in needs-review because source details are missing or invalid.";await refresh();}catch(error){statusNode.textContent=error.message;await refresh();}});
document.getElementById("connect").addEventListener("click",async()=>{adminKey=document.getElementById("key").value.trim();try{await refresh();statusNode.textContent="Connected. The admin key is held only in this page's memory."; }catch(error){adminKey="";statusNode.textContent=error.message;}});
let presenceTimer=null;
async function refreshPresence(){
  if(!adminKey)return;
  document.getElementById("presence-refresh").disabled=false;
  if(!presenceTimer)presenceTimer=setInterval(refreshPresence,20000);
  try{
    const report=await api("/api/knowledge-library/admin/presence-report");
    document.getElementById("presence-stats").textContent="Active browser sessions: "+report.activeVisitors;
    document.getElementById("presence-note").textContent="Collected: "+report.collectedAt+" · Active window: "+report.windowSeconds+" seconds · Heartbeat: "+report.heartbeatSeconds+" seconds.";
    document.getElementById("presence-explain").textContent=[report.explanation,report.disclaimer,report.deduplication,report.limitations,report.tracking].filter(Boolean).join(" ");
  }catch(error){
    if(/authorization|admin key/i.test(error.message)){
      if(presenceTimer){clearInterval(presenceTimer);presenceTimer=null;}
      document.getElementById("presence-refresh").disabled=true;
    }
    document.getElementById("presence-note").textContent="Presence report error: "+error.message;
  }
}
document.getElementById("connect").addEventListener("click",refreshPresence);
document.getElementById("presence-refresh").addEventListener("click",refreshPresence);
document.getElementById("import").addEventListener("click",async()=>{try{await api("/api/knowledge-library/admin/records",{method:"POST",headers:{"Content-Type":"application/json"},body:document.getElementById("records").value});statusNode.textContent="Imported. New records are needs-review.";await refresh();}catch(error){statusNode.textContent=error.message;}});
</script>
</body></html>`;
}
