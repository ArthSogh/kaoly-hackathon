// Brouillon de facture : toutes les valeurs sont pré-saisies, et restent modifiables à la main par le gestionnaire.
// Le relecteur humain est dans la boucle : le code calcule les totaux, l'humain valide ou corrige.
import { EMETTEUR } from "./invoice-template";
import type { Devis, LigneFacture } from "./pricing";

export type LigneEditable = { libelle: string; quantite: number; prix_unitaire_ht: number; motif: string };

export type Brouillon = {
  numero: string;
  date: string; // AAAA-MM-JJ
  emetteur: { raison: string; adresse: string; siret: string; tva_intra: string; contact: string };
  client: { raison: string; adresse: string; reference: string; destinataire: string };
  lignes: LigneEditable[];
  tva_taux: number; // en pourcentage, 20 par défaut
  mail: { objet: string; corps: string };
  modifie: string[]; // champs modifiés à la main depuis la pré-saisie
};

const r2 = (n: number) => Math.round(n * 100) / 100;

// Adresse de destination fictive (prototype) : le vrai destinataire vient de la fiche client.
export function destinataireFictif(clientRef: string): string {
  return `comptabilite.${clientRef.toLowerCase()}@client.example`;
}

export function brouillonDepuis(p: {
  numero: string;
  date: string;
  client: { raison: string; adresse: string; reference: string };
  lignes: LigneFacture[];
  mail: { objet: string; corps: string };
}): Brouillon {
  return {
    numero: p.numero,
    date: p.date,
    emetteur: {
      raison: EMETTEUR.raison,
      adresse: EMETTEUR.adresse,
      siret: EMETTEUR.siret,
      tva_intra: EMETTEUR.tva_intra,
      contact: EMETTEUR.contact,
    },
    client: { ...p.client, destinataire: destinataireFictif(p.client.reference) },
    lignes: p.lignes.map((l) => ({ libelle: l.libelle, quantite: l.quantite, prix_unitaire_ht: l.prix_unitaire_ht, motif: l.motif })),
    tva_taux: 20,
    mail: p.mail,
    modifie: [],
  };
}

// Montant HT de chaque ligne, calculé à partir de la quantité et du prix unitaire.
export function montantLigne(l: LigneEditable): number {
  return r2(l.quantite * l.prix_unitaire_ht);
}

export function totaux(b: Brouillon): { ht: number; tva: number; ttc: number } {
  const ht = r2(b.lignes.reduce((s, l) => s + montantLigne(l), 0));
  const tva = r2((ht * b.tva_taux) / 100);
  return { ht, tva, ttc: r2(ht + tva) };
}

// Devis au format attendu par le modèle de facture.
export function versDevis(b: Brouillon): Devis {
  const t = totaux(b);
  return {
    lignes: b.lignes.map((l) => ({ libelle: l.libelle, quantite: l.quantite, prix_unitaire_ht: l.prix_unitaire_ht, total_ht: montantLigne(l), motif: l.motif })),
    total_ht: t.ht,
    tva: t.tva,
    total_ttc: t.ttc,
  };
}

// Champs modifiés : compare le brouillon saisi à la pré-saisie d'origine.
export function champsModifies(original: Brouillon, saisi: Brouillon): string[] {
  const modifies: string[] = [];
  const comparer = (nom: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) modifies.push(nom);
  };
  comparer("numero", original.numero, saisi.numero);
  comparer("date", original.date, saisi.date);
  comparer("emetteur", original.emetteur, saisi.emetteur);
  comparer("client", original.client, saisi.client);
  comparer("lignes", original.lignes, saisi.lignes);
  comparer("tva_taux", original.tva_taux, saisi.tva_taux);
  comparer("mail", original.mail, saisi.mail);
  return modifies;
}
