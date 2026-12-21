"""iPhone-size render of every tab in WebKit and Chromium: page width overflow, header/logo inside the screen, screenshots."""
import sys, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
url = sys.argv[1] if len(sys.argv) > 1 else (root / "docs" / "index.html").as_uri()
SHOT = "live-" if len(sys.argv) > 1 else ""
bad = 0
with sync_playwright() as p:
    for name in ("webkit", "chromium"):
        try:
            br = (getattr(p, name).launch(channel="chrome") if name == "chromium" else p.webkit.launch())
        except Exception as e:
            print(name, "not available:", str(e).splitlines()[0]); continue
        ctx = br.new_context(**p.devices["iPhone 13"]) if name == "webkit" else br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); pg.goto(url); pg.wait_for_timeout(600)
        for tab in ("learn", "games", "play", "puzzles", "openings", "endgames"):
            pg.evaluate(f"document.querySelector('nav button[data-v={tab}]').click()"); pg.wait_for_timeout(500)
            m = pg.evaluate("""() => { const b = document.querySelector('.brand').getBoundingClientRect();
              let widest = null, w = innerWidth;
              for (const el of document.querySelectorAll('.view.on *, header *')) { const r = el.getBoundingClientRect();
                if (r.width && (r.right > w + 1 || r.left < -1) && !el.closest('nav') && !el.closest('.tbl') && !el.closest('.moves')) { widest = el.tagName + '.' + el.className + ' ' + Math.round(r.left) + '..' + Math.round(r.right); break; } }
              return {sw: document.documentElement.scrollWidth, w, brandLeft: Math.round(b.left), brandRight: Math.round(b.right), widest}; }""")
            ok = m["sw"] <= m["w"] and m["brandLeft"] >= 0 and not m["widest"]
            bad += not ok
            print(("PASS" if ok else "FAIL"), name, tab, m)
            if name == "webkit": pg.screenshot(path=str(root / "shots" / f"{SHOT}iphone-{tab}.png"))
        br.close()
sys.exit(1 if bad else 0)
