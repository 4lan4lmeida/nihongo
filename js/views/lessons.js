// Lessons Tab (Lições): Debounced 116-lesson track + Lesson Runner (Aprender -> Praticar)
// Uses fixed exercises.js (no duplicate cloze options, ruby-preserved blocks, disabled post-answer swap)
// and recordPracticeResult (no same-day SRS over-promotion!).

import { makeAudioBtn, preloadItemAudio, speak, stopAudio } from '../audio.js';
import { recommendedLesson } from '../coach.js';
import { buildExercises } from '../exercises.js';
import { attachIME, matchReadingAnswer } from '../ime.js';
import { recordPracticeResult, seedLessonIntoSRS } from '../srs.js';
import { getState, logActivity, saveState } from '../state.js';
import { $, debounce, el, getMasteredWordsSet, renderRuby, shuffle, toPlain, toReading } from '../utils.js';

let currentLessonId = null;
let currentStage = 'learn';
let phaseSelectReady = false;
let lastCtx = null;
let mapFiltersBound = false;

const LESSON_PRACTICE_LINKS = {
  b6: { roleplay: 'rp_n5_konbini', read: 'r_n5_1' },
  v10: { roleplay: 'rp_n5_konbini', read: 'r_n5_1' },
  v1: { roleplay: 'rp_n5_station', read: 'r_n5_2' },
  v2: { roleplay: 'rp_n4_ramen', read: 'r_n4_2' },
  g4: { roleplay: 'rp_n4_ramen', read: 'r_n4_2' },
  v5: { roleplay: 'rp_n4_pharmacy' },
  pr2: { roleplay: 'rp_n4_pharmacy' },
  n3_12: { roleplay: 'rp_n4_pharmacy' },
  n3_1: { roleplay: 'rp_n3_izakaya', read: 'r_n3_1' },
  n3_6: { roleplay: 'rp_n3_izakaya', read: 'r_n3_1' },
  n3_4: { roleplay: 'rp_n3_refusal' },
  n2_4: { roleplay: 'rp_n2_schedule', read: 'r_n2_1' },
  n2_5: { roleplay: 'rp_n2_schedule', read: 'r_n2_1' },
  n2_10: { roleplay: 'rp_n2_hourensou' },
  n1_5: { roleplay: 'rp_n1_debate', read: 'r_n1_2' },
};

export function getCurrentLessonContext() {
  return { id: currentLessonId, stage: currentStage };
}

function getRubyOpts(ctx) {
  const state = getState();
  return {
    mode: state.furiganaMode || 'on',
    masteredWords: getMasteredWordsSet(state, ctx.itemIndex),
  };
}

function lessonPreview(lic) {
  if (lic.kind === 'kana') return (lic.items || []).slice(0, 5).map((i) => i.text).join(' ');
  if (lic.kind === 'kanji') return (lic.items || []).slice(0, 5).map((i) => i.text).join(' · ');
  return toPlain((lic.items[0] && lic.items[0].text) || '');
}

export function renderLessonsView(ctx) {
  lastCtx = ctx;
  if (!phaseSelectReady) {
    const sel = $('map-phase-filter');
    sel.textContent = '';
    const allOpt = el('option', null, 'Todas as fases');
    allOpt.value = 'all';
    sel.appendChild(allOpt);
    ctx.course.phases.forEach((p) => {
      const o = el('option', null, `${p.level} · ${p.title}`);
      o.value = String(p.id);
      sel.appendChild(o);
    });
    phaseSelectReady = true;
  }

  if (!mapFiltersBound) {
    mapFiltersBound = true;
    $('map-search').addEventListener('input', debounce(() => renderCourseMapOnly(lastCtx), 120));
    $('map-level-filter').addEventListener('change', () => renderCourseMapOnly(lastCtx));
    $('map-phase-filter').addEventListener('change', () => renderCourseMapOnly(lastCtx));
  }

  if (currentLessonId && !$('lessons-runner-pane').hidden) {
    openLesson(ctx, currentLessonId, currentStage, false);
  } else {
    $('lessons-map-pane').hidden = false;
    $('lessons-runner-pane').hidden = true;
    renderCourseMapOnly(ctx);
  }
}

export function showLessonsMap(ctx) {
  stopAudio();
  ctx.setShortcutHandler(null);
  currentLessonId = null;
  $('lessons-runner-pane').hidden = true;
  $('lessons-map-pane').hidden = false;
  renderCourseMapOnly(ctx);
}

