#!/usr/bin/env python3
"""Measure how free-text sources (emails, Teams, call notes) can be linked to entities.

Usage: python3 kg/scripts/profile_text.py <b.sqlite>
Counts, per source: messages linkable by an ID regex, by sender/recipient address,
by an exact client name in the text, by an employee name, or by nothing at all.
"""
import re
import sqlite3
import sys
import unicodedata
from collections import Counter

db = sqlite3.connect(sys.argv[1])
q = lambda s: db.execute(s).fetchall()

ID_PATTERNS = {
    "client": r"\b(?:CLI-\d{5}|411LY\d{4})\b",
    "equipment": r"\bEQ-\d{6}\b",
    "intervention": r"\b(?:INT-IDF-\d{4}-\d+|LY\d{2}-\d{3,5}|PLAN-\d{4}-\d+)\b",
    "invoice": r"\b(?:FA\d{4}-\d+|LY-F\d{4}-\d+)\b",
    "contract": r"\bCT-(?:IDF|LY)-\d+\b",
    "quote": r"\b(?:DV\d{2}-\d+|DLY-\d+)\b",
    "part": r"\b[A-Z]{4,6}-[A-Z]{3}-\d{3}\b",
    "employee": r"\bE\d{3}\b",
}
ID_RE = {k: re.compile(v) for k, v in ID_PATTERNS.items()}


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


names = {}  # exact client name -> id (first wins)
for cid, nom in q("SELECT id_client, raison_sociale FROM clients_idf_sellsy UNION ALL SELECT Code, Nom FROM clients_lyon_ebp"):
    names.setdefault(nom, cid)
name_re = re.compile("|".join(re.escape(n) for n in sorted(names, key=len, reverse=True)))
idf_email = {e.lower(): c for c, e in q("SELECT id_client, email FROM clients_idf_sellsy WHERE email<>''")}
idf_domain = Counter(e.split("@")[1] for e in idf_email)
slug_domain = Counter(slug(n) for n in names)  # Lyon has no email column: try slug(name) == domain
staff_email = {e.lower() for (e,) in q("SELECT email FROM salaries")}
staff_names = [(p, n) for p, n in q("SELECT prenom, nom FROM salaries")]
full_re = re.compile("|".join(re.escape(f"{p} {n}") for p, n in staff_names))


def report(title, rows, text_of, addr_of=None):
    n = len(rows)
    c = Counter()
    for r in rows:
        text = text_of(r)
        hit = False
        ids = {k for k, rx in ID_RE.items() if rx.search(text)}
        for k in ids:
            c["id:" + k] += 1
        if ids:
            c["any ID in text"] += 1
            hit = True
        if name_re.search(text):
            c["exact client name in text"] += 1
            hit = True
        if full_re.search(text):
            c["employee full name in text"] += 1
        if addr_of:
            ext = [a.lower() for a in addr_of(r) if a and not a.lower().endswith("@brevane-fc.fr")]
            if any(a in idf_email for a in ext):
                c["external address = IDF client email (exact)"] += 1
                hit = True
            elif any(idf_domain.get(a.split("@")[-1]) == 1 for a in ext):
                c["external domain = one IDF client domain"] += 1
                hit = True
            elif any(slug_domain.get(a.split("@")[-1].rsplit(".", 1)[0].replace("-", "")) == 1 for a in ext):
                c["external domain = slug(client name), unique"] += 1
                hit = True
            if not ext:
                c["no external address"] += 1
        if hit:
            c["LINKABLE to a client/record without LLM"] += 1
    print(f"\n== {title}: {n} rows")
    for k, v in sorted(c.items(), key=lambda kv: -kv[1]):
        print(f"  {k:50s} {v:7d} {100*v/n:5.1f}%")


emails = q("SELECT boite, de, a, objet, corps, pieces_jointes FROM courriels")
report("emails (all)", emails, lambda r: f"{r[3]}\n{r[4]}\n{r[5]}", lambda r: (r[1], r[2]))
for b in sorted({e[0] for e in emails}):
    report(f"emails {b}", [e for e in emails if e[0] == b], lambda r: f"{r[3]}\n{r[4]}\n{r[5]}", lambda r: (r[1], r[2]))
teams = q("SELECT canal, texte FROM teams")
report("teams (all)", teams, lambda r: r[1])
for ch in sorted({t[0] for t in teams}):
    report(f"teams {ch}", [t for t in teams if t[0] == ch], lambda r: r[1])
notes = q("SELECT note FROM appels_aircall WHERE note<>''")
report("call notes (non-empty)", notes, lambda r: r[0])
print("\ndistinct call notes:", q("SELECT count(DISTINCT note) FROM appels_aircall WHERE note<>''")[0][0])
print("distinct teams texts:", q("SELECT count(DISTINCT texte) FROM teams")[0][0], "of", len(teams))
for col, t in (("symptome_client", "interventions_idf"), ("compte_rendu", "interventions_idf"), ("Observations", "interventions_lyon"), ("notes_dispatch", "interventions_planifiees")):
    rows = q(f'SELECT "{col}" FROM {t} WHERE "{col}"<>\'\'')
    report(f"{t}.{col}", rows, lambda r: r[0])
