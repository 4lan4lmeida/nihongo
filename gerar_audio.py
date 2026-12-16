#!/usr/bin/env python3
"""
Nihongo v4.1 (N5 ao N1 + Leituras Graduadas) — Gerador de Áudio Neural (edge-tts) + Validador + Servidor Local
Fonte única de verdade: lê <script id="course-data"> e <script id="audio-manifest">
diretamente de index.html, gera apenas os MP3s faltantes com nomes SHA-1
determinísticos (<sha1[:12]>.mp3), atualiza o manifesto embutido (com backup .bak)
e incrementa a versão de cache do sw.js.

Uso:
  python gerar_audio.py --dry-run                 # Relatório de cobertura sem baixar nada
  python gerar_audio.py --phases 1 2 3 4 5        # Gera apenas MP3s faltantes do N5
  python gerar_audio.py                           # Gera todos os MP3s faltantes (N5 + N4)
  python gerar_audio.py --verify                  # Confere se todos os MP3s existem no disco
  python gerar_audio.py --serve --port 8000       # Sobe servidor HTTP local para testar PWA/MP3
"""

import argparse
import asyncio
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import sys
from pathlib import Path

DEFAULT_HTML = "index.html"
DEFAULT_SW = "sw.js"
DEFAULT_AUDIO_DIR = "assets/audio"
DEFAULT_VOICE = "ja-JP-NanamiNeural"

COURSE_RE = re.compile(
    r'(<script id="course-data" type="application/json">)(.*?)(</script>)',
    re.S,
)
AUDIO_RE = re.compile(
    r'(<script id="audio-manifest" type="application/json">)(.*?)(</script>)',
    re.S,
)
READINGS_RE = re.compile(
    r'(<script id="readings-data" type="application/json">)(.*?)(</script>)',
    re.S,
)
RUBY_RE = re.compile(r"\{([^|{}]+)\|([^|{}]+)\}")

# Itens ambíguos (homógrafos) cuja leitura fonética exata deve ser enviada ao TTS
# para evitar pronúncias alternativas (ex.: 開きます -> あきます e não ひらきます).
READING_FORCED_IDS = {
    "vocab:vc1_aku",        # 開きます -> あきます
    "vocab:kj6_ashita_kj",  # 明日 -> あした (evita あす)
    "vocab:nihon_kj",       # 日本 -> にほん (evita にっぽん)
    "vocab:vc2_d1",         # 一日 -> ついたち (evita いちにち)
    "gram:n3_saichuu",      # 最中に -> さいちゅうに (evita もなか)
    "gram:n1_heiban",       # 平板 -> へいばん
    "gram:n1_atamadaka",    # 頭高 -> あたまだか
    "gram:n1_nakadaka",     # 中高 -> なかだか
    "gram:n1_odaka",        # 尾高 -> おだか
    "vocab:n1_gouni",       # 郷に入っては郷に従え -> ごうにいってはごうにしたがえ
}


def to_plain(text: str) -> str:
    return RUBY_RE.sub(r"\1", str(text or ""))


def to_reading(text: str) -> str:
    return RUBY_RE.sub(r"\2", str(text or ""))


def clean_spoken(text: str) -> str:
    """Remove apenas marcadores auxiliares mantendo okurigana (ex.: た（べる） -> たべる)."""
    s = str(text or "").split("/")[0]
    s = re.sub(r"[（()）〜＿]", "", s)
    return s.strip()


def sha1_filename(key: str) -> str:
    return hashlib.sha1(key.encode("utf-8")).hexdigest()[:12] + ".mp3"


def has_recorded(candidates, audio_map: dict) -> bool:
    for cand in candidates:
        c = str(cand or "").replace("＿", "").strip()
        if not c:
            continue
        if c in audio_map:
            return True
        sents = re.findall(r"[^。]+。?", c)
        if len(sents) > 1 and all(s.strip() in audio_map for s in sents):
            return True
    return False


