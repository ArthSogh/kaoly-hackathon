// Démo hackathon : un compte rendu (texte) fait agir l'agent sur l'agenda, le stock et la facturation.
// Un seul état partagé côté serveur : le téléphone et le PC le voient en même temps.
// Chaîne : transcription (Whisper, dans le navigateur) -> décision (Claude Haiku, côté serveur,
// repli par règles si la clé est absente) -> application de la décision à l'état partagé.
// La facturation passe par le moteur de règles du gestionnaire (traiter, src/lib/post-intervention.ts).
// Données fictives.
import stockJson from "@/demo-data/stock.json";
import catalogueJson from "@/demo-data/catalogue.json";
import clientsJson from "@/demo-data/clients.json";
import facturesDemoJson from "@/demo-data/factures-demo.json";
import { ajouterJours, jourLocal } from "./agenda";
import { traiter, type Catalogue, type Client } from "./post-intervention";
import type { LigneFacture } from "./pricing";

export const TECHNICIENS = ["Enzo", "Cédric", "Nadia"] as const;
export type Technicien = (typeof TECHNICIENS)[number];

// Site de la démo : contrat Confort actif (règles de contrat et de tarif du gestionnaire).
const CLIENT_DEMO = "CLI-10011";

export type Tache = { id: string; texte: string; fait: boolean };
export type Intervention = {
  id: string;
  titre: string;
  technicien: Technicien;
  jour: string; // AAAA-MM-JJ
  creneau: string; // HH:MM
  statut: "a_faire" | "terminee";
  urgent: boolean;
  piece_ref: string | null;
  taches: Tache[];
  compte_rendu: string[];
};

// Une facture, avec le cycle de la logique du gestionnaire : à valider, envoyée, relancée, payée.
export type CycleFacture = { etat: "envoyee" | "relance" | "payee"; nb_relances: number; maj: string };
export type Facture = {
  numero: string;
  recu_le: string; // ISO : date de l'intervention
  date: string; // ISO : date de la facture
  site: string;
  client_ref: string;
  intervention_id: string;
  lignes: LigneFacture[];
  total_ht: number;
  tva: number;
  total_ttc: number;
  surete: number;
  envoi: string | null; // ISO : date d'envoi, null = pas encore envoyée
  cycle: CycleFacture | null;
};
export type ActionFacture = "envoyer" | "relancer" | "paye";

export type Entree = { id: number; heure: string; texte: string };
export type Choix = { ref: string; libelle: string };
export type Question = { texte: string; choix: Choix[] };
export type Etat = {
  interventions: Intervention[];
  factures: Facture[];
  journal: Entree[];
  stock: Record<string, number>; // stock total par référence (pompes)
  attente: { question: Question; texte: string } | null; // question posée au technicien, en attente de sa réponse
  compteur: number;
};

// Ce que décide l'agent (Claude Haiku, ou les règles de secours). Le code applique, il ne décide pas.
export type Decision = {
  message: string;
  question: Question | null; // demander une précision au technicien
  creer_revisite: boolean;
  revisite_jours: number; // J+N
  revisite_creneau: string; // HH:MM
  piece_ref: string | null; // pompe à prendre au stock pour la revisite
  taches: string[];
  cloturer_revisite: boolean; // la réparation est faite : cocher les tâches, clore, retirer la pièce du stock
  facture: boolean;
};
export type Resultat = { message: string; changements: string[]; question: Question | null; source: "claude" | "regles" };

const CATALOGUE = catalogueJson as Catalogue;
const STOCK = stockJson as { ref: string; stock_gennevilliers: number; stock_venissieux: number }[];
const CLIENTS = clientsJson as unknown as Client[];
const FACTURES_DEMO = facturesDemoJson as Facture[];
export const POMPES = CATALOGUE.filter((p) => /^POMPE-/.test(p.ref)).map((p) => ({ ref: p.ref, libelle: p.libelle }));

const heure = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function ajouterEntree(e: Etat, texte: string): Etat {
  const n = e.compteur + 1;
  return { ...e, compteur: n, journal: [...e.journal, { id: n, heure: heure(), texte }].slice(-30) };
}

