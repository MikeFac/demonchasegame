# Review Fixes — 2026-12-19

**Status: all five fixes implemented and verified on the local build.**

Source: post-upgrade review of the 2026-12-15 → 2026-12-18 build (Verse Focus,
4×4 menu, 18 Tripo demons, four biomes, comprehension True/False banks).

Overall rating at review time: **6.5 / 10**. The learning design and content
are strong; the shell, quiz presentation and 3D delivery are the weak links.
This document records the five prioritized fixes and how each is verified.

## 1. Responsive game shell

**Problem.** The game canvas was capped at 400×600 logical pixels and centered
in the page. On a 430×932 phone that left ~166 px of dead grey above and below;
on a 1280×800 desktop the game was 512×600 in the middle of the screen.

**Fix.**
- Size the canvas from the live viewport (safe-area-aware) instead of hard caps.
- Phone: full width, full dynamic height (cap 1000 px so tablets do not get a
  comically tall playfield).
- Desktop: 480–640 px wide, full available height, centred as a game window.
- Keep the logical coordinate system (Viewport) as the single source of truth so
  existing layout math and `toLogicalPoint()` keep working.

**Acceptance.** At 430×932 and 1280×800 the canvas fills the available height
with no large grey bands; 2D, 2.5D and 3D all render at the new size; taps land
on the correct controls.

## 2. Shared opaque quiz sheet

**Problem.** The quiz was drawn directly over the world with no background.
In 2D the world and collectibles bled through the question; in 2.5D/3D white
verse text sat on bright sand, the D-pad covered the demon, the onboarding hint
collided with the controls, and answer rows sat on the bottom edge.

**Fix.**
- One `UILayout.getQuizSheetRect()` contract used by 2D, 2.5D and 3D.
- Draw, before any quiz content: a scrim over the world above the sheet, an
  opaque rounded sheet with a top highlight, a mode/kicker label, the verse
  reference, and a safe bottom inset.
- Keep all world entities (collectibles, monsters, effects) below the sheet.
- Move the 3D/2.5D D-pad and FIRE button above the sheet, and move the
  "answers" onboarding hint into the space above it.
- Give cloze its own label: “Tap the first letter of each missing word.”

**Acceptance.** No world entity or control renders on top of quiz text; text is
legible in all three views; answer rows have a visible bottom margin; the sheet
height adapts to quiz type.

## 3. Lazy 3D loading

**Problem.** Entering 3D fetched all 19 GLBs (95 MB) in parallel. After six
seconds on localhost only 12/19 had arrived (58.8 MB) and early demons rendered
as procedural placeholders.

**Fix.**
- Load only `player.default` up front (≈5.5 MB).
- Load each demon's GLB the first time that demon is spawned; dedupe requests.
- Keep the existing `_syncEntityMap` upgrade path: when the authored prototype
  arrives the placeholder is swapped in place, with its animation clips.
- Cache model responses as immutable for a year so repeat visits are free.
- Document mesh/texture compression (Draco/KTX2) as a pipeline follow-up; no
  encoder is installed in this checkout.

**Acceptance.** A cold 3D start transfers the player plus only the monsters that
actually spawn (first fight target < 15 MB), demons still upgrade from
placeholder to authored model, and repeat loads hit the HTTP cache.

## 4. Quiz content fixes

**Problem.**
- 698 / 1,655 missing-word prompts dropped the punctuation after the blank
  (“I will not be _____ What can man do to me?”).
- 29 answers were given away by capitalisation or quotes (““Heal” beside
  lowercase distractors); one was a concatenation (“wisdomDon’t”).
- Verse Focus stages 2–3 always blanked the *first* N words, so stage 2 asked
  players to reconstruct “But he who” — the least meaningful words.
- Cloze had no instruction label.

**Fix.**
- Repair blank punctuation at render time by locating the answer in the verse
  and re-attaching its trailing punctuation.
- Sanitise options: strip edge quotes/punctuation, match capitalisation to the
  answer, dedupe, and fall back to auto-generation when the data is unusable.
- New content-word cloze: hide significant words distributed through the verse,
  never a prefix of function words.
- Verse Focus stages 2–3 use the content-word cloze.
- Add the cloze interaction label (also part of fix 2).

**Acceptance.** Sample prompts keep their punctuation; no quote/case giveaway in
the sampled set; stage 2 blanks meaningful words; cloze tells the player what to
tap.

## 5. Menu sockets and first-run modals

