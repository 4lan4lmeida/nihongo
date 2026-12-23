// Pure algorithmic Japanese Conjugation Engine + adaptive weakness weighting + smart error-trap distractors.

import { shuffle, todayISO } from './utils.js';

export const CONJUGATION_FORMS = [
  { id: 'masu', label: 'Polida (〜ます)', level: 'N5', families: ['godan', 'ichidan', 'irregular'] },
  { id: 'te', label: 'Forma 〜て', level: 'N5', families: ['godan', 'ichidan', 'irregular', 'i-adj', 'na-adj'] },
  { id: 'ta', label: 'Passado simples (〜た)', level: 'N5', families: ['godan', 'ichidan', 'irregular', 'i-adj', 'na-adj'] },
  { id: 'nai', label: 'Negativa simples (〜ない)', level: 'N5', families: ['godan', 'ichidan', 'irregular', 'i-adj', 'na-adj'] },
  { id: 'potential', label: 'Potencial (pode fazer)', level: 'N4', families: ['godan', 'ichidan', 'irregular'] },
  { id: 'volitional', label: 'Volitiva (vamos fazer)', level: 'N4', families: ['godan', 'ichidan', 'irregular'] },
  { id: 'passive', label: 'Passiva (〜れる/られる)', level: 'N4', families: ['godan', 'ichidan', 'irregular'] },
  { id: 'causative', label: 'Causativa (〜せる/させる)', level: 'N4', families: ['godan', 'ichidan', 'irregular'] },
  { id: 'conditional', label: 'Condicional (〜ば/なら)', level: 'N3', families: ['godan', 'ichidan', 'irregular', 'i-adj', 'na-adj'] },
];

const GODAN_I = { う: 'い', つ: 'ち', る: 'り', む: 'み', ぶ: 'び', ぬ: 'に', く: 'き', ぐ: 'ぎ', す: 'し' };
const GODAN_A = { う: 'わ', つ: 'た', る: 'ら', む: 'ま', ぶ: 'ば', ぬ: 'な', く: 'か', ぐ: 'が', す: 'さ' };
const GODAN_E = { う: 'え', つ: 'て', る: 'れ', む: 'め', ぶ: 'べ', ぬ: 'ね', く: 'け', ぐ: 'げ', す: 'せ' };
const GODAN_O = { う: 'お', つ: 'と', る: 'ろ', む: 'も', ぶ: 'ぼ', ぬ: 'の', く: 'こ', ぐ: 'ご', す: 'そ' };
const GODAN_TE = { う: 'って', つ: 'って', る: 'って', む: 'んで', ぶ: 'んで', ぬ: 'んで', く: 'いて', ぐ: 'いで', す: 'して' };
const GODAN_TA = { う: 'った', つ: 'った', る: 'った', む: 'んだ', ぶ: 'んだ', ぬ: 'んだ', く: 'いた', ぐ: 'いだ', す: 'した' };

function stripLast(str, n = 1) {
  return str.slice(0, str.length - n);
}

function makeRes(kanji, reading) {
  return { kanji, reading };
}

/**
 * Computes exact Japanese conjugation for Godan, Ichidan, Irregular (する/来る), い-adj, and な-adj.
 */
