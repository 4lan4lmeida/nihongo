// Memrise-inspired Natural Dialogue Roleplay Simulator (N5-N1)
// Side-by-side register toggle (Fala Natural vs Livro Polido), pragmatic feedback, optional SpeechRecognition, Send to SRS.

import { makeAudioBtn, speak } from '../audio.js';
import { buildRoleplaySRSItem, scoreRoleplayChoice, summarizeRoleplayRun } from '../roleplay.js';
import { normalizeSRSRecord } from '../srs.js';
import { getState, hydrateCustomItems, logActivity, saveState } from '../state.js';
import { $, el, getMasteredWordsSet, haptic, kataToHira, normalizeJp, renderRuby, shuffle, todayISO } from '../utils.js';

let activeSR = null;

export function stopRoleplaySpeech() {
  if (activeSR) {
    try { activeSR.onend = null; activeSR.onerror = null; activeSR.stop(); } catch {}
    activeSR = null;
  }
}

export function renderRoleplayTool(ctx, opts = {}) {
  stopRoleplaySpeech();
  const area = $('roleplay-area');
  const state = getState();
  const scenarios = ctx.roleplays || [];
  let levelFilter = opts.level || 'all';
  let activeScenarioId = opts.id || null;
  let register = 'natural'; // 'natural' | 'textbook'

  area.textContent = '';

  const fRow = el('div', 'tool-filters');
  const gLvl = el('div', 'field-group');
  const lLvl = el('label', 'field-label', 'Nível JLPT');
  lLvl.setAttribute('for', 'rp-level-filter');
  const selLvl = el('select');
  selLvl.id = 'rp-level-filter';
  [['all', 'Todos os níveis (10)'], ['N5', 'N5 (2)'], ['N4', 'N4 (2)'], ['N3', 'N3 (2)'], ['N2', 'N2 (2)'], ['N1', 'N1 (2)']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; if (v === levelFilter) o.selected = true; selLvl.appendChild(o);
  });
  gLvl.appendChild(lLvl);
  gLvl.appendChild(selLvl);

  const gSc = el('div', 'field-group');
  const lSc = el('label', 'field-label', 'Cenário');
  lSc.setAttribute('for', 'rp-scenario-filter');
  const selSc = el('select');
  selSc.id = 'rp-scenario-filter';
  gSc.appendChild(lSc);
  gSc.appendChild(selSc);

  fRow.appendChild(gLvl);
  fRow.appendChild(gSc);
  area.appendChild(fRow);

  const stage = el('div');
  area.appendChild(stage);

  const runScenario = (sc) => {
    stopRoleplaySpeech();
    activeScenarioId = sc.id;
    let turnIdx = 0;
    const choices = [];
    let history = [];
    const shuffledOptionsByTurn = sc.turns.map((t) => shuffle(t.options.slice()));

    const paint = () => {
      stopRoleplaySpeech();
      stage.textContent = '';
      const rubyOpts = { mode: state.furiganaMode || 'on', masteredWords: getMasteredWordsSet(state, ctx.itemIndex) };

      const head = el('div', 'row between');
      head.style.marginTop = '0';
      const titleBox = el('div');
      titleBox.appendChild(el('strong', null, `${sc.level} · ${sc.title}`));
      titleBox.appendChild(el('div', 'small muted', `${sc.setting} · ${sc.partner}`));
      head.appendChild(titleBox);

      const regSeg = el('div', 'segmented');
      regSeg.style.margin = '0';
      regSeg.style.flexShrink = '0';
      regSeg.setAttribute('role', 'group');
      regSeg.setAttribute('aria-label', 'Alternar registro da fala do nativo');
      [['natural', 'Fala Natural'], ['textbook', 'Livro (Polido)']].forEach(([rKey, rLbl]) => {
        const b = el('button', register === rKey ? 'active' : '', rLbl);
        b.type = 'button';
        b.style.minHeight = '36px';
        b.style.fontSize = '0.82rem';
        b.style.whiteSpace = 'nowrap';
        b.style.padding = '6px 12px';
        b.setAttribute('aria-pressed', String(register === rKey));
        b.addEventListener('click', () => { register = rKey; paint(); });
        regSeg.appendChild(b);
      });
      head.appendChild(regSeg);
      stage.appendChild(head);

      // Summary screen when all turns are complete
      if (turnIdx >= sc.turns.length) {
        const sum = summarizeRoleplayRun(sc, choices);
        state.roleplaysDone[sc.id] = { bestPct: Math.max((state.roleplaysDone[sc.id]?.bestPct || 0), sum.pct), doneAt: Date.now() };
        logActivity(3);
        saveState();

        const card = el('div', 'rp-summary stage');
        card.appendChild(el('span', sum.pct >= 80 ? 'badge ok' : 'badge info', sum.badge));
        card.appendChild(el('div', 'big-jp serif-jp num', `${sum.pct}%`));
        card.appendChild(el('div', 'meaning', `${sum.naturalCount} natural · ${sum.textbookCount} estilo livro · ${sum.wrongCount} erro(s)`));
        card.appendChild(el('p', 'note', 'Salve as frases mais úteis no SRS para fixar o japonês falado real.'));
        const row = el('div', 'row center');
        const bRetry = el('button', 'secondary', 'Refazer diálogo');
        bRetry.type = 'button';
        bRetry.addEventListener('click', () => runScenario(sc));
        const bNext = el('button', 'primary', 'Próximo cenário');
        bNext.type = 'button';
        bNext.addEventListener('click', () => {
          const idx = scenarios.findIndex((x) => x.id === sc.id);
          const nxt = scenarios[(idx + 1) % scenarios.length];
          levelFilter = 'all';
          selLvl.value = 'all';
          populateScenarios(nxt.id);
        });
        row.appendChild(bRetry);
        row.appendChild(bNext);
        card.appendChild(row);
        stage.appendChild(card);
        return;
      }

      const prog = el('div', 'progress');
      const bar = el('div');
      bar.style.width = `${Math.round(((turnIdx) / sc.turns.length) * 100)}%`;
      prog.appendChild(bar);
      stage.appendChild(prog);

      // Show brief prior history
      history.forEach((h) => {
        const bubble = el('div', 'rp-bubble rp-user small');
        bubble.appendChild(el('strong', null, 'Você: '));
        bubble.appendChild(el('span', 'jp', h.plain));
        stage.appendChild(bubble);
      });

      const turn = sc.turns[turnIdx];
      const turnOpts = shuffledOptionsByTurn[turnIdx] || turn.options;
      const npcLine = turn.npc[register] || turn.npc.natural;
      const otherReg = register === 'natural' ? 'textbook' : 'natural';
      const otherLine = turn.npc[otherReg];

      const npcBox = el('div', 'rp-bubble rp-npc');
      const nHead = el('div', 'row between');
      nHead.style.marginTop = '0';
      nHead.appendChild(el('span', register === 'natural' ? 'badge ok' : 'badge info', `${sc.partner} · ${register === 'natural' ? 'Fala natural' : 'Livro (polido)'}`));
      nHead.appendChild(el('span', 'small muted num', `Turno ${turnIdx + 1}/${sc.turns.length}`));
      npcBox.appendChild(nHead);

      const jpLine = el('div', 'med-jp jp');
      jpLine.setAttribute('lang', 'ja');
      jpLine.appendChild(renderRuby(npcLine.ruby || npcLine.plain, rubyOpts));
      npcBox.appendChild(jpLine);
      npcBox.appendChild(el('p', 'small', turn.npc.pt));

      const altBox = el('p', 'small muted');
      altBox.textContent = `${otherReg === 'textbook' ? 'No livro' : 'Na rua'}: ${otherLine.plain}`;
      npcBox.appendChild(altBox);
      if (turn.npc.nuance) npcBox.appendChild(el('p', 'rp-nuance small', `Nuance: ${turn.npc.nuance}`));

      const npcActions = el('div', 'row');
      npcActions.appendChild(makeAudioBtn(npcLine.plain, 'Ouvir', false));
      npcActions.appendChild(makeAudioBtn(npcLine.plain, 'Devagar', true));

      const srsItem = buildRoleplaySRSItem(sc, turnIdx);
      const bSaveSRS = el('button', 'secondary', srsItem && state.srs[srsItem.id] ? 'No SRS ✓' : '+ Enviar ao SRS');
      bSaveSRS.type = 'button';
      bSaveSRS.disabled = !srsItem || !!state.srs[srsItem.id];
      bSaveSRS.addEventListener('click', () => {
        if (!srsItem) return;
        state.customItems[srsItem.id] = srsItem;
        hydrateCustomItems(state, ctx.itemIndex);
        state.srs[srsItem.id] = normalizeSRSRecord(null, srsItem.id, todayISO());
        logActivity(1);
        saveState();
        bSaveSRS.textContent = 'No SRS ✓';
        bSaveSRS.disabled = true;
      });
      npcActions.appendChild(bSaveSRS);
      npcBox.appendChild(npcActions);
      stage.appendChild(npcBox);

      stage.appendChild(el('p', 'small', `Sua vez: ${turn.promptPt}`));

      const fb = el('div');
      fb.setAttribute('aria-live', 'polite');
      const nextRow = el('div', 'row center');
      const optBox = el('div', 'rp-options');
      let answered = false;
      const btns = [];

      const selectOpt = (opt, btn) => {
        if (answered) return;
        answered = true;
        choices.push(opt);
        history.push({ plain: opt.plain });
        const pts = scoreRoleplayChoice(opt);
        haptic(pts >= 1 ? 'ok' : 'err');
        btns.forEach((b) => { b.disabled = true; });
        btn.classList.add(opt.quality === 'natural' ? 'correct' : opt.quality === 'textbook' ? 'textbook' : 'wrong');

        const tag = opt.quality === 'natural' ? 'Natural! (+2)' : opt.quality === 'textbook' ? 'Estilo livro (+1)' : 'Ops! (+0)';
        fb.appendChild(el('div', `feedback ${opt.quality === 'natural' ? 'ok' : opt.quality === 'textbook' ? 'soft' : 'err'}`, `${tag} — ${opt.feedback}`));
        const bNext = el('button', 'primary', turnIdx === sc.turns.length - 1 ? 'Ver resultado' : 'Próximo turno');
        bNext.type = 'button';
        bNext.addEventListener('click', () => { turnIdx++; paint(); });
        nextRow.appendChild(bNext);
        setTimeout(() => bNext.focus(), 20);
        speak(opt.plain, false);
      };

      turnOpts.forEach((opt) => {
        const b = el('button', 'rp-opt jp');
        b.type = 'button';
        b.appendChild(renderRuby(opt.ruby || opt.plain, rubyOpts));
        b.addEventListener('click', () => selectOpt(opt, b));
        btns.push(b);
        optBox.appendChild(b);
      });
      stage.appendChild(optBox);

      // Optional spoken answer shortcut
      const srStatus = el('p', 'small muted');
      srStatus.setAttribute('aria-live', 'polite');
      const bSpeakAns = el('button', 'secondary', 'Falar resposta (ja-JP)');
      bSpeakAns.type = 'button';
      bSpeakAns.addEventListener('click', () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) { srStatus.textContent = 'SpeechRecognition indisponível neste navegador.'; return; }
        stopRoleplaySpeech();
        const sr = new SR();
        activeSR = sr;
        sr.lang = 'ja-JP';
        sr.maxAlternatives = 3;
        let transcripts = [];
        srStatus.textContent = 'Ouvindo sua resposta em japonês...';
        sr.onresult = (ev) => {
          for (let i = 0; i < ev.results.length; i++) {
            for (let j = 0; j < ev.results[i].length; j++) transcripts.push(ev.results[i][j].transcript || '');
          }
        };
        sr.onend = () => {
          activeSR = null;
          if (!transcripts.length) { srStatus.textContent = 'Não detectei fala japonesa. Tente novamente ou toque em uma opção.'; return; }
          srStatus.textContent = `Você disse: "${transcripts[0]}"`;
          const matchIdx = turnOpts.findIndex((o) =>
            transcripts.some((tr) => {
              const tn = kataToHira(normalizeJp(tr));
              return tn && (tn === kataToHira(normalizeJp(o.reading)) || tn === kataToHira(normalizeJp(o.plain)));
            })
          );
          if (matchIdx >= 0 && !answered) selectOpt(turnOpts[matchIdx], btns[matchIdx]);
        };
        sr.start();
      });
      const speakRow = el('div', 'row');
      speakRow.appendChild(bSpeakAns);
      speakRow.appendChild(srStatus);
      stage.appendChild(speakRow);

      stage.appendChild(fb);
      stage.appendChild(nextRow);
    };

    paint();
  };

  const populateScenarios = (pickId) => {
    const filtered = scenarios.filter((s) => levelFilter === 'all' || s.level === levelFilter);
    selSc.textContent = '';
    filtered.forEach((s) => {
      const done = state.roleplaysDone && state.roleplaysDone[s.id] ? ' ✓' : '';
      const o = el('option', null, `${s.level} · ${s.title}${done}`);
      o.value = s.id;
      selSc.appendChild(o);
    });
    const chosen = filtered.find((s) => s.id === pickId) || filtered[0];
    if (chosen) {
      selSc.value = chosen.id;
      runScenario(chosen);
    }
  };

  selLvl.addEventListener('change', () => { levelFilter = selLvl.value; populateScenarios(null); });
  selSc.addEventListener('change', () => {
    const sc = scenarios.find((s) => s.id === selSc.value);
    if (sc) runScenario(sc);
  });
  populateScenarios(activeScenarioId);
}
