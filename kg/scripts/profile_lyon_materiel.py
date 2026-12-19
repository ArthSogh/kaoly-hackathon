#!/usr/bin/env python3
"""How many Lyon job sheets with a free-text machine can be tied to one machine of the client?

Heuristic, no LLM: the text is "<spoken type> <localisation>". Match the client's
machines on localisation, then on type keyword.
Usage: python3 kg/scripts/profile_lyon_materiel.py <b.sqlite>
"""
import sqlite3
import sys
import unicodedata
from collections import Counter, defaultdict

db = sqlite3.connect(sys.argv[1])


def norm(s):
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


TYPE_KEYWORDS = [  # first match wins
    ("glac", "Machine à glaçons"), ("negative", "Chambre froide négative"), ("congel", "Chambre froide négative"),
    ("chambre", "Chambre froide positive"), ("vitrine", "Vitrine réfrigérée"), ("saladette", "Saladette / table réfrigérée"),
    ("table", "Saladette / table réfrigérée"), ("lave", "Lave-vaisselle à capot"), ("plonge", "Lave-vaisselle à capot"),
    ("four mixte", "Four mixte"), ("fourneau", "Fourneau / plaque"), ("plaque", "Fourneau / plaque"), ("piano", "Fourneau / plaque"),
    ("four", "Four mixte"), ("hotte", "Hotte d'extraction"), ("cellule", "Cellule de refroidissement"),
    ("groupe de", "Groupe de condensation"), ("condens", "Groupe de condensation"),
    ("armoire", "Armoire réfrigérée"), ("frigo", "Armoire réfrigérée"),
]

parc = defaultdict(list)
locs = set()
for cid, typ, loc in db.execute("SELECT client_ref, type, localisation FROM parc_equipements WHERE agence='Vénissieux'"):
    parc[cid].append((typ, norm(loc)))
    locs.add(norm(loc))

res, unknown = Counter(), Counter()
rows = db.execute("""SELECT "Code client", "Matériel" FROM interventions_lyon WHERE "Matériel"<>'' AND "Matériel" NOT LIKE 'EQ-%'""").fetchall()
for cid, mat in rows:
    m = norm(mat)
    loc = next((l for l in sorted(locs, key=len, reverse=True) if m.endswith(l)), None)
    head = m[: len(m) - len(loc)] if loc else m
    typ = next((t for k, t in TYPE_KEYWORDS if k in head), None)
    if not typ:
        unknown[head.strip()] += 1
    cands = [e for e in parc[cid] if (loc is None or e[1] == loc)]
    by_loc = len(cands)
    cands_t = [e for e in cands if typ and e[0] == typ]
    res[f"loc only -> {'1' if by_loc == 1 else '0' if by_loc == 0 else '2+'} machine"] += 1
    res[f"loc+type -> {'1' if len(cands_t) == 1 else '0' if not cands_t else '2+'} machine"] += 1
print("free-text rows:", len(rows))
for k, v in sorted(res.items()):
    print(f"  {k:28s} {v:6d} {100*v/len(rows):5.1f}%")
print("type keyword not recognised:", sum(unknown.values()), unknown.most_common(15))
