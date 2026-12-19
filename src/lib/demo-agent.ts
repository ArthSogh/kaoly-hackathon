// Démo hackathon : un compte rendu (texte) fait agir l'agent sur l'agenda et sur la gestion des factures.
// Un seul état partagé côté serveur : le téléphone et le PC le voient en même temps.
// Chaîne : transcription (Whisper, dans le navigateur) -> décision (Gemini ou Mistral, côté serveur,
// repli par règles si la clé est absente) -> application à l'état partagé.
// La facturation passe par les règles du gestionnaire (traiter), et les dossiers ont le format de la gestion.
// Données fictives.
import stockJson from "@/demo-data/stock.json";
import catalogueJson from "@/demo-data/catalogue.json";
import clientsJson from "@/demo-data/clients.json";
import facturesDemoJson from "@/demo-data/factures-demo.json";
import { compteRendu } from "@/demo-data/comptes-rendus";
import { ajouterJours, jourLocal } from "./agenda";
import { traiter, type Catalogue, type Client } from "./post-intervention";
import type { Intervention as Dossier } from "./boite";
import type { LigneFacture } from "./pricing";
import { COMPTE_VIDE } from "./compte-rendu";
import { brouillonDepuis, type Brouillon } from "./facture-edition";
import { AGENDA_CEDRIC } from "@/demo-data/agenda-cedric";
import { emailFacture } from "./email-facture";
import { dateDite, factureDite, ficheParRegles, finDite, manquants, resumeFiche, trouverClient, type Fiche } from "./fiche";

export const TECHNICIENS = ["Enzo", "Cédric", "Nadia"] as const;
export type Technicien = (typeof TECHNICIENS)[number];

// Site de la démo : contrat Confort actif (règles de contrat et de tarif du gestionnaire).
const CLIENT_DEMO = "CLI-10011";

// Un rendez-vous de l'agenda (agenda des techniciens).
export type Tache = { id: string; texte: string; fait: boolean };
export type Intervention = {
  id: string;
  titre: string;
  technicien: Technicien;
  jour: string; // AAAA-MM-JJ
  creneau: string; // HH:MM
  duree_minutes: number;
  statut: "a_faire" | "terminee";
  urgent: boolean;
  piece_ref: string | null;
  taches: Tache[];
  compte_rendu: string[];
  echec?: boolean; // passage sans résultat : retour nécessaire
  retard_minutes?: number; // compte rendu envoyé après la fin prévue
  attendu?: string[]; // intervention à venir : ce qu'on attend du technicien
};

export type ActionDossier = "enregistrer" | "envoyer" | "relancer" | "paye" | "nettoyer_tout" | "nettoyer_payees" | "nettoyer_payees_relancees" | "annuler";
export type Entree = { id: number; heure: string; texte: string };
export type Choix = { ref: string; libelle: string };
export type Question = { texte: string; choix: Choix[] };
export type Etat = {
  interventions: Intervention[]; // agenda
  boite: Dossier[]; // gestion des factures, au format de la gestion (src/lib/boite.ts)
  journal: Entree[];
  stock: Record<string, number>; // stock total par référence (pompes)
  attente: { question: Question; texte: string } | null; // question posée au technicien, en attente de sa réponse
  compteur: number;
  recu?: { n: number; lignes: string[]; clos: string | null; nouvelle: string | null }; // dernier compte rendu appliqué (animation du BO)
  annulable: Dossier[] | null; // gestion : dossiers avant le dernier nettoyage, pour « Annuler »
};

// Ce que décide l'agent (Gemini ou Mistral, ou les règles de secours). Le code applique, il ne décide pas.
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
  fiche?: Fiche; // fin d'intervention : informations dites par le technicien
};
export type Resultat = { message: string; changements: string[]; question: Question | null; source: "ia" | "regles" };

const CATALOGUE = catalogueJson as Catalogue;
const STOCK = stockJson as { ref: string; stock_gennevilliers: number; stock_venissieux: number }[];
const CLIENTS = clientsJson as unknown as Client[];
const FACTURES_DEMO = facturesDemoJson as {
  numero: string;
  recu_le: string;
  date: string;
  site: string;
  client_ref: string;
  intervention_id: string;
  lignes: LigneFacture[];
  total_ht: number;
  tva: number;
  total_ttc: number;
  surete: number;
  envoi: string | null;
  cycle: Dossier["cycle"];
  notes?: string;
}[];
export const POMPES = CATALOGUE.filter((p) => /^POMPE-/.test(p.ref)).map((p) => ({ ref: p.ref, libelle: p.libelle }));

