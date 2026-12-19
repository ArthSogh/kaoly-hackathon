// Tests de la tournée : retards, heures réelles, position estimée. Lancer : npx --yes tsx --test tests/tournee.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  calculerTournee,
  distanceKm,
  heureParis,
  instantDuJour,
  jourEtMinutesParis,
  positionALinstant,
  prevuDe,
  type Coord,
  type Passage,
} from "../src/lib/tournee";

const JOUR = "2026-12-19";
const heure = (hhmm: string) => `${JOUR}T${hhmm}:00+01:00`;
const t = (hhmm: string) => Date.parse(heure(hhmm));

// Sites fictifs de test, coordonnées simples.
const COORDS: Record<string, Coord> = {
  A: { lat: 48.8, lon: 2.3 },
  B: { lat: 48.9, lon: 2.5 },
  C: { lat: 48.85, lon: 2.1 },
};
const coordDuSite = (ref: string) => COORDS[ref] ?? null;

// Passage planifié : début prévu à hhmm, durée prévue en minutes, CR poussé à crHhmm.
const passage = (id: string, site: string, debut: string, duree: number, cr: string): Passage => ({
  id,
  technicien_id: "T1",
  site_ref: site,
  date: heure(cr),
  prevu: { debut: heure(debut), duree_minutes: duree },
});

test("retard propagé : un CR en retard décale le démarrage de la suivante, et le retard se répercute", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "08:00", 60, "09:20"), // fin prévue 09:00, CR à 09:20 : N = 20
    passage("p2", "B", "09:30", 60, "10:40"), // démarre avec 20 min de retard ; fin prévue 10:30, CR 10:40 : N = 10
    passage("p3", "C", "11:00", 60, "12:15"), // démarre avec 10 min de retard, CR livré après la fin prévue
  ]);
  assert.equal(tournee[0].retard_min, 0);
  assert.equal(tournee[1].retard_min, 20);
  assert.equal(tournee[1].debut_reel, t("09:50"));
  assert.equal(tournee[2].retard_min, 10);
  assert.equal(tournee[2].debut_reel, t("11:10"));
});

test("pas de retard si la livraison est à l'heure ou en avance", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "08:00", 60, "09:00"), // à l'heure
    passage("p2", "B", "09:30", 60, "10:15"), // en avance sur la fin prévue : pas de retard suivant
    passage("p3", "C", "10:45", 60, "11:45"),
  ]);
  assert.equal(tournee[1].retard_min, 0);
  assert.equal(tournee[1].debut_reel, t("09:30"));
  assert.equal(tournee[2].retard_min, 0);
  assert.equal(tournee[2].debut_reel, t("10:45"));
});

test("la fin réelle est l'heure de livraison du CR", () => {
  const tournee = calculerTournee([passage("p1", "A", "08:00", 60, "08:52")]);
  assert.equal(tournee[0].fin_reelle, t("08:52"));
  assert.equal(tournee[0].fin_prevue, t("09:00"));
});

test("passage sans planning : ignoré de la tournée", () => {
  const sansPlanning: Passage = { ...passage("p0", "C", "10:00", 60, "10:30"), prevu: null };
  assert.equal(prevuDe(sansPlanning), null);
  const tournee = calculerTournee([sansPlanning, passage("p1", "A", "08:00", 60, "09:00")]);
  assert.deepEqual(
    tournee.map((p) => p.id),
    ["p1"],
  );
});

test("position à mi-trajet : sur la ligne droite entre les deux sites", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "09:00", 60, "10:00"), // fin réelle 10:00, à l'heure
    passage("p2", "B", "11:00", 60, "12:00"), // début réel 11:00
  ]);
  const pos = positionALinstant(tournee, coordDuSite, t("10:30"));
  assert.equal(pos.etat, "en_route");
  if (pos.etat !== "en_route") return;
  assert.equal(pos.fraction, 0.5);
  assert.ok(Math.abs(pos.coord.lat - 48.85) < 1e-9);
  assert.ok(Math.abs(pos.coord.lon - 2.4) < 1e-9);
  assert.equal(pos.depuis.id, "p1");
  assert.equal(pos.vers.id, "p2");
});

test("position sur le site pendant une intervention", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "08:00", 60, "09:00"),
    passage("p2", "B", "09:30", 60, "10:30"),
  ]);
  const pos = positionALinstant(tournee, coordDuSite, t("09:45"));
  assert.equal(pos.etat, "sur_site");
  if (pos.etat !== "sur_site") return;
  assert.equal(pos.passage.id, "p2");
  assert.deepEqual(pos.coord, COORDS.B);
});

test("le retard réduit le temps de route : la position suit les heures réelles", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "08:00", 60, "09:30"), // N = 30 : p2 démarre à 10:00 au lieu de 09:30
    passage("p2", "B", "09:30", 60, "10:30"),
  ]);
  assert.equal(tournee[1].debut_reel, t("10:00"));
  // À 09:45, le technicien est encore en route (fin réelle de p1 à 09:30, début réel de p2 à 10:00).
  const pos = positionALinstant(tournee, coordDuSite, t("09:45"));
  assert.equal(pos.etat, "en_route");
  if (pos.etat !== "en_route") return;
  assert.equal(pos.fraction, 0.5);
});

test("aucune position avant la première intervention ni après la dernière", () => {
  const tournee = calculerTournee([
    passage("p1", "A", "08:00", 60, "09:00"),
    passage("p2", "B", "09:30", 60, "10:30"),
  ]);
  const avant = positionALinstant(tournee, coordDuSite, t("07:30"));
  assert.deepEqual(avant, { etat: "hors_journee", cause: "avant_premiere" });
  const apres = positionALinstant(tournee, coordDuSite, t("10:45"));
  assert.deepEqual(apres, { etat: "hors_journee", cause: "apres_derniere" });
});

test("aucune position pour une tournée vide", () => {
  assert.deepEqual(positionALinstant([], coordDuSite, t("10:00")), {
    etat: "hors_journee",
    cause: "aucune_intervention",
  });
});

test("site sans coordonnées : pas de position inventée", () => {
  const tournee = calculerTournee([passage("p1", "INCONNU", "08:00", 60, "09:00")]);
  const pos = positionALinstant(tournee, coordDuSite, t("08:30"));
  assert.deepEqual(pos, { etat: "sans_coordonnees", site_ref: "INCONNU" });
});

test("fuseau de Paris : l'instant d'un jour et ses minutes sont cohérents", () => {
  const instant = instantDuJour(JOUR, 615); // 10:15
  assert.deepEqual(jourEtMinutesParis(instant), { jour: JOUR, minutes: 615 });
  assert.equal(heureParis(instant), "10:15");
});

test("distance à vol d'oiseau", () => {
  assert.equal(distanceKm(COORDS.A, COORDS.A), 0);
  const d = distanceKm({ lat: 48.8744, lon: 2.3106 }, { lat: 48.8247, lon: 2.2736 }); // Paris 8e, Issy
  assert.ok(d > 4 && d < 8, `distance inattendue : ${d}`);
});

test("toutes les villes des clients ont des coordonnées approximatives", () => {
  const dir = join(process.cwd(), "src", "demo-data");
  const clients = JSON.parse(readFileSync(join(dir, "clients.json"), "utf8")) as { ville: string }[];
  const communes = JSON.parse(readFileSync(join(dir, "communes.json"), "utf8")) as { ville: string }[];
  const connues = new Set(communes.map((c) => c.ville));
  const manquantes = [...new Set(clients.map((c) => c.ville))].filter((v) => !connues.has(v));
  assert.deepEqual(manquantes, []);
});
