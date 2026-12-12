#!/usr/bin/env node
/** Build data/true-false/index.json from the finished banks. */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const DIR = path.join(ROOT, 'data/true-false');
const files = fs.readdirSync(DIR).filter(f => /-en\.json$/.test(f) && f !== 'index.json').sort();

const categories = files.map(file => {
  const bank = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  return {
    category: bank.category,
    categoryKey: bank.categoryKey,
    file: `data/true-false/${file}`,
    targetQuestions: bank.targetQuestions,
    totalQuestions: bank.totalQuestions,
    answerDistribution: bank.answerDistribution,
    difficultyDistribution: bank.difficultyDistribution
  };
});

const totals = categories.reduce((a, c) => {
  a.questions += c.totalQuestions;
  a.true += c.answerDistribution.true;
  a.false += c.answerDistribution.false;
  a.easy += c.difficultyDistribution.easy;
  a.medium += c.difficultyDistribution.medium;
  a.hard += c.difficultyDistribution.hard;
  return a;
}, { questions: 0, true: 0, false: 0, easy: 0, medium: 0, hard: 0 });

const index = {
  schemaVersion: '1.0',
  language: 'en',
  generatedAt: new Date().toISOString().slice(0, 10),
  status: 'active in-game (English); loaded by src/client/TrueFalseBank.js',
  categoryCount: categories.length,
  totals,
  categories: categories.sort((a, b) => a.category.localeCompare(b.category))
};

fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`Wrote data/true-false/index.json — ${categories.length} categories, ${totals.questions} questions (${totals.true} true / ${totals.false} false; ${totals.easy} easy / ${totals.medium} medium / ${totals.hard} hard).`);
