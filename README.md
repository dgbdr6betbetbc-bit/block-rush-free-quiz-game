# Block Rush

A browser-based quiz game built with HTML, CSS, and JavaScript.

## Run locally

Serve the folder with a local static server:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Play online with a friend

Online rooms use Firebase Authentication and Realtime Database. You and your friend must open the same hosted Block Rush page; a local `localhost` address only works on your own device.

1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com/) and add a Web app.
2. In **Authentication → Sign-in method**, enable **Anonymous**. In **Authentication → Settings → Authorized domains**, add `dgbdr6betbetbc-bit.github.io` if it is not already listed.
3. Create a **Realtime Database**. In its **Rules** tab, use:

   ```json
   {
     "rules": {
       "rooms": {
         "$roomCode": {
           ".read": "auth != null",
           ".write": "auth != null && ((!data.exists() && newData.child('hostId').val() == auth.uid) || data.child('hostId').val() == auth.uid || data.child('guestId').val() == auth.uid || (data.child('status').val() == 'waiting' && !data.child('guestId').exists() && newData.child('guestId').val() == auth.uid))"
         }
       }
     }
   }
   ```

4. Copy your Firebase Web app settings into `firebase-config.js`. Copy the Realtime Database URL from the Firebase console into `databaseURL`; it may not use the default URL shown in the example file.
   If you restrict the API key by HTTP referrer, allow `dgbdr6betbetbc-bit.github.io/*` and `dgbdr6betbetbc-bit.github.io` (keep `localhost/*` too for local testing).
5. GitHub Pages deploys automatically from the `main` branch using the included Actions workflow. In **Settings → Pages**, set the source to **GitHub Actions**. Add the GitHub Pages domain to Firebase Authentication's **Authorized domains** if Firebase requests it.
6. Open the published HTTPS page on both devices. Each player enters a name. One player creates a room and shares the six-digit code; the other enters that code and joins. The players take turns answering the same questions.

The Firebase web config is intended to be visible in the browser. The database rules require anonymous sign-in and restrict writes to room members or someone joining an open room. This is a casual game, not a tamper-proof competitive service. Do not store private data in rooms.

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