def choose_tts_text(item: dict, lesson_id: str) -> str:
    """Escolhe o melhor texto para síntese neural natural com entonação correta."""
    if item.get("audio"):
        return clean_spoken(item["audio"])
    if item.get("kind") == "kanji" or lesson_id == "vc2" or item.get("id") in READING_FORCED_IDS:
        return clean_spoken(item.get("reading") or to_reading(item["text"]))
    # Para palavras/gramática/frases sem homografia, a ortografia japonesa real
    # (kanji + kana) produz pitch accent muito mais preciso na NanamiNeural.
    return clean_spoken(to_plain(item["text"]))


def load_html_data(html_path: Path):
    if not html_path.exists():
        raise FileNotFoundError(f"Arquivo HTML não encontrado: {html_path}")
    html = html_path.read_text(encoding="utf-8")
    m_course = COURSE_RE.search(html)
    m_audio = AUDIO_RE.search(html)
    if not m_course or not m_audio:
        raise ValueError("HTML não contém blocos #course-data e #audio-manifest válidos.")
    course = json.loads(m_course.group(2))
    audio_map = json.loads(m_audio.group(2))
    m_read = READINGS_RE.search(html)
    course['_readings'] = json.loads(m_read.group(2)) if m_read else []
    return html, course, audio_map


def collect_missing(course: dict, audio_map: dict, phases_filter=None, levels_filter=None):
    """Mapeia cobertura por fase e retorna dict ordenado: key -> {spoken, phase, lesson, filename}."""
    missing = {}
    stats_by_phase = {}
    total = 0
    covered = 0

    for lic in course["lessons"]:
        ph = lic["phase"]
        if phases_filter and ph not in phases_filter:
            continue
        if levels_filter and lic.get("level") not in levels_filter:
            continue
        st = stats_by_phase.setdefault(ph, {"total": 0, "covered": 0, "missing": 0})

        for it in lic.get("items", []) + lic.get("words", []):
            total += 1
            st["total"] += 1
            plain = to_plain(it["text"]).strip()
            read = it.get("audio") or it.get("reading") or to_reading(it["text"])
            cands = [it.get("audio"), plain, read]
            if has_recorded(cands, audio_map):
                covered += 1
                st["covered"] += 1
            else:
                st["missing"] += 1
                key = (it.get("audio") or plain).strip()
                if key and key not in missing:
                    missing[key] = {
                        "spoken": choose_tts_text(it, lic["id"]),
                        "phase": ph,
                        "lesson": lic["id"],
                        "kind": it.get("kind", "item"),
                        "filename": sha1_filename(key),
                    }

        for s in lic.get("sentences", []):
            total += 1
            st["total"] += 1
            plain = to_plain(s["text"]).strip()
            read = to_reading(s["text"]).strip()
            if has_recorded([plain, read], audio_map):
                covered += 1
                st["covered"] += 1
            else:
                st["missing"] += 1
                if plain and plain not in missing:
                    missing[plain] = {
                        "spoken": clean_spoken(plain),
                        "phase": ph,
                        "lesson": lic["id"],
                        "kind": "sentence",
                        "filename": sha1_filename(plain),
                    }

    if not phases_filter:
        for doc in course.get("_readings", []):
            if levels_filter and doc.get("level") not in levels_filter:
                continue
            st = stats_by_phase.setdefault(99, {"total": 0, "covered": 0, "missing": 0})
            for s in doc.get("sentences", []):
                plain = "".join(t[0] for t in s.get("tokens", [])).strip()
                if not plain:
                    continue
                total += 1
                st["total"] += 1
                if has_recorded([plain], audio_map):
                    covered += 1
                    st["covered"] += 1
                else:
                    st["missing"] += 1
                    if plain not in missing:
                        missing[plain] = {
                            "spoken": clean_spoken(plain),
                            "phase": 99,
                            "lesson": doc["id"],
                            "kind": "reading",
                            "filename": sha1_filename(plain),
                        }

    return missing, stats_by_phase, total, covered


def print_report(missing, stats_by_phase, total, covered):
    pct = (covered / total * 100.0) if total else 100.0
    print(f"Cobertura atual no manifesto: {covered}/{total} ({pct:.1f}%) | MP3s únicos faltantes: {len(missing)}")
    for ph in sorted(stats_by_phase):
        s = stats_by_phase[ph]
        lbl = "Leituras" if ph == 99 else f"Fase {ph}"
        print(f"  {lbl:<8}: {s['covered']:>3}/{s['total']:<3} cobertos | {s['missing']:>3} faltando")


