// Planning par technicien : fonctions pures (dates, création, validation, déplacement, réassignation, suppression).
// Aucune lecture ni écriture de localStorage ici : la page technicien s'en charge (voir enregistrerBoite dans boite.ts).
// Les techniciens sont fictifs (src/demo-data/techniciens.json).
import type { Intervention, PlanningTechnicien } from "./boite";
import { COMPTE_VIDE } from "./compte-rendu";
import { ajouterJours, jourLocal } from "./agenda";
import type { Statut } from "./pricing";

export type Technicien = { id: string; nom: string; region: string; fictif: boolean };

export type Site = {
  client_ref: string;
  raison_sociale: string;
  adresse: string;
  contrat_id: string | null;
};

export type Resultat = { ok: true; items: Intervention[] } | { ok: false; erreur: string };

export const SCENARIOS: Statut[] = ["autre", "terminee_facturable", "a_revenir", "client_absent", "client_ferme"];

export const LIBELLE_SCENARIO: Record<Statut, string> = {
  autre: "Autre (à prévoir)",
  terminee_facturable: "Terminée, facturable",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
};

const RE_JOUR = /^\d{4}-\d{2}-\d{2}$/;
const RE_CRENEAU = /^([01]\d|2[0-3]):[0-5]\d$/;
const CRENEAU_PAR_DEFAUT = "00:00"; // intervention sans heure : la date reste au bon jour

function err(erreur: string): Resultat {
  return { ok: false, erreur };
}

// Vérifie un jour AAAA-MM-JJ réel (refuse 2026-02-30 par exemple).
export function jourValide(jour: string): boolean {
  if (!RE_JOUR.test(jour)) return false;
  const [a, m, j] = jour.split("-").map(Number);
  const d = new Date(a, m - 1, j);
  return d.getFullYear() === a && d.getMonth() === m - 1 && d.getDate() === j;
}

export function creneauValide(creneau: string | null): boolean {
  return creneau === null || RE_CRENEAU.test(creneau);
}

// Région déduite de l'adresse (tous les sites de démonstration sont en Ile-de-France).
export function regionDeSite(adresse: string): string {
  return /lyon/i.test(adresse) ? "Lyon" : "IDF";
}

// Planning d'une intervention ; une intervention terrain sans planning reçoit des valeurs par défaut.
export function planningDe(it: Intervention): PlanningTechnicien {
  return (
    it.planning ?? {
      technicien_id: null,
      creneau: null,
      duree_prevue_minutes: null,
      validee: false,
      annulee: false,
      origine: "terrain",
    }
  );
}

// Jour local AAAA-MM-JJ de l'intervention.
export function jourDe(it: Intervention): string {
  return jourLocal(new Date(it.date));
}

