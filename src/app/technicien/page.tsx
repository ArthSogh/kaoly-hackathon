"use client";

// Planning d'un technicien (prototype, lecture seule). Techniciens fictifs. Tout est stocké dans le navigateur.
// L'ajout et la modification des interventions se font sur la page support (/support).
import { useEffect, useState } from "react";
import techniciensJson from "@/demo-data/techniciens.json";
import { DELAI_REVISITE_JOURS, EVENEMENT_AGENDA, ajouterJours, ajouterRevisite, etatIntervention, jourLocal, lireRevisites, modifierRevisite, type Revisite } from "@/lib/agenda";
import { lireBoite, type Intervention } from "@/lib/boite";
import { LIBELLE_SCENARIO, interventionsDuTechnicien, jourDe, joursAffiches, planningDe, type Technicien } from "@/lib/planning-technicien";

const TECHNICIENS = techniciensJson as Technicien[];
const HEURE_DEBUT = 7; // première ligne : 07:00
const HEURE_FIN = 19; // dernière ligne : 19:00
const PAS = 44; // hauteur d'une heure, en pixels
const HEURES = Array.from({ length: HEURE_FIN - HEURE_DEBUT }, (_, i) => HEURE_DEBUT + i);
const HAUTEUR = HEURES.length * PAS;

const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "numeric" });
};

// Minutes entre deux heures "HH:MM" (fin effective).
function minutesEntre(debut: string, fin: string): number {
  const [h1, m1] = debut.split(":").map(Number);
  const [h2, m2] = fin.split(":").map(Number);
  return h2 * 60 + m2 - (h1 * 60 + m1);
}

// Position verticale en pixels à partir de l'heure de début, bornée à la grille.
function minutesDepuisDebut(creneau: string): number {
  const [h, m] = creneau.split(":").map(Number);
  return Math.min(Math.max((h - HEURE_DEBUT) * 60 + m, 0), (HEURE_FIN - HEURE_DEBUT) * 60);
}

