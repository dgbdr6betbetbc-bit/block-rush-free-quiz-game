const defaultQuestions = [
  { question:"Which planet is known as the Red Planet?", answers:["Venus","Mars","Jupiter","Mercury"], correct:1 },
  { question:"What is 12 multiplied by 4?", answers:["36","46","48","52"], correct:2 },
  { question:"What is the largest ocean on Earth?", answers:["Atlantic","Indian","Pacific","Arctic"], correct:2 },
  { question:"Which gas do plants absorb from the atmosphere?", answers:["Oxygen","Carbon dioxide","Nitrogen","Hydrogen"], correct:1 },
  { question:"How many continents are there?", answers:["5","6","7","8"], correct:2 }
];
let questions = defaultQuestions.map((item) => ({ ...item, answers: [...item.answers] }));

const screens = {
  home: document.getElementById("homeScreen"),
  game: document.getElementById("gameScreen"),
  result: document.getElementById("resultScreen")
};
let currentQuestion = 0;
let correctAnswers = 0;
let earnedCoins = 0;
const startingDemoCoins = 1250;
const savedDemoCoins = Number(localStorage.getItem("demoCoins"));
let demoCoins = Number.isFinite(savedDemoCoins) && savedDemoCoins >= 0 ? savedDemoCoins : startingDemoCoins;
let dailyAnswers = Number(localStorage.getItem("dailyAnswers") || 0);
let bestScore = Number(localStorage.getItem("bestScore") || 0);

const coinsElement = document.getElementById("coins");
const gameCoinsElement = document.getElementById("gameCoins");
const progressRing = document.getElementById("progressRing");
const progressValue = document.getElementById("progressValue");
const bestStat = document.getElementById("bestStat");

function showScreen(name) {
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  screens[name].classList.add("active");
}
function validateQuestion(item) {
  if (!item || typeof item !== "object") {
    throw new TypeError("Each question must be an object.");
  }
  if (typeof item.question !== "string" || !item.question.trim()) {
    throw new TypeError("Each question needs non-empty question text.");
  }
  if (!Array.isArray(item.answers) || item.answers.length !== 4 ||
      item.answers.some((answer) => typeof answer !== "string" || !answer.trim())) {
    throw new TypeError("Each question must have exactly four non-empty answer strings.");
  }
  if (!Number.isInteger(item.correct) || item.correct < 0 || item.correct >= item.answers.length) {
    throw new RangeError("The correct answer must be a zero-based answer index from 0 to 3.");
  }
  return {
    question: item.question.trim(),
    answers: item.answers.map((answer) => answer.trim()),
    correct: item.correct
  };
}
function assertNotPlaying() {
  if (screens.game.classList.contains("active")) {
    throw new Error("Finish or exit the current game before changing its questions.");
  }
}
function addQuestion(item) {
  assertNotPlaying();
  questions.push(validateQuestion(item));
  console.info(`Question added. The quiz now has ${questions.length} questions.`);
  return questions.length;
}
function setQuestions(items) {
  assertNotPlaying();
  if (!Array.isArray(items) || items.length === 0) {
    throw new TypeError("Provide a non-empty array of questions.");
  }
  questions = items.map(validateQuestion);
  console.info(`Question set updated to ${questions.length} questions.`);
  return questions.length;
}
function resetQuestions() {
  assertNotPlaying();
  questions = defaultQuestions.map((item) => ({ ...item, answers: [...item.answers] }));
  console.info("Restored the original questions.");
  return questions.length;
}
function updateHome() {
  coinsElement.textContent = demoCoins.toLocaleString();
  progressValue.textContent = `${Math.min(dailyAnswers,10)}/10`;
  progressRing.style.setProperty("--progress", `${Math.min(dailyAnswers * 10,100)}%`);
  bestStat.textContent = `${bestScore}%`;
}
function startGame() {
  currentQuestion = 0;
  correctAnswers = 0;
  earnedCoins = 0;
  gameCoinsElement.textContent = "0";
  showScreen("game");
  renderQuestion();
}
function renderQuestion() {
  const item = questions[currentQuestion];
  document.getElementById("questionCount").textContent = `QUESTION ${currentQuestion + 1} OF ${questions.length}`;
  document.getElementById("questionText").textContent = item.question;
  document.getElementById("gameProgress").style.width = `${(currentQuestion / questions.length) * 100}%`;
  document.getElementById("feedback").textContent = "";
  const answers = document.getElementById("answers");
  answers.replaceChildren();
  item.answers.forEach((answer,index) => {
    const button = document.createElement("button");
    button.className = "answer";
    button.textContent = answer;
    button.addEventListener("click", () => chooseAnswer(index,button));
    answers.appendChild(button);
  });
}
function chooseAnswer(index,selectedButton) {
  const buttons = [...document.querySelectorAll(".answer")];
  buttons.forEach((button) => { button.disabled = true; });
  const item = questions[currentQuestion];
  if (index === item.correct) {
    correctAnswers++;
    earnedCoins += 25;
    selectedButton.classList.add("correct");
    document.getElementById("feedback").textContent = "Correct! +25";
  } else {
    selectedButton.classList.add("wrong");
    buttons[item.correct].classList.add("correct");
    document.getElementById("feedback").textContent = "Good try!";
  }
  dailyAnswers = Math.min(dailyAnswers + 1,10);
  localStorage.setItem("dailyAnswers",String(dailyAnswers));
  gameCoinsElement.textContent = String(earnedCoins);
  setTimeout(() => {
    currentQuestion++;
    if (currentQuestion < questions.length) renderQuestion();
    else finishGame();
  },850);
}
function finishGame() {
  const percent = Math.round(correctAnswers / questions.length * 100);
  bestScore = Math.max(bestScore,percent);
  localStorage.setItem("bestScore",String(bestScore));
  demoCoins += earnedCoins;
  localStorage.setItem("demoCoins",String(demoCoins));
  document.getElementById("gameProgress").style.width = "100%";
  document.getElementById("resultScore").textContent = `${percent}%`;
  document.getElementById("resultDetail").textContent = `You got ${correctAnswers} out of ${questions.length} correct`;
  document.getElementById("resultTitle").textContent = percent === 100 ? "Perfect score!" : percent >= 60 ? "Nice work!" : "Keep learning!";
  updateHome();
  showScreen("result");
}
document.getElementById("playButton").addEventListener("click",startGame);
document.getElementById("retryButton").addEventListener("click",startGame);
document.getElementById("exitButton").addEventListener("click",() => showScreen("home"));
document.getElementById("doneButton").addEventListener("click",() => showScreen("home"));
document.getElementById("homeButton").addEventListener("click",() => showScreen("home"));
window.BlookRush = Object.freeze({
  help: () => console.info("Blook Rush Console API: BlookRush.startGame(), BlookRush.showHome(), BlookRush.addQuestion(question), BlookRush.setQuestions(array), BlookRush.resetQuestions(), BlookRush.getQuestions(). Run BlookRush.help() to see this list."),
  addQuestion,
  setQuestions,
  resetQuestions,
  startGame,
  showHome: () => showScreen("home"),
  getQuestions: () => questions.map((item) => ({ ...item, answers: [...item.answers] }))
});
updateHome();
