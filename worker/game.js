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

export async function prepareQuiz(questions, env, session) {
  const clean = validQuestions(questions);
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

    // D1 batch is transactional. The unique game/question key and unique
    // coin-event answer_id make retries safe and prevent duplicate awards.
    const inserted = await env.ACCOUNTS.prepare(
      "INSERT INTO game_answers (id,game_id,user_id,question_index,choice_index,is_correct,coins_awarded) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(game_id,question_index) DO NOTHING"
    ).bind(answerId, gameId, session.userId, questionIndex, choiceIndex, isCorrect ? 1 : 0, award).run();

    if (inserted.meta?.changes === 1 && isCorrect) {
      await env.ACCOUNTS.batch([
        env.ACCOUNTS.prepare(
          "INSERT INTO coin_events (id,user_id,amount,reason,answer_id) " +
          "VALUES (?1,?2,25,'correct_answer',?3) ON CONFLICT(answer_id) DO NOTHING"
        ).bind(answerId, session.userId, answerId),
        env.ACCOUNTS.prepare(
          "UPDATE users SET coins=coins+25,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') " +
          "WHERE id=?1 AND EXISTS (SELECT 1 FROM coin_events WHERE answer_id=?2 AND id=?2)"
        ).bind(session.userId, answerId)
      ]);
    }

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
