import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_INTERVAL_DAYS,
  applySRSRating,
  getDueItems,
  isLeech,
  normalizeSRSRecord,
  previewNextInterval,
  recordPracticeResult,
  requeueAgain,
  restoreUndoSnapshot,
} from '../../js/srs.js';
import { getMasteredWordsSet } from '../../js/utils.js';

function makeState() {
  return {
    srs: {},
    stats: { right: 0, wrong: 0 },
    activity: {},
    lessons: {},
  };
}

const INDEX = {
  'vocab:nihon': { id: 'vocab:nihon', kind: 'vocab', level: 'N5', text: '{日本|にほん}' },
  'vocab:ichinichi': { id: 'vocab:ichinichi', kind: 'vocab', level: 'N5', text: '{一日|いちにち}' },
  'kj:nichi': { id: 'kj:nichi', kind: 'kanji', level: 'N5', text: '日' },
  'vocab:n3_test': { id: 'vocab:n3_test', kind: 'vocab', level: 'N3', text: '{感動|かんどう}' },
};

test('previewNextInterval enforces strict monotonicity Again < Hard <= Good < Easy even after initial Easy', () => {
  const rec0 = normalizeSRSRecord(null, 'vocab:nihon', '2026-12-23');
  const h0 = previewNextInterval(rec0, 2);
  const g0 = previewNextInterval(rec0, 3);
  const e0 = previewNextInterval(rec0, 4);
  assert.equal(previewNextInterval(rec0, 1), 0);
  assert.ok(h0 < g0 && g0 < e0, `reps=0 failed: ${h0}, ${g0}, ${e0}`);

  // Regression: previously reps=1 after Easy (interval=5) produced Hard=6 > Good=5!
  const rec1AfterEasy = normalizeSRSRecord({ id: 'vocab:nihon', reps: 1, interval: 5, ease: 2.65, lapses: 0 }, 'vocab:nihon', '2026-12-23');
  const h1 = previewNextInterval(rec1AfterEasy, 2);
  const g1 = previewNextInterval(rec1AfterEasy, 3);
  const e1 = previewNextInterval(rec1AfterEasy, 4);
  assert.ok(h1 <= g1 && g1 < e1, `reps=1 after Easy failed: ${h1}, ${g1}, ${e1}`);
});

test('previewNextInterval and applySRSRating both cap intervals at 365 days', () => {
  const mature = normalizeSRSRecord({ id: 'vocab:nihon', reps: 10, interval: 300, ease: 2.8, lapses: 0 }, 'vocab:nihon', '2026-12-23');
  assert.equal(previewNextInterval(mature, 3), MAX_INTERVAL_DAYS);
  assert.equal(previewNextInterval(mature, 4), MAX_INTERVAL_DAYS);

  const st = makeState();
  st.srs['vocab:nihon'] = mature;
  const { rec } = applySRSRating(st, INDEX, 'vocab:nihon', 4, { today: '2026-12-23' });
  assert.equal(rec.interval, MAX_INTERVAL_DAYS);
});

test('applySRSRating prevents intra-session ease-hell collapse and recovers ease on Good', () => {
  const st = makeState();
  applySRSRating(st, INDEX, 'vocab:nihon', 1, { today: '2026-12-23' });
  const easeAfterFirstAgain = st.srs['vocab:nihon'].ease;
  assert.equal(easeAfterFirstAgain, 2.3);

  // Second Again on same day must NOT drop ease further
  applySRSRating(st, INDEX, 'vocab:nihon', 1, { today: '2026-12-23' });
  assert.equal(st.srs['vocab:nihon'].ease, 2.3);

  // Good gently recovers ease when below 2.5
  applySRSRating(st, INDEX, 'vocab:nihon', 3, { today: '2026-12-24' });
  assert.ok(st.srs['vocab:nihon'].ease > 2.3);
});

