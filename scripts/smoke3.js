const fs=require("fs"),vm=require("vm");const {Chess}=require("../data/chess.js");
const src=fs.readFileSync(__dirname+"/../src/app.js","utf8");const eng=src.slice(0,src.indexOf("/* ======================= BOARD"));
const ctx={Chess,Date,Math,console};vm.createContext(ctx);vm.runInContext(eng+";this.think=think;",ctx);
for (const fen of ["8/8/8/4k3/8/8/8/3QK3 w - - 0 1","8/8/8/4k3/8/8/8/R3K3 w - - 0 1","8/8/3k4/8/8/8/8/R3K2R w - - 0 1","8/8/4k3/8/4K3/8/4P3/8 w - - 0 1","4k3/8/4K3/4P3/8/8/8/8 w - - 0 1","8/8/8/3k4/8/8/2r5/3QK3 w - - 0 1"]){
const k=new Chess(fen);let n=0;const t=Date.now();
while(!k.game_over()&&n<160){const m=ctx.think(k,k.turn()==="w"?5:4);k.move({from:m.move.from,to:m.move.to,promotion:"q"});n++;}
console.log(fen.split(" ")[0].padEnd(34),k.in_checkmate()?"MATE":k.game_over()?"draw-ish":"unfinished","plies",n,((Date.now()-t)/1000).toFixed(0)+"s");}
