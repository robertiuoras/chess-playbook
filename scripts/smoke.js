const fs=require("fs"),vm=require("vm");
const {Chess}=require("../data/chess.js");
const src=fs.readFileSync(__dirname+"/../src/app.js","utf8");
const eng=src.slice(0,src.indexOf("/* ======================= BOARD"));
const ctx={Chess,document:{querySelector(){}},setTimeout,console,Date,Math,localStorage:{getItem(){return null},setItem(){}}};
vm.createContext(ctx); vm.runInContext(eng+";this.think=think;this.moveLoss=moveLoss;",ctx);
// mate in 1
const r=ctx.think("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",3); console.log("mate-in-1 L3:",r.move.san);
for(const L of [1,2,3,4,5]){const t=Date.now();const x=ctx.think(new Chess().fen(),L);const g=new Chess();g.move("e4");g.move("e5");g.move("Nf3");const t2=Date.now();const y=ctx.think(g.fen(),L);console.log("L"+L,x.move.san,Date.now()-t2+"ms mid", y.move.san);}
// hanging queen: does it take?
const h=ctx.think("rnb1kbnr/pppp1ppp/8/4p1q1/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1",3);console.log("take hanging?",h.move.san);
// coach: blunder detection
const g=new Chess();["e4","e5"].forEach(m=>g.move(m));const fen=g.fen();const bl=new Chess(fen).move("Ba6");
console.log("coach Ba6?",JSON.stringify(ctx.moveLoss(fen,bl)&&{loss:ctx.moveLoss(fen,bl).loss}));
const g2=new Chess("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2");const f2=g2.fen();const bad=new Chess(f2).move("Qh4");console.log("coach ...Qh4 loss:",ctx.moveLoss(f2,bad).loss);
// KQK: L5 white vs L4 black, does it mate?
for (const fen of ["8/8/8/4k3/8/8/8/3QK3 w - - 0 1","8/8/8/4k3/8/8/8/R3K3 w - - 0 1"]){const k=new Chess(fen);let n=0;const t=Date.now();while(!k.game_over()&&n<200){const m=ctx.think(k,k.turn()==="w"?5:4);k.move({from:m.move.from,to:m.move.to,promotion:"q"});n++;}console.log(fen.slice(13,20),"over:",k.in_checkmate()?"MATE":"no", "plies",n, (Date.now()-t)/1000+"s");}