const heure = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function ajouterEntree(e: Etat, texte: string): Etat {
  const n = e.compteur + 1;
  return { ...e, compteur: n, journal: [...e.journal, { id: n, heure: heure(), texte }].slice(-30) };
}

// Dossier au format de la gestion, à partir de montants, lignes et numéro.
function construireDossier(p: {
  id: string;
  recuLe: string;
  numero: string;
  dateFacture: string;
  client: Client;
  lignes: LigneFacture[];
  totalHt: number;
  tva: number;
  totalTtc: number;
  surete: number;
  pieces: string[];
  envoi: string | null;
  cycle: Dossier["cycle"];
  notes?: string; // compte rendu du technicien
}): Dossier {
  const mail = emailFacture({
    numero: p.numero,
    client: p.client.raison_sociale,
    date: new Date(p.dateFacture),
    totalHt: p.totalHt,
    totalTtc: p.totalTtc,
    piecesPosees: p.pieces,
  });
  const brouillon: Brouillon = brouillonDepuis({
    numero: p.numero,
    date: p.dateFacture.slice(0, 10),
    client: { raison: p.client.raison_sociale, adresse: p.client.adresse, reference: p.client.client_ref },
    lignes: p.lignes,
    mail,
  });
  return {
    id: p.id,
    date: p.recuLe,
    client: {
      client_ref: p.client.client_ref,
      raison_sociale: p.client.raison_sociale,
      adresse: p.client.adresse,
      contrat_id: p.client.contrat?.contrat_id ?? null,
      region: "IDF",
    },
    compte: { ...COMPTE_VIDE, lieu_ref: p.client.client_ref, notes: p.notes ?? "" },
    statut: "terminee_facturable",
    comprehension: null,
    surete: { score: p.surete, controles: [] },
    devis: { lignes: p.lignes, total_ht: p.totalHt, tva: p.tva, total_ttc: p.totalTtc },
    facture: { numero: p.numero, date_facture: p.dateFacture, total_ht: p.totalHt, total_ttc: p.totalTtc },
    email: mail,
    suite: "",
    localisation: null,
    envoi: p.envoi ? { date: p.envoi } : null,
    brouillon,
    cycle: p.cycle,
    planning: null,
  };
}

// Les quatre factures fictives déjà enregistrées, au format de la gestion.
function dossiersDemo(): Dossier[] {
  return FACTURES_DEMO.map((f) => {
    const client = CLIENTS.find((c) => c.client_ref === f.client_ref) ?? CLIENTS[0];
    return construireDossier({
      id: f.intervention_id,
      recuLe: f.recu_le,
      numero: f.numero,
      dateFacture: f.date,
      client,
      lignes: f.lignes,
      totalHt: f.total_ht,
      tva: f.tva,
      totalTtc: f.total_ttc,
      surete: f.surete,
      pieces: [],
      envoi: f.envoi,
      cycle: f.cycle,
      notes: CR_FACTURES[f.numero] ?? f.notes,
    });
  });
}

// Comptes rendus fictifs des factures déjà enregistrées.
const CR_FACTURES: Record<string, string> = {
  "FA2026-079411": "Compresseur remplacé. Contrat Premium, rien à facturer.",
  "FA2026-678619": "Ventilateur évaporateur EC remplacé. Hors contrat : déplacement et main-d'œuvre facturés.",
  "FA2026-708209": "Condensateur de démarrage et sonde NTC remplacés. Tout fonctionne.",
  "FA2026-706116": "Sonde NTC et condensateur remplacés (doublon de test).",
};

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
        duree_minutes: 90,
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
        duree_minutes: 135,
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
        duree_minutes: 45,
        statut: "a_faire",
        urgent: false,
        piece_ref: null,
        taches: [{ id: "c1", texte: "Contrôler l'étanchéité", fait: false }],
        compte_rendu: [],
      },
    ],
    boite: dossiersDemo(),
    journal: [],
    stock,
    attente: null,
    compteur: 0,
    annulable: null,
  };
  etat.interventions = etat.interventions.map((i) => (compteRendu(i.id) ? { ...i, compte_rendu: [compteRendu(i.id)] } : i));
  return ajouterEntree(etat, "Appel de Nadia : « machine à glaçons en panne ». Tâche urgente créée et attribuée à Enzo.");
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export const libellePompe = (ref: string) => POMPES.find((p) => p.ref === ref)?.libelle ?? ref;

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
  if (/(piece changee|changee|remplacee|reparee?\b|refait des glacons|fonctionne|termine|j'ai fini)/.test(t) && !/(ne fonctionne|pas repare|pas termine|pas pu)/.test(t)) {
    const posee = POMPES.find((p) => t.includes(norm(p.ref)));
    return { ...vide, message: "Intervention close, facture prête.", cloturer_revisite: true, facture: true, piece_ref: posee?.ref ?? null };
  }
  return { ...vide, message: "Je n'ai pas identifié d'action à partir de ce compte rendu." };
}

