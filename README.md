# Nihongo — PWA de Japonês (N5 + N4)

App web progressivo (PWA) 100% estático com **81 lições validadas** (49 N5 + 32 N4), **106 kanji**, furigana inline `{kanji|leitura}`, IME Romaji→Kana com Soft-Fail, animação vetorial **KanjiVG**, áudio híbrido MP3/TTS e **SRS adaptativo (SM-2/FSRS-lite)**.

## 1. Gerar os áudios MP3 locais (opcional, recomendado)

Se já tiver os MP3s da v2, copie-os para `assets/audio/` antes de rodar o script.

```bash
pip install edge-tts
python gerar_audio.py --dry-run   # Confere quantos faltam
python gerar_audio.py             # Gera todos os MP3s faltantes e atualiza index.html + sw.js
python gerar_audio.py --verify    # Valida 100% dos arquivos no disco
```

## 2. Testar localmente (PC + celular na mesma rede)

```bash
python gerar_audio.py --serve --host 0.0.0.0 --port 8000
```

Abra `http://localhost:8000/` no PC.

## 3. Publicar no GitHub Pages (HTTPS + PWA instalável)

1. Crie um repositório no GitHub (ex.: `nihongo`).
2. Na pasta descompactada, rode:
   ```bash
   git init -b main
   git add .
   git commit -m "Deploy inicial Nihongo v3.2 PWA"
   git remote add origin https://github.com/SEU-USUARIO/nihongo.git
   git push -u origin main
   ```
3. No GitHub, abra **Settings → Pages → Build and deployment → Source** e selecione **GitHub Actions**.
4. Após o workflow `Deploy Nihongo PWA to GitHub Pages` concluir (cerca de 30s), abra `https://SEU-USUARIO.github.io/nihongo/` no celular.
5. Na aba **Progresso**, toque em **Instalar app na tela inicial**, **Ativar persistência blindada** e **Baixar áudios para uso offline**.
