"use strict";
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const GLYPH = { k: "\u265A", q: "\u265B", r: "\u265C", b: "\u265D", n: "\u265E", p: "\u265F" };
const FILES = "abcdefgh";
const store = {
  get(k, d) { try { const v = localStorage.getItem("cp_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("cp_" + k, JSON.stringify(v)); } catch (e) {} }
};

/* ======================= ENGINE ======================= */
const PV = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// Piece-square tables, White's view, index 0 = a8 (simplified evaluation function, Michniewski).
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  km: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
  ke: [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30, -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50]
};
const MATE = 100000;

// Static evaluation in centipawns from White's point of view.
function evaluate(g) {
  const bd = g.board();
  let s = 0, nonPawn = 0, mat = { w: 0, b: 0 }, kpos = {};
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = bd[r][c]; if (!p) continue;
    if (p.type === "k") { kpos[p.color] = [r, c]; continue; }
    if (p.type !== "p") nonPawn += PV[p.type];
    mat[p.color] += PV[p.type];
  }
  const endgame = nonPawn <= 1300;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const p = bd[r][c]; if (!p) continue;
    const idx = p.color === "w" ? r * 8 + c : (7 - r) * 8 + c;
    const t = p.type === "k" ? (endgame ? PST.ke : PST.km) : PST[p.type];
    s += (p.color === "w" ? 1 : -1) * (PV[p.type] + t[idx]);
  }
  // Mop-up: when one side is clearly ahead in an endgame, drive the enemy king to the edge and bring the king closer.
  if (endgame && kpos.w && kpos.b) {
    const diff = mat.w - mat.b;
    if (Math.abs(diff) >= 300) {
      const loser = diff > 0 ? "b" : "w", winner = diff > 0 ? "w" : "b";
      const [lr, lc] = kpos[loser], [wr, wc] = kpos[winner];
      const edge = Math.max(3 - lr, lr - 4) + Math.max(3 - lc, lc - 4);
      const dist = Math.abs(lr - wr) + Math.abs(lc - wc);
      const bonus = 10 * edge + 4 * (14 - dist);
      s += diff > 0 ? bonus : -bonus;
    }
  }
  return s;
}

let nodes = 0, deadline = 0, aborted = false, seen = new Set();
const posKey = g => g.fen().split(" ").slice(0, 4).join(" ");
// Position keys of every earlier position in a game (undo to the start, then replay), so the search avoids repeating.
function gameKeys(g) {
  const h = g.history({ verbose: true }), keys = [];
  for (let i = 0; i < h.length; i++) { g.undo(); keys.push(posKey(g)); }
  for (const m of h) g.move({ from: m.from, to: m.to, promotion: m.promotion });
  return keys;
}
function orderMoves(ms) {
  for (const m of ms) {
    let k = 0;
    if (m.captured) k += 10 * PV[m.captured] - PV[m.piece] + 1000;
    if (m.promotion) k += 900;
    if (m.san.indexOf("+") >= 0) k += 50;
    m._k = k;
  }
  return ms.sort((a, b) => b._k - a._k);
}
function quiesce(g, alpha, beta, depth) {
  nodes++;
  const side = g.turn() === "w" ? 1 : -1;
  const stand = side * evaluate(g);
  if (depth <= 0) return stand;
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  const caps = orderMoves(g.moves({ verbose: true }).filter(m => m.captured || m.promotion));
  for (const m of caps) {
    g.move(m);
    const sc = -quiesce(g, -beta, -alpha, depth - 1);
    g.undo();
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}
function negamax(g, depth, alpha, beta, ply) {
  nodes++;
  if ((nodes & 255) === 0 && Date.now() > deadline) aborted = true;
  if (aborted) return 0;
  const ms = g.moves({ verbose: true });
  if (ms.length === 0) return g.in_check() ? -MATE + ply : 0;
  if (g.insufficient_material()) return 0;
  const key = posKey(g);
  if (seen.has(key)) return 0; // repeating a position = heading for a draw
  if (depth <= 0) return quiesce(g, alpha, beta, 4);
  orderMoves(ms);
  seen.add(key);
  for (const m of ms) {
    g.move(m);
    const sc = -negamax(g, depth - 1, -beta, -alpha, ply + 1);
    g.undo();
    if (aborted || sc >= beta) { seen.delete(key); }
    if (aborted) return 0;
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  seen.delete(key);
  return alpha;
}
// Root search: returns every root move with its score (from the side to move).
function rootScores(g, depth, ms) {
  const out = [];
  for (const m of ms) {
    g.move(m);
    const sc = -negamax(g, depth - 1, -MATE - 1, MATE + 1, 1);
    g.undo();
    if (aborted) return null;
    out.push({ m, s: sc });
  }
  return out.sort((a, b) => b.s - a.s);
}
const LEVELS = {
  1: { depth: 1, noise: 300, random: 0.25, time: 400 },
  2: { depth: 2, noise: 140, random: 0.08, time: 800 },
  3: { depth: 2, noise: 45, random: 0, time: 1200 },
  4: { depth: 3, noise: 15, random: 0, time: 2000 },
  5: { depth: 4, noise: 0, random: 0, time: 3000 }
};
// src = a Chess game (history used to avoid repetitions) or a FEN string.
function think(src, level) {
  const cfg = LEVELS[level];
  seen = new Set(typeof src === "string" ? [] : gameKeys(src));
  const g = new Chess(typeof src === "string" ? src : src.fen());
  seen.add(posKey(g));
  let ms = orderMoves(g.moves({ verbose: true }));
  if (!ms.length) return null;
  if (Math.random() < cfg.random) return { move: ms[Math.floor(Math.random() * ms.length)], score: 0 };
  deadline = Date.now() + cfg.time; aborted = false; nodes = 0;
  let best = null;
  for (let d = 1; d <= cfg.depth; d++) {
    const res = rootScores(g, d, ms);
    if (!res) break;
    best = res;
    ms = res.map(x => x.m); // best-first ordering for the next iteration
    if (res[0].s > MATE - 100) break;
  }
  if (!best) best = [{ m: ms[0], s: 0 }];
  if (cfg.noise) {
    const noisy = best.map(x => ({ m: x.m, s: x.s + (Math.random() * 2 - 1) * cfg.noise }));
    // Never let noise hide a mate-in-one or walk into a forced mate at low levels: noise only between non-mate scores.
    noisy.forEach((x, i) => { if (Math.abs(best[i].s) > MATE - 100) x.s = best[i].s; });
    noisy.sort((a, b) => b.s - a.s);
    return { move: noisy[0].m, score: best[0].s };
  }
  return { move: best[0].m, score: best[0].s };
}
// Coach: how much did the played move lose versus the best move? (side-to-move centipawns)
function moveLoss(fen, played, ms = 2500) {
  const g = new Chess(fen); seen = new Set();
  deadline = Date.now() + ms; aborted = false;
  const res = rootScores(g, 2, orderMoves(g.moves({ verbose: true })));
  if (!res) return null;
  const mine = res.find(x => x.m.from === played.from && x.m.to === played.to && (x.m.promotion || "") === (played.promotion || ""));
  if (!mine) return null;
  return { loss: res[0].s - mine.s, best: res[0].m, bestScore: res[0].s, mine: mine.s };
}

/* ======================= BOARD ======================= */
class Board {
  constructor(el, onMove, opts = {}) {
    this.el = el; this.onMove = onMove; this.orient = "w"; this.sel = null; this.g = null;
    this.last = null; this.hint = null; this.arrows = []; this.canMove = () => true; this.mini = !!opts.mini;
    if (this.mini) el.classList.add("mini");
    el.addEventListener("click", e => { const sq = e.target.closest(".sq"); if (sq) this.click(sq.dataset.sq); });
  }
  click(s) {
    if (!this.g || this.mini || !this.canMove()) return;
    const p = this.g.get(s);
    if (this.sel) {
      const m = this.g.moves({ square: this.sel, verbose: true }).find(x => x.to === s);
      if (m) { const from = this.sel; this.sel = null; this.hint = null; this.onMove(from, s, m); return; }
    }
    this.sel = p && p.color === this.g.turn() && this.sel !== s ? s : null;
    this.render();
  }
  render() {
    const g = this.g; if (!g) return;
    const targets = {};
    if (this.sel) for (const m of g.moves({ square: this.sel, verbose: true })) targets[m.to] = m.captured ? "cap" : "dot";
    let checkSq = null;
    if (g.in_check()) {
      const bd = g.board();
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const p = bd[r][c]; if (p && p.type === "k" && p.color === g.turn()) checkSq = FILES[c] + (8 - r); }
    }
    let h = "";
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const r = this.orient === "w" ? i : 7 - i, c = this.orient === "w" ? j : 7 - j;
      const sq = FILES[c] + (8 - r), p = g.get(sq);
      const cls = ["sq", (r + c) % 2 ? "d" : "l"];
      if (this.last && (this.last.from === sq || this.last.to === sq)) cls.push("last");
      if (this.sel === sq) cls.push("sel");
      if (this.hint && (this.hint.from === sq || this.hint.to === sq)) cls.push("hint");
      if (checkSq === sq) cls.push("chk");
      h += `<div class="${cls.join(" ")}" data-sq="${sq}">`;
      if (j === 0) h += `<span class="co r">${8 - r}</span>`;
      if (i === 7) h += `<span class="co f">${FILES[c]}</span>`;
      if (p) h += `<span class="pc ${p.color}">${GLYPH[p.type]}\uFE0E</span>`;
      if (targets[sq]) h += `<span class="${targets[sq]}"></span>`;
      h += "</div>";
    }
    if (this.arrows.length) h += arrowSvg(this.arrows, this.orient);
    this.el.innerHTML = h;
  }
}
/* ======================= ARROWS, SWIPE, KEYS ======================= */
// Arrows drawn over the board: [{from, to, color}] in board units (one square = 1).
function arrowSvg(arrows, orient) {
  const xy = sq => { const c = FILES.indexOf(sq[0]), r = 8 - +sq[1]; return orient === "w" ? [c + 0.5, r + 0.5] : [7.5 - c, 7.5 - r]; };
  let h = '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true">';
  for (const a of arrows) {
    const [x1, y1] = xy(a.from), [x2, y2] = xy(a.to);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const hl = 0.42, hw = 0.24, sw = 0.09, bx = x2 - ux * hl, by = y2 - uy * hl, px = -uy, py = ux;
    const sx = x1 + ux * 0.2, sy = y1 + uy * 0.2;
    h += `<polygon fill="${a.color || GOLD}" points="${[
      [sx + px * sw, sy + py * sw], [bx + px * sw, by + py * sw], [bx + px * hw, by + py * hw], [x2, y2],
      [bx - px * hw, by - py * hw], [bx - px * sw, by - py * sw], [sx - px * sw, sy - py * sw]
    ].map(p => p.map(n => n.toFixed(3)).join(",")).join(" ")}"/>`;
  }
  return h + "</svg>";
}
const GREEN = "rgba(90,200,120,.9)", GOLD = "rgba(226,180,90,.8)";
// Swipe left = next, swipe right = back. Arrow keys do the same on the visible tab.
function addSwipe(el, prev, next) {
  let x0 = null, y0 = 0;
  el.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener("touchend", e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) (dx < 0 ? next : prev)();
  });
}
const keyNav = {};
document.addEventListener("keydown", e => {
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = keyNav[store.get("view", "learn")];
  if (!k) return;
  if (e.key === "ArrowLeft") { k.prev(); e.preventDefault(); }
  if (e.key === "ArrowRight") { k.next(); e.preventDefault(); }
});