export function conjugate(entry, formId) {
  const { dict, reading, family, special } = entry;

  if (family === 'irregular') {
    if (special === 'kuru') {
      const k = {
        masu: makeRes('来ます', 'きます'),
        te: makeRes('来て', 'きて'),
        ta: makeRes('来た', 'きた'),
        nai: makeRes('来ない', 'こない'),
        potential: makeRes('来られる', 'こられる'),
        volitional: makeRes('来よう', 'こよう'),
        passive: makeRes('来られる', 'こられる'),
        causative: makeRes('来させる', 'こさせる'),
        conditional: makeRes('来れば', 'くれば'),
      };
      return k[formId] || makeRes(dict, reading);
    }
    // する and ~する compounds
    const stemK = stripLast(dict, 2);
    const stemR = stripLast(reading, 2);
    const s = {
      masu: makeRes(`${stemK}します`, `${stemR}します`),
      te: makeRes(`${stemK}して`, `${stemR}して`),
      ta: makeRes(`${stemK}した`, `${stemR}した`),
      nai: makeRes(`${stemK}しない`, `${stemR}しない`),
      potential: makeRes(`${stemK}できる`, `${stemR}できる`),
      volitional: makeRes(`${stemK}しよう`, `${stemR}しよう`),
      passive: makeRes(`${stemK}される`, `${stemR}される`),
      causative: makeRes(`${stemK}させる`, `${stemR}させる`),
      conditional: makeRes(`${stemK}すれば`, `${stemR}すれば`),
    };
    return s[formId] || makeRes(dict, reading);
  }

  if (family === 'ichidan') {
    const stemK = stripLast(dict, 1);
    const stemR = stripLast(reading, 1);
    const map = {
      masu: makeRes(`${stemK}ます`, `${stemR}ます`),
      te: makeRes(`${stemK}て`, `${stemR}て`),
      ta: makeRes(`${stemK}た`, `${stemR}た`),
      nai: makeRes(`${stemK}ない`, `${stemR}ない`),
      potential: makeRes(`${stemK}られる`, `${stemR}られる`),
      volitional: makeRes(`${stemK}よう`, `${stemR}よう`),
      passive: makeRes(`${stemK}られる`, `${stemR}られる`),
      causative: makeRes(`${stemK}させる`, `${stemR}させる`),
      conditional: makeRes(`${stemK}れば`, `${stemR}れば`),
    };
    return map[formId] || makeRes(dict, reading);
  }

  if (family === 'godan') {
    const end = dict.slice(-1);
    const stemK = stripLast(dict, 1);
    const stemR = stripLast(reading, 1);
    if (formId === 'masu') return makeRes(`${stemK}${GODAN_I[end]}ます`, `${stemR}${GODAN_I[end]}ます`);
    if (formId === 'te') {
      if (special === 'iku') return makeRes('行って', 'いって');
      return makeRes(`${stemK}${GODAN_TE[end]}`, `${stemR}${GODAN_TE[end]}`);
    }
    if (formId === 'ta') {
      if (special === 'iku') return makeRes('行った', 'いった');
      return makeRes(`${stemK}${GODAN_TA[end]}`, `${stemR}${GODAN_TA[end]}`);
    }
    if (formId === 'nai') {
      if (special === 'aru') return makeRes('ない', 'ない');
      return makeRes(`${stemK}${GODAN_A[end]}ない`, `${stemR}${GODAN_A[end]}ない`);
    }
    if (formId === 'potential') return makeRes(`${stemK}${GODAN_E[end]}る`, `${stemR}${GODAN_E[end]}る`);
    if (formId === 'volitional') return makeRes(`${stemK}${GODAN_O[end]}う`, `${stemR}${GODAN_O[end]}う`);
    if (formId === 'passive') return makeRes(`${stemK}${GODAN_A[end]}れる`, `${stemR}${GODAN_A[end]}れる`);
    if (formId === 'causative') return makeRes(`${stemK}${GODAN_A[end]}せる`, `${stemR}${GODAN_A[end]}せる`);
    if (formId === 'conditional') return makeRes(`${stemK}${GODAN_E[end]}ば`, `${stemR}${GODAN_E[end]}ば`);
  }

  if (family === 'i-adj') {
    if (special === 'ii') {
      const m = {
        te: makeRes('よくて', 'よくて'),
        ta: makeRes('よかった', 'よかった'),
        nai: makeRes('よくない', 'よくない'),
        conditional: makeRes('よければ', 'よければ'),
      };
      return m[formId] || makeRes(dict, reading);
    }
    const stemK = stripLast(dict, 1);
    const stemR = stripLast(reading, 1);
    const m = {
      te: makeRes(`${stemK}くて`, `${stemR}くて`),
      ta: makeRes(`${stemK}かった`, `${stemR}かった`),
      nai: makeRes(`${stemK}くない`, `${stemR}くない`),
      conditional: makeRes(`${stemK}ければ`, `${stemR}ければ`),
    };
    return m[formId] || makeRes(dict, reading);
  }

  if (family === 'na-adj') {
    const m = {
      te: makeRes(`${dict}で`, `${reading}で`),
      ta: makeRes(`${dict}だった`, `${reading}だった`),
      nai: makeRes(`${dict}じゃない`, `${reading}じゃない`),
      conditional: makeRes(`${dict}なら`, `${reading}なら`),
    };
    return m[formId] || makeRes(dict, reading);
  }

  return makeRes(dict, reading);
}

/**
 * Generates a clear Portuguese step-by-step rule explanation for any entry + form.
 */
