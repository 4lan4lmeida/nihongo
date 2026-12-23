import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildRoleplaySRSItem,
  scoreRoleplayChoice,
  summarizeRoleplayRun,
} from '../../js/roleplay.js';
import { validateRoleplays } from '../../js/validator.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const roleplays = JSON.parse(fs.readFileSync(path.join(root, 'data/roleplay-data.json'), 'utf-8'));

test('roleplay-data.json passes validateRoleplays with 10 scenarios (2 per JLPT level)', () => {
  const res = validateRoleplays(roleplays);
  assert.deepEqual(res.errors, []);
  assert.equal(res.totalRoleplays, 10);

  const byLevel = {};
  for (const sc of roleplays) {
    byLevel[sc.level] = (byLevel[sc.level] || 0) + 1;
    assert.equal(sc.turns.length, 4, `Expected 4 turns in ${sc.id}`);
  }
  for (const lv of ['N5', 'N4', 'N3', 'N2', 'N1']) {
    assert.equal(byLevel[lv], 2, `Expected 2 scenarios for ${lv}`);
  }
});

test('scoreRoleplayChoice and summarizeRoleplayRun compute scores and badges accurately', () => {
  assert.equal(scoreRoleplayChoice({ quality: 'natural' }), 2);
  assert.equal(scoreRoleplayChoice({ quality: 'textbook' }), 1);
  assert.equal(scoreRoleplayChoice({ quality: 'wrong' }), 0);
  assert.equal(scoreRoleplayChoice(null), 0);

  const sc = roleplays[0];
  const allNatural = summarizeRoleplayRun(sc, sc.turns.map(() => ({ quality: 'natural' })));
  assert.equal(allNatural.pct, 100);
  assert.equal(allNatural.naturalCount, 4);
  assert.equal(allNatural.badge, 'Fala natural');

  const mixed = summarizeRoleplayRun(sc, [
    { quality: 'natural' },
    { quality: 'textbook' },
    { quality: 'textbook' },
    { quality: 'wrong' },
  ]);
  assert.equal(mixed.score, 4);
  assert.equal(mixed.maxScore, 8);
  assert.equal(mixed.pct, 50);
  assert.equal(mixed.textbookCount, 2);
  assert.equal(mixed.wrongCount, 1);
  assert.equal(mixed.badge, 'Continue praticando');
});

test('buildRoleplaySRSItem generates a valid custom SRS item for natural NPC phrase', () => {
  const sc = roleplays[0];
  const item = buildRoleplaySRSItem(sc, 0);
  assert.ok(item);
  assert.equal(item.id, `custom:rp:${sc.id}:0`);
  assert.equal(item.level, sc.level);
  assert.ok(item.text && item.reading && item.meaning);
  assert.equal(buildRoleplaySRSItem(sc, 99), null);
});
