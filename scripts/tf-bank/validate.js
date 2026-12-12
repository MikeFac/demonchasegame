#!/usr/bin/env node
/**
 * Validate a T/F bank draft (tmp/tf-out/<slug>.json) against its source verses.
 * Usage: node scripts/tf-bank/validate.js <slug>
 * Exit 0 = valid (warnings allowed), 1 = errors.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const slug = process.argv[2];
if (!slug) { console.error('Usage: node scripts/tf-bank/validate.js <slug>'); process.exit(2); }

const srcPath = path.join(ROOT, 'tmp/tf-src', slug + '.json');
const outPath = path.join(ROOT, 'tmp/tf-out', slug + '.json');
if (!fs.existsSync(srcPath)) { console.error('Missing source file: ' + srcPath); process.exit(2); }
if (!fs.existsSync(outPath)) { console.error('Missing draft file: ' + outPath); process.exit(2); }

const source = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
const draft = JSON.parse(fs.readFileSync(outPath, 'utf8'));
const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const verses = new Map(source.verses.map(v => [Number(v.id), v]));
const questions = Array.isArray(draft.questions) ? draft.questions : null;
if (!questions) { console.error('Draft must have a "questions" array.'); process.exit(1); }
if (String(draft.category || '').toLowerCase() !== String(source.category).toLowerCase()) {
  err(`Draft category "${draft.category}" does not match source category "${source.category}".`);
}

const DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const TRAP_TYPES = new Set([
  'word_swap', 'paraphrase', 'added_clause', 'incomplete_reading', 'scope_shift',
  'inference', 'inverted_claim', 'wrong_cause', 'wrong_purpose', 'omission',
  'metaphor', 'detail', 'sequence', 'character', 'contrast', 'misattribution'
]);

const total = questions.length;
const target = source.targetQuestions || Math.min(30, source.verses.length);
const small = source.verseCount < 30;
const minCount = target;
const maxCount = small ? source.verseCount + 6 : 40;
if (total < minCount) err(`Too few questions: ${total}; need at least ${minCount}.`);
if (total > maxCount) warn(`More questions than expected: ${total}; guideline max ${maxCount}.`);

let trueCount = 0, falseCount = 0;
const diffCounts = { easy: 0, medium: 0, hard: 0 };
const trapSet = new Set();
const perVerse = new Map();
const seenStatements = new Map();
const seenExplanations = new Map();

questions.forEach((q, i) => {
  const at = `#${i + 1}`;
  if (!q || typeof q !== 'object') { err(`${at}: not an object.`); return; }

  if (typeof q.statement !== 'string' || !q.statement.trim()) err(`${at}: missing statement.`);
  else {
    const s = q.statement.trim();
    if (s.length < 15) err(`${at}: statement too short (${s.length}).`);
    if (s.length > 280) err(`${at}: statement too long (${s.length}).`);
    const norm = s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seenStatements.has(norm)) err(`${at}: duplicate statement (also #${seenStatements.get(norm)}).`);
    else seenStatements.set(norm, i + 1);
  }

  if (typeof q.answer !== 'boolean') err(`${at}: answer must be boolean.`);
  else q.answer ? trueCount++ : falseCount++;

  if (!DIFFICULTIES.has(q.difficulty)) err(`${at}: bad difficulty "${q.difficulty}".`);
  else diffCounts[q.difficulty]++;

  if (!TRAP_TYPES.has(q.trapType)) err(`${at}: bad trapType "${q.trapType}".`);
  else trapSet.add(q.trapType);

  if (!Array.isArray(q.tags) || q.tags.length < 1 || q.tags.length > 5) err(`${at}: tags must be an array of 1-5 items.`);
  else q.tags.forEach(t => { if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(t))) err(`${at}: bad tag "${t}".`); });

  if (typeof q.explanation !== 'string' || q.explanation.trim().length < 30) err(`${at}: explanation missing or too short.`);
  else if (q.explanation.length > 700) warn(`${at}: explanation is long (${q.explanation.length}).`);

  if (typeof q.evidence !== 'string' || q.evidence.trim().length < 10) err(`${at}: evidence missing or too short.`);

  const vid = Number(q.sourceVerseId);
  if (!Number.isFinite(vid)) { err(`${at}: missing/invalid sourceVerseId.`); return; }
  const verse = verses.get(vid);
  if (!verse) { err(`${at}: sourceVerseId ${vid} is not in the ${source.category} source.`); return; }

  perVerse.set(vid, (perVerse.get(vid) || 0) + 1);

  if (typeof q.evidence === 'string') {
    if (!verse.text.includes(q.evidence)) err(`${at}: evidence is not an exact substring of ${verse.reference}.`);
    if (q.evidence.trim() === verse.text.trim()) warn(`${at}: evidence is the whole verse; a shorter decisive phrase reads better.`);
  }

  if (q.explanation && !q.explanation.includes(verse.reference)) {
    warn(`${at}: explanation does not mention ${verse.reference}.`);
  }
});

// balance / mix
if (Math.abs(trueCount - falseCount) > 2) err(`Answer balance off: ${trueCount} true / ${falseCount} false (max gap 2).`);
if (diffCounts.easy < Math.max(2, Math.round(total * 0.2))) err(`Too few easy questions: ${diffCounts.easy}.`);
if (diffCounts.medium < Math.max(4, Math.round(total * 0.33))) err(`Too few medium questions: ${diffCounts.medium}.`);
if (diffCounts.hard < Math.max(2, Math.round(total * 0.1))) err(`Too few hard questions: ${diffCounts.hard}.`);
if (diffCounts.easy === 0 || diffCounts.medium === 0 || diffCounts.hard === 0) err('All three difficulties must appear.');
if (trapSet.size < Math.min(7, total)) err(`Not enough trap variety: ${trapSet.size} distinct (need ${Math.min(7, total)}).`);

// coverage
const distinctVerses = perVerse.size;
const minDistinct = Math.min(25, source.verseCount);
if (distinctVerses < minDistinct) err(`Only ${distinctVerses} verses used; need at least ${minDistinct}.`);
const maxPerVerse = small ? 2 : 3;
for (const [vid, n] of perVerse) {
  if (n > maxPerVerse) err(`Verse ${vid} (${verses.get(vid).reference}) used ${n} times; max ${maxPerVerse}.`);
}
if (small) {
  const missing = source.verses.filter(v => !perVerse.has(Number(v.id))).map(v => v.reference);
  if (missing.length) err(`Small category: uncovered verses: ${missing.join(', ')}.`);
}

const summary = {
  category: source.category,
  questions: total,
  target,
  answers: { true: trueCount, false: falseCount },
  difficulty: diffCounts,
  trapTypes: [...trapSet].sort(),
  distinctVerses,
  sourceVerses: source.verseCount
};

if (warnings.length) {
  console.log('WARNINGS:');
  for (const w of warnings) console.log('  - ' + w);
}
if (errors.length) {
  console.error('ERRORS:');
  for (const e of errors) console.error('  - ' + e);
  console.error('\nSummary: ' + JSON.stringify(summary));
  process.exit(1);
}
console.log('VALID: ' + JSON.stringify(summary));
