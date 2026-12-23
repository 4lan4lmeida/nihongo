# Nihongo v5.0 — PWA de Japonês (N5 ao N1 · 116 lições + 20 leituras graduadas)

Aplicação web 100% estática (HTML/CSS/ES Modules + `data/*.json`, sem bundler obrigatório), offline-first e pensada primeiro para celular, publicada via GitHub Pages.

## Novidades da v5.0
- **Arquitetura modular sem build:** [index.html](index.html) enxuto, [styles.css](styles.css) com contraste WCAG AA corrigido nos temas claro/escuro, módulos ES em `js/` e dados em `data/` cacheados pelo [sw.js](sw.js) (`v7`).
- **4 abas mobile-first:** `Início` · `Lições` · `Prática` · `Progresso`, com cabeçalho minimalista no celular.
- **Coach Inteligente na Home:** analisa vencidos do SRS, pontos críticos, regras fracas de conjugação, sequência e leituras pendentes para recomendar o próximo passo ideal + **Timer configurável (`5 / 10 / 15 / 30 min`)**.
- **Treinador de Conjugação (adaptativo):** modo híbrido (4 opções com pegadinhas reais ou digitação com IME), filtros por nível (`N5–N3`), classe (`Godan`, `Ichidan`, `Irregulares`, `Adj い/な`) e formas (`ます`, `て`, `た`, `ない`, potencial, volitiva, passiva, causativa, condicional), explicação passo a passo no erro e envio direto para o SRS.
- **SRS SM-2+ corrigido:** monotonicidade garantida (`Errei < Difícil ≤ Bom < Fácil`), teto consistente de `365d`, fim da super-promoção no mesmo dia, detecção de itens críticos (*leeches*), botão **Desfazer (`Z`)**, filtro por nível e swipe **horizontal** sem conflito com a rolagem.
- **Expansão de conteúdo:** **116 lições** (`+6 N3`, `+5 N2`, `+5 N1`, incluindo lições de Kanji N3/N2/N1 prontas para KanjiVG) e **20 Leituras Graduadas** (4 por nível, 4–6 frases, áudio contínuo e 2 perguntas de compreensão cada).
- **Confiabilidade de áudio & offline:** cache negativo de 404, LRU de `AudioBuffer`, áudio lento (`0.65x`) preservando o tom da voz (`preservesPitch`), `#audio-keepalive` dedicado no modo Mãos Livres, teardown seguro de microfone/gravação e limpeza das chaves órfãs no manifesto.
- **Testes automatizados e CI:** unitários Node (`node:test`), `unittest` para `gerar_audio.py`, E2E Playwright (desktop + mobile) e `.github/workflows/ci.yml`.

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