/* ======================= EXPLAIN A MOVE IN WORDS ======================= */
const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
// Pieces of `color` that attack `sq` (whatever stands on sq). board = chess.js board().
function attackersOf(board, sq, color) {
  const c0 = FILES.indexOf(sq[0]), r0 = 8 - +sq[1], out = [];
  const at = (c, r) => c >= 0 && c < 8 && r >= 0 && r < 8 ? board[r][c] : undefined;
  const add = (c, r, types) => { const p = at(c, r); if (p && p.color === color && types.includes(p.type)) out.push({ type: p.type, sq: FILES[c] + (8 - r) }); };
  for (const [dc, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) add(c0 + dc, r0 + dr, "n");
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) if (dc || dr) add(c0 + dc, r0 + dr, "k");
  const pr = color === "w" ? r0 + 1 : r0 - 1; add(c0 - 1, pr, "p"); add(c0 + 1, pr, "p");
  for (const [dc, dr, types] of [[1, 0, "rq"], [-1, 0, "rq"], [0, 1, "rq"], [0, -1, "rq"], [1, 1, "bq"], [1, -1, "bq"], [-1, 1, "bq"], [-1, -1, "bq"]]) {
    let c = c0 + dc, r = r0 + dr;
    while (at(c, r) !== undefined) { const p = at(c, r); if (p) { if (p.color === color && types.includes(p.type)) out.push({ type: p.type, sq: FILES[c] + (8 - r) }); break; } c += dc; r += dr; }
  }
  return out;
}
function kingSq(board, color) {
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) { const p = board[r][c]; if (p && p.type === "k" && p.color === color) return FILES[c] + (8 - r); }
  return null;
}
// Plain-English description of one move. fen = position before the move, mv = a chess.js verbose move.
function explainMove(fen, mv) {
  const after = new Chess(fen);
  if (!after.move({ from: mv.from, to: mv.to, promotion: mv.promotion || "q" })) return "";
  const me = mv.color, them = me === "w" ? "b" : "w", nm = NAME[mv.piece], bd = after.board(), out = [];
  if (after.in_checkmate()) return "Checkmate! The king is in check and has no way out. Game over.";
  if (after.in_stalemate()) return "Stalemate: the other side has no legal move but is not in check, so the game is a draw.";
  const fullmove = +fen.split(" ")[5] || 1;
  const defenders = attackersOf(bd, mv.to, me), hitters = attackersOf(bd, mv.to, them);
  if (/[kq]/.test(mv.flags)) out.push(`Castles ${mv.flags.includes("k") ? "kingside" : "queenside"}: the king tucks away safely and the rook comes into play.`);
  else if (mv.captured) {
    const cap = NAME[mv.captured];
    if (mv.flags.includes("e")) out.push("Takes the pawn en passant (a pawn that just jumped two squares can be taken as if it moved one).");
    else if (!hitters.length) out.push(`Wins a ${cap} for free: nothing can take back.`);
    else if (VAL[mv.captured] > VAL[mv.piece]) out.push(`Takes a ${cap} with a ${nm}: a good deal even if they take back.`);
    else if (VAL[mv.captured] === VAL[mv.piece]) out.push(`Takes the ${cap}: an even trade if they take back.`);
    else out.push(`Takes the ${cap}.`);
  }
  if (mv.promotion) out.push(`The pawn reaches the last rank and becomes a ${NAME[mv.promotion]}!`);
  if (!mv.captured && !/[kq]/.test(mv.flags) && fullmove <= 12) {
    const home = me === "w" ? "1" : "8";
    if ("nb".includes(mv.piece) && mv.from[1] === home) out.push(`Develops the ${nm}: one more piece in the game.`);
    else if (mv.piece === "p" && ["d4", "e4", "d5", "e5", "c4", "c5"].includes(mv.to)) out.push("Claims space in the centre and opens lines for the pieces.");
    else if (mv.piece === "q" && fullmove <= 6) out.push("An early queen move: the queen can get chased around by smaller pieces.");
    else if (mv.piece === "k") out.push("The king walks, so this side can no longer castle.");
  }
  if (after.in_check()) {
    const n = attackersOf(bd, kingSq(bd, them), me).length;
    out.push(n >= 2 ? "Double check! Two pieces give check, so only a king move can answer it." : "Check!");
  }
  // What does the moved piece attack now?
  if (mv.piece !== "k") {
    const targets = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const p = bd[r][c], s = FILES[c] + (8 - r);
      if (!p || p.color !== them || p.type === "k") continue;
      if (!attackersOf(bd, s, me).some(a => a.sq === mv.to)) continue;
      if (VAL[p.type] > VAL[mv.piece] || !attackersOf(bd, s, them).length) targets.push(`${NAME[p.type]} on ${s}`);
    }
    const all = (after.in_check() ? ["king"] : []).concat(targets);
    if (all.length >= 2) out.push(`Double attack: it hits the ${all.slice(0, 2).join(" and the ")} at once.`);
    else if (targets.length) out.push(`It now attacks the ${targets[0]}.`);
  }
  // Can the moved piece simply be taken?
  if (mv.piece !== "k" && hitters.length) {
    const cheapest = Math.min(...hitters.map(x => VAL[x.type]));
    if (!defenders.length || cheapest < VAL[mv.piece]) out.push(`Careful: the ${nm} on ${mv.to} can be taken${defenders.length ? " by a cheaper piece" : " and nothing guards it"}.`);
  }
  // Threatens mate next move?
  if (!after.in_check()) {
    const f = after.fen().split(" "); f[1] = me; f[3] = "-";
    const t = new Chess();
    if (t.load(f.join(" "))) {
      const mate = t.moves({ verbose: true }).find(m => { t.move(m); const x = t.in_checkmate(); t.undo(); return x; });
      if (mate) out.push(`Threat: ${mate.san} next would be checkmate!`);
    }
  }
  return out.join(" ") || "A quiet move that improves a piece or makes room for the plan.";
}
// Coach label for a move, from how many centipawns it lost versus the best move.
function moveMark(loss) {
  if (loss <= 15) return ["Best", "best"];
  if (loss <= 50) return ["Good", "good"];
  if (loss <= 120) return ["Inaccuracy", "inacc"];
  if (loss <= 300) return ["Mistake", "mist"];
  return ["Blunder", "blun"];
}
function movesHtml(hist, cur, clickable, marks) {
  let h = "";
  hist.forEach((san, i) => {
    if (i % 2 === 0) h += `<span class="muted">${i / 2 + 1}.</span>`;
    const mk = marks && marks[i];
    h += `<span class="${clickable ? "mv" : ""} ${i === cur ? "cur" : ""} ${mk ? "m-" + mk[1] : ""}" data-i="${i}">${san}</span>`;
  });
  return h || '<span class="muted">No moves yet.</span>';
}

