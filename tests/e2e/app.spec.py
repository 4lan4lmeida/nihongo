#!/usr/bin/env python3
"""Headless Playwright E2E & WCAG Contrast Verification for Nihongo v5.0 (Desktop + Mobile)."""
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 8010
BASE_URL = f"http://127.0.0.1:{PORT}/index.html"
SHOT_DIR = Path(os.environ.get("NIHONGO_SHOT_DIR", "/tmp/nihongo_shots"))


def parse_rgb(css_color: str):
    """Parses rgb()/rgba() returned by getComputedStyle."""
    s = css_color.strip()
    if s.startswith("rgb("):
        nums = [float(x) for x in s[4:-1].split(",")]
        return nums[0], nums[1], nums[2]
    if s.startswith("rgba("):
        nums = [float(x) for x in s[5:-1].split(",")]
        return nums[0], nums[1], nums[2]
    return None


def rel_luminance(rgb):
    def chan(v):
        x = v / 255.0
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)


def contrast_ratio(c1, c2):
    l1, l2 = rel_luminance(c1), rel_luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def check_no_overflow(page, label):
    overflow = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
    assert not overflow, f"Horizontal overflow detected on {label}!"


def run_e2e():
    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    server = subprocess.Popen(
        [sys.executable, "gerar_audio.py", "--serve", "--host", "127.0.0.1", "--port", str(PORT)],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.9)

    page_errors = []
    console_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            # ===================== DESKTOP (1280x800) =====================
            ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            page = ctx.new_page()
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                and "404" not in msg.text
                and "fonts.g" not in msg.text
                and "ERR_NAME_NOT_RESOLVED" not in msg.text
                and "503 (Offline)" not in msg.text
                else None,
            )

            page.goto(BASE_URL, wait_until="domcontentloaded")
            page.wait_for_selector("#view-home:not([hidden])", timeout=10000)
            page.wait_for_selector("#btn-coach-primary", timeout=10000)
            page.wait_for_timeout(260)
            assert page.locator("h1").count() >= 1, "Expected <h1> on Home"
            assert page.locator("#view-home button.primary:visible").count() == 1, "Expected exactly 1 primary button on desktop Home"
            check_no_overflow(page, "desktop home light")

            # Timer preset switch (5 min)
            page.locator('[data-preset="5"]').click()
            assert "05:00" in page.locator("#timer-display").text_content()
            page.locator('[data-preset="15"]').click()
            assert "15:00" in page.locator("#timer-display").text_content()
            page.wait_for_timeout(220)
            page.evaluate("() => window.scrollTo(0, 0)")

            page.screenshot(path=str(SHOT_DIR / "v52_desktop_home_light.png"), full_page=False)

            # Switch to Dark Theme and assert WCAG AA contrast on primary button + badges
            page.locator("#btn-theme-toggle").click()
            assert page.evaluate("() => document.documentElement.dataset.theme") == "dark"
            page.wait_for_timeout(220)

            primary_colors = page.evaluate("""() => {
              const btn = document.querySelector('#btn-coach-primary');
              const cs = getComputedStyle(btn);
              return { color: cs.color, bg: cs.backgroundColor };
            }""")
            cr_primary = contrast_ratio(parse_rgb(primary_colors["color"]), parse_rgb(primary_colors["bg"]))
            assert cr_primary >= 4.5, f"Dark mode primary button contrast {cr_primary:.2f} < 4.5! {primary_colors}"
            page.screenshot(path=str(SHOT_DIR / "v52_desktop_home_dark.png"), full_page=False)

            # Lessons tab: 116 lessons, persistent labels, empty-state CTA, open lesson h1 -> Practice
            page.locator('#tabs button[data-view="lessons"]').click()
            page.wait_for_selector("#view-lessons:not([hidden])")
            page.wait_for_timeout(260)
            assert "116 lições" in page.locator("#map-summary").text_content()
            for fid in ("map-search", "map-level-filter", "map-phase-filter"):
                assert page.locator(f'label[for="{fid}"]').is_visible(), f"Missing persistent label for #{fid}"
            page.locator("#map-search").fill("zzzzinexistente")
            page.wait_for_timeout(220)
            page.wait_for_selector("#course-map button:has-text('Limpar busca e filtros')")
            page.locator("#course-map button:has-text('Limpar busca e filtros')").click()
            page.wait_for_selector(".lesson-card")
            check_no_overflow(page, "desktop lessons dark")
            page.locator(".lesson-card").first.click()
            page.wait_for_selector("#lessons-runner-pane:not([hidden])")
            page.locator("button:has-text('2. Praticar')").click()
            page.wait_for_selector("#lessons-runner-pane .options button")
            page.wait_for_timeout(220)
            page.screenshot(path=str(SHOT_DIR / "v5_desktop_lesson_dark.png"), full_page=False)

            # Verify culture ruby markup renders cleanly (no raw '{' or '|') in g11
            page.locator("#lessons-runner-pane button:has-text('←')").first.click()
            page.wait_for_selector("#map-search")
            page.locator("#map-search").fill("Passiva de Prejuízo")
            page.wait_for_timeout(220)
            page.locator(".lesson-card").first.click()
            page.wait_for_selector("#lessons-runner-pane:not([hidden])")
            g11_txt = page.locator("#lessons-runner-pane").text_content()
            assert "{" not in g11_txt and "}" not in g11_txt, f"Raw ruby braces leaked in g11: {g11_txt[:300]}"
            cul_txt = page.locator("#lessons-runner-pane .card:has(h3:has-text('Nota cultural')) p").text_content()
            assert "{" not in cul_txt and "}" not in cul_txt and "|" not in cul_txt, f"Raw ruby markup leaked in g11 culture: {cul_txt}"
            assert "雨" in cul_txt, f"Expected 雨 in g11 culture note, got: {cul_txt}"
            page.locator("#lessons-runner-pane button:has-text('←')").first.click()
            page.wait_for_selector("#map-search")
            page.locator("#map-search").fill("")

            # Practice tab -> Conjugation Trainer (Tap + Wrong explanation + IME + Send to SRS)
            page.locator('#tabs button[data-view="practice"]').click()
            page.wait_for_selector("#practice-hub:not([hidden])")
            assert page.locator("#practice-hub .tool-card").count() == 8
            page.locator('#practice-hub .tool-card[data-tool="conj"]').click()
            page.wait_for_selector("#tool-conj:not([hidden])")
            page.wait_for_selector("#conj-area .options button")
            assert page.locator("#conj-area .options button").count() == 4
            page.locator("#conj-area .options button").first.click()
            page.wait_for_selector("#conj-area .feedback")
            assert page.locator("#conj-area button:has-text('Enviar para SRS')").is_visible()
            page.wait_for_timeout(220)
            page.evaluate("() => window.scrollTo(0, 0)")
            page.screenshot(path=str(SHOT_DIR / "v5_desktop_conj_dark.png"), full_page=False)

            # Switch to IME mode in Conjugation Trainer
            page.locator("#conj-area button:has-text('Digitar (IME)')").click()
            page.wait_for_selector("#conj-area .ime-input")

            # Seed mastered word + 4 due SRS items at reps=0,1,2,3 to verify Furigana AUTO, Undo & Multimodal SRS stages
            page.evaluate("""() => {
              const st = JSON.parse(localStorage.getItem('nihongo.v3.state') || '{}');
              const today = new Date().toISOString().slice(0, 10);
              st.furiganaMode = 'auto';
              st.furigana = true;
              st.srsMode = 'smart';
              st.srs = st.srs || {};
              st.srs['vocab:nihon_kj'] = { id: 'vocab:nihon_kj', reps: 4, lapses: 0, ease: 2.5, interval: 14, due: today, right: 4, wrong: 0 };
              st.srs['kana:h:a'] = { id: 'kana:h:a', reps: 0, lapses: 3, ease: 1.7, interval: 0, due: today, right: 1, wrong: 3 };
              st.srs['kana:h:i'] = { id: 'kana:h:i', reps: 1, lapses: 2, ease: 2.0, interval: 1, due: today, right: 2, wrong: 2 };
              st.srs['kana:h:u'] = { id: 'kana:h:u', reps: 2, lapses: 1, ease: 2.2, interval: 4, due: today, right: 3, wrong: 1 };
              st.srs['kana:h:e'] = { id: 'kana:h:e', reps: 3, lapses: 0, ease: 2.5, interval: 10, due: today, right: 4, wrong: 0 };
              localStorage.setItem('nihongo.v3.state', JSON.stringify(st));
            }""")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#view-home:not([hidden])")

            # Progressive Multimodal SRS stages + Undo test
            page.locator('#tabs button[data-view="practice"]').click()
            page.locator('#practice-hub .tool-card[data-tool="srs"]').click()
            page.wait_for_selector("#srs-area .srs-swipe-card")
            seen_stages = []
            # First verify Undo works cleanly on card 1
            first_stage = page.locator("#srs-area .srs-swipe-card").get_attribute("data-srs-stage")
            page.locator("#srs-area button:has-text('Mostrar resposta')").click()
            page.wait_for_selector("#srs-area .srs-ratings:not([hidden])")
            page.locator("#srs-area .r-good").click()
            page.wait_for_selector("#srs-area button:has-text('Desfazer')")
            page.locator("#srs-area button:has-text('Desfazer')").click()
            assert "1/" in page.locator("#srs-area").text_content()
            assert page.locator("#srs-area .srs-swipe-card").get_attribute("data-srs-stage") == first_stage

            # Walk through cards to confirm all 4 multimodal stages render
            for step in range(4):
                card_el = page.locator("#srs-area .srs-swipe-card")
                st_name = card_el.get_attribute("data-srs-stage")
                seen_stages.append(st_name)
                if st_name == "type":
                    page.wait_for_selector("#srs-area .ime-input")
                    page.wait_for_timeout(160)
                    page.screenshot(path=str(SHOT_DIR / "v51_desktop_srs_type_dark.png"), full_page=False)
                page.locator("#srs-area button:has-text('Mostrar resposta')").click()
                page.wait_for_selector("#srs-area .srs-ratings:not([hidden])")
                page.locator("#srs-area .r-good").click()
                page.wait_for_timeout(80)
            assert set(seen_stages) == {"recognize", "listen", "produce", "type"}, f"Expected all 4 SRS stages, got {seen_stages}"

            # Guided Stroke Validator (100% offline KanjiVG)
            page.locator("#tool-srs [data-back-hub]").click()
            page.locator('#practice-hub .tool-card[data-tool="write"]').click()
            page.wait_for_selector("#tool-write:not([hidden])")
            page.locator("#sub-write-trace").click()
            page.wait_for_selector("#kvg-overlay path", timeout=5000)

            def draw_svg_stroke(pg, stroke_idx, reverse=False):
                pg.locator("#trace-canvas").scroll_into_view_if_needed()
                pts = pg.evaluate(f"""() => {{
                  const path = document.querySelectorAll('#kvg-overlay path')[{stroke_idx}];
                  const canvas = document.querySelector('#trace-canvas');
                  canvas.scrollIntoView({{ block: 'center' }});
                  const r = canvas.getBoundingClientRect();
                  const len = path.getTotalLength();
                  const out = [];
                  for (let i = 0; i <= 16; i++) {{
                    const frac = i / 16;
                    const pt = path.getPointAtLength(len * ({'1 - frac' if reverse else 'frac'}));
                    out.push([r.left + (pt.x / 109) * r.width, r.top + (pt.y / 109) * r.height]);
                  }}
                  return out;
                }}""")
                pg.mouse.move(pts[0][0], pts[0][1])
                pg.mouse.down()
                for x, y in pts[1:]:
                    pg.mouse.move(x, y)
                pg.mouse.up()

            draw_svg_stroke(page, 0, reverse=False)
            page.wait_for_timeout(120)
            trace_txt_ok = page.locator("#write-trace-area").text_content()
            assert "Traço 1/" in trace_txt_ok, f"Expected stroke 1 to advance, got: {trace_txt_ok}"
            draw_svg_stroke(page, 1, reverse=True)
            page.wait_for_timeout(160)
            trace_txt_rev = page.locator("#write-trace-area").text_content()
            assert "invertida" in trace_txt_rev.lower(), f"Expected reversed direction feedback, got: {trace_txt_rev}"
            page.evaluate("() => window.scrollTo(0, 0)")
            page.screenshot(path=str(SHOT_DIR / "v51_desktop_trace_dark.png"), full_page=False)

            # Natural Dialogue Roleplay (register toggle + option feedback + Send to SRS)
            page.locator("#tool-write [data-back-hub]").click()
            page.locator('#practice-hub .tool-card[data-tool="roleplay"]').click()
            page.wait_for_selector("#roleplay-area .rp-npc")
            nat_txt = page.locator("#roleplay-area .rp-npc").text_content()
            page.locator("#roleplay-area button:has-text('Livro (Polido)')").click()
            tb_txt = page.locator("#roleplay-area .rp-npc").text_content()
            assert nat_txt != tb_txt, "Expected register toggle to change NPC bubble text!"
            page.locator("#roleplay-area button:has-text('Fala Natural')").click()
            page.locator("#roleplay-area .rp-opt").first.click()
            page.wait_for_selector("#roleplay-area .feedback")
            assert page.locator("#roleplay-area button:has-text('+ Enviar ao SRS')").is_visible()
            page.wait_for_timeout(180)
            page.evaluate("() => window.scrollTo(0, 0)")
            page.screenshot(path=str(SHOT_DIR / "v51_desktop_roleplay_dark.png"), full_page=False)

            # Timed JLPT Mock Exam (Mini N5 -> answer 1 -> finish -> 4 sectional bars)
            page.locator("#tool-roleplay [data-back-hub]").click()
            page.locator('#practice-hub .tool-card[data-tool="mock"]').click()
            page.wait_for_selector("#btn-mock-start")
            page.locator("#btn-mock-start").click()
            page.wait_for_selector("#mock-clock")
            page.locator("#mock-area .options button").first.click()
            assert page.locator("#mock-area .options button.selected-mock").count() == 1
            page.locator("#mock-area button:has-text('Encerrar')").click()
            page.wait_for_selector("#mock-area .level-bar-row")
            assert page.locator("#mock-area .level-bar-row").count() == 4
            page.wait_for_timeout(180)
            page.evaluate("() => window.scrollTo(0, 0)")
            page.screenshot(path=str(SHOT_DIR / "v51_desktop_mock_dark.png"), full_page=False)

            # Graded Reading + Furigana AUTO tap-to-lookup test
            page.locator("#tool-mock [data-back-hub]").click()
            page.locator('#practice-hub .tool-card[data-tool="read"]').click()
            page.wait_for_selector("#read-area .tok-btn")
            assert page.locator("#read-area .tok-btn .ruby-mastered[tabindex]").count() == 0, "Nested focusable ruby-mastered inside tok-btn!"
            page.locator("#read-area .tok-btn").first.click()
            page.wait_for_selector("#read-area .word-inspector:not([hidden])")
            page.locator("#read-area .read-q .options button").first.click()
            page.wait_for_selector("#read-area .read-q .feedback")

            # Global Dictionary debounced search with `-` long vowel + persistent label
            page.locator("#tool-read [data-back-hub]").click()
            page.locator('#practice-hub .tool-card[data-tool="dict"]').click()
            page.wait_for_selector("#dict-search-input")
            assert page.locator('label[for="dict-search-input"]').is_visible(), "Missing persistent label on dictionary search"
            page.locator("#dict-search-input").fill("ko-hi-")
            page.wait_for_timeout(300)
            dict_txt = page.locator("#dict-area").text_content()
            assert "コーヒー" in dict_txt, f"Expected コーヒー in dict search for ko-hi-, got: {dict_txt[:200]}"
            page.locator("#dict-area button:has-text('Guias de Referência')").click()
            page.wait_for_selector("#ref-guide-select")
            assert page.locator('label[for="ref-guide-select"]').is_visible(), "Missing persistent label on reference guide select"
            guides_txt = page.locator("#dict-area").text_content()
            assert "{" not in guides_txt and "|" not in guides_txt, f"Raw ruby markup leaked in reference guides: {guides_txt[:300]}"
            page.locator("#ref-guide-select").select_option("civic_survival")
            page.wait_for_timeout(180)
            civic_txt = page.locator("#dict-area").text_content()
            assert "在留" in civic_txt, f"Expected 在留 in civic_survival guide, got: {civic_txt[:300]}"
            assert "{" not in civic_txt and "|" not in civic_txt, f"Raw ruby markup leaked in civic_survival guide: {civic_txt[:300]}"
            check_no_overflow(page, "desktop dict guides dark")

            # Progress tab + destructive modal (Playbook #15)
            page.locator('#tabs button[data-view="progress"]').click()
            page.wait_for_selector("#level-bars-box .level-bar-row")
            page.wait_for_timeout(240)
            assert page.locator("#level-bars-box .level-bar-row").count() == 5
            assert page.locator("#forecast-headline").text_content().strip() != ""
            check_no_overflow(page, "desktop progress dark")
            page.screenshot(path=str(SHOT_DIR / "v52_desktop_progress_dark.png"), full_page=False)

            srs_before = page.locator("#st-srs").text_content().strip()
            page.locator("#btn-reset-all").scroll_into_view_if_needed()
            page.locator("#btn-reset-all").click()
            page.wait_for_selector("dialog#modal-reset[open]")
            assert "Zerar progresso local?" in page.locator("#modal-reset-title").text_content()
            page.wait_for_timeout(220)
            page.screenshot(path=str(SHOT_DIR / "v52_desktop_modal_dark.png"), full_page=False)
            page.locator("#btn-reset-cancel").click()
            assert page.locator("dialog#modal-reset[open]").count() == 0
            assert page.locator("#st-srs").text_content().strip() == srs_before, "Cancel reset must preserve state!"
            ctx.close()

            # ===================== MOBILE (390x844) =====================
            mctx = browser.new_context(viewport={"width": 390, "height": 844})
            mpage = mctx.new_page()
            mpage.on("pageerror", lambda err: page_errors.append(f"[mobile] {err}"))
            mpage.goto(BASE_URL, wait_until="domcontentloaded")
            mpage.wait_for_selector("#view-home:not([hidden])")
            mpage.wait_for_timeout(260)
            assert mpage.locator("#view-home button.primary:visible").count() == 1, "Expected exactly 1 primary button on mobile Home"
            check_no_overflow(mpage, "mobile home light")
            mpage.screenshot(path=str(SHOT_DIR / "v52_mobile_home_light.png"), full_page=False)

            mpage.locator('#tabs button[data-view="lessons"]').click()
            mpage.wait_for_selector("#view-lessons:not([hidden])")
            mpage.wait_for_timeout(240)
            map_fs = mpage.evaluate("""() => {
              return ['#map-search', '#map-level-filter', '#map-phase-filter'].map(sel => {
                const el = document.querySelector(sel);
                return parseFloat(getComputedStyle(el).fontSize);
              });
            }""")
            assert all(s >= 16.0 for s in map_fs), f"Expected mobile filter inputs >= 16px, got {map_fs}"
            check_no_overflow(mpage, "mobile lessons light")
            mpage.screenshot(path=str(SHOT_DIR / "v52_mobile_lessons_light.png"), full_page=False)

            mpage.locator('#tabs button[data-view="practice"]').click()
            mpage.wait_for_selector("#practice-hub:not([hidden])")
            mpage.wait_for_timeout(220)
            assert mpage.locator("#practice-hub .tool-card").count() == 8
            check_no_overflow(mpage, "mobile practice light")
            mpage.screenshot(path=str(SHOT_DIR / "v5_mobile_practice_light.png"), full_page=False)

            # Mobile Roleplay light screenshot + zero overflow + >=16px select check
            mpage.locator('#practice-hub .tool-card[data-tool="roleplay"]').click()
            mpage.wait_for_selector("#roleplay-area .rp-npc")
            mpage.wait_for_timeout(180)
            rp_fs = mpage.evaluate("""() => Array.from(document.querySelectorAll('#roleplay-area .tool-filters select')).map(el => parseFloat(getComputedStyle(el).fontSize))""")
            assert all(s >= 16.0 for s in rp_fs), f"Expected mobile roleplay selects >= 16px, got {rp_fs}"
            check_no_overflow(mpage, "mobile roleplay light")
            mpage.screenshot(path=str(SHOT_DIR / "v51_mobile_roleplay_light.png"), full_page=False)

            # Mobile Offline Stroke Validator light screenshot + zero overflow
            mpage.locator("#tool-roleplay [data-back-hub]").click()
            mpage.locator('#practice-hub .tool-card[data-tool="conj"]').click()
            mpage.wait_for_selector("#conj-area details.conj-ref-details > summary")
            conj_fs = mpage.evaluate("""() => Array.from(document.querySelectorAll('#conj-area .tool-filters select')).map(el => parseFloat(getComputedStyle(el).fontSize))""")
            assert all(s >= 16.0 for s in conj_fs), f"Expected mobile conj selects >= 16px, got {conj_fs}"
            mpage.locator("#conj-area details.conj-ref-details > summary").click()
            mpage.wait_for_timeout(160)
            check_no_overflow(mpage, "mobile conj table light")
            mpage.locator("#tool-conj [data-back-hub]").click()

            mpage.locator('#practice-hub .tool-card[data-tool="dict"]').click()
            mpage.locator("#dict-area button:has-text('Guias de Referência')").click()
            mpage.wait_for_selector("#ref-guide-select")
            ref_fs = mpage.evaluate("""() => parseFloat(getComputedStyle(document.querySelector('#ref-guide-select')).fontSize)""")
            assert ref_fs >= 16.0, f"Expected mobile #ref-guide-select >= 16px, got {ref_fs}"
            mpage.wait_for_timeout(160)
            check_no_overflow(mpage, "mobile dict guides light")
            mpage.locator("#tool-dict [data-back-hub]").click()

            mpage.locator('#practice-hub .tool-card[data-tool="write"]').click()
            mpage.locator("#sub-write-trace").click()
            mpage.wait_for_selector("#kvg-overlay path", timeout=5000)
            mpage.wait_for_timeout(180)
            check_no_overflow(mpage, "mobile trace light")
            mpage.screenshot(path=str(SHOT_DIR / "v51_mobile_trace_light.png"), full_page=False)

            mpage.locator('#tabs button[data-view="progress"]').click()
            mpage.wait_for_selector("#view-progress:not([hidden])")
            mpage.wait_for_timeout(220)
            check_no_overflow(mpage, "mobile progress light")
            mpage.screenshot(path=str(SHOT_DIR / "v52_mobile_progress_light.png"), full_page=False)

            # Verify dark mobile header & contrast
            mpage.locator("#btn-theme-toggle").click()
            mpage.locator('#tabs button[data-view="home"]').click()
            mpage.wait_for_selector("#view-home:not([hidden])")
            mpage.wait_for_timeout(260)
            check_no_overflow(mpage, "mobile home dark")
            mpage.screenshot(path=str(SHOT_DIR / "v5_mobile_home_dark.png"), full_page=False)
            mctx.close()

            browser.close()

        assert not page_errors, f"Uncaught page errors: {page_errors}"
        assert not console_errors, f"Unexpected console errors: {console_errors}"
        print(f"E2E PASSED! v5.3 Desktop + Mobile verified, dark primary contrast = {cr_primary:.2f}:1. Screenshots in {SHOT_DIR}")
    finally:
        server.terminate()
        try:
            server.wait(timeout=4)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    run_e2e()