test('recordPracticeResult prevents same-day over-promotion and blocks Pairs fail->pass promotion', () => {
  const st = makeState();
  // First pass on due item promotes once
  recordPracticeResult(st, INDEX, 'vocab:nihon', true, '2026-12-23');
  const afterFirst = { ...st.srs['vocab:nihon'] };
  assert.equal(afterFirst.reps, 1);
  assert.ok(afterFirst.interval > 0);

  // Second and third passes same day must NOT inflate reps or interval
  recordPracticeResult(st, INDEX, 'vocab:nihon', true, '2026-12-23');
  recordPracticeResult(st, INDEX, 'vocab:nihon', true, '2026-12-23');
  assert.equal(st.srs['vocab:nihon'].reps, 1);
  assert.equal(st.srs['vocab:nihon'].interval, afterFirst.interval);

  // Pairs fail followed by pass on same day keeps due === today
  recordPracticeResult(st, INDEX, 'vocab:ichinichi', false, '2026-12-23');
  recordPracticeResult(st, INDEX, 'vocab:ichinichi', true, '2026-12-23');
  assert.equal(st.srs['vocab:ichinichi'].due, '2026-12-23');
  assert.equal(st.srs['vocab:ichinichi'].reps, 0);
});

test('restoreUndoSnapshot cleanly restores SRS record, stats, and activity', () => {
  const st = makeState();
  const { undoSnapshot } = applySRSRating(st, INDEX, 'vocab:nihon', 3, { today: '2026-12-23' });
  assert.ok(st.srs['vocab:nihon']);
  assert.equal(st.stats.right, 1);
  assert.equal(st.activity['2026-12-23'], 1);

  restoreUndoSnapshot(st, undoSnapshot);
  assert.equal(st.srs['vocab:nihon'], undefined);
  assert.equal(st.stats.right, 0);
  assert.equal(st.activity['2026-12-23'], undefined);
});

test('isLeech, requeueAgain, and level/weak filtering work accurately', () => {
  const st = makeState();
  st.srs['vocab:nihon'] = normalizeSRSRecord({ id: 'vocab:nihon', reps: 0, lapses: 4, right: 2, wrong: 4, due: '2026-12-23', ease: 1.7, interval: 0 }, 'vocab:nihon', '2026-12-23');
  st.srs['vocab:n3_test'] = normalizeSRSRecord({ id: 'vocab:n3_test', reps: 1, lapses: 0, right: 1, wrong: 0, due: '2026-12-23', ease: 2.5, interval: 2 }, 'vocab:n3_test', '2026-12-23');
  assert.equal(isLeech(st.srs['vocab:nihon']), true);
  assert.equal(isLeech(st.srs['vocab:n3_test']), false);

  assert.equal(getDueItems(st, INDEX, { level: 'N3', today: '2026-12-23' }).length, 1);
  assert.equal(getDueItems(st, INDEX, { weakOnly: true, today: '2026-12-23' }).length, 1);

  const q = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
  const requeued = requeueAgain(q, 0, q[0]);
  assert.equal(requeued.length, 6);
  assert.equal(requeued[3].id, 'a');
});

test('getMasteredWordsSet is word-level (mastering 日本 does NOT mask 日 in 一日)', () => {
  const st = makeState();
  st.srs['vocab:nihon'] = normalizeSRSRecord({ id: 'vocab:nihon', reps: 4, interval: 14, ease: 2.5, lapses: 0 }, 'vocab:nihon', '2026-12-23');
  const set = getMasteredWordsSet(st, INDEX);
  assert.ok(set.has('日本'));
  assert.ok(!set.has('日'));
  assert.ok(!set.has('一日'));
});

test('normalizeSRSRecord seamlessly migrates legacy v3.0 fixed-level records', () => {
  const mig = normalizeSRSRecord({ level: 3, wrong: 1, right: 4 }, 'vocab:nihon', '2026-12-23');
  assert.equal(mig.reps, 3);
  assert.equal(mig.interval, 7);
  assert.equal(typeof mig.ease, 'number');
  assert.equal(mig.right, 4);
  assert.equal(mig.wrong, 1);
});
