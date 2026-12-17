const quizSchema = (count) => ({
  type: "object",
  properties: {
    questions: {
      type: "array",
      minItems: count,
      maxItems: count,
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          answers: {
            type: "array",
            minItems: 4,
            maxItems: 4,
            items: { type: "string" }
          },
          correct: { type: "integer", minimum: 0, maximum: 3 }
        },
        required: ["question", "answers", "correct"],
        additionalProperties: false
      }
    }
  },
  required: ["questions"],
  additionalProperties: false
});

function jsonResponse(data, status, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(data === null ? null : JSON.stringify(data), { status, headers });
}

function allowedOrigin(origin, env) {
  const allowedOrigins = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return origin && allowedOrigins.includes(origin) ? origin : null;
}

function validateQuestionSet(questions, count) {
  if (!Array.isArray(questions) || questions.length !== count) {
    throw new Error("The AI provider returned an invalid question set.");
  }
  return questions.map((item) => {
    if (!item || typeof item.question !== "string" || !item.question.trim() ||
        !Array.isArray(item.answers) || item.answers.length !== 4 ||
        item.answers.some((answer) => typeof answer !== "string" || !answer.trim()) ||
        !Number.isInteger(item.correct) || item.correct < 0 || item.correct > 3) {
      throw new Error("The AI provider returned an invalid question.");
    }
    return {
      question: item.question.trim(),
      answers: item.answers.map((answer) => answer.trim()),
      correct: item.correct
    };
  });
}

async function generateQuiz(body, env) {
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const difficulty = body.difficulty;
  const count = body.count;
  if (topic.length < 3 || topic.length > 120) {
    return { error: "Topic must be between 3 and 120 characters.", status: 400 };
  }
  if (!["easy", "medium", "hard"].includes(difficulty)) {
    return { error: "Choose an available difficulty.", status: 400 };
  }
  if (![5, 10, 15, 20].includes(count)) {
    return { error: "Choose 5, 10, 15, or 20 questions.", status: 400 };
  }
  if (!env.AI || typeof env.AI.run !== "function") {
    return { error: "Cloudflare Workers AI is not configured on the backend.", status: 503 };
  }

  try {
    const inference = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        {
          role: "system",
          content: "You create accurate, age-appropriate educational multiple-choice quizzes. Follow the requested topic and difficulty exactly. Return exactly the requested number of questions. Every question must have four distinct answer choices and exactly one correct answer. The correct field is the zero-based index of the correct answer. Use clear, unambiguous wording. Do not include markdown, introductions, explanations, or extra fields."
        },
        {
          role: "user",
          content: `Create exactly ${count} ${difficulty}-difficulty multiple-choice questions about: ${topic}. Make every question genuinely about this topic and calibrate its knowledge level to the requested difficulty.`
        }
      ],
      response_format: {
        type: "json_schema",
        json_schema: quizSchema(count)
      },
      max_tokens: Math.min(4096, Math.max(1024, count * 180)),
      temperature: 0.35,
      top_p: 0.9
    });

    const modelOutput = inference && Object.prototype.hasOwnProperty.call(inference, "response")
      ? inference.response
      : inference;
    const parsed = typeof modelOutput === "string"
      ? JSON.parse(modelOutput)
      : modelOutput;
    return { questions: validateQuestionSet(parsed && parsed.questions, count) };
  } catch (error) {
    console.error("Cloudflare Workers AI quiz generation failed:", error instanceof Error ? error.message : "unknown error");
    return {
      error: "The free AI quiz service could not complete that request. Please try again later.",
      status: 503
    };
  }
}

