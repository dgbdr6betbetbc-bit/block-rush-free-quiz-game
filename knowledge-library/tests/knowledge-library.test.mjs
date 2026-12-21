import test from "node:test";
import assert from "node:assert/strict";
import {
  hasValidApprovalSource,
  matchApprovedRecords,
  normalizeTopic,
  resolveGradeBand,
  validateKnowledgeRecord
} from "../record-schema.js";

function record(id, overrides = {}) {
  return validateKnowledgeRecord({
    id,
    subject: "Science",
    topic: "Solar System",
    gradeBand: "middle-school",
    gradeLevel: null,
    difficulty: "easy",
    question: `Which fact is tested in question ${id}?`,
    answers: ["A correct option", "A distractor", "Another distractor", "A final distractor"],
    correctIndex: 0,
    explanation: "The explanation gives the verified reason.",
    sourceTitle: "NASA Solar System Exploration",
    sourceUrl: "https://science.nasa.gov/solar-system/",
    tags: [],
    ...overrides
  });
}

test("topic normalization ignores case, accents and punctuation", () => {
  assert.equal(normalizeTopic("  SOLAR-system! "), "solar system");
  assert.equal(normalizeTopic("Café"), "cafe");
});

test("grade levels map to the requested education bands", () => {
  assert.equal(resolveGradeBand("5"), "elementary");
  assert.equal(resolveGradeBand("8"), "middle-school");
  assert.equal(resolveGradeBand("9"), "grades-9-10");
  assert.equal(resolveGradeBand("12"), "grades-11-12");
  assert.equal(resolveGradeBand("college"), "college");
  assert.equal(resolveGradeBand(null), "general");
});

test("imports can never mark a new record approved", () => {
  const imported = record("solar-001", { reviewStatus: "approved" });
  assert.equal(imported.reviewStatus, "needs-review");
});

test("approved matching requires exact topic, difficulty and grade band", () => {
  const approved = Array.from({ length: 5 }, (_, index) => ({
    ...record(`solar-${index + 1}`),
    reviewStatus: "approved"
  }));
  const request = { topic: "solar system", difficulty: "easy", gradeBand: "middle-school", count: 5 };
  const match = matchApprovedRecords(approved, request);
  assert.equal(match.questions.length, 5);
  assert.equal(match.questions[0].correct, 0);

  const wrongTopic = matchApprovedRecords(approved, { ...request, topic: "Ancient Egypt" });
  assert.equal(wrongTopic.questions, null);

  const wrongDifficulty = matchApprovedRecords(approved, { ...request, difficulty: "hard" });
  assert.equal(wrongDifficulty.questions, null);

  const wrongGrade = matchApprovedRecords(approved, { ...request, gradeBand: "college" });
  assert.equal(wrongGrade.questions, null);
});

test("draft and needs-review records are never returned to players", () => {
  const pending = Array.from({ length: 5 }, (_, index) => record(`pending-${index + 1}`));
  const result = matchApprovedRecords(pending, {
    topic: "Solar System",
    difficulty: "easy",
    gradeBand: "middle-school",
    count: 5
  });
  assert.equal(result.questions, null);
  assert.equal(result.matched, 0);
});

test("an incomplete matching set is not padded with unrelated questions", () => {
  const approved = Array.from({ length: 4 }, (_, index) => ({
    ...record(`short-${index + 1}`),
    reviewStatus: "approved"
  }));
  const result = matchApprovedRecords(approved, {
    topic: "Solar System",
    difficulty: "easy",
    gradeBand: "middle-school",
    count: 5
  });
  assert.equal(result.questions, null);
  assert.equal(result.matched, 4);
});

test("each question must have four distinct choices", () => {
  assert.throws(() => record("duplicate-answer", {
    answers: ["Same", "Same", "Other", "Last"]
  }), /distinct/);
});

test("approved records require a valid HTTPS source before review", () => {
  assert.throws(() => record("insecure-source", {
    sourceUrl: "http://example.com/source"
  }), /HTTPS/);
});

test("bulk approval eligibility requires a source title and an HTTPS source URL", () => {
  assert.equal(hasValidApprovalSource({
    sourceTitle: "NASA Solar System Exploration",
    sourceUrl: "https://science.nasa.gov/solar-system/"
  }), true);
  assert.equal(hasValidApprovalSource({
    sourceTitle: "",
    sourceUrl: "https://example.com/source"
  }), false);
  assert.equal(hasValidApprovalSource({
    sourceTitle: "Example source",
    sourceUrl: "http://example.com/source"
  }), false);
  assert.equal(hasValidApprovalSource({
    sourceTitle: "Example source",
    sourceUrl: "not a URL"
  }), false);
});