export function explainConjugation(entry, formId) {
  const ans = conjugate(entry, formId);
  const { dict, reading, family, special } = entry;
  const end = dict.slice(-1);

  if (family === 'irregular') {
    if (special === 'kuru') {
      const note = {
        masu: 'O kanji 来 muda para き antes de ます.',
        te: 'Forma て irregular: 来る → 来て (きて).',
        ta: 'Forma た irregular: 来る → 来た (きた).',
        nai: 'Atenção à leitura: 来 muda para こ em 来ない (こない)!',
        potential: 'Potencial irregular com leitura こ: 来られる (こられる).',
        volitional: 'Volitiva irregular: 来る → 来よう (こよう).',
        passive: 'Passiva irregular com leitura こ: 来られる (こられる).',
        causative: 'Causativa irregular com leitura こ: 来させる (こさせる).',
        conditional: 'Condicional mantém leitura く: 来れば (くれば).',
      };
      return `Verbo irregular 来る: ${note[formId] || ''} (${dict} → ${ans.kanji} [${ans.reading}])`;
    }
    if (formId === 'potential') {
      return `Verbo irregular する vira できる (nunca しられる!). (${dict} → ${ans.kanji} [${ans.reading}])`;
    }
    return `Verbo irregular する: usa radical especial (${dict} → ${ans.kanji} [${ans.reading}]).`;
  }

  if (family === 'ichidan') {
    const rule = {
      masu: 'troca る por ます',
      te: 'troca る por て',
      ta: 'troca る por た',
      nai: 'troca る por ない',
      potential: 'troca る por られる',
      volitional: 'troca る por よう',
      passive: 'troca る por られる',
      causative: 'troca る por させる',
      conditional: 'troca る por れば',
    }[formId] || '';
    return `Verbo Ichidan (Grupo 2): basta remover る → ${rule}. (${dict} [${reading}] → ${ans.kanji} [${ans.reading}])`;
  }

  if (family === 'godan') {
    if (special === 'iku' && (formId === 'te' || formId === 'ta')) {
      return `Exceção clássica: embora termine em く, 行く não vira いいて — usa っ: ${dict} → ${ans.kanji} (${ans.reading}).`;
    }
    if (special === 'aru' && formId === 'nai') {
      return `Exceção clássica: o negativo simples de ある é simplesmente ない (nunca あらない).`;
    }
    const trap = special === 'godan-iru-eru' ? ' (Atenção: armadilha -iru/-eru, mas é Godan!)' : '';
    const mapDesc = {
      masu: `coluna u → i (${end} → ${GODAN_I[end]}) + ます`,
      te: `eufonia Godan: ${end} → ${GODAN_TE[end]}`,
      ta: `eufonia Godan: ${end} → ${GODAN_TA[end]}`,
      nai: `coluna u → a (${end} → ${GODAN_A[end]}) + ない`,
      potential: `coluna u → e (${end} → ${GODAN_E[end]}) + る`,
      volitional: `coluna u → o (${end} → ${GODAN_O[end]}) + う`,
      passive: `coluna u → a (${end} → ${GODAN_A[end]}) + れる`,
      causative: `coluna u → a (${end} → ${GODAN_A[end]}) + せる`,
      conditional: `coluna u → e (${end} → ${GODAN_E[end]}) + ば`,
    }[formId] || '';
    return `Verbo Godan (Grupo 1)${trap}: ${mapDesc}. (${dict} → ${ans.kanji} [${ans.reading}])`;
  }

  if (family === 'i-adj') {
    if (special === 'ii') {
      return `Adjetivo い irregular: いい usa sempre o radical よ → ${ans.kanji} (${ans.reading}).`;
    }
    return `Adjetivo い: troca o い final conforme a forma → ${dict} → ${ans.kanji} (${ans.reading}).`;
  }

  if (family === 'na-adj') {
    return `Adjetivo な: mantém o radical e conjuga como substantivo (で / だった / じゃない / なら) → ${dict} → ${ans.kanji} (${ans.reading}).`;
  }

  return `${dict} → ${ans.kanji} (${ans.reading})`;
}

/**
 * Generates 3 unique, pedagogically plausible error-trap distractors for multiple choice.
 * Strictly excludes the correct answer and duplicates.
 */
