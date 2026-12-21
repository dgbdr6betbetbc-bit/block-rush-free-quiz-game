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
  account: document.getElementById("accountScreen"),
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
// Guest coins live only in memory. Signed-in balances are stored by the account API.
let demoCoins = 0;
let signedInAccount = null;
let accountToken = localStorage.getItem("blockRushSession") || "";
let isGuest = false;
function visibleCoinBalance() { return signedInAccount ? Number(signedInAccount.coins || 0) : demoCoins; }
function accountHeaders() { return accountToken ? { Authorization: "Bearer " + accountToken } : {}; }
async function refreshSavedProgress() {
  const display = document.getElementById("savedProgressStat");
  if (!accountToken || !display) return;
  try {
    const response = await fetch(getAiApiUrl("/api/progress"), {headers:accountHeaders()});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Progress could not be loaded.");
    const progress = result.progress || {};
    display.textContent = `Saved progress: ${progress.gamesPlayed || 0} games · ${progress.correctAnswers || 0} correct answers`;
  } catch {
    display.textContent = "Saved progress will appear when the account service is available.";
  }
}
async function refreshAccount() {
  if (!accountToken) return;
  const status = document.getElementById("googleSignInStatus");
  const retryButton = document.getElementById("retryAccountButton");
  if (retryButton) retryButton.hidden = true;
  try {
    const response = await fetch(getAiApiUrl("/api/account"), {headers:accountHeaders()});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Only clear a session when the server explicitly rejects it or the account is gone.
      // Temporary network errors and server failures must not erase a valid saved sign-in.
      if (response.status === 401 || response.status === 404) {
        accountToken = "";
        signedInAccount = null;
        localStorage.removeItem("blockRushSession");
        status.textContent = "Your saved sign-in has expired. Choose your Google account to sign in again.";
      } else {
        if (retryButton) retryButton.hidden = false;
        status.textContent = "Block Rush couldn't reconnect to your saved account right now. Your sign-in is still saved. Please try again.";
      }
      return;
    }
    if (!result.account) throw new Error("The account service returned an incomplete response.");
    signedInAccount = result.account;
    if (typeof result.token === "string" && result.token.length > 20) {
      accountToken = result.token;
      localStorage.setItem("blockRushSession", accountToken);
    }
    isGuest = false;
    updateHome();
    refreshSavedProgress();
    status.textContent = "Signed in as " + (signedInAccount.name || signedInAccount.email) + ". Your account is saved on this device.";
    showScreen("home");
  } catch (error) {
    if (retryButton) retryButton.hidden = false;
    status.textContent = "Block Rush couldn't reach the account service. Your saved sign-in has been kept. Please try reconnecting.";
  }
}
let googleSignInPending = false;
async function handleGoogleCredential(response) {
  const status = document.getElementById("googleSignInStatus");
  const retryButton = document.getElementById("retryAccountButton");
  if (!response || typeof response.credential !== "string" || !response.credential) {
    status.textContent = "Google didn't return a sign-in credential. Please choose your account and try again.";
    return;
  }
  if (googleSignInPending) return;
  googleSignInPending = true;
  if (retryButton) retryButton.hidden = true;
  status.textContent = "Google account selected. Verifying your sign-in...";
  try {
    const responseResult = await fetch(getAiApiUrl("/api/auth/google"), {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({credential:response.credential})
    });
    const data = await responseResult.json().catch(() => ({}));
    if (!responseResult.ok) throw new Error(data.error || "Google sign-in could not be completed.");
    if (typeof data.token !== "string" || data.token.length < 20 || !data.account) {
      throw new Error("Google was selected, but Block Rush did not receive a valid account session. Please try again.");
    }
    accountToken = data.token;
    localStorage.setItem("blockRushSession", accountToken);
    signedInAccount = data.account;
    isGuest = false;
    updateHome();
    refreshSavedProgress();
    status.textContent = "Signed in as " + (signedInAccount.name || signedInAccount.email) + ". Your account is saved on this device.";
    showScreen("home");
  } catch (error) {
    console.warn("Block Rush Google sign-in failed:", String(error?.message || error));
    status.textContent = "Google account selected, but Block Rush couldn't finish signing in: " + (error.message || "Please try again.");
  } finally {
    googleSignInPending = false;
  }
}

function loadGoogleIdentity() {
  const clientId = document.querySelector('meta[name="google-client-id"]')?.content;
  const buttonContainer = document.getElementById("googleButtonContainer");
  if (!clientId || !buttonContainer || !window.google?.accounts?.id) {
    document.getElementById("googleSignInStatus").textContent = "Google sign-in is unavailable right now. You can retry loading the page or continue as a guest.";
    return;
  }
  window.google.accounts.id.initialize({
    client_id:clientId,
    callback:handleGoogleCredential,
    auto_select:false,
    cancel_on_tap_outside:true
  });
  // Fit the Google button to its available space so its logo is never clipped on narrow screens.\n  const availableButtonWidth = Math.floor(buttonContainer.getBoundingClientRect().width - 12);\n  const googleButtonWidth = Math.max(200, Math.min(320, availableButtonWidth));\n  window.google.accounts.id.renderButton(buttonContainer,{theme:"filled_blue",size:"large",shape:"rectangular",text:"signin_with",width:googleButtonWidth});
}
const googleScript = document.createElement("script"); googleScript.src="https://accounts.google.com/gsi/client"; googleScript.async=true; googleScript.onload=loadGoogleIdentity;
googleScript.onerror=()=>{document.getElementById("googleSignInStatus").textContent="Google sign-in could not load. You can continue as a guest.";}; document.head.appendChild(googleScript);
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
let serverGameId = null;
let localServerGameId = null;
let activeVoiceInput = null;
let onlineSocket = null;
let onlinePlayerId = null;
let onlineRoomCode = null;
let onlineIsHost = false;
let onlineMode = false;
let onlineCurrentQuestion = null;
let onlineNextTimer = null;
let onlineCountdownInterval = null;
let voiceMicrophoneEnabled = false;
let voiceMediaRecorder = null;
let voiceRecordingStream = null;
let voiceRecordingChunks = [];
let voiceRecordingTimer = null;
let voiceHoldReleased = false;
let voiceRequestInProgress = false;
let discardVoiceClip = false;
let voiceAudioObjectUrls = [];

