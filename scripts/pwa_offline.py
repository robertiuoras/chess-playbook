"""Serve URL (arg) or docs/ locally; install the service worker, go offline, reload, check the app still works."""
import sys, subprocess, time
from playwright.sync_api import sync_playwright
url = sys.argv[1] if len(sys.argv) > 1 else None
srv = None
if not url:
    srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "-d", "docs"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.5)
    url = "http://127.0.0.1:8765/"
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome"); ctx = b.new_context(viewport={"width": 390, "height": 844}); pg = ctx.new_page()
        errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url); pg.wait_for_function("navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(()=>true)", timeout=20000)
        pg.reload(); pg.wait_for_function("!!navigator.serviceWorker.controller", timeout=20000)
        print("manifest:", pg.evaluate("fetch('manifest.json').then(r=>r.json()).then(j=>j.name)"))
        ctx.set_offline(True); pg.reload()
        pg.click("nav button[data-v=games]"); pg.click("#gm-next")
        print("OFFLINE OK:", pg.inner_text("#gm-comment")[:60], "| puzzles:", pg.evaluate("DATA.puzzles.length"), "| errors:", errs or "none")
        b.close()
finally:
    if srv: srv.terminate()
