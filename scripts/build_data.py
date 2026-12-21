import csv, json, random, sys, re
d = sys.argv[1]
random.seed(7)
want = ["mateIn1","mateIn2","fork","pin","skewer","hangingPiece","discoveredAttack","backRankMate","doubleCheck","trappedPiece","deflection","attraction","endgame","promotion","sacrifice","defensiveMove"]
buckets = {t: [] for t in want}
for r in csv.DictReader(open(f"{d}/puzzles_part.csv", encoding="utf-8")):
    try:
        rt=int(r["Rating"]); pop=int(r["Popularity"]); n=int(r["NbPlays"]); rd=int(r["RatingDeviation"])
    except: continue
    if not (500<=rt<=1700 and pop>=88 and n>=300 and rd<=95): continue
    th=r["Themes"].split()
    for t in want:
        if t in th:
            buckets[t].append([r["PuzzleId"],r["FEN"],r["Moves"],rt,r["Themes"]]); break
out=[]; seen=set()
for t,lst in buckets.items():
    random.shuffle(lst)
    for p in lst[:60]:
        if p[0] in seen: continue
        seen.add(p[0]); out.append(p)
out.sort(key=lambda p:p[3])
print("puzzles",len(out),{t:min(60,len(l)) for t,l in buckets.items()},file=sys.stderr)
ops=[]
for f in "abcde":
    for i,line in enumerate(open(f"{d}/{f}.tsv",encoding="utf-8")):
        if i==0: continue
        eco,name,pgn=line.rstrip("\n").split("\t")
        sans=[m for m in pgn.split() if not re.match(r"^\d+\.",m)]
        ops.append([eco,name," ".join(sans)])
print("openings",len(ops),file=sys.stderr)
json.dump({"puzzles":out,"openings":ops},open(f"{d}/data.json","w",encoding="utf-8"),separators=(",",":"))