/* ======================= OPENING NAMES ======================= */
const OPEN = new Map();
for (const [eco, name, sans] of DATA.openings) OPEN.set(sans, eco + " " + name);
function openingName(hist) {
  for (let n = Math.min(hist.length, 30); n > 0; n--) {
    const k = hist.slice(0, n).join(" ");
    if (OPEN.has(k)) return OPEN.get(k);
  }
  return "";
}

/* ======================= NAV ======================= */
const views = {};
function show(v) {
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.v === v));
  document.querySelectorAll(".view").forEach(s => s.classList.toggle("on", s.id === "v-" + v));
  store.set("view", v);
  if (views[v]) views[v]();
  window.scrollTo(0, 0);
}
document.querySelectorAll("#nav button").forEach(b => b.addEventListener("click", () => show(b.dataset.v)));

/* ======================= PLAY ======================= */
const play = { g: new Chess(), human: "w", level: 3, busy: false, pendingCoach: false, explain: [], rv: null };
const pb = new Board($("#b-play"), onPlayMove);
pb.canMove = () => !play.rv && !play.busy && !play.pendingCoach && play.g.turn() === play.human && !play.g.game_over();
const record = store.get("record", {});
function playRender(msg, cls) {
  if (play.rv) return;
  pb.g = play.g; pb.arrows = []; pb.render();
  const ex = $("#play-explain").checked, box = $("#play-explainbox");
  box.style.display = ex ? "" : "none";
  box.innerHTML = play.explain.length ? play.explain.join("<br>") : '<span class="muted">Each move will be explained here in plain words.</span>';
  const hist = play.g.history();
  $("#play-moves").innerHTML = movesHtml(hist, hist.length - 1);
  $("#play-moves").scrollTop = 1e6;
  $("#play-opening").textContent = openingName(hist);
  if (msg !== undefined) { const s = $("#play-status"); s.textContent = msg; s.className = "status " + (cls || ""); }
  $("#play-record").innerHTML = [1, 2, 3, 4, 5].map(l => { const r = record[l] || { w: 0, d: 0, l: 0 }; return `Level ${l}: ${r.w} won, ${r.d} drawn, ${r.l} lost`; }).join("<br>");
}
function playNew() {
  play.level = +$("#play-level").value;
  let c = $("#play-color").value; if (c === "r") c = Math.random() < 0.5 ? "w" : "b";
  rvExit(true);
  play.human = c; play.g = new Chess(); play.busy = false; play.pendingCoach = false; play.explain = [];
  pb.orient = c; pb.last = null; pb.hint = null; pb.sel = null;
  $("#play-coachbox").classList.remove("on");
  playRender(c === "w" ? "You are White. Your move." : "You are Black. Computer is thinking...");
  if (c === "b") engineMove();
}
function endText(g, human) {
  if (g.in_checkmate()) return g.turn() === human ? ["Checkmate. The computer wins. Review the move list to find where it turned.", "bad", "l"] : ["Checkmate! You win.", "good", "w"];
  if (g.in_stalemate()) return ["Stalemate: draw (the side to move had no legal move but wasn't in check).", "", "d"];
  if (g.in_threefold_repetition()) return ["Draw by threefold repetition.", "", "d"];
  if (g.insufficient_material()) return ["Draw: not enough material to checkmate.", "", "d"];
  return ["Draw (50-move rule).", "", "d"];
}
function playCheckEnd() {
  if (!play.g.game_over()) return false;
  const [t, cls, res] = endText(play.g, play.human);
  const r = record[play.level] || { w: 0, d: 0, l: 0 }; r[res]++; record[play.level] = r; store.set("record", record);
  playRender(t, cls);
  return true;
}
async function onPlayMove(from, to, m) {
  const before = play.g.fen();
  const mv = play.g.move({ from, to, promotion: "q" });
  pb.last = { from, to };
  play.explain = [`<b class="you">You: ${mv.san}</b> ${explainMove(before, mv)}`];
  playRender("", "");
  if (playCheckEnd()) return;
  if ($("#play-coach").checked) {
    play.busy = true; playRender("Coach is checking your move...");
    await sleep(30);
    const r = moveLoss(before, mv);
    play.busy = false;
    if (r && r.loss >= 150 && r.bestScore > -MATE + 100) {
      play.pendingCoach = true;
      const pawns = r.mine < -MATE + 100 ? "it allows a forced checkmate" : `it loses about ${(r.loss / 100).toFixed(1)} pawns of value`;
      const box = $("#play-coachbox");
      box.innerHTML = `<b>Careful: ${mv.san} looks like a mistake</b> (${pawns}). Ask: what can they take or check now?<div class="row"><button class="b p" id="cb-back">Take it back</button><button class="b" id="cb-show">Show a better move</button><button class="b" id="cb-keep">Keep my move</button></div>`;
      box.classList.add("on");
      playRender("Coach paused the game.");
      $("#cb-back").onclick = () => { play.g.undo(); pb.last = null; play.explain = []; play.pendingCoach = false; box.classList.remove("on"); playRender("Taken back. Your move."); };
      $("#cb-show").onclick = () => { play.g.undo(); pb.last = null; play.explain = []; pb.hint = { from: r.best.from, to: r.best.to }; play.pendingCoach = false; box.classList.remove("on"); playRender(`Better was ${r.best.san} (highlighted). Your move.`); };
      $("#cb-keep").onclick = () => { play.pendingCoach = false; box.classList.remove("on"); engineMove(); };
      return;
    }
  }
  engineMove();
}
async function engineMove() {
  play.busy = true; playRender("Computer is thinking...");
  await sleep(60);
  const r = think(play.g, play.level);
  if (r) {
    const before = play.g.fen();
    const mv = play.g.move({ from: r.move.from, to: r.move.to, promotion: r.move.promotion || "q" }); pb.last = { from: r.move.from, to: r.move.to };
    play.explain = play.explain.slice(-1).concat(`<b>Computer: ${mv.san}</b> ${explainMove(before, mv)}`);
  }
  play.busy = false;
  if (!playCheckEnd()) playRender(play.g.in_check() ? "Check! Your move." : "Your move.");
}
$("#play-new").onclick = playNew;
$("#play-flip").onclick = () => { pb.orient = pb.orient === "w" ? "b" : "w"; pb.render(); };
$("#play-undo").onclick = () => {
  if (play.busy) return;
  play.pendingCoach = false; $("#play-coachbox").classList.remove("on");
  if (play.rv) return;
  play.g.undo(); if (play.g.turn() !== play.human) play.g.undo();
  play.explain = []; pb.last = null; pb.hint = null; playRender("Taken back. Your move.");
};
$("#play-hint").onclick = async () => {
  if (play.rv || play.busy || play.g.turn() !== play.human || play.g.game_over()) return;
  play.busy = true; playRender("Looking for a good move...");
  await sleep(30);
  const r = think(play.g, 5);
  play.busy = false;
  if (r) { pb.hint = { from: r.move.from, to: r.move.to }; playRender(`Try ${r.move.san} (highlighted).`); }
};
$("#play-explain").onchange = () => playRender();

