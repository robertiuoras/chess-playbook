// Build: validate lines/drills/mates with chess.js, then inline everything into one offline HTML file.
// Usage: node scripts/build.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const rd = p => fs.readFileSync(path.join(root, p), "utf8");
const chessSrc = rd("data/chess.js"), linesSrc = rd("src/lines.js"), appSrc = rd("src/app.js"), gamesSrc = rd("src/games.js");
const data = rd("data/data.json");
const { Chess } = require(path.join(root, "data/chess.js"));

const win = {}; vm.runInNewContext(linesSrc, { window: win }); vm.runInNewContext(gamesSrc, { window: win });
let errors = [];
for (const l of win.LINES) {
  const g = new Chess();
  l.moves.forEach(([san], i) => { if (!errors.length || true) { if (!g.move(san)) errors.push(`${l.id}: illegal move #${i + 1} ${san} at ${g.fen()}`); } });
  if (!["w", "b"].includes(l.side)) errors.push(`${l.id}: bad side`);
}
for (const d of win.DRILLS) {
  const g = new Chess(); if (!g.load(d.fen)) errors.push(`drill ${d.id}: bad FEN`);
  else if (g.game_over()) errors.push(`drill ${d.id}: already over`);
}
for (const m of win.MATES) {
  const g = new Chess(); if (!g.load(m.fen) || !g.in_checkmate()) errors.push(`mate ${m.name}: not checkmate`);
}
for (const gm of win.GAMES) {
  const g = new Chess(); let ok = true;
  gm.moves.forEach(([san, c], i) => { if (ok && !g.move(san)) { ok = false; errors.push(`game ${gm.id}: illegal move #${i + 1} ${san} at ${g.fen()}`); } if (!c) errors.push(`game ${gm.id}: move ${i + 1} has no explanation`); });
  if (ok && gm.mate && !g.in_checkmate()) errors.push(`game ${gm.id}: final position is not checkmate`);
}
const D = JSON.parse(data);
let badPz = 0;
for (const p of D.puzzles) {
  const g = new Chess(p[1]);
  for (const u of p[2].split(" ")) if (!g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" })) { badPz++; break; }
}
if (badPz) errors.push(`${badPz} puzzles have illegal solutions`);
if (errors.length) { console.error("BUILD FAILED\n" + errors.join("\n")); process.exit(1); }

const esc = s => s.replace(/<\/(script)/gi, "<\\/$1");
let html = rd("src/template.html");
const put = (ph, s) => { if (!html.includes(ph)) throw new Error("missing " + ph); html = html.split(ph).join(s); };
put("/*CHESSJS*/", esc(chessSrc));
put("/*LINESJS*/", esc(linesSrc + "\n" + gamesSrc));
put("/*DATA*/", esc(data));
put("/*APPJS*/", esc(appSrc));
put("/*ICON*/", "data:image/png;base64," + fs.readFileSync(path.join(root, "docs", "icon-180.png")).toString("base64"));
const out = path.join(root, "chess-playbook.html");
fs.writeFileSync(out, html);
console.log(`OK: ${win.LINES.length} lines, ${win.DRILLS.length} drills, ${win.MATES.length} mates, ${win.GAMES.length} games, ${D.puzzles.length} puzzles, ${D.openings.length} openings -> ${out} (${(html.length / 1024).toFixed(0)} KB)`);

/* ---- Phone app (PWA) copy in docs/: same page + manifest + offline service worker ---- */
const docs = path.join(root, "docs"); fs.mkdirSync(docs, { recursive: true });
const ver = require("crypto").createHash("sha1").update(html).digest("hex").slice(0, 10);
const head = `<link rel="manifest" href="manifest.json"><meta name="theme-color" content="#14161a">
<link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Chess">`;
const reg = `<div id="installbar" hidden style="position:fixed;left:10px;right:10px;bottom:10px;z-index:20;background:#22262d;border:1px solid #2f343c;border-radius:14px;padding:14px 44px calc(14px + env(safe-area-inset-bottom)) 16px;font-size:16px;line-height:1.45;box-shadow:0 8px 30px rgba(0,0,0,.6)"><b>Use it with no internet:</b> tap Share <span style="font-size:18px">&#x2B06;&#xFE0E;</span>, then <b>Add to Home Screen</b>.<button id="installx" aria-label="Close" style="position:absolute;top:6px;right:6px;width:32px;height:32px;background:none;border:0;color:#aaa;font-size:20px">&#x2715;</button></div>
<script>(function(){
var t=document.getElementById("offline-tag");
if("serviceWorker" in navigator&&location.protocol.startsWith("http")){if(t){t.textContent="Saving for offline\u2026";t.className="saved"}navigator.serviceWorker.register("sw.js").then(function(){return navigator.serviceWorker.ready}).then(function(){if(t){t.textContent="\u2713 Saved for offline";t.className="saved ok"}}).catch(function(){if(t){t.textContent="Not saved yet: open on Wi-Fi";t.className="saved"}})}
var standalone=navigator.standalone||matchMedia("(display-mode: standalone)").matches, ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
if(ios&&!standalone&&!localStorage.getItem("cp_installx")){var b=document.getElementById("installbar");b.hidden=false;document.body.style.paddingBottom="120px";document.getElementById("installx").onclick=function(){b.hidden=true;document.body.style.paddingBottom="";localStorage.setItem("cp_installx","1")}}
})();</script>`;
fs.writeFileSync(path.join(docs, "index.html"), html.replace("</head>", head + "\n</head>").replace("</body>", reg + "\n</body>"));
fs.writeFileSync(path.join(docs, "manifest.json"), JSON.stringify({
  name: "Chess Playbook", short_name: "Chess", start_url: "./", scope: "./", display: "standalone",
  background_color: "#14161a", theme_color: "#14161a",
  icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose: "any maskable" }))
}, null, 1));
fs.writeFileSync(path.join(docs, "sw.js"), `const C = "cp-${ver}";
const FILES = ["./", "index.html", "manifest.json", "icon-180.png", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
    if (res.ok && new URL(e.request.url).origin === location.origin) { const cp = res.clone(); caches.open(C).then(c => c.put(e.request, cp)); }
    return res;
  }).catch(() => caches.match("index.html"))));
});
`);
fs.writeFileSync(path.join(docs, ".nojekyll"), "");
console.log("docs/ PWA written, cache " + ver);
