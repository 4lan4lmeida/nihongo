# Nihongo v5.3 — PWA de Japonês (N5 ao N1 · 116 lições + 20 leituras + Roleplay + Simulado JLPT + Guias)

Aplicação web 100% estática (HTML/CSS/ES Modules + `data/*.json`, sem bundler obrigatório), offline-first e pensada primeiro para celular, publicada via GitHub Pages.

## Novidades da v5.3 (Refinamento Pedagógico — NHK · Bunkacho · Desvendando)
- **Progressão e correções gramaticais (`data/course-data.json`):** reordenação sequencial das fases 10–12 (`n3_1..n3_12 → n2_1..n2_10 → n1_1..n1_10`), correção da causativa-passiva em `g19` (`〜させられる`, exceção `す → させられる`), substituição de `gram:yamanote` por `〜かどうか`, alinhamento exato dos kanji em `v6`/`v8`, furigana renderizado corretamente nas notas culturais (`renderRuby`) e fechamento de lacunas essenciais N5–N3 (`が`, `の`, `へ`, `KOSOADO`, `あります/います`, `〜ませんか`, números `6–9` e `一万`, mutações fonéticas `300/600/800/3000/8000`, `い vs. な` + `いい` irregular, `110番 ひゃくとおばん / 119番`, perguntas metalinguísticas, `在留カード / 保険証`, `〜が欲しい`, `かしこまりました`, `〜と思います` e 8 onomatopeias cotidianas em `n3_11`).
- **Leituras & Roleplay sem viés:** expansão das 7 leituras curtas para 4 frases tokenizadas (incluindo menção explícita a `山手線` em `r_n5_2` e `一期一会` em `r_n1_1`), correção gramatical `問い直さざるを得ない` em `r_n1_4`, embaralhamento das opções de compreensão e das opções de diálogo (preservado ao alternar `Fala Natural ↔ Livro`).
- **Guias de Referência offline (`js/reference-data.js`) & Dicionário:** aba integrada `Busca Global | Guias de Referência` dentro de `Dicionário & Guias` com 5 guias práticos com áudio (`Partículas pelo uso`, `Pronúncia, Kana & Kanji 80/20`, `Adjetivos & Contadores`, `Onomatopeias` e `Sobrevivência Cívica & Aprendiz Ativo`).
- **Tabela de conjugação & links cruzados:** exibição de dicas (`entry.hint`) e tabela rápida responsiva colapsável no Treinador de Conjugação, rótulos persistentes nos filtros de Conjugação e Leitura, feedback contextual com tradução em `build`/`cloze` e botões `Praticar em Diálogo Real` / `Ler texto graduado` nas lições temáticas.
- **Cache offline atualizado:** [sw.js](sw.js) (`nihongo-shell-v10`, incluindo `./js/reference-data.js`).

## Novidades da v5.2 (Polimento de UX/UI)
- **Tokens em 3 camadas & contraste (`styles.css`):** primitivos Washi/Sumi + semânticos (`--color-bg*`, `--color-text*`, `--color-border*`) mantendo a identidade japonesa e a proporção 60-30-10 com bordas translúcidas (`rgba`), raios concêntricos (`--radius-out: 24px` / `--radius-in: 12px`) e elevação por tom no modo escuro (sombra apenas em camadas flutuantes).
- **1 ação primária por tela & botão pill premium:** destaque vermelho-laca com luz em 4 camadas e padding lateral proporcional (`calc(1rem * pi / 2)`), ações secundárias/terciárias em `.secondary`/`.ghost`, e zona de risco separada em `Progresso`.
- **Modal destrutivo claro (`<dialog id="modal-reset">`):** título verbo + substantivo (`Zerar progresso local?`), consequência explícita e botões `Manter progresso` / `Zerar progresso` (sem `confirm()` nem SIM/NÃO).
- **Formulários & mobile (`375px+`):** rótulos visíveis e persistentes em todos os filtros (`Lições`, `Dicionário`, `Roleplay`, `Simulado JLPT`), inputs/selects com no mínimo `16px` (`enterkeyhint`, `autocomplete`, `autocapitalize`), estados vazios com CTA `Limpar busca e filtros` / `Abrir Prática` e indicador deslizante nas abas (`#tab-indicator`).
- **KPIs com contexto, gráfico narrativo e micro-interações:** rótulo acima + valor tabular + linha de contexto nos cartões de progresso, previsão de 7 dias com frase-conclusão e barra única em destaque, feedback `uxShake` (360ms) em erros de digitação/pares, acordeão suave (`interpolate-size`) e troca de tema sem flash (`.theme-switching`), tudo respeitando `prefers-reduced-motion`.
- **Cache offline atualizado:** [sw.js](sw.js) (`nihongo-shell-v9`).

