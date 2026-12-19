"use client";

import { useEffect, useState } from "react";
import clientsJson from "@/demo-data/clients.json";
import { lireBoite, type Intervention } from "@/lib/boite";
import {
  DELAI_REVISITE_JOURS,
  EVENEMENT_AGENDA,
  ajouterJours,
  ajouterRevisite,
  etatIntervention,
  jourLocal,
  lireRevisites,
  modifierRevisite,
  type EtatIntervention,
  type Revisite,
} from "@/lib/agenda";

const SITES = clientsJson as { client_ref: string; raison_sociale: string }[];
const JOURS_AFFICHES = 14;

const STATUT_LIBELLE: Record<string, string> = {
  terminee_facturable: "Terminée",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
  autre: "Autre",
};

// Couleurs par état : fond et texte.
const COULEUR: Record<EtatIntervention | "planifiee" | "realisee" | "annulee", { fond: string; texte: string; libelle: string }> = {
  validee: { fond: "#e3f4ea", texte: "#256b48", libelle: "Validée" },
  a_repasser: { fond: "#fdf3dc", texte: "#8a5a14", libelle: "À repasser" },
  annulee: { fond: "#d6e3ec", texte: "#3a5068", libelle: "Annulée" },
  a_traiter: { fond: "#e1eef8", texte: "#1f5f8f", libelle: "À traiter" },
  planifiee: { fond: "#eaf3f9", texte: "#1f5f8f", libelle: "Revisite planifiée" },
  realisee: { fond: "#e3f4ea", texte: "#256b48", libelle: "Revisite faite" },
};

const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });
};

