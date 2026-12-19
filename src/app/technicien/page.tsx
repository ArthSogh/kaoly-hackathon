"use client";

// Calendrier par technicien (prototype). Techniciens fictifs. Tout est stocké dans le navigateur.
import { useEffect, useState } from "react";
import clientsJson from "@/demo-data/clients.json";
import techniciensJson from "@/demo-data/techniciens.json";
import { EVENEMENT_AGENDA, ajouterJours, jourLocal } from "@/lib/agenda";
import { enregistrerBoite, lireBoite, type Intervention } from "@/lib/boite";
import type { Statut } from "@/lib/pricing";
import {
  LIBELLE_SCENARIO,
  SCENARIOS,
  annulerIntervention,
  creerIntervention,
  interventionsDuTechnicien,
  jourDe,
  joursAffiches,
  modifierIntervention,
  nonAssignees,
  planningDe,
  reassignerIntervention,
  supprimerIntervention,
  validerIntervention,
  type Resultat,
  type Site,
  type Technicien,
} from "@/lib/planning-technicien";

const SITES: Site[] = (
  clientsJson as { client_ref: string; raison_sociale: string; adresse: string; contrat?: { contrat_id: string } }[]
).map((c) => ({
  client_ref: c.client_ref,
  raison_sociale: c.raison_sociale,
  adresse: c.adresse,
  contrat_id: c.contrat?.contrat_id ?? null,
}));
const TECHNICIENS = techniciensJson as Technicien[];

type Mode = "jour" | "semaine";

// Valeurs saisies dans les formulaires (texte, converti au moment d'enregistrer).
type Formulaire = {
  technicien_id: string; // "" = non assignée
  site_ref: string;
  jour: string;
  creneau: string; // "" = pas d'heure
  duree: string; // "" = pas de durée
  statut: Statut;
  notes: string;
};

const CHAMP = { padding: 6, width: "100%", boxSizing: "border-box" as const };
const BOUTON = { padding: "4px 8px", cursor: "pointer" };

const JOUR_LONG = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};
const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });
};

function nomTechnicien(id: string | null): string {
  if (!id) return "Non assignée";
  const t = TECHNICIENS.find((x) => x.id === id);
  return t ? `${t.nom} (fictif)` : id;
}

function formulaireVide(jour: string, technicien_id: string): Formulaire {
  return {
    technicien_id,
    site_ref: SITES[0]?.client_ref ?? "",
    jour,
    creneau: "09:00",
    duree: "60",
    statut: "autre",
    notes: "",
  };
}

function formulaireDe(it: Intervention): Formulaire {
  const p = planningDe(it);
  return {
    technicien_id: p.technicien_id ?? "",
    site_ref: it.client.client_ref,
    jour: jourDe(it),
    creneau: p.creneau ?? "",
    duree: String(p.duree_prevue_minutes ?? it.compte.duree_minutes ?? ""),
    statut: it.statut,
    notes: it.compte.notes,
  };
}

function FormulaireIntervention({
  valeur,
  onChange,
  sites,
}: {
  valeur: Formulaire;
  onChange: (f: Formulaire) => void;
  sites: Site[];
}) {
  const maj = (patch: Partial<Formulaire>) => onChange({ ...valeur, ...patch });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 8 }}>
      <label>
        Technicien (fictif)
        <select value={valeur.technicien_id} onChange={(e) => maj({ technicien_id: e.target.value })} style={CHAMP}>
          <option value="">Non assignée</option>
          {TECHNICIENS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nom} (fictif)
            </option>
          ))}
        </select>
      </label>
      <label>
        Site
        <select value={valeur.site_ref} onChange={(e) => maj({ site_ref: e.target.value })} style={CHAMP}>
          {sites.map((s) => (
            <option key={s.client_ref} value={s.client_ref}>
              {s.raison_sociale}
            </option>
          ))}
        </select>
      </label>
      <label>
        Date
        <input type="date" value={valeur.jour} onChange={(e) => maj({ jour: e.target.value })} style={CHAMP} />
      </label>
      <label>
        Heure de début (facultative)
        <input type="time" value={valeur.creneau} onChange={(e) => maj({ creneau: e.target.value })} style={CHAMP} />
      </label>
      <label>
        Durée prévue (minutes)
        <input
          type="number"
          min={1}
          max={1440}
          value={valeur.duree}
          onChange={(e) => maj({ duree: e.target.value })}
          style={CHAMP}
        />
      </label>
      <label>
        Scénario
        <select value={valeur.statut} onChange={(e) => maj({ statut: e.target.value as Statut })} style={CHAMP}>
          {SCENARIOS.map((s) => (
            <option key={s} value={s}>
              {LIBELLE_SCENARIO[s]}
            </option>
          ))}
        </select>
      </label>
      <label style={{ gridColumn: "1 / -1" }}>
        Notes
        <textarea rows={2} value={valeur.notes} onChange={(e) => maj({ notes: e.target.value })} style={CHAMP} />
      </label>
    </div>
  );
}

