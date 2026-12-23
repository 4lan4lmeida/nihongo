import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { convertRomaji, matchReadingAnswer } from '../../js/ime.js';
import { toPlain, toReading } from '../../js/utils.js';

const course = JSON.parse(fs.readFileSync(new URL('../../data/course-data.json', import.meta.url), 'utf-8'));

test('convertRomaji supports long vowels (-), extended katakana/hiragana, tch, and small kana prefixes', () => {
  assert.equal(convertRomaji('ko-hi-', 'katakana', true), 'コーヒー');
  assert.equal(convertRomaji('ke-ki', 'hiragana', true), 'けーき');
  assert.equal(convertRomaji('chekkuin', 'katakana', true), 'チェックイン');
  assert.equal(convertRomaji('shesu', 'katakana', true), 'シェス');
  assert.equal(convertRomaji('jetto', 'katakana', true), 'ジェット');
  assert.equal(convertRomaji('matcha', 'hiragana', true), 'まっちゃ');
  assert.equal(convertRomaji('fuxa', 'hiragana', true), 'ふぁ');
  assert.equal(convertRomaji('tsaa', 'katakana', true), 'ツァア');
  assert.equal(convertRomaji('va', 'katakana', true), 'ヴァ');
  assert.equal(convertRomaji('nihon', 'hiragana', true), 'にほん');
  assert.equal(convertRomaji("kan'i", 'hiragana', true), 'かんい');
});

test('matchReadingAnswer accepts トイレはどこですか and mixed katakana/hiragana items without infinite loop', () => {
  const res1 = matchReadingAnswer('toirehadokodesuka', 'トイレはどこですか', 'トイレはどこですか', 'mixed');
  assert.equal(res1.ok, true);
  assert.equal(res1.wrongScript, false);

  const res2 = matchReadingAnswer('chekkuin', 'チェックイン', 'チェックイン', 'katakana');
  assert.equal(res2.ok, true);

  // Wrong script on pure katakana still triggers soft warning
  const res3 = matchReadingAnswer('ちぇっくいん', 'チェックイン', 'チェックイン', 'katakana');
  assert.equal(res3.ok, false);
  assert.equal(res3.wrongScript, true);

  // Native kanji input passes
  const res4 = matchReadingAnswer('食べる', '食べる', 'たべる', 'mixed');
  assert.equal(res4.ok, true);
});

test('every vocab item with reading in course-data.json matches its own reading via matchReadingAnswer', () => {
  let checked = 0;
  for (const lic of course.lessons) {
    for (const it of [...(lic.items || []), ...(lic.words || [])]) {
      if (it.kind !== 'vocab' || !it.reading) continue;
      const script = it.script === 'katakana' ? 'katakana' : it.script === 'hiragana' ? 'hiragana' : 'mixed';
      const firstReading = String(it.reading).split('/')[0].replace(/[（()）〜＿\s]/g, '');
      if (!firstReading) continue;
      const res = matchReadingAnswer(firstReading, toPlain(it.text), firstReading, script);
      assert.equal(res.ok, true, `Failed matchReadingAnswer on ${it.id} (${it.text} / ${firstReading})`);
      checked++;
    }
  }
  assert.ok(checked > 500, `Expected >500 vocab checks, got ${checked}`);
});

test('every default cloze answer matches cleanly via reading or exact plain text', () => {
  let checked = 0;
  for (const lic of course.lessons) {
    for (const s of lic.sentences || []) {
      const ansPlain = toPlain(s.cloze.answer);
      const ansRead = toReading(s.cloze.answer);
      const script = /^[\u30a0-\u30ffー]+$/.test(ansPlain) ? 'katakana' : 'hiragana';
      const res = matchReadingAnswer(ansRead, ansPlain, ansRead, script);
      assert.equal(res.ok, true, `Failed default cloze on ${s.id}: ${ansPlain} / ${ansRead}`);
      checked++;
    }
  }
  assert.ok(checked >= 250);
});
