#!/usr/bin/env python3
"""Build the Brevane company knowledge graph as one SQLite file.

Deterministic: joins on IDs, rules for the Lyon quirks, regex for free text. No LLM.
Standard library only.

Usage: python3 kg/build_graph.py [data_dir] [out.sqlite]
Defaults: _kaoly/data  ->  kg/graph/graph.sqlite

Tables
  nodes(id, type, label, site, date, props)   one row per entity; props is JSON
  edges(src, rel, dst, conf, note)            conf < 1 means the link is uncertain
  planning(date, employee, status, on_call)   technician roster (not graph nodes)
  calls(date, client, queue, reason, note, agent, answered, wait_s)
  search (FTS5)                               full-text index on labels and message text
"""
import csv
import json
import re
import sqlite3
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

DATA = Path(sys.argv[1] if len(sys.argv) > 1 else "_kaoly/data")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "kg/graph/graph.sqlite")
LYON_FILES = {"clients_lyon_ebp", "factures_lyon_ebp", "interventions_lyon"}
PARIS, LYON = "Paris", "Lyon"

nodes = {}  # id -> (type, label, site, date, props)
edges = []  # (src, rel, dst, conf, note)
stats = Counter()


# ---------- helpers ----------
def load(rel):
    name = Path(rel).stem
    with open(DATA / rel, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f, delimiter=";" if name in LYON_FILES else ","))


