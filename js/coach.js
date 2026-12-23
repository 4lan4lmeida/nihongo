// Pure Smart Daily Study Coach: analyzes SRS due load, leeches, conjugation accuracy,
// lesson progress, and unread graded readings to recommend the single best next action
// and build dynamic 5/10/15/30-minute study plans.

import { CONJUGATION_FORMS } from './conjugation.js';
import { getDueItems, isLeech } from './srs.js';
import { todayISO } from './utils.js';

export function recommendedLesson(course, state) {
  const lessons = (course && course.lessons) || [];
  return (
    lessons.find((lic) => !(state.lessons[lic.id] && state.lessons[lic.id].learned)) ||
    lessons[lessons.length - 1] ||
    null
  );
}

export function getWeakestConjugationRule(state) {
  const stats = (state && state.conjStats) || {};
  let worst = null;
  Object.keys(stats).forEach((key) => {
    const s = stats[key];
    const total = (s.right || 0) + (s.wrong || 0);
    if (total < 3) return;
    const acc = s.right / total;
    if (acc >= 0.75) return;
    const [family, formId] = key.split(':');
    if (!worst || acc < worst.acc || (acc === worst.acc && s.wrong > worst.wrong)) {
      const formObj = CONJUGATION_FORMS.find((f) => f.id === formId);
      worst = {
        key,
        family,
        formId,
        formLabel: formObj ? formObj.label : formId,
        familyLabel: family === 'i-adj' ? 'Adjetivo い' : family === 'na-adj' ? 'Adjetivo な' : family,
        right: s.right,
        wrong: s.wrong,
        total,
        acc,
        accPct: Math.round(acc * 100),
      };
    }
  });
  return worst;
}

export function getStreakDays(state, today = todayISO()) {
  const act = (state && state.activity) || {};
  let streak = 0;
  let cur = today;
  // Allow streak to survive if user hasn't studied yet today but studied yesterday
  if (!act[cur]) {
    const [y, m, d] = cur.split('-').map(Number);
    const dt = new Date(y, m - 1, d - 1);
    const yest = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    if (!act[yest]) return 0;
    cur = yest;
  }
  while (act[cur] > 0) {
    streak++;
    const [y, m, d] = cur.split('-').map(Number);
    const dt = new Date(y, m - 1, d - 1);
    cur = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }
  return streak;
}

