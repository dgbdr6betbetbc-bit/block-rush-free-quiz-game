export const GRADE_BANDS = Object.freeze([
  "general",
  "elementary",
  "middle-school",
  "grades-9-10",
  "grades-11-12",
  "college"
]);

export const DIFFICULTIES = Object.freeze(["easy", "medium", "hard"]);

export function normalizeTopic(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolveGradeBand(gradeLevel, requestedBand) {
  if (requestedBand && GRADE_BANDS.includes(requestedBand)) return requestedBand;
  if (gradeLevel == null || gradeLevel === "") return "general";
  const level = String(gradeLevel).toLowerCase();
  if (level === "college") return "college";
  if (!/^(?:[1-9]|1[0-2])$/.test(level)) return null;
  const grade = Number(level);
  if (grade <= 5) return "elementary";
  if (grade <= 8) return "middle-school";
  if (grade <= 10) return "grades-9-10";
  return "grades-11-12";
}

export function gradeBandLabel(gradeBand) {
  return ({
    general: "General level",
    elementary: "Elementary (Grades 1–5)",
    "middle-school": "Middle school (Grades 6–8)",
    "grades-9-10": "Grades 9–10",
    "grades-11-12": "Grades 11–12",
    college: "College"
  })[gradeBand] || "General level";
}

function requireText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(`Record ${field} must contain 1 to ${maxLength} characters.`);
  }
  return value.trim();
}

export function validateKnowledgeRecord(input, options = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Each library record must be an object.");
  }

  const id = requireText(input.id, "id", 80);
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw new Error("Record id contains unsupported characters.");

  const subject = requireText(input.subject, "subject", 80);
  const topic = requireText(input.topic, "topic", 120);
  const gradeBand = input.gradeBand;
  if (!GRADE_BANDS.includes(gradeBand)) throw new Error("Record gradeBand is not supported.");

  const gradeLevel = input.gradeLevel == null || input.gradeLevel === ""
    ? null
    : String(input.gradeLevel);
  if (gradeLevel !== null && !(/^(?:[1-9]|1[0-2])$/.test(gradeLevel) || gradeLevel === "college")) {
    throw new Error("Record gradeLevel must be Grade 1–12, College, or null.");
  }

  const difficulty = input.difficulty;
  if (!DIFFICULTIES.includes(difficulty)) throw new Error("Record difficulty must be easy, medium, or hard.");

  const question = requireText(input.question, "question", 1200);
  if (question.length < 5) throw new Error("Record question must contain at least 5 characters.");
  if (!Array.isArray(input.answers) || input.answers.length !== 4) {
    throw new Error("Every library question must have exactly four answer choices.");
  }
  const answers = input.answers.map((answer) => requireText(answer, "answer", 500));
  const normalizedAnswers = answers.map((answer) => answer.toLocaleLowerCase("en"));
  if (new Set(normalizedAnswers).size !== 4) throw new Error("The four answer choices must be distinct.");

  const correctIndex = input.correctIndex;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    throw new Error("correctIndex must be an integer from 0 to 3.");
  }
  const explanation = requireText(input.explanation, "explanation", 2000);

  const sourceTitle = input.sourceTitle == null ? null : requireText(input.sourceTitle, "sourceTitle", 300);
  const sourceUrl = input.sourceUrl == null || input.sourceUrl === "" ? null : requireText(input.sourceUrl, "sourceUrl", 1000);
  if (sourceUrl !== null) {
    let parsed;
    try { parsed = new URL(sourceUrl); } catch { throw new Error("sourceUrl must be a valid HTTPS URL."); }
    if (parsed.protocol !== "https:") throw new Error("sourceUrl must use HTTPS.");
  }

  const tags = input.tags == null ? [] : input.tags;
  if (!Array.isArray(tags) || tags.length > 30) throw new Error("tags must be an array with no more than 30 entries.");
  const cleanTags = [...new Set(tags.map((tag) => requireText(tag, "tag", 60)))];
  const now = new Date().toISOString();

  return {
    id,
    subject,
    topic,
    gradeBand,
    gradeLevel,
    difficulty,
    question,
    answers,
    correctIndex,
    explanation,
    sourceTitle,
    sourceUrl,
    reviewStatus: options.preserveReviewStatus === true && ["draft", "needs-review", "approved", "rejected"].includes(input.reviewStatus)
      ? input.reviewStatus
      : "needs-review",
    reviewNotes: input.reviewNotes == null ? null : String(input.reviewNotes).slice(0, 2000),
    tags: cleanTags,
    createdAt: typeof input.createdAt === "string" ? input.createdAt : now,
    updatedAt: now
  };
}

export function hasValidApprovalSource(record) {
  if (typeof record?.sourceTitle !== "string" || !record.sourceTitle.trim()) return false;
  if (typeof record?.sourceUrl !== "string" || !record.sourceUrl.trim()) return false;
  try {
    return new URL(record.sourceUrl).protocol === "https:";
  } catch {
    return false;
  }
}

export function matchApprovedRecords(records, request) {
  const topicKey = normalizeTopic(request.topic);
  const difficulty = request.difficulty;
  const count = Number(request.count);
  const gradeBand = resolveGradeBand(request.gradeLevel, request.gradeBand);
  if (!topicKey || !DIFFICULTIES.includes(difficulty) || ![5, 10, 15, 20].includes(count) || !gradeBand) {
    return { questions: null, matched: 0, reason: "invalid_request" };
  }

  const matches = records.filter((record) => {
    if (record.reviewStatus !== "approved" || record.difficulty !== difficulty || record.gradeBand !== gradeBand) return false;
    if (request.gradeLevel != null && request.gradeLevel !== "" &&
        record.gradeLevel != null && String(record.gradeLevel) !== String(request.gradeLevel)) return false;
    const exactTopic = normalizeTopic(record.topic) === topicKey;
    const exactTag = Array.isArray(record.tags) && record.tags.some((tag) => normalizeTopic(tag) === topicKey);
    return exactTopic || exactTag;
  }).sort((a, b) => a.id.localeCompare(b.id));

  if (matches.length < count) {
    return { questions: null, matched: matches.length, reason: "insufficient_approved_records" };
  }

  return {
    questions: matches.slice(0, count).map((record) => ({
      question: record.question,
      answers: [...record.answers],
      correct: record.correctIndex
    })),
    matched: matches.length,
    reason: null
  };
}
