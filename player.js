(() => {
  "use strict";
  const keys = { token: "blockRushPlayerToken", profile: "blockRushPlayerProfile" };
  let token = localStorage.getItem(keys.token) || "";
  let profile = null;
  try { profile = JSON.parse(localStorage.getItem(keys.profile) || "null"); } catch {}
  function baseUrl() {
    const meta = document.querySelector('meta[name="ai-api-url"]');
    if (!meta || !meta.content.trim()) throw new Error("The Cloudflare Worker URL is missing.");
    const url = new URL(meta.content.trim());
    if (url.protocol !== "https:") throw new Error("The account server must use HTTPS.");
    return url.origin;
  }
  async function request(path, body = {}) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(baseUrl() + path, { method: "POST", headers, body: JSON.stringify(body) });
    let data;
    try { data = await response.json(); } catch { throw new Error("The account server returned an unreadable response."); }
    if (!response.ok) throw new Error(data.error || "The account request failed.");
    return data;
  }
  function save(data) {
    profile = data.player;
    if (data.token) {
      token = data.token;
      localStorage.setItem(keys.token, token);
    }
    localStorage.setItem(keys.profile, JSON.stringify(profile));
    localStorage.setItem("demoCoins", String(profile.coins));
    localStorage.setItem("bestScore", String(profile.bestScore));
    localStorage.setItem("dailyAnswers", String(profile.dailyAnswers));
    window.dispatchEvent(new Event("blockrush:progress-restored"));
    render();
    return profile;
  }
  function render(message) {
    const status = document.getElementById("playerStatus");
    const input = document.getElementById("playerNameInput");
    const register = document.getElementById("playerRegisterButton");
    const recovery = document.getElementById("playerRecoverBox");
    if (!status) return;
    if (profile) {
      status.textContent = "Signed in as " + profile.name + " · " + Number(profile.coins).toLocaleString() + " saved coins";
      if (input) input.value = profile.name;
      if (register) register.textContent = "UPDATE NAME";
      if (recovery) recovery.hidden = true;
    } else {
      status.textContent = message || "Create an account to save your progress across devices.";
      if (register) register.textContent = "CREATE ACCOUNT";
      if (recovery) recovery.hidden = false;
    }
  }
  async function refresh() {
    if (!token) { render(); return null; }
    try { return save(await request("/api/player/me")); }
    catch (error) {
      token = "";
      localStorage.removeItem(keys.token);
      render(error.message);
      return null;
    }
  }
  async function registerOrRename() {
    const name = (document.getElementById("playerNameInput")?.value || "").trim();
    if (profile) return save(await request("/api/player/name", { name }));
    const localCoins = Number(localStorage.getItem("demoCoins") || 1250);
    const localBest = Number(localStorage.getItem("bestScore") || 0);
    const localDaily = Number(localStorage.getItem("dailyAnswers") || 0);
    const data = await request("/api/player/register", { name });
    save(data);
    if ([localCoins, localBest, localDaily].every(Number.isSafeInteger)) {
      await syncProgress({ coins: Math.max(0, localCoins), bestScore: Math.min(100, Math.max(0, localBest)), dailyAnswers: Math.min(10, Math.max(0, localDaily)) });
    }
    const code = document.getElementById("playerRecoveryCode");
    const notice = document.getElementById("playerRecoveryNotice");
    if (code) code.textContent = data.recoveryCode;
    if (notice) notice.hidden = false;
    return profile;
  }
  async function recover() {
    const recoveryCode = (document.getElementById("playerRecoveryInput")?.value || "").trim();
    const data = await request("/api/player/recover", { recoveryCode });\n    save(data);\n    const code = document.getElementById("playerRecoveryCode");\n    const notice = document.getElementById("playerRecoveryNotice");\n    if (code) code.textContent = data.recoveryCode;\n    if (notice) notice.hidden = false;\n    return profile;
  }
  async function syncProgress(values) {
    if (!token || !profile) return null;
    return save(await request("/api/player/progress", values));
  }
  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("playerRegisterButton")?.addEventListener("click", async () => {
      const button = document.getElementById("playerRegisterButton");
      button.disabled = true;
      try { await registerOrRename(); render("Your account is saved."); }
      catch (error) { render(error.message); }
      finally { button.disabled = false; }
    });
    document.getElementById("playerRecoverButton")?.addEventListener("click", async () => {
      try { await recover(); render("Your account has been recovered."); }
      catch (error) { render(error.message); }
    });
    document.getElementById("playerRecoveryDismiss")?.addEventListener("click", () => {
      const notice = document.getElementById("playerRecoveryNotice");
      if (notice) notice.hidden = true;
    });
    render();
    refresh();
  });
  window.BlockRushPlayer = Object.freeze({ refresh, syncProgress, getProfile: () => profile });
})();