export default function Agenda() {
  const [debut, setDebut] = useState<string | null>(null); // rendu seulement côté navigateur (date locale)
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [revisites, setRevisites] = useState<Revisite[]>([]);
  const [nouveauSite, setNouveauSite] = useState(SITES[0]?.client_ref ?? "");
  const [nouvelleDate, setNouvelleDate] = useState("");

  useEffect(() => {
    const charger = () => {
      setInterventions(lireBoite());
      setRevisites(lireRevisites());
    };
    const aujourdhui = jourLocal(new Date());
    setDebut(aujourdhui);
    setNouvelleDate(ajouterJours(aujourdhui, DELAI_REVISITE_JOURS));
    charger();
    // Les autres écrans (technicien, gestion) mettent l'agenda à jour sans rechargement.
    window.addEventListener(EVENEMENT_AGENDA, charger);
    window.addEventListener("storage", charger);
    return () => {
      window.removeEventListener(EVENEMENT_AGENDA, charger);
      window.removeEventListener("storage", charger);
    };
  }, []);

  if (debut === null) return null;

  const jours = Array.from({ length: JOURS_AFFICHES }, (_, i) => ajouterJours(debut, i));
  const revisiteDe = (id: string) => revisites.find((r) => r.origine === id && r.etat === "planifiee");
  const aReplanifier = interventions.filter((it) => etatIntervention(it.statut) === "a_repasser" && !revisiteDe(it.id));

  function planifier(it: Intervention) {
    ajouterRevisite({
      id: `rev-${it.id}`,
      client_ref: it.client.client_ref,
      raison_sociale: it.client.raison_sociale,
      jour: ajouterJours(debut!, DELAI_REVISITE_JOURS),
      origine: it.id,
      etat: "planifiee",
    });
  }

  function ajouterNouvelle() {
    const site = SITES.find((s) => s.client_ref === nouveauSite);
    if (!site || !nouvelleDate) return;
    ajouterRevisite({
      id: `rev-manuel-${Date.now()}`,
      client_ref: site.client_ref,
      raison_sociale: site.raison_sociale,
      jour: nouvelleDate,
      origine: null,
      etat: "planifiee",
    });
  }

  // Les éléments d'un jour : interventions (validées, annulées, à repasser) et revisites.
  function elementsDuJour(jour: string) {
    const ints = interventions.filter((it) => jourLocal(new Date(it.date)) === jour);
    const revs = revisites.filter((r) => r.jour === jour);
    return { ints, revs };
  }

  return (
    <main style={{ margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Agenda des interventions</h1>
      <p style={{ color: "#5b7085", fontSize: 14, marginTop: 4 }}>
        Deux semaines à partir d&apos;aujourd&apos;hui. Une revisite est créée à J+{DELAI_REVISITE_JOURS} quand un technicien dit « à revenir », ou au délai qu&apos;il
        dicte. Vous pouvez la déplacer, la marquer faite ou l&apos;annuler.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, marginTop: 8 }}>
        {(["validee", "a_repasser", "annulee", "a_traiter", "planifiee", "realisee"] as const).map((e) => (
          <span key={e} style={{ background: COULEUR[e].fond, color: COULEUR[e].texte, padding: "2px 8px", borderRadius: 10 }}>
            {COULEUR[e].libelle}
          </span>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, marginTop: 14 }}>
        {jours.map((jour) => {
          const { ints, revs } = elementsDuJour(jour);
          const aujourdhui = jour === debut;
          return (
            <div
              key={jour}
              style={{ border: "1px solid #d6e3ec", borderRadius: 14, padding: 6, minHeight: 130, background: aujourdhui ? "#f3f8fb" : "#fff" }}
            >
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{JOUR_COURT(jour)}</div>

              {ints.map((it) => {
                const e = etatIntervention(it.statut);
                return (
                  <div key={it.id} style={{ background: COULEUR[e].fond, color: COULEUR[e].texte, borderRadius: 10, padding: "3px 5px", fontSize: 11, marginBottom: 4 }}>
                    <strong>{COULEUR[e].libelle}</strong> : {it.client.raison_sociale.replace("Pausa Café ", "")}
                    <div>{STATUT_LIBELLE[it.statut] ?? it.statut}</div>
                  </div>
                );
              })}

              {revs.map((r) => {
                const e: "planifiee" | "realisee" | "annulee" = r.etat;
                return (
                  <div
                    key={r.id}
                    style={{ background: COULEUR[e].fond, color: COULEUR[e].texte, borderRadius: 10, padding: "3px 5px", fontSize: 11, marginBottom: 4, border: "1px dashed #7cb4d9" }}
                  >
                    <strong>{COULEUR[e].libelle}</strong>
                    <div>{r.raison_sociale.replace("Pausa Café ", "")}</div>
                    {r.etat === "planifiee" && (
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 3 }}>
                        <button type="button" onClick={() => modifierRevisite(r.id, { etat: "realisee" })} style={{ fontSize: 10, padding: "1px 4px" }}>
                          Faite
                        </button>
                        <button type="button" onClick={() => modifierRevisite(r.id, { etat: "annulee" })} style={{ fontSize: 10, padding: "1px 4px" }}>
                          Annuler
                        </button>
                        <input
                          type="date"
                          value={r.jour}
                          onChange={(ev) => ev.target.value && modifierRevisite(r.id, { jour: ev.target.value })}
                          style={{ fontSize: 10, width: "100%", marginTop: 2 }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <section style={{ marginTop: 20, borderTop: "1px solid #d6e3ec", paddingTop: 14, display: "flex", gap: 24, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px" }}>
          <h2 style={{ fontSize: 16, fontWeight: 500, marginTop: 0 }}>À replanifier</h2>
          {aReplanifier.length === 0 ? (
            <p style={{ color: "#5b7085", fontSize: 13 }}>Aucune intervention à repasser sans revisite.</p>
          ) : (
            <ul style={{ fontSize: 13, paddingLeft: 18 }}>
              {aReplanifier.map((it) => (
                <li key={it.id} style={{ marginBottom: 6 }}>
                  {it.client.raison_sociale} ({STATUT_LIBELLE[it.statut]})
                  <button type="button" onClick={() => planifier(it)} style={{ marginLeft: 8, fontSize: 12, padding: "2px 8px" }}>
                    Planifier à J+{DELAI_REVISITE_JOURS}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div style={{ flex: "1 1 320px" }}>
          <h2 style={{ fontSize: 16, fontWeight: 500, marginTop: 0 }}>Nouvelle revisite</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
            <select value={nouveauSite} onChange={(e) => setNouveauSite(e.target.value)} style={{ padding: 6, flex: "1 1 200px" }}>
              {SITES.map((s) => (
                <option key={s.client_ref} value={s.client_ref}>
                  {s.raison_sociale}
                </option>
              ))}
            </select>
            <input type="date" value={nouvelleDate} onChange={(e) => setNouvelleDate(e.target.value)} style={{ padding: 6 }} />
            <button type="button" onClick={ajouterNouvelle} style={{ padding: "6px 12px" }}>
              Ajouter
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
