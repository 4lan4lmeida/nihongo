# Nihongo v4.1.1 — PWA de Japonês (N5 ao N1 · 100 lições + 10 leituras graduadas)

## Novidades da v4.1
* **Furigana Dinâmico por SRS (`ON` → `AUTO` → `OFF`):** no modo `AUTO`, o app oculta automaticamente o furigana dos kanji já dominados no SRS (toque no kanji para espiar).
* **Leitura Graduada (N5–N1):** 10 diálogos/textos interativos com toque em qualquer palavra e botão **+ Enviar para o SRS**.
* **Prática Oral Ativa:** gravação comparativa offline (`MediaRecorder` + medidor `AnalyserNode`) + validação de pronúncia em japonês (`SpeechRecognition ja-JP`).
* **Modo Áudio Mãos Livres + Gestos:** fila contínua com pausa para repetição, **MediaSession API** (controle pelos fones/tela bloqueada), **Screen Wake Lock**, **Vibration API**, **View Transitions** e **Swipe** nos cartões SRS (`← Errei · → Bom · ↑ Fácil`).
* **Rotação de Frases no Cloze:** variação automática de exemplos e lacunas (botão `↻ Variar frase`).
* **Dados & Analytics Offline:** espelho em **IndexedDB**, sincronização entre abas (`BroadcastChannel`), **Dicionário Fuzzy Global** (Romaji → Kana → Kanji → PT), **Heatmap 12 semanas**, **Streak** e **Previsão SRS de 7 dias**.

## Como atualizar `C:\Projetos\nihongo`

```powershell
Expand-Archive -Path "$env:USERPROFILE\Downloads\nihongo-v4.1.1-github-pages.zip" -DestinationPath "C:\Projetos\nihongo" -Force
cd C:\Projetos\nihongo
python gerar_audio.py
git add .
git commit -m "Upgrade Nihongo v4.1.1 — Voz, Leitura Graduada, Furigana SRS e Analytics"
git push
```
