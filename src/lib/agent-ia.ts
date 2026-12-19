// Décision de l'agent par un modèle de langage (Gemini, ou Mistral en secours ; clés côté serveur).
// Le modèle répond par un appel d'outil structuré. Le code vérifie chaque valeur avant de l'appliquer.
import { POMPES, libellePompe, tachesRevisite, type Decision, type Etat } from "./demo-agent";
import { appelerOutil } from "./llm";
import type { Fiche } from "./fiche";

const refsValides = new Set(POMPES.map((p) => p.ref));

const OUTIL = {
  type: "function" as const,
  function: {
    name: "decider_action",
    description:
      "Décide ce que l'agent fait à partir du compte rendu du technicien : créer une revisite, clore une intervention, facturer, ou poser une question de précision.",
    parameters: {
      type: "object" as const,
      properties: {
        message: { type: "string", description: "Phrase courte, en français, pour le technicien." },
        question_texte: { type: "string", description: "Question de précision à poser au technicien. Chaîne vide si aucune." },
        question_choix: {
          type: "array",
          description: "Références de pompes proposées dans la question. Liste vide si aucune question.",
          items: { type: "string" },
        },
        creer_revisite: { type: "boolean", description: "true si une pièce manque et qu'il faut revenir : créer la revisite." },
        revisite_jours: { type: "integer", description: "Délai de la revisite en jours (2 par défaut, ou le délai dicté)." },
        revisite_creneau: { type: "string", description: "Heure de début au format HH:MM. 09:00 par défaut." },
        piece_ref: { type: "string", description: "Référence exacte de la pompe concernée, du catalogue. Chaîne vide si inconnue." },
        taches: { type: "array", description: "Tâches de la revisite, courtes, à l'infinitif.", items: { type: "string" } },
        cloturer_revisite: { type: "boolean", description: "true si le technicien dit que la pièce est changée et la réparation faite." },
        facture: { type: "boolean", description: "true si l'intervention est close et doit être facturée." },
      client_nom: { type: "string", description: "Nom du client dit par le technicien. Chaîne vide s'il ne l'a pas dit." },
      lieu: { type: "string", description: "Ville ou adresse dite par le technicien. Chaîne vide si non dite." },
      travaux: { type: "string", description: "Ce qui a été fait, résumé en une phrase. Chaîne vide si non dit (« j'ai terminé » seul ne dit rien)." },
      pieces_posees: { type: "string", description: "Pièces posées, ou « aucune » s'il le dit. Chaîne vide si non dit." },
      duree_minutes: { type: "integer", description: "Durée passée sur place en minutes. 0 si non dite." },
      repasser: { type: "string", description: "« oui » ou « non » : faut-il repasser. Chaîne vide si non dit." },
      incoherence: { type: "string", description: "Contradiction ou erreur manifeste du compte rendu à faire préciser, sinon chaîne vide." },
      },
      required: [
        "message",
        "question_texte",
        "question_choix",
        "creer_revisite",
        "revisite_jours",
        "revisite_creneau",
        "piece_ref",
        "taches",
        "cloturer_revisite",
        "facture",
        "client_nom",
        "lieu",
        "travaux",
        "pieces_posees",
        "duree_minutes",
        "repasser",
        "incoherence",
      ],
    },
  },
};

