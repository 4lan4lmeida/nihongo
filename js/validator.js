// Pure validator for course-data.json, readings-data.json, and conjugation-data.json.
// Shared between runtime diagnostics and Node unit tests.

import { RUBY_RE, normalizeJp, toPlain } from './utils.js';

export function validateCourse(course) {
  const errors = [];
  const seen = new Set();
  const taughtKana = new Set();
  const fixed = ['です', 'ください', 'を', 'か', 'は', 'ここ', '。', '、', '？'];
  let totalItems = 0;

  (course.lessons || []).forEach((lic) => {
    if (seen.has(lic.id)) errors.push(`ID de lição duplicado: ${lic.id}`);
    seen.add(lic.id);

    (lic.items || []).concat(lic.words || []).forEach((it) => {
      totalItems++;
      if (seen.has(it.id)) errors.push(`ID canônico duplicado: ${it.id}`);
      seen.add(it.id);
      const stripped = String(it.text || '').replace(RUBY_RE, '');
      if (/[{}|]/.test(stripped)) errors.push(`Furigana malformado em ${it.id}`);
      if (it.kind === 'kana') {
        if (!it.sound) errors.push(`Kana sem som: ${it.id}`);
        for (const ch of it.text) taughtKana.add(ch);
      } else if (!it.meaning) {
        errors.push(`Item sem significado: ${it.id}`);
      }
    });

    if (lic.kind === 'kana') {
      (lic.words || []).forEach((w) => {
        const p = toPlain(w.text);
        for (const ch of p) {
          if (!taughtKana.has(ch)) errors.push(`${lic.id}: palavra ${p} usa kana não ensinado (${ch})`);
        }
      });
      (lic.sentences || []).forEach((s) => {
        let rem = toPlain(s.text);
        fixed.forEach((f) => { rem = rem.split(f).join(''); });
        for (const ch of rem) {
          if (!taughtKana.has(ch)) errors.push(`${lic.id}: frase ${toPlain(s.text)} usa kana não ensinado (${ch})`);
        }
      });
    }

    (lic.sentences || []).forEach((s) => {
      const plain = toPlain(s.text);
      if ((s.blocks || []).join('') !== plain) errors.push(`${s.id}: blocos não reconstroem a frase.`);
      const c = s.cloze;
      if (!c) {
        errors.push(`${s.id}: cloze ausente.`);
        return;
      }
      if (toPlain((c.before || '') + (c.answer || '') + (c.after || '')) !== plain) {
        errors.push(`${s.id}: cloze não reconstrói a frase.`);
      }
      const ansNorm = normalizeJp(toPlain(c.answer));
      const dList = c.distractors || [];
      if (dList.some((d) => normalizeJp(toPlain(d)) === ansNorm)) {
        errors.push(`${s.id}: distrator contém a resposta.`);
      }
    });
  });

  return { errors, totalItems, totalLessons: (course.lessons || []).length };
}

export function validateReadings(readings) {
  const errors = [];
  const seen = new Set();
  (readings || []).forEach((doc) => {
    if (seen.has(doc.id)) errors.push(`ID de leitura duplicado: ${doc.id}`);
    seen.add(doc.id);
    if (!Array.isArray(doc.sentences) || doc.sentences.length === 0) {
      errors.push(`${doc.id}: sem frases.`);
    }
    (doc.sentences || []).forEach((s, idx) => {
      if (!Array.isArray(s.tokens) || s.tokens.length === 0) {
        errors.push(`${doc.id}#${idx}: sem tokens.`);
      }
    });
    const qs = doc.questions || [];
    if (qs.length < 2) errors.push(`${doc.id}: precisa de pelo menos 2 perguntas de compreensão.`);
    qs.forEach((q, qi) => {
      if (!q.q || !Array.isArray(q.options) || q.options.length !== 4) {
        errors.push(`${doc.id} Q${qi + 1}: precisa de exatamente 4 opções.`);
      }
      if (typeof q.answer !== 'number' || q.answer < 0 || q.answer >= (q.options || []).length) {
        errors.push(`${doc.id} Q${qi + 1}: índice de resposta inválido.`);
      }
    });
  });
  return { errors, totalReadings: (readings || []).length };
}

export function validateConjugationBank(bank) {
  const errors = [];
  const seen = new Set();
  const validFamilies = new Set(['godan', 'ichidan', 'irregular', 'i-adj', 'na-adj']);
  (bank || []).forEach((entry) => {
    if (seen.has(entry.id)) errors.push(`ID conjugação duplicado: ${entry.id}`);
    seen.add(entry.id);
    if (!validFamilies.has(entry.family)) errors.push(`${entry.id}: família inválida (${entry.family})`);
    if (!entry.dict || !entry.reading || !entry.meaning) errors.push(`${entry.id}: campos obrigatórios faltando`);
  });
  return { errors, totalEntries: (bank || []).length };
}

export function validateRoleplays(roleplays) {
  const errors = [];
  const seen = new Set();
  const validQualities = new Set(['natural', 'textbook', 'wrong']);
  (roleplays || []).forEach((sc) => {
    if (seen.has(sc.id)) errors.push(`ID de diálogo duplicado: ${sc.id}`);
    seen.add(sc.id);
    if (!Array.isArray(sc.turns) || sc.turns.length === 0) {
      errors.push(`${sc.id}: sem turnos.`);
    }
    (sc.turns || []).forEach((t, ti) => {
      if (!t.npc || !t.npc.natural || !t.npc.textbook || !t.npc.pt) {
        errors.push(`${sc.id}#${ti}: NPC incompleto.`);
      }
      if (!Array.isArray(t.options) || t.options.length !== 3) {
        errors.push(`${sc.id}#${ti}: precisa de exatamente 3 opções.`);
      }
      (t.options || []).forEach((op, oi) => {
        if (!validQualities.has(op.quality) || !op.plain || !op.feedback) {
          errors.push(`${sc.id}#${ti} opt#${oi}: opção inválida.`);
        }
      });
    });
  });
  return { errors, totalRoleplays: (roleplays || []).length };
}

export function validateStrokesOffline(strokesData, course) {
  const errors = [];
  const chars = (strokesData && strokesData.chars) || {};
  const keys = Object.keys(chars);
  if (!keys.length) errors.push('strokes-offline.json vazio.');
  (course && course.lessons ? course.lessons : []).forEach((lic) => {
    if (lic.kind !== 'kana' && lic.kind !== 'kanji') return;
    (lic.items || []).forEach((it) => {
      const ch = String(it.text || '').replace(RUBY_RE, '$1').trim();
      if (ch.length === 1 && !['っ', 'ッ', 'ー'].includes(ch)) {
        if (!Array.isArray(chars[ch]) || !chars[ch].length) {
          errors.push(`Traços offline ausentes para ${ch} (${lic.id}).`);
        }
      }
    });
  });
  return { errors, totalChars: keys.length };
}
