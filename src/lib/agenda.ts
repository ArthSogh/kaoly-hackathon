// Agenda : état des interventions (validées, annulées, à repasser) et revisites planifiées.
// Prototype : stocké dans le navigateur. Une modification prévient les autres écrans ouverts.
import type { Statut } from "./pricing";

export const CLE_REVISITES = "brevane-revisites";
export const EVENEMENT_AGENDA = "brevane-agenda-change";
export const DELAI_REVISITE_JOURS = 2; // par défaut : revisite à J+2, sauf si la dictée donne un autre délai

export type EtatRevisite = "planifiee" | "realisee" | "annulee";
export type Revisite = {
  id: string;
  client_ref: string;
  raison_sociale: string;
  jour: string; // AAAA-MM-JJ
  origine: string | null; // identifiant de l'intervention qui a demandé la revisite
  etat: EtatRevisite;
};

// Ce qui est affiché pour une intervention selon son scénario.
export type EtatIntervention = "validee" | "a_repasser" | "annulee" | "a_traiter";
export function etatIntervention(statut: Statut): EtatIntervention {
  if (statut === "terminee_facturable") return "validee";
  if (statut === "a_revenir" || statut === "client_absent") return "a_repasser";
  if (statut === "client_ferme") return "annulee";
  return "a_traiter";
}

// Date locale au format AAAA-MM-JJ (évite le décalage de fuseau de toISOString).
export function jourLocal(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const j = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${j}`;
}

export function ajouterJours(jour: string, n: number): string {
  const [a, m, j] = jour.split("-").map(Number);
  return jourLocal(new Date(a, m - 1, j + n));
}

export function lireRevisites(): Revisite[] {
  try {
    return JSON.parse(localStorage.getItem(CLE_REVISITES) ?? "[]") as Revisite[];
  } catch {
    return [];
  }
}

function ecrire(items: Revisite[]) {
  localStorage.setItem(CLE_REVISITES, JSON.stringify(items));
  window.dispatchEvent(new Event(EVENEMENT_AGENDA));
}

export function ajouterRevisite(r: Revisite) {
  ecrire([...lireRevisites(), r]);
}

export function modifierRevisite(id: string, patch: Partial<Pick<Revisite, "jour" | "etat">>) {
  ecrire(lireRevisites().map((r) => (r.id === id ? { ...r, ...patch } : r)));
}