export default function Planning() {
  const [reference, setReference] = useState<string | null>(null); // lundi de la semaine affichée
  const [technicienId, setTechnicienId] = useState(""); // "" = aucun technicien choisi : calendrier vide
  const [items, setItems] = useState<Intervention[]>([]);
  const [revisites, setRevisites] = useState<Revisite[]>([]);

  useEffect(() => {
    const charger = () => {
      setItems(lireBoite());
      setRevisites(lireRevisites());
    };
    setReference(jourLocal(new Date()));
    charger();
    window.addEventListener(EVENEMENT_AGENDA, charger);
    window.addEventListener("storage", charger);
    return () => {
      window.removeEventListener(EVENEMENT_AGENDA, charger);
      window.removeEventListener("storage", charger);
    };
  }, []);

  if (reference === null) return null;

  const jours = joursAffiches("semaine", reference);
  const liste = technicienId ? interventionsDuTechnicien(items, technicienId, jours) : [];
  const sansHeure = (jour: string) => liste.filter((it) => jourDe(it) === jour && !planningDe(it).creneau);
  const avecHeure = (jour: string) => liste.filter((it) => jourDe(it) === jour && planningDe(it).creneau);
  const nomTech = TECHNICIENS.find((t) => t.id === technicienId)?.nom;
  const planifiees = revisites.filter((r) => r.etat === "planifiee").sort((a, b) => a.jour.localeCompare(b.jour));
  const aReplanifier = items.filter((it) => etatIntervention(it.statut) === "a_repasser" && !revisites.some((r) => r.origine === it.id && r.etat === "planifiee"));
  const aujourdhuiLocal = jourLocal(new Date());
  function majRevisite(id: string, patch: Partial<Pick<Revisite, "jour" | "etat">>) {
    modifierRevisite(id, patch);
  }
  function planifier(it: Intervention) {
    ajouterRevisite({
      id: `rev-${it.id}`,
      client_ref: it.client.client_ref,
      raison_sociale: it.client.raison_sociale,
      jour: ajouterJours(aujourdhuiLocal, DELAI_REVISITE_JOURS),
      origine: it.id,
      etat: "planifiee",
    });
  }

  function carte(it: Intervention) {
    const p = planningDe(it);
    const debut = minutesDepuisDebut(p.creneau ?? "00:00");
    const duree = p.duree_prevue_minutes ?? 60;
    // Fin effective (CR du technicien) : la carte prend la vraie durée.
    const finEff = p.fin_effective ?? null;
    const dureeAffichee = finEff && p.creneau ? Math.max(minutesEntre(p.creneau, finEff), 15) : duree;
    const fond = p.annulee ? "#e5e8ed" : p.validee ? "#e3f4ea" : "#eff5ff";
    const bord = p.annulee ? "#9ca3af" : p.validee ? "#2f855a" : "#146aff";
    return (
      <div
        key={it.id}
        title={`${p.creneau ?? ""} ${it.client.raison_sociale} | ${LIBELLE_SCENARIO[it.statut]}`}
        style={{
          position: "absolute",
          top: (debut / 60) * PAS,
          height: Math.max((dureeAffichee / 60) * PAS - 3, 22),
          left: 3,
          right: 3,
          background: fond,
          borderLeft: `3px solid ${bord}`,
          borderRadius: 8,
          padding: "3px 5px",
          overflow: "hidden",
          fontSize: 11,
          lineHeight: 1.3,
          color: "#1e2939",
          textDecoration: p.annulee ? "line-through" : "none",
        }}
      >
        <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {p.creneau ?? ""} {it.client.raison_sociale}
        </div>
        <div style={{ color: "#4d5761", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {finEff ? `Fin effective ${finEff}` : p.duree_prevue_minutes ? `${p.duree_prevue_minutes} min` : ""}
        </div>
      </div>
    );
  }

  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 4 }}>Planning des techniciens</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>
        Données fictives. Choisissez un technicien pour voir son calendrier. Pour ajouter une intervention, passez par le{" "}
        <a href="/support">support</a>.
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
        {TECHNICIENS.map((t) => {
          const actif = t.id === technicienId;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={actif}
              onClick={() => setTechnicienId(t.id)}
              style={{
                padding: "6px 12px",
                borderRadius: 999,
                cursor: "pointer",
                border: `1px solid ${actif ? "#146aff" : "#e5e8ed"}`,
                background: actif ? "#146aff" : "#ffffff",
                color: actif ? "#ffffff" : "#1e2939",
                fontWeight: actif ? 600 : 400,
              }}
            >
              {t.nom}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
        <button type="button" onClick={() => setReference(ajouterJours(reference, -7))} style={{ padding: "4px 10px", cursor: "pointer" }}>
          Semaine précédente
        </button>
        <button type="button" onClick={() => setReference(jourLocal(new Date()))} style={{ padding: "4px 10px", cursor: "pointer" }}>
          Aujourd&apos;hui
        </button>
        <button type="button" onClick={() => setReference(ajouterJours(reference, 7))} style={{ padding: "4px 10px", cursor: "pointer" }}>
          Semaine suivante
        </button>
        <strong style={{ marginLeft: 8 }}>
          {JOUR_COURT(jours[0])} au {JOUR_COURT(jours[6])}
        </strong>
        {nomTech && <span style={{ color: "#6b7280" }}>Calendrier de {nomTech}</span>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "44px repeat(7, minmax(0, 1fr))", border: "1px solid #e5e8ed", borderRadius: 10, background: "#ffffff", overflow: "hidden" }}>
        <div />
        {jours.map((jour) => (
          <div key={jour} style={{ padding: "6px 4px", fontWeight: 600, fontSize: 12, textAlign: "center", borderBottom: "1px solid #e5e8ed", borderLeft: "1px solid #e5e8ed", background: jour === jourLocal(new Date()) ? "#eff5ff" : "transparent" }}>
            {JOUR_COURT(jour)}
          </div>
        ))}

        <div style={{ fontSize: 10, color: "#6b7280", padding: "4px 2px", textAlign: "right" }}>Sans heure</div>
        {jours.map((jour) => (
          <div key={`sh-${jour}`} style={{ borderLeft: "1px solid #e5e8ed", borderBottom: "1px solid #e5e8ed", padding: 3, minHeight: 26 }}>
            {sansHeure(jour).map((it) => (
              <div key={it.id} style={{ fontSize: 11, background: "#eff5ff", borderRadius: 6, padding: "2px 4px", marginBottom: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {it.client.raison_sociale}
              </div>
            ))}
          </div>
        ))}

        <div style={{ position: "relative", height: HAUTEUR }}>
          {HEURES.map((h) => (
            <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS - 6, right: 6, fontSize: 11, color: "#6b7280" }}>
              {String(h).padStart(2, "0")}:00
            </div>
          ))}
        </div>
        {jours.map((jour) => (
          <div key={`col-${jour}`} style={{ position: "relative", height: HAUTEUR, borderLeft: "1px solid #e5e8ed" }}>
            {HEURES.map((h) => (
              <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS, left: 0, right: 0, borderTop: "1px solid #f0f2f5" }} />
            ))}
            {avecHeure(jour).map((it) => carte(it))}
          </div>
        ))}
      </div>

      <section style={{ marginTop: 20, display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 320px", border: "1px solid #e5e8ed", borderRadius: 14, background: "#ffffff", padding: 14 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Revisites planifiées ({planifiees.length})</h2>
          {planifiees.length === 0 && <p style={{ color: "#6b7280", fontSize: 13 }}>Aucune revisite planifiée.</p>}
          {planifiees.map((r) => (
            <div key={r.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", padding: "6px 0", borderBottom: "1px solid #f0f2f5", fontSize: 13 }}>
              <input type="date" value={r.jour} onChange={(e) => e.target.value && majRevisite(r.id, { jour: e.target.value })} style={{ padding: 4, borderRadius: 8, border: "1px solid #e5e8ed" }} />
              <span style={{ flex: "1 1 160px" }}>{r.raison_sociale}</span>
              <button type="button" onClick={() => majRevisite(r.id, { etat: "realisee" })} style={{ padding: "2px 8px", fontSize: 12, borderRadius: 999, cursor: "pointer" }}>
                Faite
              </button>
              <button type="button" onClick={() => majRevisite(r.id, { etat: "annulee" })} style={{ padding: "2px 8px", fontSize: 12, borderRadius: 999, cursor: "pointer" }}>
                Annuler
              </button>
            </div>
          ))}
        </div>
        <div style={{ flex: "1 1 320px", border: "1px solid #e5e8ed", borderRadius: 14, background: "#ffffff", padding: 14 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Interventions à repasser ({aReplanifier.length})</h2>
          {aReplanifier.length === 0 && <p style={{ color: "#6b7280", fontSize: 13 }}>Aucune intervention à repasser sans revisite.</p>}
          {aReplanifier.map((it) => (
            <div key={it.id} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", padding: "6px 0", borderBottom: "1px solid #f0f2f5", fontSize: 13 }}>
              <span style={{ flex: "1 1 200px" }}>
                {it.client.raison_sociale} ({LIBELLE_SCENARIO[it.statut]})
              </span>
              <button type="button" onClick={() => planifier(it)} style={{ padding: "2px 8px", fontSize: 12, borderRadius: 999, cursor: "pointer" }}>
                Planifier à J+{DELAI_REVISITE_JOURS}
              </button>
            </div>
          ))}
        </div>
      </section>

      {!technicienId && <p style={{ color: "#6b7280", fontSize: 13, marginTop: 10 }}>Aucun technicien sélectionné : le calendrier est vide.</p>}
    </main>
  );
}
