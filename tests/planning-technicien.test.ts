// Tests du planning par technicien. Lancer : npx --yes tsx --test tests/planning-technicien.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Intervention } from "../src/lib/boite";
import {
  annulerIntervention,
  creerIntervention,
  creneauValide,
  dateIso,
  interventionsDuTechnicien,
  jourDe,
  jourDebutSemaine,
  jourValide,
  joursAffiches,
  modifierIntervention,
  nonAssignees,
  planningDe,
  reassignerIntervention,
  regionDeSite,
  supprimerIntervention,
  validerIntervention,
  type Resultat,
  type Site,
} from "../src/lib/planning-technicien";

const SITE: Site = {
  client_ref: "CLI-10011",
  raison_sociale: "Pausa Café Issy-les-Moulineaux",
  adresse: "77 rue Nationale, 92130 Issy-les-Moulineaux",
  contrat_id: "CT-IDF-0002",
};
const SITE_2: Site = {
  client_ref: "CLI-10012",
  raison_sociale: "Pausa Café Pantin",
  adresse: "34 cours Lafayette, 93500 Pantin",
  contrat_id: null,
};

function ok(r: Resultat): Intervention[] {
  assert.equal(r.ok, true, r.ok ? "" : r.erreur);
  return r.items;
}

function erreurDe(r: Resultat): string {
  assert.equal(r.ok, false, "une erreur était attendue");
  return r.ok ? "" : r.erreur;
}

function creer(items: Intervention[], extra: Partial<Parameters<typeof creerIntervention>[1]> = {}): Intervention[] {
  return ok(
    creerIntervention(items, {
      id: "pl-1",
      technicien_id: "TEC-01",
      site: SITE,
      jour: "2026-12-21",
      creneau: "09:30",
      duree_prevue_minutes: 90,
      statut: "autre",
      notes: "",
      ...extra,
    }),
  );
}

// Intervention venue du terrain, sans planning (comme dans la boîte existante).
const TERRAIN: Intervention = {
  id: "int-terrain",
  date: dateIso("2026-12-18", "14:00"),
  client: { client_ref: "CLI-10011", raison_sociale: "X", adresse: "Paris 15e", contrat_id: null, region: "IDF" },
  compte: {
    lieu_ref: "CLI-10011",
    duree_minutes: 60,
    statut: "terminee_facturable",
    aucune_piece: true,
    pieces: [],
    pieces_manquantes: [],
    revisite_jours: null,
    notes: "",
  },
  statut: "terminee_facturable",
  comprehension: null,
  surete: { score: 0, controles: [] },
  devis: { lignes: [], total_ht: 0, tva: 0, total_ttc: 0 },
  facture: null,
  email: null,
  suite: "",
  localisation: null,
  envoi: null,
};

test("dates : jour réel et format AAAA-MM-JJ", () => {
  assert.equal(jourValide("2026-12-21"), true);
  assert.equal(jourValide("2026-02-30"), false);
  assert.equal(jourValide("21/12/2026"), false);
});

test("créneaux : HH:MM sur 24 h, ou null", () => {
  assert.equal(creneauValide("09:30"), true);
  assert.equal(creneauValide(null), true);
  assert.equal(creneauValide("24:00"), false);
  assert.equal(creneauValide("9h30"), false);
});

test("semaine : affichage du lundi au dimanche, y compris passage d'année", () => {
  // 2026-12-19 est un samedi : la semaine commence le lundi 14/12.
  assert.equal(jourDebutSemaine("2026-12-19"), "2026-12-14");
  const semaine = joursAffiches("semaine", "2026-12-19");
  assert.equal(semaine.length, 7);
  assert.equal(semaine[0], "2026-12-14");
  assert.equal(semaine[6], "2026-12-20");
  // 2027-01-01 est un vendredi : la semaine commence le lundi 28/12/2026.
  assert.equal(jourDebutSemaine("2027-01-01"), "2026-12-28");
  assert.deepEqual(joursAffiches("jour", "2026-12-19"), ["2026-12-19"]);
});

