// Décision de l'agent par Claude Haiku (serveur uniquement : la clé ANTHROPIC_API_KEY reste côté serveur).
// Claude répond par un appel d'outil structuré. Le code vérifie chaque valeur avant de l'appliquer.
import Anthropic from "@anthropic-ai/sdk";
import { POMPES, libellePompe, tachesRevisite, type Decision, type Etat } from "./demo-agent";

const MODELE = "claude-haiku-5-5";
const refsValides = new Set(POMPES.map((p) => p.ref));

const OUTIL = {
  name: "decider_action",
  description:
    "Décide ce que l'agent fait à partir du compte rendu du technicien : créer une revisite, clore une intervention, facturer, ou poser une question de précision.",
  strict: true,
  input_schema: {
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
    ],
    additionalProperties: false,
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
- Réparation terminée (pièce changée, machine qui refait des glaçons) : cloturer_revisite = true et facture = true, s'il existe une revisite ouverte.
- Rien d'actionnable : tout à false, message court.
- N'invente jamais une référence : piece_ref doit venir exactement de cette liste : ${POMPES.map((p) => `${p.ref} (${p.libelle})`).join(", ")}.

Interventions ouvertes :
${ouvertes || "- aucune"}`;
}

export async function decideAvecHaiku(texte: string, etat: Etat, reponse?: string): Promise<Decision | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const client = new Anthropic();
    const contexte = etat.attente && reponse !== undefined
      ? `Question posée au technicien : « ${etat.attente.question.texte} ». Compte rendu d'origine : « ${etat.attente.texte} ». Réponse du technicien : pompe ${reponse}.`
      : `Compte rendu du technicien : « ${texte} »`;
    const reponse_api = await client.messages.create({
      model: MODELE,
      max_tokens: 1024,
      system: consigne(etat),
      tools: [OUTIL],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: contexte }],
    });
    const appel = reponse_api.content.find((b) => b.type === "tool_use" && b.name === OUTIL.name);
    if (!appel || appel.type !== "tool_use") return null;
    const e = appel.input as {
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
    };
    // Vérification du code : références du catalogue uniquement, bornes respectées.
    const piece = refsValides.has(e.piece_ref) ? e.piece_ref : null;
    const choix = e.question_choix.filter((r) => refsValides.has(r)).map((r) => ({ ref: r, libelle: libellePompe(r) }));
    const question = e.question_texte && choix.length > 0 ? { texte: e.question_texte, choix } : null;
    const creer = e.creer_revisite && piece !== null;
    return {
      message: String(e.message ?? "").slice(0, 200),
      question,
      creer_revisite: creer,
      revisite_jours: Number.isInteger(e.revisite_jours) ? e.revisite_jours : 2,
      revisite_creneau: e.revisite_creneau,
      piece_ref: piece,
      taches: creer ? (e.taches.length > 0 ? e.taches.map((x) => String(x).slice(0, 120)) : tachesRevisite(piece as string)) : [],
      cloturer_revisite: e.cloturer_revisite,
      facture: e.facture,
    };
  } catch {
    // Claude indisponible : la démo continue avec les règles de secours.
    return null;
  }
}