export default function Technicien() {
  const [reference, setReference] = useState<string | null>(null); // jour affiché, rendu côté navigateur (date locale)
  const [mode, setMode] = useState<Mode>("semaine");
  const [technicienId, setTechnicienId] = useState(TECHNICIENS[0]?.id ?? "");
  const [items, setItems] = useState<Intervention[]>([]);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean }>({ texte: "", erreur: false });
  const dire = (texte: string, erreur = false) => setMessage({ texte, erreur });
  const [editionId, setEditionId] = useState<string | null>(null);
  const [edition, setEdition] = useState<Formulaire | null>(null);
  const [nouveau, setNouveau] = useState<Formulaire | null>(null);
  const [aAjouter, setAAjouter] = useState<Record<string, string>>({}); // technicien choisi par intervention non assignée

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    const aujourdhui = jourLocal(new Date());
    setReference(aujourdhui);
    setNouveau(formulaireVide(aujourdhui, TECHNICIENS[0]?.id ?? ""));
    charger();
    // Les autres écrans (agenda, gestion) et cet écran se tiennent à jour.
    window.addEventListener(EVENEMENT_AGENDA, charger);
    window.addEventListener("storage", charger);
    return () => {
      window.removeEventListener(EVENEMENT_AGENDA, charger);
      window.removeEventListener("storage", charger);
    };
  }, []);

  if (reference === null) return null;

  // Applique une modification à la boîte ; en cas d'erreur, le message dit pourquoi et rien ne change.
  function appliquer(r: Resultat, succes: string): boolean {
    if (!r.ok) {
      dire(r.erreur, true);
      return false;
    }
    enregistrerBoite(r.items);
    setItems(r.items);
    dire(succes);
    return true;
  }

  const pas = mode === "semaine" ? 7 : 1;
  const decaler = (n: number) => setReference(ajouterJours(reference, n * pas));
  const jours = joursAffiches(mode, reference);
  const liste = interventionsDuTechnicien(items, technicienId, jours);
  const sansTechnicien = nonAssignees(items);
  const siteDe = (ref: string): Site | undefined => SITES.find((s) => s.client_ref === ref);

  function ouvrirEdition(it: Intervention) {
    setEditionId(it.id);
    setEdition(formulaireDe(it));
    dire("");
  }

  function enregistrerEdition() {
    if (!editionId || !edition) return;
    const it = items.find((x) => x.id === editionId);
    if (!it) {
      dire("Intervention introuvable.", true);
      return;
    }
    const changeDeSite = edition.site_ref !== it.client.client_ref;
    const site = changeDeSite ? siteDe(edition.site_ref) : undefined;
    if (changeDeSite && !site) {
      dire("Site inconnu.", true);
      return;
    }
    const r = modifierIntervention(items, editionId, {
      technicien_id: edition.technicien_id || null,
      site,
      jour: edition.jour,
      creneau: edition.creneau || null,
      duree_prevue_minutes: edition.duree === "" ? null : Number(edition.duree),
      statut: edition.statut,
      notes: edition.notes,
    });
    if (appliquer(r, "Intervention modifiée.")) {
      setEditionId(null);
      setEdition(null);
    }
  }

  function ajouter() {
    if (!nouveau) return;
    const site = siteDe(nouveau.site_ref);
    if (!site) {
      dire("Site inconnu.", true);
      return;
    }
    const id = `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const r = creerIntervention(items, {
      id,
      technicien_id: nouveau.technicien_id,
      site,
      jour: nouveau.jour,
      creneau: nouveau.creneau || null,
      duree_prevue_minutes: nouveau.duree === "" ? null : Number(nouveau.duree),
      statut: nouveau.statut,
      notes: nouveau.notes,
    });
    appliquer(r, "Intervention ajoutée au calendrier.");
  }

  function basculerValidation(it: Intervention) {
    const validee = !planningDe(it).validee;
    appliquer(validerIntervention(items, it.id, validee), validee ? "Intervention validée." : "Validation retirée.");
  }

  function basculerAnnulation(it: Intervention) {
    const annulee = !planningDe(it).annulee;
    if (annulee && !window.confirm(`Annuler l'intervention chez ${it.client.raison_sociale} ?`)) return;
    appliquer(annulerIntervention(items, it.id, annulee), annulee ? "Intervention annulée." : "Intervention rétablie.");
  }

  function supprimer(it: Intervention) {
    if (!window.confirm(`Supprimer définitivement l'intervention chez ${it.client.raison_sociale} ? Cette action est irréversible.`)) return;
    appliquer(supprimerIntervention(items, it.id), "Intervention supprimée.");
  }

  function assigner(it: Intervention, techId: string) {
    appliquer(reassignerIntervention(items, it.id, techId || null), `Intervention assignée à ${nomTechnicien(techId || null)}.`);
  }

  function carte(it: Intervention) {
    const p = planningDe(it);
    const couleur = p.annulee ? { fond: "#d6e3ec", bord: "#8aa0b3" } : p.validee ? { fond: "#e3f4ea", bord: "#2f855a" } : { fond: "#eaf3f9", bord: "#2a7fba" };
    return (
      <div key={it.id} style={{ background: couleur.fond, borderLeft: `4px solid ${couleur.bord}`, padding: 8, marginBottom: 8, borderRadius: 10 }}>
        <div style={{ fontWeight: 600, textDecoration: p.annulee ? "line-through" : "none" }}>
          {p.creneau ?? "Sans heure"} | {it.client.raison_sociale}
        </div>
        <div style={{ fontSize: 13 }}>
          {LIBELLE_SCENARIO[it.statut]}
          {p.duree_prevue_minutes ? ` | ${p.duree_prevue_minutes} min` : ""}
        </div>
        <div style={{ fontSize: 12, color: "#3a5068" }}>
          {p.origine === "planning" ? "Créée au planning" : "Venue du terrain"}
          {p.validee ? " | Validée" : ""}
          {p.annulee ? " | Annulée" : ""}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
          <button style={BOUTON} onClick={() => basculerValidation(it)} disabled={p.annulee}>
            {p.validee ? "Dévalider" : "Valider"}
          </button>
          <button style={BOUTON} onClick={() => ouvrirEdition(it)}>
            Modifier
          </button>
          <button style={BOUTON} onClick={() => basculerAnnulation(it)}>
            {p.annulee ? "Rétablir" : "Annuler"}
          </button>
          {p.origine === "planning" && !it.envoi && !it.facture && (
            <button style={BOUTON} onClick={() => supprimer(it)}>
              Supprimer
            </button>
          )}
        </div>
      </div>
    );
  }

  const siteEdition = edition && editionId ? items.find((x) => x.id === editionId) : undefined;
  const optionsSites =
    siteEdition && !SITES.some((s) => s.client_ref === siteEdition.client.client_ref)
      ? [
          {
            client_ref: siteEdition.client.client_ref,
            raison_sociale: siteEdition.client.raison_sociale,
            adresse: siteEdition.client.adresse,
            contrat_id: siteEdition.client.contrat_id,
          },
          ...SITES,
        ]
      : SITES;

  const libelleJours =
    mode === "jour" ? JOUR_LONG(reference) : `${JOUR_COURT(jours[0])} au ${JOUR_COURT(jours[jours.length - 1])}`;

  return (
    <main style={{ padding: 16, maxWidth: 1400, margin: "0 auto" }}>
      <h1>Calendrier des techniciens</h1>
      <p style={{ color: "#5b7085" }}>
        Données fictives : techniciens et interventions de démonstration (prototype, stockage dans le navigateur).
      </p>
      <p>
        <a href="/">Retour à l&apos;accueil</a>
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "end", marginBottom: 12 }}>
        <label>
          Technicien
          <br />
          <select value={technicienId} onChange={(e) => setTechnicienId(e.target.value)} style={{ padding: 6 }}>
            {TECHNICIENS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nom} (fictif)
              </option>
            ))}
          </select>
        </label>
        <div>
          <button style={{ ...BOUTON, fontWeight: mode === "jour" ? 700 : 400 }} onClick={() => setMode("jour")}>
            Jour
          </button>{" "}
          <button style={{ ...BOUTON, fontWeight: mode === "semaine" ? 700 : 400 }} onClick={() => setMode("semaine")}>
            Semaine
          </button>
        </div>
        <div>
          <button style={BOUTON} onClick={() => decaler(-1)}>
            Précédent
          </button>{" "}
          <button style={BOUTON} onClick={() => setReference(jourLocal(new Date()))}>
            Aujourd&apos;hui
          </button>{" "}
          <button style={BOUTON} onClick={() => decaler(1)}>
            Suivant
          </button>
        </div>
        <strong>{libelleJours}</strong>
      </div>

      {message.texte && (
        <p role="status" style={{ color: message.erreur ? "crimson" : "#256b48" }}>
          {message.texte}
        </p>
      )}

      {edition && editionId && (
        <section style={{ border: "1px solid #2a7fba", padding: 12, marginBottom: 16, borderRadius: 10 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Modifier l&apos;intervention</h2>
          <FormulaireIntervention valeur={edition} onChange={setEdition} sites={optionsSites} />
          <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
            <button style={BOUTON} onClick={enregistrerEdition}>
              Enregistrer
            </button>
            <button
              style={BOUTON}
              onClick={() => {
                setEditionId(null);
                setEdition(null);
              }}
            >
              Fermer sans enregistrer
            </button>
          </div>
        </section>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: mode === "semaine" ? "repeat(7, minmax(160px, 1fr))" : "1fr",
          gap: 8,
          overflowX: "auto",
          alignItems: "start",
        }}
      >
        {jours.map((jour) => {
          const du = liste.filter((it) => jourDe(it) === jour);
          return (
            <div key={jour} style={{ border: "1px solid #d6e3ec", borderRadius: 10, padding: 8, minHeight: 120 }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>{mode === "semaine" ? JOUR_COURT(jour) : JOUR_LONG(jour)}</div>
              {du.length === 0 && <p style={{ color: "#8aa0b3", fontSize: 13 }}>Aucune intervention</p>}
              {du.map((it) => carte(it))}
            </div>
          );
        })}
      </div>

      <section style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 18 }}>Interventions non assignées ({sansTechnicien.length})</h2>
        {sansTechnicien.length === 0 && <p style={{ color: "#5b7085" }}>Toutes les interventions ont un technicien.</p>}
        {sansTechnicien.map((it) => (
          <div key={it.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "6px 0", borderBottom: "1px solid #d6e3ec" }}>
            <span style={{ minWidth: 260 }}>
              {it.client.raison_sociale} | {JOUR_COURT(jourDe(it))} | {LIBELLE_SCENARIO[it.statut]}
            </span>
            <select
              value={aAjouter[it.id] ?? technicienId}
              onChange={(e) => setAAjouter({ ...aAjouter, [it.id]: e.target.value })}
              style={{ padding: 4 }}
            >
              <option value="">Non assignée</option>
              {TECHNICIENS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom} (fictif)
                </option>
              ))}
            </select>
            <button style={BOUTON} onClick={() => assigner(it, aAjouter[it.id] ?? technicienId)}>
              Assigner
            </button>
            <button style={BOUTON} onClick={() => ouvrirEdition(it)}>
              Modifier
            </button>
          </div>
        ))}
      </section>

      <section style={{ marginTop: 24, border: "1px solid #d6e3ec", padding: 12, borderRadius: 10 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Ajouter une intervention</h2>
        {nouveau && (
          <>
            <FormulaireIntervention valeur={nouveau} onChange={setNouveau} sites={SITES} />
            <button style={BOUTON} onClick={ajouter}>
              Ajouter au calendrier
            </button>
          </>
        )}
      </section>
    </main>
  );
}
