import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import gerar_audio  # noqa: E402


class TestGerarAudio(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.audio_dir = self.dir / "audio"
        self.audio_dir.mkdir()
        self.course = {
            "version": "5.0.0",
            "phases": [{"id": 1, "level": "N5", "title": "F1", "desc": ""}],
            "lessons": [
                {
                    "id": "h1",
                    "level": "N5",
                    "phase": 1,
                    "kind": "kana",
                    "items": [{"id": "k:a", "kind": "kana", "text": "あ", "reading": "あ", "sound": "a"}],
                    "words": [{"id": "v:ie", "kind": "vocab", "text": "いえ", "reading": "いえ", "meaning": "casa"}],
                    "sentences": [],
                }
            ],
        }
        self.readings = [
            {
                "id": "r1",
                "level": "N5",
                "sentences": [{"tokens": [["あ", "あ", "a", "kana"], ["。", "", "", ""]]}],
            }
        ]
        # Write one valid MP3 (>200 bytes) for 'あ', leave 'いえ' mapped in manifest BUT missing on disk!
        (self.audio_dir / "a.mp3").write_bytes(b"X" * 300)
        self.audio_map = {
            "あ": "a.mp3",
            "いえ": "ie_missing.mp3",
            "dead_legacy_v3": "dead.mp3",
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_collect_missing_detects_missing_files_on_disk_even_when_in_manifest(self):
        missing, stats, total, covered = gerar_audio.collect_missing(
            self.course, self.readings, self.audio_map, self.audio_dir
        )
        self.assertIn("いえ", missing)
        self.assertEqual(missing["いえ"]["filename"], "ie_missing.mp3")
        self.assertNotIn("あ", missing)
        self.assertEqual(covered, 1)  # 'あ' in h1
        self.assertEqual(total, 3)    # 'あ', 'いえ', and reading 'あ。'

    def test_prune_manifest_removes_unreferenced_missing_keys_only(self):
        kept, removed = gerar_audio.prune_manifest(
            self.course, self.readings, self.audio_map, self.audio_dir
        )
        self.assertIn("あ", kept)
        self.assertIn("いえ", kept)
        self.assertNotIn("dead_legacy_v3", kept)
        self.assertEqual(removed, ["dead_legacy_v3"])

    def test_write_manifest_creates_backup_and_bumps_sw_cache(self):
        manifest_path = self.dir / "audio-manifest.json"
        sw_path = self.dir / "sw.js"
        manifest_path.write_text("{}", encoding="utf-8")
        sw_path.write_text("const SHELL_CACHE = 'nihongo-shell-v7';\n", encoding="utf-8")
        gerar_audio.write_manifest_and_bump_sw(manifest_path, sw_path, {"あ": "a.mp3"})
        self.assertTrue((self.dir / "audio-manifest.json.bak").exists())
        self.assertEqual(json.loads(manifest_path.read_text(encoding="utf-8")), {"あ": "a.mp3"})
        self.assertIn("nihongo-shell-v8", sw_path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
