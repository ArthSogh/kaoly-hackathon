// Boîte des interventions : ce que le technicien envoie, lu par le gestionnaire.
// Prototype : stockée dans le navigateur (localStorage), pas de base de données.
import type { Compte } from "./compte-rendu";
import type { Devis, Statut } from "./pricing";
import type { Surete } from "./post-intervention";
import type { Brouillon } from "./facture-edition";
import { EVENEMENT_AGENDA } from "./agenda";

export const CLE_BOITE = "brevane-interventions";
const MAX = 50;

export type Intervention = {
  id: string;
  date: string; // ISO, moment de l'envoi par le technicien
  client: { client_ref: string; raison_sociale: string; adresse: string; contrat_id: string | null; region: string };
  compte: Compte;
  statut: Statut;
  comprehension: number | null; // %, null si saisie au clavier
  surete: Surete;
  devis: Devis;
  facture: { numero: string; date_facture: string; total_ht: number; total_ttc: number } | null;
  email: { objet: string; corps: string } | null;
  suite: string;
  localisation: { latitude: number; longitude: number } | null;
  envoi: { date: string } | null; // mail et facture envoyés par le gestionnaire (simulé)
  brouillon?: Brouillon | null; // facture pré-saisie, modifiable à la main par le gestionnaire
  planning?: PlanningTechnicien | null; // ajout optionnel : calendrier par technicien (absent des anciennes interventions)
  technicien_id?: string; // technicien qui a réalisé l'intervention (carte de tournée)
  prevu?: { debut: string; duree_minutes: number } | null; // planning : heure prévue de début (ISO) et durée prévue, distincte de la durée réelle
};

// Planning par technicien (page /technicien). Tout est optionnel : une intervention dictée sur le terrain n'a pas de planning.
export type PlanningTechnicien = {
  technicien_id: string | null; // null = non assignée
  creneau: string | null; // "HH:MM", heure de début prévue
  duree_prevue_minutes: number | null;
  validee: boolean; // intervention faite et validée dans le planning
  annulee: boolean;
  origine: "terrain" | "planning"; // "planning" = créée depuis le calendrier (suppression possible)
};

export function lireBoite(): Intervention[] {
  try {
    return JSON.parse(localStorage.getItem(CLE_BOITE) ?? "[]") as Intervention[];
  } catch {
    return [];
  }
}

export function ecrireBoite(items: Intervention[]) {
  localStorage.setItem(CLE_BOITE, JSON.stringify(items.slice(0, MAX)));
}

export function ajouterIntervention(item: Intervention) {
  ecrireBoite([item, ...lireBoite()]);
}

export function marquerEnvoye(id: string) {
  ecrireBoite(lireBoite().map((i) => (i.id === id ? { ...i, envoi: { date: new Date().toISOString() } } : i)));
}

export function modifierBrouillon(id: string, brouillon: Brouillon) {
  ecrireBoite(lireBoite().map((i) => (i.id === id ? { ...i, brouillon } : i)));
}

// Écriture complète de la boîte, sans la limite MAX de ecrireBoite (le planning ne doit pas évincer des interventions).
// Prévient les autres écrans ouverts (agenda, gestion) par l'événement de l'agenda.
export function enregistrerBoite(items: Intervention[]) {
  localStorage.setItem(CLE_BOITE, JSON.stringify(items));
  window.dispatchEvent(new Event(EVENEMENT_AGENDA));
}
