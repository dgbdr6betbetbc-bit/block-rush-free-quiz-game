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
    headers["Access-Control-Allow-Headers"] = "Content-Type";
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

export default {
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get("Origin"), env);
    if (!origin) return jsonResponse({ error: "This website is not allowed to use the AI service." }, 403);
    if (request.method === "OPTIONS") return jsonResponse(null, 204, origin);

    const url = new URL(request.url);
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
