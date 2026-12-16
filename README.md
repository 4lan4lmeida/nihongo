# Nihongo v4.0 — PWA de Japonês (N5 ao N1 · 100 lições)

App web progressivo (PWA) 100% estático com **100 lições validadas** (**49 N5 · 35 N4 · 6 N3 · 5 N2 · 5 N1**), **116 kanji**, furigana inline `{kanji|leitura}`, IME Romaji→Kana com Soft-Fail, animação vetorial **KanjiVG**, áudio híbrido MP3/TTS, **Keigo de negócios**, **Yojijukugo**, **Pitch Accent** e **SRS adaptativo (SM-2/FSRS-lite)**.

## 1. Gerar os áudios MP3 locais (retomável — reaproveita MP3s existentes)

```bash
pip install edge-tts
python gerar_audio.py --dry-run            # Relatório geral por fase
python gerar_audio.py --level N5 N4        # Gera apenas N5 + N4
python gerar_audio.py --level N3 N2 N1     # Gera apenas os novos módulos N3–N1
python gerar_audio.py                      # Gera 100% dos MP3s faltantes (N5 ao N1)
python gerar_audio.py --verify             # Valida 100% no disco
```

## 2. Atualizar o repositório existente no GitHub Pages

Se você já criou `C:\Projetos\nihongo`, basta extrair este pacote por cima da pasta (preservando `assets/audio/`), rodar `python gerar_audio.py` e enviar:

```bash
git add .
git commit -m "Upgrade Nihongo v4.0 — Trilha completa N5 ao N1 (100 licoes)"
git push
```

Ao abrir o app no celular com internet, toque em **Atualizar agora** no banner verde e clique em **Baixar áudios para uso offline** na aba **Progresso** (seu histórico SRS e os MP3s já salvos continuam preservados).
