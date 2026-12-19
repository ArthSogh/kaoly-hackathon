// 20 cas d'usage de dictée, avec le compte rendu attendu et le montant attendu.
// Ce test vérifie les règles (champs obligatoires, facturation) à partir du compte rendu attendu.
// L'extraction par Claude (dictée vers champs) n'est PAS testée ici : elle demande une clé API.
// Lancer : npx --yes tsx --test tests/cas-usage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import clientsJson from "../src/demo-data/clients.json";
import catalogueJson from "../src/demo-data/catalogue.json";
import stockJson from "../src/demo-data/stock.json";
import { traiter, type Catalogue, type Client, type Stock } from "../src/lib/post-intervention";
import { COMPTE_VIDE, champsManquants, fusionner, type Compte, type Champ } from "../src/lib/compte-rendu";

const clients = clientsJson as unknown as Client[];
const catalogue = catalogueJson as Catalogue;
const stock = stockJson as Stock;
const DATE = new Date("2026-12-19T12:00:00Z");

const ISSY = "CLI-10011"; // contrat Confort actif
const SAINT_OUEN = "CLI-10008"; // hors contrat
const SAINT_GERMAIN = "CLI-10026"; // contrat Confort
const PANTIN = "CLI-10012"; // contrat Premium

type Cas = {
  id: number;
  titre: string;
  dictee: string;
  compte: Compte;
  manquants: Champ[];
  // Montant attendu de la facture (HT, TTC). null = pas de facture.
  facture: { ht: number; ttc: number } | null;
  visiteDeRetour?: boolean;
  samediOuAstreinte?: boolean;
};

const c = (p: Partial<Compte>): Compte => ({ ...COMPTE_VIDE, ...p });