test("région déduite de l'adresse", () => {
  assert.equal(regionDeSite("12 rue de Lyon, 69003 Lyon"), "Lyon");
  assert.equal(regionDeSite(SITE.adresse), "IDF");
});

test("création : l'intervention apparaît au bon jour et au bon créneau", () => {
  const items = creer([]);
  assert.equal(items.length, 1);
  assert.equal(jourDe(items[0]), "2026-12-21");
  assert.equal(planningDe(items[0]).creneau, "09:30");
  assert.equal(planningDe(items[0]).technicien_id, "TEC-01");
  assert.equal(planningDe(items[0]).origine, "planning");
  assert.equal(items[0].compte.duree_minutes, 90);
  assert.equal(items[0].client.region, "IDF");
});

test("création : refus d'une date, d'un créneau, d'une durée ou d'un technicien invalides", () => {
  assert.match(erreurDe(creerIntervention([], { id: "a", technicien_id: "TEC-01", site: SITE, jour: "2026-13-01", creneau: null, duree_prevue_minutes: 60, statut: "autre", notes: "" })), /Date invalide/);
  assert.match(erreurDe(creerIntervention([], { id: "a", technicien_id: "TEC-01", site: SITE, jour: "2026-12-21", creneau: "25:00", duree_prevue_minutes: 60, statut: "autre", notes: "" })), /Créneau invalide/);
  assert.match(erreurDe(creerIntervention([], { id: "a", technicien_id: "TEC-01", site: SITE, jour: "2026-12-21", creneau: null, duree_prevue_minutes: 0, statut: "autre", notes: "" })), /Durée/);
  assert.match(erreurDe(creerIntervention([], { id: "a", technicien_id: "", site: SITE, jour: "2026-12-21", creneau: null, duree_prevue_minutes: null, statut: "autre", notes: "" })), /technicien/);
});

test("création : identifiant en double refusé", () => {
  const items = creer([]);
  assert.match(erreurDe(creerIntervention(items, { id: "pl-1", technicien_id: "TEC-01", site: SITE, jour: "2026-12-22", creneau: null, duree_prevue_minutes: null, statut: "autre", notes: "" })), /déjà utilisé/);
});

test("calendrier d'un technicien : seules ses interventions des jours affichés", () => {
  let items = creer([]);
  items = creer(items, { id: "pl-2", technicien_id: "TEC-02", jour: "2026-12-21" });
  items = creer(items, { id: "pl-3", technicien_id: "TEC-01", jour: "2026-12-30", creneau: null });
  const semaine = joursAffiches("semaine", "2026-12-21");
  const du01 = interventionsDuTechnicien(items, "TEC-01", semaine);
  assert.deepEqual(du01.map((i) => i.id), ["pl-1"]);
  const du02 = interventionsDuTechnicien(items, "TEC-02", semaine);
  assert.deepEqual(du02.map((i) => i.id), ["pl-2"]);
});

test("tri : par créneau, puis sans créneau en fin de journée", () => {
  let items = creer([], { id: "tard", creneau: "15:00" });
  items = creer(items, { id: "sans", creneau: null });
  items = creer(items, { id: "tot", creneau: "08:00" });
  const liste = interventionsDuTechnicien(items, "TEC-01", ["2026-12-21"]);
  assert.deepEqual(liste.map((i) => i.id), ["tot", "tard", "sans"]);
});

test("non assignées : les interventions terrain sans technicien, sans les annulées", () => {
  let items: Intervention[] = [TERRAIN];
  items = creer(items);
  assert.deepEqual(nonAssignees(items).map((i) => i.id), ["int-terrain"]);
  items = ok(reassignerIntervention(items, "int-terrain", "TEC-03"));
  assert.deepEqual(nonAssignees(items), []);
});

test("validation : marque faite, puis rétablit", () => {
  let items = creer([]);
  items = ok(validerIntervention(items, "pl-1", true));
  assert.equal(planningDe(items[0]).validee, true);
  items = ok(validerIntervention(items, "pl-1", false));
  assert.equal(planningDe(items[0]).validee, false);
});