def patch_html_and_sw(html_path: Path, sw_path: Path, html: str, audio_map: dict):
    backup = html_path.with_suffix(html_path.suffix + ".bak")
    shutil.copy2(html_path, backup)
    new_json = json.dumps(audio_map, ensure_ascii=False)
    patched = AUDIO_RE.sub(lambda m: m.group(1) + new_json + m.group(3), html, count=1)
    html_path.write_text(patched, encoding="utf-8")
    print(f"Manifesto atualizado em {html_path} ({len(audio_map)} entradas). Backup salvo em {backup.name}.")

    if sw_path.exists():
        sw_txt = sw_path.read_text(encoding="utf-8")
        m = re.search(r"(const SHELL_CACHE = 'nihongo-shell-v)(\d+)(';)", sw_txt)
        if m:
            next_v = int(m.group(2)) + 1
            sw_new = sw_txt[:m.start()] + f"{m.group(1)}{next_v}{m.group(3)}" + sw_txt[m.end():]
            sw_path.write_text(sw_new, encoding="utf-8")
            print(f"Cache PWA atualizado em {sw_path} para v{next_v}.")


async def synthesize_all(missing: dict, audio_dir: Path, voice: str, concurrency: int, rate: str):
    try:
        import edge_tts
    except ImportError:
        print("ERRO: pacote 'edge-tts' não instalado. Execute:\n  pip install edge-tts", file=sys.stderr)
        sys.exit(2)

    audio_dir.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(concurrency)
    ok_map = {}
    failed = []
    items = list(missing.items())
    done = 0

    async def worker(key: str, meta: dict):
        nonlocal done
        out_path = audio_dir / meta["filename"]
        if out_path.exists() and out_path.stat().st_size > 200:
            ok_map[key] = meta["filename"]
            done += 1
            return

        async with sem:
            last_err = None
            for attempt in range(1, 4):
                try:
                    comm = edge_tts.Communicate(meta["spoken"], voice=voice, rate=rate)
                    await comm.save(str(out_path))
                    if out_path.exists() and out_path.stat().st_size > 200:
                        ok_map[key] = meta["filename"]
                        done += 1
                        if done % 25 == 0 or done == len(items):
                            print(f"  Progresso: {done}/{len(items)} MP3s prontos...")
                        return
                    last_err = RuntimeError("Arquivo MP3 vazio")
                except Exception as exc:
                    last_err = exc
                    await asyncio.sleep(1.5 * attempt)
            failed.append((key, meta["spoken"], str(last_err)))

    await asyncio.gather(*(worker(k, m) for k, m in items))
    return ok_map, failed


def verify_disk(audio_map: dict, audio_dir: Path):
    unique_files = sorted(set(audio_map.values()))
    present = 0
    missing_files = []
    empty_files = []
    for fname in unique_files:
        p = audio_dir / fname
        if not p.exists():
            missing_files.append(fname)
        elif p.stat().st_size <= 200:
            empty_files.append(fname)
        else:
            present += 1
    pct = (present / len(unique_files) * 100.0) if unique_files else 100.0
    print(f"Verificação em {audio_dir}/: {present}/{len(unique_files)} MP3s válidos no disco ({pct:.1f}%).")
    if empty_files:
        print(f"  ATENÇÃO: {len(empty_files)} arquivo(s) corrompido(s)/vazio(s): {empty_files[:5]}")
    if missing_files:
        print(f"  Faltando no disco: {len(missing_files)} arquivo(s) (ex.: {missing_files[:5]})")
    return len(missing_files) == 0 and len(empty_files) == 0


def serve_local(port: int, host: str):
    class NihongoHandler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {
            **http.server.SimpleHTTPRequestHandler.extensions_map,
            ".mp3": "audio/mpeg",
            ".json": "application/json; charset=utf-8",
            ".webmanifest": "application/manifest+json; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".svg": "image/svg+xml",
        }

        def end_headers(self):
            self.send_header("Cache-Control", "no-cache")
            super().end_headers()

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer((host, port), NihongoHandler) as httpd:
        print(f"Servidor Nihongo ativo em: http://localhost:{port}/{DEFAULT_HTML}")
        if host == "0.0.0.0":
            print(f"Acesso na rede local (celular): http://<IP-DO-SEU-PC>:{port}/{DEFAULT_HTML}")
        print("Pressione Ctrl+C para encerrar.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor encerrado.")