export function generateConjugationDistractors(entry, formId, correct = conjugate(entry, formId)) {
  const { dict, family, special } = entry;
  const end = dict.slice(-1);
  const stemK = stripLast(dict, family === 'irregular' && special !== 'kuru' ? 2 : 1);
  const cands = [];

  const push = (txt) => {
    if (txt && txt !== correct.kanji && !cands.includes(txt)) cands.push(txt);
  };

  if (family === 'godan') {
    if (special === 'iku') {
      push(formId === 'te' ? '行いて' : '行いた');
      push(formId === 'te' ? '行んで' : '行んだ');
      push(formId === 'te' ? '行して' : '行した');
    }
    if (special === 'aru' && formId === 'nai') {
      push('あらない');
      push('あない');
      push('あれない');
    }
    // Common trap: applying Ichidan drop-ru rule or wrong vowel row to Godan verbs
    if (formId === 'masu') {
      push(`${stemK}ます`);
      push(`${stemK}${GODAN_A[end]}ます`);
      push(`${stemK}${GODAN_E[end]}ます`);
      push(`${stemK}${GODAN_O[end]}ます`);
      push(`${stemK}ります`);
      push(`${stemK}${end}ます`);
    }
    if (formId === 'te') {
      push(`${stemK}て`);
      push(`${stemK}いて`);
      push(`${stemK}んで`);
      push(`${stemK}って`);
      push(`${stemK}して`);
      push(`${stemK}いで`);
    }
    if (formId === 'ta') {
      push(`${stemK}た`);
      push(`${stemK}いた`);
      push(`${stemK}んだ`);
      push(`${stemK}った`);
      push(`${stemK}した`);
      push(`${stemK}いだ`);
    }
    if (formId === 'nai') {
      push(`${stemK}ない`);
      push(`${stemK}${GODAN_I[end]}ない`);
      push(`${stemK}わない`);
      push(`${stemK}らない`);
      push(`${stemK}あない`);
    }
    if (formId === 'potential') {
      push(`${stemK}られる`);
      push(`${stemK}${GODAN_A[end]}れる`);
      push(`${stemK}${GODAN_I[end]}る`);
      push(`${stemK}${GODAN_O[end]}る`);
      push(`${stemK}れる`);
      push(`${dict}られる`);
    }
    if (formId === 'volitional') {
      push(`${stemK}よう`);
      push(`${stemK}${GODAN_A[end]}う`);
      push(`${stemK}${GODAN_E[end]}う`);
      push(`${stemK}ろう`);
      push(`${stemK}${GODAN_I[end]}う`);
    }
    if (formId === 'passive') {
      push(`${stemK}られる`);
      push(`${stemK}${GODAN_E[end]}れる`);
      push(`${stemK}${GODAN_I[end]}れる`);
      push(`${stemK}${GODAN_A[end]}せる`);
      push(`${stemK}${GODAN_O[end]}れる`);
    }
    if (formId === 'causative') {
      push(`${stemK}させる`);
      push(`${stemK}${GODAN_E[end]}せる`);
      push(`${stemK}${GODAN_A[end]}れる`);
      push(`${stemK}${GODAN_I[end]}せる`);
      push(`${stemK}${GODAN_O[end]}せる`);
    }
    if (formId === 'conditional') {
      push(`${stemK}れば`);
      push(`${stemK}${GODAN_A[end]}ば`);
      push(`${stemK}${GODAN_I[end]}ば`);
      push(`${stemK}ば`);
      push(`${dict}ば`);
    }
  } else if (family === 'ichidan') {
    // Common trap: treating Ichidan as Godan -ru
    if (formId === 'masu') { push(`${stemK}ります`); push(`${stemK}います`); push(`${stemK}るます`); }
    if (formId === 'te') { push(`${stemK}って`); push(`${stemK}んで`); push(`${stemK}いて`); push(`${stemK}るて`); }
    if (formId === 'ta') { push(`${stemK}った`); push(`${stemK}んだ`); push(`${stemK}いた`); push(`${stemK}るた`); }
    if (formId === 'nai') { push(`${stemK}らない`); push(`${stemK}るない`); push(`${stemK}わない`); }
    if (formId === 'potential') { push(`${stemK}れる`); push(`${stemK}るられる`); push(`${stemK}える`); }
    if (formId === 'volitional') { push(`${stemK}ろう`); push(`${stemK}るよう`); push(`${stemK}おう`); }
    if (formId === 'passive') { push(`${stemK}れる`); push(`${stemK}らない`); push(`${stemK}させる`); }
    if (formId === 'causative') { push(`${stemK}せる`); push(`${stemK}られる`); push(`${stemK}らさせる`); }
    if (formId === 'conditional') { push(`${stemK}ば`); push(`${stemK}らば`); push(`${stemK}たば`); }
  } else if (family === 'irregular') {
    if (special === 'kuru') {
      push('来ります'); push('来って'); push('来った'); push('来らない'); push('来れる'); push('来ろう');
      push('来られる'); push('来させる'); push('来いば'); push('来し'); push('来ない'); push('来よう');
    } else {
      push(`${stemK}すります`); push(`${stemK}すって`); push(`${stemK}すった`); push(`${stemK}すらない`);
      push(`${stemK}しられる`); push(`${stemK}すろう`); push(`${stemK}しさせる`); push(`${stemK}しれる`);
      push(`${stemK}するば`); push(`${stemK}しる`);
    }
  } else if (family === 'i-adj') {
    if (special === 'ii') {
      push('いくない'); push('いかった'); push('いくて'); push('いければ');
      push('いいじゃない'); push('いいだった'); push('いいで');
    } else {
      push(`${dict}じゃない`); push(`${dict}だった`); push(`${dict}で`);
      push(`${stemK}じゃない`); push(`${stemK}だった`); push(`${stemK}で`);
      push(`${stemK}って`); push(`${stemK}ない`); push(`${stemK}れば`);
    }
  } else if (family === 'na-adj') {
    push(`${dict}くない`); push(`${dict}かった`); push(`${dict}くて`); push(`${dict}ければ`);
    push(`${dict}ない`); push(`${dict}た`); push(`${dict}て`);
    if (dict.endsWith('い')) {
      const s = stripLast(dict, 1);
      push(`${s}くない`); push(`${s}かった`); push(`${s}くて`);
    }
  }

  return cands.slice(0, 3);
}