let pendingAppUpdateVersion = null;

function applyPendingAppUpdateIfSafe() {
  if (!pendingAppUpdateVersion || !screens.home.classList.contains("active")) return;
  const updatedUrl = new URL(window.location.href);
  updatedUrl.searchParams.set("br-version", pendingAppUpdateVersion);
  window.location.replace(updatedUrl.toString());
}

function showScreen(name) {
  stopActiveVoiceInput();
  Object.values(screens).forEach((screen) => screen.classList.remove("active"));
  screens[name].classList.add("active");
  if (name === "home") applyPendingAppUpdateIfSafe();
}

async function checkForAppUpdate() {
  const currentVersion = document.querySelector('meta[name="app-build-version"]')?.content;
  if (!currentVersion || currentVersion === "__APP_BUILD_VERSION__") return;

  try {
    const response = await fetch(`update-version.json?check=${Date.now()}`, {
      cache: "no-store"
    });
    if (!response.ok) return;

    const publishedBuild = await response.json();
    if (publishedBuild.version && publishedBuild.version !== currentVersion) {
      pendingAppUpdateVersion = publishedBuild.version;
      applyPendingAppUpdateIfSafe();
    }
  } catch (error) {
    // Update checks are best-effort; an offline check must never interrupt the game.
  }
}