/* ---- Game review: step back and forth through your game, every move graded and explained ---- */
async function rvStart() {
  if (play.busy || play.rv) return;
  const hist = play.g.history({ verbose: true });
  if (!hist.length) return playRender("Play a few moves first, then review them.");
  play.pendingCoach = false; $("#play-coachbox").classList.remove("on");
  const rv = play.rv = { i: hist.length, hist, fens: [], marks: [], best: [], ready: false };
  const g = new Chess();
  for (const m of hist) { rv.fens.push(g.fen()); g.move(m); }
  $("#play-reviewbar").hidden = false;
  rvGoto(hist.length);
  // Grade your moves one by one (short think per move, the percentage climbs as it goes).
  for (let k = 0; k < hist.length; k++) {
    if (play.rv !== rv) return;
    if (hist[k].color !== play.human) continue;
    $("#rv-summary").textContent = `Checking your moves... ${Math.round(100 * k / hist.length)}%`;
    await sleep(15);
    if (play.rv !== rv) return;
    const r = moveLoss(rv.fens[k], hist[k], 600);
    if (r) { rv.marks[k] = moveMark(Math.max(0, r.loss)); rv.best[k] = r.best; }
    rvGoto(rv.i);
  }
  if (play.rv !== rv) return;
  rv.ready = true;
  const count = {}; rv.marks.forEach(m => m && (count[m[0]] = (count[m[0]] || 0) + 1));
  let worst = rv.marks.findIndex(m => m && m[1] === "blun");
  if (worst < 0) worst = rv.marks.findIndex(m => m && m[1] === "mist");
  $("#rv-summary").innerHTML = ["Best", "Good", "Inaccuracy", "Mistake", "Blunder"].map(k => `${k}: <b>${count[k] || 0}</b>`).join(" · ") +
    (worst >= 0 ? `<br>Biggest turning point: move ${Math.floor(worst / 2) + 1}. <a href="#" id="rv-jump">Jump there</a>` : "<br>No big mistakes found. Nice!");
  const j = $("#rv-jump"); if (j) j.onclick = e => { e.preventDefault(); rvGoto(worst + 1); };
  rvGoto(rv.i);
}
function rvGoto(i) {
  const rv = play.rv; if (!rv) return;
  rv.i = Math.max(0, Math.min(rv.hist.length, i));
  const g = new Chess(rv.i < rv.hist.length ? rv.fens[rv.i] : play.g.fen());
  const mv = rv.hist[rv.i - 1];
  pb.g = g; pb.sel = null; pb.hint = null; pb.last = mv ? { from: mv.from, to: mv.to } : null;
  const mk = rv.marks[rv.i - 1], bm = rv.best[rv.i - 1];
  const better = !!(mv && mk && !["best", "good"].includes(mk[1]) && bm && bm.san !== mv.san);
  pb.arrows = better ? [{ from: bm.from, to: bm.to, color: GREEN }] : [];
  pb.render();
  $("#play-moves").innerHTML = movesHtml(rv.hist.map(m => m.san), rv.i - 1, true, rv.marks);
  $("#play-moves").querySelectorAll(".mv").forEach(s => s.onclick = () => rvGoto(+s.dataset.i + 1));
  const box = $("#play-explainbox"); box.style.display = "";
  if (!mv) box.innerHTML = '<span class="muted">Start position. Press Next (or swipe the board) to step through your game.</span>';
  else {
    const mine = mv.color === play.human;
    const who = mine ? '<b class="you">You</b>' : "<b>Computer</b>";
    const pending = mine && !mk && !rv.ready ? ' <span class="muted small">(checking...)</span>' : "";
    box.innerHTML = `${who} <b>${Math.floor((rv.i - 1) / 2) + 1}${mv.color === "w" ? "." : "..."} ${mv.san}</b>${mk ? ` <span class="tag ${mk[1]}">${mk[0]}</span>` : ""}${pending}<br>${explainMove(rv.fens[rv.i - 1], mv)}` +
      (better ? `<br><b>Better was ${bm.san}</b> (green arrow): ${explainMove(rv.fens[rv.i - 1], bm)}` : "");
  }
  const s = $("#play-status"); s.textContent = `Reviewing: move ${rv.i} of ${rv.hist.length}`; s.className = "status";
}
function rvExit(quiet) {
  if (!play.rv) return;
  play.rv = null; $("#play-reviewbar").hidden = true; pb.arrows = [];
  const h = play.g.history({ verbose: true }).slice(-1)[0]; pb.last = h ? { from: h.from, to: h.to } : null;
  if (quiet === true) return;
  playRender(play.g.game_over() ? endText(play.g, play.human)[0] : play.g.turn() === play.human ? "Your move." : "");
  if (!play.g.game_over() && play.g.turn() !== play.human) engineMove();
}
$("#play-review").onclick = rvStart;
$("#rv-start").onclick = () => rvGoto(0);
$("#rv-prev").onclick = () => play.rv && rvGoto(play.rv.i - 1);
$("#rv-next").onclick = () => play.rv && rvGoto(play.rv.i + 1);
$("#rv-end").onclick = () => play.rv && rvGoto(play.rv.hist.length);
$("#rv-exit").onclick = () => rvExit();
keyNav.play = { prev: () => play.rv && rvGoto(play.rv.i - 1), next: () => play.rv && rvGoto(play.rv.i + 1) };
addSwipe($("#b-play"), keyNav.play.prev, keyNav.play.next);
views.play = () => { if (!pb.g) playNew(); };