export function tachesRevisite(ref: string): string[] {
  return [`Prendre au stock : ${libellePompe(ref)}`, "Réparer la machine à glaçons", "Compléter le compte rendu"];
}

const euros = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

// Jour et heure à Paris (le serveur est à l'heure universelle).
function aParis(d: Date): { jour: string; minutes: number } {
  const [jour, heureDite] = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(d).split(" ");
  const [h, m] = heureDite.split(":").map(Number);
  return { jour, minutes: h * 60 + m };
}
const enMinutes = (creneau: string) => Number(creneau.slice(0, 2)) * 60 + Number(creneau.slice(3));
const enHeure = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export const duree = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`);
const frDate = (jour: string) => jour.split("-").reverse().join("/");

// L'intervention de Cédric à laquelle rattacher un compte rendu : la revisite dont il cite la pompe, sinon celle
// en cours, sinon la dernière terminée du jour (avec le retard depuis sa fin prévue).
function rattacher(etat: Etat, texte: string, maintenant: Date): { intervention: Intervention; retard: number } | null {
  const { jour, minutes } = aParis(maintenant);
  const aFaire = etat.interventions.filter((i) => i.technicien === "Cédric" && i.statut === "a_faire");
  const revisite = /pompe/i.test(texte) ? aFaire.find((i) => i.piece_ref) : undefined;
  const rangJour = (new Date(`${jour}T12:00:00Z`).getUTCDay() + 6) % 7;
  const prevues: Intervention[] = AGENDA_CEDRIC.filter(([rang]) => rang === rangJour)
    .map(([, creneau, titre, dureeMin]): Intervention => ({
      id: `agenda-${jour}-${creneau}`,
      titre,
      technicien: "Cédric",
      jour,
      creneau,
      duree_minutes: dureeMin,
      statut: "a_faire",
      urgent: false,
      piece_ref: null,
      taches: [],
      compte_rendu: [],
    }))
    .filter((p) => !etat.interventions.some((i) => i.id === p.id));
  const duJour = [...aFaire.filter((i) => i.jour === jour), ...prevues];
  const fin = (i: Intervention) => enMinutes(i.creneau) + i.duree_minutes;
  const choisie =
    revisite ??
    duJour.find((i) => enMinutes(i.creneau) <= minutes && minutes < fin(i)) ??
    duJour.filter((i) => fin(i) <= minutes).sort((a, b) => fin(b) - fin(a))[0];
  if (!choisie) return null;
  const retard = choisie.jour === jour ? Math.max(0, minutes - fin(choisie)) : 0;
  return { intervention: choisie, retard };
}

const remplacer = (liste: Intervention[], i: Intervention) => (liste.some((x) => x.id === i.id) ? liste.map((x) => (x.id === i.id ? i : x)) : [...liste, i]);

// Applique une décision à l'état partagé. Retourne le nouvel état et ce qui doit apparaître à l'écran.
export function appliquer(etat: Etat, texte: string, decision: Decision, source: "ia" | "regles", reponse?: string, maintenant: Date = new Date()): { etat: Etat; resultat: Resultat } {
  const aucun: Resultat = { message: decision.message, changements: [], question: null, source };

  // Question : on la pose et on attend la réponse du technicien.
  // Les questions à choix portent sur les pompes : ignorées si le compte rendu n'en parle pas.
  if (decision.question && /pompe/i.test(texte) && !(reponse !== undefined && etat.attente)) {
    const apres = ajouterEntree({ ...etat, attente: { question: decision.question, texte } }, "Agent : précision demandée au technicien.");
    return { etat: apres, resultat: { ...aucun, question: decision.question } };
  }

  // Fin d'intervention : l'intervention passe en terminée, les tâches sont cochées, la pièce posée sort du
  // stock, et le dossier de facture est créé, prêt à envoyer (lignes calculées par les règles du gestionnaire).
  const complement = etat.attente !== null && etat.attente.question.choix.length === 0; // réponse à une demande de précisions
  if (decision.cloturer_revisite || (factureDite(texte) && finDite(texte)) || ((decision.facture || complement || finDite(texte)) && !decision.creer_revisite)) {
    // Rien n'est clos tant que la fiche n'est pas complète : on demande tout ce qui manque en une fois.
    const fiche = decision.fiche ?? ficheParRegles(texte);
    const reste = manquants(fiche);
    const erreur = complement ? "" : fiche.incoherence;
    if (reste.length > 0 || erreur) {
      const question: Question = {
        texte: [reste.length > 0 ? `Avant de clore, il me faut : ${reste.join(", ")}.` : "", erreur ? `À vérifier : ${erreur}` : ""].filter(Boolean).join(" "),
        choix: [], // réponse libre, dictée ou écrite
      };
      const apresQuestion = ajouterEntree({ ...etat, attente: { question, texte } }, "Agent : fiche incomplète, précisions demandées au technicien.");
      return { etat: apresQuestion, resultat: { ...aucun, message: "Fiche incomplète.", question } };
    }
    const trouvee = rattacher(etat, texte, maintenant);
    const retard = trouvee?.retard ?? 0;
    const n = etat.compteur + 1;
    const { jour: aujourdhui, minutes } = aParis(maintenant);
    const ouverte: Intervention = trouvee?.intervention ?? {
      id: `fin-${n}`,
      titre: "Intervention",
      technicien: "Cédric",
      jour: aujourdhui,
      creneau: enHeure(Math.min(Math.max(minutes - fiche.duree_minutes, 8 * 60), 17 * 60)),
      duree_minutes: fiche.duree_minutes,
      statut: "a_faire",
      urgent: false,
      piece_ref: null,
      taches: [],
      compte_rendu: [],
    };
    const ref = ouverte.piece_ref ?? decision.piece_ref;
    const synthese = [resumeFiche(fiche), ...(retard > 0 ? [`Retard d'envoi : ${duree(retard)}`] : [])].join("\n");
    const nomClient = trouverClient(fiche.client, fiche.lieu)?.raison_sociale ?? fiche.client;
    const titre = trouvee ? ouverte.titre : `Intervention : ${nomClient}`;
    const cloturee: Intervention = { ...ouverte, titre, statut: "terminee", retard_minutes: retard, taches: ouverte.taches.map((x) => ({ ...x, fait: true })), compte_rendu: [...ouverte.compte_rendu, synthese] };
    const stock = ref ? { ...etat.stock, [ref]: Math.max(0, (etat.stock[ref] ?? 0) - 1) } : etat.stock;
    let interventions = remplacer(etat.interventions, cloturee);

    // « Il faut repasser » : le retour est créé au jour et à l'heure dictés, J+2 à 9 h sinon.
    let retour: Intervention | null = null;
    if (fiche.repasser === "oui") {
      const dite = dateDite(texte, aujourdhui);
      retour = {
        id: `revisite-${n}`,
        titre: `Revisite : ${nomClient}`,
        technicien: "Cédric",
        jour: dite.jour ?? ajouterJours(aujourdhui, 2),
        creneau: dite.creneau ?? "09:00",
        duree_minutes: 60,
        statut: "a_faire",
        urgent: false,
        piece_ref: null,
        taches: [{ id: `r${n}-0`, texte: "Terminer l'intervention", fait: false }],
        compte_rendu: [],
        attendu: [`Client : ${nomClient}`, `Suite de : ${fiche.travaux}`, "Terminer l'intervention et envoyer le compte rendu", `Signalé par le technicien : « ${texte.trim().replace(/\n/g, " ")} »`],
      };
      interventions = [...interventions, retour];
    }

    const client = trouverClient(fiche.client, fiche.lieu) ?? CLIENTS.find((c) => c.client_ref === CLIENT_DEMO);
    const r = client
      ? traiter({
          // Un retour prévu reporte la facture, sauf si le technicien dit de facturer dès maintenant.
          feedback: { statut: fiche.repasser === "oui" && !factureDite(texte) ? "a_revenir" : "terminee_facturable", duree_minutes: fiche.duree_minutes, pieces: ref ? [{ ref, quantite: 1 }] : [], pieces_manquantes: [], notes: texte.trim() },
          client,
          region: "IDF",
          catalogue: CATALOGUE,
          stock: [],
          date: maintenant,
          visiteDeRetour: Boolean(ouverte.piece_ref), // vrai pour une revisite déjà planifiée
        })
      : null;

    let boite = etat.boite;
    const changements = ["Intervention close", ...(ref ? [`Stock : ${libellePompe(ref)} retirée (1 pièce)`] : [])];
    const objet = ref ? `${libellePompe(ref)} changée` : "travail terminé";
    let apres: Etat = { ...etat, compteur: n, interventions, stock, attente: null };
    if (r && client && r.facture) {
      const dossier = construireDossier({
        id: ouverte.id,
        recuLe: maintenant.toISOString(),
        numero: r.facture.numero,
        dateFacture: r.facture.date_facture,
        client,
        lignes: r.facture.lignes,
        totalHt: r.facture.total_ht,
        tva: r.devis.tva,
        totalTtc: r.facture.total_ttc,
        surete: r.surete.score,
        pieces: ref ? [libellePompe(ref)] : [],
        envoi: null, // à valider : l'envoi reste une action du gestionnaire
        cycle: null,
        notes: synthese,
      });
      boite = [dossier, ...boite]; // en tête de liste : le gestionnaire la voit tout de suite
      apres = ajouterEntree(apres, `Cédric : ${objet}. Intervention close, facture ${r.facture.numero} prête (${euros(r.facture.total_ttc)} TTC).`);
      changements.push(`Facture ${r.facture.numero} prête à envoyer : ${euros(r.facture.total_ttc)} TTC`);
    } else {
      apres = ajouterEntree(apres, `Cédric : ${objet}. Intervention close, pas de facture (règles du gestionnaire).`);
      changements.push("Pas de facture pour cette intervention (règles du gestionnaire)");
    }
    if (retard > 0) changements.push(`Retard d'envoi : ${duree(retard)}`);
    if (retour) changements.push(`Retour créé le ${frDate(retour.jour)} à ${retour.creneau}`);
    const recu = { n: apres.compteur, lignes: synthese.split("\n"), clos: cloturee.id, nouvelle: retour?.id ?? null };
    return { etat: { ...apres, boite, recu }, resultat: { ...aucun, changements } };
  }

  // Revisite : créée à J+N pour Cédric, avec les tâches.
  if (decision.creer_revisite && decision.piece_ref) {
    const n = etat.compteur + 1;
    const { jour: aujourdhui } = aParis(maintenant);
    const dite = dateDite(texte, aujourdhui);
    const jour = dite.jour ?? ajouterJours(aujourdhui, Math.min(Math.max(decision.revisite_jours, 1), 14));
    const creneau = dite.creneau ?? (/^([01]\d|2[0-3]):[0-5]\d$/.test(decision.revisite_creneau) ? decision.revisite_creneau : "09:00");
    // Le compte rendu s'attache à l'intervention en cours (ou à la précédente), qui n'a pas abouti.
    const trouvee = rattacher(etat, "", maintenant);
    const manquee: Intervention | null = trouvee && {
      ...trouvee.intervention,
      statut: "terminee",
      echec: true,
      retard_minutes: trouvee.retard,
      compte_rendu: [
        ...trouvee.intervention.compte_rendu,
        [`Signalé : « ${texte.trim()} »`, `Échec : ${libellePompe(decision.piece_ref)} manquante`, ...(trouvee.retard > 0 ? [`Retard d'envoi : ${duree(trouvee.retard)}`] : [])].join("\n"),
      ],
    };
    const avant = manquee ? remplacer(etat.interventions, manquee) : etat.interventions;
    const taches = (decision.taches.length > 0 ? decision.taches : tachesRevisite(decision.piece_ref)).slice(0, 6);
    const intervention: Intervention = {
      id: `revisite-${n}`,
      titre: "Revisite : poser la pompe (machine à glaçons)",
      technicien: "Cédric",
      jour,
      creneau,
      duree_minutes: 90,
      statut: "a_faire",
      urgent: false,
      piece_ref: decision.piece_ref,
      taches: taches.map((texteTache, i) => ({ id: `r${n}-${i}`, texte: texteTache, fait: false })),
      compte_rendu: [],
      attendu: [
        "Motif : machine à glaçons arrêtée, pompe manquante à la visite précédente",
        `Matériel à emporter : ${libellePompe(decision.piece_ref)} (${decision.piece_ref})`,
        ...taches.filter((x) => !/^prendre/i.test(x)), // le matériel est déjà indiqué
        "Objectif : machine remise en service, puis compte rendu de fin d'intervention",
        ...(texte.trim() ? [`Signalé par le technicien : « ${texte.trim()} »`] : []),
      ],
    };
    let apres: Etat = { ...etat, compteur: n, interventions: [...avant, intervention], attente: null };
    apres = ajouterEntree(apres, `Enzo : ${libellePompe(decision.piece_ref)} manquante. Revisite créée pour Cédric le ${jour.split("-").reverse().join("/")} à ${creneau}.`);
    const changements = [`Revisite créée pour Cédric le ${jour.split("-").reverse().join("/")} à ${creneau} (J+${decision.revisite_jours})`, ...taches.map((x) => `Tâche : ${x}`)];
    if (manquee) changements.unshift(`Compte rendu rattaché à « ${manquee.titre} »`);
    const recu = { n: apres.compteur, lignes: [`« ${texte.trim()} »`], clos: manquee?.id ?? null, nouvelle: intervention.id };
    return { etat: { ...apres, recu }, resultat: { message: decision.message || "Revisite planifiée.", changements, question: null, source } };
  }

  // Rien d'actionnable : on le journalise, l'agenda ne bouge pas.
  const apres = ajouterEntree(etat, `Compte rendu sans action sur l'agenda : « ${texte.trim().slice(0, 80)} »`);
  return { etat: { ...apres, attente: null }, resultat: aucun };
}

