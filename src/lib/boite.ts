// Boîte des interventions : ce que le technicien envoie, lu par le gestionnaire.
// Prototype : stockée dans le navigateur (localStorage), pas de base de données.
import type { Compte } from "./compte-rendu";
import type { Devis, Statut } from "./pricing";
import type { Surete } from "./post-intervention";
import type { Brouillon } from "./facture-edition";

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
  technicien_id?: string; // technicien qui a réalisé l'intervention (carte de tournée)
  prevu?: { debut: string; duree_minutes: number } | null; // planning : heure prévue de début (ISO) et durée prévue, distincte de la durée réelle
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
