#!/usr/bin/env node
/**
 * Extract per-category verse lists from bible-verses.js for T/F bank authoring.
 * Writes tmp/tf-src/<slug>.json and tmp/tf-src/manifest.json
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'bible-verses.js');
const OUT = path.join(ROOT, 'tmp/tf-src');

// Known-bad source rows to exclude (documented in the Faith bank).
const EXCLUDE_IDS = new Set([67]); // labelled Mark 11:22, text is Romans 1:16

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(SRC, 'utf8') + '\n;globalThis.__d=loadSelectedVerses();', ctx);
const all = ctx.__d;

const byCategory = new Map();
for (const v of all) {
  if (!v || !v.Category || !v.Reference || !v.Text) continue;
  if (EXCLUDE_IDS.has(v.Id)) continue;
  if (String(v.Text).trim().length < 15) continue;
  if (!byCategory.has(v.Category)) byCategory.set(v.Category, []);
  byCategory.get(v.Category).push(v);
}

fs.mkdirSync(OUT, { recursive: true });
const manifest = [];

for (const [category, rows] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const slug = slugify(category);
  const seen = new Set();
  const verses = [];
  let duplicates = 0;
  for (const v of rows) {
    const key = v.Reference + '\u0000' + v.Text;
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    verses.push({ id: v.Id, reference: v.Reference, text: v.Text });
  }
  const notes = [];
  if (duplicates) notes.push(`Removed ${duplicates} duplicate row(s) with the same reference and text.`);
  if (rows.some(v => EXCLUDE_IDS.has(v.Id))) notes.push('Excluded a known mislabelled source row.');

  const targetQuestions = Math.min(30, verses.length);
  const payload = { category, slug, verseCount: verses.length, targetQuestions, notes, verses };
  fs.writeFileSync(path.join(OUT, slug + '.json'), JSON.stringify(payload, null, 2) + '\n');
  manifest.push({ category, slug, verseCount: verses.length, targetQuestions, file: `tmp/tf-src/${slug}.json` });
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Wrote ${manifest.length} category files to tmp/tf-src/`);
for (const m of manifest) console.log(`${String(m.verseCount).padStart(4)} verses  target ${String(m.targetQuestions).padStart(2)}  ${m.slug}  (${m.category})`);