async function generateSong(body, env) {
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const style = typeof body.style === "string" ? body.style.trim() : "";
  const duration = body.duration;
  if (prompt.length < 10 || prompt.length > 400) {
    return { error: "Describe your song in 10 to 400 characters.", status: 400 };
  }
  if (!["Pop", "Hip-hop", "Rock", "Electronic", "Jazz", "Classical", "Lo-fi", "Surprise me"].includes(style)) {
    return { error: "Choose an available music style.", status: 400 };
  }
  if (![10, 15, 20].includes(duration)) {
    return { error: "Choose a song length of 10, 15, or 20 seconds.", status: 400 };
  }
  if (!env.REPLICATE_API_TOKEN) {
    return { error: "Song generation is not configured on the backend.", status: 503 };
  }

  const response = await fetch("https://api.replicate.com/v1/models/meta/musicgen/predictions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.REPLICATE_API_TOKEN}`,
      "Content-Type": "application/json",
      "Prefer": "wait=60"
    },
    body: JSON.stringify({
      input: {
        prompt: `Instrumental ${style} music: ${prompt}. Create a polished short music track without vocals.`,
        duration
      }
    })
  });
  if (!response.ok) {
    console.error("Replicate song request failed with status", response.status);
    return { error: "The song service could not start audio generation. Please try again.", status: 502 };
  }

  let prediction = await response.json();
  if (prediction.status !== "succeeded" && prediction.status !== "failed" &&
      prediction.status !== "canceled" && prediction.urls?.get) {
    let pollUrl;
    try {
      pollUrl = new URL(prediction.urls.get);
    } catch {
      return { error: "The song service returned an invalid job URL.", status: 502 };
    }
    if (pollUrl.origin !== "https://api.replicate.com") {
      return { error: "The song service returned an invalid job URL.", status: 502 };
    }
    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const pollResponse = await fetch(pollUrl, {
        headers: { "Authorization": `Bearer ${env.REPLICATE_API_TOKEN}` }
      });
      if (!pollResponse.ok) {
        console.error("Replicate song polling failed with status", pollResponse.status);
        return { error: "The song service could not finish audio generation. Please try again.", status: 502 };
      }
      prediction = await pollResponse.json();
      if (prediction.status === "succeeded" || prediction.status === "failed" ||
          prediction.status === "canceled") break;
    }
  }
  if (prediction.status !== "succeeded") {
    const status = prediction.status === "failed" || prediction.status === "canceled" ? 502 : 504;
    return {
      error: status === 504
        ? "Song generation is taking too long. Please try again."
        : "The song service could not finish audio generation. Please try again.",
      status
    };
  }
  const output = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
  let audioUrl;
  try {
    audioUrl = new URL(output);
  } catch {
    return { error: "The song service returned an invalid audio file.", status: 502 };
  }
  if (audioUrl.protocol !== "https:") {
    return { error: "The song service returned an invalid audio file.", status: 502 };
  }
  return { audioUrl: audioUrl.toString() };
}