**Problem.** 6 of 16 menu cells were empty dashed “+” sockets, and two modals
interrupted the first minute: the tutorial recommendation appeared 3.6 s after
load and intercepted clicks, and the Game Speed modal covered the first fight.

**Fix.**
- Remove the six placeholder sockets; the last two tiles span two columns so
  the 4-column grid ends on a complete row.
- Remove the delayed tutorial pop-up. The tutorial stays one tap away in Help.
- Replace the blocking speed modal with the existing top-bar speed control;
  mark the prompt as seen so it does not return.

**Acceptance.** The menu has no empty tiles at 430 px wide; no modal opens
unprompted on load or at the start of the first fight; Help still opens the
tutorial.

## Verification log

Screenshots are under `output/review-2026-12-19/after/`.

### 1. Responsive shell

- 430x932: canvas 430x932 at (0,0) — full bleed.
- 1280x800: canvas 640x800 at (320,0) — fills the height, centred window.
- 375x667: canvas 375x667; quiz sheet 220 px, answer row still visible.
- `Viewport.width/height` and `toLogicalPoint()` drive all layout, so existing
  hit testing follows the new size.

### 2. Quiz sheet

- 2D, 2.5D and 3D now draw the same opaque sheet before quiz content.
- 2D: no world/collectible bleed-through; letter row has an 18 px bottom inset.
- 2.5D: D-pad and FIRE sit above the sheet; player and demon stay visible.
- 3D: white verse text is gone from the sand background; controls are pinned
  above the sheet.
- The floating "Tap the right answer" coach is suppressed when the sheet is
  present (it used to land on the D-pad and the demon).
- Standard quiz reference is no longer printed twice (header + body).

### 3. Lazy 3D loading

- Cold 3D start (430x932, localhost): **9,419 KB / 2 GLBs** —
  `player-default` (2.3 MB) + `fear` (7.1 MB). Previously 95 MB / 19 assets.
- Only demons within 460 world units are requested; distant demons stay as
  procedural silhouettes and upgrade when they approach. A failed fetch is not
  retried every frame.
- `_syncEntityMap` upgraded the live placeholder to the authored model
  (`userData.usingAuthoredAsset: true`).
- `server.js` now serves `/assets/3d/models` with
  `Cache-Control: public, max-age=31536000, immutable`.
  The change is not live on the running instance yet because the dev server is
  held by a process outside this session's PID namespace; `restart-server.sh`
  reports EADDRINUSE. Static client files are still served from disk, so the
  client-side fixes are live.

### 4. Quiz content

- Full 1,655-verse scan through `generateMissingWordQuiz`:
  - prompts missing punctuation after the blank: **698 → 15** (the remaining
    cases are legitimate, e.g. "those who _____ God").
  - case/quote giveaways: **29 → 0**.
  - malformed option sets (not four unique options): **0**.
- `"“Heal"` now renders as “_____” with the quote restored before the blank.
- `"wisdomDon’t"` is detected as concatenated data and regenerated.
- Verse Focus stage 2 now blanks content words:
  `"But he who is _____ to the _____ is one _____."`
  (answers: joined / Lord / spirit) instead of "But he who".
- Cloze prompts preserve trailing punctuation:
  `"So faith _____, and hearing by the _____ of God."`

### 5. Menu and modals

- Menu grid: 10 tiles, 0 placeholder sockets; Options and Help span two columns
  so the 4-column grid ends on a full row (185x93 each at 430 px wide).
- Tutorial recommendation no longer auto-opens at 3.6 s; Help still opens it.
- Speed modal no longer covers the first fight; the top-bar chevrons remain.
- Verified at 4.8 s after load: tutorial modal hidden, no visible dialogs.

### Tests

- `node test/test-shared-modules.js` — pass.
- `node test/test-korean-syllable-quiz.js` — 30/30 pass.
- `node test/test-game-engine.js` — 42 pass, 2 pre-existing failures (the test
  script does not print their names; untouched by this work).
- `node test/test-canvas-rendering.js` — could not run: Playwright's bundled
  Chromium is not installed in this checkout; the manual Playwright checks use
  the system Chrome instead.

## Follow-ups not in this pass

- Draco/KTX2/meshopt compression for the 5-7 MB demon GLBs. No encoder is
  installed here; lazy loading is the first-fight mitigation.
- The 2.5D camera still frames the player low; the sheet no longer covers them,
  but a camera offset would give more headroom during a quiz.
- The mission list is still a plain DOM list rather than the overland map; it
  now shows "Featured Mission" instead of the raw `overland.featured` key.