/* ======================= PUZZLES ======================= */
const THEMES = {
  all: ["All themes", "Mixed patterns. Use the checklist: checks, captures, threats."],
  mateIn1: ["Mate in 1", "Find the one move that checkmates. Look at every check first."],
  mateIn2: ["Mate in 2", "A forcing first move (usually a check or sacrifice), then mate. Calculate their only replies."],
  hangingPiece: ["Hanging piece", "Something is undefended or under-defended. Just take it (but check it isn't a trap)."],
  fork: ["Fork", "One piece attacks two things at once. Knights are the best forkers; look for squares that hit the king and the queen."],
  pin: ["Pin", "A piece can't move (or shouldn't) because a more valuable piece sits behind it. Attack the pinned piece again."],
  skewer: ["Skewer", "The reverse of a pin: attack a valuable piece, it moves, and you take what was behind it."],
  discoveredAttack: ["Discovered attack", "Move one piece out of the way to unleash an attack by the piece behind it. If the moving piece also attacks, it's a double threat."],
  doubleCheck: ["Double check", "Check from two pieces at once: the king MUST move. Extremely powerful."],
  backRankMate: ["Back-rank mate", "The king is trapped behind its own pawns. A rook or queen on the back rank mates."],
  trappedPiece: ["Trapped piece", "A piece with no safe squares. Attack it and win it."],
  deflection: ["Deflection", "Pull a defender away from the square or piece it guards."],
  attraction: ["Attraction (decoy)", "Lure a piece (often the king) onto a bad square, usually by a sacrifice."],
  sacrifice: ["Sacrifice", "Give material to get more back: mate, or bigger material."],
  promotion: ["Promotion", "Push a pawn to the last rank. Clear the way or deflect the blocker."],
  endgame: ["Endgame", "Few pieces left: king activity, passed pawns, precise moves."],
  defensiveMove: ["Defensive move", "Find the only move that saves you. Spot their threat first."]
};
const THEME_ORDER = Object.keys(THEMES).filter(t => t !== "all");
function themeOf(p) { const ts = p[4].split(" "); return THEME_ORDER.find(t => ts.includes(t)) || "all"; }
const pz = { p: null, g: null, moves: [], step: 0, side: "w", busy: false, failed: false, done: false,
  solved: store.get("solved", {}), streak: 0, best: store.get("bestStreak", 0), tries: store.get("tries", 0) };
const zb = new Board($("#b-pz"), onPzMove);
zb.canMove = () => pz.g && !pz.busy && !pz.done && pz.g.turn() === pz.side;
$("#pz-theme").innerHTML = Object.entries(THEMES).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
function pzStatus(t, cls) { const s = $("#pz-status"); s.textContent = t; s.className = "status " + (cls || ""); }
function pzStats() {
  const n = Object.keys(pz.solved).length;
  $("#pz-stats").innerHTML = `<div class="stat"><b>${n}</b><span>solved</span></div><div class="stat"><b>${pz.streak}</b><span>streak</span></div><div class="stat"><b>${pz.best}</b><span>best streak</span></div><div class="stat"><b>${DATA.puzzles.length}</b><span>in this pack</span></div>`;
  renderProgress();
}
function uciMove(g, u) { return g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }); }
function pzNext() {
  const th = $("#pz-theme").value, max = +$("#pz-rating").value;
  let pool = DATA.puzzles.filter(p => p[3] <= max && (th === "all" || themeOf(p) === th));
  if (!pool.length) pool = DATA.puzzles.filter(p => th === "all" || themeOf(p) === th);
  const fresh = pool.filter(p => !pz.solved[p[0]]);
  const from = fresh.length ? fresh : pool;
  pzLoad(from[Math.floor(Math.random() * from.length)]);
}
async function pzLoad(p) {
  pz.p = p; pz.g = new Chess(p[1]); pz.moves = p[2].split(" "); pz.step = 0; pz.failed = false; pz.done = false;
  pz.side = pz.g.turn() === "w" ? "b" : "w";
  zb.g = pz.g; zb.orient = pz.side; zb.last = null; zb.hint = null; zb.sel = null; zb.render();
  const th = themeOf(p);
  $("#pz-meta").textContent = `Puzzle ${p[0]} · rating ${p[3]}`;
  $("#pz-note").innerHTML = `<b>Theme hidden until solved.</b> Find the best move for <b>${pz.side === "w" ? "White" : "Black"}</b>.`;
  pzStatus("Watch the opponent's move...");
  pz.busy = true; await sleep(650);
  const m = uciMove(pz.g, pz.moves[0]); zb.last = { from: m.from, to: m.to }; pz.step = 1; pz.busy = false; zb.render();
  pzStatus(`Your move: find the best move for ${pz.side === "w" ? "White" : "Black"}.`);
}
function pzSolved() {
  pz.done = true;
  const th = themeOf(pz.p);
  if (!pz.failed) {
    pz.solved[pz.p[0]] = 1; store.set("solved", pz.solved);
    pz.streak++; if (pz.streak > pz.best) { pz.best = pz.streak; store.set("bestStreak", pz.best); }
    pzStatus("Solved! Press Next puzzle.", "good");
  } else pzStatus("Done (with help). It will come back later. Press Next puzzle.");
  $("#pz-note").innerHTML = `<b>${THEMES[th][0]}.</b> ${THEMES[th][1]}`;
  pzStats();
}
async function pzReply() {
  pz.busy = true; await sleep(450);
  const m = uciMove(pz.g, pz.moves[pz.step]); zb.last = { from: m.from, to: m.to }; pz.step++; pz.busy = false; zb.render();
  pzStatus("Correct! Keep going: what's next?", "good");
}
function onPzMove(from, to, m) {
  const exp = pz.moves[pz.step];
  const promo = exp && exp.slice(0, 4) === from + to && exp[4] ? exp[4] : "q";
  const mv = pz.g.move({ from, to, promotion: promo });
  const uci = from + to + (mv.promotion || "");
  if (uci === exp || (exp && uci === exp.slice(0, 4) + (mv.promotion || "")) || pz.g.in_checkmate()) {
    zb.last = { from, to }; pz.step++; zb.render();
    if (pz.step >= pz.moves.length || pz.g.in_checkmate()) return pzSolved();
    pzReply();
  } else {
    pz.g.undo(); pz.failed = true; pz.streak = 0; zb.render(); pzStats();
    pzStatus(`${mv.san} isn't it. Look again: checks, captures, threats.`, "bad");
  }
}
$("#pz-next").onclick = pzNext;
$("#pz-theme").onchange = pzNext;
$("#pz-rating").onchange = pzNext;
$("#pz-retry").onclick = () => pz.p && pzLoad(pz.p);
$("#pz-hint").onclick = () => {
  if (!pz.g || pz.done || pz.busy) return;
  const e = pz.moves[pz.step]; pz.failed = true; zb.hint = { from: e.slice(0, 2), to: e.slice(0, 2) }; zb.render();
  const th = themeOf(pz.p);
  $("#pz-note").innerHTML = `<b>Hint:</b> move the highlighted piece. Theme: <b>${THEMES[th][0]}</b>. ${THEMES[th][1]}`;
};
$("#pz-sol").onclick = async () => {
  if (!pz.g || pz.done || pz.busy) return;
  pz.failed = true; pz.streak = 0; pz.busy = true;
  while (pz.step < pz.moves.length) {
    const m = uciMove(pz.g, pz.moves[pz.step]); zb.last = { from: m.from, to: m.to }; pz.step++; zb.render();
    pzStatus("Solution: " + m.san); await sleep(800);
  }
  pz.busy = false; pzSolved();
};
function pzTheme(t) { show("puzzles"); $("#pz-theme").value = t; segSync(); pzNext(); }
views.puzzles = () => { pzStats(); if (!pz.p) pzNext(); };

