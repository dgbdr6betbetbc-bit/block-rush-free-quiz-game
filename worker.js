import { handleAuthRoute, handleAccountRoute, readSession } from "./worker/auth.js";
import { prepareQuiz, handleGameRoute, handleBankGameStart, handleLocalGameRoute } from "./worker/game.js";
import {
  KnowledgeLibraryStore,
  getApprovedKnowledgeQuiz,
  handleKnowledgeLibraryAdminRoute,
  knowledgeLibraryAdminPage
} from "./knowledge-library/store.js";
export { KnowledgeLibraryStore };
export { SitePresence };
import { resolveGradeBand, gradeBandLabel } from "./knowledge-library/record-schema.js";
import { handlePresenceRequest, SitePresence } from "./site-presence.js";
// The classroom room generates its own server-held quiz through generateQuiz.
// Classroom quiz generation remains on the existing Workers AI binding.

function shuffleAnswerChoices(question) {
  const indexedAnswers = question.answers.map((answer, index) => ({ answer, index }));
  for (let index = indexedAnswers.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [indexedAnswers[index], indexedAnswers[swapIndex]] = [indexedAnswers[swapIndex], indexedAnswers[index]];
  }
  return {
    ...question,
    answers: indexedAnswers.map((entry) => entry.answer),
    correct: indexedAnswers.findIndex((entry) => entry.index === question.correct)
  };
}


const quizSchema = (count) => ({
  type: "object",
  properties: {
    questions: {
      type: "array",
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
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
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

async function generateQuizWithAI(body, env) {
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const difficulty = body.difficulty;
  const count = body.count;
  const gradeLevel = body.gradeLevel == null || body.gradeLevel === "" ? null : String(body.gradeLevel);
  if (topic.length < 3 || topic.length > 120) {
    return { error: "Topic must be between 3 and 120 characters.", status: 400 };
  }
  if (!["easy", "medium", "hard"].includes(difficulty)) {
    return { error: "Choose an available difficulty.", status: 400 };
  }
  if (![5, 10, 15, 20].includes(count)) {
    return { error: "Choose 5, 10, 15, or 20 questions.", status: 400 };
  }
  if (gradeLevel !== null && !(/^(?:[1-9]|1[0-2])$/.test(gradeLevel) || gradeLevel === "college")) {
    return { error: "Choose Grade 1 through Grade 12 or College.", status: 400 };
  }
  const requestedGradeBand = body.gradeBand;
  if (requestedGradeBand != null && !["general","elementary","middle-school","grades-9-10","grades-11-12","college"].includes(requestedGradeBand)) {
    return { error: "Choose an available education level.", status: 400 };
  }
  const gradeBand = resolveGradeBand(gradeLevel, requestedGradeBand);
  if (!gradeBand) return { error: "Choose Grade 1 through Grade 12 or College.", status: 400 };
  const gradeLabel = gradeBandLabel(gradeBand);
  const gradeInstruction = gradeBand === "general"
    ? "Use clear, broadly accessible language and do not assume a specific school grade."
    : `Target audience: ${gradeLabel}. Calibrate vocabulary, reading complexity, background knowledge, concepts, and reasoning to this level. Keep the requested difficulty (${difficulty}) separate from the education level.`;
  const instructions = "Create accurate, educational multiple-choice questions. Return exactly the requested count. Each question must have four distinct answer choices and one correct answer. The correct field is the zero-based index of the correct answer. Return only a JSON object with a questions array. Do not include markdown. " + gradeInstruction;
  const prompt = `Create ${count} ${difficulty} difficulty quiz questions about: ${topic}. ${gradeInstruction} Follow this exact shape: {"questions":[{"question":"...","answers":["...","...","...","..."],"correct":0}]}.`;
  let output = "";
  let parsed = null;

  // Block Rush uses the existing Cloudflare Workers AI binding only.
  // The Knowledge Library is the no-cost fallback; this path never calls the paid OpenAI API.
  if (env.AI && typeof env.AI.run === "function") {
    let result;
    try {
      result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: prompt }
        ],
        response_format: {
          type: "json_schema",
          json_schema: quizSchema(count)
        },
        max_tokens: 2048
      });
    } catch (error) {
      console.error("Workers AI quiz request failed", {
        message: String(error?.message || error).slice(0, 300)
      });
      return { error: "The quiz service is temporarily unavailable. Please try again.", status: 502 };
    }
    if (result?.choices?.[0]?.finish_reason === "length" || result?.finish_reason === "length") {
      console.error("Workers AI quiz response was truncated by the token limit");
      return { error: "The quiz service returned an incomplete response. Please try again.", status: 502 };
    }
    console.log("Workers AI quiz response received", {
      responseType: typeof result?.response,
      responseLength: typeof result?.response === "string" ? result.response.length : null,
      hasResponse: result?.response !== undefined && result?.response !== null
    });
    if (result?.response && typeof result.response === "object") {
      parsed = result.response;
    } else {
      output = typeof result?.response === "string" ? result.response : "";
    }
  } else {
    return { error: "Quiz generation is not configured. Enable the free Workers AI binding.", status: 503 };
  }

  if (parsed === null) {
    if (typeof output !== "string" || !output.trim()) {
      return { error: "The quiz service returned an empty response. Please try again.", status: 502 };
    }
    try {
      const cleaned = output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      const candidate = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
      parsed = JSON.parse(candidate);
    } catch (error) {
      console.error("Workers AI quiz response JSON parse failed", {
        responseType: typeof output,
        responseLength: output.length,
        responsePreview: output.slice(0, 300),
        parseError: String(error?.message || error).slice(0, 200)
      });
      return { error: "The quiz service returned an unreadable response. Please try again.", status: 502 };
    }
  }
  return { questions: validateQuestionSet(parsed.questions, count) };
}

