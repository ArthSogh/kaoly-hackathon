#!/usr/bin/env python3
"""Measure foreign-key fill and match rates between the Brevane files.

Usage: python3 kg/scripts/profile_links.py <b.sqlite>   (built by load_sqlite.py)
For each link: rows, rows with a value (fill), values found in the parent (match).
"""
import sqlite3
import sys

db = sqlite3.connect(sys.argv[1])
q = lambda s: db.execute(s).fetchall()

db.executescript("""
CREATE TEMP VIEW clients AS
  SELECT id_client AS id, raison_sociale AS nom, replace(siret,' ','') AS siret, telephone AS tel, email, 'IDF' AS site FROM clients_idf_sellsy
  UNION ALL SELECT Code, Nom, replace(Siret,' ',''), "Tél", NULL, 'LYON' FROM clients_lyon_ebp;
CREATE TEMP VIEW interv AS
  SELECT intervention_id AS id FROM interventions_idf UNION ALL SELECT "N° bon" FROM interventions_lyon;
""")

LINKS = [
    # label, child table, child column, parent select
    ("parc.client_ref -> clients", "parc_equipements", "client_ref", "SELECT id FROM clients"),
    ("parc.contrat_id -> contrats", "parc_equipements", "contrat_id", "SELECT contrat_id FROM contrats_maintenance"),
    ("contrats.client_ref -> clients", "contrats_maintenance", "client_ref", "SELECT id FROM clients"),
    ("interv_idf.client_ref -> clients_idf", "interventions_idf", "client_ref", "SELECT id_client FROM clients_idf_sellsy"),
    ("interv_idf.equipement_id -> parc", "interventions_idf", "equipement_id", "SELECT equipement_id FROM parc_equipements"),
    ("interv_idf.technicien -> salaries", "interventions_idf", "technicien", "SELECT matricule FROM salaries"),
    ("interv_idf.contrat_id -> contrats", "interventions_idf", "contrat_id", "SELECT contrat_id FROM contrats_maintenance"),
    ("interv_idf.intervention_origine -> interv_idf", "interventions_idf", "intervention_origine", "SELECT intervention_id FROM interventions_idf"),
    ("interv_lyon.Code client -> clients_lyon", "interventions_lyon", '"Code client"', "SELECT Code FROM clients_lyon_ebp"),
    ("interv_lyon.Materiel -> parc (exact)", "interventions_lyon", '"Matériel"', "SELECT equipement_id FROM parc_equipements"),
    ("interv_lyon.Tech -> salaries.initiales (any site)", "interventions_lyon", "Tech", "SELECT initiales FROM salaries"),
    ("interv_lyon.Tech -> salaries.initiales (Venissieux)", "interventions_lyon", "Tech", "SELECT initiales FROM salaries WHERE site='Vénissieux'"),
    ("planif.client_ref -> clients", "interventions_planifiees", "client_ref", "SELECT id FROM clients"),
    ("planif.equipement_id -> parc", "interventions_planifiees", "equipement_id", "SELECT equipement_id FROM parc_equipements"),
    ("planif.technicien -> salaries", "interventions_planifiees", "technicien", "SELECT matricule FROM salaries"),
    ("planif.intervention_origine -> interv (both)", "interventions_planifiees", "intervention_origine", "SELECT id FROM interv"),
    ("planif.piece_attendue -> catalogue", "interventions_planifiees", "piece_attendue", "SELECT ref FROM catalogue_pieces"),
    ("pieces.intervention_id -> interv (both)", "pieces_utilisees", "intervention_id", "SELECT id FROM interv"),
    ("pieces.ref_piece -> catalogue", "pieces_utilisees", "ref_piece", "SELECT ref FROM catalogue_pieces"),
    ("fact_idf.client_ref -> clients_idf", "factures_idf_sage", "client_ref", "SELECT id_client FROM clients_idf_sellsy"),
    ("fact_idf.intervention_id -> interv_idf", "factures_idf_sage", "intervention_id", "SELECT intervention_id FROM interventions_idf"),
    ("fact_idf.contrat_id -> contrats", "factures_idf_sage", "contrat_id", "SELECT contrat_id FROM contrats_maintenance"),
    ("fact_lyon.Code client -> clients_lyon", "factures_lyon_ebp", '"Code client"', "SELECT Code FROM clients_lyon_ebp"),
    ("fact_lyon.Ref bon -> interv_lyon", "factures_lyon_ebp", '"Réf. bon"', 'SELECT "N° bon" FROM interventions_lyon'),
    ("devis.client_ref -> clients", "devis", "client_ref", "SELECT id FROM clients"),
    ("devis.redige_par -> salaries", "devis", "redige_par", "SELECT matricule FROM salaries"),
    ("devis.intervention_liee -> interv (both)", "devis", "intervention_liee", "SELECT id FROM interv"),
    ("garanties.intervention_id -> interv (both)", "garanties_constructeur", "intervention_id", "SELECT id FROM interv"),
    ("garanties.equipement_id -> parc", "garanties_constructeur", "equipement_id", "SELECT equipement_id FROM parc_equipements"),
    ("garanties.ref_piece -> catalogue", "garanties_constructeur", "ref_piece", "SELECT ref FROM catalogue_pieces"),
    ("stock_vehicules.technicien -> salaries", "stock_vehicules", "technicien", "SELECT matricule FROM salaries"),
    ("stock_vehicules.ref -> catalogue", "stock_vehicules", "ref", "SELECT ref FROM catalogue_pieces"),
    ("stock_magasins.ref -> catalogue", "stock_magasins", "ref", "SELECT ref FROM catalogue_pieces"),
    ("planning.matricule -> salaries", "planning_techniciens", "matricule", "SELECT matricule FROM salaries"),
    ("appels.client_ref -> clients", "appels_aircall", "client_ref", "SELECT id FROM clients"),
    ("appels.agent -> salaries", "appels_aircall", "agent", "SELECT matricule FROM salaries"),
    ("appels.numero_appelant -> clients.tel", "appels_aircall", "numero_appelant", "SELECT tel FROM clients"),
    ("clients_idf.commercial_id -> salaries", "clients_idf_sellsy", "commercial_id", "SELECT matricule FROM salaries"),
    ("clients_lyon.Representant -> salaries.initiales (Venissieux)", "clients_lyon_ebp", '"Représentant"', "SELECT initiales FROM salaries WHERE site='Vénissieux'"),
    ("salaries.manager -> salaries", "salaries", "manager", "SELECT matricule FROM salaries"),
    ("teams.auteur -> salaries", "teams", "auteur", "SELECT matricule FROM salaries"),
    ("teams.reponse_a -> teams", "teams", "reponse_a", "SELECT id FROM teams"),
]

print(f"{'link':58s} {'rows':>7s} {'filled':>7s} {'fill%':>6s} {'match':>7s} {'match%':>6s}")
for label, t, c, parent in LINKS:
    rows, filled, match = q(
        f"SELECT count(*), sum({c} IS NOT NULL AND trim({c})<>''), "
        f"sum({c} IN ({parent})) FROM {t}"
    )[0]
    filled, match = filled or 0, match or 0
    print(f"{label:58s} {rows:7d} {filled:7d} {100*filled/rows:5.1f}% {match:7d} {100*match/max(filled,1):5.1f}%")
