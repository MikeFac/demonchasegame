#!/usr/bin/env node
/**
 * Validate a draft, inject verbatim supporting verses, assign IDs, interleave
 * answers, and write data/true-false/<slug>-en.json.
 * Usage: node scripts/tf-bank/build-bank.js <slug>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const slug = process.argv[2];
if (!slug) { console.error('Usage: node scripts/tf-bank/build-bank.js <slug>'); process.exit(2); }

const check = spawnSync(process.execPath, [path.join(__dirname, 'validate.js'), slug], { stdio: 'inherit' });
if (check.status !== 0) {
  console.error('\nBuild aborted: fix validation errors first.');
  process.exit(check.status || 1);
}

const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/tf-src', slug + '.json'), 'utf8'));
const draft = JSON.parse(fs.readFileSync(path.join(ROOT, 'tmp/tf-out', slug + '.json'), 'utf8'));
const byId = new Map(source.verses.map(v => [Number(v.id), v]));

// deterministic shuffle so answer runs don't cluster
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seed = [...slug].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 1779033703);
const rnd = mulberry32(seed);
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function arrange(items) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const a = shuffle(items);
    let run = 1, ok = true;
    for (let i = 1; i < a.length; i++) {
      if (a[i].answer === a[i - 1].answer) { if (++run > 2) { ok = false; break; } }
      else run = 1;
    }
    if (ok) return a;
  }
  return items;
}

const ordered = arrange(draft.questions);
const questions = ordered.map((q, i) => {
  const v = byId.get(Number(q.sourceVerseId));
  return {
    id: `${slug}-tf-${String(i + 1).padStart(3, '0')}`,
    category: source.category,
    statement: q.statement.trim(),
    answer: q.answer,
    difficulty: q.difficulty,
    trapType: q.trapType,
    tags: q.tags,
    explanation: q.explanation.trim(),
    evidence: q.evidence,
    sourceVerseId: v.id,
    supportingVerses: [{ reference: v.reference, text: v.text }]
  };
});

const answers = questions.reduce((a, q) => { a[q.answer ? 'true' : 'false']++; return a; }, { true: 0, false: 0 });
const difficulty = questions.reduce((a, q) => { a[q.difficulty]++; return a; }, { easy: 0, medium: 0, hard: 0 });

const design = {
  goal: `Test comprehension of what the ${source.category} verses actually teach — source, conditions, causes, contrasts, and purpose — rather than whether a reference or category label is correct.`,
  rules: [
    'Every statement must be settled by the quoted verse text, not by outside tradition.',
    'False statements should be plausible: a swapped word, an added clause, a shifted cause, or an inverted contrast.',
    'True statements should require reading the whole verse, not just recognizing a familiar phrase.',
    'Answers should be roughly balanced and difficulties mixed.',
    'Each item carries an explanation and the exact evidence phrase for the reveal screen.'
  ],
  trapTypes: {
    word_swap: 'A key noun or phrase is replaced with a plausible alternative.',
    paraphrase: 'The statement restates the verse in different words and is accurate.',
    added_clause: 'A true statement is extended with a clause the verse contradicts.',
    incomplete_reading: 'The statement stops short of a condition the verse also requires.',
    scope_shift: 'A qualifier like "not only" is turned into "alone", reversing the point.',
    inference: 'The answer follows from the verse\'s argument rather than a single phrase.',
    inverted_claim: 'The verse\'s contrast or order is reversed.',
    wrong_cause: 'The stated reason differs from the reason the verse gives.',
    wrong_purpose: 'A purpose clause is replaced with a different, plausible purpose.',
    omission: 'One of two stated conditions is dropped and called optional.',
    metaphor: 'The statement accurately unpacks a biblical image.',
    detail: 'The statement preserves the specific details the verse gives.',
    sequence: 'The order of events or arguments is changed.',
    character: 'The statement attributes words or actions to the wrong person.',
    contrast: 'Two things the verse distinguishes are merged or swapped.',
    misattribution: 'A teaching is credited to the wrong speaker or source.'
  }
};

const bank = {
  schemaVersion: '1.0',
  language: 'en',
  category: source.category,
  categoryKey: slug,
  generatedAt: new Date().toISOString().slice(0, 10),
  source: `bible-verses.js — ${source.category} category (${source.verseCount} unique verses)`,
  status: 'active in-game (English); loaded by src/client/TrueFalseBank.js',
  totalQuestions: questions.length,
  targetQuestions: source.targetQuestions,
  answerDistribution: answers,
  difficultyDistribution: difficulty,
  design,
  dataQualityNotes: source.notes || [],
  questions
};

const outPath = path.join(ROOT, 'data/true-false', slug + '-en.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(bank, null, 2) + '\n');
console.log(`\nWROTE ${path.relative(ROOT, outPath)}`);
console.log(`  ${questions.length} questions | true ${answers.true} / false ${answers.false} | easy ${difficulty.easy} / medium ${difficulty.medium} / hard ${difficulty.hard}`);
