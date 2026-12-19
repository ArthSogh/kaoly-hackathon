// Tests du brouillon de facture éditable. Lancer : npx --yes tsx --test tests/facture-edition.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { brouillonDepuis, champsModifies, totaux, versDevis } from "../src/lib/facture-edition";

const base = () =>
  brouillonDepuis({
    numero: "FA2026-000001",
    date: "2026-12-19",
    client: { raison: "Pausa Café Test", adresse: "1 rue Test", reference: "CLI-10008" },
    lignes: [
      { libelle: "Déplacement", quantite: 1, prix_unitaire_ht: 79, total_ht: 79, motif: "" },
      { libelle: "Main-d'œuvre", quantite: 1.5, prix_unitaire_ht: 92, total_ht: 138, motif: "" },
    ],
    mail: { objet: "Objet", corps: "Corps" },
  });

test("pré-saisie : TVA 20 %, destinataire fictif, totaux corrects", () => {
  const b = base();
  assert.equal(b.tva_taux, 20);
  assert.equal(b.client.destinataire, "comptabilite.cli-10008@client.example");
  assert.deepEqual(totaux(b), { ht: 217, tva: 43.4, ttc: 260.4 });
});

test("modifier le taux de TVA recalcule les totaux", () => {
  const b = base();
  b.tva_taux = 10;
  assert.deepEqual(totaux(b), { ht: 217, tva: 21.7, ttc: 238.7 });
});

test("une quantité modifiée change le montant de la ligne et le total", () => {
  const b = base();
  b.lignes[1].quantite = 2;
  assert.equal(totaux(b).ht, 79 + 2 * 92);
  assert.equal(versDevis(b).lignes[1].total_ht, 184);
});

test("les champs modifiés à la main sont détectés", () => {
  const original = base();
  const saisi = base();
  saisi.emetteur.siret = "999 999 999 00099";
  saisi.lignes[0].prix_unitaire_ht = 85;
  saisi.client.destinataire = "autre@client.example";
  assert.deepEqual(champsModifies(original, saisi), ["emetteur", "client", "lignes"]);
  assert.deepEqual(champsModifies(original, base()), []);
});
