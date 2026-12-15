# Blook Rush

A browser-based quiz game built with HTML, CSS, and JavaScript.

## Run locally

Open `index.html` in a browser, or serve the folder with a local static server:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Use the browser console

Open Blook Rush in your browser and open Developer Tools (`F12` or `Ctrl+Shift+J` on Windows/Linux, `Cmd+Option+J` on macOS). Select the **Console** tab and paste the commands below. `index.html` loads `script.js` automatically, so you do not need to paste the whole JavaScript file. The Console runs JavaScript, and these commands only work on the Blook Rush page because they use its game interface.

Questions need four answers, and `correct` is the zero-based index of the right answer:

```js
BlookRush.addQuestion({
  question: "What is the capital of Japan?",
  answers: ["Seoul", "Tokyo", "Beijing", "Bangkok"],
  correct: 1
});
BlookRush.startGame();
```

Replace the whole question set with `BlookRush.setQuestions([...])`, restore the built-in questions with `BlookRush.resetQuestions()`, and inspect the current set with `BlookRush.getQuestions()`. Question changes are only allowed when a game is not in progress.
