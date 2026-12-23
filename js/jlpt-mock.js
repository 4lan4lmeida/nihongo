// Pure Timed JLPT Mock Exam Builder & Sectional Grader (HeyJapan-inspired, N5-N1, zero paywall).

import { CONJUGATION_FORMS, conjugate, explainConjugation, generateConjugationDistractors } from './conjugation.js';
import { pickDistractors } from './exercises.js';
import { normalizeJp, shuffle, toPlain, toReading, todayISO } from './utils.js';

export const JLPT_SECTIONS = [
  { id: 'vocab', label: 'Vocabulário & Kanji' },
  { id: 'grammar', label: 'Gramática & Conjugação' },
  { id: 'reading', label: 'Leitura' },
  { id: 'listen', label: 'Escuta' },
];

const ADJACENT_LEVELS = {
  N5: ['N5', 'N4'],
  N4: ['N4', 'N5', 'N3'],
  N3: ['N3', 'N4', 'N2'],
  N2: ['N2', 'N3', 'N1'],
  N1: ['N1', 'N2', 'N3'],
};

function makeMC(section, prompt, options, answerText, explanation, extras = {}) {
  const cleanDists = pickDistractors(answerText, options.filter((o) => normalizeJp(toPlain(o)) !== normalizeJp(toPlain(answerText))), 3);
  if (cleanDists.length < 3) return null;
  const finalOpts = shuffle([answerText, ...cleanDists]);
  return {
    section,
    prompt,
    options: finalOpts,
    answerIndex: finalOpts.indexOf(answerText),
    answerText,
    explanation,
    ...extras,
  };
}

function getLevelItems(course, level, filterFn) {
  const exact = course.lessons
    .filter((l) => l.level === level)
    .flatMap((l) => (l.items || []).concat(l.words || []))
    .filter(filterFn);
  if (exact.length >= 12) return exact;
  const adj = ADJACENT_LEVELS[level] || [level];
  return course.lessons
    .filter((l) => adj.includes(l.level))
    .flatMap((l) => (l.items || []).concat(l.words || []))
    .filter(filterFn);
}

/**
 * Builds a balanced JLPT mock exam (mini = 12Q / 8min; full = 24Q / 18min)
 * with strictly 4 unique options per question and homophone-free listening items.
 */