def fr_num(s):
    s = (s or "").replace(" ", "").replace(" ", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def fr_date(s):
    """'02/12/24', '02/12/2024', '01/12/2024 08:43' -> ISO."""
    m = re.match(r"^(\d{2})/(\d{2})/(\d{2}|\d{4})(?: (\d{2}:\d{2}))?$", (s or "").strip())
    if not m:
        return None
    d, mo, y, hm = m.groups()
    y = "20" + y if len(y) == 2 else y
    return f"{y}-{mo}-{d}" + (f" {hm}" if hm else "")


def minutes(s):
    s = (s or "").strip().lower()
    m = re.match(r"^(\d+)h(\d{0,2})$", s)
    if m:
        return int(m.group(1)) * 60 + int(m.group(2) or 0)
    return int(s) if s.isdigit() else None


def norm(s):
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()


def slug(s):
    return re.sub(r"[^a-z0-9]", "", norm(s))


def clean(d):
    return {k: v for k, v in d.items() if v not in (None, "", [])}


def node(id_, type_, label, site=None, date=None, **props):
    if not id_:
        return
    if id_ in nodes:
        stats[f"duplicate id ignored ({type_})"] += 1
        return
    nodes[id_] = (type_, label, site, date, clean(props))


def edge(src, rel, dst, conf=1.0, note=None):
    if src and dst:
        edges.append((src, rel, dst, conf, note))


def site_of(ref):
    return LYON if (ref or "").startswith(("411LY", "LY", "CT-LY", "DLY")) else PARIS


def branch(agence):
    return LYON if agence == "Vénissieux" else PARIS


# ---------- employees ----------
salaries = load("rh/salaries.csv")
by_initials = defaultdict(list)
staff_email = {}
for r in salaries:
    site = branch(r["site"])
    node(r["matricule"], "employee", f'{r["prenom"]} {r["nom"]}', site, None,
         first_name=r["prenom"], last_name=r["nom"], initials=r["initiales"], job=r["poste"],
         department=r["service"], hired=r["date_entree"], left=r["date_sortie"], level=r["niveau_technique"])
    edge(r["matricule"], "reports_to", r["manager"])
    by_initials[(site, r["initiales"])].append(r)
    staff_email[r["email"].lower()] = r["matricule"]

planning = load("rh/planning_techniciens.csv")
working = {(r["date"], r["matricule"]) for r in planning if r["statut"] == "travail"}

# ---------- parts and stock ----------
warehouse = {r["ref"]: r for r in load("stock/stock_magasins.csv")}
for r in load("stock/catalogue_pieces.csv"):
    w = warehouse.get(r["ref"], {})
    node(r["ref"], "part", r["libelle"].strip() or r["ref"], None, None, family=r["famille"], brand=r["marque"],
         buy_price=num(r["prix_achat_ht"]), sell_price=num(r["prix_vente_ht"]),
         stock_paris=num(w.get("stock_gennevilliers")), stock_lyon=num(w.get("stock_venissieux")),
         reorder_level=num(w.get("seuil_reappro")))
for r in load("stock/stock_vehicules.csv"):
    edge(r["technicien"], "carries", r["ref"], 1.0, f'{r["quantite"]}/{r["quantite_cible_kit"]}')

# ---------- clients ----------
clients_idf = load("crm/clients_idf_sellsy.csv")
clients_lyon = load("crm/clients_lyon_ebp.csv")
by_siret = defaultdict(list)
name_to_ids = defaultdict(list)
email_to_client, domain_to_clients, slug_to_clients = {}, defaultdict(set), defaultdict(set)
for r in clients_idf:
    cid = r["id_client"]
    node(cid, "client", r["raison_sociale"], PARIS, None, group=r["enseigne_groupe"], segment=r["segment"],
         address=r["adresse"], postcode=r["code_postal"], city=r["ville"], siret=r["siret"].replace(" ", ""),
         contact=r["contact_principal"], phone=r["telephone"], email=r["email"], created=r["date_creation"], status=r["statut"])
    edge(cid, "sales_rep", r["commercial_id"])
    if r["email"]:
        email_to_client[r["email"].lower()] = cid
        domain_to_clients[r["email"].lower().split("@")[1]].add(cid)
for r in clients_lyon:
    cid = r["Code"]
    node(cid, "client", r["Nom"], LYON, None, segment=r["Catégorie"].capitalize(), address=r["Adresse 1"], postcode=r["CP"],
         city=r["Ville"], siret=r["Siret"].replace(" ", ""), phone=r["Tél"], created=fr_date(r["Date création"]),
         credit_limit=fr_num(r["Encours autorisé"]), status="actif" if r["Actif"] == "Oui" else "inactif")
    reps = [s for s in by_initials[(LYON, r["Représentant"])] if s["service"] == "Commerce"] or by_initials[(LYON, r["Représentant"])]
    for s in reps:
        edge(cid, "sales_rep", s["matricule"], 1.0 if len(reps) == 1 else 0.5, None if len(reps) == 1 else "initiales ambiguës")
for cid, (t, label, *_rest) in list(nodes.items()):
    if t == "client":
        name_to_ids[label].append(cid)
        slug_to_clients[slug(label)].add(cid)
        if nodes[cid][4].get("siret"):
            by_siret[nodes[cid][4]["siret"]].append(cid)
for ids in by_siret.values():
    for a in ids:
        for b in ids:
            if a < b:
                edge(a, "same_as", b, 1.0, "même SIRET")
                stats["same_as pairs"] += 1

# ---------- contracts and equipment ----------
for r in load("contrats/contrats_maintenance.csv"):
    node(r["contrat_id"], "contract", f'Contrat {r["formule"]}', site_of(r["client_ref"]), r["date_debut"], plan=r["formule"],
         renewal=r["reconduction"], yearly_price=num(r["prix_annuel_ht"]), machines=num(r["nb_equipements"]),
         end=r["date_fin"], status=r["statut"], last_renewal=r["dernier_renouvellement"])
    edge(r["contrat_id"], "of_client", r["client_ref"])
parc_by_client = defaultdict(list)
for r in load("parc/parc_equipements.csv"):
    site = branch(r["agence"])
    installed = fr_date(r["date_mise_en_service"]) or r["date_mise_en_service"]
    node(r["equipement_id"], "equipment", f'{r["type"]} — {r["localisation"]}', site, None, kind=r["type"], brand=r["marque"],
         model=r["modele"], serial=r["numero_serie"], installed=installed, sold_by_us=r["vendu_par_brevane"],
         refrigerant=r["fluide"], charge_kg=fr_num(r["charge_kg"]), room=r["localisation"],
         last_leak_check=fr_date(r["dernier_controle_etancheite"]) or r["dernier_controle_etancheite"])
    edge(r["equipement_id"], "of_client", r["client_ref"])
    edge(r["equipement_id"], "covered_by", r["contrat_id"])
    parc_by_client[r["client_ref"]].append((r["equipement_id"], r["type"], norm(r["localisation"])))

# ---------- visits ----------
VISIT_LABEL = {"depannage": "Dépannage", "revisite": "Retour", "preventive": "Entretien préventif",
               "controle_etancheite": "Contrôle d'étanchéité", "installation": "Installation", "visite_devis": "Visite avant devis"}
for r in load("interventions/interventions_idf.csv"):
    vid = r["intervention_id"]
    node(vid, "visit", VISIT_LABEL.get(r["type"], r["type"]), PARIS, r["debut_intervention"] or r["date_demande"],
         kind=r["type"], requested=r["date_demande"], channel=r["canal"], priority=r["priorite"], symptom=r["symptome_client"],
         travel_min=num(r["trajet_min"]), onsite_min=num(r["duree_sur_site_min"]), status=r["statut"], outcome=r["resultat"],
         fault_code=r["code_panne"], report=r["compte_rendu"], report_medium=r["rapport"])
    edge(vid, "for_client", r["client_ref"])
    edge(vid, "on_equipment", r["equipement_id"])
    edge(vid, "done_by", r["technicien"])
    edge(vid, "under_contract", r["contrat_id"])
    edge(vid, "return_of", r["intervention_origine"])

LY_TYPE = {"DEP": "depannage", "RETOUR": "revisite", "PREV": "preventive", "CTRL FLUIDE": "controle_etancheite",
           "INSTAL": "installation", "VISITE": "visite_devis"}
ROOMS = sorted({loc for v in parc_by_client.values() for _, _, loc in v}, key=len, reverse=True)
TYPE_KEYWORDS = [  # spoken French -> catalogue type; first match wins
    ("glac", "Machine à glaçons"), ("negative", "Chambre froide négative"), ("cf neg", "Chambre froide négative"),
    ("congel", "Chambre froide négative"), ("cf pos", "Chambre froide positive"), ("chambre", "Chambre froide positive"),
    ("vitrine", "Vitrine réfrigérée"), ("saladette", "Saladette / table réfrigérée"), ("tour refrigere", "Saladette / table réfrigérée"),
    ("table", "Saladette / table réfrigérée"), ("lave", "Lave-vaisselle à capot"), ("plonge", "Lave-vaisselle à capot"),
    ("four mixte", "Four mixte"), ("fourneau", "Fourneau / plaque"), ("plaque", "Fourneau / plaque"), ("piano", "Fourneau / plaque"),
    ("feux", "Fourneau / plaque"), ("four", "Four mixte"), ("hotte", "Hotte d'extraction"), ("extraction", "Hotte d'extraction"),
    ("cellule", "Cellule de refroidissement"), ("groupe", "Groupe de condensation"), ("condens", "Groupe de condensation"),
    ("armoire", "Armoire réfrigérée"), ("frigo", "Armoire réfrigérée"),
]


def lyon_machine(client, text):
    """Free-text machine ('la machine à glaçons salle') -> the client's machine, if exactly one fits."""
    t = norm(text)
    room = next((r for r in ROOMS if t.endswith(r)), None)
    head = t[: len(t) - len(room)] if room else t
    kind = next((k for kw, k in TYPE_KEYWORDS if kw in head), None)
    fits = [e for e, typ, loc in parc_by_client.get(client, []) if typ == kind and (room is None or loc == room)]
    return fits[0] if len(fits) == 1 else None


def lyon_technician(initials, day):
    """3-letter initials -> [(matricule, conf, note)]. Keeps every candidate when unsure."""
    cands = [s for s in by_initials[(LYON, initials)] if s["service"] == "Technique"] or by_initials[(LYON, initials)]
    if len(cands) == 1:
        return [(cands[0]["matricule"], 1.0, None)]
    at_work = [s for s in cands if (day, s["matricule"]) in working]
    if len(at_work) == 1:
        return [(at_work[0]["matricule"], 0.8, "initiales partagées ; seul présent ce jour-là")]
    return [(s["matricule"], 0.5, f"initiales {initials} partagées par {len(cands)} techniciens") for s in cands]


for r in load("interventions/interventions_lyon.csv"):
    vid, client, mat = r["N° bon"], r["Code client"], r["Matériel"].strip()
    day = fr_date(r["Date interv"])
    kind = LY_TYPE.get(r["Type"], r["Type"].lower())
    node(vid, "visit", VISIT_LABEL.get(kind, kind), LYON, day or fr_date(r["Date demande"]), kind=kind,
         requested=fr_date(r["Date demande"]), channel=r["Canal"].lower(), priority=r["Prio"], symptom=r["Panne signalée"],
         onsite_min=minutes(r["Durée"]), status=norm(r["Etat"]).replace(" ", "_"), outcome=r["Résultat"].replace(" ", "_"),
         report=r["Observations"], report_medium="papier", keyed_on=fr_date(r["Saisi le"]),
         equipment_text=None if mat.startswith("EQ-") else mat)
    edge(vid, "for_client", client)
    if mat.startswith("EQ-"):
        edge(vid, "on_equipment", mat)
        stats["lyon machine: id"] += 1
    elif mat:
        eq = lyon_machine(client, mat)
        edge(vid, "on_equipment", eq, 0.8, f'déduit de « {mat} »')
        stats["lyon machine: resolved from text" if eq else "lyon machine: unresolved text"] += 1
    for m, conf, note in lyon_technician(r["Tech"], day):
        edge(vid, "done_by", m, conf, note)
        stats[f"lyon technician edge conf {conf}"] += 1

for r in load("interventions/interventions_planifiees.csv"):
    pid = r["planif_id"]
    node(pid, "planned_visit", VISIT_LABEL.get(r["type"], r["type"]) + " (prévu)", branch(r["agence"]), r["date_prevue"],
         kind=r["type"], slot=r["creneau_prevu"], priority=r["priorite"], status=r["statut"], dispatch_note=r["notes_dispatch"])
    edge(pid, "for_client", r["client_ref"])
    edge(pid, "on_equipment", r["equipement_id"])
    edge(pid, "assigned_to", r["technicien"])
    edge(pid, "waits_for", r["piece_attendue"])
    edge(pid, "return_of", r["intervention_origine"])

for r in load("interventions/pieces_utilisees.csv"):
    edge(r["intervention_id"], "used_part", r["ref_piece"], 1.0, f'{r["quantite"]} × {r["origine"]}')

# ---------- invoices, quotes, warranty claims ----------
invoice_client = {}
for r in load("finance/factures_idf_sage.csv"):
    node(r["numero"], "invoice", f'Facture {r["numero"]}', PARIS, r["date_facture"], kind=r["nature"],
         amount_ht=num(r["montant_ht"]), amount_ttc=num(r["montant_ttc"]), due=r["date_echeance"], paid_on=r["date_reglement"],
         paid="oui" if r["date_reglement"] else "non", reminders=num(r["nb_relances"]), client_label=r["client_libelle"])
    edge(r["numero"], "billed_to", r["client_ref"])
    edge(r["numero"], "for_visit", r["intervention_id"])
    edge(r["numero"], "for_contract", r["contrat_id"])
    invoice_client[r["numero"]] = r["client_ref"]
for r in load("finance/factures_lyon_ebp.csv"):
    n = r["N° pièce"]
    node(n, "invoice", f"Facture {n}", LYON, fr_date(r["Date"]), kind=r["Nature"].lower(), amount_ht=fr_num(r["Total HT"]),
         amount_ttc=fr_num(r["Total TTC"]), due=fr_date(r["Echéance"]), paid_on=fr_date(r["Réglée le"]),
         paid="oui" if r["Réglée le"] else "non", reminders=num(r["Relances"]) or 0)
    edge(n, "billed_to", r["Code client"])
    edge(n, "for_visit", r["Réf. bon"])
    invoice_client[n] = r["Code client"]
quote_client, contract_client = {}, {}
for r in load("commerce/devis.csv"):
    node(r["devis_id"], "quote", f'Devis — {r["objet"]}', branch(r["agence"]), r["date_demande"], subject=r["objet"],
         sent=r["date_envoi"], origin=r["origine"], amount_ht=num(r["montant_ht"]), status=r["statut"], answered=r["date_reponse"])
    edge(r["devis_id"], "for_client", r["client_ref"])
    edge(r["devis_id"], "written_by", r["redige_par"])
    edge(r["devis_id"], "after_visit", r["intervention_liee"])
    quote_client[r["devis_id"]] = r["client_ref"]
for src, rel, dst, *_ in edges:
    if rel == "of_client" and src.startswith("CT-"):
        contract_client[src] = dst
for r in load("stock/garanties_constructeur.csv"):
    node(r["demande_id"], "warranty_claim", f'Garantie {r["fabricant"]}', None, r["date_demande"], maker=r["fabricant"],
         claimed_ht=num(r["montant_reclame_ht"]), status=r["statut"], credit_ht=num(r["avoir_ht"]))
    edge(r["demande_id"], "for_visit", r["intervention_id"])
    edge(r["demande_id"], "on_equipment", r["equipement_id"])
    edge(r["demande_id"], "for_part", r["ref_piece"])
    edge(r["demande_id"], "filed_by", r["saisi_par"])

# ---------- messages ----------
ID_RE = re.compile(r"\b(FA\d{4}-\d+|LY-F\d{4}-\d+|CT-(?:IDF|LY)-\d+|DV\d{2}-\d+|DLY-\d+|INT-IDF-\d{4}-\d+|LY\d{2}-\d{3,5}"
                   r"|PLAN-\d{4}-\d+|EQ-\d{6}|CLI-\d{5}|411LY\d{4}|[A-Z]{4,6}-[A-Z]{3}-\d{3})\b")
NAME_RE = re.compile("|".join(re.escape(n) for n in sorted(name_to_ids, key=len, reverse=True)))
TEMPLATE_BOXES = ("compta@", "contrats@")  # body is a fixed template: keep the subject only


def link_mentions(mid, text):
    owners = set()
    for ref in set(ID_RE.findall(text)):
        if ref in nodes:
            edge(mid, "mentions", ref)
            owners.add(invoice_client.get(ref) or quote_client.get(ref) or contract_client.get(ref))
    return owners - {None}


def link_names(mid, text):
    found = False
    for name in set(NAME_RE.findall(text)):
        ids = name_to_ids[name]
        for cid in ids:
            edge(mid, "about_client", cid, 1.0 if len(ids) == 1 else 0.5, None if len(ids) == 1 else "nom partagé par plusieurs comptes")
        found = True
    return found


with open(DATA / "messagerie/courriels.jsonl", encoding="utf-8") as f:
    for line in f:
        m = json.loads(line)
        box = m["boite"].split("@")[0]
        body = "" if m["boite"].startswith(TEMPLATE_BOXES) else m["corps"].strip()
        node(m["id"], "email", m["objet"] or "(sans objet)", LYON if box == "sav-lyon" else None, m["date"].replace("T", " ")[:16],
             mailbox=box, sender=m["de"], to=m["a"], body=body[:600], attachments=len(m["pieces_jointes"]),
             thread=m["thread"] if m["thread"] != m["id"] else None)
        text = f'{m["objet"]}\n{m["corps"]}'
        clients = set()
        for addr in (m["de"].lower(), m["a"].lower()):
            if addr in staff_email:
                edge(m["id"], "sent_by" if addr == m["de"].lower() else "sent_to", staff_email[addr])
            elif not addr.endswith("@brevane-fc.fr"):
                dom = addr.split("@")[-1]
                if addr in email_to_client:
                    clients.add((email_to_client[addr], 1.0, None))
                elif len(domain_to_clients.get(dom, ())) == 1:
                    clients.add((next(iter(domain_to_clients[dom])), 0.9, "même domaine e-mail"))
                elif len(slug_to_clients.get(dom.rsplit(".", 1)[0].replace("-", ""), ())) == 1:
                    clients.add((next(iter(slug_to_clients[dom.rsplit(".", 1)[0].replace("-", "")])), 0.9, "domaine e-mail = nom du client"))
        owners = link_mentions(m["id"], text)
        for cid, conf, note in clients:
            edge(m["id"], "about_client", cid, conf, note)
        for cid in owners - {c for c, _, _ in clients}:
            edge(m["id"], "about_client", cid, 1.0, "via la pièce citée")
        named = False if clients or owners else link_names(m["id"], text)
        stats["email linked to a client" if clients or owners or named else "email without client"] += 1

with open(DATA / "messagerie/teams.jsonl", encoding="utf-8") as f:
    for line in f:
        m = json.loads(line)
        node(m["id"], "teams_message", m["texte"][:80], LYON if "lyon" in m["canal"] else None, m["date"].replace("T", " ")[:16],
             channel=m["canal"], text=m["texte"])
        edge(m["id"], "written_by", m["auteur"])
        edge(m["id"], "reply_to", m["reponse_a"])
        link_mentions(m["id"], m["texte"])
        link_names(m["id"], m["texte"])

# ---------- write ----------
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.unlink(missing_ok=True)
db = sqlite3.connect(OUT)
db.executescript("""
CREATE TABLE nodes(id TEXT PRIMARY KEY, type TEXT NOT NULL, label TEXT, site TEXT, date TEXT, props TEXT) WITHOUT ROWID;
CREATE TABLE edges(src TEXT NOT NULL, rel TEXT NOT NULL, dst TEXT NOT NULL, conf REAL NOT NULL, note TEXT);
CREATE TABLE planning(date TEXT, employee TEXT, status TEXT, on_call INTEGER);
CREATE TABLE calls(date TEXT, client TEXT, queue TEXT, reason TEXT, note TEXT, agent TEXT, answered INTEGER, wait_s INTEGER);
CREATE VIRTUAL TABLE search USING fts5(id UNINDEXED, type UNINDEXED, text, tokenize='unicode61 remove_diacritics 2');
""")
db.executemany("INSERT INTO nodes VALUES (?,?,?,?,?,?)",
               [(i, t, label, site, date, json.dumps(p, ensure_ascii=False, separators=(",", ":"))) for i, (t, label, site, date, p) in nodes.items()])
kept = [e for e in edges if e[0] in nodes and e[2] in nodes]
stats["edges dropped (unknown endpoint)"] = len(edges) - len(kept)
db.executemany("INSERT INTO edges VALUES (?,?,?,?,?)", kept)
db.executemany("INSERT INTO planning VALUES (?,?,?,?)", [(r["date"], r["matricule"], r["statut"], 1 if r["astreinte"] == "oui" else 0) for r in planning])
calls = [(r["date_heure"][:16], r["client_ref"], r["file"], r["motif"], r["note"], r["agent"], 1 if r["decroche"] == "oui" else 0, int(r["attente_s"] or 0))
         for r in load("telephonie/appels_aircall.csv") if r["client_ref"]]
db.executemany("INSERT INTO calls VALUES (?,?,?,?,?,?,?,?)", calls)

SEARCH_TEXT = {  # what a person would type to find each kind of node
    "client": lambda i, l, p: f'{l} {p.get("group", "")} {p.get("city", "")} {p.get("contact", "")} {p.get("address", "")}',
    "employee": lambda i, l, p: f'{l} {p.get("initials", "")} {p.get("job", "")}',
    "part": lambda i, l, p: l,
    "email": lambda i, l, p: f'{l} {p.get("body", "")}',
    "teams_message": lambda i, l, p: p.get("text", ""),
}
db.executemany("INSERT INTO search VALUES (?,?,?)",
               [(i, t, f"{i} {SEARCH_TEXT[t](i, label, p)}") for i, (t, label, _s, _d, p) in nodes.items() if t in SEARCH_TEXT])
db.executescript("""
CREATE INDEX edges_src ON edges(src, rel);
CREATE INDEX edges_dst ON edges(dst, rel);
CREATE INDEX nodes_type_date ON nodes(type, date);
CREATE INDEX planning_emp ON planning(employee, date);
CREATE INDEX calls_client ON calls(client, date);
""")
db.commit()
db.execute("VACUUM")
db.close()

print(f"nodes: {len(nodes)}   edges: {len(kept)}   calls: {len(calls)}   file: {OUT.stat().st_size/1e6:.1f} MB")
for t, n in Counter(v[0] for v in nodes.values()).most_common():
    print(f"  node {t:16s} {n:7d}")
for r, n in Counter(e[1] for e in kept).most_common():
    print(f"  edge {r:16s} {n:7d}")
for k, v in sorted(stats.items()):
    print(f"  {k}: {v}")
