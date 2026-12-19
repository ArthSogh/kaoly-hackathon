// Tests du flux post-intervention, sans appel réseau. Lancer : npx --yes tsx --test tests/post-intervention.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import clientsJson from "../src/demo-data/clients.json";
import catalogueJson from "../src/demo-data/catalogue.json";
import stockJson from "../src/demo-data/stock.json";
import { traiter, valider, type Client, type Catalogue, type Stock } from "../src/lib/post-intervention";

const clients = clientsJson as unknown as Client[];
const catalogue = catalogueJson as Catalogue;
const stock = stockJson as Stock;
const date = new Date("2026-12-19T12:00:00Z");

test("valider rejette un statut inventé par le modèle", () => {
  const r = valider({ statut: "peut-etre", duree_minutes: 30, pieces: [], pieces_manquantes: [], notes: "" });
  assert.equal(r.ok, false);
});

test("valider accepte un compte rendu correct et borne la durée", () => {
  const r = valider({ statut: "terminee_facturable", duree_minutes: 90, pieces: [{ ref: "CONDO-UNI-100", quantite: 1 }], pieces_manquantes: [], notes: "ok" });
  assert.equal(r.ok, true);
});

test("terminée + pièce posée : facture, stock décrémenté, pas de revisite", () => {
  const client = clients.find((c) => c.contrat?.formule === "Confort")!;
  const feedback = { statut: "terminee_facturable" as const, duree_minutes: 90, pieces: [{ ref: "CONDO-UNI-100", quantite: 1 }], pieces_manquantes: [], notes: "" };
  const r = traiter({ feedback, client, region: "IDF", catalogue, stock, date });
  assert.ok(r.facture, "une facture brouillon doit exister");
  assert.equal(r.facture?.statut, "brouillon, non envoyé");
  const avant = stock.find((s) => s.ref === "CONDO-UNI-100")!.stock_gennevilliers;
  const apres = r.stock.stockApres.find((s) => s.ref === "CONDO-UNI-100")!.stock_gennevilliers;
  assert.equal(apres, Math.max(0, avant - 1));
});

test("à revenir : pas de facture, revisite annoncée, pièce manquante dans la liste de commande", () => {
  const client = clients.find((c) => !c.contrat)!;
  const feedback = { statut: "a_revenir" as const, duree_minutes: 40, pieces: [], pieces_manquantes: ["moteur de ventilateur EC"], notes: "" };
  const r = traiter({ feedback, client, region: "IDF", catalogue, stock, date });
  assert.equal(r.facture, null);
  assert.match(r.suite, /Revisite/);
  assert.ok(r.listeCommande.some((l) => l.libelle === "moteur de ventilateur EC"));
});

test("client absent hors contrat : seul le déplacement est facturé", () => {
  const client = clients.find((c) => !c.contrat)!;
  const feedback = { statut: "client_absent" as const, duree_minutes: 0, pieces: [], pieces_manquantes: [], notes: "" };
  const r = traiter({ feedback, client, region: "IDF", catalogue, stock, date });
  assert.equal(r.devis.total_ht, 79);
});

test("la référence inventée n'est jamais décrémentée", () => {
  const client = clients[0];
  const feedback = { statut: "terminee_facturable" as const, duree_minutes: 60, pieces: [{ ref: "INEXISTANTE", quantite: 3 }], pieces_manquantes: [], notes: "" };
  const r = traiter({ feedback, client, region: "IDF", catalogue, stock, date });
  assert.equal(r.stock.changements.length, 0);
});

const terminee = { statut: "terminee_facturable" as const, duree_minutes: 60, pieces: [], pieces_manquantes: [], notes: "" };

test("un contrat résilié ou échu ne s'applique plus : tarif hors contrat", () => {
  const base = clients.find((c) => c.contrat?.formule === "Confort")!;
  const resilie = { ...base, contrat: { ...base.contrat!, statut: "résilié" } };
  const r = traiter({ feedback: terminee, client: resilie, region: "IDF", catalogue, stock, date });
  assert.equal(r.devis.total_ht, 79 + 92);
  assert.match(r.contrat_applique, /hors contrat/);
});

