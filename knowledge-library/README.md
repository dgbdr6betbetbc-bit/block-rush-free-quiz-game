# Block Rush Knowledge Library

## Status

This is an isolated foundation branch. Nothing in this folder is deployed to the live game, and no player-account data or existing D1 tables are changed.

## Non-negotiable storage budget

The user's total planned storage ceiling is **16 GB**, split into:

- Google Drive: **11 GB maximum** for Knowledge Library data and its archive.
- Chromebook: **5 GB maximum** for local development files and temporary working data.

These are hard ceilings, not targets to fill. Never write, upload, sync, extract, or generate data if doing so could cross either ceiling. Measure actual bytes before and after every batch. Stop with a safety margin rather than attempting to use the final byte. Google Drive's other 4 GB is reserved for the user's personal files and must not be consumed by this project.

Use decimal byte accounting for the caps:
- Drive cap: 11,000,000,000 bytes.
- Chromebook cap: 5,000,000,000 bytes.
- Combined planned cap: 16,000,000,000 bytes.

Do not treat GitHub, Cloudflare, or any other service as extra personal storage within this budget. Do not place bulk question content in the source repository.

## Intended content

The library will contain reviewed educational knowledge records organized by subject, topic, grade band, and difficulty. A record can include:
- A clear question.
- Four distinct multiple-choice answers.
- The zero-based index of the correct answer.
- An explanation.
- Subject and topic labels.
- Education level and difficulty (Easy, Medium, Hard; Expert may be added after validation).
- A reliable source reference and review status.

The library is intended to ground and check AI-generated quizzes, not to pretend that millions of unreviewed generated questions are verified. The quiz generator should continue to honor the player's requested topic, difficulty, grade level, and count. If AI providers are unavailable, the existing quiz-creation action may use approved library content without introducing a separate player-facing creation flow.

## Storage and data-protection boundaries

- The existing Cloudflare D1 database `block-rush-accounts` remains the live store for player accounts, scores, and game progress. Do not repurpose it for bulk library content.
- No migration is applied and no Worker deployment is performed from this branch.
- Google Drive is planned as the library archive only after a secure Drive integration is available and explicitly configured. A Drive account is not automatically accessible to the Cloudflare Worker.
- Chromebook local copies are temporary working files only and must stay under the 5 GB cap.
- Before any future import, export, sync, migration, or delete, calculate the expected byte size and confirm available capacity. Do not delete or overwrite source files as a way to make room.

## Current integration blocker

The Google Drive connector is not currently available to connect in this ChatGPT environment. The live Worker will therefore not be wired to Drive yet. Do not place OAuth tokens, client secrets, or private credentials in this repository or browser code. The next integration step requires a secure server-side Google Drive API setup.

## Batch accounting

For every future content batch, record:
- Exact file names and byte sizes.
- Total project-managed Drive bytes before and after.
- Total project-managed Chromebook bytes before and after.
- A checksum for each completed archive.
- The remaining budget in each location.

Never start a batch unless its worst-case output size fits below both hard ceilings with a safety margin.
