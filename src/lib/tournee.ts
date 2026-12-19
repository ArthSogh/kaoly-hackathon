// Tournée d'un technicien : heures réelles, retards propagés, position estimée.
// Fonctions pures (pas de DOM, pas de localStorage) : testées dans tests/tournee.test.ts.
//
// Règles :
// - Fin réelle d'une intervention = moment où son compte rendu a été poussé (champ date).
// - Début réel = début prévu + N, où N = minutes entre le CR de l'intervention précédente et sa fin prévue
//   (0 si le CR est livré à l'heure ou en avance).
// - Pendant une intervention : le technicien est sur le site.
// - Entre la fin d'une intervention et le début de la suivante : sur la ligne droite entre les deux sites,
//   à la fraction du temps écoulé.
// - Avant la première intervention ou après la dernière : pas de position estimée.

import type { Intervention } from "./boite";

export type Coord = { lat: number; lon: number };

// Une intervention rattachée à un technicien. Dates en ISO (avec décalage horaire).
// Seules les interventions planifiées (prevu renseigné) apparaissent sur la carte.
export type Passage = {
  id: string;
  technicien_id: string;
  site_ref: string; // client_ref du site d'intervention
  date: string; // ISO : fin réelle (moment où le CR a été poussé)
  prevu: { debut: string; duree_minutes: number } | null; // heure prévue de début et durée prévue
};

const MINUTE = 60000;

// Début et fin prévus (ms). null si l'intervention n'a pas de planning : elle est alors ignorée.
export function prevuDe(p: Passage): { debut: number; fin: number } | null {
  if (!p.prevu) return null;
  const debut = Date.parse(p.prevu.debut);
  return { debut, fin: debut + p.prevu.duree_minutes * MINUTE };
}

export function passageDepuisIntervention(i: Intervention): Passage | null {
  if (!i.technicien_id) return null;
  return {
    id: i.id,
    technicien_id: i.technicien_id,
    site_ref: i.client.client_ref,
    date: i.date,
    prevu: i.prevu ?? null,
  };
}

export type PassageCalcule = {
  id: string;
  site_ref: string;
  ordre: number; // 1 pour la première intervention de la journée
  debut_prevu: number; // ms
  fin_prevue: number; // ms
  debut_reel: number; // ms
  fin_reelle: number; // ms, moment où le CR a été poussé
  retard_min: number; // retard subi au démarrage (0 si aucun)
};

export function minutesEntre(a: number, b: number): number {
  return Math.round((a - b) / MINUTE);
}

// Calcule les heures réelles d'une tournée (un seul technicien, une seule journée).
export function calculerTournee(passages: Passage[]): PassageCalcule[] {
  const prepares = passages.flatMap((p) => {
    const prevu = prevuDe(p);
    return prevu ? [{ p, prevu, fin_reelle: Date.parse(p.date) }] : [];
  });
  prepares.sort((a, b) => a.prevu.debut - b.prevu.debut || a.fin_reelle - b.fin_reelle);

  let retardPrecedent = 0; // retard de livraison du CR précédent, appliqué au démarrage de celle-ci
  return prepares.map(({ p, prevu, fin_reelle }, index) => {
    const retard = retardPrecedent;
    const debut_reel = Math.min(prevu.debut + retard * MINUTE, fin_reelle);
    retardPrecedent = Math.max(0, minutesEntre(fin_reelle, prevu.fin));
    return {
      id: p.id,
      site_ref: p.site_ref,
      ordre: index + 1,
      debut_prevu: prevu.debut,
      fin_prevue: prevu.fin,
      debut_reel,
      fin_reelle,
      retard_min: retard,
    };
  });
}

export type StatutPassage = "a_venir" | "en_cours" | "terminee";

export function statutPassage(p: PassageCalcule, t: number): StatutPassage {
  if (t < p.debut_reel) return "a_venir";
  if (t < p.fin_reelle) return "en_cours";
  return "terminee";
}

export type Position =
  | { etat: "hors_journee"; cause: "aucune_intervention" | "avant_premiere" | "apres_derniere" }
  | { etat: "sur_site"; passage: PassageCalcule; coord: Coord }
  | { etat: "en_route"; depuis: PassageCalcule; vers: PassageCalcule; fraction: number; coord: Coord }
  | { etat: "sans_coordonnees"; site_ref: string };

export function interpolerCoord(a: Coord, b: Coord, fraction: number): Coord {
  return { lat: a.lat + (b.lat - a.lat) * fraction, lon: a.lon + (b.lon - a.lon) * fraction };
}

// Distance à vol d'oiseau (formule de Haversine), en km.
export function distanceKm(a: Coord, b: Coord): number {
  const rayon = 6371;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * rayon * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Position estimée du technicien à l'instant t (ms). coordDuSite renvoie null si le site est inconnu.
export function positionALinstant(
  tournee: PassageCalcule[],
  coordDuSite: (site_ref: string) => Coord | null,
  t: number,
): Position {
  if (tournee.length === 0) return { etat: "hors_journee", cause: "aucune_intervention" };
  const premiere = tournee[0];
  const derniere = tournee[tournee.length - 1];
  if (t < premiere.debut_reel) return { etat: "hors_journee", cause: "avant_premiere" };
  if (t >= derniere.fin_reelle) return { etat: "hors_journee", cause: "apres_derniere" };

  const surSite = (p: PassageCalcule): Position => {
    const coord = coordDuSite(p.site_ref);
    return coord ? { etat: "sur_site", passage: p, coord } : { etat: "sans_coordonnees", site_ref: p.site_ref };
  };

  for (const p of tournee) {
    if (p.debut_reel <= t && t < p.fin_reelle) return surSite(p);
  }

  for (let i = 0; i < tournee.length - 1; i++) {
    const a = tournee[i];
    const b = tournee[i + 1];
    if (a.fin_reelle <= t && t < b.debut_reel) {
      const ca = coordDuSite(a.site_ref);
      const cb = coordDuSite(b.site_ref);
      if (!ca || !cb) return { etat: "sans_coordonnees", site_ref: ca ? b.site_ref : a.site_ref };
      const fraction = (t - a.fin_reelle) / (b.debut_reel - a.fin_reelle);
      return { etat: "en_route", depuis: a, vers: b, fraction, coord: interpolerCoord(ca, cb, fraction) };
    }
  }

  // Cas limite (interventions qui se chevauchent) : on retient la dernière intervention démarrée.
  const demarree = [...tournee].reverse().find((p) => p.debut_reel <= t);
  return demarree ? surSite(demarree) : { etat: "hors_journee", cause: "avant_premiere" };
}

// Instants : les données de démo sont en heure de Paris d'hiver (+01:00).
export const FUSEAU_DEMO = "+01:00";

export function instantDuJour(jour: string, minutes: number): number {
  return Date.parse(`${jour}T00:00:00${FUSEAU_DEMO}`) + minutes * MINUTE;
}

const formatParis = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Jour (AAAA-MM-JJ) et minutes depuis minuit, à Paris, pour un instant donné.
export function jourEtMinutesParis(t: number): { jour: string; minutes: number } {
  const parties = Object.fromEntries(formatParis.formatToParts(t).map((p) => [p.type, p.value]));
  return {
    jour: `${parties.year}-${parties.month}-${parties.day}`,
    minutes: Number(parties.hour) * 60 + Number(parties.minute),
  };
}

export function formaterMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function heureParis(t: number): string {
  return formaterMinutes(jourEtMinutesParis(t).minutes);
}
