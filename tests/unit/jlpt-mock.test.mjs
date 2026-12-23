import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  JLPT_SECTIONS,
  buildJLPTExam,
  gradeJLPTExam,
  recordMockAttempt,
} from '../../js/jlpt-mock.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const course = JSON.parse(fs.readFileSync(path.join(root, 'data/course-data.json'), 'utf-8'));
const readings = JSON.parse(fs.readFileSync(path.join(root, 'data/readings-data.json'), 'utf-8'));
const conjBank = JSON.parse(fs.readFileSync(path.join(root, 'data/conjugation-data.json'), 'utf-8'));

test('buildJLPTExam creates valid mini (12Q) and full (24Q) exams across N5-N1 with 4 unique options', () => {
  const expectedSectionIds = JLPT_SECTIONS.map((s) => s.id);
  for (const level of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    for (const [mode, expectedCount, expectedTime] of [['mini', 12, 480], ['full', 24, 1080]]) {
      const exam = buildJLPTExam(level, course, readings, conjBank, mode);
      assert.equal(exam.level, level);
      assert.equal(exam.timeSec, expectedTime);
      assert.equal(exam.questions.length, expectedCount, `${level} ${mode} expected ${expectedCount} questions`);

      const sectionCounts = Object.fromEntries(expectedSectionIds.map((id) => [id, 0]));
      for (const q of exam.questions) {
        sectionCounts[q.section]++;
        assert.equal(q.options.length, 4, `${level} ${mode} ${q.section} option count`);
        assert.equal(new Set(q.options).size, 4, `${level} ${mode} ${q.section} duplicate options: ${q.options.join('|')}`);
        assert.ok(q.answerIndex >= 0 && q.answerIndex < 4);
        assert.equal(q.options[q.answerIndex], q.answerText);
      }
      for (const secId of expectedSectionIds) {
        assert.equal(sectionCounts[secId], expectedCount / 4, `${level} ${mode} section ${secId}`);
      }
    }
  }
});

test('gradeJLPTExam enforces both 60% overall and 35% sectional cutoffs and records attempts', () => {
  const exam = buildJLPTExam('N5', course, readings, conjBank, 'mini');

  // Answer all right -> passes
  const allRight = exam.questions.map((q) => q.answerIndex);
  const resPass = gradeJLPTExam(exam, allRight);
  assert.equal(resPass.pct, 100);
  assert.equal(resPass.passed, true);
  assert.equal(resPass.mistakes.length, 0);

  // Answer 3 sections 100% right (9/12 = 75%) but fail listening (0/3 = 0% < 35%) -> must FAIL!
  const failOneSection = exam.questions.map((q) => (q.section === 'listen' ? (q.answerIndex + 1) % 4 : q.answerIndex));
  const resFailSec = gradeJLPTExam(exam, failOneSection);
  assert.equal(resFailSec.pct, 75);
  assert.equal(resFailSec.allSectionsPassed, false);
  assert.equal(resFailSec.passed, false);
  assert.equal(resFailSec.mistakes.length, 3);

  const state = { mockHistory: [], stats: { right: 0, wrong: 0 }, activity: {} };
  recordMockAttempt(state, 'N5', 'mini', resFailSec, '2026-12-23');
  assert.equal(state.mockHistory.length, 1);
  assert.equal(state.mockHistory[0].passed, false);
  assert.equal(state.stats.right, 9);
  assert.equal(state.stats.wrong, 3);
  assert.equal(state.activity['2026-12-23'], 12);
});
