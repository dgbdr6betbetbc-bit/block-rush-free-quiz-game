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
let localMultiplayerMode = false;
let currentLocalPlayer = 0;
let currentLocalTurn = 0;
const localPlayerNames = ["Player 1", "Player 2", "Player 3", "Player 4"];
let localPlayerScores = [0, 0, 0, 0];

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
function startLocalMultiplayer() {
  localMultiplayerMode = true;
  currentQuestion = 0;
  currentLocalPlayer = 0;
  currentLocalTurn = 0;
  localPlayerScores = [0, 0, 0, 0];
  document.getElementById("retryButton").textContent = "PLAY 4 PLAYER AGAIN";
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
  const item = questions[currentQuestion];
  document.getElementById("turnIndicator").textContent =
    `${localPlayerNames[currentLocalPlayer]}'s turn`;
  document.getElementById("questionCount").textContent =
    `ROUND ${currentQuestion + 1} OF ${questions.length}`;
  document.getElementById("questionText").textContent = item.question;
  document.getElementById("gameProgress").style.width =
    `${(currentLocalTurn / (questions.length * localPlayerNames.length)) * 100}%`;
  document.getElementById("gameCoins").textContent =
    `${localPlayerScores[currentLocalPlayer]}/${questions.length}`;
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
  const item = questions[currentQuestion];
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
    `${localPlayerScores[currentLocalPlayer]}/${questions.length}`;
  renderLocalScores();

  setTimeout(() => {
    currentLocalTurn++;
    currentLocalPlayer = currentLocalTurn % localPlayerNames.length;
    if (currentLocalTurn % localPlayerNames.length === 0) currentQuestion++;
    if (currentLocalTurn < questions.length * localPlayerNames.length) {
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
    winners.length === 1 ? `${highestScore}/${questions.length}` : `${highestScore} each`;
  document.getElementById("resultDetail").textContent =
    localPlayerNames.map((name,index) =>
      `${name}: ${localPlayerScores[index]}`
    ).join(" • ");
  showScreen("result");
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
const multiplayerStatus = document.getElementById("multiplayerStatus");
const createRoomButton = document.getElementById("createRoomButton");
const joinRoomButton = document.getElementById("joinRoomButton");
const playerNameInput = document.getElementById("playerName");
const googleSignInButton = document.getElementById("googleSignInButton");
const accountStatus = document.getElementById("accountStatus");
const roomCodeInput = document.getElementById("roomCodeInput");
const savedPlayerName = localStorage.getItem("blockRushPlayerName");
if (savedPlayerName) {
  playerNameInput.value = savedPlayerName.slice(0, 18);
}
const firebaseConfig = window.firebaseConfig;
const firebaseConfigured = Boolean(
  window.firebase &&
  firebaseConfig &&
  ["apiKey", "authDomain", "databaseURL", "projectId", "appId"].every((key) =>
    typeof firebaseConfig[key] === "string" &&
    firebaseConfig[key].length > 0 &&
    !firebaseConfig[key].startsWith("YOUR_")
  )
);
let firebaseAuth = null;
let firebaseDatabase = null;
let multiplayerRoomRef = null;
let multiplayerRoomListener = null;
let multiplayerRoomCode = "";
let multiplayerPlayerId = "";
let multiplayerPlayerRole = "";
let currentRoom = null;

if (firebaseConfigured) {
  try {
    const app = window.firebase.apps.length
      ? window.firebase.app()
      : window.firebase.initializeApp(firebaseConfig);
    firebaseAuth = app.auth();
    firebaseDatabase = app.database();
  } catch (error) {
    console.error("Could not initialize Firebase:", error);
    setMultiplayerStatus("Online play could not start. Check the Firebase configuration.");
  }
} else {
  setMultiplayerStatus("Online play needs Firebase setup. Follow the setup steps in README.md.");
}
if (firebaseAuth) {
  firebaseAuth.onAuthStateChanged(updateAccountStatus, (error) => {
    console.error("Could not check the signed-in account:", error);
    accountStatus.textContent = "Could not check sign-in status.";
  });
  firebaseAuth.getRedirectResult().catch((error) => {
    console.error("Could not complete Google sign-in:", error);
    setMultiplayerStatus(getGoogleSignInErrorMessage(error));
  });
} else {
  googleSignInButton.disabled = true;
}

function setMultiplayerStatus(message) {
  multiplayerStatus.textContent = message;
}
function setMultiplayerBusy(busy) {
  createRoomButton.disabled = busy;
  joinRoomButton.disabled = busy;
}
function updateAccountStatus(user) {
  const isGoogleUser = Boolean(user?.providerData.some((provider) => provider.providerId === "google.com"));
  googleSignInButton.textContent = isGoogleUser ? "SIGN OUT" : "SIGN IN WITH GOOGLE";
  accountStatus.textContent = isGoogleUser
    ? "Signed in with Google"
    : "Playing as guest";
  if (user?.displayName && !playerNameInput.value.trim()) {
    playerNameInput.value = user.displayName.slice(0, 18);
  }
}
function getGoogleSignInErrorMessage(error) {
  if (error.code === "auth/popup-closed-by-user") {
    return "Google sign-in was cancelled. You can try again.";
  }
  if (error.code === "auth/popup-blocked" ||
      error.code === "auth/operation-not-supported-in-this-environment") {
    return "Your browser blocked the sign-in popup. Allow popups for this site and try again.";
  }
  if (error.code === "auth/unauthorized-domain") {
    return "This site is not authorized for Firebase sign-in. Add dgbdr6betbetbc-bit.github.io under Firebase Authentication → Settings → Authorized domains.";
  }
  if (error.code === "auth/operation-not-allowed") {
    return "Google sign-in is not enabled yet. Enable Google under Firebase Authentication → Sign-in method.";
  }
  return error.message || "Google sign-in failed. Check Firebase Authentication settings and try again.";
}
function shouldUseGoogleRedirect() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
async function toggleGoogleSignIn() {
  if (!firebaseAuth) {
    throw new Error("Google sign-in is unavailable until Firebase is configured.");
  }
  const currentUser = firebaseAuth.currentUser;
  const isGoogleUser = Boolean(currentUser?.providerData.some((provider) => provider.providerId === "google.com"));
  if (isGoogleUser) {
    await firebaseAuth.signOut();
    return;
  }
  const provider = new window.firebase.auth.GoogleAuthProvider();
  if (shouldUseGoogleRedirect()) {
    if (currentUser?.isAnonymous) {
      await currentUser.linkWithRedirect(provider);
    } else {
      await firebaseAuth.signInWithRedirect(provider);
    }
    return;
  }
  if (currentUser?.isAnonymous) {
    try {
      await currentUser.linkWithPopup(provider);
    } catch (error) {
      if (error.code === "auth/credential-already-in-use") {
        const credential = window.firebase.auth.GoogleAuthProvider.credentialFromError(error);
        if (!credential) throw error;
        await firebaseAuth.signInWithCredential(credential);
        return;
      }
      if (error.code !== "auth/popup-blocked" &&
          error.code !== "auth/operation-not-supported-in-this-environment") {
        throw error;
      }
      await currentUser.linkWithRedirect(provider);
    }
  } else {
    try {
      await firebaseAuth.signInWithPopup(provider);
    } catch (error) {
      if (error.code !== "auth/popup-blocked" &&
          error.code !== "auth/operation-not-supported-in-this-environment") {
        throw error;
      }
      await firebaseAuth.signInWithRedirect(provider);
    }
  }
}
function getPlayerName() {
  const name = playerNameInput.value.trim().slice(0, 18);
  if (!name) {
    throw new Error("Enter your username before creating or joining a room.");
  }
  localStorage.setItem("blockRushPlayerName", name);
  return name;
}
async function getFirebaseUser() {
  if (!firebaseAuth || !firebaseDatabase) {
    throw new Error("Online play is not configured yet. Follow the Firebase setup in README.md.");
  }
  if (firebaseAuth.currentUser) return firebaseAuth.currentUser;
  const result = await firebaseAuth.signInAnonymously();
  return result.user;
}
function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const values = new Uint32Array(6);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join("");
}
function watchRoom() {
  multiplayerRoomListener = (snapshot) => {
    if (!snapshot.exists()) {
      multiplayerRoomRef.off("value", multiplayerRoomListener);
      multiplayerRoomRef = null;
      multiplayerRoomListener = null;
      currentRoom = null;
      multiplayerRoomCode = "";
      multiplayerPlayerId = "";
      multiplayerPlayerRole = "";
      showScreen("home");
      setMultiplayerStatus("The room was closed by its host.");
      return;
    }
    currentRoom = snapshot.val();
    renderMultiplayerRoom();
  };
  multiplayerRoomRef.on("value", multiplayerRoomListener, (error) => {
    console.error("Could not listen to the online room:", error);
    setMultiplayerStatus("Could not connect to that room. Check the Firebase database rules.");
  });
}
async function createRoom() {
  setMultiplayerBusy(true);
  setMultiplayerStatus("Creating a room…");
  try {
    const playerName = getPlayerName();
    const user = await getFirebaseUser();
    if (user.displayName !== playerName) {
      await user.updateProfile({ displayName: playerName });
      updateAccountStatus(user);
    }
    const roomData = {
      hostId: user.uid,
      guestId: null,
      hostName: playerName,
      guestName: null,
      status: "waiting",
      questions: questions.map((item) => ({
        question: item.question,
        answers: [...item.answers],
        correct: item.correct
      })),
      questionIndex: 0,
      turn: "host",
      scores: { host: 0, guest: 0 },
      lastAnswer: null
    };
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = makeRoomCode();
      const roomRef = firebaseDatabase.ref(`rooms/${code}`);
      const result = await roomRef.transaction(
        (existingRoom) => existingRoom === null ? roomData : undefined,
        undefined,
        false
      );
      if (result.committed) {
        multiplayerRoomRef = roomRef;
        multiplayerRoomCode = code;
        multiplayerPlayerId = user.uid;
        multiplayerPlayerRole = "host";
        setMultiplayerStatus(`Room ${code} created. Share the code with your friend.`);
        watchRoom();
        return;
      }
    }
    throw new Error("Could not find an unused room code. Please try again.");
  } finally {
    setMultiplayerBusy(false);
  }
}
async function joinRoom() {
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    setMultiplayerStatus("Enter the six-character room code from your friend.");
    return;
  }
  const playerName = getPlayerName();
  setMultiplayerBusy(true);
  setMultiplayerStatus("Joining room…");
  try {
    const user = await getFirebaseUser();
    if (user.displayName !== playerName) {
      await user.updateProfile({ displayName: playerName });
      updateAccountStatus(user);
    }
    const roomRef = firebaseDatabase.ref(`rooms/${code}`);
    const result = await roomRef.transaction((room) => {
      if (!room || room.status !== "waiting" || room.hostId === user.uid ||
          (room.guestId && room.guestId !== user.uid)) {
        return;
      }
      return {
        ...room,
        guestId: user.uid,
        guestName: playerName,
        status: "playing"
      };
    }, undefined, false);
    if (!result.committed) {
      throw new Error("Room not found, already full, or the host is on this same device.");
    }
    multiplayerRoomRef = roomRef;
    multiplayerRoomCode = code;
    multiplayerPlayerId = user.uid;
    multiplayerPlayerRole = "guest";
    setMultiplayerStatus(`Joined room ${code}.`);
    watchRoom();
  } finally {
    setMultiplayerBusy(false);
  }
}
function renderMultiplayerRoom() {
  if (!currentRoom) return;
  showScreen("game");
  const answersElement = document.getElementById("answers");
  const progressElement = document.getElementById("gameProgress");
  const questionCountElement = document.getElementById("questionCount");
  const questionTextElement = document.getElementById("questionText");
  const feedbackElement = document.getElementById("feedback");
  const gameScoreElement = document.getElementById("gameCoins");

  if (currentRoom.status === "waiting") {
    questionCountElement.textContent = `ROOM CODE: ${multiplayerRoomCode}`;
    questionTextElement.textContent = "Waiting for your friend to join";
    answersElement.replaceChildren();
    progressElement.style.width = "0%";
    gameScoreElement.textContent = "0 - 0";
    feedbackElement.textContent = `Share room code ${multiplayerRoomCode} with your friend.`;
    return;
  }

  if (currentRoom.status === "finished") {
    renderMultiplayerResults();
    return;
  }

  const index = currentRoom.questionIndex;
  const item = currentRoom.questions[index];
  if (!item) return;
  const isMyTurn = currentRoom.turn === multiplayerPlayerRole;
  const currentPlayerName = currentRoom.turn === "host"
    ? currentRoom.hostName
    : currentRoom.guestName;
  questionCountElement.textContent = `QUESTION ${index + 1} OF ${currentRoom.questions.length} · ROOM ${multiplayerRoomCode}`;
  questionTextElement.textContent = item.question;
  progressElement.style.width = `${(index / currentRoom.questions.length) * 100}%`;
  gameScoreElement.textContent = `${currentRoom.scores.host} - ${currentRoom.scores.guest}`;
  answersElement.replaceChildren();
  item.answers.forEach((answer, answerIndex) => {
    const button = document.createElement("button");
    button.className = "answer";
    button.textContent = answer;
    button.disabled = !isMyTurn;
    button.addEventListener("click", () => submitMultiplayerAnswer(answerIndex));
    answersElement.appendChild(button);
  });
  const lastAnswer = currentRoom.lastAnswer;
  const lastAnswerMessage = lastAnswer
    ? `${lastAnswer.player === "host" ? currentRoom.hostName : currentRoom.guestName} answered ${lastAnswer.correct ? "correctly" : "incorrectly"}. `
    : "";
  feedbackElement.textContent = lastAnswerMessage +
    (isMyTurn ? "Your turn—choose an answer." : `Waiting for ${currentPlayerName} to answer.`);
}
async function submitMultiplayerAnswer(answerIndex) {
  const roomRef = multiplayerRoomRef;
  const role = multiplayerPlayerRole;
  if (!roomRef || !currentRoom || currentRoom.turn !== role) return;
  try {
    await roomRef.transaction((room) => {
      if (!room || room.status !== "playing" || room.turn !== role) return;
      const question = room.questions[room.questionIndex];
      if (!question || answerIndex < 0 || answerIndex >= question.answers.length) return;
      const isCorrect = answerIndex === question.correct;
      const nextIndex = room.questionIndex + 1;
      const nextScores = { ...room.scores, [role]: room.scores[role] + Number(isCorrect) };
      return {
        ...room,
        questionIndex: nextIndex,
        turn: role === "host" ? "guest" : "host",
        scores: nextScores,
        lastAnswer: { player: role, correct: isCorrect },
        status: nextIndex >= room.questions.length ? "finished" : "playing"
      };
    }, undefined, false);
  } catch (error) {
    console.error("Could not submit the answer:", error);
    setMultiplayerStatus("Your answer could not be sent. Check your connection and try again.");
  }
}
function renderMultiplayerResults() {
  const hostScore = currentRoom.scores.host;
  const guestScore = currentRoom.scores.guest;
  const myScore = multiplayerPlayerRole === "host" ? hostScore : guestScore;
  const friendScore = multiplayerPlayerRole === "host" ? guestScore : hostScore;
  document.getElementById("gameProgress").style.width = "100%";
  document.getElementById("resultScore").textContent = `${hostScore} - ${guestScore}`;
  document.getElementById("resultTitle").textContent = myScore === friendScore
    ? "It's a tie!"
    : myScore > friendScore ? "You win!" : "Your friend wins!";
  document.getElementById("resultDetail").textContent =
    `You got ${myScore} correct. Your friend got ${friendScore} correct.`;
  const retryButton = document.getElementById("retryButton");
  retryButton.disabled = multiplayerPlayerRole !== "host";
  retryButton.textContent = multiplayerPlayerRole === "host" ? "PLAY AGAIN" : "WAIT FOR HOST";
  showScreen("result");
}
async function restartMultiplayerGame() {
  if (multiplayerPlayerRole !== "host" || !multiplayerRoomRef) {
    setMultiplayerStatus("Only the room host can start another round.");
    return;
  }
  try {
    await multiplayerRoomRef.transaction((room) => {
      if (!room || room.hostId !== multiplayerPlayerId || room.status !== "finished" || !room.guestId) {
        return;
      }
      return {
        ...room,
        status: "playing",
        questionIndex: 0,
        turn: "host",
        scores: { host: 0, guest: 0 },
        lastAnswer: null
      };
    }, undefined, false);
  } catch (error) {
    console.error("Could not restart the room:", error);
    setMultiplayerStatus("Could not start another round. Check your connection.");
  }
}
function leaveMultiplayerRoom() {
  localMultiplayerMode = false;
  document.getElementById("multiplayerScores").replaceChildren();
  document.getElementById("turnIndicator").textContent = "";
  document.getElementById("retryButton").textContent = "PLAY AGAIN";
  const roomRef = multiplayerRoomRef;
  const role = multiplayerPlayerRole;
  const playerId = multiplayerPlayerId;
  if (roomRef && multiplayerRoomListener) {
    roomRef.off("value", multiplayerRoomListener);
  }
  multiplayerRoomRef = null;
  multiplayerRoomListener = null;
  multiplayerRoomCode = "";
  multiplayerPlayerId = "";
  multiplayerPlayerRole = "";
  currentRoom = null;
  showScreen("home");
  if (!roomRef || !playerId) return;
  if (role === "host") {
    roomRef.remove().catch((error) => {
      console.error("Could not close the room:", error);
      setMultiplayerStatus("You left, but the room could not be closed.");
    });
    return;
  }
  roomRef.transaction((room) => {
    if (!room || room.guestId !== playerId) return;
    return {
      ...room,
      guestId: null,
      guestName: null,
      status: "waiting",
      questionIndex: 0,
      turn: "host",
      scores: { host: 0, guest: 0 },
      lastAnswer: null
    };
  }, (error) => {
    if (error) {
      console.error("Could not leave the room:", error);
      setMultiplayerStatus("You left, but the room could not be updated.");
    }
  });
}
document.getElementById("playButton").addEventListener("click",startGame);
document.getElementById("multiplayerButton").addEventListener("click",startLocalMultiplayer);
document.getElementById("retryButton").addEventListener("click",() => {
  if (multiplayerRoomRef) restartMultiplayerGame();
  else if (localMultiplayerMode) startLocalMultiplayer();
  else startGame();
});
document.getElementById("exitButton").addEventListener("click",leaveMultiplayerRoom);
document.getElementById("doneButton").addEventListener("click",leaveMultiplayerRoom);
document.getElementById("homeButton").addEventListener("click",leaveMultiplayerRoom);
googleSignInButton.addEventListener("click", async () => {
  googleSignInButton.disabled = true;
  try {
    await toggleGoogleSignIn();
  } catch (error) {
    console.error("Could not change Google sign-in state:", error);
    setMultiplayerStatus(error.code === "auth/credential-already-in-use"
      ? "That Google account is already linked to another game account. Try signing in again."
      : getGoogleSignInErrorMessage(error));
  } finally {
    googleSignInButton.disabled = false;
  }
});
createRoomButton.addEventListener("click", async () => {
  try {
    await createRoom();
  } catch (error) {
    console.error("Could not create an online room:", error);
    setMultiplayerStatus(error.message || "Could not create the room.");
  }
});
joinRoomButton.addEventListener("click", async () => {
  try {
    await joinRoom();
  } catch (error) {
    console.error("Could not join the online room:", error);
    setMultiplayerStatus(error.message || "Could not join the room.");
  }
});
roomCodeInput.addEventListener("input", () => {
  roomCodeInput.value = roomCodeInput.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 6);
});
const consoleApi = Object.freeze({
  help: () => console.info("Block Rush Console API: BlockRush.startGame(), BlockRush.startLocalMultiplayer(), BlockRush.showHome(), BlockRush.addQuestion(question), BlockRush.setQuestions(array), BlockRush.resetQuestions(), BlockRush.getQuestions(). Online rooms are available from the home screen."),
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