def main():
    parser = argparse.ArgumentParser(description="Pipeline de áudio neural (edge-tts) e servidor local do Nihongo v3.2")
    parser.add_argument("--html", default=DEFAULT_HTML, help=f"Arquivo HTML fonte (padrão: {DEFAULT_HTML})")
    parser.add_argument("--sw", default=DEFAULT_SW, help=f"Service Worker para bump de cache (padrão: {DEFAULT_SW})")
    parser.add_argument("--audio-dir", default=DEFAULT_AUDIO_DIR, help=f"Pasta dos MP3s (padrão: {DEFAULT_AUDIO_DIR})")
    parser.add_argument("--voice", default=DEFAULT_VOICE, help=f"Voz neural edge-tts (padrão: {DEFAULT_VOICE})")
    parser.add_argument("--rate", default="-5%", help="Velocidade da voz neural (padrão: -5% para clareza didática)")
    parser.add_argument("--concurrency", type=int, default=4, help="Downloads simultâneos (padrão: 4)")
    parser.add_argument("--phases", type=int, nargs="+", help="Filtrar fases específicas (ex.: --phases 1 2 3 4 5)")
    parser.add_argument("--level", nargs="+", choices=["N5", "N4", "N3", "N2", "N1"], help="Filtrar por nível JLPT (ex.: --level N5 N4 ou --level N3 N2 N1)")
    parser.add_argument("--dry-run", action="store_true", help="Mostra cobertura e itens faltantes sem gerar arquivos")
    parser.add_argument("--verify", action="store_true", help="Verifica se os MP3s do manifesto existem no disco")
    parser.add_argument("--serve", action="store_true", help="Inicia servidor HTTP local para testar PWA, SW e MP3s")
    parser.add_argument("--host", default="127.0.0.1", help="Host do servidor local (use 0.0.0.0 para abrir no celular)")
    parser.add_argument("--port", type=int, default=8000, help="Porta do servidor local (padrão: 8000)")
    args = parser.parse_args()

    if args.serve:
        serve_local(args.port, args.host)
        return

    html_path = Path(args.html)
    sw_path = Path(args.sw)
    audio_dir = Path(args.audio_dir)

    html, course, audio_map = load_html_data(html_path)
    missing, stats_by_phase, total, covered = collect_missing(
        course, audio_map, set(args.phases) if args.phases else None, set(args.level) if args.level else None
    )

    if args.verify:
        print_report(missing, stats_by_phase, total, covered)
        ok = verify_disk(audio_map, audio_dir)
        sys.exit(0 if ok else 1)

    print_report(missing, stats_by_phase, total, covered)
    if args.dry_run:
        if missing:
            print("\nAmostra dos primeiros 12 itens a gerar (chave -> texto falado -> arquivo):")
            for key, meta in list(missing.items())[:12]:
                print(f"  [F{meta['phase']}/{meta['lesson']}] {key} -> {meta['spoken']} ({meta['filename']})")
        return

    if not missing:
        print("Nenhum áudio faltando para as fases selecionadas.")
        return

    print(f"\nGerando {len(missing)} MP3s com voz '{args.voice}' (concorrência={args.concurrency})...")
    ok_map, failed = asyncio.run(
        synthesize_all(missing, audio_dir, args.voice, args.concurrency, args.rate)
    )
    if ok_map:
        audio_map.update(ok_map)
        patch_html_and_sw(html_path, sw_path, html, audio_map)

    if failed:
        print(f"\nATENÇÃO: {len(failed)} item(ns) falharam (rode o script de novo para tentar apenas eles):")
        for k, sp, err in failed[:10]:
            print(f"  - {k} ({sp}): {err}")
        sys.exit(1)

    print("Concluído com 100% de sucesso!")


if __name__ == "__main__":
    main()
