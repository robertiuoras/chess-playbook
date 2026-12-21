const fs=require("fs"),vm=require("vm");const {Chess}=require("../data/chess.js");
const src=fs.readFileSync(__dirname+"/../src/app.js","utf8");const eng=src.slice(0,src.indexOf("/* ======================= BOARD"));
const ctx={Chess,Date,Math,console};vm.createContext(ctx);vm.runInContext(eng+";this.think=think;",ctx);
const k=new Chess("8/8/8/4k3/8/8/8/3QK3 w - - 0 1");let n=0;
while(!k.game_over()&&n<200){const m=ctx.think(k,k.turn()==="w"?5:4);k.move({from:m.move.from,to:m.move.to,promotion:"q"});n++;}
console.log(k.history().join(" "));console.log(k.fen(),"stale",k.in_stalemate(),"3fold",k.in_threefold_repetition(),"mate",k.in_checkmate());
