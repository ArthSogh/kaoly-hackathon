// Tests de la lecture locale des dictées (secours sans clé API).
import { test } from "node:test";
import assert from "node:assert/strict";
import clientsJson from "../src/demo-data/clients.json";
import catalogueJson from "../src/demo-data/catalogue.json";
import { extraireLocalement } from "../src/lib/extraction-locale";

const sites = (clientsJson as unknown as { client_ref: string; raison_sociale: string; ville: string }[]).map((c) => ({
  client_ref: c.client_ref,
  raison_sociale: c.raison_sociale,
  ville: c.ville,
}));
const catalogue = catalogueJson as { ref: string; libelle: string }[];
const villeDe = (ref: string) => sites.find((s) => s.client_ref === ref)!.ville;

test("intervention terminée : site, durée, heure de fin", () => {
  const c = extraireLocalement(`À ${villeDe("CLI-10011")}, remplacement fait, j'ai passé 45 minutes, c'est terminé à 10h30.`, sites, catalogue);
  assert.equal(c.lieu_ref, null); // trois sites "Pausa Café Issy" : le technicien précise par la planification
  assert.equal(c.statut, "terminee_facturable");
  assert.equal(c.duree_minutes, 45);
  assert.equal(c.heure_fin, "10:30");
});

test("pas pu finir, pièce à commander : revenir dans deux jours", () => {
  const c = extraireLocalement(
    `Fournil Morand Saint-Ouen-sur-Seine. Je n'ai pas pu finir. Il faut un moteur de ventilateur, il est à commander. Il faudra revenir dans deux jours. J'ai passé 40 minutes.`,
    sites,
    catalogue,
  );
  assert.equal(c.lieu_ref, "CLI-10128");
  assert.equal(c.statut, "a_revenir");
  assert.equal(c.duree_minutes, 40);
  assert.equal(c.revisite_jours, 2);
  assert.equal(c.pieces_manquantes.length, 1);
});

test("client absent", () => {
  const c = extraireLocalement(`${villeDe("CLI-10012")}, personne n'a ouvert.`, sites, catalogue);
  assert.equal(c.lieu_ref, "CLI-10012");
  assert.equal(c.statut, "client_absent");
});

test("site fermé", () => {
  const c = extraireLocalement(`${villeDe("CLI-10026")} : site fermé, impossible d'entrer.`, sites, catalogue);
  assert.equal(c.statut, "client_ferme");
});

test("une heure et demie, aucune pièce, terminé", () => {
  const c = extraireLocalement("Une heure et demie sur place, aucune pièce posée, c'est fini.", sites, catalogue);
  assert.equal(c.duree_minutes, 90);
  assert.equal(c.aucune_piece, true);
  assert.equal(c.statut, "terminee_facturable");
  assert.equal(c.heure_fin, null);
});

test("pièce citée par sa référence", () => {
  const c = extraireLocalement("Compresseur COMP-POL-100 posé, terminé.", sites, catalogue);
  assert.deepEqual(c.pieces, [{ ref: "COMP-POL-100", quantite: 1 }]);
});

test("ville seule ambiguë (trois sites à Saint-Ouen) : le lieu reste vide", () => {
  const c = extraireLocalement(`${villeDe("CLI-10008")}, pas pu finir.`, sites, catalogue);
  assert.equal(c.lieu_ref, null);
});

test("pièces : une référence exacte, pas ses voisines (CONDO-UNI-100 n'entraîne pas CONDO-UNI-107)", () => {
  const c = extraireLocalement("J'ai remplacé le condensateur CONDO-UNI-100 et la sonde SONDE-UNI-100.", sites, catalogue);
  const refs = c.pieces.map((p) => p.ref).sort();
  assert.deepEqual(refs, ["CONDO-UNI-100", "SONDE-UNI-100"]);
});
