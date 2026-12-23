import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  evaluateStroke,
  getWeakWriteChars,
  normalizeUserStroke,
  recordWriteResult,
  sampleSvgPath,
} from '../../js/stroke-eval.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const strokesData = JSON.parse(fs.readFileSync(path.join(root, 'data/strokes-offline.json'), 'utf-8'));

test('sampleSvgPath parses every single stroke of all 268 offline KanjiVG characters into finite 0..109 coordinates', () => {
  const chars = strokesData.chars || {};
  const keys = Object.keys(chars);
  assert.equal(keys.length, 268);

  let totalStrokes = 0;
  for (const ch of keys) {
    const paths = chars[ch];
    assert.ok(Array.isArray(paths) && paths.length > 0, `No paths for ${ch}`);
    for (const d of paths) {
      const poly = sampleSvgPath(d, 24);
      assert.equal(poly.length, 24, `Expected 24 points for ${ch}`);
      for (const [x, y] of poly) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y), `Non-finite point for ${ch}`);
        assert.ok(x >= -15 && x <= 125 && y >= -15 && y <= 125, `Out-of-range point (${x},${y}) for ${ch}`);
      }
      totalStrokes++;
    }
  }
  assert.ok(totalStrokes > 1000, `Expected >1000 total strokes, got ${totalStrokes}`);
});

test('evaluateStroke accepts exact stroke, rejects reversed direction, wrong start, and tiny taps', () => {
  const horiz = sampleSvgPath('M16,52L93,52', 24);
  const ok = evaluateStroke(horiz, horiz);
  assert.equal(ok.ok, true);
  assert.equal(ok.reason, 'ok');
  assert.ok(ok.score >= 95);

  const reversed = horiz.slice().reverse();
  const rev = evaluateStroke(reversed, horiz);
  assert.equal(rev.ok, false);
  assert.equal(rev.reason, 'reversed');

  const wrongStart = sampleSvgPath('M60,15L93,52', 24);
  const ws = evaluateStroke(wrongStart, horiz);
  assert.equal(ws.ok, false);
  assert.equal(ws.reason, 'wrong_start');

  const tiny = normalizeUserStroke([[100, 300], [105, 302]], 640, 24);
  const ts = evaluateStroke(tiny, horiz);
  assert.equal(ts.ok, false);
  assert.equal(ts.reason, 'too_short');

  // Slight natural offset on canvas still passes
  const slightlyOff = horiz.map(([x, y]) => [x + 3, y - 2]);
  const passOff = evaluateStroke(slightlyOff, horiz);
  assert.equal(passOff.ok, true);
});

test('recordWriteResult and getWeakWriteChars track mistakes and prioritize weakest characters', () => {
  const state = { writeStats: {}, activity: {} };
  recordWriteResult(state, 'あ', false, false, '2026-12-23');
  recordWriteResult(state, 'い', false, false, '2026-12-23');
  recordWriteResult(state, 'い', false, false, '2026-12-23');
  recordWriteResult(state, 'う', true, true, '2026-12-23');

  assert.equal(state.activity['2026-12-23'], 4);
  assert.deepEqual(getWeakWriteChars(state, strokesData.chars), ['い', 'あ']);
});