test("un équipement rattaché à un autre contrat n'est pas couvert", () => {
  const base = clients.find((c) => c.contrat?.formule === "Confort")!;
  const eq = { equipement_id: "EQ-X", type: "x", marque: "x", date_mise_en_service: "2020-01-01", contrat_id: "CT-AUTRE" };
  const client = { ...base, equipements: [eq] };
  const r = traiter({ feedback: terminee, client, region: "IDF", catalogue, stock, date, equipementId: "EQ-X" });
  assert.equal(r.devis.total_ht, 79 + 92);
});

test("visite de retour : seulement si on l'indique, jamais déduite du statut", () => {
  const client = clients.find((c) => !c.contrat)!;
  const sansIndication = traiter({ feedback: { ...terminee, statut: "a_revenir" }, client, region: "IDF", catalogue, stock, date });
  assert.equal(sansIndication.devis.total_ht, 79 + 92);
  const avecIndication = traiter({ feedback: terminee, client, region: "IDF", catalogue, stock, date, visiteDeRetour: true });
  assert.equal(avecIndication.devis.total_ht, 92);
});

test("plus de six semaines après l'intervention : pas de facture", () => {
  const client = clients.find((c) => !c.contrat)!;
  const il = new Date(date.getTime() - 50 * 24 * 60 * 60 * 1000);
  const r = traiter({ feedback: terminee, client, region: "IDF", catalogue, stock, date, dateIntervention: il });
  assert.equal(r.facture, null);
  assert.equal(r.hors_delai, true);
});

test("samedi ou astreinte : main-d'œuvre majorée de 50 %", () => {
  const client = clients.find((c) => !c.contrat)!;
  const r = traiter({ feedback: terminee, client, region: "IDF", catalogue, stock, date, samediOuAstreinte: true });
  assert.equal(r.devis.total_ht, 79 + 138);
});

test("site fermé : aucun montant calculé", () => {
  const client = clients.find((c) => !c.contrat)!;
  const r = traiter({ feedback: { ...terminee, statut: "client_ferme" }, client, region: "IDF", catalogue, stock, date });
  assert.equal(r.devis.total_ht, 0);
  assert.equal(r.facture, null);
});

test("sûreté : une pièce non reconnue fait baisser le taux et le contrôle est signalé", () => {
  const client = clients.find((c) => !c.contrat)!;
  const bon = { statut: "terminee_facturable" as const, duree_minutes: 75, pieces: [{ ref: "VEVAP-POL-100", quantite: 1 }], pieces_manquantes: [], notes: "" };
  const mauvais = { ...bon, pieces_manquantes: ["Référence inconnue : XYZ-999"] };
  const sBon = traiter({ feedback: bon, client, region: "IDF", catalogue, stock, date, equipementId: "EQ-100040" }).surete;
  const sMauvais = traiter({ feedback: mauvais, client, region: "IDF", catalogue, stock, date, equipementId: "EQ-100040" }).surete;
  assert.equal(sBon.score, 100);
  assert.ok(sMauvais.score < 100);
  assert.equal(sMauvais.controles.find((c) => c.libelle.startsWith("Toutes les pièces"))?.ok, false);
});

test("sûreté : une pièce à commander ou une absence de 10 min ne font pas baisser le taux", () => {
  const client = clients.find((c) => !c.contrat)!;
  const reprise = { statut: "a_revenir" as const, duree_minutes: 40, pieces: [], pieces_manquantes: ["moteur de ventilateur EC"], notes: "" };
  const absence = { statut: "client_absent" as const, duree_minutes: 10, pieces: [], pieces_manquantes: [], notes: "" };
  assert.equal(traiter({ feedback: reprise, client, region: "IDF", catalogue, stock, date }).surete.score, 100);
  assert.equal(traiter({ feedback: absence, client, region: "IDF", catalogue, stock, date }).surete.score, 100);
});
