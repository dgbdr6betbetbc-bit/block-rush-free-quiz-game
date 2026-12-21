# Block Rush Knowledge Library

## Status

This branch contains the first isolated implementation of the Knowledge Library foundation. It is not deployed to the live Worker. The live game, its D1 database, player accounts, coins, scores, saved progress, and existing multiplayer room object are not modified by these commits.

## What is implemented on this branch

- A separate SQLite-backed Durable Object named `KnowledgeLibraryStore`.
- A separate Worker binding named `KNOWLEDGE_STORE`; it does not use the player-account D1 database.
- Record validation for subject, exact topic, education band, difficulty, question, four distinct choices, correct answer, explanation, source, tags, and review status.
- All imports are forcibly marked `needs-review`. Imports cannot self-approve.
- Approval requires an admin action and a source title plus a valid HTTPS source URL.
- Quiz fallback searches only approved records and requires an exact topic, difficulty, education band, and complete requested count. It never fills missing questions with unrelated topics.
- An admin review page at `/knowledge-library/admin` and admin API protected by the Worker secret `KNOWLEDGE_LIBRARY_ADMIN_KEY`. The browser keeps the entered admin key in memory only.
- A hard 500,000,000-byte content limit for the library. The storage code checks capacity before inserting each record in an atomic transaction. Duplicate IDs are skipped, never overwritten.
- Automated unit tests for validation and strict fallback selection.

## Quiz fallback behavior

The normal quiz creator still calls the Cloudflare Workers AI binding first. If that request fails, the Worker checks the separate Knowledge Library. If a complete approved set exactly matches the player's topic, difficulty, education level, and count, those questions are returned through the same quiz-creation screen. If no complete approved set exists, the game displays an explanation and the player can retry from the same quiz creator.

This branch intentionally does not call the OpenAI API, does not require an API key, and does not purchase or enable a paid provider.

## Education levels

- General (no grade-specific targeting)
- Elementary (Grades 1–5)
- Middle school (Grades 6–8)
- Grades 9–10
- Grades 11–12
- College

Existing classroom calls that provide an exact numeric grade are mapped into the corresponding band. Quiz-maker requests now include the selected education level.

## Storage and player-data protection

- Library questions live in the new `KnowledgeLibraryStore` Durable Object.
- The existing D1 database `block-rush-accounts` is not used for library records.
- The existing `BlockRushRoom` class and its `v1` migration are preserved. The new `v2` migration adds only `KnowledgeLibraryStore`.
- Library content has a separate 500 MB hard cap, which is deliberately below Cloudflare's Free-plan 5 GB account-wide SQLite Durable Object storage allowance. Leave room for the existing room object and other account use; monitor actual account totals before importing large batches.
- This branch does not deploy a Worker or apply a Durable Object migration. Those occur only after code review and an explicit deployment step.

## Personal archive and working-space limits

The previous project plan reserved:
- Google Drive: no more than 11,000,000,000 bytes for project material.
- Chromebook: no more than 5,000,000,000 bytes for temporary local working files.
- Combined planned personal storage ceiling: 16,000,000,000 bytes.

These ceilings are separate from Cloudflare Worker/Durable Object storage. Do not treat GitHub or Cloudflare as extra personal archive space, and do not bulk-fill either personal storage allowance. Keep any future exported archive within the Drive cap and temporary downloads within the Chromebook cap.

## Review process

Import JSON records through the admin page in batches of at most 100. Every imported item remains `needs-review`. Review each question, answer key, explanation, grade level, topic fit, and cited source before approving. Only approved records can be used for player quizzes.

## Remaining setup before players can use it

1. Review and approve initial educational records.
2. Configure the Worker secret `KNOWLEDGE_LIBRARY_ADMIN_KEY` without putting it in source code.
3. Deploy this branch's Worker configuration deliberately so the new Durable Object binding and additive `v2` migration are applied.
4. Test the admin review page and quiz fallback against non-production/test content before enabling it for players.

No automated bulk content generation is enabled in this first foundation. This avoids burning the Workers AI allowance or importing unreviewed content automatically.