checkForAppUpdate();
window.setInterval(checkForAppUpdate, 60 * 1000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkForAppUpdate();
});
function stopActiveVoiceInput() {
  if (!activeVoiceInput) return Promise.resolve();
  const voiceInput = activeVoiceInput;
  if (!voiceInput.stopRequested) {
    voiceInput.stopRequested = true;
    try {
      voiceInput.recognition.stop();
    } catch (error) {
      if (activeVoiceInput === voiceInput) activeVoiceInput = null;
      voiceInput.resolveStopped();
    }
  }
  return voiceInput.stopped;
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
    let resolveStopped;
    const voiceInput = {
      button,
      recognition,
      stopRequested: false,
      stopped: new Promise((resolve) => { resolveStopped = resolve; }),
      resolveStopped: () => resolveStopped()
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
      voiceInput.resolveStopped();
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
  coinsElement.textContent = visibleCoinBalance().toLocaleString();
  progressValue.textContent = `${Math.min(dailyAnswers,10)}/10`;
  progressRing.style.setProperty("--progress", `${Math.min(dailyAnswers * 10,100)}%`);
  bestStat.textContent = `${bestScore}%`;
}
function shuffleQuestionAnswers(item) {
  const indexedAnswers = item.answers.map((answer, index) => ({ answer, index }));
  for (let index = indexedAnswers.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [indexedAnswers[index], indexedAnswers[swapIndex]] = [indexedAnswers[swapIndex], indexedAnswers[index]];
  }
  const correct = Number.isInteger(item.correct)
    ? indexedAnswers.findIndex((entry) => entry.index === item.correct)
    : item.correct;
  return { ...item, answers: indexedAnswers.map((entry) => entry.answer), correct };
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
async function startGame() {
  serverGameId = null;
  localServerGameId = null;
  chooseGameQuestions();
  if (accountToken) {
    try {
      const response = await fetch(getAiApiUrl("/api/game/bank/start"), {
        method:"POST", headers:Object.assign({"Content-Type":"application/json"},accountHeaders()),
        body:JSON.stringify({count:activeQuestions.length})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not start a saved game.");
      activeQuestions = result.questions.map(item => ({question:item.question,answers:[...item.answers],correct:null}));
      serverGameId = result.gameId;
    } catch (error) {
      console.warn("Saved built-in game unavailable:",error.message);
    }
  }
  if (!serverGameId) activeQuestions = activeQuestions.map(shuffleQuestionAnswers);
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
}
async function startLocalMultiplayer(names) {
  chooseGameQuestions();
  serverGameId = null;
  localServerGameId = null;
  const selectedNames = Array.isArray(names) ? names : ["Player 1", "Player 2", "Player 3", "Player 4"];
  if (accountToken) {
    try {
      const response = await fetch(getAiApiUrl("/api/game/local/start"), {
        method:"POST", headers:Object.assign({"Content-Type":"application/json"},accountHeaders()),
        body:JSON.stringify({count:activeQuestions.length,players:selectedNames})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this pass-and-play game.");
      localServerGameId = result.gameId;
      activeQuestions = result.questions.map(item => ({question:item.question,answers:[...item.answers],correct:null}));
    } catch (error) {
      console.warn("Saved pass-and-play unavailable:",error.message);
    }
  }
  if (!localServerGameId) activeQuestions = activeQuestions.map(shuffleQuestionAnswers);
  localMultiplayerMode = true;
  currentQuestion = 0;
  currentLocalPlayer = 0;
  currentLocalTurn = 0;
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
async function chooseLocalAnswer(index,selectedButton) {
  const buttons = [...document.querySelectorAll(".answer")];
  buttons.forEach((button) => { button.disabled = true; });
  const item = activeQuestions[currentQuestion];
  let correctIndex = item.correct;
  if (localServerGameId) {
    try {
      const response = await fetch(getAiApiUrl("/api/game/local/answer"), {
        method:"POST", headers:Object.assign({"Content-Type":"application/json"},accountHeaders()),
        body:JSON.stringify({gameId:localServerGameId,questionIndex:currentQuestion,playerIndex:currentLocalPlayer,choiceIndex:index})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this player's answer.");
      correctIndex = result.correctChoice;
      localPlayerScores = result.players.map(player => player.score);
    } catch (error) {
      document.getElementById("feedback").textContent = error.message + " Please try again.";
      buttons.forEach(button => {button.disabled=false;});
      return;
    }
  } else if (Number.isInteger(item.correct)) {
    correctIndex = item.correct;
    if (index === correctIndex) localPlayerScores[currentLocalPlayer]++;
  }
  if (index === correctIndex) {
    if (!localServerGameId && !Number.isInteger(item.correct)) localPlayerScores[currentLocalPlayer]++;
    selectedButton.classList.add("correct");
    document.getElementById("feedback").textContent = `${localPlayerNames[currentLocalPlayer]} got it correct!`;
  } else {
    selectedButton.classList.add("wrong");
    if (Number.isInteger(correctIndex)) buttons[correctIndex].classList.add("correct");
    document.getElementById("feedback").textContent = `${localPlayerNames[currentLocalPlayer]} got it wrong.`;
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
async function finishLocalMultiplayer() {
  if (localServerGameId) {
    try {
      const response = await fetch(getAiApiUrl("/api/game/local/finish"), {
        method:"POST",headers:Object.assign({"Content-Type":"application/json"},accountHeaders()),
        body:JSON.stringify({gameId:localServerGameId})
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not finish saving this game.");
      refreshSavedProgress();
    } catch (error) {
      document.getElementById("resultDetail").textContent = error.message;
    }
    localServerGameId = null;
  }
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
function reconnectStorageKey(code) { return "blockrush:reconnect:" + code; }
function saveOnlineResume() {
  if (!onlineRoomCode || !onlinePlayerId) return;
  localStorage.setItem("blockrush:lastRoom",JSON.stringify({
    code:onlineRoomCode,playerId:onlinePlayerId,name:document.getElementById("onlinePlayerName").value.trim().slice(0,18),
    isHost:onlineIsHost
  }));
}
function clearOnlineResume() {
  if (onlineRoomCode) localStorage.removeItem(reconnectStorageKey(onlineRoomCode));
  localStorage.removeItem("blockrush:lastRoom");
}
function resumeOnlineRoomIfAny() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem("blockrush:lastRoom") || "null"); } catch { saved = null; }
  if (!saved || !/^[A-Z2-9]{8}$/.test(saved.code || "") || !/^[a-f0-9-]{36}$/i.test(saved.playerId || "")) return;
  document.getElementById("onlinePlayerName").value = saved.name || "";
  document.getElementById("onlineRoomCodeInput").value = saved.code;
  connectOnlineRoom("join",saved);
}
function connectOnlineRoom(action, resumeState = null) {
  const name = (resumeState?.name || document.getElementById("onlinePlayerName").value).trim().slice(0,18);
  if (!name) { setOnlineStatus("Put in a nickname first."); document.getElementById("onlinePlayerName").focus(); return; }
  let code = resumeState?.code || document.getElementById("onlineRoomCodeInput").value.trim().toUpperCase();
  if (action === "create") code = Array.from(crypto.getRandomValues(new Uint8Array(8)), value => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[value % 32]).join("");
  if (!/^[A-Z2-9]{8}$/.test(code)) { setOnlineStatus("Enter a valid 8-character room code."); return; }
  if (onlineSocket) { try { onlineSocket.close(); } catch {} }
  onlinePlayerId = resumeState?.playerId || crypto.randomUUID();
  onlineRoomCode = code;
  onlineIsHost = Boolean(resumeState?.isHost || action === "create");
  const url = onlineApiBase();
  url.pathname = "/api/rooms/" + code;
  url.search = new URLSearchParams({action, playerId:onlinePlayerId, name}).toString();
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  setOnlineStatus(action === "create" ? "Creating your room…" : "Reconnecting to your room…");
  const socket = new WebSocket(url);
  onlineSocket = socket;
  socket.addEventListener("open", () => setOnlineStatus("Connected. Securing your player session…"));
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { setOnlineStatus("The game server sent an unreadable message."); return; }
    if (message.type === "session-required") {
      const token = localStorage.getItem(reconnectStorageKey(code));
      if (!token) {
        setOnlineStatus("This browser does not have the saved reconnect key for that player. Join as a new player or ask the teacher to remove the old seat.");
        socket.close(4003,"Reconnect key unavailable");
        return;
      }
      socket.send(JSON.stringify({type:"reconnect-auth",token}));
      return;
    }
    if (message.type === "session") {
      if (typeof message.reconnectToken === "string" && message.reconnectToken.length >= 32) {
        localStorage.setItem(reconnectStorageKey(code),message.reconnectToken);
      }
      saveOnlineResume();
      socket.send(JSON.stringify({type:"authenticate",token:accountToken || ""}));
      return;
    }
    if (message.type === "session-error") {
      if (message.reason === "invalid-token" || message.reason === "legacy-seat" || message.reason === "removed") clearOnlineResume();
      setOnlineStatus(message.message || "The saved player session could not be verified.");
      return;
    }
    if (message.type === "error") {
      const lobbyStatus = document.getElementById("onlineLobbyStatus");
      if (onlineIsHost && lobbyStatus && document.getElementById("onlineLobbyScreen").classList.contains("active")) {
        lobbyStatus.textContent = message.message || "The classroom action could not be completed.";
        document.getElementById("startOnlineGameButton").disabled = false;
      } else {
        setOnlineStatus(message.message || "Could not join that room.");
        socket.close();
      }
      return;
    }
    if (message.type === "account-auth") setOnlineStatus(message.authenticated ? "Your account is connected to this match." : (accountToken ? "Your account session could not be verified; this match will continue as a guest." : "Playing as a guest."));
    if (message.type === "room") renderOnlineRoom(message.room);
    if (message.type === "question") showOnlineQuestion(message);
    if (message.type === "reveal") revealOnlineAnswers(message);
    if (message.type === "finished") finishOnlineGame(message.players || []);
    if (message.type === "ended") endOnlineGame(message.players || []);
    if (message.type === "voice-approved") renderApprovedVoiceClip(message);
    if (message.type === "chat-approved") {
      renderApprovedChatMessage(message);
      document.getElementById("classroomChatSendButton").disabled = false;
      setVoiceStatus("Message approved and shared with everyone.");
    }
    if (message.type === "chat-blocked") {
      document.getElementById("classroomChatSendButton").disabled = false;
      setVoiceStatus(message.reason || "That chat message was blocked.");
    }
    if (message.type === "end-result" && !message.success) {
      const endButton = document.getElementById("endOnlineGameButton");
      endButton.disabled = false;
      window.alert(message.message || "The game could not be ended. Please try again.");
    }
    if (message.type === "voice-blocked") setVoiceStatus(message.reason || "That voice message was blocked.");
    if (message.type === "moderation-alert") renderVoiceModerationAlert(message);
    if (message.type === "moderation-action-result") updateVoiceModerationAction(message);
    if (message.type === "moderation-warning") setVoiceStatus(message.message || "The teacher sent you a reminder.");
    if (message.type === "voice-muted") setVoiceStatus(message.muted ? "The teacher muted your voice chat." : "Your voice chat has been unmuted.");
    if (message.type === "removed") {
      clearOnlineResume();
      leaveOnlineRoom();
      document.getElementById("resultEyebrow").textContent = "CLASSROOM ACCESS ENDED";
      document.getElementById("resultTitle").textContent = "You left the match.";
      document.getElementById("resultScore").hidden = true;
      document.getElementById("resultDetail").textContent = message.message || "The teacher removed you from this classroom.";
      document.getElementById("retryButton").hidden = true;
      document.getElementById("doneButton").textContent = "RETURN HOME →";
      showScreen("result");
    }
  });
  socket.addEventListener("close", event => {
    if (onlineSocket !== socket) return;
    if ([4002,4003,4004].includes(event.code)) {
      if (event.code === 4003 || event.code === 4004) clearOnlineResume();
      if (event.code === 4002) {
        setOnlineStatus("This player seat was taken over by another tab or device. Reload this page to take the seat back.");
        const status = document.getElementById("onlineLobbyStatus");
        if (status) status.textContent = "This player seat was taken over elsewhere. Reload this page to reconnect here.";
        return;
      }
    }
    if (onlineRoomCode) {
      const status = document.getElementById("onlineLobbyStatus");
      if (status) status.textContent = event.code === 4002 ? "This player connected in another tab or device." : "Connection closed. Return home and reconnect to the same room.";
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
  saveOnlineResume();
  const roomCodePanel = document.querySelector(".online-room-code-panel");
  if (roomCodePanel) roomCodePanel.hidden = !onlineIsHost;
  const hostSettings = document.getElementById("onlineHostSettings");
  if (hostSettings) hostSettings.hidden = !onlineIsHost;
  document.getElementById("onlineRoomCodeDisplay").textContent = onlineRoomCode || "";
  const container = document.getElementById("onlineLobbyPlayers");
  container.replaceChildren();
  (room.players || []).forEach((player, index) => {
    const card = document.createElement("div");
    card.className = "online-lobby-player";
    const strong = document.createElement("strong");
    strong.textContent = onlineIsHost ? player.name : (player.id === onlinePlayerId ? "You" : "Player " + (index + 1));
    const span = document.createElement("span");
    span.textContent = player.connected ? "Connected" : "Disconnected";
    card.append(strong, span);
    container.append(card);
  });
  if ((room.players || []).length < (room.maxPlayers || 30)) {
    const waiting = document.createElement("div");
    waiting.className = "online-lobby-player online-lobby-waiting";
    waiting.textContent = "Waiting for more players to join";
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
  document.getElementById("startOnlineGameButton").disabled = !onlineIsHost || room.players.length < 2 || !room.players.every(player => player.connected && player.authReady) || room.phase !== "lobby";
  document.getElementById("onlineLobbyStatus").textContent = room.players.length >= 2
    ? (!room.players.every(player => player.authReady) ? "Confirming player accounts…"
      : (onlineIsHost ? "Players are ready. Start when you like!" : "Waiting for the room creator to start…"))
    : "Waiting for at least one more player to join…";
  showScreen("onlineLobby");
}
function startOnlineMatch() {
  if (!onlineIsHost) return;
  const count = Number(document.getElementById("questionLengthSelect").value);
  const timerSeconds = Number(document.getElementById("onlineTimerSelect").value);
  const topic = document.getElementById("onlineQuizTopic").value.trim();
  const difficulty = document.getElementById("onlineQuizDifficulty").value;
  const gradeLevel = document.getElementById("onlineGradeLevel").value;
  if (topic.length < 3 || topic.length > 120) {
    document.getElementById("onlineLobbyStatus").textContent = "Enter a topic between 3 and 120 characters.";
    document.getElementById("onlineQuizTopic").focus();
    return;
  }
  const startButton = document.getElementById("startOnlineGameButton");
  startButton.disabled = true;
  document.getElementById("onlineLobbyStatus").textContent = "Creating the class quiz for everyone…";
  if (!sendOnlineMessage({type:"start", count, timerSeconds, topic, difficulty, gradeLevel})) {
    startButton.disabled = false;
  }
}
function renderOnlineScores(players) {
  const scores = document.getElementById("multiplayerScores");
  scores.replaceChildren();
  (players || []).forEach((player, index) => {
    const card = document.createElement("div");
    card.className = "player-score" + (player.id === onlinePlayerId ? " active" : "");
    const label = document.createElement("span");
    label.textContent = onlineIsHost ? player.name : (player.id === onlinePlayerId ? "You" : "Player " + (index + 1));
    const score = document.createElement("strong");
    score.textContent = String(player.score) + " pts";
    card.append(label, score);
    scores.append(card);
  });
}
function setVoiceStatus(message) {
  const status = document.getElementById("voiceChatStatus");
  if (status) status.textContent = message;
}
async function enableVoiceMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    setVoiceStatus("This browser does not support microphone recording for classroom voice chat.");
    return;
  }
  const button = document.getElementById("voiceEnableMicButton");
  button.disabled = true;
  setVoiceStatus("Requesting microphone permission…");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    stream.getTracks().forEach(track => track.stop());
    voiceMicrophoneEnabled = true;
    document.getElementById("voicePushToTalkButton").disabled = !onlineMode;
    document.getElementById("voicePushToTalkButton").textContent = "HOLD TO TALK";
    button.textContent = "MIC ENABLED";
    setVoiceStatus("Microphone permission is ready. Hold the talk button while you speak.");
  } catch (error) {
    button.disabled = false;
    setVoiceStatus(error?.name === "NotAllowedError"
      ? "Microphone permission was denied. Allow microphone access in your browser settings and try again."
      : "The microphone could not be opened. Check that it is connected and try again.");
  }
}
function stopVoiceRecordingTracks() {
  if (voiceRecordingTimer) clearTimeout(voiceRecordingTimer);
  voiceRecordingTimer = null;
  if (voiceRecordingStream) voiceRecordingStream.getTracks().forEach(track => track.stop());
  voiceRecordingStream = null;
}
async function startVoiceRecording() {
  if (!onlineMode || !voiceMicrophoneEnabled || voiceMediaRecorder || voiceRequestInProgress ||
      !onlineSocket || onlineSocket.readyState !== WebSocket.OPEN) return;
  voiceHoldReleased = false;
  discardVoiceClip = false;
  voiceRequestInProgress = true;
  const button = document.getElementById("voicePushToTalkButton");
  button.classList.add("recording");
  button.textContent = "RECORDING · RELEASE TO SEND";
  setVoiceStatus("Recording up to 4 seconds. Your clip will be checked before sharing.");
  try {
    voiceRecordingStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const candidates = ["audio/webm;codecs=opus","audio/mp4","audio/webm","audio/ogg;codecs=opus"];
    const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
    const recorder = mimeType
      ? new MediaRecorder(voiceRecordingStream,{mimeType,audioBitsPerSecond:64000})
      : new MediaRecorder(voiceRecordingStream,{audioBitsPerSecond:64000});
    voiceMediaRecorder = recorder;
    voiceRecordingChunks = [];
    recorder.addEventListener("dataavailable", event => {
      if (event.data && event.data.size) voiceRecordingChunks.push(event.data);
    });
    recorder.addEventListener("stop", async () => {
      const blob = new Blob(voiceRecordingChunks,{type:recorder.mimeType || mimeType || "audio/webm"});
      voiceRecordingChunks = [];
      voiceMediaRecorder = null;
      voiceRequestInProgress = false;
      stopVoiceRecordingTracks();
      button.classList.remove("recording");
      button.textContent = "HOLD TO TALK";
      if (discardVoiceClip) { discardVoiceClip = false; return; }
      if (blob.size < 1500) {
        setVoiceStatus("That recording was too short. Hold the button a little longer.");
        return;
      }
      if (blob.size > 72000) {
        setVoiceStatus("That clip was too large. Please speak for a shorter time.");
        return;
      }
      setVoiceStatus("Checking your speech before sharing…");
      try {
        const dataUrl = await new Promise((resolve,reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("The recording could not be read."));
          reader.readAsDataURL(blob);
        });
        const audioBase64 = dataUrl.slice(dataUrl.indexOf(",")+1);
        if (!sendOnlineMessage({type:"voice-clip",audioBase64,mimeType:blob.type || "audio/webm"})) {
          setVoiceStatus("Your recording could not be sent. Please reconnect.");
        }
      } catch (error) {
        setVoiceStatus(error.message || "Your recording could not be sent.");
      }
    },{once:true});
    recorder.start(100);
    voiceRequestInProgress = false;
    if (voiceHoldReleased) { recorder.stop(); return; }
    voiceRecordingTimer = setTimeout(() => stopVoiceRecording(),4000);
  } catch (error) {
    voiceRequestInProgress = false;
    stopVoiceRecordingTracks();
    voiceMediaRecorder = null;
    button.classList.remove("recording");
    button.textContent = "HOLD TO TALK";
    setVoiceStatus(error?.name === "NotAllowedError"
      ? "Microphone access is blocked. Check the browser's microphone permission."
      : "The microphone could not start. Please try again.");
  }
}
function stopVoiceRecording() {
  voiceHoldReleased = true;
  if (voiceMediaRecorder && voiceMediaRecorder.state === "recording") {
    try { voiceMediaRecorder.stop(); } catch {}
  } else if (!voiceMediaRecorder && !voiceRequestInProgress) {
    const button = document.getElementById("voicePushToTalkButton");
    button.classList.remove("recording");
    button.textContent = voiceMicrophoneEnabled ? "HOLD TO TALK" : "ENABLE MIC FIRST";
  }
}
function renderApprovedChatMessage(message) {
  const list = document.getElementById("voiceCaptions");
  const item = document.createElement("article");
  item.className = "voice-caption-item";
  const speaker = document.createElement("strong");
  speaker.textContent = onlineIsHost
    ? "Player " + message.playerNumber + " — " + message.playerName
    : (message.playerId === onlinePlayerId ? "You" : "Player " + message.playerNumber);
  const kind = document.createElement("span");
  kind.className = "chat-kind";
  kind.textContent = "TYPED";
  const caption = document.createElement("p");
  caption.textContent = message.text;
  speaker.append(kind);
  item.append(speaker,caption);
  list.append(item);
  while (list.children.length > 24) list.firstElementChild.remove();
  list.scrollTop = list.scrollHeight;
}
function renderApprovedVoiceClip(message) {
  const list = document.getElementById("voiceCaptions");
  const item = document.createElement("article");
  item.className = "voice-caption-item";
  const speaker = document.createElement("strong");
  speaker.textContent = onlineIsHost
    ? "Player " + message.playerNumber + " — " + message.playerName
    : (message.playerId === onlinePlayerId ? "You" : "Player " + message.playerNumber);
  const caption = document.createElement("p");
  caption.textContent = message.transcript;
  const audio = document.createElement("audio");
  audio.controls = true;
  audio.preload = "none";
  const bytes = Uint8Array.from(atob(message.audioBase64),character => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{type:message.mimeType || "audio/webm"}));
  voiceAudioObjectUrls.push(url);
  audio.src = url;
  const kind = document.createElement("span");
  kind.className = "chat-kind";
  kind.textContent = "VOICE";
  speaker.append(kind);
  item.append(speaker,caption,audio);
  list.append(item);
  while (list.children.length > 24) {
    const oldest = list.firstElementChild;
    const oldAudio = oldest.querySelector("audio");
    if (oldAudio?.src) {
      URL.revokeObjectURL(oldAudio.src);
      voiceAudioObjectUrls = voiceAudioObjectUrls.filter(value => value !== oldAudio.src);
    }
    oldest.remove();
  }
  list.scrollTop = list.scrollHeight;
  setVoiceStatus("Speech approved. Everyone in the room can play the voice message and read its caption.");
}
function renderVoiceModerationAlert(message) {
  if (!onlineIsHost) return;
  const section = document.getElementById("voiceModerationAlerts");
  section.hidden = false;
  const list = document.getElementById("voiceModerationAlertList");
  const item = document.createElement("article");
  item.className = "voice-alert-item";
  const text = document.createElement("p");
  const time = new Date(message.createdAt || Date.now()).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
  const kind = message.messageKind === "typed" ? "typed chat message" : "voice message";
  text.textContent = "Player " + message.playerNumber + " — " + message.playerName +
    " attempted to send a blocked " + kind + ". Reason: " + message.reason + ". " + time;
  const actions = document.createElement("div");
  actions.className = "voice-alert-actions";
  for (const entry of [["warn","WARN"],["mute","MUTE"],["remove","REMOVE"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = entry[1];
    button.dataset.voiceAction = entry[0];
    button.dataset.playerId = message.playerId;
    actions.append(button);
  }
  item.append(text,actions);
  list.prepend(item);
  while (list.children.length > 10) list.lastElementChild.remove();
}
function updateVoiceModerationAction(message) {
  const buttons = [...document.querySelectorAll(".voice-alert-actions button")];
  for (const button of buttons) {
    if (button.dataset.playerId !== message.targetPlayerId) continue;
    if (message.action === "mute") {
      button.dataset.voiceAction = "unmute";
      button.textContent = "UNMUTE";
      button.disabled = false;
    } else if (message.action === "unmute") {
      button.dataset.voiceAction = "mute";
      button.textContent = "MUTE";
      button.disabled = false;
    } else {
      button.disabled = true;
      button.textContent = message.action === "warn" ? "WARNED" : "REMOVED";
    }
  }
  setVoiceStatus("Teacher moderation action sent.");
}
function clearVoiceSession() {
  discardVoiceClip = true;
  stopVoiceRecording();
  stopVoiceRecordingTracks();
  voiceMicrophoneEnabled = false;
  voiceRequestInProgress = false;
  document.getElementById("voicePushToTalkButton").disabled = true;
  document.getElementById("voiceEnableMicButton").disabled = false;
  document.getElementById("voiceEnableMicButton").textContent = "ENABLE MIC";
  document.getElementById("voicePushToTalkButton").textContent = "ENABLE MIC FIRST";
  document.getElementById("voicePushToTalkButton").classList.remove("recording");
  document.getElementById("voiceChatToggleButton").hidden = true;
  document.getElementById("voiceChatToggleButton").setAttribute("aria-expanded","false");
  document.getElementById("voiceChatPanel").hidden = true;
  document.getElementById("gameScreen").classList.remove("voice-panel-open");
  document.getElementById("voiceCaptions").replaceChildren();
  document.getElementById("classroomChatInput").value = "";
  document.getElementById("classroomChatSendButton").disabled = false;
  document.getElementById("voiceModerationAlertList").replaceChildren();
  for (const url of voiceAudioObjectUrls) URL.revokeObjectURL(url);
  voiceAudioObjectUrls = [];
}
function showOnlineQuestion(message) {
  onlineMode = true;
  const gameScreen = document.getElementById("gameScreen");
  gameScreen.classList.add("online-active");
  gameScreen.classList.toggle("has-host-controls", onlineIsHost);
  document.body.classList.add("classroom-match-active");
  const endButton = document.getElementById("endOnlineGameButton");
  endButton.hidden = !onlineIsHost;
  endButton.disabled = false;
  const voiceToggle = document.getElementById("voiceChatToggleButton");
  voiceToggle.hidden = false;
  voiceToggle.setAttribute("aria-expanded","false");
  document.getElementById("voiceChatPanel").hidden = true;
  document.getElementById("voiceModerationAlerts").hidden = !onlineIsHost;
  gameScreen.classList.remove("voice-panel-open");
  document.getElementById("voiceChatStatus").textContent = "Enable your microphone to speak.";
  document.getElementById("voiceEnableMicButton").hidden = false;
  document.getElementById("voicePushToTalkButton").disabled = !voiceMicrophoneEnabled;
  document.getElementById("voicePushToTalkButton").textContent = voiceMicrophoneEnabled ? "HOLD TO TALK" : "ENABLE MIC FIRST";
  onlineCurrentQuestion = message.question;
  startOnlineCountdown(message.questionEndsAt);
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
    [...answers.querySelectorAll("button")].forEach(item => item.disabled = true);
    document.getElementById("feedback").textContent = "Answer locked in. Waiting for your friend…";
  }
  showScreen("game");
}
function startOnlineCountdown(endsAt) {
  if (onlineCountdownInterval) clearInterval(onlineCountdownInterval);
  const timer = document.getElementById("onlineQuestionTimer");
  const update = () => {
    const remaining = Math.max(0, Math.ceil((Number(endsAt) - Date.now()) / 1000));
    timer.textContent = remaining + "s";
    timer.setAttribute("aria-label", remaining + " seconds remaining");
    timer.classList.toggle("timer-low", remaining <= 5);
    if (remaining <= 0 && onlineCountdownInterval) {
      clearInterval(onlineCountdownInterval);
      onlineCountdownInterval = null;
    }
  };
  update();
  onlineCountdownInterval = setInterval(update, 200);
}
function stopOnlineCountdown() {
  if (onlineCountdownInterval) clearInterval(onlineCountdownInterval);
  onlineCountdownInterval = null;
}
function revealOnlineAnswers(message) {
  stopOnlineCountdown();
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
  showScreen("game");
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  if (onlineIsHost) onlineNextTimer = setTimeout(() => sendOnlineMessage({type:"next"}), 1800);
}
function finishOnlineGame(players) {
  onlineMode = false;
  const gameScreen = document.getElementById("gameScreen");
  gameScreen.classList.remove("online-active", "has-host-controls");
  document.body.classList.remove("classroom-match-active");
  document.getElementById("endOnlineGameButton").hidden = true;
  clearVoiceSession();
  document.getElementById("resultEyebrow").textContent = "GAME COMPLETE";
  document.getElementById("resultScore").hidden = false;
  document.getElementById("retryButton").hidden = false;
  document.getElementById("doneButton").textContent = "HOME →";
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  renderOnlineScores(players);
  const sorted = [...players].sort((a,b) => b.score - a.score);
  const winner = sorted[0];
  const tied = sorted.length > 1 && sorted[0].score === sorted[1].score;
  document.getElementById("resultTitle").textContent = tied ? "It's a tie!" : (winner ? (winner.id === onlinePlayerId ? "You won!" : winner.name + " wins!") : "Match complete");
  document.getElementById("resultScore").textContent = winner ? String(winner.score) + " pts" : "Finished";
  document.getElementById("resultDetail").textContent = sorted.map(player => player.name + ": " + player.score + " points").join(" · ");
  document.getElementById("retryButton").textContent = "LEAVE MATCH";
  document.getElementById("doneButton").textContent = "HOME →";
  showScreen("result");
}
function endOnlineGame(players) {
  onlineMode = false;
  const gameScreen = document.getElementById("gameScreen");
  gameScreen.classList.remove("online-active", "has-host-controls");
  document.body.classList.remove("classroom-match-active");
  stopOnlineCountdown();
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  onlineNextTimer = null;
  document.getElementById("endOnlineGameButton").hidden = true;
  clearVoiceSession();
  renderOnlineScores(players);
  document.getElementById("resultEyebrow").textContent = "CLASSROOM GAME ENDED";
  document.getElementById("resultTitle").textContent = onlineIsHost ? "You ended the game." : "The creator ended the game.";
  document.getElementById("resultScore").hidden = true;
  document.getElementById("resultDetail").textContent = "You do not need to close the game yourself.";
  document.getElementById("retryButton").hidden = true;
  document.getElementById("doneButton").textContent = "RETURN HOME →";
  showScreen("result");
}
function leaveOnlineRoom() {
  onlineMode = false;
  const gameScreen = document.getElementById("gameScreen");
  gameScreen.classList.remove("online-active", "has-host-controls");
  document.body.classList.remove("classroom-match-active");
  document.getElementById("endOnlineGameButton").hidden = true;
  clearVoiceSession();
  document.getElementById("resultEyebrow").textContent = "GAME COMPLETE";
  document.getElementById("resultScore").hidden = false;
  document.getElementById("retryButton").hidden = false;
  stopOnlineCountdown();
  if (onlineNextTimer) clearTimeout(onlineNextTimer);
  if (onlineSocket) { onlineSocket.close(); onlineSocket = null; }
  clearOnlineResume();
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
  buttons.forEach((button) => { button.disabled = true; });
  const item = activeQuestions[currentQuestion];
  let correctIndex = item.correct;
  let isCorrect = index === correctIndex;
  let awarded = isCorrect ? 25 : 0;
  if (serverGameId && accountToken) {
    try {
      const response = await fetch(getAiApiUrl("/api/game/answer"), {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, accountHeaders()),
        body: JSON.stringify({ gameId: serverGameId, questionIndex: currentQuestion, choiceIndex: index })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not check this answer.");
      correctIndex = result.correctChoice; isCorrect = result.isCorrect; awarded = result.coinsAwarded;
      if (signedInAccount) signedInAccount.coins = result.coins;
      updateHome();
    } catch (error) {
      document.getElementById("feedback").textContent = error.message + " Please try again.";
      buttons.forEach((button) => { button.disabled = false; });
      return;
    }
  } else if (!accountToken && isCorrect) {
    demoCoins += 25; updateHome();
  }
  if (isCorrect) {
    correctAnswers++; earnedCoins += awarded;
    selectedButton.classList.add("correct");
    document.getElementById("feedback").textContent = awarded ? "Correct! +25" : "Correct!";
  } else {
    selectedButton.classList.add("wrong");
    if (Number.isInteger(correctIndex)) buttons[correctIndex]?.classList.add("correct");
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
function finishGame() {
  if (serverGameId && accountToken) {
    fetch(getAiApiUrl("/api/game/finish"), {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, accountHeaders()),
      body: JSON.stringify({ gameId: serverGameId })
    }).then((response) => {
      if (response.ok) refreshSavedProgress();
    }).catch(() => {});
  }
  serverGameId = null;
  const percent = Math.round(correctAnswers / activeQuestions.length * 100);
  bestScore = Math.max(bestScore,percent);
  localStorage.setItem("bestScore",String(bestScore));
  document.getElementById("gameProgress").style.width = "100%";
  document.getElementById("resultScore").textContent = `${percent}%`;
  document.getElementById("resultDetail").textContent = `You got ${correctAnswers} out of ${activeQuestions.length} correct`;
  document.getElementById("resultTitle").textContent = percent === 100 ? "Perfect score!" : percent >= 60 ? "Nice work!" : "Keep learning!";
  updateHome();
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

document.getElementById("startOnlineGameButton").addEventListener("click", startOnlineMatch);
document.getElementById("voiceChatToggleButton").addEventListener("click", () => {
  const panel = document.getElementById("voiceChatPanel");
  const open = panel.hidden;
  panel.hidden = !open;
  document.getElementById("voiceChatToggleButton").setAttribute("aria-expanded",String(open));
  document.getElementById("gameScreen").classList.toggle("voice-panel-open",open);
});
document.getElementById("voiceChatCloseButton").addEventListener("click", () => {
  document.getElementById("voiceChatPanel").hidden = true;
  document.getElementById("voiceChatToggleButton").setAttribute("aria-expanded","false");
  document.getElementById("gameScreen").classList.remove("voice-panel-open");
});
document.getElementById("voiceEnableMicButton").addEventListener("click", enableVoiceMicrophone);
document.getElementById("classroomChatForm").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.getElementById("classroomChatInput");
  const text = input.value.trim();
  if (!text || text.length > 300) return;
  const button = document.getElementById("classroomChatSendButton");
  button.disabled = true;
  if (sendOnlineMessage({type:"chat-message",text})) {
    input.value = "";
    setVoiceStatus("Checking your message before sharing…");
  } else {
    button.disabled = false;
  }
});
const pushToTalkButton = document.getElementById("voicePushToTalkButton");
pushToTalkButton.addEventListener("pointerdown", event => {
  event.preventDefault();
  try { pushToTalkButton.setPointerCapture(event.pointerId); } catch {}
  startVoiceRecording();
});
for (const eventName of ["pointerup","pointercancel","lostpointercapture"]) {
  pushToTalkButton.addEventListener(eventName, stopVoiceRecording);
}
pushToTalkButton.addEventListener("keydown", event => {
  if ((event.code === "Space" || event.code === "Enter") && !event.repeat) {
    event.preventDefault();
    startVoiceRecording();
  }
});
pushToTalkButton.addEventListener("keyup", event => {
  if (event.code === "Space" || event.code === "Enter") {
    event.preventDefault();
    stopVoiceRecording();
  }
});
document.getElementById("voiceModerationAlertList").addEventListener("click", event => {
  const button = event.target.closest("[data-voice-action]");
  if (!button || !onlineIsHost) return;
  const action = button.dataset.voiceAction;
  const targetPlayerId = button.dataset.playerId;
  if (!targetPlayerId) return;
  button.disabled = true;
  if (!sendOnlineMessage({type:"moderation-action",action,targetPlayerId})) button.disabled = false;
});
document.getElementById("endOnlineGameButton").addEventListener("click", () => {
  if (!onlineIsHost || !onlineMode) return;
  if (!window.confirm("End this classroom game for everyone?")) return;
  const button = document.getElementById("endOnlineGameButton");
  button.disabled = true;
  if (!sendOnlineMessage({type:"end"})) button.disabled = false;
});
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
    headers: Object.assign({ "Content-Type": "application/json" }, accountHeaders()),
    body: JSON.stringify(payload)
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The AI backend returned an unreadable response.");
  }
  if (!response.ok) {
    const error = new Error(result.error || `AI request failed (${response.status}).`);
    error.response = result;
    throw error;
  }
  return result;
}
function setFormBusy(form, button, status, busy, message) {
  button.disabled = busy;
  status.textContent = message;
  form.setAttribute("aria-busy", String(busy));
}
function showKnowledgeLibraryNotice(message) {
  const dialog = document.getElementById("knowledgeLibraryNoticeDialog");
  const messageNode = document.getElementById("knowledgeLibraryNoticeMessage");
  if (!dialog || !messageNode) return;
  messageNode.textContent = message;
  if (typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
  else document.getElementById("quizStatus").textContent = message;
}
document.getElementById("knowledgeLibraryNoticeClose")?.addEventListener("click", () => {
  document.getElementById("knowledgeLibraryNoticeDialog")?.close();
});
function renderGeneratedQuestions(items) {
  const list = document.getElementById("generatedQuestions");
  list.replaceChildren();
  items.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "generated-question";
    const question = document.createElement("strong");
    question.textContent = `${index + 1}. ${item.question}`;
    const answer = document.createElement("p");
    answer.textContent = Number.isInteger(item.correct) ? `Correct answer: ${item.answers[item.correct]}` : "Four answer choices ready."; 
    card.append(question, answer);
    list.appendChild(card);
  });
}
document.getElementById("retryAccountButton")?.addEventListener("click", () => refreshAccount());
document.getElementById("guestButton").addEventListener("click", () => {
  isGuest = true; accountToken = ""; signedInAccount = null;
  localStorage.removeItem("blockRushSession"); updateHome(); showScreen("home");
});
document.getElementById("quizForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (activeVoiceInput) {
    document.getElementById("quizStatus").textContent = "Finishing voice input...";
    await stopActiveVoiceInput();
  }
  const button = document.getElementById("generateQuizButton");
  const status = document.getElementById("quizStatus");
  const count = Number(document.getElementById("quizQuestionCount").value);
  setFormBusy(form, button, status, true, "Creating your questions...");
  try {
    const result = await requestAiResult("/api/quiz", {
      topic: document.getElementById("quizTopic").value.trim(),
      gradeBand: document.getElementById("quizGradeBand").value,
      difficulty: document.getElementById("quizDifficulty").value,
      count
    });
    if (!Array.isArray(result.questions) || result.questions.length !== count) {
      throw new Error("The AI backend did not return the requested number of questions.");
    }
    generatedQuestions = result.questions.map((item) => {
      if (!item || typeof item.question !== "string" || !Array.isArray(item.answers) || item.answers.length !== 4) throw new Error("The AI backend returned an invalid question.");
      if (Number.isInteger(item.correct)) return validateQuestion(item);
      return { question: item.question.trim(), answers: item.answers.map((answer) => String(answer).trim()) };
    });
    serverGameId = result.gameId || null;
    document.getElementById("quizResultSummary").textContent =
      `${generatedQuestions.length} questions, ready to play.`;
    const sourceNotice = document.getElementById("quizSourceNotice");
    sourceNotice.hidden = result.source !== "knowledge_library";
    sourceNotice.textContent = result.source === "knowledge_library"
      ? (result.notice || "This quiz uses approved Knowledge Library questions because AI generation was unavailable.")
      : "";
    renderGeneratedQuestions(generatedQuestions);
    status.textContent = "";
    showScreen("quizResult");
  } catch (error) {
    setFormBusy(form, button, status, false, error.message);
    if (error.response?.knowledgeLibrary === true) showKnowledgeLibraryNotice(error.message);
    return;
  }
  setFormBusy(form, button, status, false, "");
});
document.getElementById("editQuizButton").addEventListener("click",() => showScreen("quizSetup"));
document.getElementById("playGeneratedQuizButton").addEventListener("click",() => {
  // Signed-in AI quizzes are already shuffled and stored by the server.
  // Guest quizzes are shuffled here while preserving the correct answer index.
  activeQuestions = generatedQuestions.map((item) => ({ ...item, answers: [...item.answers] }));
  if (!serverGameId) activeQuestions = activeQuestions.map(shuffleQuestionAnswers);
  localServerGameId = null;
  questionLengthSelect.value = String(activeQuestions.length);
  localStorage.setItem("quizQuestionCount", questionLengthSelect.value);
  previousGameQuestions = new Set(activeQuestions);
  localMultiplayerMode = false;
  onlineMode = false;
  document.getElementById("multiplayerScores").replaceChildren();
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("retryButton").textContent = "PLAY AGAIN";
  currentQuestion = 0;
  correctAnswers = 0;
  earnedCoins = 0;
  gameCoinsElement.textContent = "0";
  showScreen("game");
  renderQuestion();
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
refreshAccount();
resumeOnlineRoomIfAny();