const CAS: Cas[] = [
  {
    id: 1,
    titre: "Contrat Confort, deux pièces posées",
    dictee: "Issy-les-Moulineaux, Pausa Café Issy. J'ai remplacé le condensateur CONDO-UNI-100 et la sonde SONDE-UNI-100. Une heure et demie. Tout fonctionne.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 90, statut: "terminee_facturable", pieces: [{ ref: "CONDO-UNI-100", quantite: 1 }, { ref: "SONDE-UNI-100", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 30.43, ttc: 36.52 }, // Confort : déplacement et main-d'œuvre inclus, pièces facturées
  },
  {
    id: 2,
    titre: "Hors contrat, ventilateur remplacé",
    dictee: "Saint-Ouen, Pausa Café Saint-Ouen. Ventilateur évaporateur EC Polarys 100 remplacé, un seul. Une heure et quart sur place. Client signé.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 75, statut: "terminee_facturable", pieces: [{ ref: "VEVAP-POL-100", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 532.04, ttc: 638.45 }, // déplacement 79 + 1,5 h à 92 + pièce 315,04
  },
  {
    id: 3,
    titre: "Premium, compresseur posé",
    dictee: "Pantin. Compresseur Polarys 114 remplacé, COMP-POL-114. Deux heures sur place. Tout tourne.",
    compte: c({ lieu_ref: PANTIN, duree_minutes: 120, statut: "terminee_facturable", pieces: [{ ref: "COMP-POL-114", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 0, ttc: 0 }, // Premium : tout inclus, la facture existe mais vaut zéro
  },
  {
    id: 4,
    titre: "Nettoyage, aucune pièce dite explicitement",
    dictee: "Issy, nettoyage complet du condenseur et des filtres. Aucune pièce posée. Trois quarts d'heure.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 45, statut: "terminee_facturable", aucune_piece: true }),
    manquants: [],
    facture: { ht: 0, ttc: 0 }, // Confort : main-d'œuvre et déplacement inclus
  },
  {
    id: 5,
    titre: "Terminé mais pièces non dites",
    dictee: "Issy, nettoyage du condenseur, une heure. Tout fonctionne.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 60, statut: "terminee_facturable" }),
    manquants: ["pieces"], // l'utilisateur doit dire quelles pièces ou dire qu'il n'y en a pas
    facture: null,
  },
  {
    id: 6,
    titre: "À revenir, pièce à commander",
    dictee: "Saint-Ouen. Je n'ai pas pu finir, il faut un moteur de ventilateur évaporateur EC, je ne l'avais pas dans le camion. Il faudra revenir. 40 minutes.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 40, statut: "a_revenir", pieces_manquantes: ["moteur de ventilateur évaporateur EC"] }),
    manquants: [],
    facture: null, // pas de facture avant la visite suivante
  },
  {
    id: 7,
    titre: "À revenir sans pièce précisée",
    dictee: "Saint-Ouen, je n'ai pas réussi à réparer, il faut revenir. Une heure passée.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 60, statut: "a_revenir" }),
    manquants: ["pieces_manquantes"],
    facture: null,
  },
  {
    id: 8,
    titre: "Client absent, hors contrat",
    dictee: "Saint-Ouen. Client absent, personne n'a ouvert. Dix minutes sur place.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 10, statut: "client_absent" }),
    manquants: [],
    facture: { ht: 79, ttc: 94.8 }, // hors contrat : déplacement facturé seulement
  },
  {
    id: 9,
    titre: "Client absent, sous contrat",
    dictee: "Issy, client absent, personne n'a ouvert. Dix minutes.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 10, statut: "client_absent" }),
    manquants: [],
    facture: { ht: 0, ttc: 0 }, // sous contrat : rien à facturer
  },
  {
    id: 10,
    titre: "Site fermé",
    dictee: "Saint-Germain-en-Laye, le site est fermé, pas d'accès. Cinq minutes.",
    compte: c({ lieu_ref: SAINT_GERMAIN, duree_minutes: 5, statut: "client_ferme" }),
    manquants: [],
    facture: null, // décision humaine, aucun montant calculé
  },
  {
    id: 11,
    titre: "Autre : visite de courtoisie",
    dictee: "Saint-Ouen. Visite de courtoisie, rien à faire. Je note que la porte de la chambre froide ferme mal. Un quart d'heure.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 15, statut: "autre" }),
    manquants: [],
    facture: null, // cas à traiter par un humain
  },
  {
    id: 12,
    titre: "Samedi : majoration de 50 % sur la main-d'œuvre",
    dictee: "Saint-Ouen, samedi matin. Ventilateur évaporateur remplacé. Une heure, pas plus.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 60, statut: "terminee_facturable", aucune_piece: true }),
    manquants: [],
    facture: { ht: 217, ttc: 260.4 }, // déplacement 79 + 1 h à 138 (92 majoré de 50 %)
    samediOuAstreinte: true,
  },
  {
    id: 13,
    titre: "Visite de retour, hors contrat",
    dictee: "Saint-Ouen. Retour pour finir le condensateur CONDO-UNI-100, une heure.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 60, statut: "terminee_facturable", pieces: [{ ref: "CONDO-UNI-100", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 107.04, ttc: 128.45 }, // pas de déplacement refacturé ; main-d'œuvre 92 et pièce 15,04
    visiteDeRetour: true,
  },
  {
    id: 14,
    titre: "Confort, compresseur, longue intervention",
    dictee: "Issy. Compresseur Polarys 114 remplacé, COMP-POL-114. Deux heures et demie sur place.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 150, statut: "terminee_facturable", pieces: [{ ref: "COMP-POL-114", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 648.02, ttc: 777.62 }, // Confort : seule la pièce est facturée
  },
  {
    id: 15,
    titre: "Lieu non dit",
    dictee: "Terminé, j'ai changé le ventilateur VEVAP-POL-100, une heure.",
    compte: c({ lieu_ref: null, duree_minutes: 60, statut: "terminee_facturable", pieces: [{ ref: "VEVAP-POL-100", quantite: 1 }] }),
    manquants: ["lieu"],
    facture: null,
  },
  {
    id: 16,
    titre: "Durée non dite",
    dictee: "À Issy, sonde SONDE-UNI-100 remplacée, tout fonctionne.",
    compte: c({ lieu_ref: ISSY, duree_minutes: null, statut: "terminee_facturable", pieces: [{ ref: "SONDE-UNI-100", quantite: 1 }] }),
    manquants: ["duree"],
    facture: null,
  },
  {
    id: 17,
    titre: "Scénario non dit",
    dictee: "À Saint-Ouen, moteur VEVAP-POL-100 posé, une heure.",
    compte: c({ lieu_ref: SAINT_OUEN, duree_minutes: 60, statut: null, pieces: [{ ref: "VEVAP-POL-100", quantite: 1 }] }),
    manquants: ["statut"],
    facture: null,
  },
  {
    id: 18,
    titre: "Référence de pièce inconnue",
    // Le serveur déplace une référence inconnue dans les pièces manquantes : la pièce posée n'est pas comptée.
    dictee: "À Issy, pièce XYZ-999 remplacée, une heure, c'est bon.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 60, statut: "terminee_facturable", pieces: [], pieces_manquantes: ["Référence inconnue : XYZ-999"] }),
    manquants: ["pieces"],
    facture: null,
  },
  {
    id: 19,
    titre: "Dictée complémentaire : la durée arrive après",
    dictee: "À Issy, condensateur CONDO-UNI-100 remplacé. Ça a pris cinquante minutes.",
    compte: fusionner(
      c({ lieu_ref: ISSY, statut: "terminee_facturable", pieces: [{ ref: "CONDO-UNI-100", quantite: 1 }] }),
      c({ duree_minutes: 50 }),
    ),
    manquants: [],
    facture: { ht: 15.04, ttc: 18.05 }, // Confort : seul le condensateur est facturé
  },
  {
    id: 20,
    titre: "Plusieurs pièces, quantités différentes",
    dictee: "À Issy, deux condensateurs CONDO-UNI-100 et une sonde SONDE-UNI-100, 90 minutes, terminé.",
    compte: c({ lieu_ref: ISSY, duree_minutes: 90, statut: "terminee_facturable", pieces: [{ ref: "CONDO-UNI-100", quantite: 2 }, { ref: "SONDE-UNI-100", quantite: 1 }] }),
    manquants: [],
    facture: { ht: 45.47, ttc: 54.56 }, // 2 × 15,04 + 15,39
  },
];

for (const cas of CAS) {
  test(`cas ${cas.id} : ${cas.titre}`, () => {
    // 1. Les champs obligatoires manquants sont les bons (ce qui déclenche les 3 boutons).
    assert.deepEqual(champsManquants(cas.compte), cas.manquants);

    // 2. Si le compte est complet, la facture correspond aux règles de Brévane.
    if (cas.manquants.length > 0) return;
    const client = clients.find((x) => x.client_ref === cas.compte.lieu_ref)!;
    const r = traiter({
      feedback: {
        statut: cas.compte.statut!,
        duree_minutes: cas.compte.duree_minutes!,
        pieces: cas.compte.pieces,
        pieces_manquantes: cas.compte.pieces_manquantes,
        notes: cas.compte.notes,
      },
      client,
      region: "IDF",
      catalogue,
      stock,
      date: DATE,
      visiteDeRetour: cas.visiteDeRetour === true,
      samediOuAstreinte: cas.samediOuAstreinte === true,
    });
    if (cas.facture === null) {
      assert.equal(r.facture, null, "pas de facture attendue");
    } else {
      assert.ok(r.facture, "une facture est attendue");
      assert.equal(r.facture!.total_ht, cas.facture.ht, "total HT");
      assert.equal(r.facture!.total_ttc, cas.facture.ttc, "total TTC");
    }
  });
}

test("chaque cas a une dictée non vide, sans caractère interdit", () => {
  for (const cas of CAS) {
    assert.ok(cas.dictee.trim().length > 0);
    assert.doesNotMatch(cas.dictee, /[—·]/);
  }
  assert.equal(CAS.length, 20);
});
