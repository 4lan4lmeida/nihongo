// Pure helpers for Natural Dialogue Roleplay (Memrise-inspired textbook vs natural speech).

export function scoreRoleplayChoice(choice) {
  if (!choice) return 0;
  if (choice.quality === 'natural') return 2;
  if (choice.quality === 'textbook') return 1;
  return 0;
}

export function summarizeRoleplayRun(scenario, choices) {
  const turns = (scenario && scenario.turns) || [];
  const maxScore = turns.length * 2;
  let score = 0;
  let naturalCount = 0;
  let textbookCount = 0;
  let wrongCount = 0;

  (choices || []).forEach((ch) => {
    score += scoreRoleplayChoice(ch);
    if (ch && ch.quality === 'natural') naturalCount++;
    else if (ch && ch.quality === 'textbook') textbookCount++;
    else wrongCount++;
  });

  const pct = maxScore ? Math.round((score / maxScore) * 100) : 0;
  const badge =
    pct >= 88
      ? 'Fala natural'
      : pct >= 55
        ? 'Boa comunicação'
        : 'Continue praticando';

  return { score, maxScore, pct, naturalCount, textbookCount, wrongCount, badge };
}

export function buildRoleplaySRSItem(scenario, turnIdx) {
  const turn = scenario && scenario.turns && scenario.turns[turnIdx];
  if (!turn || !turn.npc || !turn.npc.natural) return null;
  const nat = turn.npc.natural;
  return {
    id: `custom:rp:${scenario.id}:${turnIdx}`,
    kind: 'vocab',
    level: scenario.level,
    script: 'mixed',
    text: nat.ruby || nat.plain,
    reading: nat.reading || nat.plain,
    meaning: `${turn.npc.pt} (${scenario.title})`,
    formula: turn.npc.nuance || '',
  };
}
