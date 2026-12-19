// Scénario de démo : pompe manquante (question puis revisite J+2), puis réparation (clôture, stock, facture).
import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquer, etatInitial, interpreter } from "../src/lib/demo-agent";

test("pompe manquante sans référence : l'agent pose une question, sans rien créer", () => {
  const { etat, resultat } = interpreter("Pompe manquante, il faut la commander.", etatInitial());
  assert.ok(resultat.question);
  assert.equal(etat.interventions.filter((i) => i.id.startsWith("revisite-")).length, 0);
});

test("réponse à la question : revisite à J+2 pour Cédric avec les tâches", () => {
  let { etat } = interpreter("Pompe manquante, il faut la commander.", etatInitial());
  const r = interpreter("", etat, "POMPE-POL-100");
  etat = r.etat;
  const revisite = etat.interventions.find((i) => i.id.startsWith("revisite-"));
  assert.ok(revisite);
  assert.equal(revisite.taches.length, 3);
  assert.ok(r.resultat.changements.some((c) => c.includes("J+2")));
});

test("pompe citée avec sa référence : revisite directe", () => {
  const { etat } = interpreter("Pompe POMPE-POL-100 manquante sur place.", etatInitial());
  assert.equal(etat.interventions.filter((i) => i.id.startsWith("revisite-")).length, 1);
});

test("réparation : tâches cochées, intervention close, stock baissé, facture envoyée", () => {
  let { etat } = interpreter("Pompe POMPE-POL-100 manquante.", etatInitial());
  const stockAvant = etat.stock["POMPE-POL-100"];
  const r = interpreter("Chez Pausa Café à Issy, pompe changée, aucune autre pièce, 1 heure sur place, pas besoin de repasser.", etat);
  etat = r.etat;
  const revisite = etat.interventions.find((i) => i.id.startsWith("revisite-"))!;
  assert.equal(revisite.statut, "terminee");
  assert.ok(revisite.taches.every((t) => t.fait));
  assert.equal(etat.stock["POMPE-POL-100"], stockAvant - 1);
  const nouvelles = etat.boite.filter((d) => d.id === revisite.id);
  assert.equal(nouvelles.length, 1);
  assert.equal(nouvelles[0].envoi, null); // à valider : l envoi reste une action du gestionnaire
  assert.ok((nouvelles[0].facture?.total_ttc ?? 0) > 0);
});

test("compte rendu sans action : rien ne bouge", () => {
  const avant = etatInitial();
  const { etat, resultat } = interpreter("Tout va bien, rien à signaler.", avant);
  assert.equal(resultat.changements.length, 0);
  assert.equal(etat.interventions.length, avant.interventions.length);
});

test("fin d'intervention sans revisite : une facture est prête, en tête de la gestion", () => {
  const avant = etatInitial();
  const { etat } = interpreter("J'ai fini chez Pausa Café à Issy : condenseur nettoyé, aucune pièce, 45 minutes, pas besoin de repasser.", avant);
  assert.equal(etat.boite.length, avant.boite.length + 1);
  assert.equal(etat.boite[0].envoi, null);
  assert.ok(etat.boite[0].facture);
  assert.ok(etat.boite[0].brouillon?.client.destinataire.includes("@"));
});

test("panne non résolue : ni clôture ni facture", () => {
  const avant = etatInitial();
  const { etat } = interpreter("La machine ne fonctionne toujours pas.", avant);
  assert.equal(etat.boite.length, avant.boite.length);
});

test("« j'ai terminé » seul : l'agent demande toutes les informations, puis clôt à la réponse", () => {
  const avant = etatInitial();
  const premier = interpreter("J'ai terminé.", avant);
  const question = premier.resultat.question;
  assert.ok(question && question.choix.length === 0);
  for (const attendu of ["nom du client", "localisation", "intervention", "pièces", "durée", "repasser"]) assert.ok(question.texte.includes(attendu), attendu);
  assert.equal(premier.etat.boite.length, avant.boite.length);
  const second = interpreter("J'ai terminé.\nClient Pausa Café à Issy, condenseur nettoyé, aucune pièce, 45 minutes, pas besoin de repasser.", premier.etat);
  assert.equal(second.resultat.question, null);
  assert.equal(second.etat.boite.length, avant.boite.length + 1);
});

test("le modèle ne voit rien à faire : « J’ai terminé » déclenche quand même la demande de précisions", () => {
  const vide = { message: "", question: null, creer_revisite: false, revisite_jours: 2, revisite_creneau: "09:00", piece_ref: null, taches: [], cloturer_revisite: false, facture: false };
  const { resultat } = appliquer(etatInitial(), "J’ai terminé.", vide, "ia");
  assert.ok(resultat.question?.texte.includes("nom du client"));
});

const sansIA = { message: "", question: null, creer_revisite: false, revisite_jours: 2, revisite_creneau: "09:00", piece_ref: null, taches: [], cloturer_revisite: false, facture: false };
const PANTIN = "Chez Pausa Café à Pantin, j'ai contrôlé la chambre froide, aucune pièce posée, 30 minutes sur place, il faut repasser dimanche à 14h.";

test("samedi à 16 h : le compte rendu clôt l'astreinte en cours et crée le retour dimanche à 14 h", () => {
  const { etat } = appliquer(etatInitial(), PANTIN, sansIA, "ia", undefined, new Date("2026-12-19T15:00:00Z"));
  const close = etat.interventions.find((i) => i.id === "agenda-2026-12-19-12:00");
  assert.equal(close?.statut, "terminee");
  assert.equal(close?.retard_minutes, 0);
  const retour = etat.interventions.find((i) => i.id.startsWith("revisite-"));
  assert.equal(retour?.jour, "2026-12-20");
  assert.equal(retour?.creneau, "14:00");
  assert.equal(etat.recu?.nouvelle, retour?.id);
});

test("envoi après la fin prévue : le retard est compté depuis 18 h", () => {
  const { etat } = appliquer(etatInitial(), PANTIN, sansIA, "ia", undefined, new Date("2026-12-19T18:20:00Z"));
  assert.equal(etat.interventions.find((i) => i.id === "agenda-2026-12-19-12:00")?.retard_minutes, 80);
});

test("« on peut facturer » : la facture est créée même s'il faut repasser", () => {
  const texte = "Chez Fournil Morand à Ivry, j'ai changé la pompe de vidange de la machine à glaçons qu'on peut facturer, 1 heure sur place, il faut repasser demain à 14h.";
  const { resultat } = appliquer(etatInitial(), texte, sansIA, "ia", undefined, new Date("2026-12-19T15:00:00Z"));
  assert.ok(resultat.changements.some((c) => c.startsWith("Facture ") && c.includes("205,20")));
  assert.ok(resultat.changements.some((c) => c.startsWith("Retour créé le 20/12/2026")));
});

test("« on ne peut pas facturer » : rien n'est facturé avant le retour", () => {
  const texte = PANTIN + " On ne peut pas facturer.";
  const { resultat } = appliquer(etatInitial(), texte, sansIA, "ia", undefined, new Date("2026-12-19T15:00:00Z"));
  assert.ok(resultat.changements.includes("Pas de facture pour cette intervention (règles du gestionnaire)"));
});
