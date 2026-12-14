<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Blook Rush</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@800;900&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <main class="app-shell">
      <header class="topbar">
        <button class="brand" id="homeButton" aria-label="Go to home">
          <span class="brand-mark">B</span>
          <span>BLOOK RUSH</span>
        </button>
        <div class="profile">
          <div class="currency"><span class="coin">●</span><strong id="coins">1,250</strong></div>
          <div class="avatar" aria-label="Player avatar">E</div>
        </div>
      </header>

      <section class="screen active" id="homeScreen">
        <div class="hero">
          <p class="eyebrow">WELCOME BACK, ETHAN</p>
          <h1>Ready to learn<br /><span>and have fun?</span></h1>
          <button class="primary-button" id="playButton">PLAY SOLO <span>→</span></button>
        </div>
        <div class="daily-card">
          <div><p class="card-label">DAILY CHALLENGE</p><h2>Answer 10 questions</h2></div>
          <div class="progress-ring" id="progressRing"><span id="progressValue">0/10</span></div>
        </div>
        <div class="stats-grid">
          <article class="stat-card"><span class="stat-icon purple">🔥</span><div><strong id="streakStat">0</strong><p>DAY STREAK</p></div></article>
          <article class="stat-card"><span class="stat-icon orange">★</span><div><strong id="bestStat">0%</strong><p>BEST SCORE</p></div></article>
        </div>
      </section>

      <section class="screen" id="gameScreen">
        <div class="game-header">
          <button class="icon-button" id="exitButton" aria-label="Exit game">×</button>
          <div class="game-progress"><div id="gameProgress"></div></div>
          <div class="game-score"><span class="coin">●</span><strong id="gameCoins">0</strong></div>
        </div>
        <div class="question-wrap">
          <p class="question-count" id="questionCount">QUESTION 1 OF 5</p>
          <h2 id="questionText"></h2>
          <div class="answers" id="answers"></div>
          <div class="feedback" id="feedback" aria-live="polite"></div>
        </div>
      </section>

      <section class="screen" id="resultScreen">
        <div class="result-content">
          <div class="result-burst">★</div>
          <p class="eyebrow">GAME COMPLETE</p>
          <h1 id="resultTitle">Nice work!</h1>
          <div class="result-score" id="resultScore">80%</div>
          <p class="result-detail" id="resultDetail">You got 4 out of 5 correct</p>
          <div class="result-actions">
            <button class="secondary-button" id="retryButton">PLAY AGAIN</button>
            <button class="primary-button" id="doneButton">HOME <span>→</span></button>
          </div>
        </div>
      </section>
    </main>
    <script src="script.js"></script>
  </body>
</html>
