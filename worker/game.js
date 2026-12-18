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

export async function prepareQuiz(questions, env, session) {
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

export async function handleGameRoute(request, env, session, url) {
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


import { BUILT_IN_QUESTIONS } from "./question-bank.js";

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
export async function handleBankGameStart(request, env, session) {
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
export async function handleLocalGameRoute(request, env, session, url) {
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
