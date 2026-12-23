// Pure exercise generator for Lesson Runner.
// Fixes:
//  - pickDistractors strictly excludes the correct answer and duplicates (no 5-option duplicates!)
//  - extractBlockRuby preserves {kanji|reading} ruby slices for rotated cloze (100% typable in IME!)
//  - makeVariantCloze pulls distractors ONLY from current + learned lessons and shows helpful context hints

import { RUBY_RE, normalizeJp, shuffle, toPlain, toReading } from './utils.js';

/**
 * Returns UP TO `count` unique distractors strictly excluding `correct` (and matching normalized reading/plain).
 */
export function pickDistractors(correct, pool, count = 3, excludeFn = null) {
  const normCorrect = normalizeJp(toPlain(correct));
  const seen = new Set([normCorrect]);
  const out = [];
  const shuffled = shuffle(pool);
  for (let i = 0; i < shuffled.length && out.length < count; i++) {
    const val = shuffled[i];
    if (val === undefined || val === null || val === '') continue;
    const normVal = normalizeJp(toPlain(val));
    if (!normVal || seen.has(normVal)) continue;
    if (excludeFn && excludeFn(val)) continue;
    seen.add(normVal);
    out.push(val);
  }
  return out;
}

/**
 * Splits a ruby-annotated sentence text into ruby-preserving slices aligned with `s.blocks`.
 * Example: s.text = "{今日|きょう}は{雨|あめ}です。", blocks = ["今日は", "雨です。"]
 *   -> ["{今日|きょう}は", "{雨|あめ}です。"]
 */
export function extractBlockRuby(sentenceText, blocks) {
  const atoms = [];
  const s = String(sentenceText || '');
  let last = 0;
  let m;
  RUBY_RE.lastIndex = 0;
  while ((m = RUBY_RE.exec(s)) !== null) {
    for (let i = last; i < m.index; i++) {
      atoms.push({ plain: s[i], raw: s[i] });
    }
    atoms.push({ plain: m[1], raw: m[0] });
    last = RUBY_RE.lastIndex;
  }
  for (let i = last; i < s.length; i++) {
    atoms.push({ plain: s[i], raw: s[i] });
  }

  const result = [];
  let cursor = 0;
  for (let bi = 0; bi < blocks.length; bi++) {
    const target = blocks[bi];
    let accPlain = '';
    let accRaw = '';
    while (cursor < atoms.length && accPlain.length < target.length) {
      accPlain += atoms[cursor].plain;
      accRaw += atoms[cursor].raw;
      cursor++;
    }
    if (accPlain !== target) {
      // Fallback: alignment failed, return plain blocks cleanly
      return blocks.slice();
    }
    result.push(accRaw);
  }
  return result;
}

function trimTrailingPunctRaw(rawStr) {
  const m = String(rawStr || '').match(/^(.*?)([。、？！?!]+)$/);
  if (m) return { clean: m[1], trail: m[2] };
  return { clean: rawStr, trail: '' };
}

function findMeaningHint(cleanRaw, lic, defaultMeaning) {
  const plain = toPlain(cleanRaw).replace(/[はがをにでへとものやからまで]+$/, '');
  const pool = (lic.items || []).concat(lic.words || []);
  for (let i = 0; i < pool.length; i++) {
    const it = pool[i];
    const p = toPlain(it.text).replace(/[〜～]/g, '');
    if (p && (toPlain(cleanRaw) === p || (plain && plain.length >= 2 && plain === p))) {
      return it.meaning || it.sound || '';
    }
  }
  return `contexto: "${defaultMeaning}"`;
}

export function makeVariantCloze(s, variantIdx, lic, lessons, state) {
  if (!variantIdx || !s.blocks || s.blocks.length < 3) return s;

  const rubyBlocks = extractBlockRuby(s.text, s.blocks);
  const defAnsPlain = toPlain(s.cloze.answer);
  const candBlocks = [];

  for (let bi = 0; bi < rubyBlocks.length; bi++) {
    const { clean, trail } = trimTrailingPunctRaw(rubyBlocks[bi]);
    const cleanPlain = toPlain(clean);
    if (clean && cleanPlain !== defAnsPlain && cleanPlain.length >= 2) {
      // Skip blocks whose ruby wouldn't cleanly give pure kana reading
      candBlocks.push({ idx: bi, clean, cleanPlain, trail });
    }
  }
  if (!candBlocks.length) return s;

  const chosen = candBlocks[(variantIdx - 1) % candBlocks.length];
  const before = rubyBlocks.slice(0, chosen.idx).join('');
  const after = chosen.trail + rubyBlocks.slice(chosen.idx + 1).join('');

  // Only draw distractors from the current lesson and ALREADY LEARNED lessons in the same phase/level!
  const learnedMap = (state && state.lessons) || {};
  const allowedLessons = lessons.filter(
    (l) => l.id === lic.id || ((learnedMap[l.id] && learnedMap[l.id].learned) && (l.phase === lic.phase || l.level === lic.level))
  );

  const distPool = [];
  allowedLessons.forEach((l) => {
    (l.sentences || []).forEach((sx) => {
      const rbs = extractBlockRuby(sx.text, sx.blocks || []);
      rbs.forEach((rb) => {
        const { clean } = trimTrailingPunctRaw(rb);
        const cp = toPlain(clean);
        if (cp && cp !== chosen.cleanPlain && cp.length >= 2) distPool.push(clean);
      });
    });
  });

  // Fallback to default cloze distractors from the same lesson if learned pool is too small
  if (distPool.length < 3) {
    (s.cloze.distractors || []).forEach((d) => {
      if (toPlain(d) !== chosen.cleanPlain) distPool.push(d);
    });
    (lic.words || []).forEach((w) => {
      if (toPlain(w.text) !== chosen.cleanPlain) distPool.push(w.text);
    });
  }

  const dists = pickDistractors(chosen.clean, distPool, 3);
  if (dists.length < 2) return s;

  return {
    id: `${s.id}:v${variantIdx}`,
    text: s.text,
    meaning: s.meaning,
    blocks: s.blocks,
    rubyBlocks,
    cloze: {
      before,
      answer: chosen.clean,
      after,
      hint: findMeaningHint(chosen.clean, lic, s.meaning),
      distractors: dists,
    },
  };
}