test("validation d'une intervention annulée refusée, et l'annulation retire la validation", () => {
  let items = creer([]);
  items = ok(annulerIntervention(items, "pl-1", true));
  assert.match(erreurDe(validerIntervention(items, "pl-1", true)), /annulée/);
  items = ok(validerIntervention(ok(annulerIntervention(creer([]), "pl-1", false)), "pl-1", true));
  items = ok(annulerIntervention(items, "pl-1", true));
  assert.equal(planningDe(items[0]).validee, false);
  assert.equal(planningDe(items[0]).annulee, true);
});

test("déplacement : changer le jour recalcule la date et garde le créneau", () => {
  let items = creer([]);
  items = ok(modifierIntervention(items, "pl-1", { jour: "2027-01-04" }));
  assert.equal(jourDe(items[0]), "2027-01-04");
  assert.equal(planningDe(items[0]).creneau, "09:30");
  assert.equal(new Date(items[0].date).getHours(), 9);
  assert.equal(new Date(items[0].date).getMinutes(), 30);
});

test("édition : site, durée, scénario et notes", () => {
  let items = creer([]);
  items = ok(
    modifierIntervention(items, "pl-1", {
      site: SITE_2,
      duree_prevue_minutes: 120,
      statut: "a_revenir",
      notes: "Accès par la cour",
    }),
  );
  const it = items[0];
  assert.equal(it.client.client_ref, "CLI-10012");
  assert.equal(it.compte.lieu_ref, "CLI-10012");
  assert.equal(it.client.contrat_id, null);
  assert.equal(planningDe(it).duree_prevue_minutes, 120);
  assert.equal(it.compte.duree_minutes, 120);
  assert.equal(it.statut, "a_revenir");
  assert.equal(it.compte.statut, "a_revenir");
  assert.equal(it.compte.notes, "Accès par la cour");
});

test("édition : une date impossible est refusée et rien ne change", () => {
  const items = creer([]);
  const r = modifierIntervention(items, "pl-1", { jour: "2026-02-31" });
  assert.match(erreurDe(r), /Date invalide/);
  assert.equal(items[0].date, creer([])[0].date);
});

test("réassignation : l'intervention passe au technicien choisi", () => {
  let items = creer([]);
  items = ok(reassignerIntervention(items, "pl-1", "TEC-03"));
  assert.equal(planningDe(items[0]).technicien_id, "TEC-03");
  assert.deepEqual(interventionsDuTechnicien(items, "TEC-01", ["2026-12-21"]), []);
});

test("suppression : refusée pour une intervention venue du terrain", () => {
  const items = [TERRAIN];
  assert.match(erreurDe(supprimerIntervention(items, "int-terrain")), /terrain/);
});

test("suppression : refusée une fois envoyée ou facturée, autorisée pour une intervention planifiée", () => {
  const items = creer([]);
  const envoyee = items.map((i) => ({ ...i, envoi: { date: "2026-12-22T10:00:00.000Z" } }));
  assert.match(erreurDe(supprimerIntervention(envoyee, "pl-1")), /envoyée ou facturée/);
  assert.deepEqual(ok(supprimerIntervention(items, "pl-1")), []);
});

test("les fonctions ne modifient pas la liste d'origine", () => {
  const items = creer([]);
  const avant = JSON.stringify(items);
  ok(modifierIntervention(items, "pl-1", { jour: "2026-12-28", duree_prevue_minutes: 30 }));
  ok(validerIntervention(items, "pl-1", true));
  ok(annulerIntervention(items, "pl-1", true));
  ok(supprimerIntervention(items, "pl-1"));
  assert.equal(JSON.stringify(items), avant);
});

test("dateIso : date locale au bon jour et à la bonne heure", () => {
  const d = new Date(dateIso("2026-12-19", "23:30"));
  assert.equal(d.getDate(), 19);
  assert.equal(d.getHours(), 23);
  assert.equal(d.getMinutes(), 30);
});
