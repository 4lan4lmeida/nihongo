// HeyJapan-inspired Timed JLPT Mock Exam View (N5-N1, zero paywall, sectional grading + Send errors to SRS).

import { makeAudioBtn, speak, stopAudio } from '../audio.js';
import { JLPT_SECTIONS, buildJLPTExam, gradeJLPTExam, recordMockAttempt } from '../jlpt-mock.js';
import { normalizeSRSRecord } from '../srs.js';
import { getState, logActivity, saveState } from '../state.js';
import { $, el, haptic, todayISO } from '../utils.js';

let mockTimer = null;

export function stopJLPTMockTimer() {
  if (mockTimer) {
    clearInterval(mockTimer);
    mockTimer = null;
  }
}

function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function renderJLPTMockTool(ctx, opts = {}) {
  stopJLPTMockTimer();
  const area = $('mock-area');
  const state = getState();
  let level = opts.level || 'N5';
  let lengthMode = opts.lengthMode || 'mini';

  const renderSetup = () => {
    stopJLPTMockTimer();
    stopAudio();
    area.textContent = '';

    area.appendChild(el('p', 'muted small', 'Simulado cronometrado nos 4 pilares oficiais do JLPT (Vocabulário/Kanji, Gramática, Leitura e Escuta), 100% gratuito.'));

    const fRow = el('div', 'tool-filters');
    const gLvl = el('div', 'field-group');
    const lLvl = el('label', 'field-label', 'Nível JLPT');
    lLvl.setAttribute('for', 'mock-level-select');
    const selLvl = el('select');
    selLvl.id = 'mock-level-select';
    ['N5', 'N4', 'N3', 'N2', 'N1'].forEach((lv) => {
      const o = el('option', null, `JLPT ${lv}`);
      o.value = lv;
      if (lv === level) o.selected = true;
      selLvl.appendChild(o);
    });
    gLvl.appendChild(lLvl);
    gLvl.appendChild(selLvl);

    const gLen = el('div', 'field-group');
    const lLen = el('label', 'field-label', 'Formato da prova');
    lLen.setAttribute('for', 'mock-length-select');
    const selLen = el('select');
    selLen.id = 'mock-length-select';
    [['mini', 'Mini (12 questões · 8 min)'], ['full', 'Completo (24 questões · 18 min)']].forEach(([v, l]) => {
      const o = el('option', null, l);
      o.value = v;
      if (v === lengthMode) o.selected = true;
      selLen.appendChild(o);
    });
    gLen.appendChild(lLen);
    gLen.appendChild(selLen);

    selLvl.addEventListener('change', () => { level = selLvl.value; });
    selLen.addEventListener('change', () => { lengthMode = selLen.value; });
    fRow.appendChild(gLvl);
    fRow.appendChild(gLen);
    area.appendChild(fRow);

    const bStart = el('button', 'primary btn-full', 'Iniciar simulado cronometrado');
    bStart.type = 'button';
    bStart.id = 'btn-mock-start';
    bStart.addEventListener('click', () => startExam(level, lengthMode));
    area.appendChild(bStart);

    const hist = state.mockHistory || [];
    if (hist.length) {
      area.appendChild(el('h3', null, 'Histórico recente'));
      hist.slice(0, 4).forEach((h) => {
        const row = el('div', 'weak-row');
        row.appendChild(el('span', 'small', `JLPT ${h.level} (${h.lengthMode === 'full' ? 'Completo' : 'Mini'}) · ${h.date}`));
        row.appendChild(el('span', `badge ${h.passed ? 'ok' : 'warn'} num`, `${h.pct}% · ${h.passed ? 'Aprovado' : 'Reforçar'}`));
        area.appendChild(row);
      });
    }
  };

  const startExam = (lvl, lenMode) => {
    const exam = buildJLPTExam(lvl, ctx.course, ctx.readings, ctx.conjBank, lenMode);
    let qIdx = 0;
    let remainingSec = exam.timeSec;
    const answers = new Array(exam.questions.length).fill(null);

    const finish = () => {
      stopJLPTMockTimer();
      stopAudio();
      const result = gradeJLPTExam(exam, answers);
      recordMockAttempt(state, lvl, lenMode, result);
      saveState();
      haptic(result.passed ? 'ok' : 'err');
      renderResults(exam, result);
    };

    const paintQ = () => {
      area.textContent = '';
      const q = exam.questions[qIdx];
      const secObj = JLPT_SECTIONS.find((s) => s.id === q.section);

      const top = el('div', 'row between');
      top.style.marginTop = '0';
      top.appendChild(el('span', 'badge info', `${exam.level} · ${secObj ? secObj.label : q.section}`));
      const clk = el('strong', 'num', fmtClock(remainingSec));
      clk.id = 'mock-clock';
      top.appendChild(clk);
      area.appendChild(top);

      const prog = el('div', 'progress');
      const bar = el('div');
      bar.style.width = `${Math.round(((qIdx + 1) / exam.questions.length) * 100)}%`;
      prog.appendChild(bar);
      area.appendChild(prog);

      const card = el('div', 'mock-card');
      card.appendChild(el('div', 'small muted num', `Questão ${qIdx + 1} de ${exam.questions.length}`));

      if (q.passage) {
        const pass = el('div', 'mock-passage jp');
        pass.setAttribute('lang', 'ja');
        if (q.passageTitle) pass.appendChild(el('div', 'small muted', q.passageTitle));
        pass.appendChild(el('p', null, q.passage));
        card.appendChild(pass);
      }

      const pr = el('h3', 'jp', q.prompt);
      pr.style.marginTop = '8px';
      pr.style.whiteSpace = 'pre-line';
      card.appendChild(pr);

      if (q.isListening && q.audio) {
        const ar = el('div', 'row center');
        ar.appendChild(makeAudioBtn(q.audio, 'Ouvir áudio', false));
        ar.appendChild(makeAudioBtn(q.audio, 'Devagar', true));
        card.appendChild(ar);
      }

      const oWrap = el('div', 'options');
      const btns = [];
      q.options.forEach((opt, oi) => {
        const b = el('button', 'jp', opt);
        b.type = 'button';
        if (answers[qIdx] === oi) b.classList.add('selected-mock');
        b.addEventListener('click', () => {
          answers[qIdx] = oi;
          btns.forEach((bx, bi) => bx.classList.toggle('selected-mock', bi === oi));
        });
        btns.push(b);
        oWrap.appendChild(b);
      });
      card.appendChild(oWrap);
      area.appendChild(card);

      const nav = el('div', 'row between');
      const bPrev = el('button', 'secondary', '← Anterior');
      bPrev.type = 'button';
      bPrev.disabled = qIdx === 0;
      bPrev.addEventListener('click', () => { if (qIdx > 0) { qIdx--; paintQ(); } });

      const bFinishNow = el('button', 'secondary', 'Encerrar');
      bFinishNow.type = 'button';
      bFinishNow.addEventListener('click', finish);

      const bNext = el('button', 'primary', qIdx === exam.questions.length - 1 ? 'Finalizar prova' : 'Próxima');
      bNext.type = 'button';
      bNext.addEventListener('click', () => {
        if (qIdx < exam.questions.length - 1) { qIdx++; paintQ(); }
        else finish();
      });
      nav.appendChild(bPrev);
      nav.appendChild(bFinishNow);
      nav.appendChild(bNext);
      area.appendChild(nav);

      if (q.isListening && q.audio) speak(q.audio, false);
    };

    const endAt = Date.now() + exam.timeSec * 1000;
    stopJLPTMockTimer();
    mockTimer = setInterval(() => {
      remainingSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      const clkEl = $('mock-clock');
      if (clkEl) clkEl.textContent = fmtClock(remainingSec);
      if (remainingSec <= 0) finish();
    }, 500);

    paintQ();
  };

  const renderResults = (exam, result) => {
    area.textContent = '';
    const sum = el('div', 'stage');
    sum.appendChild(el('span', result.passed ? 'badge ok' : 'badge warn', result.passed ? `Aprovado no ${exam.level}` : `Reforçar ${exam.level}`));
    sum.appendChild(el('div', 'big-jp serif-jp num', `${result.pct}%`));
    sum.appendChild(el('div', 'meaning', `${result.right} de ${result.total} acertos (corte: 60% geral · 35% por seção)`));
    area.appendChild(sum);

    const bars = el('div', 'level-bars');
    result.sections.forEach((sec) => {
      const row = el('div', 'level-bar-row');
      const head = el('div', 'level-bar-head');
      head.appendChild(el('strong', null, sec.label));
      head.appendChild(el('span', `small num ${sec.passed ? 'muted' : ''}`, `${sec.right}/${sec.total} (${sec.pct}%)`));
      row.appendChild(head);
      const wrap = el('div', sec.passed ? 'progress matcha' : 'progress');
      const b = el('div');
      b.style.width = `${sec.pct}%`;
      wrap.appendChild(b);
      row.appendChild(wrap);
      bars.appendChild(row);
    });
    area.appendChild(bars);

    const errIds = [...new Set(result.mistakes.map((m) => m.itemId).filter((id) => id && ctx.itemIndex[id]))];
    const act = el('div', 'row center');
    if (errIds.length) {
      const bSend = el('button', 'primary', `Enviar ${errIds.length} erro(s) para o SRS`);
      bSend.type = 'button';
      bSend.addEventListener('click', () => {
        const today = todayISO();
        errIds.forEach((id) => {
          const rec = normalizeSRSRecord(state.srs[id], id, today);
          rec.due = today;
          rec.lapses = (rec.lapses || 0) + 1;
          state.srs[id] = rec;
        });
        logActivity(1);
        saveState();
        bSend.textContent = 'Erros agendados no SRS!';
        bSend.disabled = true;
      });
      act.appendChild(bSend);
    }
    const bAgain = el('button', 'secondary', 'Novo simulado');
    bAgain.type = 'button';
    bAgain.addEventListener('click', renderSetup);
    act.appendChild(bAgain);
    area.appendChild(act);

    if (result.mistakes.length) {
      area.appendChild(el('h3', null, `Revisão dos erros (${result.mistakes.length})`));
      result.mistakes.forEach((m) => {
        const card = el('div', 'read-q');
        card.appendChild(el('strong', 'small jp', m.prompt));
        card.appendChild(el('p', 'small', `Sua resposta: ${m.chosenText} · Correta: ${m.answerText}`));
        card.appendChild(el('p', 'small muted', m.explanation));
        area.appendChild(card);
      });
    }
  };

  renderSetup();
}