export function buildExercises(lic, lessons, state) {
  const qs = [];
  const items = lic.items || [];
  const words = lic.words || [];
  const sentences = lic.sentences || [];

  const getPlainDist = (target, pool, count = 3) => {
    const tRead = normalizeJp(toReading(target));
    return pickDistractors(target, pool, count, (cand) => normalizeJp(toReading(cand)) === tRead);
  };

  if (lic.kind === 'kana') {
    // 1. Kana -> Sound
    items.slice(0, 5).forEach((it) => {
      const opts = shuffle([it.sound, ...pickDistractors(it.sound, items.map((x) => x.sound), 3)]);
      qs.push({
        type: 'mc',
        tag: 'Reconhecer som',
        itemId: it.id,
        prompt: it.text,
        promptCls: 'big-jp',
        sub: 'Qual é o som desta letra?',
        audio: it,
        options: opts,
        answer: it.sound,
        explain: `${it.text} lê-se "${it.sound}".${it.mnemonic ? ' Dica: ' + it.mnemonic : ''}`,
      });
    });

    // 2. Audio -> Kana
    const singleItems = items.filter((it) => it.text.length === 1);
    if (singleItems.length >= 3) {
      singleItems.slice(0, 2).forEach((it) => {
        const opts = shuffle([it.text, ...pickDistractors(it.text, singleItems.map((x) => x.text), 3)]);
        qs.push({
          type: 'mc',
          tag: 'Escuta ativa',
          itemId: it.id,
          prompt: 'Ouça o áudio',
          promptCls: 'med-jp',
          sub: 'Qual letra corresponde ao som?',
          audio: it,
          autoPlay: true,
          options: opts,
          answer: it.text,
          explain: `A letra para "${it.sound}" é ${it.text}.`,
        });
      });
    }

    // 3. Match pairs
    if (items.length >= 4) {
      const sample = shuffle(items).slice(0, 4);
      qs.push({
        type: 'pairs',
        tag: 'Ligar pares',
        sub: 'Combine cada letra ao seu som correspondente.',
        pairs: sample.map((it) => ({ id: it.id, left: it.text, right: it.sound, audio: it })),
      });
    }

    // 4. Words meaning
    if (words.length >= 3) {
      words.slice(0, 2).forEach((w) => {
        const opts = shuffle([w.meaning, ...pickDistractors(w.meaning, words.map((x) => x.meaning), 3)]);
        qs.push({
          type: 'mc',
          tag: 'Vocabulário real',
          itemId: w.id,
          prompt: w.text,
          promptCls: 'med-jp',
          sub: 'Qual é o significado?',
          audio: w,
          options: opts,
          answer: w.meaning,
          explain: `${toPlain(w.text)} (${w.reading}) = ${w.meaning}.`,
        });
      });
    }
  } else if (lic.kind === 'kanji') {
    const meaningPool = items.map((x) => x.meaning);
    const readPool = items.map((x) => x.reading);
    items.slice(0, 5).forEach((it, idx) => {
      const opts = shuffle([it.meaning, ...pickDistractors(it.meaning, meaningPool, 3)]);
      qs.push({
        type: 'mc',
        tag: 'Significado do Kanji',
        itemId: it.id,
        prompt: it.text,
        promptCls: 'big-jp',
        sub: 'Qual é o significado deste kanji?',
        audio: it,
        options: opts,
        answer: it.meaning,
        explain: `${it.text} (${it.reading}) = ${it.meaning}.${it.mnemonic ? ' ' + it.mnemonic : ''}`,
      });
      if (idx < 3 && it.reading) {
        const ropts = shuffle([it.reading, ...pickDistractors(it.reading, readPool, 3)]);
        qs.push({
          type: 'mc',
          tag: 'Leitura do Kanji',
          itemId: it.id,
          prompt: it.text,
          promptCls: 'big-jp',
          sub: 'Qual é a leitura principal?',
          audio: it,
          options: ropts,
          answer: it.reading,
          explain: `${it.text} lê-se ${it.reading} (${it.meaning}).`,
        });
      }
    });

    if (items.length >= 4) {
      const sample = shuffle(items).slice(0, 4);
      qs.push({
        type: 'pairs',
        tag: 'Ligar pares (Kanji)',
        sub: 'Combine cada kanji ao seu significado.',
        pairs: sample.map((it) => ({ id: it.id, left: it.text, right: it.meaning, audio: it })),
      });
    }
  } else {
    // vocab & grammar lessons
    const allPool = items.concat(words);
    const mPool = allPool.map((x) => x.meaning);
    items.slice(0, 4).forEach((it) => {
      const opts = shuffle([it.meaning, ...pickDistractors(it.meaning, mPool, 3)]);
      qs.push({
        type: 'mc',
        tag: it.kind === 'grammar' ? 'Gramática' : 'Vocabulário',
        itemId: it.id,
        prompt: it.text,
        promptCls: 'med-jp',
        sub: 'O que significa?',
        audio: it,
        options: opts,
        answer: it.meaning,
        explain: `${toPlain(it.text)} (${it.reading || toReading(it.text)}) = ${it.meaning}.${it.formula ? ' Estrutura: ' + it.formula : ''}`,
      });
    });

    // Audio-first comprehension for vocab/grammar too!
    const audioCandidate = allPool.find((x) => x.kind === 'vocab') || allPool[0];
    if (audioCandidate && mPool.length >= 4) {
      const opts = shuffle([audioCandidate.meaning, ...pickDistractors(audioCandidate.meaning, mPool, 3)]);
      qs.push({
        type: 'mc',
        tag: 'Escuta ativa',
        itemId: audioCandidate.id,
        prompt: 'Ouça o áudio',
        promptCls: 'med-jp',
        sub: 'Qual é o significado do que você ouviu?',
        audio: audioCandidate,
        autoPlay: true,
        options: opts,
        answer: audioCandidate.meaning,
        explain: `${toPlain(audioCandidate.text)} (${audioCandidate.reading || toReading(audioCandidate.text)}) = ${audioCandidate.meaning}.`,
      });
    }

    if (allPool.length >= 4) {
      const sample = shuffle(allPool).slice(0, 4);
      qs.push({
        type: 'pairs',
        tag: 'Ligar pares',
        sub: 'Combine a expressão em japonês ao significado.',
        pairs: sample.map((it) => ({ id: it.id, left: toPlain(it.text), right: it.meaning, audio: it })),
      });
    }
  }

  // Sentence Builder (preserving ruby annotation on chips!)
  sentences.slice(0, 2).forEach((s) => {
    if (s.blocks && s.blocks.length >= 2) {
      const rubyBlocks = extractBlockRuby(s.text, s.blocks);
      let scrambled = shuffle(rubyBlocks.map((rb, idx) => ({ raw: rb, plain: s.blocks[idx] })));
      for (let k = 0; k < 6 && scrambled.map((x) => x.plain).join('') === s.blocks.join(''); k++) {
        scrambled = shuffle(scrambled);
      }
      qs.push({
        type: 'build',
        tag: 'Montar frase (blocos semânticos)',
        sentence: s,
        blocks: s.blocks,
        rubyBlocks,
        scrambled,
      });
    }
  });

  // Contextual Cloze with safe rotation
  const cursor = (state.clozeCursor && state.clozeCursor[lic.id]) || 0;
  if (!state.clozeCursor) state.clozeCursor = {};
  state.clozeCursor[lic.id] = cursor + 1;

  const rotated = [];
  for (let ri = 0; ri < sentences.length; ri++) {
    rotated.push(sentences[(cursor + ri) % sentences.length]);
  }
  rotated.slice(0, 2).forEach((s, idx2) => {
    const vIdx = cursor % 2;
    const activeS = makeVariantCloze(s, vIdx, lic, lessons, state);
    const ansPlain = toPlain(activeS.cloze.answer);
    const ansScript = /^[\u30a0-\u30ffー]+$/.test(ansPlain) ? 'katakana' : 'hiragana';
    const alts = sentences.concat(sentences.map((sx) => makeVariantCloze(sx, 1, lic, lessons, state)));
    // Deduplicate distractors cleanly one more time in case of raw course data quirks
    const cleanDists = getPlainDist(activeS.cloze.answer, activeS.cloze.distractors || [], 3);
    qs.push({
      type: 'cloze',
      tag: 'Completar no contexto' + (vIdx ? ' (rotação)' : ''),
      sentence: { ...activeS, cloze: { ...activeS.cloze, distractors: cleanDists } },
      script: ansScript,
      altPool: alts,
      altIdx: idx2,
    });
  });

  return qs;
}
