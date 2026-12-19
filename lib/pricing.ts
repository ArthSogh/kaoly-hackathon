// Moteur de facturation : applique les règles de contrat et la grille tarifaire 2026 (documents de Brévane).
// Tout le calcul est fait ici, dans le code. L'IA ne calcule jamais un prix.

export type Formule = "Essentiel" | "Confort" | "Premium";
export type Region = "IDF" | "Lyon";
export type Statut =
  | "terminee_facturable"
  | "a_revenir"
  | "client_absent"
  | "client_ferme"
  | "autre";

export const TARIFS: Record<Region, { deplacement: number; heure: number }> = {
  IDF: { deplacement: 79, heure: 92 },
  Lyon: { deplacement: 69, heure: 86 },
};

// Ce que le contrat couvre (true = inclus, donc pas facturé au client).
const COUVERTURE: Record<Formule, { deplacement: boolean; main: boolean; pieces: boolean }> = {
  Essentiel: { deplacement: true, main: false, pieces: false },
  Confort: { deplacement: true, main: true, pieces: false },
  Premium: { deplacement: true, main: true, pieces: true },
};

export type PieceUtilisee = { ref: string; libelle: string; quantite: number; prix_vente_ht: number };

export type LigneFacture = {
  libelle: string;
  quantite: number;
  prix_unitaire_ht: number;
  total_ht: number;
  motif: string; // pourquoi cette ligne est facturée ou gratuite
};

export type Devis = {
  lignes: LigneFacture[];
  total_ht: number;
  tva: number;
  total_ttc: number;
};

export type EntreeDevis = {
  region: Region;
  formule: Formule | null; // null = hors contrat
  minutesSurSite: number;
  pieces: PieceUtilisee[];
  visiteDeRetour: boolean; // cette visite est une revisite déjà planifiée (saisie explicitement, pas déduite)
  clientAbsent: boolean;
  samediOuAstreinte: boolean; // majoration de 50 % sur la main-d'œuvre
  siteFerme: boolean; // site fermé : décision humaine, aucun montant calculé
};

const arrondi = (n: number) => Math.round(n * 100) / 100;

export function devis(e: EntreeDevis): Devis {
  const t = TARIFS[e.region];
  const couv = e.formule ? COUVERTURE[e.formule] : { deplacement: false, main: false, pieces: false };
  const lignes: LigneFacture[] = [];

  if (e.siteFerme) {
    lignes.push({
      libelle: "Site fermé",
      quantite: 1,
      prix_unitaire_ht: 0,
      total_ht: 0,
      motif: "Site fermé : aucun montant calculé. À trancher avec le client avant de facturer.",
    });
    return totaux(lignes);
  }

  // Client absent : hors contrat paie le déplacement, sous contrat ne paie rien.
  if (e.clientAbsent) {
    if (!e.formule) {
      lignes.push({
        libelle: "Déplacement (client absent)",
        quantite: 1,
        prix_unitaire_ht: t.deplacement,
        total_ht: t.deplacement,
        motif: "Client hors contrat absent au rendez-vous : déplacement facturé.",
      });
    } else {
      lignes.push({
        libelle: "Client absent",
        quantite: 1,
        prix_unitaire_ht: 0,
        total_ht: 0,
        motif: "Client sous contrat absent : rien à facturer.",
      });
    }
    return totaux(lignes);
  }

  // Déplacement : la visite de retour n'est jamais refacturée.
  if (e.visiteDeRetour) {
    lignes.push({
      libelle: "Déplacement",
      quantite: 1,
      prix_unitaire_ht: 0,
      total_ht: 0,
      motif: "Visite de retour : le déplacement n'est jamais refacturé.",
    });
  } else if (couv.deplacement) {
    lignes.push({
      libelle: "Déplacement",
      quantite: 1,
      prix_unitaire_ht: 0,
      total_ht: 0,
      motif: `Inclus dans le contrat ${e.formule}.`,
    });
  } else {
    lignes.push({
      libelle: "Déplacement",
      quantite: 1,
      prix_unitaire_ht: t.deplacement,
      total_ht: t.deplacement,
      motif: "Hors contrat : forfait déplacement.",
    });
  }

  // Main-d'œuvre : facturée par demi-heure commencée, une heure minimum.
  const minutes = Math.max(60, Math.ceil(e.minutesSurSite / 30) * 30);
  const heures = minutes / 60;
  let mainFacturee: boolean;
  let motifMain: string;
  if (!e.formule) {
    mainFacturee = true;
    motifMain = e.visiteDeRetour
      ? "Hors contrat : la main-d'œuvre d'une visite de retour est facturée."
      : "Hors contrat : main-d'œuvre facturée.";
  } else if (e.visiteDeRetour) {
    mainFacturee = false;
    motifMain = "Visite de retour sous contrat : main-d'œuvre non facturée.";
  } else if (couv.main) {
    mainFacturee = false;
    motifMain = `Inclus dans le contrat ${e.formule}.`;
  } else {
    mainFacturee = true;
    motifMain = `Contrat ${e.formule} : main-d'œuvre facturée.`;
  }
  const tauxHoraire = e.samediOuAstreinte ? arrondi(t.heure * 1.5) : t.heure;
  const motifTaux = e.samediOuAstreinte ? " Majoration samedi ou astreinte de 50 %." : "";
  lignes.push({
    libelle: `Main-d'œuvre (${heures.toLocaleString("fr-FR")} h)`,
    quantite: heures,
    prix_unitaire_ht: mainFacturee ? tauxHoraire : 0,
    total_ht: mainFacturee ? arrondi(heures * tauxHoraire) : 0,
    motif: motifMain + (mainFacturee ? motifTaux : ""),
  });

  // Pièces : au prix catalogue, sauf si le contrat les couvre (Premium).
  for (const p of e.pieces) {
    const incluses = e.formule !== null && couv.pieces;
    lignes.push({
      libelle: `${p.libelle} (${p.ref})`,
      quantite: p.quantite,
      prix_unitaire_ht: incluses ? 0 : p.prix_vente_ht,
      total_ht: incluses ? 0 : arrondi(p.quantite * p.prix_vente_ht),
      motif: incluses ? "Pièce incluse (contrat Premium)." : "Pièce facturée au prix catalogue.",
    });
  }

  return totaux(lignes);
}

function totaux(lignes: LigneFacture[]): Devis {
  const total_ht = arrondi(lignes.reduce((s, l) => s + l.total_ht, 0));
  const tva = arrondi(total_ht * 0.2);
  return { lignes, total_ht, tva, total_ttc: arrondi(total_ht + tva) };
}