// Nettoyage de la gestion : retire les dossiers payés (et relancés au moins une fois). Sauvegarde l'état pour « Annuler ».
export function nettoyerDossiers(etat: Etat, mode: "tout" | "payees" | "payees_relancees"): { etat: Etat; retires: number } {
  const retire = (d: Dossier) => {
    if (mode === "tout") return true;
    if (d.cycle?.etat === "payee") return true;
    return mode === "payees_relancees" && d.cycle?.etat === "relance";
  };
  const garde = etat.boite.filter((d) => !retire(d));
  const retires = etat.boite.length - garde.length;
  const apres = ajouterEntree({ ...etat, boite: garde, annulable: etat.boite }, `Gestion : nettoyage (${retires} dossier(s) retiré(s)).`);
  return { etat: apres, retires };
}

// Annule le dernier nettoyage : rétablit les dossiers retirés.
export function annulerNettoyage(etat: Etat): { etat: Etat | null; erreur?: string } {
  if (!etat.annulable) return { etat: null, erreur: "Rien à annuler." };
  return { etat: ajouterEntree({ ...etat, boite: etat.annulable, annulable: null }, "Gestion : nettoyage annulé.") };
}

// Actions de la gestion sur un dossier
// Actions de la gestion sur un dossier : enregistrer la facture modifiée, envoyer, relancer, marquer payée.
export function actionDossier(etat: Etat, id: string, action: ActionDossier, brouillon?: Brouillon): { etat: Etat | null; erreur?: string } {
  if (action === "nettoyer_tout" || action === "nettoyer_payees" || action === "nettoyer_payees_relancees") {
    return { etat: nettoyerDossiers(etat, action === "nettoyer_tout" ? "tout" : action === "nettoyer_payees" ? "payees" : "payees_relancees").etat };
  }
  if (action === "annuler") return annulerNettoyage(etat);
  const d = etat.boite.find((x) => x.id === id);
  if (!d) return { etat: null, erreur: "Dossier introuvable." };
  const maintenant = new Date().toISOString();
  const nb = d.cycle?.nb_relances ?? 0;
  let maj: Dossier;
  if (action === "enregistrer") {
    if (!brouillon) return { etat: null, erreur: "Brouillon manquant." };
    maj = { ...d, brouillon };
  } else if (action === "envoyer") {
    if (d.envoi) return { etat: null, erreur: "Facture déjà envoyée." };
    maj = { ...d, envoi: { date: maintenant }, cycle: { etat: "envoyee", nb_relances: 0, maj: maintenant } };
  } else {
    if (!d.envoi || d.cycle?.etat === "payee") return { etat: null, erreur: "Action impossible sur ce dossier." };
    maj = action === "relancer" ? { ...d, cycle: { etat: "relance", nb_relances: nb + 1, maj: maintenant } } : { ...d, cycle: { etat: "payee", nb_relances: nb, maj: maintenant } };
  }
  const numero = d.facture?.numero ?? d.id;
  const apres = ajouterEntree({ ...etat, boite: etat.boite.map((x) => (x.id === id ? maj : x)), annulable: null }, `Facture ${numero} : ${action === "enregistrer" ? "modifiée à la main" : action}.`);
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
