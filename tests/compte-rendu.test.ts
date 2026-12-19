// Tests des champs obligatoires du compte rendu. Lancer : npx --yes tsx --test tests/compte-rendu.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { COMPTE_VIDE, champsManquants, fusionner, type Compte } from "../src/lib/compte-rendu";

const complet: Compte = {
  ...COMPTE_VIDE,
  lieu_ref: "CLI-10008",
  duree_minutes: 75,
  statut: "terminee_facturable",
  pieces: [{ ref: "VEVAP-POL-100", quantite: 1 }],
};

test("un compte rendu complet n'a aucun champ manquant", () => {
  assert.deepEqual(champsManquants(complet), []);
});

test("rien dicté : tous les champs de base sont manquants", () => {
  assert.deepEqual(champsManquants(COMPTE_VIDE), ["lieu", "duree", "statut"]);
});

test("terminé sans pièce : il faut des pièces ou dire qu'il n'y en a pas", () => {
  const sans = { ...complet, pieces: [] };
  assert.deepEqual(champsManquants(sans), ["pieces"]);
  assert.deepEqual(champsManquants({ ...sans, aucune_piece: true }), []);
});

test("à revenir : les pièces manquantes deviennent obligatoires", () => {
  const reprise: Compte = { ...complet, statut: "a_revenir", pieces: [] };
  assert.deepEqual(champsManquants(reprise), ["pieces_manquantes"]);
  assert.deepEqual(champsManquants({ ...reprise, pieces_manquantes: ["moteur EC"] }), []);
});

test("le complément ajoute les pièces sans effacer ce qui était déjà renseigné", () => {
  const debut: Compte = { ...COMPTE_VIDE, lieu_ref: "CLI-10008", statut: "terminee_facturable", pieces: [{ ref: "A", quantite: 1 }] };
  const complement: Compte = { ...COMPTE_VIDE, duree_minutes: 45, pieces: [{ ref: "B", quantite: 2 }] };
  const fusion = fusionner(debut, complement);
  assert.equal(fusion.lieu_ref, "CLI-10008");
  assert.equal(fusion.duree_minutes, 45);
  assert.deepEqual(fusion.pieces.map((p) => p.ref), ["A", "B"]);
});
