const defaultQuestions = [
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
let questions = defaultQuestions.map((item) => ({ ...item, answers: [...item.answers] }));
let activeQuestions = [];
let previousGameQuestions = new Set();

const screens = {
  home: document.getElementById("homeScreen"),
  onlineLobby: document.getElementById("onlineLobbyScreen"),
  ai: document.getElementById("aiScreen"),
  quizSetup: document.getElementById("quizSetupScreen"),
  quizResult: document.getElementById("quizResultScreen"),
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
let localMultiplayerMode = false;
let currentLocalPlayer = 0;
let currentLocalTurn = 0;
let localPlayerCount = 4;
const localPlayerNames = ["Player 1", "Player 2", "Player 3", "Player 4"];
let localPlayerScores = [0, 0, 0, 0];

const coinsElement = document.getElementById("coins");
const gameCoinsElement = document.getElementById("gameCoins");
const progressRing = document.getElementById("progressRing");
const progressValue = document.getElementById("progressValue");
const bestStat = document.getElementById("bestStat");
let generatedQuestions = [];
let activeVoiceInput = null;
let onlineSocket = null;
let onlinePlayerId = null;
let onlineRoomCode = null;
let onlineIsHost = false;
let onlineMode = false;
let onlineCurrentQuestion = null;
let onlineNextTimer = null;
let onlineGuestToken = null;
let serverScoredQuiz = false;

window.addEventListener("blockrush:progress-restored", () => {
  demoCoins = Number(localStorage.getItem("demoCoins") || startingDemoCoins);
  bestScore = Number(localStorage.getItem("bestScore") || 0);
  dailyAnswers = Number(localStorage.getItem("dailyAnswers") || 0);
  updateHome();
});

function showScreen(name) {
  stopActiveVoiceInput();
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  screens[name].classList.add("active");
}
function stopActiveVoiceInput() {
  if (!activeVoiceInput || activeVoiceInput.stopRequested) return;
  activeVoiceInput.stopRequested = true;
  activeVoiceInput.recognition.stop();
}
function setupVoiceInput(buttonId, inputId, statusId, fieldName) {
  const button = document.getElementById(buttonId);
  const input = document.getElementById(inputId);
  const status = document.getElementById(statusId);
  const label = button.querySelector(".mic-label");
  button.addEventListener("click", () => {
    if (activeVoiceInput) {
      if (activeVoiceInput.button === button) {
        if (activeVoiceInput.stopRequested) return;
        activeVoiceInput.stopRequested = true;
        status.textContent = "Stopping voice input...";
        activeVoiceInput.recognition.stop();
      } else {
        status.textContent = "Stop the other voice input before starting this one.";
      }
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      status.textContent = "Voice input is not supported here. Try a supported browser or your device's built-in dictation.";
      return;
    }

    const recognition = new SpeechRecognition();
    const voiceInput = {
      button,
      recognition,
      stopRequested: false
    };
    const initialValue = input.value.trim();
    let transcript = "";
    let errorMessage = "";
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => {
      button.setAttribute("aria-pressed", "true");
      button.setAttribute("aria-label", `Stop voice input for ${fieldName}`);
      label.textContent = "Listening…";
      status.textContent = "Listening. Tap Stop voice input when you are finished.";
    };
    recognition.onresult = (event) => {
      transcript = Array.from(event.results)
        .filter((result) => result.isFinal)
        .map((result) => result[0].transcript.trim())
        .filter(Boolean)
        .join(" ");
      const interim = Array.from(event.results)
        .filter((result) => !result.isFinal)
        .map((result) => result[0].transcript.trim())
        .filter(Boolean)
        .join(" ");
      const separator = initialValue && transcript ? " " : "";
      const voiceText = `${initialValue}${separator}${transcript}`;
      input.value = voiceText.slice(0, input.maxLength);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      status.textContent = interim
        ? `Listening: ${interim}`
        : "Voice input added. You can edit it or keep speaking.";
    };
    recognition.onerror = (event) => {
      const messages = {
        "audio-capture": "No microphone was found or it is unavailable.",
        "not-allowed": "Microphone access was blocked. Allow it in your browser settings, then try again.",
        "service-not-allowed": "Microphone access was blocked. Allow it in your browser settings, then try again.",
        "no-speech": "No speech detected. Tap Speak and try again.",
        "network": "Voice recognition needs an internet connection."
      };
      errorMessage = messages[event.error] || "Voice input stopped because of a browser error.";
      status.textContent = errorMessage;
    };
    recognition.onend = () => {
      if (activeVoiceInput === voiceInput) activeVoiceInput = null;
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `Dictate ${fieldName}`);
      label.textContent = "Speak";
      if (errorMessage) status.textContent = errorMessage;
      else if (voiceInput.stopRequested) status.textContent = "Voice input stopped.";
      else if (transcript) status.textContent = "Voice input added. Review or edit the text before continuing.";
      else status.textContent = "No speech was captured. Tap Speak and try again.";
    };

    activeVoiceInput = voiceInput;
    button.setAttribute("aria-pressed", "true");
    button.setAttribute("aria-label", `Stop voice input for ${fieldName}`);
    label.textContent = "Listening…";
    status.textContent = "Starting microphone...";
    try {
      recognition.start();
    } catch (error) {
      activeVoiceInput = null;
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `Dictate ${fieldName}`);
      label.textContent = "Speak";
      status.textContent = `Could not start voice input: ${error.message}`;
    }
  });
}
setupVoiceInput("quizMicButton", "quizTopic", "quizMicStatus", "quiz topic");
function validateQuestion(item, requireCorrect = true) {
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
  const hasCorrect = Number.isInteger(item.correct) &&
    item.correct >= 0 && item.correct < item.answers.length;
  if (requireCorrect && !hasCorrect) {
    throw new RangeError("The correct answer must be a zero-based answer index from 0 to 3.");
  }
  const question = {
    question: item.question.trim(),
    answers: item.answers.map((answer) => answer.trim())
  };
  if (hasCorrect) question.correct = item.correct;
  return question;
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
function chooseGameQuestions() {
  const requestedCount = Number(document.getElementById("questionLengthSelect").value);
  let candidates = questions.filter((item) => !previousGameQuestions.has(item));
  if (candidates.length < requestedCount) candidates = [...questions];
  for (let index = candidates.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
  }
  activeQuestions = candidates.slice(0, Math.min(requestedCount, candidates.length));
  previousGameQuestions = new Set(activeQuestions);
}
async function startGame(usePreparedQuiz = false) {
  if (usePreparedQuiz) {
    activeQuestions = generatedQuestions.map(item => ({
      question: item.question,
      answers: [...item.answers],
      ...(Number.isInteger(item.correct) ? { correct: item.correct } : {})
    }));
  } else {
    chooseGameQuestions();
    serverScoredQuiz = false;
    if (window.BlockRushPlayer && window.BlockRushPlayer.signedIn()) {
      const topic = (document.getElementById("quizTopic") || {}).value || "General Knowledge";
      const difficulty = (document.getElementById("quizDifficulty") || {}).value || "medium";
      const count = Number(document.getElementById("questionLengthSelect").value) || 5;
      const session = await window.BlockRushPlayer.startQuiz({ topic, difficulty, count });
      if (session && !session.error && Array.isArray(session.questions) && session.questions.length === count) {
        activeQuestions = session.questions.map(item => ({ question: item.question, answers: [...item.answers] }));
        serverScoredQuiz = true;
      } else {
        window.BlockRushPlayer.cancelQuiz();
      }
    }
  }
  localMultiplayerMode = false;
  document.getElementById("multiplayerScores").replaceChildren();
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("retryButton").textContent = "PLAY AGAIN";
  currentQuestion = 0;
  correctAnswers = 0;
  earnedCoins = 0;
  gameCoinsElement.textContent = "0";
  showScreen("game");
  renderQuestion();
  if (!serverScoredQuiz && window.BlockRushPlayer && window.BlockRushPlayer.signedIn()) {
    document.getElementById("feedback").textContent =
      "Playing locally: the server could not start a verified quiz, so this round will not award saved account coins.";
  }
}
function startLocalMultiplayer(names) {
  chooseGameQuestions();
  localMultiplayerMode = true;
  currentQuestion = 0;
  currentLocalPlayer = 0;
  currentLocalTurn = 0;
  const selectedNames = Array.isArray(names) ? names : ["Player 1", "Player 2", "Player 3", "Player 4"];
  localPlayerCount = selectedNames.length;
  localPlayerNames.splice(0, localPlayerNames.length, ...selectedNames);
  localPlayerScores = selectedNames.map(() => 0);
  document.getElementById("gameCoins").textContent = "0";
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("retryButton").textContent = `PLAY ${localPlayerCount} PLAYER AGAIN`;
  showScreen("game");
  renderLocalQuestion();
}
function renderLocalScores() {
  const scores = document.getElementById("multiplayerScores");
  scores.replaceChildren();
  localPlayerNames.forEach((name,index) => {
    const card = document.createElement("div");
    card.className = `player-score${index === currentLocalPlayer ? " active" : ""}`;
    const label = document.createElement("span");
    label.textContent = name;
    const score = document.createElement("strong");
    score.textContent = `${localPlayerScores[index]} correct`;
    card.append(label,score);
    scores.appendChild(card);
  });
}
function renderLocalQuestion() {
  const item = activeQuestions[currentQuestion];
  document.getElementById("turnIndicator").textContent =
    `${localPlayerNames[currentLocalPlayer]}'s turn`;
  document.getElementById("questionCount").textContent =
    `ROUND ${currentQuestion + 1} OF ${activeQuestions.length}`;
  document.getElementById("questionText").textContent = item.question;
  document.getElementById("gameProgress").style.width =
    `${(currentLocalTurn / (activeQuestions.length * localPlayerNames.length)) * 100}%`;
  document.getElementById("gameCoins").textContent =
    `${localPlayerScores[currentLocalPlayer]}/${activeQuestions.length}`;
  document.getElementById("feedback").textContent = "";
  renderLocalScores();

  const answers = document.getElementById("answers");
  answers.replaceChildren();
  item.answers.forEach((answer,index) => {
    const button = document.createElement("button");
    button.className = "answer";
    button.textContent = answer;
    button.addEventListener("click", () => chooseLocalAnswer(index,button));
    answers.appendChild(button);
  });
}
function chooseLocalAnswer(index,selectedButton) {
  const buttons = [...document.querySelectorAll(".answer")];
  buttons.forEach((button) => { button.disabled = true; });
  const item = activeQuestions[currentQuestion];
  if (index === item.correct) {
    localPlayerScores[currentLocalPlayer]++;
    selectedButton.classList.add("correct");
    document.getElementById("feedback").textContent =
      `${localPlayerNames[currentLocalPlayer]} got it correct!`;
  } else {
    selectedButton.classList.add("wrong");
    buttons[item.correct].classList.add("correct");
    document.getElementById("feedback").textContent =
      `${localPlayerNames[currentLocalPlayer]} got it wrong.`;
  }
  document.getElementById("gameCoins").textContent =
    `${localPlayerScores[currentLocalPlayer]}/${activeQuestions.length}`;
  renderLocalScores();

  setTimeout(() => {
    currentLocalTurn++;
    currentLocalPlayer = currentLocalTurn % localPlayerNames.length;
    if (currentLocalTurn % localPlayerNames.length === 0) currentQuestion++;
    if (currentLocalTurn < activeQuestions.length * localPlayerNames.length) {
      renderLocalQuestion();
    } else {
      finishLocalMultiplayer();
    }
  },850);
}
function finishLocalMultiplayer() {
  const highestScore = Math.max(...localPlayerScores);
  const winners = localPlayerNames.filter((_,index) =>
    localPlayerScores[index] === highestScore
  );
  document.getElementById("gameProgress").style.width = "100%";
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("resultTitle").textContent =
    winners.length === 1 ? `${winners[0]} wins!` : "It's a tie!";
  document.getElementById("resultScore").textContent =
    winners.length === 1 ? `${highestScore}/${activeQuestions.length}` : `${highestScore} each`;
  document.getElementById("resultDetail").textContent =
    localPlayerNames.map((name,index) =>
      `${name}: ${localPlayerScores[index]}`
    ).join(" • ");
  showScreen("result");
}

function onlineApiBase() {
  const configured = document.querySelector('meta[name="ai-api-url"]').content.trim();
  if (!configured) throw new Error("The online game server is not connected. The game owner needs to deploy the updated Cloudflare Worker.");
  const base = new URL(configured);
  if (base.protocol !== "https:" && base.protocol !== "http:") throw new Error("The online game server address is invalid.");
  return base;
}
function setOnlineStatus(message) {
  const status = document.getElementById("onlineStatus");
  if (status) status.textContent = message;
}
function makeGuestSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}
function connectOnlineRoom(action) {
  const name = document.getElementById("onlinePlayerName").value.trim().slice(0,18);
  if (!name) { setOnlineStatus("Enter your player name first."); document.getElementById("onlinePlayerName").focus(); return; }
  let code = document.getElementById("onlineRoomCodeInput").value.trim().toUpperCase();
  if (action === "create") code = Array.from(crypto.getRandomValues(new Uint8Array(8)), value => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[value % 32]).join("");
  if (!/^[A-Z2-9]{8}$/.test(code)) { setOnlineStatus("Enter a valid 8-character room code."); return; }
  if (onlineSocket) onlineSocket.close();
  onlineRoomCode = code;
  const accountPlayer = window.BlockRushPlayer && window.BlockRushPlayer.signedIn();
  onlineGuestToken = null;
  if (accountPlayer) {
    onlinePlayerId = window.BlockRushPlayer.onlinePlayerId();
  } else {
    const storageKey = "blockrush:guest-room:" + code;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(storageKey) || "null"); } catch {}
    if (saved && saved.playerId && saved.guestToken) {
      onlinePlayerId = saved.playerId;
      onlineGuestToken = saved.guestToken;
    } else {
      onlinePlayerId = crypto.randomUUID();
      onlineGuestToken = makeGuestSecret();
      try { localStorage.setItem(storageKey, JSON.stringify({playerId:onlinePlayerId,guestToken:onlineGuestToken})); } catch {}
    }
  }
  onlineIsHost = action === "create";
  const url = onlineApiBase();
  url.pathname = "/api/rooms/" + code;
  url.search = new URLSearchParams({action, playerId:onlinePlayerId, name}).toString();
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  setOnlineStatus(action === "create" ? "Creating your room…" : "Joining room…");
  const socket = new WebSocket(url);
  onlineSocket = socket;
  socket.addEventListener("open", () => setOnlineStatus("Connected. Verifying your player…"));
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { setOnlineStatus("The game server sent an unreadable message."); return; }
    if (message.type === "auth_required") {
      const credentials = accountPlayer
        ? {type:"auth", token:window.BlockRushPlayer.token()}
        : {type:"auth", guestToken:onlineGuestToken};
      socket.send(JSON.stringify(credentials));
      return;
    }
    if (message.type === "authed") return;
    if (message.type === "auth_failed") {
      const status = document.getElementById("onlineLobbyStatus");
      if (status) status.textContent = (message.message || "Could not verify your player.") + " Return home and try again.";
      leaveOnlineRoom();
      showScreen("home");
      return;
    }
    if (message.type === "error") { setOnlineStatus(message.message || "Could not join that room."); return; }
    if (message.type === "room") renderOnlineRoom(message.room);
    if (message.type === "question") showOnlineQuestion(message);
    if (message.type === "reveal") revealOnlineAnswers(message);
    if (message.type === "finished") finishOnlineGame(message.players || []);
  });
  socket.addEventListener("close", () => {
    if (onlineSocket === socket && onlineRoomCode) {
      const status = document.getElementById("onlineLobbyStatus");
      if (status) status.textContent = "Connection closed. Rejoin with the same room code to reconnect.";
    }
  });
  socket.addEventListener("error", () => setOnlineStatus("Could not connect. The online server may need to be deployed first."));
}
function sendOnlineMessage(payload) {
  if (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN) {
    setOnlineStatus("Not connected to the room. Please reconnect.");
    return false;
  }
  onlineSocket.send(JSON.stringify(payload));
  return true;
}
function renderOnlineRoom(room) {
  if (!room) return;
  onlineRoomCode = room.code || onlineRoomCode;
  onlineIsHost = room.hostPlayerId === onlinePlayerId;
  document.getElementById("onlineRoomCodeDisplay").textContent = onlineRoomCode || "";
  const container = document.getElementById("onlineLobbyPlayers");
  container.replaceChildren();
  (room.players || []).forEach((player, index) => {
    const card = document.createElement("div");
    card.className = "online-lobby-player";
    const strong = document.createElement("strong");
    strong.textContent = player.name;
    const span = document.createElement("span");
    span.textContent = player.connected ? "Connected" : "Disconnected";
    card.append(strong, span);
    container.append(card);
  });
  if ((room.players || []).length < 2) {
    const waiting = document.createElement("div");
    waiting.className = "online-lobby-player";
    waiting.innerHTML = "<strong>Waiting for player 2</strong><span>Share the room code to invite a friend.</span>";
    container.append(waiting);
  }
  if (room.phase !== "lobby") {
    renderOnlineScores(room.players);
    const me = (room.players || []).find(player => player.id === onlinePlayerId);
    if (room.phase === "playing" && me && me.answered) {
      [...document.querySelectorAll("#answers .answer")].forEach(button => button.disabled = true);
      document.getElementById("feedback").textContent = "Answer locked in. Waiting for your friend…";
    }
    return;
  }
  document.getElementById("startOnlineGameButton").disabled = !onlineIsHost || room.players.length !== 2 || !room.players.every(player => player.connected) || room.phase !== "lobby";
  document.getElementById("onlineLobbyStatus").textContent = room.players.length === 2
    ? (onlineIsHost ? "Both players are ready. Start when you like!" : "Both players are here. Waiting for the host to start…")
    : "Waiting for your friend to join…";
  showScreen("onlineLobby");
}
function startOnlineMatch() {
  if (!onlineIsHost) return;
  sendOnlineMessage({
    type:"start",
    topic:(document.getElementById("quizTopic") || {}).value || "General Knowledge",
    difficulty:(document.getElementById("quizDifficulty") || {}).value || "medium",
    count:Number((document.getElementById("questionLengthSelect") || {}).value) || 5
  });
}
function renderOnlineScores(players) {
  const scores = document.getElementById("multiplayerScores");
  scores.replaceChildren();
  (players || []).forEach(player => {
    const card = document.createElement("div");
    card.className = "player-score" + (player.id === onlinePlayerId ? " active" : "");
    const label = document.createElement("span");
    label.textContent = player.name;
    const score = document.createElement("strong");
    score.textContent = String(player.score) + " pts";
    card.append(label, score);
    scores.append(card);
  });
}
function showOnlineQuestion(message) {
  onlineMode = true;
  onlineCurrentQuestion = message.question;
  currentQuestion = message.index;
  document.getElementById("retryButton").textContent = "LEAVE MATCH";
  document.getElementById("questionCount").textContent = "QUESTION " + (message.index + 1) + " OF " + message.total;
  document.getElementById("questionText").textContent = message.question.question;
  document.getElementById("gameProgress").style.width = (message.index / message.total * 100) + "%";
  document.getElementById("feedback").textContent = "Choose your answer!";
  document.getElementById("turnIndicator").textContent = "LIVE MATCH · BOTH PLAYERS ANSWER";
  renderOnlineScores(message.players);
  const answers = document.getElementById("answers");
  answers.replaceChildren();
  message.question.answers.forEach((answer, index) => {
    const button = document.createElement("button");
    button.className = "answer";
    button.textContent = answer;
    button.addEventListener("click", () => {
      if (button.disabled) return;
      [...answers.querySelectorAll("button")].forEach(item => item.disabled = true);
      document.getElementById("feedback").textContent = "Answer locked in. Waiting for your friend…";
      sendOnlineMessage({type:"answer", answer:index});
    });
    answers.append(button);
  });
  const me = (message.players || []).find(player => player.id === onlinePlayerId);
  if (me && me.answered) {
    [...answers.querySelectorAll("button")].forEach(button => button.disabled = true);
    document.getElementById("feedback").textContent = "Your answer is already saved. Waiting for your friend…";
  }
  showScreen("game");
}
function revealOnlineAnswers(message) {
  const buttons = [...document.querySelectorAll("#answers .answer")];
  buttons.forEach((button, index) => {
    button.disabled = true;
    if (index === message.correct) button.classList.add("correct");
    else if (index === message.myAnswer) button.classList.add("wrong");
  });
  const mine = (message.results || []).find(result => result.id === onlinePlayerId);
  if (mine && !mine.correct && buttons[mine.answer]) buttons[mine.answer].classList.add("wrong");
  document.getElementById("feedback").textContent = mine
    ? (mine.correct ? "Correct! +1 point" : "Good try! The correct answer is highlighted.")
    : "Round complete!";
  document.getElementById("turnIndicator").textContent = "ANSWER REVEALED";
  renderOnlineScores(message.players);
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  onlineNextTimer = setTimeout(() => sendOnlineMessage({type:"next"}), 1800);
}
function finishOnlineGame(players) {
  onlineMode = false;
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  renderOnlineScores(players);
  const sorted = [...players].sort((a,b) => b.score - a.score);
  const winner = sorted[0];
  const tied = sorted.length > 1 && sorted[0].score === sorted[1].score;
  document.getElementById("resultTitle").textContent = tied ? "It's a tie!" : (winner ? (winner.id === onlinePlayerId ? "You won!" : winner.name + " wins!") : "Match complete");
  document.getElementById("resultScore").textContent = winner ? String(winner.score) + " pts" : "Finished";
  document.getElementById("resultDetail").textContent = sorted.map(player => player.name + ": " + player.score + " points").join(" · ");
  document.getElementById("retryButton").textContent = "LEAVE MATCH";
  showScreen("result");
}
function leaveOnlineRoom() {
  onlineMode = false;
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  if (onlineSocket) { onlineSocket.close(); onlineSocket = null; }
  onlineRoomCode = null;
  onlinePlayerId = null;
  onlineIsHost = false;
}
function renderQuestion() {
  const item = activeQuestions[currentQuestion];
  document.getElementById("questionCount").textContent = `QUESTION ${currentQuestion + 1} OF ${activeQuestions.length}`;
  document.getElementById("questionText").textContent = item.question;
  document.getElementById("gameProgress").style.width = `${(currentQuestion / activeQuestions.length) * 100}%`;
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
async function chooseAnswer(index,selectedButton) {
  const buttons = [...document.querySelectorAll(".answer")];
  buttons.forEach(button => { button.disabled = true; });
  const item = activeQuestions[currentQuestion];
  let isCorrect;
  if (serverScoredQuiz) {
    const verdict = await window.BlockRushPlayer.submitAnswer(currentQuestion, index);
    if (!verdict || typeof verdict.correct !== "boolean") {
      buttons.forEach(button => { button.disabled = false; });
      document.getElementById("feedback").textContent =
        "The server could not verify that answer. Please try again; your score has not advanced.";
      return;
    }
    isCorrect = verdict.correct;
  } else {
    isCorrect = Number.isInteger(item.correct) && index === item.correct;
  }
  if (isCorrect) {
    correctAnswers++;
    earnedCoins += 25;
    selectedButton.classList.add("correct");
    document.getElementById("feedback").textContent = serverScoredQuiz ? "Correct! +25 saved" : "Correct! +25";
  } else {
    selectedButton.classList.add("wrong");
    if (!serverScoredQuiz && Number.isInteger(item.correct) && buttons[item.correct]) buttons[item.correct].classList.add("correct");
    document.getElementById("feedback").textContent = "Good try!";
  }
  dailyAnswers = Math.min(dailyAnswers + 1,10);
  localStorage.setItem("dailyAnswers",String(dailyAnswers));
  gameCoinsElement.textContent = String(earnedCoins);
  setTimeout(() => {
    currentQuestion++;
    if (currentQuestion < activeQuestions.length) renderQuestion();
    else finishGame();
  },850);
}
async function finishGame() {
  const percent = Math.round(correctAnswers / activeQuestions.length * 100);
  document.getElementById("gameProgress").style.width = "100%";
  document.getElementById("resultScore").textContent = `${percent}%`;
  document.getElementById("resultDetail").textContent = `You got ${correctAnswers} out of ${activeQuestions.length} correct`;
  document.getElementById("resultTitle").textContent = percent === 100 ? "Perfect score!" : percent >= 60 ? "Nice work!" : "Keep learning!";
  if (serverScoredQuiz && window.BlockRushPlayer) {
    const saved = await window.BlockRushPlayer.syncProgress({ coins: demoCoins, bestScore: percent, dailyAnswers });
    if (!saved) {
      document.getElementById("resultDetail").textContent += " Your verified score could not be finalized yet.";
    }
  } else {
    bestScore = Math.max(bestScore,percent);
    localStorage.setItem("bestScore",String(bestScore));
    demoCoins += earnedCoins;
    localStorage.setItem("demoCoins",String(demoCoins));
    updateHome();
  }
  showScreen("result");
}
function leaveMultiplayerRoom() {
  leaveOnlineRoom();
  localMultiplayerMode = false;
  document.getElementById("multiplayerScores").replaceChildren();
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("retryButton").textContent = "PLAY AGAIN";
  showScreen("home");
}
document.getElementById("createOnlineRoomButton").addEventListener("click", () => connectOnlineRoom("create"));
document.getElementById("joinOnlineRoomButton").addEventListener("click", () => connectOnlineRoom("join"));
document.getElementById("onlineRoomCodeInput").addEventListener("input", event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0,8); });
document.getElementById("onlineLobbyLeaveButton").addEventListener("click", () => { leaveOnlineRoom(); showScreen("home"); });
document.getElementById("copyOnlineRoomCodeButton").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(onlineRoomCode || ""); document.getElementById("copyOnlineRoomCodeButton").textContent = "COPIED!"; }
  catch { document.getElementById("onlineLobbyStatus").textContent = "Room code: " + onlineRoomCode + " (copy it manually)."; }
});
document.getElementById("startOnlineGameButton").addEventListener("click", startOnlineMatch);
document.getElementById("playButton").addEventListener("click",startGame);
document.getElementById("openAiStudioButton").addEventListener("click",() => showScreen("ai"));
document.getElementById("studioHomeButton").addEventListener("click",() => showScreen("home"));
document.getElementById("openQuizCreatorButton").addEventListener("click",() => showScreen("quizSetup"));
document.getElementById("quizBackButton").addEventListener("click",() => showScreen("ai"));
function getAiApiUrl(path) {
  const configuredUrl = document.querySelector('meta[name="ai-api-url"]').content.trim();
  if (!configuredUrl) {
    throw new Error("AI generation is not connected yet. Set the Worker URL in the ai-api-url setting after deployment.");
  }
  let base;
  try {
    base = new URL(configuredUrl);
  } catch {
    throw new Error("The AI backend URL is invalid. Check the ai-api-url setting.");
  }
  if (base.protocol !== "https:" &&
      !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) {
    throw new Error("The AI backend URL must use HTTPS.");
  }
  return new URL(path, `${base.origin}/`).toString();
}
async function requestAiResult(path, payload) {
  const response = await fetch(getAiApiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The AI backend returned an unreadable response.");
  }
  if (!response.ok) {
    throw new Error(result.error || `AI request failed (${response.status}).`);
  }
  return result;
}
function setFormBusy(form, button, status, busy, message) {
  button.disabled = busy;
  status.textContent = message;
  form.setAttribute("aria-busy", String(busy));
}
function renderGeneratedQuestions(items) {
  const list = document.getElementById("generatedQuestions");
  list.replaceChildren();
  items.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "generated-question";
    const question = document.createElement("strong");
    question.textContent = `${index + 1}. ${item.question}`;
    const answer = document.createElement("p");
    answer.textContent = "Answer key stays hidden until you play.";
    card.append(question, answer);
    list.appendChild(card);
  });
}
document.getElementById("quizForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (activeVoiceInput) {
    document.getElementById("quizMicStatus").textContent =
      "Stop voice input and review your topic before generating the quiz.";
    return;
  }
  const form = event.currentTarget;
  const button = document.getElementById("generateQuizButton");
  const status = document.getElementById("quizStatus");
  const count = Number(document.getElementById("quizQuestionCount").value);
  setFormBusy(form, button, status, true, "Creating your questions...");
  try {
    const topic = document.getElementById("quizTopic").value.trim();
    const difficulty = document.getElementById("quizDifficulty").value;
    const signedIn = !!(window.BlockRushPlayer && window.BlockRushPlayer.signedIn());
    const result = signedIn
      ? await window.BlockRushPlayer.startQuiz({ topic, difficulty, count })
      : await requestAiResult("/api/quiz", { topic, difficulty, count });
    if (!result || !Array.isArray(result.questions) || result.questions.length !== count) {
      throw new Error(result && result.error ? result.error :
        "The AI backend did not return the requested number of questions.");
    }
    generatedQuestions = result.questions.map(item => validateQuestion(item, !signedIn));
    serverScoredQuiz = signedIn;
    document.getElementById("quizResultSummary").textContent =
      `${generatedQuestions.length} questions, ready to play.`;
    renderGeneratedQuestions(generatedQuestions);
    status.textContent = "";
    showScreen("quizResult");
  } catch (error) {
    setFormBusy(form, button, status, false, error.message);
    return;
  }
  setFormBusy(form, button, status, false, "");
});
document.getElementById("editQuizButton").addEventListener("click",() => showScreen("quizSetup"));
document.getElementById("playGeneratedQuizButton").addEventListener("click",() => {
  questions = generatedQuestions.map((item) => ({ ...item, answers: [...item.answers] }));
  questionLengthSelect.value = String(generatedQuestions.length);
  localStorage.setItem("quizQuestionCount", questionLengthSelect.value);
  startGame(true);
});
document.getElementById("multiplayerButton").addEventListener("click",() => {
  document.getElementById("multiplayerTitle").scrollIntoView({behavior:"smooth",block:"center"});
  document.getElementById("playerName1").focus();
});
document.getElementById("retryButton").addEventListener("click",() => {
  if (onlineRoomCode) { leaveOnlineRoom(); showScreen("home"); return; }
  if (localMultiplayerMode) startLocalMultiplayer([...localPlayerNames]);
  else startGame();
});
document.getElementById("exitButton").addEventListener("click",leaveMultiplayerRoom);
document.getElementById("doneButton").addEventListener("click",leaveMultiplayerRoom);
document.getElementById("homeButton").addEventListener("click",leaveMultiplayerRoom);
const playerCountSelect = document.getElementById("playerCount");
const questionLengthSelect = document.getElementById("questionLengthSelect");
const savedQuestionCount = localStorage.getItem("quizQuestionCount");
if (["5", "10", "15", "20"].includes(savedQuestionCount)) {
  questionLengthSelect.value = savedQuestionCount;
}
questionLengthSelect.addEventListener("change", () => {
  localStorage.setItem("quizQuestionCount", questionLengthSelect.value);
});
function updatePlayerCount() {
  const count = Number(playerCountSelect.value);
  for (let index = 1; index <= 4; index++) {
    document.getElementById(`playerName${index}`).closest("label")
      .classList.toggle("hidden-player", index > count);
  }
}
playerCountSelect.addEventListener("change", updatePlayerCount);
document.getElementById("startLocalMultiplayerButton").addEventListener("click", () => {
  const count = Number(playerCountSelect.value);
  const names = [];
  for (let index = 1; index <= count; index++) {
    const input = document.getElementById(`playerName${index}`);
    names.push(input.value.trim().slice(0,18) || `Player ${index}`);
  }
  startLocalMultiplayer(names);
});
updatePlayerCount();
const consoleApi = Object.freeze({
  help: () => console.info("Block Rush Console API: BlockRush.startGame(), BlockRush.startLocalMultiplayer([names]), BlockRush.showHome(), BlockRush.addQuestion(question), BlockRush.setQuestions(array), BlockRush.resetQuestions(), BlockRush.getQuestions()."),
  addQuestion,
  setQuestions,
  resetQuestions,
  startGame,
  startLocalMultiplayer,
  showHome: () => showScreen("home"),
  getQuestions: () => questions.map((item) => ({ ...item, answers: [...item.answers] }))
});
window.BlockRush = consoleApi;
window.BlookRush = consoleApi;
updateHome();