async function generateQuiz(body, env) {
  let aiResult;
  try {
    aiResult = await generateQuizWithAI(body, env);
  } catch (error) {
    console.error("Workers AI quiz generation failed", String(error?.message || error).slice(0, 300));
    aiResult = { error: "The quiz service returned an invalid response. Please try again.", status: 502 };
  }
  if (!aiResult.error) return { ...aiResult, source: "workers_ai" };
  if (aiResult.status === 400) return aiResult;

  try {
    const fallbackResponse = await getApprovedKnowledgeQuiz(body, env);
    const fallback = await fallbackResponse.json();
    if (fallbackResponse.ok && Array.isArray(fallback.questions) && fallback.questions.length === body.count) {
      return fallback;
    }
    console.warn("Knowledge Library did not have a complete approved quiz", {
      status: fallbackResponse.status,
      matched: fallback.matched,
      required: fallback.required
    });
    return {
      error: env.KNOWLEDGE_STORE
        ? "AI quiz generation is temporarily unavailable. The Knowledge Library is connected, but it does not yet contain enough approved questions for this exact topic, difficulty, education level, and question count. You can retry from this same quiz creator after matching questions have been reviewed and approved."
        : "AI quiz generation is temporarily unavailable, and the Knowledge Library storage is not connected yet. Please try again later.",
      status: 503,
      knowledgeLibrary: true,
      fallbackReady: Boolean(env.KNOWLEDGE_STORE)
    };
  } catch (error) {
    console.error("Knowledge Library fallback failed", String(error?.message || error).slice(0, 250));
    return {
      error: "AI quiz generation is temporarily unavailable, and the Knowledge Library could not be reached. Please try again later.",
      status: 503,
      knowledgeLibrary: true,
      fallbackReady: false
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

export default {
  async fetch(request, env) {
    const presenceResponse = await handlePresenceRequest(request, env);
    if (presenceResponse) return presenceResponse;
    const url = new URL(request.url);
    const requestOrigin = request.headers.get("Origin");
    const isAdminApi = url.pathname.startsWith("/api/knowledge-library/admin/");
    const sameOriginAdmin = isAdminApi && (
      requestOrigin === url.origin ||
      (!requestOrigin && request.headers.get("Sec-Fetch-Site") === "same-origin")
    );
    const origin = allowedOrigin(requestOrigin, env) || (requestOrigin === url.origin ? requestOrigin : null);
    const adminPageRequest = url.pathname === "/knowledge-library/admin" && request.method === "GET" && !requestOrigin;
    if (!origin && !adminPageRequest && !sameOriginAdmin) return jsonResponse({ error: "This website is not allowed to use the AI service." }, 403);
    if (request.method === "OPTIONS") return jsonResponse(null, 204, origin);
    if (adminPageRequest) {
      return new Response(knowledgeLibraryAdminPage(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }
    if (url.pathname.startsWith("/api/knowledge-library/admin/")) {
      return handleKnowledgeLibraryAdminRoute(request, env, url);
    }
    if (url.pathname === "/api/auth/google") {
      try {
        const result = await handleAuthRoute(request, env);
        const status = result.status || 200;
        return jsonResponse(result, status, origin);
      } catch (error) {
        console.error("Google sign-in failed", error.message);
        return jsonResponse({error:"Google sign-in failed. Please try again."}, 502, origin);
      }
    }
    if (url.pathname === "/api/game/answer" || url.pathname === "/api/game/finish" || url.pathname === "/api/game/bank/start" || url.pathname.startsWith("/api/game/local/")) {
      try {
        const session = await readSession(request, env.SESSION_SECRET);
        const result = url.pathname === "/api/game/bank/start"
          ? await handleBankGameStart(request, env, session)
          : url.pathname.startsWith("/api/game/local/")
            ? await handleLocalGameRoute(request, env, session, url)
            : await handleGameRoute(request, env, session, url);
        return jsonResponse(result, result.status || 200, origin);
      } catch (error) {
        console.error("Game scoring failed", error.message);
        return jsonResponse({error:"Your answer could not be saved. Please try again."}, 502, origin);
      }
    }
    if (url.pathname === "/api/account" || url.pathname === "/api/account/coins" || url.pathname === "/api/progress") {
      try {
        const session = await readSession(request, env.SESSION_SECRET);
        const result = await handleAccountRoute(request, env, session, url);
        const status = result.status || 200;
        return jsonResponse(result, status, origin);
      } catch (error) {
        console.error("Account request failed", error.message);
        return jsonResponse({error:"Account request failed. Please try again."}, 502, origin);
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
      let result;
      if (url.pathname === "/api/quiz") {
        result = await generateQuiz(body, env);
        if (!result.error) {
          const session = await readSession(request, env.SESSION_SECRET);
          if (session) {
            const source = result.source;
            const notice = result.notice;
            const prepared = await prepareQuiz(result.questions, env, session);
            result = { ...prepared, ...(source ? { source } : {}), ...(notice ? { notice } : {}) };
          }
        }
      } else {
        result = await generateSong(body, env);
      }
      const status = result.status || 200;
      if (result.error) return jsonResponse({ error: result.error, ...(result.knowledgeLibrary ? { knowledgeLibrary: true, fallbackReady: Boolean(result.fallbackReady) } : {}) }, status, origin);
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
      maxPlayers: room.maxPlayers || 30,
      timerSeconds: room.timerSeconds || 30,
      questionEndsAt: room.questionEndsAt || null,
      players: room.players.map(player => ({
        id: player.id, name: player.name, score: player.score,
        connected: player.connected, answered: player.answer !== null,
        authReady: player.authReady === true, voiceMuted: player.voiceMuted === true
      }))
    };
  }
  send(socket, payload) {
    try { socket.send(JSON.stringify(payload)); } catch {}
  }
  broadcast(payload) {
    for (const socket of this.state.getWebSockets()) this.send(socket, payload);
  }
  sendToPlayer(playerId, payload) {
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() || {};
      if (attachment.playerId === playerId) this.send(socket, payload);
    }
  }
  async alarm() {
    const room = await this.loadRoom();
    if (!room) return;
    if (room.phase === "playing" && room.questionEndsAt && Date.now() >= room.questionEndsAt) {
      const correct = room.questions[room.questionIndex]?.correct;
      room.phase = "reveal";
      room.players.forEach(item => {
        if (item.answer !== null) item.answers.push({choice:item.answer,correct:item.answer === correct});
        else item.answers.push({choice:null,correct:false});
      });
      const results = room.players.map(item => ({id:item.id,correct:item.answer === correct,answer:item.answer}));
      await this.saveRoom(room);
      await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
      this.broadcast({type:"reveal",correct,results,players:this.snapshot(room).players});
      return;
    }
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
        players:[], questions:[], questionIndex:0, maxPlayers:30, timerSeconds:30, questionEndsAt:null
      };
      await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
    } else if (!room) {
      return new Response("Room not found.", {status:404});
    }

    let player = room.players.find(item => item.id === playerId);
    const returning = Boolean(player);
    if (player?.removed) return new Response("You were removed from this classroom.", {status:403});
    if (returning && !player.reconnectToken) {
      return new Response("This older seat cannot be securely recovered. Ask the teacher to remove the old seat, then join again.", {status:409});
    }
    if (!returning && room.phase !== "lobby") {
      return new Response("This match has already started. New players cannot join now.", {status:404});
    }
    if (!returning && room.players.length >= (room.maxPlayers || 30)) {
      return new Response("This room is full.", {status:409});
    }
    if (!returning) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const reconnectToken = Array.from(bytes, value => value.toString(16).padStart(2,"0")).join("");
      player = {id:playerId,name,score:0,answer:null,answers:[],connected:true,userId:null,authReady:false,reconnectToken,removed:false};
      room.players.push(player);
    } else {
      player.name = name || player.name;
    }
    const socketId = crypto.randomUUID();
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({playerId, userId:null, socketId, authenticated:!returning});
    if (returning) {
      this.send(server,{type:"session-required"});
    } else {
      player.socketId = socketId;
      player.connected = true;
      await this.saveRoom(room);
      this.send(server,{type:"session",reconnectToken:player.reconnectToken});
      this.send(server,{type:"room",room:this.snapshot(room)});
      this.broadcast({type:"room",room:this.snapshot(room)});
    }
    return new Response(null,{status:101,webSocket:client});
  }
  async saveCompletedMatch(room) {
    if (!this.env.ACCOUNTS) return;
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    for (const player of room.players) {
      if (!player.userId || !Array.isArray(player.answers)) continue;
      const gameId = crypto.randomUUID();
      const statements = [this.env.ACCOUNTS.prepare(
        "INSERT INTO game_sessions (id,user_id,questions_json,total_questions,expires_at,completed_at) " +
        "VALUES (?1,?2,?3,?4,?5,strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
      ).bind(gameId, player.userId, JSON.stringify(room.questions), room.questions.length, expiresAt)];
      player.answers.forEach((answer, index) => {
        statements.push(this.env.ACCOUNTS.prepare(
          "INSERT INTO game_answers (id,game_id,user_id,question_index,choice_index,is_correct,coins_awarded) " +
          "VALUES (?1,?2,?3,?4,?5,?6,0)"
        ).bind(crypto.randomUUID(), gameId, player.userId, index, answer.choice, answer.correct ? 1 : 0));
      });
      try {
        await this.env.ACCOUNTS.batch(statements);
      } catch (error) {
        console.error("Could not save multiplayer progress", error.message);
      }
    }
  }
  async webSocketMessage(socket, rawMessage) {
    let message;
    try { message = JSON.parse(rawMessage); } catch { return; }
    let attachment = socket.deserializeAttachment() || {};
    const playerId = attachment.playerId;
    const room = await this.loadRoom();
    if (!room || !playerId) return;
    if (message.type === "reconnect-auth") {
      if (attachment.authenticated === true || typeof message.token !== "string" || message.token.length > 256) return;
      const returningPlayer = room.players.find(item => item.id === playerId);
      if (!returningPlayer || returningPlayer.removed) {
        this.send(socket,{type:"session-error",reason:"removed",message:"This player seat is no longer available."});
        try { socket.close(4004,"Seat removed"); } catch {}
        return;
      }
      if (!returningPlayer.reconnectToken || message.token !== returningPlayer.reconnectToken) {
        this.send(socket,{type:"session-error",reason:returningPlayer.reconnectToken ? "invalid-token" : "legacy-seat",message:"This saved player session cannot be verified. Please rejoin the room."});
        try { socket.close(4003,"Reconnect authentication failed"); } catch {}
        return;
      }
      const socketId = attachment.socketId;
      if (!socketId) return;
      returningPlayer.socketId = socketId;
      returningPlayer.connected = true;
      await this.saveRoom(room);
      attachment = {...attachment, authenticated:true};
      socket.serializeAttachment(attachment);
      for (const peer of this.state.getWebSockets()) {
        if (peer === socket) continue;
        const peerAttachment = peer.deserializeAttachment() || {};
        if (peerAttachment.playerId === playerId && peerAttachment.socketId !== socketId) {
          try { peer.close(4002,"Replaced by a newer connection"); } catch {}
        }
      }
      this.send(socket,{type:"session",reconnectToken:returningPlayer.reconnectToken});
      this.send(socket,{type:"room",room:this.snapshot(room)});
      if (room.phase === "playing") {
        const question = room.questions[room.questionIndex];
        this.send(socket,{type:"question",index:room.questionIndex,total:room.questions.length,question:{question:question.question,answers:question.answers},questionEndsAt:room.questionEndsAt,players:this.snapshot(room).players});
      } else if (room.phase === "reveal") {
        const correct = room.questions[room.questionIndex]?.correct;
        const results = room.players.map(item => ({id:item.id,correct:item.answer === correct,answer:item.answer}));
        this.send(socket,{type:"reveal",correct,results,players:this.snapshot(room).players});
      } else if (room.phase === "finished") {
        this.send(socket,{type:"finished",players:this.snapshot(room).players});
      } else if (room.phase === "ended") {
        this.send(socket,{type:"ended",players:this.snapshot(room).players});
      }
      this.broadcast({type:"room",room:this.snapshot(room)});
      return;
    }
    if (attachment.authenticated !== true) return;
    const player = room.players.find(item => item.id === playerId && item.connected && item.socketId === attachment.socketId && !item.removed);
    if (!player) return;
    if (message.type === "authenticate") {
      if (typeof message.token !== "string" || message.token.length > 4096) return;
      const authRequest = new Request("https://block-rush.invalid/session", {
        headers: message.token ? {Authorization:"Bearer " + message.token} : {}
      });
      const session = message.token ? await readSession(authRequest, this.env.SESSION_SECRET) : null;
      player.userId = session?.userId || null;
      player.authReady = true;
      socket.serializeAttachment({...attachment, playerId, userId:player.userId, authenticated:true});
      await this.saveRoom(room);
      this.send(socket, {type:"account-auth", authenticated:Boolean(session)});
      this.broadcast({type:"room",room:this.snapshot(room)});
      return;
    }
    if (message.type === "chat-message") {
      const blockChat = reason => {
        this.send(socket,{type:"chat-blocked",reason});
        this.sendToPlayer(room.hostPlayerId,{type:"moderation-alert",messageKind:"typed",playerId,playerNumber:room.players.findIndex(item=>item.id===playerId)+1,playerName:player.name,reason,createdAt:Date.now()});
      };
      if (room.phase !== "playing") { blockChat("Classroom chat is available during a live match."); return; }
      if (typeof message.text !== "string" || !message.text.trim() || message.text.length > 300) {
        blockChat("Enter a message of 1 to 300 characters."); return;
      }
      if (!this.env.AI || typeof this.env.AI.run !== "function") {
        blockChat("Message safety checking is unavailable, so the message was not shared."); return;
      }
      const text = message.text.trim();
      const now = Date.now();
      if (now - (player.lastChatAt || 0) < 1000) { blockChat("Please wait a moment before sending another message."); return; }
      player.lastChatAt = now;
      await this.saveRoom(room);
      try {
        const current = room.questions[room.questionIndex];
        const correctAnswer = current?.answers?.[current?.correct];
        const normalizedText = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
        const normalizedAnswer = String(correctAnswer || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
        if (normalizedAnswer && normalizedText === normalizedAnswer) {
          blockChat("Possible answer-revealing message."); return;
        }
        const [guardResult,classroomResult] = await Promise.all([
          this.env.AI.run("@cf/meta/llama-guard-3-8b",{messages:[{role:"user",content:text}],max_tokens:80,temperature:0}),
          this.env.AI.run("@cf/meta/llama-3.1-8b-instruct",{
            prompt:"You are a strict safety and anti-cheating filter for a school quiz chat. BLOCK profanity, swearing, slurs, sexual or inappropriate wording, harassment, bullying, threats, and direct or indirect hints that reveal, paraphrase, or strongly suggest any answer to the current question. ALLOW ordinary friendly or educational conversation such as greetings, encouragement, and comments about difficulty. When uncertain, BLOCK. Output exactly ALLOW or BLOCK.\n\nQuestion: "+String(current?.question || "not available")+"\nAnswer choices: "+JSON.stringify(current?.answers || [])+"\nHidden correct answer (never show this to students): "+String(correctAnswer || "")+"\nStudent message: "+text,
            max_tokens:12,temperature:0
          })
        ]);
        const guardText=String(guardResult?.response || "").trim().toLowerCase();
        const classroomText=String(classroomResult?.response || "").trim().toUpperCase();
        if (!guardText.startsWith("safe") || !/^ALLOW\b/.test(classroomText)) {
          blockChat("Inappropriate language or a possible answer-revealing hint."); return;
        }
        this.broadcast({type:"chat-approved",playerId,playerNumber:room.players.findIndex(item=>item.id===playerId)+1,playerName:player.name,text,createdAt:Date.now()});
      } catch (error) {
        console.error("Classroom text moderation failed",String(error?.message || error).slice(0,250));
        blockChat("The message safety check was unavailable. The message was not shared.");
      }
      return;
    }
    if (message.type === "voice-clip") {
      const blockVoice = (reason, notifyHost = true) => {
        this.send(socket, {type:"voice-blocked",reason});
        if (notifyHost) this.sendToPlayer(room.hostPlayerId, {
          type:"moderation-alert",
          playerId,
          playerNumber:room.players.findIndex(item => item.id === playerId) + 1,
          playerName:player.name,
          reason,
          createdAt:Date.now()
        });
      };
      if (room.phase !== "playing") {
        blockVoice("Voice messages are available during a live match.", false);
        return;
      }
      if (player.voiceMuted) {
        blockVoice("The teacher has muted your voice chat.", false);
        return;
      }
      if (!this.env.AI || typeof this.env.AI.run !== "function") {
        blockVoice("Speech moderation is unavailable, so the clip was not shared.");
        return;
      }
      if (typeof message.audioBase64 !== "string" || message.audioBase64.length < 200 ||
          message.audioBase64.length > 96000 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(message.audioBase64) ||
          typeof message.mimeType !== "string" || !/^audio\//i.test(message.mimeType)) {
        blockVoice("The recording could not be processed. Please try again.", false);
        return;
      }
      const now = Date.now();
      if (now - (player.lastVoiceAt || 0) < 1500) {
        blockVoice("Please wait a moment before speaking again.", false);
        return;
      }
      player.lastVoiceAt = now;
      await this.saveRoom(room);
      try {
        const transcription = await this.env.AI.run("@cf/openai/whisper-large-v3-turbo", {
          audio:message.audioBase64
        });
        const transcript = String(transcription?.text || "").trim().slice(0,500);
        if (!transcript) {
          blockVoice("No clear speech was detected. Please try again.", false);
          return;
        }
        const current = room.questions[room.questionIndex];
        const options = Array.isArray(current?.answers) ? current.answers : [];
        const normalizedTranscript = transcript.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
        const correctAnswer = current?.answers?.[current?.correct];
        const normalizedCorrectAnswer = String(correctAnswer || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
        const exactAnswerLeak = normalizedCorrectAnswer && normalizedTranscript === normalizedCorrectAnswer;
        if (exactAnswerLeak) {
          blockVoice("Possible answer-revealing hint.");
          return;
        }
        const [guardResult, classroomResult] = await Promise.all([
          this.env.AI.run("@cf/meta/llama-guard-3-8b", {
            messages:[{role:"user",content:transcript}], max_tokens:80, temperature:0
          }),
          this.env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
            prompt:
              "You are a strict safety and anti-cheating filter for a school quiz voice chat. " +
              "BLOCK profanity, swearing, slurs, sexual or inappropriate wording, harassment, bullying, threats, " +
              "and direct or indirect hints that reveal, paraphrase, or strongly suggest any answer to the current question. " +
              "ALLOW ordinary friendly or educational conversation such as greetings, encouragement, and comments about difficulty. " +
              "When uncertain, BLOCK. Output exactly ALLOW or BLOCK.\n\n" +
              "Question: " + String(current?.question || "not available") + "\n" +
              "Answer choices: " + JSON.stringify(options) + "\n" +
              "Hidden correct answer (never show this to students): " + String(correctAnswer || "") + "\n" +
              "Student speech transcript: " + transcript,
            max_tokens:12, temperature:0
          })
        ]);
        const guardText = String(guardResult?.response || "").trim().toLowerCase();
        const classroomText = String(classroomResult?.response || "").trim().toUpperCase();
        if (!guardText.startsWith("safe") || !/^ALLOW\b/.test(classroomText)) {
          blockVoice("Inappropriate language or a possible answer-revealing hint.");
          return;
        }
        this.broadcast({
          type:"voice-approved",
          playerId,
          playerNumber:room.players.findIndex(item => item.id === playerId) + 1,
          playerName:player.name,
          transcript,
          audioBase64:message.audioBase64,
          mimeType:message.mimeType,
          createdAt:Date.now()
        });
      } catch (error) {
        console.error("Classroom voice moderation failed", String(error?.message || error).slice(0,250));
        blockVoice("The speech check was unavailable. The recording was not shared.");
      }
      return;
    }
    if (message.type === "moderation-action") {
      if (playerId !== room.hostPlayerId || !["warn","mute","unmute","remove"].includes(message.action) ||
          typeof message.targetPlayerId !== "string") return;
      const target = room.players.find(item => item.id === message.targetPlayerId);
      if (!target || target.id === room.hostPlayerId) return;
      if (message.action === "warn") {
        this.sendToPlayer(target.id,{type:"moderation-warning",message:"Please keep classroom voice chat appropriate and do not reveal quiz answers."});
        this.send(socket,{type:"moderation-action-result",targetPlayerId:target.id,action:"warn",success:true});
      } else if (message.action === "mute" || message.action === "unmute") {
        target.voiceMuted = message.action === "mute";
        await this.saveRoom(room);
        this.sendToPlayer(target.id,{type:"voice-muted",muted:target.voiceMuted});
        this.send(socket,{type:"moderation-action-result",targetPlayerId:target.id,action:message.action,success:true});
      } else {
        this.sendToPlayer(target.id,{type:"removed",message:"The teacher removed you from this classroom."});
        target.connected = false;
        target.removed = true;
        await this.saveRoom(room);
        for (const peer of this.state.getWebSockets()) {
          const attachment = peer.deserializeAttachment() || {};
          if (attachment.playerId === target.id) { try { peer.close(4001,"Removed by teacher"); } catch {} }
        }
        this.broadcast({type:"room",room:this.snapshot(room)});
        this.send(socket,{type:"moderation-action-result",targetPlayerId:target.id,action:"remove",success:true});
      }
      return;
    }
    if (message.type === "start") {
      if (playerId !== room.hostPlayerId || room.phase !== "lobby" || room.players.length < 2 || room.players.length > (room.maxPlayers || 30) || !room.players.every(item => item.authReady && item.connected)) return;
      const count = Number(message.count);
      const timerSeconds = Number(message.timerSeconds);
      const topic = typeof message.topic === "string" ? message.topic.trim() : "";
      const difficulty = message.difficulty;
      const gradeLevel = message.gradeLevel == null ? "" : String(message.gradeLevel);
      if (![5,10,15,20].includes(count) || ![10,15,20,30,45,60,90,120,180,240,300,360,480,600].includes(timerSeconds) ||
          topic.length < 3 || topic.length > 120 || !["easy","medium","hard"].includes(difficulty) ||
          !(/^(?:[1-9]|1[0-2])$/.test(gradeLevel) || gradeLevel === "college")) {
        this.send(socket, {type:"error",message:"Check the topic, difficulty, grade level, question count, and timer settings, then try again."});
        return;
      }
      let generated;
      try {
        generated = await generateQuiz({topic,difficulty,count,gradeLevel},this.env);
      } catch (error) {
        console.error("Classroom quiz generation failed", String(error?.message || error).slice(0,300));
        this.send(socket, {type:"error",message:"The classroom quiz could not be generated. Please try again."});
        return;
      }
      if (generated.error) {
        this.send(socket, {type:"error",message:generated.error});
        return;
      }
      const questions = generated.questions;
      room.questions = questions;
      room.questionIndex = 0;
      room.players.forEach(item => { item.score=0; item.answer=null; item.answers=[]; });
      room.timerSeconds = timerSeconds;
      room.phase = "playing";
      room.questionEndsAt = Date.now() + room.timerSeconds * 1000;
      await this.saveRoom(room);
      await this.state.storage.setAlarm(room.questionEndsAt);
      this.broadcast({type:"question",index:0,total:questions.length,question:{question:questions[0].question,answers:questions[0].answers},questionEndsAt:room.questionEndsAt,players:this.snapshot(room).players});
      return;
    }
    if (message.type === "end") {
      if (playerId !== room.hostPlayerId) {
        this.send(socket,{type:"end-result",success:false,message:"Only the creator of this room can end the game."});
        return;
      }
      if (!["playing","reveal"].includes(room.phase)) {
        this.send(socket,{type:"end-result",success:false,message:"The match is not currently active. Check the room and try again."});
        return;
      }
      room.phase = "ended";
      room.questionEndsAt = null;
      room.endedAt = Date.now();
      await this.saveRoom(room);
      await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
      this.send(socket,{type:"end-result",success:true});
      this.broadcast({type:"ended",players:this.snapshot(room).players});
      return;
    }
    if (message.type === "answer") {
      if (room.phase !== "playing" || Date.now() >= room.questionEndsAt || player.answer !== null ||
          !Number.isInteger(message.answer) || message.answer < 0 || message.answer > 3) return;
      player.answer = message.answer;
      if (message.answer === room.questions[room.questionIndex].correct) player.score += 1;
      await this.saveRoom(room);
      if (room.players.every(item => item.answer !== null)) {
        room.phase = "reveal";
        const correct = room.questions[room.questionIndex].correct;
        room.players.forEach(item => item.answers.push({choice:item.answer,correct:item.answer === correct}));
        const results = room.players.map(item => ({id:item.id,correct:item.answer === correct,answer:item.answer}));
        await this.state.storage.setAlarm(Date.now() + 2 * 60 * 60 * 1000);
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
        await this.saveCompletedMatch(room);
        await this.saveRoom(room);
        this.broadcast({type:"finished",players:this.snapshot(room).players});
        return;
      }
      room.players.forEach(item => { item.answer=null; });
      room.phase = "playing";
      room.questionEndsAt = Date.now() + room.timerSeconds * 1000;
      await this.saveRoom(room);
      await this.state.storage.setAlarm(room.questionEndsAt);
      const question = room.questions[room.questionIndex];
      this.broadcast({type:"question",index:room.questionIndex,total:room.questions.length,question:{question:question.question,answers:question.answers},questionEndsAt:room.questionEndsAt,players:this.snapshot(room).players});
    }
  }
  async webSocketClose(socket) {
    const attachment = socket.deserializeAttachment() || {};
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item => item.id === attachment.playerId);
    if (player && attachment.socketId && player.socketId === attachment.socketId) {
      player.connected = false;
      await this.saveRoom(room);
      this.broadcast({type:"room",room:this.snapshot(room)});
    }
  }
  async webSocketError(socket) {
    await this.webSocketClose(socket);
  }
}
