// Lecture locale d'une dictée : sert de secours quand l'extraction Claude n'est pas disponible
// (pas de clé API, réseau coupé). Règles simples et vérifiables, sans appel réseau.
// Elle remplit les mêmes champs que l'outil Claude. Ce que la règle ne trouve pas reste vide.
import type { Statut } from "./pricing";
import { COMPTE_VIDE, type Compte } from "./compte-rendu";

type SiteLu = { client_ref: string; raison_sociale: string; ville: string };
type PieceLue = { ref: string; libelle: string };

// Minuscules, sans accents, espaces simples : pour comparer sans se soucier de la casse ni des accents.
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const NOMBRES: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
};

// Heure dictée : "10h30", "10 h 30", "10:30", "11 heures", "11h".
function heures(texte: string): string[] {
  const trouvees: string[] = [];
  const re = /\b([01]?\d|2[0-3])\s*(?:h|heures?|:)\s*([0-5]\d)?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texte)) !== null) {
    trouvees.push(`${m[1].padStart(2, "0")}:${m[2] ?? "00"}`);
  }
  return trouvees;
}

export function extraireLocalement(transcript: string, sites: SiteLu[], catalogue: PieceLue[]): Compte {
  const t = normaliser(transcript);
  const compte: Compte = { ...COMPTE_VIDE, pieces: [], pieces_manquantes: [] };

  // Site : le plus précis (raison sociale) puis la ville. Si plusieurs sites répondent, on ne devine pas.
  let meilleurScore = 0;
  let candidats: string[] = [];
  for (const s of sites) {
    for (const [nom, poids] of [[s.raison_sociale, 2], [s.ville, 1]] as const) {
      const n = normaliser(nom);
      if (n.length < 4 || !t.includes(n)) continue;
      const score = poids * 1000 + n.length;
      if (score > meilleurScore) {
        meilleurScore = score;
        candidats = [s.client_ref];
      } else if (score === meilleurScore && !candidats.includes(s.client_ref)) {
        candidats.push(s.client_ref);
      }
    }
  }
  if (candidats.length === 1) compte.lieu_ref = candidats[0];

  // Heure de fin : la dernière heure dictée, si le texte parle de fin ou de terminé.
  const heuresDictees = heures(t);
  if (heuresDictees.length > 0 && /\b(fin|fini|finis|termine|terminee|termine|jusqu|finir)\b/.test(t)) {
    compte.heure_fin = heuresDictees[heuresDictees.length - 1];
  }

  // Durée sur site : "45 minutes", "une heure et demie", "1 heure 30", "deux heures".
  const minutes = t.match(/(\d+)\s*(?:min|minutes?)\b/);
  const heureEtDemie = /\b(une|1)\s*heure\s*(et\s*)?(demie|30)\b/.test(t);
  const hm = t.match(/\b(\d+)\s*h(?:eures?)?\s*(\d{2})?\b/);
  const motHeures = t.match(/\b(un|une|deux|trois|quatre|cinq|six|sept|huit)\s*heures?\b/);
  if (minutes) compte.duree_minutes = Number(minutes[1]);
  else if (heureEtDemie) compte.duree_minutes = 90;
  else if (hm && !compte.heure_fin && Number(hm[1]) <= 12) compte.duree_minutes = Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  else if (motHeures) compte.duree_minutes = (NOMBRES[motHeures[1]] ?? 1) * 60;

  // Scénario : du plus particulier au plus général.
  if (/\b(ferme|fermee|inaccessible)\b/.test(t)) compte.statut = "client_ferme" as Statut;
  else if (/\b(absent|absente|personne n a ouvert|pas ouvert|personne)\b/.test(t)) compte.statut = "client_absent";
  else if (/\b(revenir|repasser|pas pu finir|pas pu terminer|commander|manque|pas dans le camion|il faudra)\b/.test(t)) compte.statut = "a_revenir";
  else if (/\b(termine|terminee|fini|finie|repare|reparee|remis en route|fonctionne|c est bon)\b/.test(t)) compte.statut = "terminee_facturable";
  else if (t.length > 0) compte.statut = "autre";

  // Revisite : "revenir dans trois jours".
  const jours = t.match(/revenir dans (\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix) jours?/);
  if (jours) {
    const n = /^\d+$/.test(jours[1]) ? Number(jours[1]) : (NOMBRES[jours[1]] ?? null);
    if (n && n >= 1 && n <= 60) compte.revisite_jours = n;
  }

  // Pièces : référence écrite dans la dictée, ou libellé complet du catalogue.
  compte.aucune_piece = /\b(aucune piece|pas de piece|sans piece|rien pose|rien remplace)\b/.test(t);
  // Une référence doit apparaître en entier. Un libellé ne compte que s'il est précis (long) et unique.
  const occurrences = new Map<string, number>();
  for (const p of catalogue) occurrences.set(normaliser(p.libelle), (occurrences.get(normaliser(p.libelle)) ?? 0) + 1);
  for (const p of catalogue) {
    const ref = normaliser(p.ref);
    const libelle = normaliser(p.libelle);
    // Les références du catalogue ne contiennent que lettres, chiffres et tirets.
    const parRef = new RegExp("(^|[^a-z0-9-])" + ref + "(?![a-z0-9-])").test(t);
    const parLibelle = libelle.length >= 12 && occurrences.get(libelle) === 1 && t.includes(libelle);
    if (parRef || parLibelle) compte.pieces.push({ ref: p.ref, quantite: 1 });
  }

  // Pièce à commander dictée sans référence : on garde la phrase telle quelle, à identifier.
  if (/\b(commander|manque|pas dans le camion|il faut un|il faut une|il faudra)\b/.test(t) && compte.statut === "a_revenir") {
    const phrase = transcript.split(/[.;]/).find((x) => /commander|manque|camion|il faut|il faudra/i.test(x));
    compte.pieces_manquantes.push(`Pièce dictée sans référence : ${(phrase ?? transcript).trim().slice(0, 140)}`);
  }

  compte.notes = transcript.trim().slice(0, 300);
  return compte;
}