/* ======================= OPENINGS ======================= */
const op = { line: null, g: new Chess(), i: 0, quiz: false, busy: false, learned: store.get("learned", {}) };
const ob = new Board($("#b-op"), onOpMove);
ob.canMove = () => op.quiz && !op.busy && op.line && op.i < op.line.moves.length && op.g.turn() === op.line.side;
function opList() {
  let h = "", grp = "";
  for (const l of LINES) {
    if (l.group !== grp) { grp = l.group; h += `<div class="grp">${grp}</div>`; }
    h += `<button data-id="${l.id}" class="${op.line && op.line.id === l.id ? "on" : ""}">${op.learned[l.id] ? '<span class="tick">&#10003;</span> ' : ""}${l.name}</button>`;
  }
  $("#op-list").innerHTML = h;
  $("#op-list").querySelectorAll("button").forEach(b => b.onclick = () => opSelect(b.dataset.id));
}
function opGoto(i) {
  op.g = new Chess();
  for (let k = 0; k < i; k++) op.g.move(op.line.moves[k][0]);
  op.i = i;
  const lastMv = op.g.history({ verbose: true }).slice(-1)[0];
  ob.g = op.g; ob.last = lastMv ? { from: lastMv.from, to: lastMv.to } : null; ob.hint = null; ob.sel = null;
  ob.arrows = lastMv && !op.quiz ? [{ from: lastMv.from, to: lastMv.to, color: GOLD }] : []; ob.render();
  const sans = op.line.moves.map(x => x[0]);
  $("#op-moves").innerHTML = movesHtml(op.quiz ? sans.slice(0, i) : sans, i - 1, !op.quiz);
  $("#op-moves").querySelectorAll(".mv").forEach(s => s.onclick = () => { if (!op.quiz) opGoto(+s.dataset.i + 1); });
  const c = i > 0 ? op.line.moves[i - 1][1] : "";
  $("#op-comment").innerHTML = i === 0 ? `<span class="muted">Starting position. Press Next, or Quiz me to play your side from memory.</span>` :
    `<b>${Math.ceil(i / 2)}${i % 2 ? "." : "..."} ${op.line.moves[i - 1][0]}</b> ${c}`;
}
function opSelect(id) {
  op.line = LINES.find(l => l.id === id); op.quiz = false; store.set("opLine", id);
  $("#op-title").textContent = op.line.name;
  $("#op-intro").textContent = op.line.intro + ` You play ${op.line.side === "w" ? "White" : "Black"}.`;
  ob.orient = op.line.side; $("#op-quiz").textContent = "Quiz me";
  $("#op-status").textContent = ""; $("#op-status").className = "status";
  opGoto(0); opList();
}
async function opAuto() {
  while (op.i < op.line.moves.length && op.g.turn() !== op.line.side) {
    op.busy = true; await sleep(450); opGoto(op.i + 1); op.busy = false;
  }
  if (op.i >= op.line.moves.length) {
    op.learned[op.line.id] = 1; store.set("learned", op.learned); opList(); renderProgress();
    $("#op-status").textContent = "Line complete! Marked as learned."; $("#op-status").className = "status good";
  }
}
function onOpMove(from, to, m) {
  const exp = op.line.moves[op.i][0];
  const t = new Chess(op.g.fen()); const mv = t.move({ from, to, promotion: "q" });
  if (mv.san === exp) {
    opGoto(op.i + 1); $("#op-status").textContent = "Correct."; $("#op-status").className = "status good"; opAuto();
  } else {
    const want = new Chess(op.g.fen()).move(exp);
    ob.hint = { from: want.from, to: want.from }; ob.render();
    $("#op-status").textContent = `${mv.san} isn't the book move. The highlighted piece moves.`; $("#op-status").className = "status bad";
  }
}
$("#op-start").onclick = () => op.line && !op.quiz && opGoto(0);
$("#op-prev").onclick = () => op.line && !op.quiz && op.i > 0 && opGoto(op.i - 1);
$("#op-next").onclick = () => op.line && !op.quiz && op.i < op.line.moves.length && opGoto(op.i + 1);
$("#op-quiz").onclick = () => {
  if (!op.line) return;
  op.quiz = !op.quiz;
  $("#op-quiz").textContent = op.quiz ? "Stop quiz" : "Quiz me";
  $("#op-status").textContent = op.quiz ? `Play the ${op.line.side === "w" ? "White" : "Black"} moves from memory.` : ""; $("#op-status").className = "status";
  opGoto(0); if (op.quiz) opAuto();
};
keyNav.openings = { prev: () => $("#op-prev").onclick(), next: () => $("#op-next").onclick() };
addSwipe($("#b-op"), keyNav.openings.prev, keyNav.openings.next);
views.openings = () => { if (!op.line) opSelect(store.get("opLine", LINES[0].id)); };

/* ======================= FAMOUS GAMES ======================= */
const gm = { game: null, i: 0, g: new Chess(), mode: "watch", wiStart: 0, auto: null, score: 0, tries: 0, best: store.get("gmBest", {}) };
const gb = new Board($("#b-gm"), onGmMove);
gb.canMove = () => !gm.busy && !!gm.game && !gm.g.game_over() &&
  (gm.mode === "guess" ? gm.g.turn() === gm.game.winner && gm.i < gm.game.moves.length : gm.mode === "whatif" ? gm.g.turn() === gm.side : true);
