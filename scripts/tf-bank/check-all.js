#!/usr/bin/env node
/**
 * Audit every finished bank in data/true-false/.
 * Checks schema, verbatim verses/evidence against tmp/tf-src, counts, balance,
 * duplicates within/across banks, and suspicious meta questions.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const DIR = path.join(ROOT, 'data/true-false');
const files = fs.readdirSync(DIR).filter(f => f.endsWith('-en.json')).sort();

const rows = [];
const allQuestions = [];
let hardErrors = 0;

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s) => new Set(norm(s).split(' ').filter(w => w.length > 3));

for (const file of files) {
  const slug = file.replace(/-en\.json$/, '');
  const bank = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  const srcPath = path.join(ROOT, 'tmp/tf-src', slug + '.json');
  const source = fs.existsSync(srcPath) ? JSON.parse(fs.readFileSync(srcPath, 'utf8')) : null;
  const byId = source ? new Map(source.verses.map(v => [Number(v.id), v])) : null;
  const errors = [], warnings = [];

  if (bank.categoryKey !== slug) errors.push(`categoryKey ${bank.categoryKey} != ${slug}`);
  if (bank.totalQuestions !== bank.questions.length) errors.push(`totalQuestions ${bank.totalQuestions} != ${bank.questions.length}`);
  if (!source) warnings.push('no source file for cross-check');

  const t = bank.questions.filter(q => q.answer).length;
  const f = bank.questions.length - t;
  if (bank.answerDistribution.true !== t || bank.answerDistribution.false !== f) errors.push('answerDistribution mismatch');
  if (Math.abs(t - f) > 2) errors.push(`answer imbalance ${t}/${f}`);

  const diff = { easy: 0, medium: 0, hard: 0 };
  const perVerse = new Map();
  const seen = new Map();
  const ids = new Set();

  for (const q of bank.questions) {
    if (ids.has(q.id)) errors.push(`duplicate id ${q.id}`);
    ids.add(q.id);
    if (!(q.difficulty in diff)) errors.push(`bad difficulty ${q.difficulty}`);
    else diff[q.difficulty]++;

    const n = norm(q.statement);
    if (seen.has(n)) errors.push(`duplicate statement (${q.id} / ${seen.get(n)})`);
    seen.set(n, q.id);

    if (!q.supportingVerses || q.supportingVerses.length !== 1) { errors.push(`${q.id}: supportingVerses length != 1`); continue; }
    const sv = q.supportingVerses[0];
    if (byId) {
      const v = byId.get(Number(q.sourceVerseId));
      if (!v) errors.push(`${q.id}: sourceVerseId not in source`);
      else {
        if (v.reference !== sv.reference) errors.push(`${q.id}: reference mismatch`);
        if (v.text !== sv.text) errors.push(`${q.id}: text not verbatim`);
        if (!v.text.includes(q.evidence)) errors.push(`${q.id}: evidence not in verse`);
        perVerse.set(v.id, (perVerse.get(v.id) || 0) + 1);
      }
    }
    if (q.explanation && !q.explanation.includes(sv.reference)) warnings.push(`${q.id}: explanation omits ${sv.reference}`);
    if (/\b(category|which category|correct reference|is this verse)\b/i.test(q.statement)) warnings.push(`${q.id}: meta-question wording`);
    if (q.statement.length > 280) errors.push(`${q.id}: statement too long`);
    allQuestions.push({ ...q, _file: file, _tokens: tokens(q.statement) });
  }

  const maxPer = source && source.verseCount < 30 ? 2 : 3;
  for (const [vid, n] of perVerse) {
    if (n > maxPer) errors.push(`verse ${vid} used ${n} times (max ${maxPer})`);
  }
  const distinct = perVerse.size;
  const minDistinct = source ? Math.min(25, source.verseCount) : 0;
  if (distinct < minDistinct) errors.push(`only ${distinct} distinct verses (need ${minDistinct})`);

  if (errors.length) hardErrors += errors.length;
  rows.push({ slug, n: bank.questions.length, t, f, diff, distinct, errors, warnings });
}

// cross-file duplicate statements
const cross = [];
for (let i = 0; i < allQuestions.length; i++) {
  for (let j = i + 1; j < allQuestions.length; j++) {
    const a = allQuestions[i], b = allQuestions[j];
    if (a._file === b._file) continue;
    if (norm(a.statement) === norm(b.statement)) {
      cross.push(`${a.id} (${a._file}) == ${b.id} (${b._file})`);
      continue;
    }
    let inter = 0;
    for (const w of a._tokens) if (b._tokens.has(w)) inter++;
    const union = a._tokens.size + b._tokens.size - inter;
    const sim = union ? inter / union : 0;
    if (sim >= 0.8) cross.push(`${a.id} (${a._file}) ~ ${b.id} (${b._file}) sim=${sim.toFixed(2)}`);
  }
}

console.log('FILE'.padEnd(18), 'Q'.padStart(3), 'T/F'.padStart(7), 'E/M/H'.padStart(9), 'VERSES'.padStart(7), 'STATUS');
for (const r of rows) {
  const status = r.errors.length ? 'ERRORS' : (r.warnings.length ? 'warn' : 'ok');
  console.log(
    r.slug.padEnd(18),
    String(r.n).padStart(3),
    `${r.t}/${r.f}`.padStart(7),
    `${r.diff.easy}/${r.diff.medium}/${r.diff.hard}`.padStart(9),
    String(r.distinct).padStart(7),
    status
  );
  for (const e of r.errors) console.log('   ERROR ' + e);
  for (const w of r.warnings.slice(0, 5)) console.log('   warn  ' + w);
  if (r.warnings.length > 5) console.log(`   warn  ...and ${r.warnings.length - 5} more`);
}

if (cross.length) {
  console.log('\nCROSS-BANK OVERLAP:');
  for (const c of cross) console.log('  ' + c);
}

console.log(`\n${files.length} banks, ${allQuestions.length} questions, ${hardErrors} errors, ${cross.length} cross-bank overlaps.`);
if (hardErrors) process.exit(1);
