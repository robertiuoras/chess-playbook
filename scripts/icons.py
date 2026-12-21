from playwright.sync_api import sync_playwright
svg = '<html><body style="margin:0"><div style="width:512px;height:512px;background:#14161a;display:flex;align-items:center;justify-content:center;font:380px serif;color:#e2b45a">&#9822;</div></body></html>'
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for s in (180, 192, 512):
        pg = b.new_page(viewport={"width": 512, "height": 512}, device_scale_factor=s / 512)
        pg.set_content(svg); pg.screenshot(path=f"docs/icon-{s}.png"); pg.close()
    b.close()
