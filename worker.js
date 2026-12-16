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
  if (!env.OPENAI_API_KEY) {
    return { error: "Quiz generation is not configured on the backend.", status: 503 };
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: "gpt-4.1-mini",
      store: false,
      instructions: "Create accurate, age-appropriate educational multiple-choice questions. Return exactly the requested count. Each question must have four distinct answer choices and one correct answer. The correct field is the zero-based index of the correct answer. Do not include markdown.",
      input: `Create ${count} ${difficulty} difficulty quiz questions about: ${topic}.`,
      text: {
        format: {
          type: "json_schema",
          name: "block_rush_quiz",
          strict: true,
          schema: quizSchema(count)
        }
      }
    })
  });
  if (!response.ok) {
    console.error("OpenAI quiz request failed with status", response.status);
    return { error: "The quiz service could not generate questions. Please try again.", status: 502 };
  }
  const result = await response.json();
  const output = result.output_text ||
    (result.output || []).flatMap((item) => item.content || [])
      .filter((item) => item.type === "output_text")
      .map((item) => item.text)
      .join("");
  if (typeof output !== "string" || !output.trim()) {
    return { error: "The quiz service returned an empty response. Please try again.", status: 502 };
  }
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    return { error: "The quiz service returned an unreadable response. Please try again.", status: 502 };
  }
  return { questions: validateQuestionSet(parsed.questions, count) };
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
async function accountHash(value) { return accountHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))); }
function accountName(value) { return typeof value === "string" ? value.trim().slice(0, 18) : ""; }
async function handlePlayerApi(request, env, path) {
  if (!env.DB) return { error: "Player accounts are not configured. Add the D1 binding and apply the player migration.", status: 503 };
  if (request.method !== "POST") return { error: "Method not allowed.", status: 405 };
  let body;
  try { body = await request.json(); } catch { return { error: "Send valid JSON.", status: 400 }; }
  if (path === "/api/player/register") {
    const name = accountName(body.name);
    if (name.length < 2) return { error: "Enter a player name with at least 2 characters.", status: 400 };
    const playerId = crypto.randomUUID(), token = accountSecret(), recoveryCode = accountSecret(8).toUpperCase();
    await env.DB.prepare("INSERT INTO players (player_id, display_name, token_hash, recovery_hash) VALUES (?, ?, ?, ?)")
      .bind(playerId, name, await accountHash(token), await accountHash(recoveryCode)).run();
    return { player: { id: playerId, name, coins: 1250, bestScore: 0, dailyAnswers: 0 }, token, recoveryCode };
  }
  if (path === "/api/player/recover") {
    const recoveryCode = typeof body.recoveryCode === "string" ? body.recoveryCode.trim().toUpperCase() : "";
    if (!/^[A-F0-9]{16}$/.test(recoveryCode)) return { error: "Enter the 8-character recovery code.", status: 400 };
    const old = await env.DB.prepare("SELECT player_id, display_name, coins, best_score, daily_answers FROM players WHERE recovery_hash = ?").bind(await accountHash(recoveryCode)).first();
    if (!old) return { error: "That recovery code was not recognized.", status: 401 };
    const token = accountSecret();
    const newRecoveryCode = accountSecret(8).toUpperCase();
    await env.DB.prepare("UPDATE players SET token_hash = ?, recovery_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE player_id = ?").bind(await accountHash(token), await accountHash(newRecoveryCode), old.player_id).run();
    return { player: { id: old.player_id, name: old.display_name, coins: old.coins, bestScore: old.best_score, dailyAnswers: old.daily_answers }, token, recoveryCode: newRecoveryCode };
  }
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!/^[a-f0-9]{64}$/i.test(token)) return { error: "Sign in to your player account first.", status: 401 };
  const player = await env.DB.prepare("SELECT player_id, display_name, coins, best_score, daily_answers FROM players WHERE token_hash = ?").bind(await accountHash(token)).first();
  if (!player) return { error: "Your session expired. Recover your account to sign in again.", status: 401 };
  if (path === "/api/player/me") return { player: { id: player.player_id, name: player.display_name, coins: player.coins, bestScore: player.best_score, dailyAnswers: player.daily_answers } };
  if (path === "/api/player/name") {
    const name = accountName(body.name);
    if (name.length < 2) return { error: "Player names must contain at least 2 characters.", status: 400 };
    await env.DB.prepare("UPDATE players SET display_name = ?, updated_at = CURRENT_TIMESTAMP WHERE player_id = ?").bind(name, player.player_id).run();
    return { player: { id: player.player_id, name, coins: player.coins, bestScore: player.best_score, dailyAnswers: player.daily_answers } };
  }
  if (path === "/api/player/progress") {
    const values = [body.coins, body.bestScore, body.dailyAnswers];
    if (!values.every(Number.isSafeInteger) || body.coins < 0 || body.coins > 100000000 || body.bestScore < 0 || body.bestScore > 100 || body.dailyAnswers < 0 || body.dailyAnswers > 10) return { error: "The progress values were invalid.", status: 400 };
    await env.DB.prepare("UPDATE players SET coins = MAX(coins, ?), best_score = MAX(best_score, ?), daily_answers = MAX(daily_answers, ?), updated_at = CURRENT_TIMESTAMP WHERE player_id = ?").bind(body.coins, body.bestScore, body.dailyAnswers, player.player_id).run();
    const updated = await env.DB.prepare("SELECT player_id, display_name, coins, best_score, daily_answers FROM players WHERE player_id = ?").bind(player.player_id).first();
    return { player: { id: updated.player_id, name: updated.display_name, coins: updated.coins, bestScore: updated.best_score, dailyAnswers: updated.daily_answers } };
  }
  return { error: "Not found.", status: 404 };
}

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get("Origin"), env);
    if (!origin) return jsonResponse({ error: "This website is not allowed to use the AI service." }, 403);
    if (request.method === "OPTIONS") return jsonResponse(null, 204, origin);

    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/player/")) {
      if (Number(request.headers.get("Content-Length") || 0) > 4096) return jsonResponse({ error: "Request is too large." }, 413, origin);
      try {
        const result = await handlePlayerApi(request, env, url.pathname);
        const status = result.status || 200;
        if (result.error) return jsonResponse({ error: result.error }, status, origin);
        return jsonResponse(result, status, origin);
      } catch (error) {
        console.error("Player API failed", error.message);
        return jsonResponse({ error: "The player account service could not complete that request." }, 500, origin);
      }
    }
    const roomMatch = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{8})$/);
    if (roomMatch) {
      if (request.method !== "GET" || request.headers.get("Upgrade") !== "websocket") {
        return jsonResponse({ error: "WebSocket connection required." }, 426, origin);
      }
      if (!env.ROOMS) return jsonResponse({ error: "Online rooms are not configured on the server." }, 503, origin);
      const id = env.ROOMS.idFromName(roomMatch[1]);
      return env.ROOMS.get(id).fetch(request);
    }
    if (url.pathname !== "/api/quiz" && url.pathname !== "/api/song") {
      return jsonResponse({ error: "Not found." }, 404, origin);
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405, origin);
    }
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 8192) {
      return jsonResponse({ error: "Request is too large." }, 413, origin);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Send a valid JSON request." }, 400, origin);
    }

    try {
      const result = url.pathname === "/api/quiz"
        ? await generateQuiz(body, env)
        : await generateSong(body, env);
      const status = result.status || 200;
      if (result.error) return jsonResponse({ error: result.error }, status, origin);
      return jsonResponse(result, status, origin);
    } catch (error) {
      console.error("AI generation request failed", error.message);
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
        id: player.id, name: player.name, score: player.score,
        connected: player.connected, answered: player.answer !== null
      }))
    };
  }
  send(socket, payload) {
    try { socket.send(JSON.stringify(payload)); } catch {}
  }
  broadcast(payload) {
    for (const socket of this.state.getWebSockets()) this.send(socket, payload);
  }
  async alarm() {
    await this.state.storage.delete("room");
  }
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket required", {status:426});
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const playerId = url.searchParams.get("playerId") || "";
    const name = (url.searchParams.get("name") || "").trim().slice(0,18);
    if (!["create","join"].includes(action) || !/^[a-f0-9-]{36}$/i.test(playerId) || !name) {
      return new Response("Invalid room request", {status:400});
    }
    let room = await this.loadRoom();
    if (action === "create") {
      if (room) return new Response("That room code is already in use. Create another room.", {status:409});
      room = {
        code: url.pathname.split("/").pop(), phase:"lobby", hostPlayerId:playerId,
        players:[], questions:[], questionIndex:0
      };
      await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
    } else if (!room || room.phase !== "lobby") {
      return new Response("Room not found or the match has already started.", {status:404});
    }
    if (room.players.some(player => player.id === playerId)) return new Response("This player is already in the room.", {status:409});
    if (room.players.length >= 2) return new Response("This room already has two players.", {status:409});
    room.players.push({id:playerId,name,score:0,answer:null,connected:true});
    await this.saveRoom(room);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({playerId});
    this.send(server,{type:"room",room:this.snapshot(room)});
    this.broadcast({type:"room",room:this.snapshot(room)});
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(socket, rawMessage) {
    let message;
    try { message = JSON.parse(rawMessage); } catch { return; }
    const attachment = socket.deserializeAttachment() || {};
    const playerId = attachment.playerId;
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item => item.id === playerId && item.connected);
    if (!player) return;
    if (message.type === "start") {
      if (playerId !== room.hostPlayerId || room.phase !== "lobby" || room.players.length !== 2) return;
      if (!Array.isArray(message.questions) || message.questions.length < 5 || message.questions.length > 20) return;
      const questions = message.questions.map(item => {
        if (!item || typeof item.question !== "string" || !item.question.trim() ||
            !Array.isArray(item.answers) || item.answers.length !== 4 ||
            item.answers.some(answer => typeof answer !== "string") ||
            !Number.isInteger(item.correct) || item.correct < 0 || item.correct > 3) return null;
        return {question:item.question.slice(0,500),answers:item.answers.map(answer => answer.slice(0,180)),correct:item.correct};
      });
      if (questions.some(item => !item)) return;
      room.questions = questions;
      room.questionIndex = 0;
      room.players.forEach(item => { item.score=0; item.answer=null; });
      room.phase = "playing";
      await this.saveRoom(room);
      this.broadcast({type:"question",index:0,total:questions.length,question:{question:questions[0].question,answers:questions[0].answers},players:this.snapshot(room).players});
      return;
    }
    if (message.type === "answer") {
      if (room.phase !== "playing" || player.answer !== null ||
          !Number.isInteger(message.answer) || message.answer < 0 || message.answer > 3) return;
      player.answer = message.answer;
      if (message.answer === room.questions[room.questionIndex].correct) player.score += 1;
      await this.saveRoom(room);
      if (room.players.every(item => item.answer !== null)) {
        room.phase = "reveal";
        const correct = room.questions[room.questionIndex].correct;
        const results = room.players.map(item => ({id:item.id,correct:item.answer === correct,answer:item.answer}));
        this.broadcast({type:"reveal",correct,results,players:this.snapshot(room).players});
      } else {
        this.broadcast({type:"room",room:this.snapshot(room)});
      }
      return;
    }
    if (message.type === "next") {
      if (playerId !== room.hostPlayerId || room.phase !== "reveal") return;
      room.questionIndex += 1;
      if (room.questionIndex >= room.questions.length) {
        room.phase = "finished";
        await this.saveRoom(room);
        this.broadcast({type:"finished",players:this.snapshot(room).players});
        return;
      }
      room.players.forEach(item => { item.answer=null; });
      room.phase = "playing";
      await this.saveRoom(room);
      const question = room.questions[room.questionIndex];
      this.broadcast({type:"question",index:room.questionIndex,total:room.questions.length,question:{question:question.question,answers:question.answers},players:this.snapshot(room).players});
    }
  }
  async webSocketClose(socket) {
    const attachment = socket.deserializeAttachment() || {};
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item => item.id === attachment.playerId);
    if (player) {
      player.connected = false;
      await this.saveRoom(room);
      this.broadcast({type:"room",room:this.snapshot(room)});
    }
  }
  async webSocketError(socket) {
    await this.webSocketClose(socket);
  }
}
