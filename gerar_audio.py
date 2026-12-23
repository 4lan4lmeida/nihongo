#!/usr/bin/env python3
"""
Nihongo v5.0 (N5 ao N1 · 116 lições + 20 Leituras Graduadas) — Gerador de Áudio Neural (edge-tts) + Validador + Servidor Local
Fonte única de verdade: lê data/course-data.json, data/readings-data.json e data/audio-manifest.json,
verifica a existência REAL dos MP3s em assets/audio/ (não apenas chaves no JSON), gera apenas os MP3s faltantes
com nomes SHA-1 determinísticos (<sha1[:12]>.mp3), limpa chaves órfãs com --prune, atualiza o manifesto (com backup .bak)
e incrementa a versão de cache do sw.js.

Uso:
  python3 gerar_audio.py --dry-run                 # Relatório real de cobertura em disco sem baixar nada
  python3 gerar_audio.py --prune                   # Remove chaves órfãs não referenciadas do manifesto
  python3 gerar_audio.py --phases 1 2 3 4 5        # Gera apenas MP3s faltantes do N5
  python3 gerar_audio.py --level N3 N2 N1          # Gera apenas MP3s faltantes de N3–N1
  python3 gerar_audio.py                           # Gera todos os MP3s faltantes no disco
  python3 gerar_audio.py --verify                  # Confere se todos os MP3s do manifesto existem no disco
  python3 gerar_audio.py --serve --port 8000       # Sobe servidor HTTP local para testar PWA, módulos ES e MP3s
"""

import argparse
import asyncio
import hashlib
import http.server
import json
import re
import shutil
import socketserver
import sys
from pathlib import Path

DEFAULT_COURSE = "data/course-data.json"
DEFAULT_READINGS = "data/readings-data.json"
DEFAULT_MANIFEST = "data/audio-manifest.json"
DEFAULT_SW = "sw.js"
DEFAULT_AUDIO_DIR = "assets/audio"
DEFAULT_VOICE = "ja-JP-NanamiNeural"
DEFAULT_INDEX = "index.html"
MIN_MP3_BYTES = 200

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


def file_is_valid(audio_dir: Path, fname: str) -> bool:
    if not fname:
        return False
    p = audio_dir / fname
    return p.exists() and p.stat().st_size > MIN_MP3_BYTES


def resolve_recorded_file(candidates, audio_map: dict, audio_dir: Path):
    """Retorna True se algum candidato estiver mapeado E com MP3 válido no disco."""
    for cand in candidates:
        c = str(cand or "").replace("＿", "").strip()
        if not c:
            continue
        if c in audio_map and file_is_valid(audio_dir, audio_map[c]):
            return True
        sents = re.findall(r"[^。]+。?", c)
        if len(sents) > 1 and all(
            s.strip() in audio_map and file_is_valid(audio_dir, audio_map[s.strip()])
            for s in sents
        ):
            return True
    return False


def choose_tts_text(item: dict, lesson_id: str) -> str:
    """Escolhe o melhor texto para síntese neural natural com entonação correta."""
    if item.get("audio"):
        return clean_spoken(item["audio"])
    if item.get("kind") == "kanji" or lesson_id == "vc2" or item.get("id") in READING_FORCED_IDS:
        return clean_spoken(item.get("reading") or to_reading(item["text"]))
    return clean_spoken(to_plain(item["text"]))


def load_data(course_path: Path, readings_path: Path, manifest_path: Path):
    if not course_path.exists():
        raise FileNotFoundError(f"Arquivo de curso não encontrado: {course_path}")
    course = json.loads(course_path.read_text(encoding="utf-8"))
    readings = json.loads(readings_path.read_text(encoding="utf-8")) if readings_path.exists() else []
    audio_map = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    return course, readings, audio_map


def collect_referenced_keys(course: dict, readings: list) -> set:
    refs = set()

    def add_ref(val):
        c = str(val or "").replace("＿", "").strip()
        if not c:
            return
        refs.add(c)
        sents = re.findall(r"[^。]+。?", c)
        if len(sents) > 1:
            for s in sents:
                if s.strip():
                    refs.add(s.strip())

    for lic in course.get("lessons", []):
        for it in lic.get("items", []) + lic.get("words", []):
            add_ref(it.get("audio"))
            add_ref(to_plain(it.get("text")))
            add_ref(it.get("reading") or to_reading(it.get("text")))
        for s in lic.get("sentences", []):
            add_ref(to_plain(s.get("text")))
            add_ref(to_reading(s.get("text")))

    for doc in readings:
        for s in doc.get("sentences", []):
            plain = "".join(t[0] for t in s.get("tokens", [])).strip()
            add_ref(plain)
    return refs