export function getConjStatKey(family, formId) {
  return `${family}:${formId}`;
}

export function recordConjugationResult(state, entry, formId, ok, today = todayISO()) {
  if (!state.conjStats) state.conjStats = {};
  const key = getConjStatKey(entry.family, formId);
  const slot = state.conjStats[key] || { right: 0, wrong: 0, lastAt: '' };
  if (ok) {
    slot.right++;
    state.stats.right = (state.stats.right || 0) + 1;
  } else {
    slot.wrong++;
    state.stats.wrong = (state.stats.wrong || 0) + 1;
  }
  slot.lastAt = today;
  state.conjStats[key] = slot;
  state.activity[today] = (state.activity[today] || 0) + 1;
  return slot;
}

/**
 * Picks the next conjugation prompt using adaptive weakness weighting:
 * rules with higher error rates are weighted 2–3x higher!
 */
export function pickNextConjugationPrompt(bank, state, filters = {}) {
  const level = filters.level || 'all';
  const family = filters.family || 'all';
  const formFilter = filters.form || 'adaptive';
  const avoidKey = filters.avoidKey || '';

  const candidates = [];
  bank.forEach((entry) => {
    if (level !== 'all' && entry.level !== level) return;
    if (family !== 'all' && entry.family !== family) return;

    CONJUGATION_FORMS.forEach((form) => {
      if (!form.families.includes(entry.family)) return;
      if (formFilter !== 'adaptive' && formFilter !== 'all' && form.id !== formFilter) return;

      const statKey = getConjStatKey(entry.family, form.id);
      const st = (state && state.conjStats && state.conjStats[statKey]) || { right: 0, wrong: 0 };
      const total = st.right + st.wrong;
      let weight = 1;
      if (total > 0) {
        const errRate = st.wrong / total;
        weight = errRate >= 0.4 ? 3.5 : errRate >= 0.2 ? 2.2 : 0.85;
      } else if (formFilter === 'adaptive') {
        weight = 1.4; // slightly prefer unpracticed rules over mastered ones
      }
      const pairKey = `${entry.id}:${form.id}`;
      if (avoidKey && pairKey === avoidKey) weight *= 0.1;

      candidates.push({ entry, form, weight, pairKey });
    });
  });

  if (!candidates.length) return null;

  const totalWeight = candidates.reduce((acc, c) => acc + c.weight, 0);
  let r = Math.random() * totalWeight;
  let chosen = candidates[candidates.length - 1];
  for (let i = 0; i < candidates.length; i++) {
    r -= candidates[i].weight;
    if (r <= 0) { chosen = candidates[i]; break; }
  }

  const answer = conjugate(chosen.entry, chosen.form.id);
  const distractors = generateConjugationDistractors(chosen.entry, chosen.form.id, answer);
  const options = shuffle([answer.kanji, ...distractors]);

  return {
    entry: chosen.entry,
    form: chosen.form,
    answer,
    distractors,
    options,
    explanation: explainConjugation(chosen.entry, chosen.form.id),
    pairKey: chosen.pairKey,
  };
}