export function renderCourseMapOnly(ctx) {
  const state = getState();
  const lessons = ctx.course.lessons;
  const done = lessons.filter((l) => state.lessons[l.id] && state.lessons[l.id].learned).length;
  const rec = recommendedLesson(ctx.course, state);
  const q = ($('map-search').value || '').trim().toLowerCase();
  const lvl = $('map-level-filter').value;
  const phFilter = $('map-phase-filter').value;

  $('map-summary').textContent = `${done} de ${lessons.length} lições concluídas · ${Object.keys(ctx.itemIndex).filter((id) => !id.startsWith('custom:')).length} itens canônicos.`;

  const map = $('course-map');
  map.textContent = '';

  ctx.course.phases.forEach((ph) => {
    if (lvl !== 'all' && ph.level !== lvl) return;
    if (phFilter !== 'all' && String(ph.id) !== phFilter) return;

    const phLessons = lessons.filter((l) => {
      if (l.phase !== ph.id) return false;
      if (!q) return true;
      const hay = `${l.title} ${l.subtitle} ${l.level} ${ph.title} ${(l.items || []).map((i) => toPlain(i.text) + ' ' + (i.meaning || '')).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
    if (!phLessons.length) return;

    const doneInPhase = lessons.filter((l) => l.phase === ph.id && state.lessons[l.id] && state.lessons[l.id].learned).length;
    const totalInPhase = lessons.filter((l) => l.phase === ph.id).length;

    const det = el('details', 'phase-group');
    if (q || lvl !== 'all' || phFilter !== 'all' || (rec && rec.phase === ph.id) || (ph.id === 1 && done === 0)) {
      det.open = true;
    }

    const sum = el('summary');
    const pCls = ph.level === 'N4' ? 'phase-num n4' : ph.level === 'N3' ? 'phase-num n3' : ph.level === 'N2' ? 'phase-num n2' : ph.level === 'N1' ? 'phase-num n1' : 'phase-num';
    sum.appendChild(el('div', pCls, String(ph.id)));
    const meta = el('div', 'phase-meta');
    meta.appendChild(el('h3', null, ph.title));
    meta.appendChild(el('p', 'muted small', `${ph.desc} (${doneInPhase}/${totalInPhase})`));
    sum.appendChild(meta);
    sum.appendChild(el('span', 'phase-chev', '▾'));
    det.appendChild(sum);

    const grid = el('div', 'lesson-grid');
    phLessons.forEach((lic) => {
      const ls = state.lessons[lic.id];
      const isRec = rec && rec.id === lic.id;
      const card = el('button', 'lesson-card' + (isRec ? ' today' : ''));
      card.type = 'button';
      if (ls && ls.learned) card.appendChild(el('span', 'badge ok', 'Concluída'));
      else if (isRec) card.appendChild(el('span', 'badge today', 'Próxima'));
      else card.appendChild(el('span', lic.level === 'N1' ? 'badge n1' : 'badge info', lic.level));

      card.appendChild(el('span', 'title', lic.title));
      const prev = el('span', 'preview jp', lessonPreview(lic));
      prev.setAttribute('lang', 'ja');
      card.appendChild(prev);
      const countTxt = `${(lic.items || []).length} itens · ${(lic.sentences || []).length} frases`;
      card.appendChild(el('span', 'meta num', ls && ls.best != null ? `${countTxt} · melhor ${ls.best}%` : countTxt));
      card.addEventListener('click', () => openLesson(ctx, lic.id, 'learn', true));
      grid.appendChild(card);
    });
    det.appendChild(grid);
    map.appendChild(det);
  });

  if (!map.children.length) {
    const empty = el('div', 'empty-state');
    empty.appendChild(el('p', 'muted small', 'Nenhuma lição encontrada para este filtro.'));
    const bClear = el('button', 'secondary', 'Limpar busca e filtros');
    bClear.type = 'button';
    bClear.addEventListener('click', () => {
      $('map-search').value = '';
      $('map-level-filter').value = 'all';
      $('map-phase-filter').value = 'all';
      renderCourseMapOnly(ctx);
      $('map-search').focus();
    });
    empty.appendChild(bClear);
    map.appendChild(empty);
  }
}

export function openLesson(ctx, id, stage = 'learn', moveFocus = true) {
  lastCtx = ctx;
  const lic = ctx.course.lessons.find((l) => l.id === id);
  if (!lic) return;
  currentLessonId = id;
  currentStage = stage;
  stopAudio();
  ctx.setShortcutHandler(null);

  $('lessons-map-pane').hidden = true;
  const pane = $('lessons-runner-pane');
  pane.hidden = false;
  pane.textContent = '';

  const headCard = el('div', 'card');
  const topRow = el('div', 'row between');
  topRow.style.marginTop = '0';
  const back = el('button', 'secondary', '← Voltar à trilha');
  back.type = 'button';
  back.addEventListener('click', () => showLessonsMap(ctx));
  topRow.appendChild(back);
  topRow.appendChild(el('span', lic.level === 'N1' ? 'badge n1' : 'badge info', `${lic.level} · Fase ${lic.phase}`));
  headCard.appendChild(topRow);

  const h1 = el('h1', null, lic.title);
  h1.style.marginTop = '10px';
  h1.tabIndex = -1;
  headCard.appendChild(h1);
  headCard.appendChild(el('p', 'muted small', lic.subtitle));

  const stageSeg = el('div', 'segmented');
  stageSeg.setAttribute('role', 'group');
  stageSeg.setAttribute('aria-label', 'Etapa da lição');
  const bLearn = el('button', stage === 'learn' ? 'active' : '', '1. Aprender');
  bLearn.type = 'button';
  bLearn.setAttribute('aria-pressed', String(stage === 'learn'));
  const bPrac = el('button', stage === 'practice' ? 'active' : '', '2. Praticar');
  bPrac.type = 'button';
  bPrac.setAttribute('aria-pressed', String(stage === 'practice'));
  bLearn.addEventListener('click', () => openLesson(ctx, id, 'learn', true));
  bPrac.addEventListener('click', () => openLesson(ctx, id, 'practice', true));
  stageSeg.appendChild(bLearn);
  stageSeg.appendChild(bPrac);
  headCard.appendChild(stageSeg);
  pane.appendChild(headCard);

  if (stage === 'learn') renderLearnStage(ctx, pane, lic);
  else renderPracticeStage(ctx, pane, lic);

  if (moveFocus) {
    setTimeout(() => h1.focus(), 30);
  }
}

function renderLearnStage(ctx, pane, lic) {
  const rubyOpts = getRubyOpts(ctx);

  if (lic.grammarCard) {
    const gc = el('div', 'grammar-card');
    gc.appendChild(el('h2', null, lic.grammarCard.title));
    if (lic.grammarCard.formula) gc.appendChild(el('div', 'formula jp', lic.grammarCard.formula));
    gc.appendChild(el('p', null, lic.grammarCard.summary));
    if (lic.grammarCard.points && lic.grammarCard.points.length) {
      const ul = el('ul');
      lic.grammarCard.points.forEach((pt) => {
        const li = el('li');
        li.appendChild(renderRuby(pt, rubyOpts));
        ul.appendChild(li);
      });
      gc.appendChild(ul);
    }
    pane.appendChild(gc);
  }

  const card = el('div', 'card');
  const slides = [];
  (lic.items || []).forEach((it) => slides.push({ kind: 'item', data: it }));
  (lic.words || []).forEach((w) => slides.push({ kind: 'word', data: w }));
  (lic.sentences || []).forEach((s) => slides.push({ kind: 'sentence', data: s }));
  if (!slides.length) {
    card.appendChild(el('p', 'muted', 'Esta lição ainda não possui slides.'));
    pane.appendChild(card);
    return;
  }

  let idx = 0;
  const metaRow = el('div', 'row between');
  metaRow.style.marginTop = '0';
  const counter = el('span', 'small muted num');
  const typeBadge = el('span', 'badge info');
  metaRow.appendChild(typeBadge);
  metaRow.appendChild(counter);
  card.appendChild(metaRow);

  const prog = el('div', 'progress');
  const pBar = el('div');
  prog.appendChild(pBar);
  card.appendChild(prog);

  const stage = el('div', 'stage');
  card.appendChild(stage);

  const navRow = el('div', 'row between');
  const bPrev = el('button', 'secondary', '← Anterior');
  bPrev.type = 'button';
  const bNext = el('button', 'primary', 'Próximo');
  bNext.type = 'button';
  navRow.appendChild(bPrev);
  navRow.appendChild(bNext);
  card.appendChild(navRow);

  const drawSlide = () => {
    const sl = slides[idx];
    if (slides[idx + 1]) preloadItemAudio(slides[idx + 1].data);
    counter.textContent = `${idx + 1}/${slides.length}`;
    pBar.style.width = `${Math.round(((idx + 1) / slides.length) * 100)}%`;
    bPrev.disabled = idx === 0;
    bNext.textContent = idx === slides.length - 1 ? 'Ir para Praticar' : 'Próximo';
    stage.textContent = '';

    if (sl.kind === 'item') {
      const it = sl.data;
      typeBadge.textContent = it.kind === 'kana' ? 'Letra' : it.kind === 'kanji' ? 'Kanji' : it.kind === 'grammar' ? 'Gramática' : 'Vocabulário';
      const big = el('div', it.kind === 'kana' || it.kind === 'kanji' ? 'big-jp jp' : 'med-jp jp');
      big.setAttribute('lang', 'ja');
      big.appendChild(renderRuby(it.text, rubyOpts));
      stage.appendChild(big);
      if (it.sound) stage.appendChild(el('div', 'meaning', `Som: ${it.sound}`));
      if (it.reading && it.kind !== 'kana') stage.appendChild(el('div', 'muted jp', it.reading));
      if (it.meaning) stage.appendChild(el('div', 'meaning', it.meaning));
      if (it.formula) stage.appendChild(el('p', 'note jp', it.formula));
      if (it.mnemonic) stage.appendChild(el('p', 'note', it.mnemonic));
      const aRow = el('div', 'row center');
      aRow.appendChild(makeAudioBtn(it, 'Ouvir', false));
      aRow.appendChild(makeAudioBtn(it, 'Devagar', true));
      stage.appendChild(aRow);
    } else if (sl.kind === 'word') {
      const w = sl.data;
      typeBadge.textContent = 'Palavra';
      const med = el('div', 'med-jp jp');
      med.setAttribute('lang', 'ja');
      med.appendChild(renderRuby(w.text, rubyOpts));
      stage.appendChild(med);
      if (w.reading) stage.appendChild(el('div', 'muted jp', w.reading));
      stage.appendChild(el('div', 'meaning', w.meaning));
      const aRow = el('div', 'row center');
      aRow.appendChild(makeAudioBtn(w, 'Ouvir', false));
      aRow.appendChild(makeAudioBtn(w, 'Devagar', true));
      stage.appendChild(aRow);
    } else {
      const s = sl.data;
      typeBadge.textContent = 'Frase';
      const med = el('div', 'med-jp jp');
      med.setAttribute('lang', 'ja');
      med.appendChild(renderRuby(s.text, rubyOpts));
      stage.appendChild(med);
      stage.appendChild(el('div', 'meaning', s.meaning));
      const aRow = el('div', 'row center');
      aRow.appendChild(makeAudioBtn(s.text, 'Ouvir', false));
      aRow.appendChild(makeAudioBtn(s.text, 'Devagar', true));
      stage.appendChild(aRow);
    }
  };

  bPrev.addEventListener('click', () => { if (idx > 0) { idx--; drawSlide(); } });
  bNext.addEventListener('click', () => {
    if (idx < slides.length - 1) { idx++; drawSlide(); }
    else openLesson(ctx, lic.id, 'practice', true);
  });

  ctx.setShortcutHandler((ev) => {
    if (ev.key === 'r' || ev.key === 'R') speak(slides[idx].data);
    else if (ev.key === 'ArrowRight' || ev.key === 'Enter') bNext.click();
    else if (ev.key === 'ArrowLeft') bPrev.click();
  });

  drawSlide();
  pane.appendChild(card);

  if (lic.culture) {
    const cul = el('div', 'card');
    cul.appendChild(el('h3', null, 'Nota cultural'));
    const culP = el('p', 'muted small');
    culP.appendChild(renderRuby(lic.culture, rubyOpts));
    cul.appendChild(culP);
    pane.appendChild(cul);
  }

  const links = LESSON_PRACTICE_LINKS[lic.id];
  if (links && (links.roleplay || links.read)) {
    const linkCard = el('div', 'card');
    linkCard.appendChild(el('h3', null, 'Aplicar em situação real'));
    const lRow = el('div', 'row');
    if (links.roleplay) {
      const bRp = el('button', 'secondary', 'Praticar em Diálogo Real');
      bRp.type = 'button';
      bRp.addEventListener('click', () => ctx.dispatchAction({ actionType: 'roleplay', payload: { id: links.roleplay } }));
      lRow.appendChild(bRp);
    }
    if (links.read) {
      const bRd = el('button', 'secondary', 'Ler texto graduado');
      bRd.type = 'button';
      bRd.addEventListener('click', () => ctx.dispatchAction({ actionType: 'read', payload: { id: links.read } }));
      lRow.appendChild(bRd);
    }
    linkCard.appendChild(lRow);
    pane.appendChild(linkCard);
  }
}

function renderPracticeStage(ctx, pane, lic) {
  const state = getState();
  const rubyOpts = getRubyOpts(ctx);
  const qs = buildExercises(lic, ctx.course.lessons, state);
  saveState(true); // persist clozeCursor rotation silently

  const card = el('div', 'card');
  if (!qs.length) {
    card.appendChild(el('p', 'muted', 'Sem exercícios disponíveis para esta lição.'));
    pane.appendChild(card);
    return;
  }

  let idx = 0;
  let score = 0;
  let answeredCurrent = false;

  const topRow = el('div', 'row between');
  topRow.style.marginTop = '0';
  const tagEl = el('span', 'badge info');
  const cntEl = el('span', 'small muted num');
  topRow.appendChild(tagEl);
  topRow.appendChild(cntEl);
  card.appendChild(topRow);

  const prog = el('div', 'progress');
  const pBar = el('div');
  prog.appendChild(pBar);
  card.appendChild(prog);

  const qBox = el('div');
  card.appendChild(qBox);
  const fbBox = el('div');
  fbBox.setAttribute('aria-live', 'polite');
  card.appendChild(fbBox);
  const nextRow = el('div', 'row center');
  card.appendChild(nextRow);

  const finishQ = (ok, itemId, msg, isSoft = false) => {
    if (answeredCurrent) return;
    answeredCurrent = true;
    if (ok) score++;
    if (itemId) {
      recordPracticeResult(state, ctx.itemIndex, itemId, ok);
      saveState();
    } else {
      if (ok) state.stats.right++; else state.stats.wrong++;
      logActivity(1);
      saveState();
    }
    fbBox.textContent = '';
    fbBox.appendChild(el('div', `feedback ${isSoft ? 'soft' : ok ? 'ok' : 'err'}`, msg));
    nextRow.textContent = '';
    const bNext = el('button', 'primary', idx === qs.length - 1 ? 'Ver resultado' : 'Próximo');
    bNext.type = 'button';
    bNext.addEventListener('click', () => {
      idx++;
      if (idx < qs.length) drawQ();
      else showFinish();
    });
    nextRow.appendChild(bNext);
    setTimeout(() => bNext.focus(), 20);
  };

  const showFinish = () => {
    ctx.setShortcutHandler(null);
    const pct = Math.round((score / qs.length) * 100);
    const prev = state.lessons[lic.id] || {};
    state.lessons[lic.id] = { learned: true, best: Math.max(prev.best || 0, pct), doneAt: Date.now() };
    seedLessonIntoSRS(state, lic);
    logActivity(3);
    saveState();

    qBox.textContent = '';
    fbBox.textContent = '';
    nextRow.textContent = '';
    tagEl.textContent = 'Concluída';
    pBar.style.width = '100%';

    const st = el('div', 'stage');
    st.appendChild(el('div', 'big-jp serif-jp', `${pct}%`));
    st.appendChild(el('div', 'meaning', `${score} de ${qs.length} acertos`));
    st.appendChild(el('p', 'note', 'Lição marcada como concluída e itens adicionados ao seu SRS inteligente.'));
    const row = el('div', 'row center');
    const bAgain = el('button', 'secondary', 'Refazer exercícios');
    bAgain.type = 'button';
    bAgain.addEventListener('click', () => openLesson(ctx, lic.id, 'practice', true));
    const nextLic = recommendedLesson(ctx.course, state);
    const bBack = el('button', 'primary', nextLic && nextLic.id !== lic.id ? 'Próxima lição' : 'Voltar à trilha');
    bBack.type = 'button';
    bBack.addEventListener('click', () => {
      if (nextLic && nextLic.id !== lic.id) openLesson(ctx, nextLic.id, 'learn', true);
      else showLessonsMap(ctx);
    });
    row.appendChild(bAgain);
    row.appendChild(bBack);
    st.appendChild(row);
    qBox.appendChild(st);
  };

  const drawQ = () => {
    const q = qs[idx];
    answeredCurrent = false;
    tagEl.textContent = q.tag;
    cntEl.textContent = `${idx + 1}/${qs.length}`;
    pBar.style.width = `${Math.round(((idx + 1) / qs.length) * 100)}%`;
    qBox.textContent = '';
    fbBox.textContent = '';
    nextRow.textContent = '';
    ctx.setShortcutHandler(null);

    if (q.type === 'mc') {
      const st = el('div', 'stage');
      const pr = el('div', `${q.promptCls || 'med-jp'} jp`);
      pr.setAttribute('lang', 'ja');
      pr.appendChild(renderRuby(q.prompt, rubyOpts));
      st.appendChild(pr);
      st.appendChild(el('p', 'muted small', q.sub));
      if (q.audio) {
        const ar = el('div', 'row center');
        ar.appendChild(makeAudioBtn(q.audio, 'Ouvir', false));
        st.appendChild(ar);
        if (q.autoPlay) speak(q.audio, false);
      }
      qBox.appendChild(st);

      const optsWrap = el('div', 'options');
      const btns = [];
      q.options.forEach((opt) => {
        const b = el('button', null, '');
        b.type = 'button';
        b.appendChild(renderRuby(opt, rubyOpts));
        b.addEventListener('click', () => {
          if (answeredCurrent) return;
          const ok = opt === q.answer;
          b.classList.add(ok ? 'correct' : 'wrong');
          if (!ok) {
            btns.forEach((bx) => { if (bx.dataset.val === q.answer) bx.classList.add('correct'); });
          }
          btns.forEach((bx) => { bx.disabled = true; });
          finishQ(ok, q.itemId, ok ? `Correto! ${q.explain}` : `Resposta: ${toPlain(q.answer)}. ${q.explain}`);
        });
        b.dataset.val = opt;
        btns.push(b);
        optsWrap.appendChild(b);
      });
      qBox.appendChild(optsWrap);

      ctx.setShortcutHandler((ev) => {
        if ((ev.key === 'r' || ev.key === 'R') && q.audio) speak(q.audio);
        else if (['1', '2', '3', '4'].includes(ev.key)) {
          const b = btns[Number(ev.key) - 1];
          if (b && !b.disabled) b.click();
        } else if (ev.key === 'Enter' && answeredCurrent) {
          const nx = nextRow.querySelector('button');
          if (nx) nx.click();
        }
      });
    } else if (q.type === 'pairs') {
      qBox.appendChild(el('p', 'muted small', q.sub));
      const grid = el('div', 'pairs-grid');
      const colL = el('div', 'pairs-col');
      const colR = el('div', 'pairs-col');
      let selL = null;
      let selR = null;
      let mistakes = 0;
      let matched = 0;

      const leftItems = shuffle(q.pairs);
      const rightItems = shuffle(q.pairs);
      const lBtns = new Map();
      const rBtns = new Map();

      const checkPair = () => {
        if (!selL || !selR) return;
        const ok = selL === selR;
        const bl = lBtns.get(selL);
        const br = rBtns.get(selR);
        if (ok) {
          bl.classList.remove('selected');
          br.classList.remove('selected');
          bl.classList.add('matched');
          br.classList.add('matched');
          matched++;
          if (matched === q.pairs.length) {
            finishQ(
              mistakes === 0,
              null,
              mistakes === 0 ? 'Todos os pares corretos de primeira!' : `Concluído com ${mistakes} erro(s) — itens errados agendados no SRS para hoje.`
            );
          }
        } else {
          mistakes++;
          recordPracticeResult(state, ctx.itemIndex, selL, false);
          saveState();
          bl.classList.add('shake');
          br.classList.add('shake');
          setTimeout(() => {
            bl.classList.remove('shake', 'selected');
            br.classList.remove('shake', 'selected');
          }, 380);
        }
        selL = null;
        selR = null;
      };

      leftItems.forEach((p) => {
        const b = el('button', 'pair-btn jp', p.left);
        b.type = 'button';
        b.addEventListener('click', () => {
          lBtns.forEach((x) => x.classList.remove('selected'));
          selL = p.id;
          b.classList.add('selected');
          if (p.audio) speak(p.audio, false);
          checkPair();
        });
        lBtns.set(p.id, b);
        colL.appendChild(b);
      });
      rightItems.forEach((p) => {
        const b = el('button', 'pair-btn', p.right);
        b.type = 'button';
        b.addEventListener('click', () => {
          rBtns.forEach((x) => x.classList.remove('selected'));
          selR = p.id;
          b.classList.add('selected');
          checkPair();
        });
        rBtns.set(p.id, b);
        colR.appendChild(b);
      });

      grid.appendChild(colL);
      grid.appendChild(colR);
      qBox.appendChild(grid);
    } else if (q.type === 'build') {
      const st = el('div', 'stage');
      st.appendChild(el('div', 'meaning', q.sentence.meaning));
      st.appendChild(el('p', 'muted small', 'Toque nos blocos na ordem correta para montar a frase.'));
      qBox.appendChild(st);

      const assembly = el('div', 'assembly-box');
      const pool = el('div', 'row center');
      const chosen = [];
      const available = q.scrambled.slice();

      const redraw = () => {
        assembly.textContent = '';
        pool.textContent = '';
        chosen.forEach((chip, ci) => {
          const b = el('button', 'chip-block in-box jp');
          b.type = 'button';
          b.appendChild(renderRuby(chip.raw, rubyOpts));
          b.addEventListener('click', () => {
            if (answeredCurrent) return;
            chosen.splice(ci, 1);
            available.push(chip);
            redraw();
          });
          assembly.appendChild(b);
        });
        available.forEach((chip, ai) => {
          const b = el('button', 'chip-block jp');
          b.type = 'button';
          b.appendChild(renderRuby(chip.raw, rubyOpts));
          b.addEventListener('click', () => {
            if (answeredCurrent) return;
            available.splice(ai, 1);
            chosen.push(chip);
            redraw();
          });
          pool.appendChild(b);
        });
      };
      redraw();
      qBox.appendChild(assembly);
      qBox.appendChild(pool);

      const actRow = el('div', 'row center');
      const bCheck = el('button', 'primary', 'Conferir frase');
      bCheck.type = 'button';
      bCheck.addEventListener('click', () => {
        if (answeredCurrent) return;
        const built = chosen.map((c) => c.plain).join('');
        const target = q.blocks.join('');
        const ok = built === target;
        bCheck.disabled = true;
        finishQ(ok, null, ok ? `Perfeito! ${target} — ${q.sentence.meaning}` : `Ordem correta: ${target} — ${q.sentence.meaning}`);
        if (ok) speak(target, false);
      });
      actRow.appendChild(makeAudioBtn(q.sentence.text, 'Ouvir', false));
      actRow.appendChild(bCheck);
      qBox.appendChild(actRow);
    } else if (q.type === 'cloze') {
      let curS = q.sentence;
      let curAlt = q.altIdx || 0;
      let inputMode = 'pick';

      const wrap = el('div');
      const renderCloze = () => {
        wrap.textContent = '';
        const cl = curS.cloze;
        const ansPlain = toPlain(cl.answer);
        const ansRead = toReading(cl.answer);
        const script = /^[\u30a0-\u30ffー]+$/.test(ansPlain) ? 'katakana' : 'hiragana';

        const sentLine = el('div', 'cloze-sentence jp');
        sentLine.setAttribute('lang', 'ja');
        sentLine.appendChild(renderRuby(cl.before, rubyOpts));
        sentLine.appendChild(el('span', 'cloze-blank', '＿'));
        sentLine.appendChild(renderRuby(cl.after, rubyOpts));
        wrap.appendChild(sentLine);
        wrap.appendChild(el('p', 'muted small', `${curS.meaning} · Dica: ${cl.hint}`));

        const modeRow = el('div', 'row center');
        const mPick = el('button', inputMode === 'pick' ? 'secondary active' : 'secondary', 'Escolher opção');
        mPick.type = 'button';
        mPick.setAttribute('aria-pressed', String(inputMode === 'pick'));
        const mType = el('button', inputMode === 'type' ? 'secondary active' : 'secondary', 'Digitar (IME)');
        mType.type = 'button';
        mType.setAttribute('aria-pressed', String(inputMode === 'type'));
        const bSwap = el('button', 'secondary', '↻ Variar frase');
        bSwap.type = 'button';
        bSwap.disabled = answeredCurrent || !q.altPool || q.altPool.length <= 1;

        mPick.addEventListener('click', () => { if (!answeredCurrent) { inputMode = 'pick'; renderCloze(); } });
        mType.addEventListener('click', () => { if (!answeredCurrent) { inputMode = 'type'; renderCloze(); } });
        bSwap.addEventListener('click', () => {
          if (answeredCurrent || !q.altPool || q.altPool.length <= 1) return;
          curAlt = (curAlt + 1) % q.altPool.length;
          curS = q.altPool[curAlt];
          fbBox.textContent = '';
          renderCloze();
        });
        modeRow.appendChild(mPick);
        modeRow.appendChild(mType);
        modeRow.appendChild(bSwap);
        wrap.appendChild(modeRow);

        if (inputMode === 'pick') {
          const opts = shuffle([cl.answer, ...(cl.distractors || []).filter((d) => toPlain(d) !== ansPlain).slice(0, 3)]);
          const oWrap = el('div', 'options');
          const btns = [];
          opts.forEach((opt) => {
            const b = el('button', 'jp');
            b.type = 'button';
            b.dataset.val = toPlain(opt);
            b.appendChild(renderRuby(opt, rubyOpts));
            b.addEventListener('click', () => {
              if (answeredCurrent) return;
              const ok = toPlain(opt) === ansPlain;
              b.classList.add(ok ? 'correct' : 'wrong');
              if (!ok) {
                btns.forEach((bx) => { if (bx.dataset.val === ansPlain) bx.classList.add('correct'); });
              }
              btns.forEach((bx) => { bx.disabled = true; });
              bSwap.disabled = true;
              finishQ(ok, null, ok ? `Correto! ${toPlain(curS.text)} (${curS.meaning})` : `Resposta correta: ${ansPlain} (${ansRead}). ${curS.meaning}`);
              if (ok) speak(curS.text, false);
            });
            btns.push(b);
            oWrap.appendChild(b);
          });
          wrap.appendChild(oWrap);
        } else {
          const inp = el('input', 'ime-input jp');
          inp.type = 'text';
          inp.setAttribute('enterkeyhint', 'done');
          inp.setAttribute('autocomplete', 'off');
          inp.setAttribute('autocapitalize', 'none');
          inp.setAttribute('aria-label', 'Digite a palavra que completa a lacuna em romaji ou kana');
          inp.placeholder = script === 'katakana' ? 'Digite em romaji (ex.: kohi-)' : 'Digite em romaji ou kana';
          attachIME(inp, () => script);
          const bCheck = el('button', 'primary', 'Conferir');
          bCheck.type = 'button';
          bCheck.addEventListener('click', () => {
            if (answeredCurrent) return;
            const res = matchReadingAnswer(inp.value, ansPlain, ansRead, script);
            if (res.wrongScript) {
              inp.classList.remove('is-shake');
              void inp.offsetWidth;
              inp.classList.add('is-shake');
              setTimeout(() => inp.classList.remove('is-shake'), 380);
              fbBox.textContent = '';
              fbBox.appendChild(el('div', 'feedback soft', `Quase! Digite em ${res.expectedScript === 'katakana' ? 'Katakana' : 'Hiragana'}.`));
              return;
            }
            if (!res.ok) {
              inp.classList.remove('is-shake');
              void inp.offsetWidth;
              inp.classList.add('is-shake');
              setTimeout(() => inp.classList.remove('is-shake'), 380);
            }
            inp.disabled = true;
            bCheck.disabled = true;
            bSwap.disabled = true;
            finishQ(res.ok, null, res.ok ? `Correto! ${toPlain(curS.text)} (${curS.meaning})` : `Resposta correta: ${ansPlain} (${ansRead}). ${curS.meaning}`);
            if (res.ok) speak(curS.text, false);
          });
          inp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              if (!answeredCurrent) bCheck.click();
              else {
                const nx = nextRow.querySelector('button');
                if (nx) nx.click();
              }
            }
          });
          wrap.appendChild(inp);
          const rBtn = el('div', 'row center');
          rBtn.appendChild(bCheck);
          wrap.appendChild(rBtn);
        }
      };
      renderCloze();
      qBox.appendChild(wrap);
    }
  };

  drawQ();
  pane.appendChild(card);
}