function gmFen(i) { const g = new Chess(); for (let k = 0; k < i; k++) g.move(gm.game.moves[k][0]); return g; }
function gmStatus(t, cls) { const s = $("#gm-status"); s.innerHTML = t || ""; s.className = "status" + (cls ? " " + cls : ""); }
function gmList() {
  $("#gm-list").innerHTML = '<div class="grp">Pick a game</div>' + GAMES.map(x =>
    `<button data-id="${x.id}" class="${gm.game && gm.game.id === x.id ? "on" : ""}">${gm.best[x.id] != null ? `<span class="tick">${gm.best[x.id]}%</span> ` : ""}${x.name} <span class="muted small">(${x.year})</span></button>`).join("");
  $("#gm-list").querySelectorAll("button").forEach(b => b.onclick = () => gmSelect(b.dataset.id));
}
function gmGoto(i, extra) {
  gmStopAuto();
  const n = gm.game.moves.length;
  gm.i = Math.max(0, Math.min(n, i)); gm.g = gmFen(gm.i); gm.mode = gm.mode === "whatif" ? "watch" : gm.mode;
  $("#gm-back").hidden = true;
  const last = gm.g.history({ verbose: true }).slice(-1)[0];
  gb.g = gm.g; gb.sel = null; gb.hint = null; gb.last = last ? { from: last.from, to: last.to } : null;
  gb.arrows = last ? [{ from: last.from, to: last.to, color: GOLD }] : [];
  gb.render();
  const sans = gm.game.moves.map(m => m[0]);
  $("#gm-moves").innerHTML = movesHtml(gm.mode === "guess" ? sans.slice(0, gm.i) : sans, gm.i - 1, gm.mode !== "guess");
  $("#gm-moves").querySelectorAll(".mv").forEach(s => s.onclick = () => { if (gm.mode !== "guess") gmGoto(+s.dataset.i + 1); });
  let c = gm.i === 0 ? '<span class="muted">Starting position. Press Next (or swipe) to watch the game move by move, with every move explained.</span>' :
    `<b>${Math.ceil(gm.i / 2)}${gm.i % 2 ? "." : "..."} ${sans[gm.i - 1]}</b> ${gm.game.moves[gm.i - 1][1]}`;
  if (gm.i === n && gm.mode !== "guess") c += `<br><br><b>Game over.</b> ${gm.game.lesson}`;
  $("#gm-comment").innerHTML = (extra ? extra + "<br><br>" : "") + c;
}
function gmSelect(id) {
  gmStopAuto();
  gm.game = GAMES.find(x => x.id === id) || GAMES[0]; store.set("gmGame", gm.game.id);
  gm.mode = "watch"; gm.side = gm.game.winner; gb.orient = gm.game.winner;
  $("#gm-title").textContent = gm.game.name;
  $("#gm-meta").textContent = `${gm.game.players}, ${gm.game.year}. ${gm.game.winner === "w" ? "White" : "Black"} wins.`;
  $("#gm-lesson").innerHTML = `<b>What to learn:</b> ${gm.game.lesson}`;
  $("#gm-guess").textContent = "Guess the move";
  gmStatus(""); gmGoto(0); gmList();
}
/* Auto-play: one move every 2.5 s, any tap on a control stops it. */
function gmStopAuto() { if (gm.auto) { clearInterval(gm.auto); gm.auto = null; $("#gm-auto").textContent = "Auto"; } }
$("#gm-auto").onclick = () => {
  if (gm.auto) return gmStopAuto();
  if (gm.mode !== "watch") gmWatch();
  if (gm.i >= gm.game.moves.length) gmGoto(0);
  const step = () => { const i = gm.i + 1; gmGoto(i); if (i < gm.game.moves.length) { gm.auto = setInterval(tick, 2500); $("#gm-auto").textContent = "Pause"; } };
  const tick = () => { clearInterval(gm.auto); gm.auto = null; step(); };
  step();
};
function gmWatch() { gm.mode = "watch"; $("#gm-guess").textContent = "Guess the move"; gmStatus(""); }
/* Guess the move: you play the winner's side, the other side's moves are played for you. */
async function gmOppAuto() {
  while (gm.mode === "guess" && gm.i < gm.game.moves.length && gm.g.turn() !== gm.game.winner) {
    gm.busy = true; await sleep(700); if (gm.mode !== "guess") break; gmGoto(gm.i + 1); gm.busy = false;
  }
  gm.busy = false;
  if (gm.mode === "guess" && gm.i >= gm.game.moves.length) {
    const pct = Math.round(100 * gm.score / Math.max(1, gm.tries));
    if (gm.best[gm.game.id] == null || pct > gm.best[gm.game.id]) { gm.best[gm.game.id] = pct; store.set("gmBest", gm.best); }
    gmStatus(`Finished! You found <b>${gm.score} of ${gm.tries}</b> moves on the first try (${pct}%).`, "good"); gmList();
    gm.mode = "watch"; $("#gm-guess").textContent = "Guess the move"; gmGoto(gm.i);
  }
}
$("#gm-guess").onclick = () => {
  if (!gm.game) return;
  if (gm.mode === "guess") { gmWatch(); return gmGoto(gm.i); }
  gmStopAuto(); gm.mode = "guess"; gm.score = 0; gm.tries = 0; gm.miss = false;
  $("#gm-guess").textContent = "Stop guessing";
  gmStatus(`You are ${gm.game.winner === "w" ? "White" : "Black"}. Find the move the master played.`);
  gmGoto(0); gmOppAuto();
};
function onGmMove(from, to) {
  const before = gm.g.fen();
  const t = new Chess(before); const mv = t.move({ from, to, promotion: "q" });
  if (!mv) return;
  if (gm.mode === "guess") {
    const real = gm.game.moves[gm.i][0];
    if (mv.san === real) {
      if (!gm.miss) gm.score++; gm.tries++; gm.miss = false;
      gmStatus("Correct! That is the move the master played.", "good");
      gmGoto(gm.i + 1); gmOppAuto();
    } else {
      if (!gm.miss) { gm.miss = true; }
      const want = new Chess(before).move(real);
      gb.hint = { from: want.from, to: want.from }; gb.render();
      gmStatus(`${mv.san} is not what was played. The highlighted piece moves. Try again.`, "bad");
      $("#gm-comment").innerHTML = `<b class="you">Your idea ${mv.san}:</b> ${explainMove(before, mv)}`;
    }
    return;
  }
  // Watch mode: playing the game's own next move just steps forward.
  if (gm.mode === "watch" && gm.i < gm.game.moves.length && mv.san === gm.game.moves[gm.i][0]) return gmGoto(gm.i + 1);
  // Otherwise it is a "what if?" branch: explain your move, let the computer answer, explain that too.
  gmStopAuto();
  if (gm.mode !== "whatif") { gm.mode = "whatif"; gm.wiStart = gm.i; gm.side = gm.g.turn(); gm.wiLog = []; }
  gm.g.move({ from, to, promotion: "q" });
  gm.wiLog.push(`<b class="you">You: ${mv.san}</b> ${explainMove(before, mv)}`);
  $("#gm-back").hidden = false;
  gb.g = gm.g; gb.sel = null; gb.hint = null; gb.last = { from, to }; gb.arrows = []; gb.render();
  gmStatus(gm.wiStart ? `What if? You changed the game after move ${Math.ceil(gm.wiStart / 2)}. Keep playing, or tap Back to the game.` : "What if? You changed the very first move. Keep playing, or tap Back to the game.");
  $("#gm-comment").innerHTML = gm.wiLog.slice(-2).join("<br>");
  if (gm.g.game_over()) return;
  gm.busy = true;
  setTimeout(() => {
    const b2 = gm.g.fen(); const r = think(gm.g, 3);
    if (r && gm.mode === "whatif") {
      const m2 = gm.g.move({ from: r.move.from, to: r.move.to, promotion: r.move.promotion || "q" });
      gm.wiLog.push(`<b>Computer: ${m2.san}</b> ${explainMove(b2, m2)}`);
      gb.g = gm.g; gb.last = { from: m2.from, to: m2.to }; gb.arrows = [{ from: m2.from, to: m2.to, color: GOLD }]; gb.render();
      $("#gm-comment").innerHTML = gm.wiLog.slice(-2).join("<br>");
    }
    gm.busy = false;
  }, 60);
}
$("#gm-back").onclick = () => { gm.mode = "watch"; gm.side = gm.game.winner; gmStatus(""); gmGoto(gm.wiStart); };
$("#gm-flip").onclick = () => { gb.orient = gb.orient === "w" ? "b" : "w"; gb.render(); };
const gmStep = d => { if (!gm.game || gm.mode === "guess" || gm.busy) return; if (gm.mode === "whatif") { gm.mode = "watch"; gmStatus(""); return gmGoto(gm.wiStart); } gmGoto(gm.i + d); };
$("#gm-start").onclick = () => { if (gm.mode !== "guess") { gmWatch(); gmGoto(0); } };
$("#gm-prev").onclick = () => gmStep(-1);
$("#gm-next").onclick = () => gmStep(1);
$("#gm-end").onclick = () => { if (gm.mode !== "guess") { gmWatch(); gmGoto(gm.game.moves.length); } };
keyNav.games = { prev: () => gmStep(-1), next: () => gmStep(1) };
addSwipe($("#b-gm"), keyNav.games.prev, keyNav.games.next);
views.games = () => { if (!gm.game) gmSelect(store.get("gmGame", GAMES[0].id)); };