export function buildSmartCoach(state, course, readings, itemIndex, today = todayISO()) {
  const dueItems = getDueItems(state, itemIndex, { today });
  const leeches = Object.keys(state.srs || {})
    .map((id) => state.srs[id])
    .filter((r) => r && itemIndex[r.id] && isLeech(r));
  const weakItems = getDueItems(state, itemIndex, { weakOnly: true, today });
  const nextLesson = recommendedLesson(course, state);
  const currentLevel = nextLesson ? nextLesson.level : 'N5';
  const weakConj = getWeakestConjugationRule(state);
  const nextReading =
    (readings || []).find((r) => r.level === currentLevel && !(state.readingsDone && state.readingsDone[r.id])) ||
    (readings || []).find((r) => !(state.readingsDone && state.readingsDone[r.id])) ||
    null;
  const streak = getStreakDays(state, today);
  const todayActs = (state.activity && state.activity[today]) || 0;
  const totalLessonsDone = Object.values(state.lessons || {}).filter((l) => l && l.learned).length;

  const secondaryChips = [];
  let headline;
  let reason;
  let primaryAction;

  // Priority 1: Heavy SRS backlog (>= 15 due) -> quick batch right now
  if (dueItems.length >= 15) {
    headline = `Hora de zerar ${Math.min(10, dueItems.length)} revisões rápidas`;
    reason = `Você tem ${dueItems.length} itens vencidos hoje${leeches.length ? ` (${leeches.length} críticos)` : ''}. Fazer 10 agora evita acúmulo e protege sua retenção.`;
    primaryAction = { label: 'Revisar 10 cards agora', actionType: 'srs', payload: { limit: 10, weakOnly: false } };
    if (nextLesson) {
      secondaryChips.push({ label: `Seguir lição ${nextLesson.level}`, actionType: 'lesson', payload: { id: nextLesson.id } });
    }
    if (weakConj) {
      secondaryChips.push({ label: `Conjugação: ${weakConj.formLabel} (${weakConj.accPct}%)`, actionType: 'conjugation', payload: { family: weakConj.family, form: weakConj.formId } });
    }
  }
  // Priority 2: Multiple leeches/critical weak items
  else if (leeches.length >= 3) {
    headline = `Reforce ${leeches.length} itens críticos antes de avançar`;
    reason = 'Alguns cartões estão acumulando erros repetidos. Uma revisão focada de 3 minutos destrava a memória.';
    primaryAction = { label: `Praticar ${leeches.length} pontos fracos`, actionType: 'srs', payload: { weakOnly: true, limit: 10 } };
    if (dueItems.length > 0) {
      secondaryChips.push({ label: `${dueItems.length} revisões do dia`, actionType: 'srs', payload: { limit: 0, weakOnly: false } });
    }
    if (nextLesson) {
      secondaryChips.push({ label: `Abrir ${nextLesson.title.split('—')[0].trim()}`, actionType: 'lesson', payload: { id: nextLesson.id } });
    }
  }
  // Priority 3: Weak conjugation rule detected
  else if (weakConj) {
    headline = `Destrave ${weakConj.formLabel} (${weakConj.familyLabel})`;
    reason = `Sua precisão recente nessa regra está em ${weakConj.accPct}% (${weakConj.right}/${weakConj.total}). Praticar agora corrige o padrão de erro na raiz.`;
    primaryAction = { label: 'Treinar regra fraca', actionType: 'conjugation', payload: { family: weakConj.family, form: weakConj.formId } };
    if (dueItems.length > 0) {
      secondaryChips.push({ label: `${dueItems.length} revisões SRS`, actionType: 'srs', payload: { limit: 10, weakOnly: false } });
    }
    if (nextLesson) {
      secondaryChips.push({ label: `Lição ${nextLesson.level}`, actionType: 'lesson', payload: { id: nextLesson.id } });
    }
  }
  // Priority 4: Normal due items (1–14)
  else if (dueItems.length > 0) {
    headline = `Revise ${dueItems.length} ${dueItems.length === 1 ? 'item vencido' : 'itens vencidos'} hoje`;
    reason = `Revisar os cartões no dia certo mantém a curva de esquecimento sob controle antes de aprender conteúdo novo.`;
    primaryAction = { label: `Revisar ${dueItems.length} ${dueItems.length === 1 ? 'card' : 'cards'}`, actionType: 'srs', payload: { limit: 0, weakOnly: false } };
    if (nextLesson) {
      secondaryChips.push({ label: `Nova lição ${nextLesson.level}`, actionType: 'lesson', payload: { id: nextLesson.id } });
    }
    if (nextReading) {
      secondaryChips.push({ label: `Leitura ${nextReading.level}`, actionType: 'read', payload: { id: nextReading.id } });
    }
  }
  // Priority 5: Cold start or clear SRS queue -> next lesson!
  else if (nextLesson) {
    headline = totalLessonsDone === 0 ? 'Comece sua primeira lição guiada' : `Avance para ${nextLesson.title}`;
    reason =
      totalLessonsDone === 0
        ? 'Sessão curta ideal para celular: aprenda os sons essenciais com áudio, pratique e já alimente seu SRS.'
        : 'Suas revisões SRS estão em dia! Bom momento para avançar um passo na trilha ou treinar leitura/conjugação.';
    primaryAction = { label: totalLessonsDone === 0 ? 'Começar agora' : 'Abrir próxima lição', actionType: 'lesson', payload: { id: nextLesson.id } };
    if (nextReading) {
      secondaryChips.push({ label: `Leitura ${nextReading.level}`, actionType: 'read', payload: { id: nextReading.id } });
    }
    secondaryChips.push({ label: 'Treinar conjugação', actionType: 'conjugation', payload: { form: 'adaptive' } });
  } else {
    headline = 'Trilha concluída! Mantenha a fluência viva';
    reason = 'Todas as lições estão marcadas como concluídas. Alterne entre leituras graduadas, conjugação adaptativa e modo mãos livres.';
    primaryAction = { label: 'Treinar conjugação', actionType: 'conjugation', payload: { form: 'adaptive' } };
    if (nextReading) {
      secondaryChips.push({ label: `Leitura ${nextReading.level}`, actionType: 'read', payload: { id: nextReading.id } });
    }
    secondaryChips.push({ label: 'Modo mãos livres', actionType: 'handsfree', payload: {} });
  }

  // v5.1 contextual chips: weak writing chars, JLPT mock readiness, or natural roleplay
  const weakWriteChars = Object.keys(state.writeStats || {}).filter((ch) => (state.writeStats[ch]?.mistakes || 0) > 0);
  const lvlLessons = ((course && course.lessons) || []).filter((l) => l.level === currentLevel);
  const lvlDone = lvlLessons.filter((l) => state.lessons[l.id] && state.lessons[l.id].learned).length;
  const hasPassedMock = (state.mockHistory || []).some((m) => m.level === currentLevel && m.passed);

  if (weakWriteChars.length > 0 && secondaryChips.length < 2) {
    secondaryChips.push({
      label: `Revisar traços (${weakWriteChars.length})`,
      actionType: 'trace',
      payload: { mode: 'review' },
    });
  } else if (lvlLessons.length > 0 && lvlDone / lvlLessons.length >= 0.4 && !hasPassedMock && secondaryChips.length < 2) {
    secondaryChips.push({
      label: `Simulado ${currentLevel}`,
      actionType: 'mock',
      payload: { level: currentLevel },
    });
  } else if (secondaryChips.length < 2) {
    secondaryChips.push({
      label: `Diálogo ${currentLevel}`,
      actionType: 'roleplay',
      payload: { level: currentLevel },
    });
  }

  return {
    headline,
    reason,
    primaryAction,
    secondaryChips: secondaryChips.slice(0, 2),
    dueCount: dueItems.length,
    leechCount: leeches.length,
    weakCount: weakItems.length,
    weakConj,
    weakWriteCount: weakWriteChars.length,
    nextLesson,
    nextReading,
    streak,
    todayActs,
    todayMinutes: (state.studyMinutes && state.studyMinutes[today]) || 0,
  };
}