function consigne(etat: Etat): string {
  const ouvertes = etat.interventions
    .filter((i) => i.statut === "a_faire")
    .map((i) => `- ${i.titre} (${i.technicien}, ${i.jour}, ${i.creneau}, pièce : ${i.piece_ref ? libellePompe(i.piece_ref) : "aucune"})`)
    .join("\n");
  return `Tu es l'agent d'un service de maintenance de machines à glaçons et de frigorifiques (démo, données fictives).
Tu reçois le compte rendu oral d'un technicien, transcrit. Tu décides quoi faire sur l'agenda et la facturation, en appelant l'outil decider_action.

Règles :
- Pompe manquante ou à commander : créer une revisite (creer_revisite = true), à J+2 sauf délai dicté, pour Cédric, avec les tâches : prendre la pompe au stock, réparer, compléter le compte rendu.
- Pompe manquante sans référence exacte : poser une question (question_texte) avec 2 à 3 références de pompes proposées (question_choix). Ne crée rien tant que la référence n'est pas connue.
- Fin d'intervention (travail terminé, réparation ou entretien fait, pièce changée) : cloturer_revisite = true et facture = true, qu'une revisite soit ouverte ou non. Si le technicien dit qu'on peut facturer, facture = true même s'il faut repasser. piece_ref = la pompe posée si le technicien la cite.
- Rien d'actionnable : tout à false, message court.
- N'invente aucune information de la fiche (client, lieu, travaux, pièces, durée, repasser) : laisse vide ce que le technicien n'a pas dit.
- N'invente jamais une référence : piece_ref doit venir exactement de cette liste : ${POMPES.map((p) => `${p.ref} (${p.libelle})`).join(", ")}.

Interventions ouvertes :
${ouvertes || "- aucune"}`;
}

export async function decideAvecIA(texte: string, etat: Etat, reponse?: string): Promise<Decision | null> {
  const contexte = etat.attente && reponse !== undefined
    ? `Question posée au technicien : « ${etat.attente.question.texte} ». Compte rendu d'origine : « ${etat.attente.texte} ». Réponse du technicien : pompe ${reponse}.`
    : `Compte rendu du technicien : « ${texte} »`;
  try {
    const entree = await appelerOutil(consigne(etat), contexte, OUTIL);
    if (!entree) return null;
    const e = entree as unknown as {
      message: string;
      question_texte: string;
      question_choix: string[];
      creer_revisite: boolean;
      revisite_jours: number;
      revisite_creneau: string;
      piece_ref: string;
      taches: string[];
      cloturer_revisite: boolean;
      facture: boolean;
      client_nom?: string;
      lieu?: string;
      travaux?: string;
      pieces_posees?: string;
      duree_minutes?: number;
      repasser?: string;
      incoherence?: string;
    };
    const t = (v: unknown) => String(v ?? "").trim().slice(0, 200);
    const fiche: Fiche = {
      client: t(e.client_nom),
      lieu: t(e.lieu),
      travaux: t(e.travaux),
      pieces: t(e.pieces_posees),
      duree_minutes: Number(e.duree_minutes) > 0 ? Math.min(Math.round(Number(e.duree_minutes)), 720) : 0,
      repasser: /^oui/i.test(t(e.repasser)) ? "oui" : /^non/i.test(t(e.repasser)) ? "non" : "",
      incoherence: t(e.incoherence),
    };
    // Vérification du code : références du catalogue uniquement, bornes respectées.
    const piece = refsValides.has(e.piece_ref) ? e.piece_ref : null;
    const choix = (e.question_choix ?? []).filter((r) => refsValides.has(r)).map((r) => ({ ref: r, libelle: libellePompe(r) }));
    const question = e.question_texte && choix.length > 0 ? { texte: e.question_texte, choix } : null;
    const creer = e.creer_revisite && piece !== null;
    return {
      message: String(e.message ?? "").slice(0, 200),
      question,
      creer_revisite: creer,
      revisite_jours: Number.isInteger(e.revisite_jours) ? e.revisite_jours : 2,
      revisite_creneau: e.revisite_creneau,
      piece_ref: piece,
      taches: creer ? (e.taches?.length ? e.taches.map((x) => String(x).slice(0, 120)) : tachesRevisite(piece as string)) : [],
      cloturer_revisite: e.cloturer_revisite,
      facture: e.facture,
      fiche,
    };
  } catch {
    // Réponse inexploitable : la démo continue avec les règles de secours.
    return null;
  }
}
