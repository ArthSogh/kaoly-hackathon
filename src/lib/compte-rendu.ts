// Compte rendu du technicien : les champs qu'il doit renseigner, et ceux qui sont obligatoires.
// Partagé entre l'interface technicien (saisie, complément) et les routes serveur.
import type { Statut } from "./pricing";

export type Compte = {
  lieu_ref: string | null; // référence client du site d'intervention
  duree_minutes: number | null;
  statut: Statut | null; // type de scénario
  aucune_piece: boolean; // le technicien a dit explicitement n'avoir posé aucune pièce
  pieces: { ref: string; quantite: number }[]; // pièces consommées
  pieces_manquantes: string[]; // pièces à commander, dictées sans référence
  revisite_jours: number | null; // « il faut revenir dans N jours » : null si non dit (défaut J+2)
  heure_fin: string | null; // heure de fin effective "HH:MM" dictée par le technicien
  notes: string;
};

export const COMPTE_VIDE: Compte = {
  lieu_ref: null,
  duree_minutes: null,
  statut: null,
  aucune_piece: false,
  pieces: [],
  pieces_manquantes: [],
  revisite_jours: null,
  heure_fin: null,
  notes: "",
};

export type Champ = "lieu" | "duree" | "statut" | "pieces" | "pieces_manquantes";

export const LIBELLE_CHAMP: Record<Champ, string> = {
  lieu: "Lieu d'intervention",
  duree: "Durée d'intervention",
  statut: "Type de scénario",
  pieces: "Pièces consommées",
  pieces_manquantes: "Pièces manquantes",
};

// Obligatoire : lieu, durée et scénario dans tous les cas.
// Pièces consommées : obligatoire si le travail est terminé (il faut des pièces, ou dire qu'il n'y en a pas).
// Pièces manquantes : obligatoire si l'intervention doit être reprise.
export function champsManquants(c: Compte): Champ[] {
  const manque: Champ[] = [];
  if (!c.lieu_ref) manque.push("lieu");
  if (!c.duree_minutes || c.duree_minutes <= 0) manque.push("duree");
  if (!c.statut) manque.push("statut");
  if (c.statut === "terminee_facturable" && c.pieces.length === 0 && !c.aucune_piece) manque.push("pieces");
  if (c.statut === "a_revenir" && c.pieces_manquantes.length === 0) manque.push("pieces_manquantes");
  return manque;
}

// Fusionne une nouvelle extraction (dictée complémentaire) dans le compte déjà renseigné.
// Un champ déjà rempli n'est remplacé que si la nouvelle dictée le donne. Les pièces s'ajoutent.
export function fusionner(actuel: Compte, nouveau: Compte): Compte {
  const pieces = [...actuel.pieces];
  for (const p of nouveau.pieces) {
    const i = pieces.findIndex((x) => x.ref === p.ref);
    if (i >= 0) pieces[i] = p;
    else pieces.push(p);
  }
  return {
    lieu_ref: nouveau.lieu_ref ?? actuel.lieu_ref,
    duree_minutes: nouveau.duree_minutes ?? actuel.duree_minutes,
    statut: nouveau.statut ?? actuel.statut,
    aucune_piece: actuel.aucune_piece || nouveau.aucune_piece,
    pieces,
    pieces_manquantes: [...new Set([...actuel.pieces_manquantes, ...nouveau.pieces_manquantes])],
    revisite_jours: nouveau.revisite_jours ?? actuel.revisite_jours,
    heure_fin: nouveau.heure_fin ?? actuel.heure_fin,
    notes: [actuel.notes, nouveau.notes].filter(Boolean).join(" "),
  };
}