/* ======================= ENDGAMES ======================= */
const eg = { d: null, g: null, human: "w", busy: false, done: store.get("drills", {}) };
const eb = new Board($("#b-eg"), onEgMove);
eb.canMove = () => eg.g && !eg.busy && eg.g.turn() === eg.human && !eg.g.game_over();
function egList() {
  $("#eg-list").innerHTML = DRILLS.map(d => `<button data-id="${d.id}" class="${eg.d && eg.d.id === d.id ? "on" : ""}">${eg.done[d.id] ? '<span class="tick">&#10003;</span> ' : ""}${d.name}</button>`).join("");
  $("#eg-list").querySelectorAll("button").forEach(b => b.onclick = () => egSelect(b.dataset.id));
}
function egRender(t, cls) {
  eb.g = eg.g; eb.render();
  $("#eg-moves").innerHTML = movesHtml(eg.g.history(), eg.g.history().length - 1);
  if (t !== undefined) { $("#eg-status").textContent = t; $("#eg-status").className = "status " + (cls || ""); }
}
function egSelect(id) {
  eg.d = DRILLS.find(d => d.id === id); eg.g = new Chess(eg.d.fen); eg.human = eg.g.turn();
  eb.orient = eg.human; eb.last = null; eb.hint = null; eb.sel = null;
  $("#eg-title").textContent = eg.d.name; $("#eg-goal").innerHTML = eg.d.goal;
  egList(); egRender("Your move.");
}
function egEnd() {
  if (!eg.g.game_over()) {
    const pawnGone = eg.d.id.startsWith("kpk") && !eg.g.fen().split(" ")[0].match(/[P]/);
    const promoted = eg.d.id.startsWith("kpk") && eg.g.history({ verbose: true }).some(m => m.promotion);
    if (promoted && eg.d.id.startsWith("kpk")) { eg.done[eg.d.id] = 1; store.set("drills", eg.done); egList(); renderProgress(); egRender("Promoted! Drill complete. (You can play on to mate.)", "good"); return false; }
    if (pawnGone) { egRender("The pawn was lost: that's a draw. Restart and keep your king in front.", "bad"); return true; }
    return false;
  }
  if (eg.g.in_checkmate() && eg.g.turn() !== eg.human) {
    eg.done[eg.d.id] = 1; store.set("drills", eg.done); egList(); renderProgress();
    egRender(`Checkmate in ${Math.ceil(eg.g.history().length / 2)} moves. Drill complete!`, "good");
  } else egRender(endText(eg.g, eg.human)[0] + " Restart and try again.", "bad");
  return true;
}
async function onEgMove(from, to) {
  eg.g.move({ from, to, promotion: "q" }); eb.last = { from, to }; egRender("");
  if (egEnd()) return;
  eg.busy = true; egRender("Computer is defending..."); await sleep(60);
  const r = think(eg.g, 4);
  if (r) { eg.g.move({ from: r.move.from, to: r.move.to, promotion: r.move.promotion || "q" }); eb.last = { from: r.move.from, to: r.move.to }; }
  eg.busy = false;
  if (!egEnd()) egRender("Your move.");
}
$("#eg-restart").onclick = () => eg.d && egSelect(eg.d.id);
$("#eg-undo").onclick = () => { if (!eg.g || eg.busy) return; eg.g.undo(); if (eg.g.turn() !== eg.human) eg.g.undo(); eb.last = null; egRender("Taken back."); };
$("#eg-hint").onclick = async () => {
  if (!eg.g || eg.busy || eg.g.turn() !== eg.human) return;
  eg.busy = true; egRender("Thinking..."); await sleep(30);
  const r = think(eg.g, 5); eg.busy = false;
  if (r) { eb.hint = { from: r.move.from, to: r.move.to }; egRender(`Try ${r.move.san}.`); }
};
views.endgames = () => { if (!eg.d) egSelect(DRILLS[0].id); };

/* ======================= LEARN PAGE ======================= */
function renderProgress() {
  const n = Object.keys(store.get("solved", {})).length;
  const lines = Object.keys(store.get("learned", {})).length;
  const drills = Object.keys(store.get("drills", {})).length;
  const rec = store.get("record", {});
  const wins = Object.values(rec).reduce((a, r) => a + r.w, 0);
  $("#progress").innerHTML = `<div class="stat"><b>${n}</b><span>puzzles solved</span></div><div class="stat"><b>${lines}/${LINES.length}</b><span>opening lines learned</span></div><div class="stat"><b>${drills}/${DRILLS.length}</b><span>endgame drills</span></div><div class="stat"><b>${wins}</b><span>wins vs computer</span></div>`;
}
(function learn() {
  { const hs=[...document.querySelectorAll("#doc h2")]; const links=hs.map(h => `<a href="#${h.id}">${h.textContent}</a>`).join("");
  $("#toc").innerHTML = `<details${matchMedia("(max-width:900px)").matches?"":" open"}><summary>Contents (${hs.length} sections)</summary>${links}</details>`; }
  const tac = [
    ["fork", "Fork", "One piece attacks two (or more) targets. Knights fork best, but any piece can. Royal fork = king + queen."],
    ["pin", "Pin", "A piece is stuck because moving it exposes something more valuable behind. Absolute pin (king behind) means it legally can't move."],
    ["skewer", "Skewer", "Attack a big piece, it has to move, then take the piece behind it."],
    ["discoveredAttack", "Discovered attack", "Move a piece to reveal an attack by another. Discovered check is the deadliest version."],
    ["doubleCheck", "Double check", "Two pieces give check at once. Only a king move escapes."],
    ["hangingPiece", "Hanging piece", "An undefended piece that can simply be taken. The most common way games are won at beginner level."],
    ["backRankMate", "Back-rank weakness", "The castled king is trapped behind its own pawns."],
    ["deflection", "Deflection / removing the defender", "Force or capture the piece that guards something important."],
    ["attraction", "Attraction (decoy)", "Sacrifice to drag the king or a piece onto a fatal square."],
    ["trappedPiece", "Trapped piece", "A piece with no escape squares. Common with bishops on h7/a7 or knights on the rim."],
    ["sacrifice", "Sacrifice", "Give material for a bigger gain: mate or more material."],
    ["defensiveMove", "Defence", "Spot the threat and find the only saving move. Half of tactics is seeing theirs."]
  ];
  $("#tacticlist").innerHTML = '<table class="tbl">' + tac.map(([k, n, d]) => `<tr><td><b>${n}</b></td><td>${d}</td><td><a class="lnk" data-t="${k}">Practice</a></td></tr>`).join("") + "</table>";
  $("#tacticlist").querySelectorAll("a").forEach(a => a.onclick = () => pzTheme(a.dataset.t));
  $("#mategrid").innerHTML = MATES.map((m, i) => `<div class="mate"><div class="board" id="mate-${i}"></div><b>${m.name}</b><span class="small muted">${m.note}</span></div>`).join("");
  MATES.forEach((m, i) => { const b = new Board($("#mate-" + i), null, { mini: true }); b.g = new Chess(m.fen); b.render(); });
  const plan = store.get("plan", {});
  document.querySelectorAll("#flightplan input").forEach(cb => {
    cb.checked = !!plan[cb.dataset.k];
    cb.onchange = () => { plan[cb.dataset.k] = cb.checked; store.set("plan", plan); };
  });
  renderProgress();
})();

/* Every dropdown shows its options as tap chips (T5: no hidden native menus). The <select> stays as the value store. */
function segSync() {
  document.querySelectorAll(".seg").forEach(w => {
    const sel = w._sel;
    w.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === sel.value));
    const o = sel.options[sel.selectedIndex], note = w.nextElementSibling;
    if (note && note.classList.contains("seg-note")) note.textContent = o && o.dataset.detail || "";
  });
}
document.querySelectorAll("select").forEach(sel => {
  const w = document.createElement("div"); w.className = "seg"; w._sel = sel;
  w.setAttribute("role", "radiogroup");
  let details = false;
  [...sel.options].forEach(o => {
    const i = o.text.indexOf(":"), p = o.text.match(/^(.+?) \((.+)\)$/);
    const m = i > 0 ? [0, o.text.slice(0, i), o.text.slice(i + 1).trim()] : p;
    const label = m ? m[1] : o.text;
    if (m) { o.dataset.detail = m[2].charAt(0).toUpperCase() + m[2].slice(1); details = true; }
    const b = document.createElement("button"); b.type = "button"; b.dataset.v = o.value; b.textContent = label;
    b.setAttribute("role", "radio");
    b.onclick = () => { sel.value = o.value; sel.dispatchEvent(new Event("change")); segSync(); };
    w.appendChild(b);
  });
  sel.hidden = true; sel.after(w);
  if (details) { const n = document.createElement("div"); n.className = "seg-note small muted"; w.after(n); }
});
segSync();

show(store.get("view", "learn"));
