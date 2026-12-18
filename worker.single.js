// Block Rush single-file Cloudflare Worker bundle.
// Generated from worker/auth.js, worker/game.js, worker/question-bank.js, and worker.js.
// Keep the source modules as the maintainable source of truth.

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
async function readSession(request, secret) {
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
async function handleAuthRoute(request, env) {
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
async function handleAccountRoute(request, env, session, url) {
  if (!session || !env.ACCOUNTS) return {error:"Please sign in again.",status:401};
  if (url.pathname === "/api/account" && request.method === "GET") {
    const row = await env.ACCOUNTS.prepare("SELECT coins,display_name,email,picture_url FROM users WHERE id=?1").bind(session.userId).first();
    if (!row) return {error:"Account not found.",status:404};
    return {account:{name:row.display_name,email:row.email,picture:row.picture_url,coins:row.coins}};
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


const json = (data, status = 200) => ({ ...data, status });

function validQuestions(questions) {
  if (!Array.isArray(questions) || questions.length < 5 || questions.length > 20) {
    throw new Error("A game must contain 5 to 20 questions.");
  }
  return questions.map((q) => {
    if (!q || typeof q.question !== "string" || !q.question.trim() ||
        !Array.isArray(q.answers) || q.answers.length !== 4 ||
        q.answers.some((a) => typeof a !== "string" || !a.trim()) ||
        !Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) {
      throw new Error("The quiz contains an invalid question.");
    }
    return { question: q.question.trim(), answers: q.answers.map((a) => a.trim()), correct: q.correct };
  });
}

function publicQuestions(questions) {
  return questions.map(({ question, answers }) => ({ question, answers }));
}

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

async function prepareQuiz(questions, env, session) {
  const clean = validQuestions(questions).map(shuffleAnswerChoices);
  if (!session?.userId) return { questions: clean };
  if (!env.ACCOUNTS) throw new Error("Account database is not configured.");
  const gameId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  await env.ACCOUNTS.prepare(
    "INSERT INTO game_sessions (id,user_id,questions_json,total_questions,expires_at) VALUES (?1,?2,?3,?4,?5)"
  ).bind(gameId, session.userId, JSON.stringify(clean), clean.length, expiresAt).run();
  return { gameId, questions: publicQuestions(clean) };
}

async function handleGameRoute(request, env, session, url) {
  if (!session?.userId || !env.ACCOUNTS) return json({ error: "Please sign in to play with saved account coins." }, 401);
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }

  if (url.pathname === "/api/game/answer") {
    const { gameId, questionIndex, choiceIndex } = body || {};
    if (typeof gameId !== "string" || !Number.isInteger(questionIndex) || questionIndex < 0 ||
        !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) {
      return json({ error: "Invalid answer." }, 400);
    }
    const game = await env.ACCOUNTS.prepare(
      "SELECT questions_json,total_questions,expires_at,completed_at FROM game_sessions WHERE id=?1 AND user_id=?2"
    ).bind(gameId, session.userId).first();
    if (!game || game.completed_at || Date.parse(game.expires_at) <= Date.now()) {
      return json({ error: "This quiz has expired. Please start a new one." }, 404);
    }
    if (questionIndex >= game.total_questions) return json({ error: "Question number is out of range." }, 400);

    const questions = JSON.parse(game.questions_json);
    const isCorrect = choiceIndex === questions[questionIndex].correct;
    const answerId = crypto.randomUUID();
    const award = isCorrect ? 25 : 0;

    // One transactional D1 batch saves the answer and awards coins only
    // when this is the first submission for that game/question.
    const batchResults = await env.ACCOUNTS.batch([
      env.ACCOUNTS.prepare(
        "INSERT INTO game_answers (id,game_id,user_id,question_index,choice_index,is_correct,coins_awarded) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(game_id,question_index) DO NOTHING"
      ).bind(answerId, gameId, session.userId, questionIndex, choiceIndex, isCorrect ? 1 : 0, award),
      env.ACCOUNTS.prepare(
        "INSERT INTO coin_events (id,user_id,amount,reason,answer_id) " +
        "SELECT ?1,?2,25,'correct_answer',?3 WHERE changes()=1 AND ?4=1 " +
        "ON CONFLICT DO NOTHING"
      ).bind(answerId, session.userId, answerId, isCorrect ? 1 : 0),
      env.ACCOUNTS.prepare(
        "UPDATE users SET coins=coins+25,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') " +
        "WHERE id=?1 AND changes()=1"
      ).bind(session.userId)
    ]);
    const inserted = batchResults[0];

    const saved = await env.ACCOUNTS.prepare(
      "SELECT choice_index,is_correct,coins_awarded FROM game_answers WHERE game_id=?1 AND question_index=?2 AND user_id=?3"
    ).bind(gameId, questionIndex, session.userId).first();
    const balance = await env.ACCOUNTS.prepare("SELECT coins FROM users WHERE id=?1").bind(session.userId).first();
    return json({
      isCorrect: Boolean(saved?.is_correct),
      alreadyAnswered: inserted.meta?.changes !== 1,
      coinsAwarded: inserted.meta?.changes === 1 ? (saved?.coins_awarded || 0) : 0,
      coins: balance?.coins || 0,
      correctChoice: questions[questionIndex].correct
    });
  }

  if (url.pathname === "/api/game/finish") {
    const { gameId } = body || {};
    if (typeof gameId !== "string") return json({ error: "Invalid game." }, 400);
    const game = await env.ACCOUNTS.prepare(
      "SELECT total_questions FROM game_sessions WHERE id=?1 AND user_id=?2"
    ).bind(gameId, session.userId).first();
    if (!game) return json({ error: "Game not found." }, 404);
    await env.ACCOUNTS.prepare(
      "UPDATE game_sessions SET completed_at=COALESCE(completed_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id=?1 AND user_id=?2"
    ).bind(gameId, session.userId).run();
    const score = await env.ACCOUNTS.prepare(
      "SELECT COUNT(*) AS correct FROM game_answers WHERE game_id=?1 AND user_id=?2 AND is_correct=1"
    ).bind(gameId, session.userId).first();
    const balance = await env.ACCOUNTS.prepare("SELECT coins FROM users WHERE id=?1").bind(session.userId).first();
    return json({ correct: score?.correct || 0, total: game.total_questions, coins: balance?.coins || 0 });
  }
  return json({ error: "Not found." }, 404);
}



function shuffledBank(count) {
  const items = [...BUILT_IN_QUESTIONS];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, count).map(shuffleAnswerChoices);
}
async function createAccountGame(env, userId, questions) {
  const gameId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  await env.ACCOUNTS.prepare(
    "INSERT INTO game_sessions (id,user_id,questions_json,total_questions,expires_at) VALUES (?1,?2,?3,?4,?5)"
  ).bind(gameId, userId, JSON.stringify(questions), questions.length, expiresAt).run();
  return gameId;
}
async function handleBankGameStart(request, env, session) {
  if (request.method !== "POST") return json({error:"Method not allowed."},405);
  if (!session?.userId || !env.ACCOUNTS) return json({error:"Please sign in to save this game."},401);
  let body;
  try { body = await request.json(); } catch { return json({error:"Send valid JSON."},400); }
  const count = Number(body?.count);
  if (![5,10,15,20].includes(count)) return json({error:"Choose 5, 10, 15, or 20 questions."},400);
  const questions = shuffledBank(count);
  const gameId = await createAccountGame(env,session.userId,questions);
  return json({gameId,questions:publicQuestions(questions)});
}
async function handleLocalGameRoute(request, env, session, url) {
  if (!session?.userId || !env.ACCOUNTS) return json({error:"Please sign in to save pass-and-play results."},401);
  if (request.method !== "POST") return json({error:"Method not allowed."},405);
  let body;
  try { body = await request.json(); } catch { return json({error:"Send valid JSON."},400); }

  if (url.pathname === "/api/game/local/start") {
    const names = body?.players;
    const count = Number(body?.count);
    if (![5,10,15,20].includes(count) || !Array.isArray(names) || names.length < 2 || names.length > 4 ||
        names.some(name => typeof name !== "string" || !name.trim() || name.length > 18)) {
      return json({error:"Choose 5, 10, 15, or 20 questions and enter 2 to 4 player names."},400);
    }
    const questions = shuffledBank(count);
    const gameId = await createAccountGame(env,session.userId,questions);
    const statements = names.map((name,index) => env.ACCOUNTS.prepare(
      "INSERT INTO local_game_players (id,game_id,player_index,display_name) VALUES (?1,?2,?3,?4)"
    ).bind(crypto.randomUUID(),gameId,index,name.trim()));
    await env.ACCOUNTS.batch(statements);
    return json({gameId,questions:publicQuestions(questions)});
  }

  const {gameId,questionIndex,playerIndex,choiceIndex} = body || {};
  if (typeof gameId !== "string") return json({error:"Invalid game."},400);
  const game = await env.ACCOUNTS.prepare(
    "SELECT questions_json,total_questions,expires_at,completed_at FROM game_sessions WHERE id=?1 AND user_id=?2"
  ).bind(gameId,session.userId).first();
  if (!game || game.completed_at || Date.parse(game.expires_at) <= Date.now()) return json({error:"This game has expired."},404);
  const players = await env.ACCOUNTS.prepare(
    "SELECT player_index,display_name,score FROM local_game_players WHERE game_id=?1 ORDER BY player_index"
  ).bind(gameId).all();
  const playerRows = players.results || [];
  if (playerRows.length < 2) return json({error:"Local player records are missing."},500);
  if (url.pathname === "/api/game/local/answer") {
    if (!Number.isInteger(playerIndex) || playerIndex < 0 || playerIndex >= playerRows.length ||
        !Number.isInteger(questionIndex) || questionIndex < 0 || questionIndex >= game.total_questions ||
        !Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3) return json({error:"Invalid player answer."},400);
    const totalAnswers = await env.ACCOUNTS.prepare("SELECT COUNT(*) AS n FROM local_game_answers WHERE game_id=?1").bind(gameId).first();
    const expectedQuestion = Math.floor((totalAnswers?.n || 0) / playerRows.length);
    const expectedPlayer = (totalAnswers?.n || 0) % playerRows.length;
    if (questionIndex !== expectedQuestion || playerIndex !== expectedPlayer) return json({error:"It is not this player's turn."},409);
    const questions = JSON.parse(game.questions_json);
    const correctIndex = questions[questionIndex].correct;
    const isCorrect = choiceIndex === correctIndex;
    await env.ACCOUNTS.batch([
      env.ACCOUNTS.prepare(
        "INSERT INTO local_game_answers (id,game_id,player_index,question_index,choice_index,is_correct) VALUES (?1,?2,?3,?4,?5,?6)"
      ).bind(crypto.randomUUID(),gameId,playerIndex,questionIndex,choiceIndex,isCorrect?1:0),
      env.ACCOUNTS.prepare(
        "UPDATE local_game_players SET score=score+?1 WHERE game_id=?2 AND player_index=?3"
      ).bind(isCorrect?1:0,gameId,playerIndex)
    ]);
    const updated = await env.ACCOUNTS.prepare(
      "SELECT player_index,display_name,score FROM local_game_players WHERE game_id=?1 ORDER BY player_index"
    ).bind(gameId).all();
    return json({isCorrect,correctChoice:correctIndex,players:updated.results || []});
  }
  if (url.pathname === "/api/game/local/finish") {
    const totalAnswers = await env.ACCOUNTS.prepare("SELECT COUNT(*) AS n FROM local_game_answers WHERE game_id=?1").bind(gameId).first();
    if ((totalAnswers?.n || 0) !== game.total_questions * playerRows.length) return json({error:"The game is not complete yet."},409);
    await env.ACCOUNTS.prepare(
      "UPDATE game_sessions SET completed_at=COALESCE(completed_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id=?1 AND user_id=?2"
    ).bind(gameId,session.userId).run();
    return json({players:playerRows});
  }
  return json({error:"Not found."},404);
}


const BUILT_IN_QUESTIONS = [
  { question:"Which planet is known as the Red Planet?", answers:["Venus","Mars","Jupiter","Mercury"], correct:1 },
  { question:"What is 12 multiplied by 4?", answers:["36","46","48","52"], correct:2 },
  { question:"What is the largest ocean on Earth?", answers:["Atlantic","Indian","Pacific","Arctic"], correct:2 },
  { question:"Which gas do plants absorb from the atmosphere?", answers:["Oxygen","Carbon dioxide","Nitrogen","Hydrogen"], correct:1 },
  { question:"What is 12 × 12?", answers:["124","144","132","122"], correct:1 },
  { question:"What is the capital of France?", answers:["Rome","Paris","Madrid","Lisbon"], correct:1 },
  { question:"What is the largest mammal?", answers:["Elephant","Giraffe","Blue whale","Hippopotamus"], correct:2 },
  { question:"What is the chemical formula for water?", answers:["H2O","CO2","O2","NaCl"], correct:0 },
  { question:"What is 5 × 6?", answers:["25","30","35","40"], correct:1 },
  { question:"What is the world's largest and hottest desert?", answers:["Gobi","Kalahari","Sahara","Mojave"], correct:2 },
  { question:"What is the fastest land animal?", answers:["Lion","Cheetah","Horse","Leopard"], correct:1 },
  { question:"What color do you get by mixing red and blue?", answers:["Purple","Green","Orange","Brown"], correct:0 },
  { question:"What is the capital of Japan?", answers:["Kyoto","Tokyo","Osaka","Seoul"], correct:1 },
  { question:"What do bees make from flower nectar?", answers:["Wax","Silk","Pollen","Honey"], correct:3 },
  { question:"How many minutes are in one hour?", answers:["30","60","90","100"], correct:1 },
  { question:"What is Earth's natural satellite?", answers:["Mars","Venus","The Moon","The Sun"], correct:2 },
  { question:"What is 8 × 7?", answers:["54","56","64","48"], correct:1 },
  { question:"Which part of a plant usually absorbs water from soil?", answers:["Roots","Flowers","Leaves","Fruit"], correct:0 },
  { question:"Which is the largest planet in our solar system?", answers:["Earth","Saturn","Jupiter","Neptune"], correct:2 },
  { question:"How many sides does a triangle have?", answers:["3","4","5","6"], correct:0 },
  { question:"At sea level, about what temperature does water boil in Celsius?", answers:["0°","50°","100°","150°"], correct:2 },
  { question:"What color is an emerald usually?", answers:["Red","Blue","Yellow","Green"], correct:3 },
  { question:"How many meters are in one kilometer?", answers:["100","500","1,000","10,000"], correct:2 },
  { question:"Which instrument has black and white keys?", answers:["Piano","Flute","Drum","Trumpet"], correct:0 },
  { question:"Which gas do humans need to breathe to live?", answers:["Helium","Oxygen","Carbon dioxide","Neon"], correct:1 },
  { question:"How many months are in a year?", answers:["10","11","13","12"], correct:3 },
  { question:"In which country is the city of Rome?", answers:["Italy","Greece","Spain","France"], correct:0 },
  { question:"How many legs does a spider have?", answers:["6","7","8","10"], correct:2 },
  { question:"What is 3 squared?", answers:["6","9","12","15"], correct:1 },
  { question:"At what temperature does water freeze in Celsius?", answers:["-10°","0°","10°","32°"], correct:1 },
  { question:"About how long does Earth take to orbit the Sun?", answers:["One day","One month","One year","Ten years"], correct:2 },
  { question:"Which of these birds cannot fly?", answers:["Eagle","Sparrow","Robin","Ostrich"], correct:3 },
  { question:"What is half of 50?", answers:["20","25","30","35"], correct:1 },
  { question:"Which shape has four equal sides and four right angles?", answers:["Square","Triangle","Circle","Pentagon"], correct:0 },
  { question:"What is the name of Japan's currency?", answers:["Won","Yuan","Yen","Rupee"], correct:2 },
  { question:"Which day comes after Friday?", answers:["Thursday","Saturday","Sunday","Monday"], correct:1 },
  { question:"What is a six-sided polygon called?", answers:["Pentagon","Hexagon","Octagon","Decagon"], correct:1 },
  { question:"What kind of object is the Sun?", answers:["Planet","Moon","Comet","Star"], correct:3 },
  { question:"Which season comes after spring in the Northern Hemisphere?", answers:["Summer","Autumn","Winter","Spring"], correct:0 },
  { question:"How many hours are in one day?", answers:["12","18","24","36"], correct:2 },
  { question:"Which animal is known for carrying its home in a shell?", answers:["Rabbit","Snail","Fox","Frog"], correct:1 },
  { question:"What is the first letter of the Greek alphabet?", answers:["Alpha","Beta","Gamma","Delta"], correct:0 }
];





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
  const instructions = "Create accurate, age-appropriate educational multiple-choice questions. Return exactly the requested count. Each question must have four distinct answer choices and one correct answer. The correct field is the zero-based index of the correct answer. Return only a JSON object with a questions array. Do not include markdown.";
  const prompt = `Create ${count} ${difficulty} difficulty quiz questions about: ${topic}. Follow this exact shape: {"questions":[{"question":"...","answers":["...","...","...","..."],"correct":0}]}.`;
  let output = "";
  let parsed = null;

  // Prefer an explicitly configured OpenAI service. Otherwise use the
  // already-bound Cloudflare Workers AI service so basic quiz generation
  // does not require adding a paid API key.
  if (env.OPENAI_API_KEY) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        store: false,
        instructions,
        input: prompt,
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
    output = result.output_text ||
      (result.output || []).flatMap((item) => item.content || [])
        .filter((item) => item.type === "output_text")
        .map((item) => item.text)
        .join("");
  } else if (env.AI && typeof env.AI.run === "function") {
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
        }
      });
    } catch (error) {
      console.error("Workers AI quiz request failed", {
        message: String(error?.message || error).slice(0, 300)
      });
      return { error: "The quiz service is temporarily unavailable. Please try again.", status: 502 };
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
    return { error: "Quiz generation is not configured. Enable the free Workers AI binding or configure an AI provider.", status: 503 };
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
    const origin = allowedOrigin(request.headers.get("Origin"), env);
    if (!origin) return jsonResponse({ error: "This website is not allowed to use the AI service." }, 403);
    if (request.method === "OPTIONS") return jsonResponse(null, 204, origin);

    const url = new URL(request.url);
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
          if (session) result = await prepareQuiz(result.questions, env, session);
        }
      } else {
        result = await generateSong(body, env);
      }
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
        connected: player.connected, answered: player.answer !== null,
        authReady: player.authReady === true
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
    room.players.push({id:playerId,name,score:0,answer:null,connected:true,userId:null,authReady:false});
    await this.saveRoom(room);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({playerId, userId:null});
    this.send(server,{type:"room",room:this.snapshot(room)});
    this.broadcast({type:"room",room:this.snapshot(room)});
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
    const attachment = socket.deserializeAttachment() || {};
    const playerId = attachment.playerId;
    const room = await this.loadRoom();
    if (!room) return;
    const player = room.players.find(item => item.id === playerId && item.connected);
    if (!player) return;
    if (message.type === "authenticate") {
      if (typeof message.token !== "string" || message.token.length > 4096) return;
      const authRequest = new Request("https://block-rush.invalid/session", {
        headers: message.token ? {Authorization:"Bearer " + message.token} : {}
      });
      const session = message.token ? await readSession(authRequest, this.env.SESSION_SECRET) : null;
      player.userId = session?.userId || null;
      player.authReady = true;
      socket.serializeAttachment({playerId, userId:player.userId});
      await this.saveRoom(room);
      this.send(socket, {type:"account-auth", authenticated:Boolean(session)});
      this.broadcast({type:"room",room:this.snapshot(room)});
      return;
    }
    if (message.type === "start") {
      if (playerId !== room.hostPlayerId || room.phase !== "lobby" || room.players.length !== 2 || !room.players.every(item => item.authReady)) return;
      const count = Number(message.count);
      if (![5,10,15,20].includes(count) || BUILT_IN_QUESTIONS.length < count) return;
      const bank = [...BUILT_IN_QUESTIONS];
      for (let index = bank.length - 1; index > 0; index--) {
        const swap = Math.floor(Math.random() * (index + 1));
        [bank[index], bank[swap]] = [bank[swap], bank[index]];
      }
      const questions = bank.slice(0,count).map(item => {
        const indexedAnswers = item.answers.map((answer, index) => ({answer:answer.slice(0,180),index}));
        for (let index = indexedAnswers.length - 1; index > 0; index--) {
          const swap = Math.floor(Math.random() * (index + 1));
          [indexedAnswers[index], indexedAnswers[swap]] = [indexedAnswers[swap], indexedAnswers[index]];
        }
        return {
          question:item.question.slice(0,500),
          answers:indexedAnswers.map(entry => entry.answer),
          correct:indexedAnswers.findIndex(entry => entry.index === item.correct)
        };
      });
      room.questions = questions;
      room.questionIndex = 0;
      room.players.forEach(item => { item.score=0; item.answer=null; item.answers=[]; });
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
        room.players.forEach(item => item.answers.push({choice:item.answer,correct:item.answer === correct}));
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
        await this.saveCompletedMatch(room);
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
