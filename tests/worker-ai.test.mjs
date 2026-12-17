import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../worker.js", import.meta.url), "utf8");
const workerModule = await import(
  "data:text/javascript;base64," +
  Buffer.from(source + "\nexport { generateQuiz, validateQuestionSet };").toString("base64")
);

function makeQuestions(count) {
  return Array.from({ length: count }, (_, index) => ({
    question: `Question ${index + 1}?`,
    answers: ["One", "Two", "Three", "Four"],
    correct: index % 4
  }));
}

test("generates the exact requested number and validates the AI response", async () => {
  let model = "";
  let options;
  const result = await workerModule.generateQuiz(
    { topic: "Ancient Egypt", difficulty: "hard", count: 5 },
    {
      AI: {
        async run(modelName, runOptions) {
          model = modelName;
          options = runOptions;
          return { response: JSON.stringify({ questions: makeQuestions(5) }) };
        }
      }
    }
  );

  assert.equal(model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(options.response_format.json_schema.properties.questions.minItems, 5);
  assert.equal(options.response_format.json_schema.properties.questions.maxItems, 5);
  assert.equal(result.questions.length, 5);
  assert.equal(result.questions[0].correct, 0);
});

test("rejects invalid quiz settings without calling the AI service", async () => {
  let called = false;
  const result = await workerModule.generateQuiz(
    { topic: "History", difficulty: "expert", count: 7 },
    { AI: { async run() { called = true; } } }
  );

  assert.equal(result.status, 400);
  assert.match(result.error, /difficulty/i);
  assert.equal(called, false);
});

test("rejects malformed or incomplete AI output safely", async () => {
  const result = await workerModule.generateQuiz(
    { topic: "Space", difficulty: "easy", count: 5 },
    { AI: { async run() { return { response: JSON.stringify({ questions: makeQuestions(4) }) }; } } }
  );

  assert.equal(result.status, 503);
  assert.match(result.error, /free AI quiz service/i);
});

test("returns a safe error when the Workers AI binding is missing", async () => {
  const result = await workerModule.generateQuiz(
    { topic: "Space", difficulty: "easy", count: 5 },
    {}
  );

  assert.equal(result.status, 503);
  assert.match(result.error, /not configured/i);
});

test("returns a safe error when Workers AI throws", async () => {
  const result = await workerModule.generateQuiz(
    { topic: "Space", difficulty: "easy", count: 5 },
    { AI: { async run() { throw new Error("simulated provider failure"); } } }
  );

  assert.equal(result.status, 503);
  assert.match(result.error, /free AI quiz service/i);
});
