# Nihongo v5.2 — PWA de Japonês (N5 ao N1 · 116 lições + 20 leituras + Roleplay + Simulado JLPT)

Aplicação web 100% estática (HTML/CSS/ES Modules + `data/*.json`, sem bundler obrigatório), offline-first e pensada primeiro para celular, publicada via GitHub Pages.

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