function accountHex(bytes) { return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join(""); }
function accountSecret(size = 32) { const bytes = new Uint8Array(size); crypto.getRandomValues(bytes); return accountHex(bytes); }
function randomRecoveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => alphabet[value % alphabet.length]).join("");
}
function normalizeRecovery(value) {
  return typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
}
function displayRecovery(value) {
  return value.match(/.{1,4}/g).join("-");
}
async function accountHash(value) {
  return accountHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
function accountName(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 18) : "";
}
function playerProfile(row) {
  return {
    id: row.player_id,
    name: row.display_name,
    displayName: row.display_name,
    coins: Number(row.coins || 0),
    bestScore: Number(row.best_score || 0),
    dailyAnswers: Number(row.daily_answers || 0),
    streakDays: Number(row.streak_days || 0)
  };
}
async function findPlayerByToken(request, env) {
  if (!env.DB) return null;
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  return env.DB.prepare(
    "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE token_hash = ?"
  ).bind(await accountHash(token)).first();
}
async function handlePlayerApi(request, env, path, body) {
  if (!env.DB) return { error: "Player accounts are not configured yet. The player database setup must be completed first.", status: 503 };
  if (path === "/api/player/register") {
    const name = accountName(body.displayName || body.name);
    if (name.length < 2) return { error: "Choose a player name between 2 and 18 characters.", status: 400 };
    const playerId = crypto.randomUUID();
    const token = accountSecret();
    const recoveryCode = randomRecoveryCode();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO players (player_id, display_name, token_hash, recovery_hash) VALUES (?, ?, ?, ?)")
        .bind(playerId, name, await accountHash(token), await accountHash(recoveryCode)),
      env.DB.prepare("INSERT INTO player_stats (player_id) VALUES (?)").bind(playerId)
    ]);
    const row = await env.DB.prepare(
      "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE player_id = ?"
    ).bind(playerId).first();
    return { playerId, token, recoveryCode: displayRecovery(recoveryCode), profile: playerProfile(row) };
  }

  if (path === "/api/player/recover") {
    const recoveryCode = normalizeRecovery(body.recoveryCode);
    if (!/^[A-HJ-NP-Z2-9]{12}$/.test(recoveryCode)) {
      return { error: "Enter your 12-character recovery code.", status: 400 };
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const ipHash = await accountHash(ip);
    const windowStart = Math.floor(Date.now() / 600000) * 600;
    const attempt = await env.DB.prepare(
      "INSERT INTO recovery_attempts (ip_hash, window_start, attempts) VALUES (?, ?, 1) " +
      "ON CONFLICT(ip_hash, window_start) DO UPDATE SET attempts = attempts + 1 RETURNING attempts"
    ).bind(ipHash, windowStart).first();
    if (attempt && Number(attempt.attempts) > 5) {
      return { error: "Too many recovery attempts. Please wait 10 minutes and try again.", status: 429 };
    }
    const old = await env.DB.prepare(
      "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE recovery_hash = ?"
    ).bind(await accountHash(recoveryCode)).first();
    if (!old) return { error: "That recovery code was not recognized.", status: 401 };
    const token = accountSecret();
    const newRecoveryCode = randomRecoveryCode();
    await env.DB.batch([
      env.DB.prepare("UPDATE players SET token_hash = ?, recovery_hash = ?, updated_at = datetime('now') WHERE player_id = ?")
        .bind(await accountHash(token), await accountHash(newRecoveryCode), old.player_id),
      env.DB.prepare("DELETE FROM recovery_attempts WHERE ip_hash = ?").bind(ipHash)
    ]);
    return { playerId: old.player_id, token, recoveryCode: displayRecovery(newRecoveryCode), profile: playerProfile(old) };
  }

  const player = await findPlayerByToken(request, env);
  if (!player) return { error: "Sign in to your player account first.", status: 401 };

  if (path === "/api/player/me") return { profile: playerProfile(player) };

  if (path === "/api/player/name") {
    const name = accountName(body.displayName || body.name);
    if (name.length < 2) return { error: "Player names must contain 2 to 18 characters.", status: 400 };
    await env.DB.prepare("UPDATE players SET display_name = ?, updated_at = datetime('now') WHERE player_id = ?")
      .bind(name, player.player_id).run();
    const updated = await env.DB.prepare(
      "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE player_id = ?"
    ).bind(player.player_id).first();
    return { profile: playerProfile(updated) };
  }

  if (path === "/api/player/import") {
    const coins = Number.isSafeInteger(body.coins) ? Math.max(0, Math.min(body.coins, 100000000)) : 0;
    const bestScore = Number.isSafeInteger(body.bestScore) ? Math.max(0, Math.min(body.bestScore, 100)) : 0;
    const dailyAnswers = Number.isSafeInteger(body.dailyAnswers) ? Math.max(0, Math.min(body.dailyAnswers, 10)) : 0;
    const imported = await env.DB.prepare(
      "INSERT OR IGNORE INTO progress_imports (player_id, source) VALUES (?, 'localStorage')"
    ).bind(player.player_id).run();
    if (imported.meta && imported.meta.changes === 1) {
      await env.DB.prepare(
        "UPDATE players SET coins = MAX(coins, ?), best_score = MAX(best_score, ?), daily_answers = MAX(daily_answers, ?), updated_at = datetime('now') WHERE player_id = ?"
      ).bind(coins, bestScore, dailyAnswers, player.player_id).run();
    }
    const updated = await env.DB.prepare(
      "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE player_id = ?"
    ).bind(player.player_id).first();
    return { imported: !!(imported.meta && imported.meta.changes === 1), profile: playerProfile(updated) };
  }

  return { error: "Not found.", status: 404 };
}

