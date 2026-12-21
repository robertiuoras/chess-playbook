"""Interactive features: Famous games (step, swipe, keys, guess, what-if), Play explanations + game review, Openings arrows.
Network blocked, desktop + phone widths. Prints FAIL lines and exits 1 on any failure."""
import sys, time
from playwright.sync_api import sync_playwright
import pathlib
url = (pathlib.Path(__file__).resolve().parent.parent / "chess-playbook.html").as_uri()
errs, fails = [], []
def check(tag, name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + tag, name, info)
    if not ok: fails.append(f"{tag} {name} {info}")
def mv(pg, b, u): pg.click(f"#{b} [data-sq={u[:2]}]"); pg.click(f"#{b} [data-sq={u[2:4]}]")
with sync_playwright() as p:
    br = p.chromium.launch(channel="chrome")
    for w, h, tag in [(1280, 900, "desk"), (375, 800, "phone")]:
        pg = br.new_page(viewport={"width": w, "height": h}, has_touch=(tag == "phone"))
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.route("**/*", lambda r: r.abort() if not r.request.url.startswith("file:") else r.continue_())
        pg.goto(url); pg.evaluate("localStorage.clear()"); pg.reload()
        check(tag, "nav fits", not pg.evaluate("document.documentElement.scrollWidth > innerWidth"))
        # ---- Famous games ----
        pg.click("nav button[data-v=games]")
        check(tag, "games listed", pg.locator("#gm-list button").count() == 5)
        pg.click("#gm-list button[data-id=opera]")
        for _ in range(3): pg.click("#gm-next")
        c = pg.inner_text("#gm-comment")
        check(tag, "step 3 shows move 2.Nf3 explained", "2. Nf3" in c and len(c) > 30, c[:60])
        check(tag, "gold arrow drawn", pg.locator("#b-gm svg.arrows polygon").count() == 1)
        pg.click("#gm-prev"); check(tag, "back works", pg.evaluate("gm.i") == 2)
        pg.keyboard.press("ArrowRight"); check(tag, "arrow key next", pg.evaluate("gm.i") == 3)
        pg.click("#gm-end"); c = pg.inner_text("#gm-comment")
        check(tag, "end = mate + lesson", "Rd8#" in c and "Game over" in c, c[:50])
        pg.screenshot(path=f"shots/{tag}-games.png")
        # what-if from start: 1.d4 instead of 1.e4
        pg.click("#gm-start"); mv(pg, "b-gm", "d2d4")
        pg.wait_for_function("gm.g.history().length === 2", timeout=15000)
        c = pg.inner_text("#gm-comment")
        check(tag, "what-if explains you + computer", "You: d4" in c and "Computer:" in c, c[:80])
        check(tag, "back-to-game shown", pg.is_visible("#gm-back"))
        pg.screenshot(path=f"shots/{tag}-games-whatif.png")
        pg.click("#gm-back"); check(tag, "back to game", pg.evaluate("gm.mode") == "watch" and pg.evaluate("gm.i") == 0)
        # guess: play first two White moves right, one wrong first
        pg.click("#gm-guess"); mv(pg, "b-gm", "d2d4"); time.sleep(0.2)
        check(tag, "wrong guess flagged", "not what was played" in pg.inner_text("#gm-status"))
        mv(pg, "b-gm", "e2e4"); pg.wait_for_function("gm.i === 2 && !gm.busy", timeout=5000)
        mv(pg, "b-gm", "g1f3"); pg.wait_for_function("gm.i === 4 && !gm.busy", timeout=5000)
        check(tag, "guess score 1/2", pg.evaluate("[gm.score, gm.tries]") == [1, 2])
        pg.click("#gm-guess")
        # ---- Play: explanation + review ----
        pg.click("nav button[data-v=play]"); pg.click("#play-new")
        mv(pg, "b-play", "e2e4")
        pg.wait_for_function("document.querySelector('#play-status').textContent.includes('Your move')", timeout=15000)
        c = pg.inner_text("#play-explainbox")
        check(tag, "play explains both moves", "You: e4" in c and "Computer:" in c, c[:80])
        mv(pg, "b-play", "g1f3")
        pg.wait_for_function("document.querySelector('#play-status').textContent.includes('Your move')", timeout=15000)
        pg.click("#play-review")
        pg.wait_for_function("play.rv && play.rv.ready", timeout=30000)
        s = pg.inner_text("#rv-summary"); check(tag, "review summary", "Best:" in s, s.replace("\n", " ")[:90])
        check(tag, "review moves graded", pg.locator("#play-moves [class*=m-]").count() >= 1)
        pg.click("#rv-start"); pg.click("#rv-next")
        c = pg.inner_text("#play-explainbox"); check(tag, "review step 1", "1. e4" in c, c[:60])
        pg.keyboard.press("ArrowRight"); check(tag, "review arrow key", pg.evaluate("play.rv.i") == 2)
        pg.screenshot(path=f"shots/{tag}-review.png")
        pg.click("#rv-exit"); check(tag, "review exit", pg.evaluate("play.rv") is None and pg.is_hidden("#play-reviewbar"))
        # ---- Openings ----
        pg.click("nav button[data-v=openings]"); pg.click("#op-list button[data-id=italian]"); pg.click("#op-next")
        check(tag, "opening arrow", pg.locator("#b-op svg.arrows polygon").count() == 1)
        pg.keyboard.press("ArrowRight"); check(tag, "opening arrow key", pg.evaluate("op.i") == 2)
        for v in ["learn", "games", "play", "puzzles", "openings", "endgames"]:
            pg.click(f"nav button[data-v={v}]"); time.sleep(0.3)
            check(tag, f"no x-overflow {v}", not pg.evaluate("document.documentElement.scrollWidth > innerWidth"))
    br.close()
print("PAGE ERRORS:", errs or "none")
sys.exit(1 if fails or errs else 0)
