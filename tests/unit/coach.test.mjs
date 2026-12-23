import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildSessionPlan, buildSmartCoach, getStreakDays } from '../../js/coach.js';

const course = JSON.parse(fs.readFileSync(new URL('../../data/course-data.json', import.meta.url), 'utf-8'));
const readings = JSON.parse(fs.readFileSync(new URL('../../data/readings-data.json', import.meta.url), 'utf-8'));
const itemIndex = {};
course.lessons.forEach((l) => {
  l.items.concat(l.words || []).forEach((it) => {
    itemIndex[it.id] = { level: l.level, phase: l.phase, ...it };
  });
});

function baseState() {
  return {
    lessons: {},
    srs: {},
    stats: { right: 0, wrong: 0 },
    activity: {},
    conjStats: {},
    readingsDone: {},
    studyMinutes: {},
  };
}

test('Smart Coach recommends starting first lesson on cold start', () => {
  const coach = buildSmartCoach(baseState(), course, readings, itemIndex, '2026-12-23');
  assert.equal(coach.primaryAction.actionType, 'lesson');
  assert.equal(coach.primaryAction.payload.id, course.lessons[0].id);
});

test('Smart Coach prioritizes quick 10-card batch when SRS backlog >= 15', () => {
  const st = baseState();
  Object.keys(itemIndex).slice(0, 18).forEach((id) => {
    st.srs[id] = { id, reps: 0, lapses: 0, ease: 2.5, interval: 0, due: '2026-12-23', right: 0, wrong: 0 };
  });
  const coach = buildSmartCoach(st, course, readings, itemIndex, '2026-12-23');
  assert.equal(coach.primaryAction.actionType, 'srs');
  assert.equal(coach.primaryAction.payload.limit, 10);
});

test('Smart Coach prioritizes weak conjugation rule when accuracy < 75%', () => {
  const st = baseState();
  st.conjStats['godan:te'] = { right: 1, wrong: 4, lastAt: '2026-12-23' };
  const coach = buildSmartCoach(st, course, readings, itemIndex, '2026-12-23');
  assert.equal(coach.primaryAction.actionType, 'conjugation');
  assert.equal(coach.primaryAction.payload.family, 'godan');
  assert.equal(coach.primaryAction.payload.form, 'te');
});

test('buildSessionPlan adapts blocks across 5, 10, 15, and 30 min presets and getStreakDays counts consecutive days', () => {
  const st = baseState();
  st.activity = { '2026-12-23': 3, '2026-12-22': 5, '2026-12-21': 1 };
  assert.equal(getStreakDays(st, '2026-12-23'), 3);
  assert.equal(buildSessionPlan(5, st, course, itemIndex, '2026-12-23').length, 1);
  assert.equal(buildSessionPlan(10, st, course, itemIndex, '2026-12-23').length, 2);
  assert.equal(buildSessionPlan(15, st, course, itemIndex, '2026-12-23').length, 3);
  assert.equal(buildSessionPlan(30, st, course, itemIndex, '2026-12-23').length, 3);
});
