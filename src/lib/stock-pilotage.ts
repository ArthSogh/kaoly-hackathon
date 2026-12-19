// Pilotage du stock : mouvements (consommation en CR, réception de commande), objectifs par matériel,
// commandes fournisseur et réceptions. Fonctions pures, sauf les lectures et écritures localStorage en bas.
// Prototype : tout reste dans ce navigateur. Aucune demande n'est envoyée à un fournisseur réel.
import type { Stock } from "./post-intervention";
import { ajouterJours } from "./agenda";

export const CLE_STOCK = "brevane-stock";
export const CLE_MOUVEMENTS = "brevane-stock-mouvements";
export const CLE_OBJECTIFS = "brevane-stock-objectifs";
export const CLE_COMMANDES = "brevane-commandes";
export const EVENEMENT_STOCK = "brevane-stock-change";

// Un mouvement : delta négatif = pièce consommée sur une intervention, positif = pièce reçue.
export type Mouvement = {
  id: string;
  jour: string; // AAAA-MM-JJ, jour local
  ref: string;
  delta: number;
  origine: "cr" | "commande";
  reference: string; // ex. "Intervention Pausa Café" ou "Commande n°3"
};

export type LigneCommande = {
  ref: string;
  libelle: string;
  quantite_demandee: number;
  quantite_recue: number;
};

export type Commande = { numero: number; jour: string; lignes: LigneCommande[] };

// Stock total d'une référence, tous sites confondus.
export function stockTotal(s: Stock[number]): number {
  return s.stock_gennevilliers + s.stock_venissieux;
}

// Valeur du stock en fin de chaque jour, sur les 7 derniers jours (le dernier est aujourd'hui).
// On repart du stock actuel et on retire les mouvements postérieurs à chaque jour.
export function historique7Jours(stockActuel: number, mouvements: Mouvement[], ref: string, aujourdhui: string): number[] {
  return Array.from({ length: 7 }, (_, i) => ajouterJours(aujourdhui, i - 6)).map((jour) =>
    mouvements
      .filter((m) => m.ref === ref && m.jour > jour)
      .reduce((somme, m) => somme - m.delta, stockActuel),
  );
}

export function quantiteRestante(l: LigneCommande): number {
  return Math.max(0, l.quantite_demandee - l.quantite_recue);
}

// Quantité commandée et pas encore reçue, toutes commandes confondues.
export function enCommande(commandes: Commande[], ref: string): number {
  return commandes.reduce(
    (somme, c) => somme + c.lignes.filter((l) => l.ref === ref).reduce((s, l) => s + quantiteRestante(l), 0),
    0,
  );
}

// Écart entre l'objectif et le stock : positif = il manque des pièces.
export function ecart(objectif: number, stock: number): number {
  return objectif - stock;
}

// Quantité à commander : l'écart, moins ce qui est déjà en commande.
export function aCommander(objectif: number, stock: number, commandes: Commande[], ref: string): number {
  return Math.max(0, ecart(objectif, stock) - enCommande(commandes, ref));
}

export function prochainNumero(commandes: Commande[]): number {
  return commandes.reduce((max, c) => Math.max(max, c.numero), 0) + 1;
}

// Crée une commande avec les lignes à demander (quantités nulles ou négatives ignorées).
export function creerCommande(
  commandes: Commande[],
  lignes: { ref: string; libelle: string; quantite: number }[],
  jour: string,
): Commande[] {
  const utiles = lignes
    .filter((l) => l.quantite > 0)
    .map((l) => ({ ref: l.ref, libelle: l.libelle, quantite_demandee: l.quantite, quantite_recue: 0 }));
  if (utiles.length === 0) return commandes;
  return [...commandes, { numero: prochainNumero(commandes), jour, lignes: utiles }];
}

// Réception : pour chaque ligne, la quantité saisie (plafonnée au reste dû) est ajoutée au stock.
// Une commande reste ouverte tant qu'il reste des pièces dues (réception partielle).
export function receptionner(
  commandes: Commande[],
  numero: number,
  recus: Record<string, number>,
  jour: string,
  idBase: string,
): { commandes: Commande[]; mouvements: Mouvement[] } {
  const mouvements: Mouvement[] = [];
  const maj = commandes.map((c) => {
    if (c.numero !== numero) return c;
    return {
      ...c,
      lignes: c.lignes.map((l, i) => {
        const saisie = Math.min(Math.max(0, Math.floor(recus[l.ref] ?? 0)), quantiteRestante(l));
        if (saisie === 0) return l;
        mouvements.push({ id: `${idBase}-${i}`, jour, ref: l.ref, delta: saisie, origine: "commande", reference: `Commande n°${numero}` });
        return { ...l, quantite_recue: l.quantite_recue + saisie };
      }),
    };
  });
  return { commandes: maj, mouvements };
}

// Applique les mouvements de réception au stock (ils arrivent à Gennevilliers).
export function appliquerReceptions(stock: Stock, mouvements: Mouvement[]): Stock {
  return stock.map((s) => {
    const recus = mouvements.filter((m) => m.ref === s.ref && m.origine === "commande").reduce((x, m) => x + m.delta, 0);
    return recus === 0 ? s : { ...s, stock_gennevilliers: s.stock_gennevilliers + recus };
  });
}

// Lectures et écritures localStorage.
function lire<T>(cle: string, defaut: T): T {
  try {
    const v = localStorage.getItem(cle);
    return v ? (JSON.parse(v) as T) : defaut;
  } catch {
    return defaut;
  }
}

function ecrire<T>(cle: string, valeur: T) {
  localStorage.setItem(cle, JSON.stringify(valeur));
  window.dispatchEvent(new Event(EVENEMENT_STOCK));
}

export const lireMouvements = () => lire<Mouvement[]>(CLE_MOUVEMENTS, []);
export const lireObjectifs = () => lire<Record<string, number>>(CLE_OBJECTIFS, {});
export const lireCommandes = () => lire<Commande[]>(CLE_COMMANDES, []);
export const lireStock = (defaut: Stock): Stock => lire<Stock>(CLE_STOCK, defaut);
export const ecrireStock = (s: Stock) => ecrire(CLE_STOCK, s);
export const ecrireMouvements = (m: Mouvement[]) => ecrire(CLE_MOUVEMENTS, m);
export const ecrireObjectifs = (o: Record<string, number>) => ecrire(CLE_OBJECTIFS, o);
export const ecrireCommandes = (c: Commande[]) => ecrire(CLE_COMMANDES, c);