def prune_manifest(course: dict, readings: list, audio_map: dict, audio_dir: Path):
    """Remove chaves órfãs que não são referenciadas pelo curso/leituras nem existem no disco."""
    refs = collect_referenced_keys(course, readings)
    kept = {}
    removed = []
    for k, v in audio_map.items():
        if k in refs or file_is_valid(audio_dir, v):
            kept[k] = v
        else:
            removed.append(k)
    return kept, removed


def collect_missing(
    course: dict,
    readings: list,
    audio_map: dict,
    audio_dir: Path,
    phases_filter=None,
    levels_filter=None,
):
    """Mapeia cobertura REAL em disco por fase e retorna dict ordenado: key -> meta."""
    missing = {}
    stats_by_phase = {}
    total = 0
    covered = 0

    for lic in course.get("lessons", []):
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
            if resolve_recorded_file(cands, audio_map, audio_dir):
                covered += 1
                st["covered"] += 1
            else:
                st["missing"] += 1
                key = (it.get("audio") or plain).strip()
                if key and key not in missing:
                    fname = audio_map.get(key) or sha1_filename(key)
                    missing[key] = {
                        "spoken": choose_tts_text(it, lic["id"]),
                        "phase": ph,
                        "lesson": lic["id"],
                        "kind": it.get("kind", "item"),
                        "filename": fname,
                    }

        for s in lic.get("sentences", []):
            total += 1
            st["total"] += 1
            plain = to_plain(s["text"]).strip()
            read = to_reading(s["text"]).strip()
            if resolve_recorded_file([plain, read], audio_map, audio_dir):
                covered += 1
                st["covered"] += 1
            else:
                st["missing"] += 1
                if plain and plain not in missing:
                    fname = audio_map.get(plain) or sha1_filename(plain)
                    missing[plain] = {
                        "spoken": clean_spoken(plain),
                        "phase": ph,
                        "lesson": lic["id"],
                        "kind": "sentence",
                        "filename": fname,
                    }

    if not phases_filter:
        for doc in readings:
            if levels_filter and doc.get("level") not in levels_filter:
                continue
            st = stats_by_phase.setdefault(99, {"total": 0, "covered": 0, "missing": 0})
            for s in doc.get("sentences", []):
                plain = "".join(t[0] for t in s.get("tokens", [])).strip()
                if not plain:
                    continue
                total += 1
                st["total"] += 1
                if resolve_recorded_file([plain], audio_map, audio_dir):
                    covered += 1
                    st["covered"] += 1
                else:
                    st["missing"] += 1
                    if plain not in missing:
                        fname = audio_map.get(plain) or sha1_filename(plain)
                        missing[plain] = {
                            "spoken": clean_spoken(plain),
                            "phase": 99,
                            "lesson": doc["id"],
                            "kind": "reading",
                            "filename": fname,
                        }

    return missing, stats_by_phase, total, covered


def print_report(missing, stats_by_phase, total, covered):
    pct = (covered / total * 100.0) if total else 100.0
    print(f"Cobertura real em disco: {covered}/{total} ({pct:.1f}%) | MP3s únicos faltantes: {len(missing)}")
    for ph in sorted(stats_by_phase):
        s = stats_by_phase[ph]
        lbl = "Leituras" if ph == 99 else f"Fase {ph}"
        print(f"  {lbl:<8}: {s['covered']:>3}/{s['total']:<3} cobertos | {s['missing']:>3} faltando")


def write_manifest_and_bump_sw(manifest_path: Path, sw_path: Path, audio_map: dict):
    if manifest_path.exists():
        backup = manifest_path.with_suffix(manifest_path.suffix + ".bak")
        shutil.copy2(manifest_path, backup)
        backup_msg = f" Backup salvo em {backup.name}."
    else:
        backup_msg = ""
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(audio_map, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Manifesto atualizado em {manifest_path} ({len(audio_map)} entradas).{backup_msg}")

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
        if file_is_valid(audio_dir, meta["filename"]):
            ok_map[key] = meta["filename"]
            done += 1
            return

        async with sem:
            last_err = None
            for attempt in range(1, 4):
                try:
                    comm = edge_tts.Communicate(meta["spoken"], voice=voice, rate=rate)
                    await comm.save(str(out_path))
                    if file_is_valid(audio_dir, meta["filename"]):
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
        elif p.stat().st_size <= MIN_MP3_BYTES:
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
            ".mjs": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".html": "text/html; charset=utf-8",
            ".svg": "image/svg+xml",
        }

        def end_headers(self):
            self.send_header("Cache-Control", "no-cache")
            super().end_headers()

    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer((host, port), NihongoHandler) as httpd:
        print(f"Servidor Nihongo v5.0 ativo em: http://localhost:{port}/{DEFAULT_INDEX}")
        if host == "0.0.0.0":
            print(f"Acesso na rede local (celular): http://<IP-DO-SEU-PC>:{port}/{DEFAULT_INDEX}")
        print("Pressione Ctrl+C para encerrar.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor encerrado.")


