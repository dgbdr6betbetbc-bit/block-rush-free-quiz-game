# Block Rush

A browser-based quiz game built with HTML, CSS, and JavaScript.

**Play online:** [Block Rush](https://dgbdr6betbetbc-bit.github.io/block-rush-free-quiz-game/)

## Run locally

Serve the folder with a local static server:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Play solo or pass-and-play

Block Rush has no account or online-room setup.

- **Solo:** choose **PLAY SOLO** to answer the questions by yourself.
- **Pass-and-play:** choose **PASS & PLAY** or use the player count control to select 2-4 players. Enter names, pass the Chromebook to each player, and take turns answering.
- Choose 5, 10, 15, or 20 questions per game. Each new game gets a randomized set; it avoids questions from the immediately previous game when the question bank is large enough.

GitHub Pages deploys automatically from the `main` branch using the included Actions workflow. In **Settings → Pages**, set the source to **GitHub Actions**.

## AI creation studio

The home page includes a guided AI studio for generating playable quizzes and short instrumental music clips. The static GitHub Pages site calls a Cloudflare Worker backend; provider keys are stored as Worker secrets and are never placed in the website code.

The quiz topic and song description fields also have optional voice dictation. It requires a browser that supports speech recognition, a secure connection, and microphone permission; your browser may process speech using its online recognition service.

To connect live generation:

1. Create a Cloudflare account and install Node.js.
2. From this repository, run `npx wrangler login`.
3. Add provider keys as secrets with `npx wrangler secret put OPENAI_API_KEY` and `npx wrangler secret put REPLICATE_API_TOKEN`.
4. Deploy the backend with `npx wrangler deploy`. It serves quiz and song generation at `/api/quiz` and `/api/song`.
5. Copy the Worker URL from the deploy output into the `ai-api-url` meta tag in `index.html`, then push the change so GitHub Pages publishes it.

Quiz questions use OpenAI's `gpt-4.1-mini`; audio clips use Replicate's MusicGen model. MusicGen produces instrumental clips, not guaranteed vocal songs. Provider usage may incur charges. Before enabling the public generator, configure Cloudflare rate limiting for the Worker: origin checks protect browser access but are not authentication and do not prevent direct API requests.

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