export function buildJLPTExam(level, course, readings, conjBank, lengthMode = 'mini') {
  const perSection = lengthMode === 'full' ? 6 : 3;
  const timeSec = lengthMode === 'full' ? 1080 : 480;
  const questions = [];

  // 1. Vocab & Kanji
  const vocabPool = getLevelItems(course, level, (it) => (it.kind === 'vocab' || it.kind === 'kanji') && it.meaning);
  const meaningPool = vocabPool.map((it) => it.meaning);
  const shuffledVocab = shuffle(vocabPool);
  let vAdded = 0;
  for (let i = 0; i < shuffledVocab.length && vAdded < perSection; i++) {
    const it = shuffledVocab[i];
    const q = makeMC(
      'vocab',
      `Qual é o significado de「${toPlain(it.text)}」?`,
      meaningPool,
      it.meaning,
      `${toPlain(it.text)} (${it.reading || toReading(it.text)}) = ${it.meaning}.`,
      { itemId: it.id, jpFocus: toPlain(it.text), audio: it }
    );
    if (q) {
      questions.push(q);
      vAdded++;
    }
  }

  // 2. Grammar & Conjugation
  let gAdded = 0;
  const canConj = ['N5', 'N4', 'N3'].includes(level);
  const conjTarget = canConj ? Math.ceil(perSection / 2) : 0;
  if (conjTarget > 0) {
    const cPool = shuffle((conjBank || []).filter((e) => e.level === level));
    for (let i = 0; i < cPool.length && gAdded < conjTarget; i++) {
      const entry = cPool[i];
      const forms = CONJUGATION_FORMS.filter((f) => f.families.includes(entry.family));
      const form = forms[Math.floor(Math.random() * forms.length)];
      if (!form) continue;
      const ans = conjugate(entry, form.id);
      const dists = generateConjugationDistractors(entry, form.id, ans);
      const q = makeMC(
        'grammar',
        `Conjugue「${entry.dict}」(${entry.meaning}) na forma ${form.label}:`,
        dists,
        ans.kanji,
        explainConjugation(entry, form.id),
        { jpFocus: entry.dict }
      );
      if (q) {
        questions.push(q);
        gAdded++;
      }
    }
  }

  const clozeSents = shuffle(
    course.lessons
      .filter((l) => l.level === level)
      .flatMap((l) => l.sentences || [])
      .filter((s) => s.cloze && s.cloze.answer && (s.cloze.distractors || []).length >= 2)
  );
  for (let i = 0; i < clozeSents.length && gAdded < perSection; i++) {
    const s = clozeSents[i];
    const ansPlain = toPlain(s.cloze.answer);
    const poolDists = s.cloze.distractors.map((d) => toPlain(d));
    const q = makeMC(
      'grammar',
      `Complete a frase (${s.meaning}):\n${toPlain(s.cloze.before)} ＿＿ ${toPlain(s.cloze.after)}`,
      poolDists,
      ansPlain,
      `Frase completa: ${toPlain(s.text)} (${s.meaning}).`,
      { jpFocus: toPlain(s.cloze.before) + '＿＿' + toPlain(s.cloze.after), audio: s.text }
    );
    if (q) {
      questions.push(q);
      gAdded++;
    }
  }

  // Fallback grammar items if level had fewer cloze sentences
  if (gAdded < perSection) {
    const gramPool = getLevelItems(course, level, (it) => it.kind === 'grammar' && it.meaning);
    const gMeanings = gramPool.map((it) => it.meaning);
    const sg = shuffle(gramPool);
    for (let i = 0; i < sg.length && gAdded < perSection; i++) {
      const it = sg[i];
      const q = makeMC(
        'grammar',
        `Qual é o uso/sentido de「${toPlain(it.text)}」?`,
        gMeanings,
        it.meaning,
        `${toPlain(it.text)}: ${it.meaning}.${it.formula ? ' Estrutura: ' + it.formula : ''}`,
        { itemId: it.id, jpFocus: toPlain(it.text) }
      );
      if (q) {
        questions.push(q);
        gAdded++;
      }
    }
  }

  // 3. Reading Comprehension
  const adj = ADJACENT_LEVELS[level] || [level];
  const readingOrder = [
    ...shuffle((readings || []).filter((r) => r.level === level)),
    ...shuffle((readings || []).filter((r) => r.level !== level && adj.includes(r.level))),
  ];
  let rAdded = 0;
  for (let i = 0; i < readingOrder.length && rAdded < perSection; i++) {
    const doc = readingOrder[i];
    const passage = doc.sentences.map((s) => s.tokens.map((t) => t[0]).join('')).join(' ');
    for (let qi = 0; qi < (doc.questions || []).length && rAdded < perSection; qi++) {
      const qObj = doc.questions[qi];
      const ansTxt = qObj.options[qObj.answer];
      const finalOpts = shuffle(qObj.options.slice());
      questions.push({
        section: 'reading',
        prompt: qObj.q,
        passage,
        passageTitle: `${doc.level} · ${doc.title}`,
        options: finalOpts,
        answerIndex: finalOpts.indexOf(ansTxt),
        answerText: ansTxt,
        explanation: qObj.explanation,
      });
      rAdded++;
    }
  }

  // 4. Listening Comprehension (strictly homophone-free!)
  const listenPool = shuffle(
    getLevelItems(course, level, (it) => (it.kind === 'vocab' || (it.kind === 'kana' && it.text.length === 1)) && (it.meaning || it.sound))
  );
  let lAdded = 0;
  for (let i = 0; i < listenPool.length && lAdded < perSection; i++) {
    const target = listenPool[i];
    const tRead = normalizeJp(toReading(target.audio || target.reading || target.text));
    const tPlain = normalizeJp(toPlain(target.text));
    const ansLabel = target.kind === 'kana' ? target.text : target.meaning;
    const dists = listenPool
      .filter((x) => {
        if (x.id === target.id) return false;
        const r = normalizeJp(toReading(x.audio || x.reading || x.text));
        const p = normalizeJp(toPlain(x.text));
        return r !== tRead && p !== tPlain;
      })
      .map((x) => (x.kind === 'kana' ? x.text : x.meaning));
    const q = makeMC(
      'listen',
      'Ouça o áudio e escolha a opção correta:',
      dists,
      ansLabel,
      `Áudio: ${toPlain(target.text)} (${target.reading || target.sound || ''}) — ${target.meaning || target.sound}.`,
      { itemId: target.id, audio: target, isListening: true }
    );
    if (q) {
      questions.push(q);
      lAdded++;
    }
  }

  return {
    id: `mock:${level}:${lengthMode}:${Date.now()}`,
    level,
    lengthMode,
    timeSec,
    questions,
  };
}

export function gradeJLPTExam(exam, selectedIndices) {
  const sections = {};
  JLPT_SECTIONS.forEach((sec) => {
    sections[sec.id] = { id: sec.id, label: sec.label, right: 0, total: 0 };
  });

  let right = 0;
  const mistakes = [];

  (exam.questions || []).forEach((q, idx) => {
    const chosen = selectedIndices[idx];
    const ok = chosen === q.answerIndex;
    sections[q.section].total++;
    if (ok) {
      right++;
      sections[q.section].right++;
    } else {
      mistakes.push({
        idx,
        section: q.section,
        prompt: q.prompt,
        chosenText: chosen != null && chosen >= 0 ? q.options[chosen] : '(sem resposta)',
        answerText: q.answerText,
        explanation: q.explanation,
        itemId: q.itemId || null,
      });
    }
  });

  const sectionList = JLPT_SECTIONS.map((s) => {
    const slot = sections[s.id];
    const pct = slot.total ? Math.round((slot.right / slot.total) * 100) : 0;
    return { ...slot, pct, passed: slot.total === 0 || pct >= 35 };
  });

  const total = (exam.questions || []).length;
  const pct = total ? Math.round((right / total) * 100) : 0;
  const allSectionsPassed = sectionList.every((s) => s.passed);
  const passed = pct >= 60 && allSectionsPassed;

  return { right, total, pct, passed, allSectionsPassed, sections: sectionList, mistakes };
}

export function recordMockAttempt(state, level, lengthMode, result, today = todayISO()) {
  if (!Array.isArray(state.mockHistory)) state.mockHistory = [];
  state.mockHistory.unshift({
    level,
    lengthMode,
    right: result.right,
    total: result.total,
    pct: result.pct,
    passed: result.passed,
    date: today,
  });
  state.mockHistory = state.mockHistory.slice(0, 20);
  state.stats.right = (state.stats.right || 0) + result.right;
  state.stats.wrong = (state.stats.wrong || 0) + (result.total - result.right);
  state.activity[today] = (state.activity[today] || 0) + Math.max(1, result.total);
}