/**
 * Splits a chosen session length (5, 10, 15, or 30 min) into tailored blocks
 * reacting to the student's actual backlog and weak areas.
 */
export function buildSessionPlan(minutes, state, course, itemIndex, today = todayISO()) {
  const m = [5, 10, 15, 30].includes(Number(minutes)) ? Number(minutes) : 15;
  const due = getDueItems(state, itemIndex, { today }).length;
  const weakConj = getWeakestConjugationRule(state);
  const nextLic = recommendedLesson(course, state);
  const lastTool = weakConj ? { label: 'Conjugação adaptativa', jump: 'conjugation' } : { label: 'Escuta & Fala', jump: 'listen' };

  if (m === 5) {
    if (due > 0) {
      return [{ label: 'Revisão rápida SRS (5 min)', jump: 'srs', startSec: 0, endSec: 300 }];
    }
    return [{ label: nextLic ? `Lição express: ${nextLic.level} (5 min)` : 'Conjugação express (5 min)', jump: nextLic ? 'lesson' : 'conjugation', startSec: 0, endSec: 300 }];
  }
  if (m === 10) {
    return [
      { label: due > 0 ? `Revisão SRS (${Math.min(10, due)} cards · 5 min)` : 'Conjugação rápida (5 min)', jump: due > 0 ? 'srs' : 'conjugation', startSec: 0, endSec: 300 },
      { label: 'Lição do dia (5 min)', jump: 'lesson', startSec: 300, endSec: 600 },
    ];
  }
  if (m === 15) {
    return [
      { label: 'Revisão SRS (5 min)', jump: 'srs', startSec: 0, endSec: 300 },
      { label: 'Lição do dia (6 min)', jump: 'lesson', startSec: 300, endSec: 660 },
      { label: `${lastTool.label} (4 min)`, jump: lastTool.jump, startSec: 660, endSec: 900 },
    ];
  }
  return [
    { label: 'Revisão SRS (10 min)', jump: 'srs', startSec: 0, endSec: 600 },
    { label: 'Lição do dia (10 min)', jump: 'lesson', startSec: 600, endSec: 1200 },
    { label: `${lastTool.label} (10 min)`, jump: lastTool.jump, startSec: 1200, endSec: 1800 },
  ];
}
