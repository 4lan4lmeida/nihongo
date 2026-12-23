import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  CONJUGATION_FORMS,
  conjugate,
  explainConjugation,
  generateConjugationDistractors,
  pickNextConjugationPrompt,
  recordConjugationResult,
} from '../../js/conjugation.js';

const bank = JSON.parse(fs.readFileSync(new URL('../../data/conjugation-data.json', import.meta.url), 'utf-8'));
const byId = Object.fromEntries(bank.map((e) => [e.id, e]));

test('conjugate handles all Godan endings, exceptions (行く, ある), and -iru/-eru traps', () => {
  assert.equal(conjugate(byId['cj:kau'], 'te').kanji, '買って');
  assert.equal(conjugate(byId['cj:kau'], 'nai').kanji, '買わない');
  assert.equal(conjugate(byId['cj:matsu'], 'te').kanji, '待って');
  assert.equal(conjugate(byId['cj:yomu'], 'te').kanji, '読んで');
  assert.equal(conjugate(byId['cj:asobu'], 'ta').kanji, '遊んだ');
  assert.equal(conjugate(byId['cj:shinu'], 'ta').kanji, '死んだ');
  assert.equal(conjugate(byId['cj:kaku'], 'te').kanji, '書いて');
  assert.equal(conjugate(byId['cj:oyogu'], 'te').kanji, '泳いで');
  assert.equal(conjugate(byId['cj:hanasu'], 'te').kanji, '話して');
  assert.equal(conjugate(byId['cj:iku'], 'te').kanji, '行って');
  assert.equal(conjugate(byId['cj:iku'], 'ta').kanji, '行った');
  assert.equal(conjugate(byId['cj:aru'], 'nai').kanji, 'ない');
  assert.equal(conjugate(byId['cj:kaeru'], 'nai').kanji, '帰らない');
  assert.equal(conjugate(byId['cj:kaeru'], 'te').kanji, '帰って');
  assert.equal(conjugate(byId['cj:hashiru'], 'masu').kanji, '走ります');
  assert.equal(conjugate(byId['cj:kaku'], 'potential').kanji, '書ける');
  assert.equal(conjugate(byId['cj:kaku'], 'volitional').kanji, '書こう');
  assert.equal(conjugate(byId['cj:yomu'], 'passive').kanji, '読まれる');
  assert.equal(conjugate(byId['cj:nomu'], 'causative').kanji, '飲ませる');
  assert.equal(conjugate(byId['cj:hanasu'], 'conditional').kanji, '話せば');
});

test('conjugate handles Ichidan, Irregulars (する/来る), い-adj (incl. いい), and な-adj', () => {
  assert.equal(conjugate(byId['cj:taberu'], 'te').kanji, '食べて');
  assert.equal(conjugate(byId['cj:taberu'], 'potential').kanji, '食べられる');
  assert.equal(conjugate(byId['cj:taberu'], 'volitional').kanji, '食べよう');
  assert.equal(conjugate(byId['cj:suru'], 'potential').kanji, 'できる');
  assert.equal(conjugate(byId['cj:benkyousuru'], 'nai').kanji, '勉強しない');
  assert.equal(conjugate(byId['cj:kuru'], 'nai').reading, 'こない');
  assert.equal(conjugate(byId['cj:kuru'], 'masu').reading, 'きます');
  assert.equal(conjugate(byId['cj:kuru'], 'conditional').reading, 'くれば');
  assert.equal(conjugate(byId['cj:takai'], 'nai').kanji, '高くない');
  assert.equal(conjugate(byId['cj:takai'], 'ta').kanji, '高かった');
  assert.equal(conjugate(byId['cj:ii'], 'nai').kanji, 'よくない');
  assert.equal(conjugate(byId['cj:ii'], 'te').kanji, 'よくて');
  assert.equal(conjugate(byId['cj:shizuka'], 'nai').kanji, '静かじゃない');
  assert.equal(conjugate(byId['cj:shizuka'], 'conditional').kanji, '静かなら');
});

test('every conjugation entry produces 3 unique non-matching trap distractors and a clear explanation', () => {
  for (const entry of bank) {
    for (const form of CONJUGATION_FORMS) {
      if (!form.families.includes(entry.family)) continue;
      const ans = conjugate(entry, form.id);
      const dists = generateConjugationDistractors(entry, form.id, ans);
      assert.equal(dists.length, 3, `Expected 3 distractors for ${entry.id}:${form.id}, got ${dists}`);
      assert.ok(!dists.includes(ans.kanji), `Distractor duplicates answer for ${entry.id}:${form.id}`);
      assert.equal(new Set(dists).size, 3, `Duplicate distractors for ${entry.id}:${form.id}`);
      const exp = explainConjugation(entry, form.id);
      assert.ok(exp && exp.includes(ans.kanji), `Missing explanation on ${entry.id}:${form.id}`);
    }
  }
});

test('recordConjugationResult and pickNextConjugationPrompt track accuracy and produce valid prompts', () => {
  const st = { conjStats: {}, stats: { right: 0, wrong: 0 }, activity: {} };
  recordConjugationResult(st, byId['cj:kau'], 'te', false, '2026-12-23');
  assert.equal(st.conjStats['godan:te'].wrong, 1);
  const p = pickNextConjugationPrompt(bank, st, { level: 'N5', family: 'godan', form: 'te' });
  assert.ok(p && p.options.length === 4 && p.options.includes(p.answer.kanji));
});
