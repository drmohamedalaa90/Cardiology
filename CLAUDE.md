# CLAUDE.md — ACL Cardiology League project handoff

## Project identity
ACL (Alexandria Cardiology League / Cardiology League), a cardiology e-learning platform. This is an **existing live project**; work incrementally in the current repository, not by rebuilding from scratch.

- GitHub: `drmohamedalaa90/Cardiology`
- GitHub Pages site: `https://drmohamedalaa90.github.io/Cardiology/`
- User-facing sign-in: `neon-google-login-test.html` (verify current navigation before changing it)
- Admin page: `admin.html`
- ECG Interpretation Lab: `acl-ecg-interpretation.html`
- Main ECG lab logic and visual components: `assets/js/acl-ecg-question-builder.js`
- Additional ECG persistence: `assets/js/acl-ecg-neon-autosave.js`
- Password recovery: `forgot-password.html`, `reset-password.html`, `assets/js/password-reset.js`
- Admin membership functionality: `assets/js/admin.js`
- Site is primarily HTML/CSS/JavaScript; identify existing dependencies and build/deployment mechanisms before editing.

## Infrastructure and data integrity
- GitHub hosts the frontend. Neon PostgreSQL holds migrated member identities, bcrypt password hashes, learning history, ECG question bank, attempts and feedback.
- A Cloudflare Worker named `acl-neon-api` provides parts of the application API, including legacy login and ECG endpoints. Its code is **not necessarily tracked in this GitHub repo**; inspect the live Worker separately before relying on frontend changes.
- Supabase-origin code still exists in parts of the repository. Migration was partial. Verify every login and password-reset path rather than assuming one provider is authoritative.
- **Never expose or commit passwords, connection strings, JWTs, recovery tokens, secret keys, or full member records.** Do not paste member passwords into chat or logs.
- **Never reset attempts, re-create users, delete records, overwrite questions/images, or mutate password credentials without explicit user authorization.** Preserve all user identities/progress.
- For irreversible operations, take a backup and verify table/row counts beforehand.
- Check frontend + API + database contract together. Avoid fixing symptoms with UI-only changes.

## Major product expectations
### ECG Interpretation Lab
- Ten ECG scenarios intended eventually; ECG 01 was the only confirmed uploaded/published ECG during recent work. Keep later ECGs locked until their images and questions are actually configured.
- Practice Mode, future Test Mode; 9 ordered ECG interpretation steps followed by **Step 10: Final Diagnosis** and optional extra notes. Do not jump from Step 4 to Step 10.
- Some questions are conditional children of parents; preserve branching, order, correctness keys, and commentary per choice.
- Step transitions show a concise summary. The live ECG commentary should be grammatically coherent (e.g. P wave is present, normal location, axis, morphology, amplitude, duration), and must never contradict the chosen answers.
- First-question emergency diagnosis option; circular/blinking button with reduced-motion support. Some diagnoses end the scenario; STEMI may continue.
- Per-attempt stopwatch stops on submission of Step 10; no further autosave after final submission. Clear score/time details, full commentary, compact mobile-friendly cards, downloadable signed ECG image/report.
- Final diagnosis must be **manually clinically validated by the admin**, independently of automatically scored multiple-choice accuracy. Status: pending, validated, needs revision; admin can add feedback. Candidate sees review status/comments.
- Admin interface: question tree builder with collapsible steps, parent/child visual tree, duplication, reordering, drag/drop, single save action; member attempts sortable/filterable; missed-question count click opens actual answers versus key; member feedback with member name/date.
- Maintain good mobile usability; avoid oversized SVGs, clipped letters, unexpected autoscroll, transient flashes of obsolete content, and wrong step numbering.
- A front-end-only passcode `1234` was added to the ECG Lab. **This is not meaningful security**; server-side restrictions are needed for protected content.
- Current award-style completion screen is meant to resemble an elaborate blue/gold trophy reference with progress and actions; CSS rendering has previously broken and shown enormous heart SVGs, so inspect in a browser at desktop and mobile sizes.

### Members / authentication
- Members migrated from Supabase to Neon, retaining usernames/emails, bcrypt password hashes and progress.
- Some members experienced `Invalid username or password` after migration. Do not assume the account is missing if login fails. Do not invent credentials or reset existing records blindly.
- Administrator-approved password recovery was recently attempted:
  - Live Cloudflare Worker paths `/auth/recovery/admin` and `/auth/recovery/redeem` were added.
  - `assets/js/admin.js` has a Reset password action intended to create a one-time link.
  - `assets/js/password-reset.js` submits a reset token/password to the Worker.
  - Database tables `acl_migration.password_reset_tokens` and `acl_migration.password_reset_requests` were created earlier.
  - **Critical: end-to-end authenticated testing was not completed.** Verify admin bearer token retrieval, account ownership check, bcrypt updates, token expiry/single-use, CORS and error responses; ensure no weaker alternative routes bypass validation.
  - Some old pages may still describe the legacy Supabase recovery flow, and `admin.js` still imports Supabase-related code; reconcile carefully.
- Do not output reset links, raw password hashes or other sensitive account recovery data in logs.

## Known operational issues / lessons
- Neon Free monthly public network transfer approached its limit. Previously, ECG grading queries unnecessarily fetched base64 images. Keep image transfer out of grading and other queries that require only questions/keys.
- Optimize API traffic and cache static ECG images appropriately without weakening access controls.
- Browser-to-Cloudflare `Failed to fetch` caused ECG results/feedback to disappear in the admin UI. Keep results/loading independent and make underlying API failure diagnosable.
- ECG workflow has previously skipped steps due to stale local question lists and index-based branching. Load canonical Neon question bank and navigate by un-answered stable question IDs.
- UI changes must be tested in a browser. JavaScript syntax checks alone are not evidence of a working deployment.
- In the admin UI, show clinically meaningful errors while avoiding exposed internals/secrets.

## Suggested first work order for Claude
1. Inspect repository architecture and working branch. Record current behavior and create a feature branch.
2. Test current login and password recovery against the live Worker (using test identities only, no production passwords in prompts). Verify actual admin access path before applying changes.
3. Fix account recovery end-to-end securely, preserving member IDs and progress.
4. Perform browser-level regression tests of ECG 01: 9 steps, conditional children, Step 10, final score/timer, commentary, signed export, attempts, admin validation and feedback.
5. Profile Neon network transfer and reduce duplicate requests/image retrieval.
6. Only after passing tests, merge/deploy. Report exactly what changed and what remains unverified.

## User collaboration preferences
- Prefers direct fixes over long speculative advice, visually polished youth-friendly UI, compact responsive layouts, and clear status of deployment.
- Requests GitHub replacement files or direct commits; keep changes surgical, document exactly which files changed, and never claim a fix was live-tested without an actual test.
- Preserve existing modules, visual assets, authentication integrity, member records, and attempts.

## Important limitation of this handoff
This document summarizes project architecture and prior requirements. It is NOT a substitute for inspecting current repository code, Worker source, database schema, actual logs, or testing. Some past repairs may be partially deployed or outdated.
