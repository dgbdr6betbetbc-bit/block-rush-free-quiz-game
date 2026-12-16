/* ==================================================================
   Block Rush — player data client
   ------------------------------------------------------------------
   This file is NEW. It does not replace anything in script.js.

   It handles:
     - creating a player and storing the sign-in token
     - uploading existing localStorage progress exactly once
     - recovering a player on a new device with a recovery code
     - asking the server to score each quiz answer
     - the PLAYER PROFILE card in index.html

   script.js calls into window.BlockRushPlayer. If this file is missing,
   or the player is not signed in, every call returns null and script.js
   falls back to its old local behaviour. The game never breaks because
   the account system is unavailable.

   SIGN-IN RULE (important):
   A saved token is cleared ONLY when the server answers 401, which is
   the one status that means "this token is not valid". A dropped
   connection, a timeout, a 5xx or a 403 never signs the player out,
   because none of those say anything about the token.
   ================================================================== */

(function () {
  "use strict";

  /* ---------------- storage that cannot throw ---------------- */

  var memory = {};

  function readStore(key) {
    try {
      var value = window.localStorage.getItem(key);
      return value === null ? (key in memory ? memory[key] : null) : value;
    } catch (e) {
      return key in memory ? memory[key] : null;
    }
  }

  function writeStore(key, value) {
    memory[key] = value;
    try {
      window.localStorage.setItem(key, value);
    } catch (e) {
      /* Private mode or a full quota: keep the value in memory only. */
    }
  }

  function removeStore(key) {
    delete memory[key];
    try {
      window.localStorage.removeItem(key);
    } catch (e) {}
  }

  /* ---------------- configuration ---------------- */

  // index.html has exactly one ai-api-url tag. Taking the first NON-EMPTY
  // one means an empty tag can never break the connection.
  var API_BASE = (function () {
    var metas = document.querySelectorAll('meta[name="ai-api-url"]');
    for (var i = 0; i < metas.length; i++) {
      var value = (metas[i].content || "").trim();
      if (value) return value.replace(/\/+$/, "");
    }
    return "";
  })();

  var KEYS = {
    id: "br_player_id",
    token: "br_token",
    imported: "br_imported",
    profile: "br_profile"
  };

  // Must match RECOVERY_LENGTH in worker.js.
  var RECOVERY_LENGTH = 12;
  var RECOVERY_HINT = "Recovery codes are 12 letters and numbers, like ABCD-EFGH-JKLM.";

  var state = {
    playerId: readStore(KEYS.id) || null,
    token: readStore(KEYS.token) || null,
    profile: null,
    sessionId: null,
    lastError: null
  };

  try {
    state.profile = JSON.parse(readStore(KEYS.profile) || "null");
  } catch (e) {
    state.profile = null;
  }

  function remember(profile) {
    state.profile = profile || null;
    if (profile) {
      writeStore(KEYS.profile, JSON.stringify(profile));
    } else {
      removeStore(KEYS.profile);
    }
  }

  function signedIn() {
    return !!(state.playerId && state.token);
  }

  /* Forgets the saved sign-in. Called on a real 401, or by the player
     pressing SIGN OUT. Never called for a network failure. */
  function signOut() {
    state.playerId = null;
    state.token = null;
    state.sessionId = null;
    state.lastError = null;
    removeStore(KEYS.id);
    removeStore(KEYS.token);
    removeStore(KEYS.profile);
    state.profile = null;
  }

  /* ---------------- recovery code helpers ---------------- */

  function normalizeRecoveryCode(raw) {
    return String(raw == null ? "" : raw).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function formatRecoveryCode(raw) {
    var code = normalizeRecoveryCode(raw);
    var out = "";
    for (var i = 0; i < code.length; i++) {
      if (i > 0 && i % 4 === 0) out += "-";
      out += code.charAt(i);
    }
    return out;
  }

  /* ---------------- transport ---------------- */

  /* Returns the parsed JSON body on success, or an object with an
     \`error\` string. \`network: true\` means the request never reached the
     server, so nothing about the token can be concluded from it. */
  async function call(path, body, needsAuth) {
    if (!API_BASE) {
      return { error: "The game server address is missing from the page.", network: false };
    }
    if (needsAuth && !signedIn()) {
      return { error: "Please sign in again.", network: false, authError: true };
    }

    var headers = { "Content-Type": "application/json" };
    if (needsAuth) headers.Authorization = "Bearer " + state.token;

    var response;
    try {
      response = await fetch(API_BASE + path, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(body || {})
      });
    } catch (e) {
      // Offline, DNS failure, blocked request. The token is untouched.
      state.lastError = "network";
      return { error: "You appear to be offline. Your progress is safe and will sync later.", network: true };
    }

    var data = null;
    try {
      data = await response.json();
    } catch (e) {
      data = null;
    }

    // 401 is the ONLY status that means the token is no longer valid.
    if (response.status === 401) {
      signOut();
      state.lastError = "auth";
      return {
        error: (data && data.error) || "Your saved sign-in is no longer valid.",
        status: 401,
        authError: true,
        network: false
      };
    }

    if (!response.ok) {
      return {
        error: (data && data.error) || "Request failed. Please try again.",
        status: response.status,
        network: false
      };
    }

    state.lastError = null;
    return data || {};
  }

  /* ---------------- account ---------------- */

  async function signUp(displayName) {
    var name = String(displayName == null ? "" : displayName).replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 18) {
      return { error: "Choose a display name between 2 and 18 characters." };
    }

    var result = await call("/api/player/register", { displayName: name }, false);
    if (!result || result.error) {
      return result || { error: "Could not create your player." };
    }
    if (!result.playerId || !result.token || !result.recoveryCode) {
      return { error: "The server did not return a complete account. Please try again." };
    }

    state.playerId = result.playerId;
    state.token = result.token;
    writeStore(KEYS.id, result.playerId);
    writeStore(KEYS.token, result.token);
    remember(result.profile);

    // The recovery code is returned exactly once. It is never logged.
    return { recoveryCode: result.recoveryCode, profile: result.profile };
  }

  async function recover(recoveryCode) {
    var code = normalizeRecoveryCode(recoveryCode);

    // Checked here as well as on the server, so the player gets an
    // instant answer that matches the real code format.
    if (code.length !== RECOVERY_LENGTH) {
      return { error: RECOVERY_HINT };
    }

    var result = await call("/api/player/recover", { recoveryCode: code }, false);
    if (!result || result.error) {
      return result || { error: "That recovery code did not work." };
    }
    if (!result.playerId || !result.token || !result.recoveryCode) {
      return { error: "The server did not return a complete account recovery. Please try again." };
    }

    state.playerId = result.playerId;
    state.token = result.token;
    writeStore(KEYS.id, result.playerId);
    writeStore(KEYS.token, result.token);
    remember(result.profile);
    return { profile: result.profile, recoveryCode: result.recoveryCode };
  }

  async function refresh() {
    if (!signedIn()) return null;
    var result = await call("/api/player/me", {}, true);
    if (!result || result.error) return null;
    remember(result.profile);
    return result.profile;
  }

  async function rename(displayName) {
    var name = String(displayName == null ? "" : displayName).replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 18) {
      return { error: "Choose a display name between 2 and 18 characters." };
    }
    var result = await call("/api/player/name", { displayName: name }, true);
    if (!result || result.error) return result || null;
    remember(result.profile);
    return result.profile;
  }

  /* ---------------- one-time progress import ---------------- */

  async function importLocalProgress() {
    if (!signedIn()) return null;
    var importedKey = KEYS.imported + ":" + state.playerId;
    if (readStore(importedKey) === "1") return null;

    var coins = Number(readStore("demoCoins"));
    var dailyAnswers = Number(readStore("dailyAnswers"));
    var bestScore = Number(readStore("bestScore"));

    var result = await call("/api/player/import", {
      coins: Number.isFinite(coins) ? coins : 0,
      dailyAnswers: Number.isFinite(dailyAnswers) ? dailyAnswers : 0,
      bestScore: Number.isFinite(bestScore) ? bestScore : 0
    }, true);

    // A network failure is NOT marked done, so the import is retried on
    // the next visit instead of being silently skipped.
    if (!result || result.error) return null;

    // Marked done once the server has answered. The server also refuses a
    // second import for the same player, so this cannot double-count.
    writeStore(importedKey, "1");
    if (result.profile) remember(result.profile);
    return result;
  }

  /* ---------------- server-scored quiz ---------------- */

  async function startQuiz(options) {
    if (!signedIn()) return null;
    var settings = options || {};
    var result = await call("/api/quiz/session", {
      topic: settings.topic,
      difficulty: settings.difficulty,
      count: settings.count
    }, true);
    if (!result || result.error) return result || null;
    state.sessionId = result.sessionId;
    return result;
  }

  async function submitAnswer(questionIndex, choice) {
    if (!signedIn() || !state.sessionId) return null;
    var result = await call("/api/quiz/answer", {
      sessionId: state.sessionId,
      questionIndex: questionIndex,
      choice: choice
    }, true);
    if (!result || result.error) return null;
    return result;
  }

  async function completeQuiz() {
    if (!signedIn() || !state.sessionId) return null;
    var sessionId = state.sessionId;
    var result = await call("/api/quiz/complete", { sessionId: sessionId }, true);
    // Keep the session ID after network/server errors so completion can be retried.
    if (!result || result.error) return null;
    if (state.sessionId === sessionId) state.sessionId = null;
    if (result.profile) remember(result.profile);
    return result;
  }

  function cancelQuiz() {
    state.sessionId = null;
  }

  /* The single bridge script.js calls when a solo game ends.
     - If a server-scored session is open, finish it: the Worker already
       knows the score and awards the coins itself.
     - Otherwise upload the local progress once. The Worker keeps the higher
       of the two values, so this can never lower anything.
     Returns the saved profile, or null when the player is signed out. */
  async function syncProgress(progress) {
    if (!signedIn()) return null;

    if (state.sessionId) {
      var done = await completeQuiz();
      if (done && done.profile) {
        paint(done.profile);
        return done.profile;
      }
      return null;
    }

    var imported = await importLocalProgress();
    if (imported && imported.profile) {
      paint(imported.profile);
      return imported.profile;
    }
    return null;
  }

  /* ---------------- multiplayer helpers ---------------- */

  function onlinePlayerId() {
    return state.playerId;
  }

  function token() {
    return state.token;
  }

  /* ---------------- PLAYER PROFILE card ---------------- */

  function paint(profile) {
    if (!profile) return;

    writeStore("demoCoins", String(profile.coins));
    writeStore("bestScore", String(profile.bestScore));
    writeStore("dailyAnswers", String(profile.dailyAnswers));

    var coinsEl = document.getElementById("coins");
    if (coinsEl) coinsEl.textContent = Number(profile.coins || 0).toLocaleString();

    var bestEl = document.getElementById("bestStat");
    if (bestEl) bestEl.textContent = Number(profile.bestScore || 0) + "%";

    var streakEl = document.getElementById("streakStat");
    if (streakEl) streakEl.textContent = String(profile.streakDays || 0);

    var progressEl = document.getElementById("progressValue");
    if (progressEl) progressEl.textContent = Math.min(Number(profile.dailyAnswers || 0), 10) + "/10";

    // script.js already listens for this event: it re-reads the three
    // localStorage values above into its own variables and repaints the home
    // screen, so the page and the account can never drift apart.
    try {
      window.dispatchEvent(new CustomEvent("blockrush:progress-restored", { detail: profile }));
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent("blockrush:profile", { detail: profile }));
    } catch (e) {}
  }

  function setStatus(text) {
    var el = document.getElementById("playerStatus");
    if (el) el.textContent = text;
  }

  function wireProfileCard() {
    var nameInput = document.getElementById("playerNameInput");
    var signUpBtn = document.getElementById("playerRegisterButton");
    var codeBox = document.getElementById("playerRecoveryNotice");
    var codeValue = document.getElementById("playerRecoveryCode");
    var recoverInput = document.getElementById("playerRecoveryInput");
    var recoverBtn = document.getElementById("playerRecoverButton");
    var signOutBtn = document.getElementById("playerSignOutButton");
    var recoverBox = document.getElementById("playerRecoverBox");
    var dismissBtn = document.getElementById("playerRecoveryDismiss");

    if (!signUpBtn && !recoverBtn) return;

    if (recoverInput) {
      // Show the code the way it is written down: ABCD-EFGH-JKLM.
      recoverInput.addEventListener("input", function () {
        var caretAtEnd = recoverInput.selectionStart === recoverInput.value.length;
        var formatted = formatRecoveryCode(recoverInput.value).slice(0, 14);
        recoverInput.value = formatted;
        if (caretAtEnd) {
          try { recoverInput.setSelectionRange(formatted.length, formatted.length); } catch (e) {}
        }
      });
    }

    if (dismissBtn) {
      dismissBtn.addEventListener("click", function () {
        if (codeBox) codeBox.hidden = true;
      });
    }

    if (signUpBtn) {
      signUpBtn.addEventListener("click", async function () {
        var name = nameInput ? nameInput.value : "";
        signUpBtn.disabled = true;
        setStatus("Saving your progress…");

        var res = await signUp(name);
        signUpBtn.disabled = false;

        if (!res || res.error) {
          setStatus((res && res.error) || "Could not save progress.");
          return;
        }

        if (codeValue) codeValue.textContent = res.recoveryCode;
        if (codeBox) codeBox.hidden = false;
        signUpBtn.hidden = true;
        if (recoverBox) recoverBox.hidden = true;
        if (signOutBtn) signOutBtn.hidden = false;
        if (nameInput) nameInput.value = "";
        paint(res.profile);

        var imported = await importLocalProgress();
        if (imported && imported.profile) paint(imported.profile);

        setStatus("Progress saved. Write down your recovery code — it is the only way back in on another device.");
      });
    }

    if (recoverBtn) {
      recoverBtn.addEventListener("click", async function () {
        var code = recoverInput ? recoverInput.value : "";
        if (!normalizeRecoveryCode(code)) {
          setStatus(RECOVERY_HINT);
          return;
        }
        recoverBtn.disabled = true;
        setStatus("Restoring your progress…");

        var res = await recover(code);
        recoverBtn.disabled = false;

        if (!res || res.error) {
          setStatus((res && res.error) || "That code did not work.");
          return;
        }

        if (recoverInput) recoverInput.value = "";
        if (codeValue) codeValue.textContent = res.recoveryCode;
        if (codeBox) codeBox.hidden = false;
        if (signUpBtn) signUpBtn.hidden = true;
        if (recoverBox) recoverBox.hidden = true;
        if (signOutBtn) signOutBtn.hidden = false;
        paint(res.profile);
        setStatus("Progress restored. Write down your new recovery code. Welcome back, " + (res.profile ? res.profile.displayName : "player") + ".");
      });
    }

    if (signOutBtn) {
      signOutBtn.addEventListener("click", function () {
        signOut();
        if (codeBox) codeBox.hidden = true;
        if (signUpBtn) signUpBtn.hidden = false;
        if (recoverBox) recoverBox.hidden = false;
        if (signOutBtn) signOutBtn.hidden = true;
        setStatus("Signed out on this device. Your progress is still saved to your account.");
      });
    }

    if (!signedIn()) {
      if (signOutBtn) signOutBtn.hidden = true;
      setStatus("Progress is saved in this browser only. Save it to keep it safe.");
      return;
    }

    if (signUpBtn) signUpBtn.hidden = true;
    if (recoverBox) recoverBox.hidden = true;
    if (signOutBtn) signOutBtn.hidden = false;
    setStatus("Checking your saved sign-in…");
    refresh().then(function (profile) {
      if (!profile) {
        // refresh() returns null for both "signed out" and "offline".
        // Only report a sign-out when the token was actually rejected.
        if (state.lastError === "auth") {
          setStatus("Your saved sign-in expired. Enter your recovery code to restore your progress.");
        } else {
          setStatus("You are signed in, but the server could not be reached. Your progress is safe.");
        }
        return null;
      }
      paint(profile);
      setStatus("Signed in as " + profile.displayName + ". Progress is saved to your account.");
      return importLocalProgress();
    }).then(function (imported) {
      if (imported && imported.profile) paint(imported.profile);
    });
  }

  window.BlockRushPlayer = {
    apiBase: API_BASE,
    signedIn: signedIn,
    signUp: signUp,
    recover: recover,
    refresh: refresh,
    rename: rename,
    signOut: signOut,
    importLocalProgress: importLocalProgress,
    startQuiz: startQuiz,
    submitAnswer: submitAnswer,
    completeQuiz: completeQuiz,
    cancelQuiz: cancelQuiz,
    syncProgress: syncProgress,
    onlinePlayerId: onlinePlayerId,
    token: token,
    normalizeRecoveryCode: normalizeRecoveryCode,
    formatRecoveryCode: formatRecoveryCode,
    profile: function () { return state.profile; }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wireProfileCard);
  } else {
    wireProfileCard();
  }
})();