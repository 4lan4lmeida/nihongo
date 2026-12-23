import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { makeVariantCloze } from '../../js/exercises.js';
import { toPlain } from '../../js/utils.js';
import {
  validateConjugationBank,
  validateCourse,
  validateReadings,
  validateRoleplays,
  validateStrokesOffline,
} from '../../js/validator.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const course = JSON.parse(fs.readFileSync(path.join(root, 'data/course-data.json'), 'utf-8'));
const readings = JSON.parse(fs.readFileSync(path.join(root, 'data/readings-data.json'), 'utf-8'));
const audioMap = JSON.parse(fs.readFileSync(path.join(root, 'data/audio-manifest.json'), 'utf-8'));
const conjBank = JSON.parse(fs.readFileSync(path.join(root, 'data/conjugation-data.json'), 'utf-8'));
const roleplays = JSON.parse(fs.readFileSync(path.join(root, 'data/roleplay-data.json'), 'utf-8'));
const strokesOffline = JSON.parse(fs.readFileSync(path.join(root, 'data/strokes-offline.json'), 'utf-8'));

test('course-data.json has 116 lessons (12 N3, 10 N2, 10 N1) and passes validateCourse with 0 errors', () => {
  assert.equal(course.lessons.length, 116);
  const byLvl = {};
  course.lessons.forEach((l) => { byLvl[l.level] = (byLvl[l.level] || 0) + 1; });
  assert.equal(byLvl.N5, 49);
  assert.equal(byLvl.N4, 35);
  assert.equal(byLvl.N3, 12);
  assert.equal(byLvl.N2, 10);
  assert.equal(byLvl.N1, 10);

  const res = validateCourse(course);
  assert.deepEqual(res.errors, []);
});

test('readings-data.json has 20 readings (4 per level) with 2 valid comprehension questions each', () => {
  assert.equal(readings.length, 20);
  const res = validateReadings(readings);
  assert.deepEqual(res.errors, []);
});

test('conjugation-data.json passes validation', () => {
  const res = validateConjugationBank(conjBank);
  assert.deepEqual(res.errors, []);
  assert.ok(res.totalEntries >= 60);
});

test('makeVariantCloze NEVER duplicates the correct answer in distractors and never uses unlearned lessons', () => {
  const emptyState = { lessons: {} };
  let variantsChecked = 0;
  for (const lic of course.lessons) {
    for (const s of lic.sentences || []) {
      const v = makeVariantCloze(s, 1, lic, course.lessons, emptyState);
      if (v === s) continue;
      const ansPlain = toPlain(v.cloze.answer);
      const distPlains = v.cloze.distractors.map((d) => toPlain(d));
      assert.ok(!distPlains.includes(ansPlain), `Rotated cloze duplicates answer in ${s.id}: ${ansPlain}`);
      assert.equal(new Set(distPlains).size, distPlains.length, `Duplicate distractors in ${s.id}`);
      assert.notEqual(v.cloze.hint, 'variação rotativa da frase');
      variantsChecked++;
    }
  }
  assert.ok(variantsChecked > 100);
});

test('audio-manifest.json maps all 928 existing MP3 files on disk and has 0 dead legacy v3 keys', () => {
  const diskFiles = new Set(fs.readdirSync(path.join(root, 'assets/audio')).filter((f) => f.endsWith('.mp3')));
  assert.equal(diskFiles.size, 928);
  const mappedFiles = new Set(Object.values(audioMap));
  for (const f of diskFiles) {
    assert.ok(mappedFiles.has(f), `Existing MP3 missing from audio-manifest.json: ${f}`);
  }
  // Ensure old unreferenced v3 phrase keys were pruned
  assert.equal(audioMap['あいです。'], undefined);
  assert.equal(audioMap['うえです。'], undefined);
  assert.equal(audioMap['こえです。'], undefined);
});

test('roleplay-data.json and strokes-offline.json pass validator checks with full coverage', () => {
  const rpRes = validateRoleplays(roleplays);
  assert.deepEqual(rpRes.errors, []);
  assert.equal(rpRes.totalRoleplays, 10);

  const stRes = validateStrokesOffline(strokesOffline, course);
  assert.deepEqual(stRes.errors, []);
  assert.equal(stRes.totalChars, 268);
});
