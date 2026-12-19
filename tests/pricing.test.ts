// Tests du moteur de facturation. Lancer : node --test tests/pricing.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { devis, type EntreeDevis } from "../src/lib/pricing";

const base: EntreeDevis = {
  region: "IDF",
  formule: null,
  minutesSurSite: 45,
  pieces: [],
  visiteDeRetour: false,
  clientAbsent: false,
};

test("hors contrat : déplacement 79 et main-d'œuvre d'une heure minimum à 92", () => {
  const d = devis(base);
  assert.equal(d.total_ht, 79 + 92);
  assert.equal(d.total_ttc, arrondi(171 * 1.2));
});

test("main-d'œuvre facturée par demi-heure commencée", () => {
  const d = devis({ ...base, minutesSurSite: 95 }); // 95 min -> 120 min
  const main = d.lignes.find((l) => l.libelle.startsWith("Main"));
  assert.equal(main?.total_ht, 184);
});

test("Lyon utilise les tarifs de Lyon", () => {
  const d = devis({ ...base, region: "Lyon" });
  assert.equal(d.total_ht, 69 + 86);
});

test("Confort : déplacement et main-d'œuvre inclus, pièces facturées", () => {
  const d = devis({
    ...base,
    formule: "Confort",
    minutesSurSite: 60,
    pieces: [{ ref: "X", libelle: "Condensateur", quantite: 1, prix_vente_ht: 50 }],
  });
  assert.equal(d.total_ht, 50);
});

test("Essentiel : déplacement inclus, main-d'œuvre et pièces facturées", () => {
  const d = devis({ ...base, formule: "Essentiel", minutesSurSite: 60 });
  assert.equal(d.total_ht, 92);
});

test("Premium : tout est inclus", () => {
  const d = devis({
    ...base,
    formule: "Premium",
    pieces: [{ ref: "X", libelle: "Pièce", quantite: 2, prix_vente_ht: 300 }],
  });
  assert.equal(d.total_ht, 0);
});

test("visite de retour : jamais de déplacement, main-d'œuvre seulement hors contrat", () => {
  const sous = devis({ ...base, formule: "Essentiel", visiteDeRetour: true });
  assert.equal(sous.total_ht, 0);
  const hors = devis({ ...base, visiteDeRetour: true });
  assert.equal(hors.total_ht, 92);
});

test("client absent : hors contrat paie le déplacement, sous contrat rien", () => {
  assert.equal(devis({ ...base, clientAbsent: true }).total_ht, 79);
  assert.equal(devis({ ...base, formule: "Confort", clientAbsent: true }).total_ht, 0);
});

function arrondi(n: number) {
  return Math.round(n * 100) / 100;
}