async function handleQuizApi(request, env, path, body) {
  if (!env.DB) return { error: "Player accounts are not configured yet.", status: 503 };
  const player = await findPlayerByToken(request, env);
  if (!player) return { error: "Sign in to save and score this quiz.", status: 401 };

  if (path === "/api/quiz/session") {
    const recent = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM quiz_sessions WHERE player_id = ? AND created_at >= datetime('now', '-1 hour')"
    ).bind(player.player_id).first();
    if (Number(recent.total || 0) >= 10) {
      return { error: "You have reached the quiz limit for this hour. Please try again later.", status: 429 };
    }
    const generated = await generateQuiz(body, env);
    if (generated.error) return generated;
    const sessionId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO quiz_sessions (session_id, player_id, questions_json, question_count) VALUES (?, ?, ?, ?)"
    ).bind(sessionId, player.player_id, JSON.stringify(generated.questions), generated.questions.length).run();
    const questions = generated.questions.map(item => ({ question: item.question, answers: item.answers }));
    return { sessionId, questions, profile: playerProfile(player) };
  }

  if (path === "/api/quiz/answer") {
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    const questionIndex = body.questionIndex;
    const choice = body.choice;
    if (!/^[a-f0-9-]{36}$/i.test(sessionId) || !Number.isInteger(questionIndex) || questionIndex < 0 ||
        !Number.isInteger(choice) || choice < 0 || choice > 3) {
      return { error: "That answer was not valid.", status: 400 };
    }
    const session = await env.DB.prepare(
      "SELECT questions_json, question_count, completed_at FROM quiz_sessions WHERE session_id = ? AND player_id = ?"
    ).bind(sessionId, player.player_id).first();
    if (!session) return { error: "Quiz session not found.", status: 404 };
    if (session.completed_at) return { error: "This quiz has already been completed.", status: 409 };
    if (questionIndex >= session.question_count) return { error: "That question number is not valid.", status: 400 };
    const questions = JSON.parse(session.questions_json);
    const answeredCount = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM quiz_answers WHERE session_id = ?"
    ).bind(sessionId).first();
    if (questionIndex > Number(answeredCount.total || 0)) {
      return { error: "Please answer the questions in order.", status: 409 };
    }
    const correct = choice === questions[questionIndex].correct;
    const inserted = await env.DB.prepare(
      "INSERT OR IGNORE INTO quiz_answers (session_id, question_index, choice, correct) VALUES (?, ?, ?, ?)"
    ).bind(sessionId, questionIndex, choice, correct ? 1 : 0).run();
    if (inserted.meta && inserted.meta.changes === 0) {
      const prior = await env.DB.prepare(
        "SELECT choice, correct FROM quiz_answers WHERE session_id = ? AND question_index = ?"
      ).bind(sessionId, questionIndex).first();
      return { correct: !!(prior && prior.correct === 1), alreadyAnswered: true };
    }
    if (correct) {
      await env.DB.prepare(
        "UPDATE players SET coins = coins + 25, daily_answers = CASE WHEN last_played_on = date('now') THEN MIN(daily_answers + 1, 10) ELSE 1 END, streak_days = CASE WHEN last_played_on = date('now') THEN streak_days WHEN last_played_on = date('now', '-1 day') THEN streak_days + 1 ELSE 1 END, last_played_on = date('now'), updated_at = datetime('now') WHERE player_id = ?"
      ).bind(player.player_id).run();
    } else {
      await env.DB.prepare(
        "UPDATE players SET daily_answers = CASE WHEN last_played_on = date('now') THEN MIN(daily_answers + 1, 10) ELSE 1 END, streak_days = CASE WHEN last_played_on = date('now') THEN streak_days WHEN last_played_on = date('now', '-1 day') THEN streak_days + 1 ELSE 1 END, last_played_on = date('now'), updated_at = datetime('now') WHERE player_id = ?"
      ).bind(player.player_id).run();
    }
    await env.DB.prepare(
      "UPDATE player_stats SET questions_answered = questions_answered + 1, questions_correct = questions_correct + ?, updated_at = datetime('now') WHERE player_id = ?"
    ).bind(correct ? 1 : 0, player.player_id).run();
    return { correct, coinsAwarded: correct ? 25 : 0 };
  }

  if (path === "/api/quiz/complete") {
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) return { error: "That quiz session was not valid.", status: 400 };
    const session = await env.DB.prepare(
      "SELECT question_count, completed_at FROM quiz_sessions WHERE session_id = ? AND player_id = ?"
    ).bind(sessionId, player.player_id).first();
    if (!session) return { error: "Quiz session not found.", status: 404 };
    if (!session.completed_at) {
      const claimed = await env.DB.prepare(
        "UPDATE quiz_sessions SET completed_at = datetime('now') WHERE session_id = ? AND player_id = ? AND completed_at IS NULL"
      ).bind(sessionId, player.player_id).run();
      if (claimed.meta && claimed.meta.changes === 1) {
        const counts = await env.DB.prepare(
          "SELECT COUNT(*) AS answered, SUM(correct) AS correct FROM quiz_answers WHERE session_id = ?"
        ).bind(sessionId).first();
        const percent = Math.round((Number(counts.correct || 0) / Number(session.question_count || 1)) * 100);
        await env.DB.batch([
          env.DB.prepare("UPDATE player_stats SET games_played = games_played + 1, updated_at = datetime('now') WHERE player_id = ?")
            .bind(player.player_id),
          env.DB.prepare("UPDATE players SET best_score = MAX(best_score, ?), updated_at = datetime('now') WHERE player_id = ?")
            .bind(percent, player.player_id)
        ]);
      }
    }
    const updated = await env.DB.prepare(
      "SELECT player_id, display_name, coins, best_score, daily_answers, streak_days FROM players WHERE player_id = ?"
    ).bind(player.player_id).first();
    const counts = await env.DB.prepare(
      "SELECT COUNT(*) AS answered, SUM(correct) AS correct FROM quiz_answers WHERE session_id = ?"
    ).bind(sessionId).first();
    return {
      score: Number(counts.correct || 0),
      answered: Number(counts.answered || 0),
      total: Number(session.question_count),
      profile: playerProfile(updated)
    };
  }

  return { error: "Not found.", status: 404 };
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get("Origin"), env);
    if (!origin) return jsonResponse({ error: "This website is not allowed to use the game service." }, 403);
    if (request.method === "OPTIONS") return jsonResponse(null, 204, origin);
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/rooms/")) {
      const match = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{8})$/);
      if (!match || request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
        return jsonResponse({ error: "A valid room code and WebSocket connection are required." }, 400, origin);
      }
      if (!env.ROOMS) return jsonResponse({ error: "Online rooms are not configured on the server." }, 503, origin);
      const id = env.ROOMS.idFromName(match[1]);
      return env.ROOMS.get(id).fetch(request);
    }

    if (url.pathname.startsWith("/api/player/") || url.pathname.startsWith("/api/quiz/")) {
      if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, origin);
      const contentLength = Number(request.headers.get("Content-Length") || 0);
      if (contentLength > 8192) return jsonResponse({ error: "Request is too large." }, 413, origin);
      let body;
      try { body = await request.json(); } catch { return jsonResponse({ error: "Send valid JSON." }, 400, origin); }
      try {
        const result = url.pathname.startsWith("/api/player/")
          ? await handlePlayerApi(request, env, url.pathname, body)
          : await handleQuizApi(request, env, url.pathname, body);
        const status = result.status || 200;
        if (result.error) return jsonResponse({ error: result.error }, status, origin);
        return jsonResponse(result, status, origin);
      } catch (error) {
        console.error("Player or quiz API failed", error && error.message ? error.message : "unknown error");
        return jsonResponse({ error: "The player service could not complete that request. Please try again." }, 500, origin);
      }
    }

    if (url.pathname !== "/api/quiz" && url.pathname !== "/api/song") {
      return jsonResponse({ error: "Not found." }, 404, origin);
    }
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, origin);
    if (Number(request.headers.get("Content-Length") || 0) > 8192) {
      return jsonResponse({ error: "Request is too large." }, 413, origin);
    }
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: "Send a valid JSON request." }, 400, origin); }
    try {
      const result = url.pathname === "/api/quiz" ? await generateQuiz(body, env) : await generateSong(body, env);
      const status = result.status || 200;
      if (result.error) return jsonResponse({ error: result.error }, status, origin);
      return jsonResponse(result, status, origin);
    } catch (error) {
      console.error("AI generation request failed", error && error.message ? error.message : "unknown error");
      return jsonResponse({ error: "AI generation failed. Please try again." }, 502, origin);
    }
  }
};