def main():
    parser = argparse.ArgumentParser(description="Pipeline de áudio neural (edge-tts) e servidor local do Nihongo v5.0")
    parser.add_argument("--course", default=DEFAULT_COURSE, help=f"JSON do curso (padrão: {DEFAULT_COURSE})")
    parser.add_argument("--readings", default=DEFAULT_READINGS, help=f"JSON das leituras (padrão: {DEFAULT_READINGS})")
    parser.add_argument("--manifest", default=DEFAULT_MANIFEST, help=f"JSON do manifesto de áudio (padrão: {DEFAULT_MANIFEST})")
    parser.add_argument("--sw", default=DEFAULT_SW, help=f"Service Worker para bump de cache (padrão: {DEFAULT_SW})")
    parser.add_argument("--audio-dir", default=DEFAULT_AUDIO_DIR, help=f"Pasta dos MP3s (padrão: {DEFAULT_AUDIO_DIR})")
    parser.add_argument("--voice", default=DEFAULT_VOICE, help=f"Voz neural edge-tts (padrão: {DEFAULT_VOICE})")
    parser.add_argument("--rate", default="-5%", help="Velocidade da voz neural (padrão: -5% para clareza didática)")
    parser.add_argument("--concurrency", type=int, default=4, help="Downloads simultâneos (padrão: 4)")
    parser.add_argument("--phases", type=int, nargs="+", help="Filtrar fases específicas (ex.: --phases 1 2 3 4 5)")
    parser.add_argument("--level", nargs="+", choices=["N5", "N4", "N3", "N2", "N1"], help="Filtrar por nível JLPT")
    parser.add_argument("--prune", action="store_true", help="Remove chaves órfãs não referenciadas do manifesto")
    parser.add_argument("--dry-run", action="store_true", help="Mostra cobertura real em disco sem gerar arquivos")
    parser.add_argument("--verify", action="store_true", help="Verifica se os MP3s do manifesto existem no disco")
    parser.add_argument("--serve", action="store_true", help="Inicia servidor HTTP local para testar PWA, SW e MP3s")
    parser.add_argument("--host", default="127.0.0.1", help="Host do servidor local (use 0.0.0.0 para abrir no celular)")
    parser.add_argument("--port", type=int, default=8000, help="Porta do servidor local (padrão: 8000)")
    args = parser.parse_args()

    if args.serve:
        serve_local(args.port, args.host)
        return

    course_path = Path(args.course)
    readings_path = Path(args.readings)
    manifest_path = Path(args.manifest)
    sw_path = Path(args.sw)
    audio_dir = Path(args.audio_dir)

    course, readings, audio_map = load_data(course_path, readings_path, manifest_path)

    if args.prune:
        kept, removed = prune_manifest(course, readings, audio_map, audio_dir)
        print(f"Limpeza de manifesto: {len(removed)} chave(s) órfã(s) removida(s), {len(kept)} mantida(s).")
        if removed and not args.dry_run:
            write_manifest_and_bump_sw(manifest_path, sw_path, kept)
        audio_map = kept
        if args.dry_run:
            return

    missing, stats_by_phase, total, covered = collect_missing(
        course,
        readings,
        audio_map,
        audio_dir,
        set(args.phases) if args.phases else None,
        set(args.level) if args.level else None,
    )

    if args.verify:
        print_report(missing, stats_by_phase, total, covered)
        ok = verify_disk(audio_map, audio_dir)
        sys.exit(0 if ok else 1)

    print_report(missing, stats_by_phase, total, covered)
    if args.dry_run:
        if missing:
            print("\nAmostra dos primeiros 12 itens faltando no disco (chave -> texto falado -> arquivo):")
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
        write_manifest_and_bump_sw(manifest_path, sw_path, audio_map)

    if failed:
        print(f"\nATENÇÃO: {len(failed)} item(ns) falharam (rode o script de novo para tentar apenas eles):")
        for k, sp, err in failed[:10]:
            print(f"  - {k} ({sp}): {err}")
        sys.exit(1)

    print("Concluído com 100% de sucesso!")


if __name__ == "__main__":
    main()