function heureLocale(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Date ISO à partir d'un jour (AAAA-MM-JJ) et d'un créneau (HH:MM), en heure locale.
export function dateIso(jour: string, creneau: string): string {
  const [a, m, j] = jour.split("-").map(Number);
  const [h, min] = creneau.split(":").map(Number);
  return new Date(a, m - 1, j, h, min).toISOString();
}

// Lundi de la semaine contenant ce jour.
export function jourDebutSemaine(jour: string): string {
  const [a, m, j] = jour.split("-").map(Number);
  const decalage = (new Date(a, m - 1, j).getDay() + 6) % 7; // lundi = 0
  return ajouterJours(jour, -decalage);
}

// Jours affichés : le jour seul, ou la semaine du lundi au dimanche.
export function joursAffiches(mode: "jour" | "semaine", jour: string): string[] {
  if (mode === "jour") return [jour];
  const debut = jourDebutSemaine(jour);
  return Array.from({ length: 7 }, (_, i) => ajouterJours(debut, i));
}

// Tri : par jour, puis par créneau (sans créneau à la fin du jour), puis par identifiant.
function cle(it: Intervention): string {
  return `${jourDe(it)} ${planningDe(it).creneau ?? "99:99"} ${it.id}`;
}

export function trier(items: Intervention[]): Intervention[] {
  return [...items].sort((x, y) => (cle(x) < cle(y) ? -1 : cle(x) > cle(y) ? 1 : 0));
}

// Interventions d'un technicien sur les jours donnés (annulées incluses, pour les afficher barrées).
export function interventionsDuTechnicien(items: Intervention[], technicienId: string, jours: string[]): Intervention[] {
  const dans = new Set(jours);
  return trier(items.filter((it) => planningDe(it).technicien_id === technicienId && dans.has(jourDe(it))));
}

// Interventions à assigner : pas de technicien et pas annulées.
export function nonAssignees(items: Intervention[]): Intervention[] {
  return trier(items.filter((it) => planningDe(it).technicien_id === null && !planningDe(it).annulee));
}

function erreurChamps(jour: string, creneau: string | null, duree: number | null): string | null {
  if (!jourValide(jour)) return "Date invalide (attendu AAAA-MM-JJ).";
  if (!creneauValide(creneau)) return "Créneau invalide (attendu HH:MM).";
  if (duree !== null && (!Number.isInteger(duree) || duree <= 0 || duree > 1440)) {
    return "Durée prévue invalide (entier entre 1 et 1440 minutes).";
  }
  return null;
}

export type DonneesCreation = {
  id: string;
  technicien_id: string;
  site: Site;
  jour: string;
  creneau: string | null;
  duree_prevue_minutes: number | null;
  statut: Statut;
  notes: string;
  pieces?: { ref: string; quantite: number }[]; // pièces nécessaires, saisies par le support
};

// Crée une intervention planifiée pour un technicien (ajoutée en fin de liste).
export function creerIntervention(items: Intervention[], d: DonneesCreation): Resultat {
  const erreur = erreurChamps(d.jour, d.creneau, d.duree_prevue_minutes);
  if (erreur) return err(erreur);
  if (!d.technicien_id) return err("Un technicien est requis.");
  if (!d.id) return err("Identifiant manquant.");
  if (items.some((it) => it.id === d.id)) return err("Identifiant déjà utilisé.");

  const creneau = d.creneau;
  const nouvelle: Intervention = {
    id: d.id,
    date: dateIso(d.jour, creneau ?? CRENEAU_PAR_DEFAUT),
    client: {
      client_ref: d.site.client_ref,
      raison_sociale: d.site.raison_sociale,
      adresse: d.site.adresse,
      contrat_id: d.site.contrat_id,
      region: regionDeSite(d.site.adresse),
    },
    compte: {
      ...COMPTE_VIDE,
      lieu_ref: d.site.client_ref,
      duree_minutes: d.duree_prevue_minutes,
      statut: d.statut,
      notes: d.notes,
    },
    statut: d.statut,
    comprehension: null,
    surete: { score: 0, controles: [] },
    devis: { lignes: [], total_ht: 0, tva: 0, total_ttc: 0 },
    facture: null,
    email: null,
    suite: "",
    localisation: null,
    envoi: null,
    planning: {
      technicien_id: d.technicien_id,
      creneau,
      duree_prevue_minutes: d.duree_prevue_minutes,
      validee: false,
      annulee: false,
      origine: "planning",
      pieces_prevues: d.pieces ?? [],
    },
  };
  return { ok: true, items: [...items, nouvelle] };
}

// Champs modifiables. Un champ absent de la modification reste inchangé.
export type Modification = {
  technicien_id?: string | null;
  site?: Site;
  jour?: string;
  creneau?: string | null;
  duree_prevue_minutes?: number | null;
  statut?: Statut;
  notes?: string;
};

// Modifie contenu, date ou technicien. Changer la date ou le créneau recalcule la date ISO.
export function modifierIntervention(items: Intervention[], id: string, m: Modification): Resultat {
  const it = items.find((x) => x.id === id);
  if (!it) return err("Intervention introuvable.");
  const p = planningDe(it);

  const jour = m.jour ?? jourDe(it);
  const creneau = m.creneau !== undefined ? m.creneau : p.creneau;
  const duree = m.duree_prevue_minutes !== undefined ? m.duree_prevue_minutes : p.duree_prevue_minutes;
  const erreur = erreurChamps(jour, creneau, duree);
  if (erreur) return err(erreur);

  const tech = m.technicien_id !== undefined ? m.technicien_id : p.technicien_id;
  const dateChangee = m.jour !== undefined || m.creneau !== undefined;
  const statut = m.statut ?? it.statut;
  const site = m.site;

  const modifiee: Intervention = {
    ...it,
    date: dateChangee ? dateIso(jour, creneau ?? heureLocale(it.date)) : it.date,
    client: site
      ? {
          client_ref: site.client_ref,
          raison_sociale: site.raison_sociale,
          adresse: site.adresse,
          contrat_id: site.contrat_id,
          region: regionDeSite(site.adresse),
        }
      : it.client,
    compte: {
      ...it.compte,
      lieu_ref: site ? site.client_ref : it.compte.lieu_ref,
      statut,
      notes: m.notes ?? it.compte.notes,
      // Durée : celle du planning est aussi celle de la facture seulement pour une intervention créée ici.
      duree_minutes: p.origine === "planning" ? duree : it.compte.duree_minutes,
    },
    statut,
    planning: { ...p, technicien_id: tech, creneau, duree_prevue_minutes: duree },
  };
  return { ok: true, items: items.map((x) => (x.id === id ? modifiee : x)) };
}

// Réassigne une intervention à un autre technicien (ou la remet non assignée avec null).
export function reassignerIntervention(items: Intervention[], id: string, technicienId: string | null): Resultat {
  return modifierIntervention(items, id, { technicien_id: technicienId });
}

// Marque l'intervention comme faite et validée (ou annule cette validation).
export function validerIntervention(items: Intervention[], id: string, validee: boolean): Resultat {
  const it = items.find((x) => x.id === id);
  if (!it) return err("Intervention introuvable.");
  if (validee && planningDe(it).annulee) return err("Une intervention annulée ne peut pas être validée.");
  return {
    ok: true,
    items: items.map((x) => (x.id === id ? { ...x, planning: { ...planningDe(x), validee } } : x)),
  };
}

// Annule (ou rétablit) une intervention. Une annulation retire la validation.
export function annulerIntervention(items: Intervention[], id: string, annulee: boolean): Resultat {
  const it = items.find((x) => x.id === id);
  if (!it) return err("Intervention introuvable.");
  return {
    ok: true,
    items: items.map((x) =>
      x.id === id ? { ...x, planning: { ...planningDe(x), annulee, validee: annulee ? false : planningDe(x).validee } } : x,
    ),
  };
}

// Supprime définitivement : seulement une intervention créée depuis le planning, pas encore envoyée ni facturée.
export function supprimerIntervention(items: Intervention[], id: string): Resultat {
  const it = items.find((x) => x.id === id);
  if (!it) return err("Intervention introuvable.");
  if (planningDe(it).origine !== "planning") return err("Intervention venue du terrain : utiliser l'annulation.");
  if (it.envoi || it.facture) return err("Intervention déjà envoyée ou facturée : utiliser l'annulation.");
  return { ok: true, items: items.filter((x) => x.id !== id) };
}