export class BlockRushRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async loadRoom() {
    return (await this.state.storage.get("room")) || null;
  }
  async saveRoom(room) {
    await this.state.storage.put("room", room);
  }
  snapshot(room) {
    return {
      code: room.code,
      phase: room.phase,
      hostPlayerId: room.hostPlayerId,
      questionIndex: room.questionIndex,
      total: room.questions.length,
      players: room.players.map(player => ({
        id: player.id,
        name: player.name,
        score: player.score,
        connected: player.connected,
        answered: player.answer !== null
      }))
    };
  }
  send(socket, payload) {
    try { socket.send(JSON.stringify(payload)); } catch {}
  }
  broadcast(payload) {
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() || {};
      if (attachment.authenticated) this.send(socket, payload);
    }
  }
  async alarm() {
    await this.state.storage.delete("room");
  }
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required", { status: 426 });
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const playerId = url.searchParams.get("playerId") || "";
    const name = accountName(url.searchParams.get("name") || "");
    if (!["create", "join"].includes(action) || !/^[a-f0-9-]{36}$/i.test(playerId) || name.length < 2) {
      return new Response("Invalid room request", { status: 400 });
    }
    let room = await this.loadRoom();
    if (action === "create") {
      if (room) return new Response("That room code is already in use. Create another room.", { status: 409 });
      room = {
        code: url.pathname.split("/").pop(),
        phase: "lobby",
        hostPlayerId: playerId,
        players: [],
        questions: [],
        questionIndex: 0,
        createdAt: Date.now()
      };
      await this.saveRoom(room);
      await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
    } else if (!room) {
      return new Response("Room not found. Check the code and try again.", { status: 404 });
    }
    const existing = room.players.find(player => player.id === playerId);
    if (!existing && (room.phase !== "lobby" || room.players.length >= 2)) {
      return new Response("This match has already started or is full.", { status: 409 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({
      playerId,
      name,
      action,
      connectionId: accountSecret(12),
      authenticated: false
    });
    this.send(server, { type: "auth_required" });
    return new Response(null, { status: 101, webSocket: client });
  }
  async authenticateSocket(socket, message) {
    const attachment = socket.deserializeAttachment() || {};
    const room = await this.loadRoom();
    if (!room || attachment.authenticated) return;
    let account = null;
    if (typeof message.token === "string" && /^[a-f0-9]{64}$/i.test(message.token) && this.env.DB) {
      account = await this.env.DB.prepare(
        "SELECT player_id, display_name FROM players WHERE token_hash = ?"
      ).bind(await accountHash(message.token)).first();
      if (account && account.player_id !== attachment.playerId) account = null;
    }
    let guestToken = typeof message.guestToken === "string" ? message.guestToken : "";
    if (!account && !/^[a-f0-9]{64}$/i.test(guestToken)) {
      this.send(socket, { type: "auth_failed", message: "Could not verify this player. Please reconnect." });
      socket.close(1008, "Authentication required");
      return;
    }
    let player = room.players.find(item => item.id === attachment.playerId);
    if (player) {
      if (player.account) {
        if (!account) {
          this.send(socket, { type: "auth_failed", message: "Sign in to the same player account to rejoin." });
          socket.close(1008, "Account authentication failed");
          return;
        }
      } else {
        if (account || player.guestTokenHash !== await accountHash(guestToken)) {
          this.send(socket, { type: "auth_failed", message: "This guest seat belongs to a different browser session." });
          socket.close(1008, "Guest authentication failed");
          return;
        }
      }
      player.connected = true;
      player.name = account ? account.display_name : attachment.name;
      player.connectionId = attachment.connectionId;
    } else {
      if (room.phase !== "lobby" || room.players.length >= 2) {
        this.send(socket, { type: "error", message: "This room is full or the match has started." });
        socket.close(1008, "Room unavailable");
        return;
      }
      player = {
        id: attachment.playerId,
        name: account ? account.display_name : attachment.name,
        account: !!account,
        guestTokenHash: account ? null : await accountHash(guestToken),
        score: 0,
        answer: null,
        connected: true,
        connectionId: attachment.connectionId
      };
      room.players.push(player);
    }
    await this.saveRoom(room);
    socket.serializeAttachment({ ...attachment, authenticated: true, account: !!account });
    this.send(socket, { type: "authed", playerId: player.id });
    this.broadcast({ type: "room", room: this.snapshot(room) });
    if (room.phase === "playing") {
      const question = room.questions[room.questionIndex];
      this.send(socket, {
        type: "question",
        index: room.questionIndex,
        total: room.questions.length,
        question: { question: question.question, answers: question.answers },
        players: this.snapshot(room).players
      });
    } else if (room.phase === "reveal") {
      const question = room.questions[room.questionIndex];
      const results = room.players.map(item => ({
        id: item.id,
        correct: item.answer === question.correct,
        answer: item.answer
      }));
      this.send(socket, { type: "reveal", correct: question.correct, results, players: this.snapshot(room).players });
    } else if (room.phase === "finished") {
      this.send(socket, { type: "finished", players: this.snapshot(room).players });
    }
  }
  async recordMatch(room) {
    if (!this.env.DB) return;
    const players = room.players;
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      if (!player.account) continue;
      const opponent = players.find(item => item.id !== player.id);
      if (!opponent) continue;
      const result = player.score > opponent.score ? "win" : player.score < opponent.score ? "loss" : "tie";
      const matchId = room.code + ":" + player.id + ":" + room.createdAt;
      const inserted = await this.env.DB.prepare(
        "INSERT OR IGNORE INTO match_results (match_id, room_code, player_id, score, opponent_score, result) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(matchId, room.code, player.id, player.score, opponent.score, result).run();
      if (inserted.meta && inserted.meta.changes === 1) {
        const field = result === "win" ? "multiplayer_wins" : result === "loss" ? "multiplayer_losses" : "multiplayer_ties";
        await this.env.DB.prepare(
          "UPDATE player_stats SET " + field + " = " + field + " + 1, updated_at = datetime('now') WHERE player_id = ?"
        ).bind(player.id).run();
      }
    }
  }
  async webSocketMessage(socket, rawMessage) {
    if (typeof rawMessage !== "string" || rawMessage.length > 4096) return;
    let message;
    try { message = JSON.parse(rawMessage); } catch { return; }
    const attachment = socket.deserializeAttachment() || {};
    if (!attachment.authenticated) {
      if (message.type === "auth") {
        try { await this.authenticateSocket(socket, message); }
        catch (error) {
          console.error("Room authentication failed", error && error.message ? error.message : "unknown error");
          this.send(socket, { type: "auth_failed", message: "The game could not verify this player. Please try again." });
          socket.close(1011, "Authentication failed");
        }
      }
      return;
    }
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item => item.id === attachment.playerId && item.connected && item.connectionId === attachment.connectionId);
    if (!player) return;

    if (message.type === "start") {
      if (player.id !== room.hostPlayerId || room.phase !== "lobby" || room.players.length !== 2 ||
          !room.players.every(item => item.connected)) return;
      const topic = typeof message.topic === "string" ? message.topic.trim() : "";
      const difficulty = message.difficulty;
      const count = Number(message.count);
      let generated;
      try {
        generated = await generateQuiz({ topic: topic || "General Knowledge", difficulty, count }, this.env);
      } catch (error) {
        console.error("Multiplayer quiz generation failed", error && error.message ? error.message : "unknown error");
        this.send(socket, { type: "error", message: "The quiz could not be generated. Please try again." });
        return;
      }
      if (generated.error) {
        this.send(socket, { type: "error", message: generated.error });
        return;
      }
      room.questions = generated.questions;
      room.questionIndex = 0;
      room.players.forEach(item => { item.score = 0; item.answer = null; });
      room.phase = "playing";
      await this.saveRoom(room);
      const first = room.questions[0];
      this.broadcast({
        type: "question",
        index: 0,
        total: room.questions.length,
        question: { question: first.question, answers: first.answers },
        players: this.snapshot(room).players
      });
      return;
    }

    if (message.type === "answer") {
      if (room.phase !== "playing" || player.answer !== null ||
          !Number.isInteger(message.answer) || message.answer < 0 || message.answer > 3) return;
      const question = room.questions[room.questionIndex];
      player.answer = message.answer;
      if (message.answer === question.correct) player.score += 1;
      await this.saveRoom(room);
      if (room.players.every(item => item.answer !== null)) {
        room.phase = "reveal";
        await this.saveRoom(room);
        const results = room.players.map(item => ({
          id: item.id,
          correct: item.answer === question.correct,
          answer: item.answer
        }));
        this.broadcast({ type: "reveal", correct: question.correct, results, players: this.snapshot(room).players });
      } else {
        this.broadcast({ type: "room", room: this.snapshot(room) });
      }
      return;
    }

    if (message.type === "next") {
      // Either connected player may advance. If the host disconnects after
      // the reveal, the match can still continue; duplicate next messages
      // are harmless because the phase changes after the first one.
      if (room.phase !== "reveal") return;
      room.questionIndex += 1;
      if (room.questionIndex >= room.questions.length) {
        room.phase = "finished";
        await this.saveRoom(room);
        try {
          await this.recordMatch(room);
        } catch (error) {
          console.error("Could not save multiplayer results", error && error.message ? error.message : "unknown error");
        }
        this.broadcast({ type: "finished", players: this.snapshot(room).players });
        return;
      }
      room.players.forEach(item => { item.answer = null; });
      room.phase = "playing";
      await this.saveRoom(room);
      const question = room.questions[room.questionIndex];
      this.broadcast({
        type: "question",
        index: room.questionIndex,
        total: room.questions.length,
        question: { question: question.question, answers: question.answers },
        players: this.snapshot(room).players
      });
    }
  }
  async webSocketClose(socket) {
    const attachment = socket.deserializeAttachment() || {};
    if (!attachment.authenticated) return;
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item =>
      item.id === attachment.playerId && item.connectionId === attachment.connectionId
    );
    if (player) {
      player.connected = false;
      await this.saveRoom(room);
      this.broadcast({ type: "room", room: this.snapshot(room) });
    }
  }
  async webSocketError(socket) {
    await this.webSocketClose(socket);
  }
}
