import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aCommander,
  appliquerReceptions,
  creerCommande,
  enCommande,
  historique7Jours,
  prochainNumero,
  quantiteRestante,
  receptionner,
  type Commande,
  type Mouvement,
} from "../src/lib/stock-pilotage";
import type { Stock } from "../src/lib/post-intervention";

const AUJOURDHUI = "2026-12-19";

test("historique : valeur en fin de chaque jour, le dernier est le stock actuel", () => {
  const mouvements: Mouvement[] = [
    { id: "a", jour: "2026-12-19", ref: "R", delta: -2, origine: "cr", reference: "CR" },
    { id: "b", jour: "2026-12-17", ref: "R", delta: 5, origine: "commande", reference: "Commande n°1" },
    { id: "c", jour: "2026-12-17", ref: "AUTRE", delta: -9, origine: "cr", reference: "CR" },
  ];
  // Stock actuel 10 : après la consommation d'aujourd'hui, il était de 12.
  const h = historique7Jours(10, mouvements, "R", AUJOURDHUI);
  assert.equal(h.length, 7);
  assert.equal(h[6], 10); // 19/12
  assert.equal(h[5], 12); // 18/12
  assert.equal(h[4], 12); // 17/12 : la réception du 17 est déjà comptée
  assert.equal(h[3], 7); // 16/12 : avant la réception de 5
});

test("objectif : quantité à commander = écart moins ce qui est déjà en commande", () => {
  const commandes: Commande[] = [{ numero: 1, jour: "2026-12-18", lignes: [{ ref: "R", libelle: "x", quantite_demandee: 3, quantite_recue: 1 }] }];
  assert.equal(enCommande(commandes, "R"), 2);
  assert.equal(aCommander(5, 2, commandes, "R"), 1); // écart 3, moins 2 en commande
  assert.equal(aCommander(5, 9, commandes, "R"), 0); // au-dessus de l'objectif
});

test("commande : numéro suivant, lignes vides ignorées, rien créé sans ligne utile", () => {
  let c = creerCommande([], [{ ref: "A", libelle: "a", quantite: 2 }, { ref: "B", libelle: "b", quantite: 0 }], AUJOURDHUI);
  assert.equal(c.length, 1);
  assert.equal(c[0].numero, 1);
  assert.equal(c[0].lignes.length, 1);
  c = creerCommande(c, [{ ref: "C", libelle: "c", quantite: 0 }], AUJOURDHUI);
  assert.equal(c.length, 1);
  assert.equal(prochainNumero(c), 2);
});

test("réception : saisie plafonnée au reste dû, réception partielle laisse la commande ouverte", () => {
  const commandes = creerCommande([], [{ ref: "A", libelle: "a", quantite: 5 }], AUJOURDHUI);
  const r1 = receptionner(commandes, 1, { A: 3 }, AUJOURDHUI, "t1");
  assert.equal(r1.mouvements.length, 1);
  assert.equal(r1.mouvements[0].delta, 3);
  assert.equal(quantiteRestante(r1.commandes[0].lignes[0]), 2);
  const r2 = receptionner(r1.commandes, 1, { A: 99 }, AUJOURDHUI, "t2");
  assert.equal(r2.mouvements[0].delta, 2); // plafonné au reste
  assert.equal(quantiteRestante(r2.commandes[0].lignes[0]), 0);
});

test("stock : les réceptions augmentent le site de Gennevilliers", () => {
  const stock: Stock = [{ ref: "A", stock_gennevilliers: 1, stock_venissieux: 4, seuil_reappro: 2 }];
  const apres = appliquerReceptions(stock, [{ id: "x", jour: AUJOURDHUI, ref: "A", delta: 3, origine: "commande", reference: "Commande n°1" }]);
  assert.equal(apres[0].stock_gennevilliers, 4);
  assert.equal(apres[0].stock_venissieux, 4);
});