// État de départ : l'appel de Nadia a déjà créé la tâche urgente pour Enzo, l'agenda de Cédric est préparé,
// et les quatre factures fictives déjà enregistrées sont là.
export function etatInitial(): Etat {
  const aujourdhui = jourLocal(new Date());
  const stock: Record<string, number> = {};
  for (const p of POMPES) {
    const s = STOCK.find((x) => x.ref === p.ref);
    stock[p.ref] = s ? s.stock_gennevilliers + s.stock_venissieux : 0;
  }
  const etat: Etat = {
    interventions: [
      {
        id: "urgence-enzo",
        titre: "Panne : machine à glaçons",
        technicien: "Enzo",
        jour: aujourdhui,
        creneau: "09:00",
        statut: "a_faire",
        urgent: true,
        piece_ref: null,
        taches: [{ id: "t1", texte: "Diagnostiquer la panne", fait: false }],
        compte_rendu: [],
      },
      {
        id: "cedric-preventive",
        titre: "Préventive : Pausa Café Issy",
        technicien: "Cédric",
        jour: ajouterJours(aujourdhui, 1),
        creneau: "09:30",
        statut: "a_faire",
        urgent: false,
        piece_ref: null,
        taches: [
          { id: "p1", texte: "Nettoyer le condenseur", fait: false },
          { id: "p2", texte: "Contrôler la pression", fait: false },
        ],
        compte_rendu: [],
      },
      {
        id: "cedric-controle",
        titre: "Contrôle : Pausa Café Issy",
        technicien: "Cédric",
        jour: ajouterJours(aujourdhui, 3),
        creneau: "14:00",
        statut: "a_faire",
        urgent: false,
        piece_ref: null,
        taches: [{ id: "c1", texte: "Contrôler l'étanchéité", fait: false }],
        compte_rendu: [],
      },
    ],
    factures: FACTURES_DEMO.map((f) => ({ ...f })),
    journal: [],
    stock,
    attente: null,
    compteur: 0,
  };
  return ajouterEntree(etat, "Appel de Nadia : « machine à glaçons en panne ». Tâche urgente créée et attribuée à Enzo.");
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export const libellePompe = (ref: string) => POMPES.find((p) => p.ref === ref)?.libelle ?? ref;

// Libellé du statut, comme dans le tableau de gestion (libelleCycle).
export function libelleFacture(f: Facture): string {
  if (!f.cycle) return f.envoi ? "Envoyée" : "À valider";
  if (f.cycle.etat === "payee") return "Payée";
  if (f.cycle.etat === "relance") return `Relance ${f.cycle.nb_relances} envoyée`;
  return "Envoyée";
}

// Décision de secours : mêmes cas que la démo, en règles lisibles (utilisée sans clé API).
export function decisionParRegles(texte: string, etat: Etat, reponse?: string): Decision {
  const vide: Decision = {
    message: "",
    question: null,
    creer_revisite: false,
    revisite_jours: 2,
    revisite_creneau: "09:00",
    piece_ref: null,
    taches: [],
    cloturer_revisite: false,
    facture: false,
  };
  if (reponse !== undefined && etat.attente) {
    const choix = etat.attente.question.choix.find((c) => c.ref === reponse);
    if (!choix) return { ...vide, message: "Référence inconnue." };
    return { ...vide, message: "C'est noté, la revisite est planifiée.", creer_revisite: true, piece_ref: choix.ref, taches: tachesRevisite(choix.ref) };
  }
  const t = norm(texte);
  if (/pompe/.test(t) && /(manqu|pas en stock|pas dispo|absente|commander)/.test(t) && !/(changee|remplacee|posee|installee)/.test(t)) {
    const refs = POMPES.filter((p) => t.includes(norm(p.ref))).map((p) => p.ref);
    if (refs.length === 0) {
      const choix = POMPES.slice(0, 3).map((p) => ({ ref: p.ref, libelle: p.libelle }));
      return { ...vide, message: "Une question avant de planifier la revisite.", question: { texte: "Quelle pompe manquait ?", choix } };
    }
    return { ...vide, message: "Revisite planifiée.", creer_revisite: true, piece_ref: refs[0], taches: tachesRevisite(refs[0]) };
  }
  if (/(piece changee|changee|remplacee|reparee|refait des glacons|fonctionne|termine)/.test(t)) {
    return { ...vide, message: "Intervention close, facture envoyée.", cloturer_revisite: true, facture: true };
  }
  return { ...vide, message: "Je n'ai pas identifié d'action à partir de ce compte rendu." };
}

export function tachesRevisite(ref: string): string[] {
  return [`Prendre au stock : ${libellePompe(ref)}`, "Réparer la machine à glaçons", "Compléter le compte rendu"];
}

// Facture d'une intervention close, calculée par le moteur de règles du gestionnaire (contrat, tarif, TVA, numéro).
function facturer(etat: Etat, ref: string, intervention: Intervention): { facture: Facture | null; surete: number } {
  const client = CLIENTS.find((c) => c.client_ref === CLIENT_DEMO);
  if (!client) return { facture: null, surete: 0 };
  const maintenant = new Date();
  const r = traiter({
    feedback: {
      statut: "terminee_facturable",
      duree_minutes: 90,
      pieces: [{ ref, quantite: 1 }],
      pieces_manquantes: [],
      notes: intervention.compte_rendu.at(-1) ?? "",
    },
    client,
    region: "IDF",
    catalogue: CATALOGUE,
    stock: [],
    date: maintenant,
    visiteDeRetour: true, // c'est la revisite déjà planifiée
  });
  if (!r.facture) return { facture: null, surete: r.surete.score };
  return {
    surete: r.surete.score,
    facture: {
      numero: r.facture.numero,
      recu_le: maintenant.toISOString(),
      date: r.facture.date_facture,
      site: client.raison_sociale,
      client_ref: client.client_ref,
      intervention_id: intervention.id,
      lignes: r.facture.lignes,
      total_ht: r.facture.total_ht,
      tva: Math.round((r.facture.total_ttc - r.facture.total_ht) * 100) / 100,
      total_ttc: r.facture.total_ttc,
      surete: r.surete.score,
      envoi: maintenant.toISOString(), // envoyée automatiquement : pas de validation humaine dans la démo
      cycle: { etat: "envoyee", nb_relances: 0, maj: maintenant.toISOString() },
    },
  };
}

const euros = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

// Applique une décision à l'état partagé. Retourne le nouvel état et ce qui doit apparaître à l'écran.
export function appliquer(etat: Etat, texte: string, decision: Decision, source: "claude" | "regles", reponse?: string): { etat: Etat; resultat: Resultat } {
  const aucun: Resultat = { message: decision.message, changements: [], question: null, source };

  // Question : on la pose et on attend la réponse du technicien.
  if (decision.question && !(reponse !== undefined && etat.attente)) {
    const apres = ajouterEntree({ ...etat, attente: { question: decision.question, texte } }, "Agent : précision demandée au technicien.");
    return { etat: apres, resultat: { ...aucun, question: decision.question } };
  }

  // Clôture : la revisite ouverte passe en terminée, les tâches sont cochées, la pièce sort du stock, la facture part.
  if (decision.cloturer_revisite) {
    const ouverte = etat.interventions.find((i) => i.technicien === "Cédric" && i.statut === "a_faire" && i.piece_ref);
    if (!ouverte) return { etat, resultat: { ...aucun, message: "Aucune revisite ouverte à clôturer." } };
    const ref = ouverte.piece_ref as string;
    const cloturee: Intervention = { ...ouverte, statut: "terminee", taches: ouverte.taches.map((x) => ({ ...x, fait: true })), compte_rendu: [...ouverte.compte_rendu, texte.trim()] };
    const stock = { ...etat.stock, [ref]: Math.max(0, (etat.stock[ref] ?? 0) - 1) };
    const interventions = etat.interventions.map((i) => (i.id === ouverte.id ? cloturee : i));
    const { facture, surete } = facturer(etat, ref, cloturee);
    let apres: Etat = { ...etat, interventions, stock, factures: facture ? [...etat.factures, facture] : etat.factures, attente: null };
    const changements = [
      "Tâches cochées, intervention close",
      `Stock : ${libellePompe(ref)} retirée (1 pièce)`,
    ];
    if (facture) {
      apres = ajouterEntree(apres, `Cédric : ${libellePompe(ref)} changée. Intervention close, facture ${facture.numero} envoyée (${euros(facture.total_ttc)} TTC, sûreté ${surete} %).`);
      changements.push(`Facture ${facture.numero} envoyée : ${euros(facture.total_ttc)} TTC, en attente de paiement`);
    } else {
      apres = ajouterEntree(apres, `Cédric : ${libellePompe(ref)} changée. Intervention close, pas de facture (règles du gestionnaire).`);
      changements.push("Pas de facture pour cette intervention (règles du gestionnaire)");
    }
    return { etat: apres, resultat: { ...aucun, changements } };
  }

  // Revisite : créée à J+N pour Cédric, avec les tâches.
  if (decision.creer_revisite && decision.piece_ref) {
    const n = etat.compteur + 1;
    const jour = ajouterJours(jourLocal(new Date()), Math.min(Math.max(decision.revisite_jours, 1), 14));
    const creneau = /^([01]\d|2[0-3]):[0-5]\d$/.test(decision.revisite_creneau) ? decision.revisite_creneau : "09:00";
    const taches = (decision.taches.length > 0 ? decision.taches : tachesRevisite(decision.piece_ref)).slice(0, 6);
    const intervention: Intervention = {
      id: `revisite-${n}`,
      titre: "Revisite : machine à glaçons",
      technicien: "Cédric",
      jour,
      creneau,
      statut: "a_faire",
      urgent: false,
      piece_ref: decision.piece_ref,
      taches: taches.map((texteTache, i) => ({ id: `r${n}-${i}`, texte: texteTache, fait: false })),
      compte_rendu: [],
    };
    let apres: Etat = { ...etat, compteur: n, interventions: [...etat.interventions, intervention], attente: null };
    apres = ajouterEntree(apres, `Enzo : ${libellePompe(decision.piece_ref)} manquante. Revisite créée pour Cédric le ${jour.split("-").reverse().join("/")} à ${creneau}.`);
    const changements = [`Revisite créée pour Cédric le ${jour.split("-").reverse().join("/")} à ${creneau} (J+${decision.revisite_jours})`, ...taches.map((x) => `Tâche : ${x}`)];
    return { etat: apres, resultat: { message: decision.message || "Revisite planifiée.", changements, question: null, source } };
  }

  // Rien d'actionnable : on le journalise, l'agenda ne bouge pas.
  const apres = ajouterEntree(etat, `Compte rendu sans action sur l'agenda : « ${texte.trim().slice(0, 80)} »`);
  return { etat: { ...apres, attente: null }, resultat: aucun };
}

// Actions du gestionnaire sur une facture : envoyer, relancer, marquer payée (même cycle que la gestion).
export function actionFacture(etat: Etat, numero: string, action: ActionFacture): { etat: Etat | null; erreur?: string } {
  const f = etat.factures.find((x) => x.numero === numero);
  if (!f) return { etat: null, erreur: "Facture introuvable." };
  const maintenant = new Date().toISOString();
  const nb = f.cycle?.nb_relances ?? 0;
  let maj: Facture;
  if (action === "envoyer") {
    if (f.envoi) return { etat: null, erreur: "Facture déjà envoyée." };
    maj = { ...f, envoi: maintenant, cycle: { etat: "envoyee", nb_relances: 0, maj: maintenant } };
  } else {
    if (!f.envoi || f.cycle?.etat === "payee") return { etat: null, erreur: "Action impossible sur cette facture." };
    maj = action === "relancer" ? { ...f, cycle: { etat: "relance", nb_relances: nb + 1, maj: maintenant } } : { ...f, cycle: { etat: "payee", nb_relances: nb, maj: maintenant } };
  }
  const apres = ajouterEntree(
    { ...etat, factures: etat.factures.map((x) => (x.numero === numero ? maj : x)) },
    `Facture ${numero} : ${libelleFacture(maj)}.`,
  );
  return { etat: apres };
}

// Chemin complet hors ligne (règles) : utilisé par les tests et en secours.
export function interpreter(texte: string, etat: Etat, reponse?: string): { etat: Etat; resultat: Resultat } {
  const source = texte === "" && reponse !== undefined ? etat.attente?.texte ?? "" : texte;
  return appliquer(etat, source, decisionParRegles(source, etat, reponse), "regles", reponse);
}

// Stockage en mémoire du serveur (survit au rechargement à chaud en développement).
const g = globalThis as unknown as { __demoEtat?: Etat };
export function lireEtat(): Etat {
  if (!g.__demoEtat) g.__demoEtat = etatInitial();
  return g.__demoEtat;
}
export function ecrireEtat(e: Etat) {
  g.__demoEtat = e;
}
export function reinitialiser(): Etat {
  g.__demoEtat = etatInitial();
  return g.__demoEtat;
}
