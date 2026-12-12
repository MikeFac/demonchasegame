# True/False comprehension banks

Standalone True/False question banks for the Bible quiz game. These are **comprehension** questions: the player judges a claim about what a verse teaches, not whether a reference or category label is correct.

Status: **active in the local game** for English True/False quizzes. `src/client/TrueFalseBank.js` loads the banks, and `QuizManager.generateTrueFalseQuiz()` prefers them over the old reference/category questions. Non-English languages and categories without a bank fall back to the original generator.

## Files

- `<category-slug>-en.json` — one bank per category.
- `index.json` — machine-readable index of all banks, counts, and file paths.

21 categories, 581 questions total (288 TRUE / 293 FALSE; 121 easy / 366 medium / 94 hard).

Categories with fewer than 30 source verses have fewer than 30 questions, by design: every available verse is covered once (and sometimes twice), without padding. Courage (15), Good News (20), Power (20), Prayer (24), and Deliverance (21 verses, 22 items) are the small banks.

## Question schema

```json
{
  "id": "faith-tf-001",
  "category": "Faith",
  "statement": "Faith comes by hearing religious traditions.",
  "answer": false,
  "difficulty": "easy",
  "trapType": "word_swap",
  "tags": ["source-of-faith", "hearing", "word-of-god"],
  "explanation": "Romans 10:17 says faith comes ...",
  "evidence": "hearing by the word of God",
  "sourceVerseId": 1642,
  "supportingVerses": [
    { "reference": "Romans 10:17", "text": "So faith comes by hearing, and hearing by the word of God." }
  ]
}
```

- `answer` — boolean. `true` means the statement is accurate.
- `evidence` — an exact, contiguous substring of `supportingVerses[0].text`. Use it for the "here is the phrase that settles it" reveal.
- `explanation` — why the statement is true or false, grounded in the verse.
- `trapType` — what kind of misreading the item tests (`word_swap`, `inverted_claim`, `wrong_cause`, `omission`, `inference`, etc.). The full vocabulary is documented in each bank's `design.trapTypes`.
- `supportingVerses` — usually one verse, quoted verbatim from `bible-verses.js`.

## How the local game uses it

1. `index.html` loads `src/client/TrueFalseBank.js` before `QuizManager.js`.
2. It fetches `index.json`, then all 21 category files in the background. Questions are picked without replacement per category for the session.
3. `QuizManager.generateTrueFalseQuiz()` uses a bank item when all of these hold: the UI language is English, the bank is loaded, the category has a bank, and the question is not a mission focus test.
4. The quiz shows the statement and the full supporting verse in a dedicated panel, then TRUE / FALSE.
5. After answering, the reveal shows whether the statement was TRUE or FALSE, the explanation, the key evidence phrase, and the reference. The reveal stays for nine seconds; the verse-rotation timer does not replace an unanswered bank question or an active reveal.
6. Anything else — other languages, mission focus tests, categories without a bank — uses the original `QuizManager` True/False generator.

## Regenerating / auditing

```bash
node scripts/tf-bank/extract.js        # rebuild tmp/tf-src from bible-verses.js
node scripts/tf-bank/validate.js <slug>
node scripts/tf-bank/build-bank.js <slug>
node scripts/tf-bank/check-all.js      # schema, verbatim quotes, duplicates, cross-bank overlap
node scripts/tf-bank/make-index.js     # refresh index.json
```

The authoring brief is in `scripts/tf-bank/BRIEF.md`.

## Source-data notes

The banks inherit a few quirks from `bible-verses.js`:

- Some references are duplicated or mislabelled upstream. Known cases: Deliverance row 1636 was mislabelled "Acts 16:18" but carries 1 John 3:8 (corrected in `tmp/tf-src/deliverance.json` and the finished bank); Knowledge row 230 is labelled Psalms 19:2 but carries James 3:17 (avoided).
- Some source verses are truncated (e.g. Ecclesiastes 1:18 in Knowledge). Items only use the text that is actually present.
- Re-running `extract.js` will restore the upstream labels; re-apply the known corrections if you regenerate.
