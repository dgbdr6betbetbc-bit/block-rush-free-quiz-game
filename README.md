# Block Rush

A browser-based quiz game built with HTML, CSS, and JavaScript.

**Play online:** [Block Rush](https://dgbdr6betbetbc-bit.github.io/block-rush-free-quiz-game/)

## Run locally

Serve the folder with a local static server:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Play solo, pass-and-play, or online

- **Solo:** choose **PLAY SOLO** to answer the questions by yourself.
- **Pass-and-play:** use the local player controls to take turns on one device.
- **Online multiplayer:** enter a player name and create a room. Share the eight-character room code with your class. The host can start once at least two players have joined; rooms support up to 30 players, who answer on their own devices while scores update live. Rooms expire after two hours.
- Choose 5, 10, 15, or 20 questions per game. Each new solo game gets a randomized set; it avoids questions from the immediately previous game when the question bank is large enough.

GitHub Pages deploys automatically from the `main` branch using the included Actions workflow. In **Settings → Pages**, set the source to **GitHub Actions**.

## AI creation studio

The home page includes a guided AI studio for generating playable quizzes and short instrumental music clips. The static GitHub Pages site calls a Cloudflare Worker backend; provider keys are stored as Worker secrets and are never placed in the website code.

The quiz topic and song description fields also have optional voice dictation. It requires a browser that supports speech recognition, a secure connection, and microphone permission; your browser may process speech using its online recognition service.

To connect live generation:

1. Create a Cloudflare account and install Node.js.
2. From this repository, run `npx wrangler login`.
3. Add provider keys as secrets with `npx wrangler secret put OPENAI_API_KEY` and `npx wrangler secret put REPLICATE_API_TOKEN`.
4. Deploy the backend with `npx wrangler deploy`. It serves quiz generation at `/api/quiz`, song generation at `/api/song`, and two-player WebSocket rooms at `/api/rooms/:code`. The Wrangler configuration creates the `BlockRushRoom` Durable Object migration and `ROOMS` binding needed for online play.
5. Copy the Worker URL from the deploy output into the `ai-api-url` meta tag in `index.html`, then push the change so GitHub Pages publishes it.

Quiz questions use OpenAI's `gpt-4.1-mini`; audio clips use Replicate's MusicGen model. MusicGen produces instrumental clips, not guaranteed vocal songs. Provider usage may incur charges. Before enabling public generation, configure Cloudflare rate limiting for the Worker. Origin checks protect browser access but are not authentication and do not prevent direct API requests. Online rooms use random eight-character codes and support 2–30 players. Reconnect-enabled frontend and Worker versions must be deployed together.

## Use the browser console

Open Block Rush in your browser and open Developer Tools (`F12` or `Ctrl+Shift+J` on Windows/Linux, `Cmd+Option+J` on macOS). Select the **Console** tab and enter `BlockRush.help()` to see available commands. `index.html` loads `script.js` automatically, so you do not need to paste the whole JavaScript file. The Console runs JavaScript, and these commands only work on the Block Rush page because they use its game interface.

Questions need four answers, and `correct` is the zero-based index of the right answer:

```js
BlockRush.addQuestion({
  question: "What is the capital of Japan?",
  answers: ["Seoul", "Tokyo", "Beijing", "Bangkok"],
  correct: 1
});
BlockRush.startGame();
```

Use `BlockRush.setQuestions([...])` to replace the question set, `BlockRush.resetQuestions()` to restore the built-in questions, and `BlockRush.getQuestions()` to inspect the current set. Question changes are only allowed when a game is not in progress.
