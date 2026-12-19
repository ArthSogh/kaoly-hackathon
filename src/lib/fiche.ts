// Fiche de fin d'intervention : les informations obligatoires avant de clore et de facturer.
import clientsJson from "@/demo-data/clients.json";
import type { Client } from "./post-intervention";

export type Fiche = {
  client: string;
  lieu: string;
  travaux: string;
  pieces: string; // pièces posées, ou « aucune »
  duree_minutes: number; // 0 : non dite
  repasser: "oui" | "non" | "";
  incoherence: string; // erreur ou contradiction repérée par le modèle
};

export const FICHE_VIDE: Fiche = { client: "", lieu: "", travaux: "", pieces: "", duree_minutes: 0, repasser: "", incoherence: "" };

const CLIENTS = clientsJson as unknown as Client[];

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-'’]/g, " ");

// Retrouve le client dans la base d'après le nom et le lieu dits. Entre plusieurs sites, le client de la démo d'abord.
export function trouverClient(nom: string, lieu: string): Client | null {
  const dit = norm(`${nom} ${lieu}`);
  const candidats = CLIENTS.filter((c) => {
    const ville = norm(c.ville);
    const enseigne = norm(c.raison_sociale).replace(ville, "").trim();
    return enseigne !== "" && dit.includes(enseigne) && dit.includes(ville.split(" ")[0]);
  });
  return candidats.find((c) => c.client_ref === "CLI-10011") ?? candidats[0] ?? null;
}

// Le technicien annonce-t-il une fin d'intervention ? Vérifié par le code, sans dépendre du modèle.
export function finDite(texte: string): boolean {
  const t = norm(texte);
  if (/ne (fonctionne|marche)|pas (repare|termine|fini|pu)|pas en stock|manqu|a commander/.test(t)) return false;
  if (/\b(termine|terminee|fini|finie|changee?|remplacee?|reparee?|fonctionne|refait des glacons|c est bon)\b/.test(t)) return true;
  // Un travail décrit, suivi d'une durée ou d'une consigne de retour, annonce aussi la fin de l'intervention.
  return /\b(controlee?|nettoyee?|verifiee?|posee?|entretenue?|depannee?|installee?|reglee?|debouchee?|detartree?)\b/.test(t) && /repasser|sur place|\bminutes?\b|\bheures?\b/.test(t);
}

// Le technicien dit-il de facturer dès maintenant, même s'il doit repasser ? (« on peut facturer », « à facturer »)
export function factureDite(texte: string): boolean {
  const t = norm(texte);
  if (/\b(pas|rien)( +\w+){0,3} +factur|factur\w* +(pas|rien)\b/.test(t)) return false;
  return /\b(on peut|tu peux|vous pouvez|il faut|peut etre|a) +factur|\bfacturez\b/.test(t);
}

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// Jour et heure de retour dictés (« dimanche à 14h », « demain à 9 heures »). Vide si non dits.
export function dateDite(texte: string, aujourdhui: string): { jour: string | null; creneau: string | null } {
  const t = norm(texte);
  const [a, m, j] = aujourdhui.split("-").map(Number);
  const dans = (n: number) => new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
  const nom = JOURS.findIndex((x) => new RegExp(`\\b${x}\\b`).test(t));
  const ecart = nom >= 0 ? (nom - new Date(Date.UTC(a, m - 1, j)).getUTCDay() + 7) % 7 || 7 : /apres demain/.test(t) ? 2 : /\bdemain\b/.test(t) ? 1 : null;
  const h = t.match(/\ba (\d{1,2}) ?(?:heures?|h|:) ?(\d{2})?/);
  return {
    jour: ecart === null ? null : dans(ecart),
    creneau: h && Number(h[1]) < 24 ? `${h[1].padStart(2, "0")}:${h[2] ?? "00"}` : null,
  };
}

// Lecture par règles (sans modèle) de ce que le technicien a dit.
export function ficheParRegles(texte: string): Fiche {
  const t = norm(texte);
  const client = CLIENTS.find((c) => {
    const enseigne = norm(c.raison_sociale).replace(norm(c.ville), "").trim();
    return enseigne !== "" && t.includes(enseigne);
  });
  const ville = CLIENTS.find((c) => t.includes(norm(c.ville).split(" ")[0]))?.ville ?? "";
  const travail = texte.split(/[.!\n]/).find((p) => /(remplac|chang|nettoy|repar|controle|entret|pose|detartr|debouch|regl)/.test(norm(p)));
  // « à 14h » est un horaire, pas une durée.
  const sansHoraire = t.replace(/\ba \d{1,2} ?(?:heures?|h|:) ?(\d{2})?/g, "");
  const heures = sansHoraire.match(/(\d+)\s*(?:h|heures?)\b\s*(\d{1,2})?/);
  const minutes = t.match(/(\d+)\s*(?:minutes?|min)\b/);
  const duree = heures ? Number(heures[1]) * 60 + Number(heures[2] ?? 0) : minutes ? Number(minutes[1]) : /une heure/.test(t) ? 60 : /deux heures/.test(t) ? 120 : /trois heures/.test(t) ? 180 : /demi heure/.test(t) ? 30 : 0;
  const pieces = /aucune piece|pas de piece/.test(t) ? "aucune" : (texte.match(/POMPE-[A-Z]+-\d+/gi)?.join(", ") ?? (t.match(/pompe|filtre|sonde|condensateur|joint|ventilateur|compresseur|resistance|thermostat/)?.[0] ?? ""));
  const repasser = /pas (besoin |la peine )?(de )?repasser|pas a repasser|inutile de repasser|aucune revisite|rien a prevoir/.test(t)
    ? "non"
    : /repasser|revenir|revisite/.test(t)
      ? "oui"
      : "";
  return { ...FICHE_VIDE, client: client ? norm(client.raison_sociale).replace(norm(client.ville), "").trim() : "", lieu: ville, travaux: travail?.trim() ?? "", pieces, duree_minutes: duree, repasser };
}

// Ce qu'il reste à demander, dans les mots du technicien.
export function manquants(f: Fiche): string[] {
  const m: string[] = [];
  if (!f.client) m.push("le nom du client");
  if (!f.lieu) m.push("la localisation (ville ou adresse)");
  if (f.client && f.lieu && !trouverClient(f.client, f.lieu)) m.push(`le client exact (« ${f.client} » à « ${f.lieu} » est introuvable dans la base)`);
  if (!f.travaux) m.push("l'intervention réalisée");
  if (!f.pieces) m.push("les pièces posées (ou « aucune pièce »)");
  if (!f.duree_minutes) m.push("la durée passée sur place");
  if (!f.repasser) m.push("s'il faut repasser (oui ou non)");
  return m;
}

export function resumeFiche(f: Fiche): string {
  return [`Client : ${f.client}`, `Lieu : ${f.lieu}`, `Intervention : ${f.travaux}`, `Pièces : ${f.pieces}`, `Durée : ${f.duree_minutes} min`, `À repasser : ${f.repasser}`].join("\n");
}
