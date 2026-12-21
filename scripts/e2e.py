import sys, time
from playwright.sync_api import sync_playwright
import pathlib
url = (pathlib.Path(__file__).resolve().parent.parent / "chess-playbook.html").as_uri()
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for w, h, tag in [(1280, 900, "desk"), (375, 800, "phone")]:
        pg = b.new_page(viewport={"width": w, "height": h})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.route("**/*", lambda r: r.abort() if not r.request.url.startswith("file:") else r.continue_())
        pg.goto(url); pg.evaluate("localStorage.clear()"); pg.reload()
        pg.screenshot(path=f"shots/{tag}-learn.png")
        print(tag, "toc links", pg.locator("#toc a").count(), "mates", pg.locator("#mategrid .mate").count(), "tactics", pg.locator("#tacticlist a").count())
        # Play: e2-e4 by clicks
        pg.click("nav button[data-v=play]"); pg.click("#play-new")
        pg.click("#b-play [data-sq=e2]"); print(tag, "dots", pg.locator("#b-play .dot").count())
        pg.click("#b-play [data-sq=e4]")
        pg.wait_for_function("document.querySelector('#play-status').textContent.includes('Your move')", timeout=15000)
        print(tag, "play:", pg.inner_text("#play-moves").replace("\n", " "), "|", pg.inner_text("#play-opening"))
        pg.screenshot(path=f"shots/{tag}-play.png")
        # Puzzles: solve via solution, then check stats
        pg.click("nav button[data-v=puzzles]"); time.sleep(1.2)
        print(tag, "puzzle:", pg.inner_text("#pz-meta"), "|", pg.inner_text("#pz-status"))
        pg.screenshot(path=f"shots/{tag}-puzzle.png")
        # solve correctly using DATA
        pz = pg.evaluate("[pz.p[2], pz.step]")
        moves = pz[0].split(" ")
        for i in range(1, len(moves), 2):
            u = moves[i]; pg.click(f"#b-pz [data-sq={u[:2]}]"); pg.click(f"#b-pz [data-sq={u[2:4]}]"); time.sleep(0.7)
        print(tag, "after solve:", pg.inner_text("#pz-status"), "| solved stat:", pg.inner_text("#pz-stats").split("\n")[0])
        # Openings: quiz italian
        pg.click("nav button[data-v=openings]"); pg.click("#op-list button[data-id=italian]"); pg.click("#op-next"); pg.click("#op-next")
        print(tag, "opening comment:", pg.inner_text("#op-comment")[:80])
        pg.screenshot(path=f"shots/{tag}-openings.png")
        pg.click("nav button[data-v=endgames]"); pg.screenshot(path=f"shots/{tag}-endgames.png")
        print(tag, "endgame:", pg.inner_text("#eg-title"), "| overflow-x:", pg.evaluate("document.documentElement.scrollWidth > innerWidth"))
        # reload keeps progress
        pg.reload(); print(tag, "progress after reload:", pg.inner_text("#progress").replace("\n", " ") if pg.is_visible("#progress") else pg.evaluate("localStorage.getItem('cp_solved')"))
    b.close()
print("ERRORS:", errs or "none")