## Novidades da v5.1
- **Traços guiados 100% offline (estilo Write It! Japanese):** dataset embutido [data/strokes-offline.json](data/strokes-offline.json) com **268 caracteres** (92 Kana + 176 Kanji N5–N1), validador geométrico de ordem/direção/posição inicial ([js/stroke-eval.js](js/stroke-eval.js)), modos `Guiado`, `Sem guia` e `Livre`, dica animada após 2 erros seguidos e fila de `Revisão personalizada`.
- **SRS multimodal progressivo + filtro 80/20 (estilo MosaLingua):** estágios automáticos conforme o domínio (`reps 0` Reconhecer + áudio → `reps 1` Áudio primeiro → `reps 2` PT→JP → `reps 3+` Digitação ativa com IME), modo clássico opcional e filtro de sobrevivência 80/20.
- **Diálogos Naturais / Roleplay (estilo Memrise):** 10 cenários graduados (2 por nível N5–N1, 4 turnos cada em [data/roleplay-data.json](data/roleplay-data.json)), alternância `Fala Natural` ↔ `Livro (Polido)`, notas de nuance, `SpeechRecognition` opcional e `+ Enviar ao SRS`.
- **Simulado JLPT cronometrado (estilo HeyJapan, sem paywall):** 4 seções oficiais (Vocabulário/Kanji, Gramática, Leitura e Escuta) em formato `Mini (12Q · 8 min)` ou `Completo (24Q · 18 min)`, corte seccional (`≥35%`) e geral (`≥60%`), revisão de erros e botão `Enviar erros para o SRS`.
- **Cache offline atualizado:** [sw.js](sw.js) (`nihongo-shell-v8`) inclui todos os novos módulos e JSONs para funcionamento sem internet.

## Novidades da v5.0
- **Arquitetura modular sem build:** [index.html](index.html) enxuto, [styles.css](styles.css) com contraste WCAG AA corrigido nos temas claro/escuro, módulos ES em `js/` e dados em `data/`.
- **4 abas mobile-first:** `Início` · `Lições` · `Prática` · `Progresso`, com cabeçalho minimalista no celular.
- **Coach Inteligente na Home:** analisa vencidos do SRS, pontos críticos, regras fracas de conjugação, escrita, diálogos, simulado JLPT, sequência e leituras pendentes para recomendar o próximo passo ideal + **Timer configurável (`5 / 10 / 15 / 30 min`)**.
- **Treinador de Conjugação (adaptativo):** modo híbrido (4 opções com pegadinhas reais ou digitação com IME), filtros por nível (`N5–N3`), classe (`Godan`, `Ichidan`, `Irregulares`, `Adj い/な`) e formas (`ます`, `て`, `た`, `ない`, potencial, volitiva, passiva, causativa, condicional), explicação passo a passo no erro e envio direto para o SRS.
- **SRS SM-2+ corrigido:** monotonicidade garantida (`Errei < Difícil ≤ Bom < Fácil`), teto consistente de `365d`, fim da super-promoção no mesmo dia, detecção de itens críticos (*leeches*), botão **Desfazer (`Z`)**, filtro por nível e swipe **horizontal** sem conflito com a rolagem.
- **Expansão de conteúdo:** **116 lições** (`+6 N3`, `+5 N2`, `+5 N1`) e **20 Leituras Graduadas** (4 por nível, 4–6 frases, áudio contínuo e 2 perguntas de compreensão cada).
- **Confiabilidade de áudio & offline:** cache negativo de 404, LRU de `AudioBuffer`, áudio lento (`0.65x`) preservando o tom da voz (`preservesPitch`), `#audio-keepalive` dedicado no modo Mãos Livres, teardown seguro de microfone/gravação e limpeza das chaves órfãs no manifesto.
- **Testes automatizados e CI:** unitários Node (`node:test`), `unittest` para `gerar_audio.py`, E2E Playwright (desktop + mobile) e `.github/workflows/ci.yml`.

## Atribuição de dados
- Os vetores de ordem de traços em [data/strokes-offline.json](data/strokes-offline.json) derivam do projeto **KanjiVG** (copyright © Ulrich Apel, [http://kanjivg.tagaini.net](http://kanjivg.tagaini.net)), distribuído sob a licença **Creative Commons Attribution-Share Alike 3.0 (CC BY-SA 3.0)**.

## Como rodar localmente

```bash
python3 gerar_audio.py --serve --port 8000
# Acesse http://localhost:8000/index.html
```

## Áudio neural (`edge-tts`)

O `gerar_audio.py` verifica a existência **real** dos arquivos `.mp3` em `assets/audio/`:

```bash
python3 gerar_audio.py --dry-run                 # Relatório real de cobertura em disco
python3 gerar_audio.py --prune                   # Remove chaves órfãs não referenciadas
python3 gerar_audio.py --phases 1 2 3 4 5        # Gera apenas MP3s faltantes do N5
python3 gerar_audio.py --level N3 N2 N1          # Gera apenas MP3s faltantes de N3–N1
python3 gerar_audio.py                           # Gera todos os MP3s faltantes
python3 gerar_audio.py --verify                  # Valida disco x manifesto
```

## Testes

```bash
node --test tests/unit/*.test.mjs
python3 -m unittest discover -s tests/python -v
python3 tests/e2e/app.spec.py
```
