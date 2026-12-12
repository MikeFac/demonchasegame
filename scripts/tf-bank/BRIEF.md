# True/False bank authoring brief

You are writing a standalone True/False question bank for one category of a Bible-verse quiz game. The goal is **comprehension**, not reference recall. A player should have to understand what the verse teaches to answer — not merely recognise a citation or a category label.

## Inputs

- `tmp/tf-src/<slug>.json` — the only verses you may use. Each has `id`, `reference`, `text`, and the file has `targetQuestions`.
- `data/true-false/faith-en.json` — a finished bank. Use it as a style reference only; do **not** copy its items.

## Output

Write `tmp/tf-out/<slug>.json`:

```json
{
  "category": "Category Name",
  "questions": [
    {
      "statement": "A claim the player must judge true or false.",
      "answer": true,
      "difficulty": "medium",
      "trapType": "inference",
      "tags": ["prayer", "doubt"],
      "explanation": "Why the statement is true or false, grounded in the verse. Mention the reference.",
      "evidence": "exact contiguous phrase from the verse text",
      "sourceVerseId": 123
    }
  ]
}
```

The build step injects the verse reference and full text, assigns IDs, and interleaves answers. Do not add `supportingVerses` or `id`.

## How many

- Target: `targetQuestions` (at most 30).
- Categories with **fewer than 30 verses**: cover **every verse at least once**; 1–2 angles per verse is fine; do not pad to 30 with weak or repetitive items.
- Categories with 30+ verses: at least 30 items, at least 25 distinct verses, max 3 items per verse.
- 50/50 TRUE/FALSE within a gap of 2.
- Difficulty: roughly 20% easy, 60–70% medium, 10–20% hard; all three levels must appear.
- At least 7 different `trapType` values.

## What makes a good item

1. **Grounded.** The answer is settled by the cited verse alone. No outside Bible knowledge, no denominational distinctives, no Greek/Hebrew.
2. **Plausible.** A false item should sound like something a careless reader would believe: one word swapped, a condition dropped, a cause shifted, a contrast reversed, a purpose clause changed.
3. **Whole-verse.** A true item should require reading past the first familiar phrase. A verse's second clause is often the best question.
4. **Unambiguous.** There must be one defensible answer. If you have to add "in some sense", rewrite it.
5. **Fresh.** Do not ask two questions that test the same fact. Vary the angle: source, condition, result, contrast, who did what, why, what the image means.
6. **Teachable.** The explanation should say what the verse actually says and why the claim fails or succeeds. One to three sentences.

## Good examples (from the Faith bank)

- **FALSE** — "Faith comes by hearing religious traditions." Evidence: *"hearing by the word of God"*. The swap from "word of God" to "traditions" changes the source.
- **FALSE** — "Hebrews 11:6 says faith only requires believing that God exists; it says nothing about expecting him to reward those who seek him." Evidence: *"must believe that he exists, and that he is a rewarder of those who seek him"*. The second clause is omitted.
- **TRUE** — "James points to the demons' belief that God is one as evidence that correct belief by itself is not the same as living, saving faith." Evidence: *"The demons also believe— and shudder"*. The answer follows from James's argument, not a single slogan.

## Prohibited

- "Is this the correct reference?" or "Is this verse about <category>?" — that is the old, boring mode.
- General Bible trivia answerable without reading the verse.
- Statements with "always", "never", "all", "only" unless the verse itself says so.
- Ambiguous paraphrases, jokes, or "gotcha" wording.
- Facts from cross-references, commentaries, or other translations. Stay inside the quoted text.
- Duplicate facts or two items that are logically the same question.
- Modified quotes. `evidence` must be an exact, contiguous substring of the verse text (no ellipses, no cleaned-up punctuation).
- Questions about chapter/verse numbers, authors, or historical background not stated in the verse.

## Self-check

```bash
node scripts/tf-bank/validate.js <slug>
```

Fix every error. Warnings are acceptable but read them. When it passes, run:

```bash
node scripts/tf-bank/build-bank.js <slug>
```

which writes `data/true-false/<slug>-en.json`.
