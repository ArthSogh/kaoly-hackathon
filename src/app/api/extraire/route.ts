import { SERVICES_EXTERNES_COUPES } from "@/lib/arret";
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import catalogueJson from "@/demo-data/catalogue.json";
import clientsJson from "@/demo-data/clients.json";
import { STATUTS, type Catalogue, type Client } from "@/lib/post-intervention";
import { champsManquants, fusionner, type Compte } from "@/lib/compte-rendu";
import { extraireLocalement } from "@/lib/extraction-locale";

// La clé reste côté serveur : ANTHROPIC_API_KEY dans les variables Vercel.
const MODEL = "claude-opus-5-5";

const catalogue = catalogueJson as Catalogue;
const clients = clientsJson as Client[];

const OUTIL = {
  name: "extraire_compte_rendu",
  description:
    "Extrait du compte rendu dicté par le technicien les champs à renseigner : lieu, durée, scénario, pièces posées, pièces manquantes.",
  strict: true,
  input_schema: {
    type: "object" as const,
    properties: {
      lieu_ref: {
        type: "string",
        description: "Référence client du site (ex. CLI-10008) si le technicien le nomme. Chaîne vide si non dit.",
      },
      duree_minutes: { type: "integer", description: "Temps passé sur site, en minutes. 0 si non dit." },
      statut: {
        type: "string",
        enum: [...STATUTS, "inconnu"],
        description: "Scénario de fin d'intervention. 'inconnu' si non dit.",
      },
      aucune_piece: {
        type: "boolean",
        description: "true seulement si le technicien dit explicitement qu'il n'a posé aucune pièce.",
      },
      pieces: {
        type: "array",
        description: "Pièces posées ou consommées. La référence doit venir du catalogue fourni.",
        items: {
          type: "object",
          properties: { ref: { type: "string" }, quantite: { type: "integer" } },
          required: ["ref", "quantite"],
          additionalProperties: false,
        },
      },
      pieces_manquantes: {
        type: "array",
        description: "Pièces dont le technicien a besoin mais qu'il n'a pas, décrites en français, sans référence.",
        items: { type: "string" },
      },
      revisite_jours: {
        type: "integer",
        description: "Si le technicien dit qu'il faut revenir dans un certain délai (ex. « revenir dans deux jours »), ce nombre de jours. 0 si non dit.",
      },
      heure_fin: { type: "string", description: "Heure de fin effective au format HH:MM si le technicien la dit (ex. « fini à 10h30 »), sinon chaîne vide." },
      notes: { type: "string", description: "Résumé très court de ce qui a été fait, en français." },
    },
    required: ["lieu_ref", "duree_minutes", "statut", "aucune_piece", "pieces", "pieces_manquantes", "revisite_jours", "heure_fin", "notes"],
    additionalProperties: false,
  },
};

const SYSTEM = `Tu lis le compte rendu oral d'un technicien frigoriste après une intervention.
Appelle toujours l'outil extraire_compte_rendu. N'invente rien : ce qui n'est pas dit reste vide, 0, 'inconnu' ou false.
Scénarios :
- terminee_facturable : travail fini, le client peut être facturé.
- a_revenir : il faut revenir (pièce à commander, panne non résolue).
- client_absent : personne n'a ouvert.
- client_ferme : site fermé ou non accessible.
- autre : tout le reste.

Sites clients (référence : nom) :
${clients.map((c) => `${c.client_ref} : ${c.raison_sociale}, ${c.ville}`).join("\n")}

Pour chaque pièce posée, cherche la référence exacte dans ce catalogue (ref : libellé). Si aucune ne correspond, mets-la dans pieces_manquantes.
Catalogue :
${catalogue.map((p) => `${p.ref} : ${p.libelle}`).join("\n")}`;

type Entree = { transcript?: unknown; compte?: unknown };

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Entree | null;
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
  if (!transcript || transcript.length > 4000) {
    return NextResponse.json({ error: "Dictée vide ou trop longue." }, { status: 400 });
  }
  const actuel = (body?.compte ?? null) as Compte | null;
  if (process.env.ANTHROPIC_API_KEY && !SERVICES_EXTERNES_COUPES) {
    try {
      return await extraireAvecClaude(transcript, actuel);
    } catch {
      // Claude indisponible ou réponse inexploitable : la lecture locale prend le relais.
    }
  }
  return reponseLocale(transcript, actuel);
}

// Secours sans clé API ni réseau : règles locales, mêmes champs.
function reponseLocale(transcript: string, actuel: Compte | null) {
  const lu = extraireLocalement(transcript, clients, catalogue);
  const compte = actuel ? fusionner(actuel, lu) : lu;
  return NextResponse.json({ compte, manquants: champsManquants(compte), source: "locale" });
}

async function extraireAvecClaude(transcript: string, actuel: Compte | null) {
  const client = new Anthropic();

  const message = actuel
    ? `Compte rendu déjà renseigné (ne pas effacer ce qui est rempli, compléter seulement) :\n${JSON.stringify(actuel)}\n\nDictée complémentaire :\n${transcript}`
    : transcript;

  const reponse = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    output_config: { effort: "medium" },
    system: SYSTEM,
    tools: [OUTIL],
    tool_choice: { type: "auto" },
    messages: [{ role: "user", content: message }],
  });

  const appel = reponse.content.find((b) => b.type === "tool_use" && b.name === OUTIL.name);
  if (!appel || appel.type !== "tool_use") {
    throw new Error("Pas de réponse exploitable de l'outil.");
  }

  const e = appel.input as {
    lieu_ref: string;
    duree_minutes: number;
    statut: string;
    aucune_piece: boolean;
    pieces: { ref: string; quantite: number }[];
    pieces_manquantes: string[];
    revisite_jours: number;
    heure_fin: string;
    notes: string;
  };

  // Ce que l'IA propose est vérifié par le code : site connu, scénario connu, références du catalogue.
  const pieces: Compte["pieces"] = [];
  const manquantes = [...e.pieces_manquantes];
  for (const p of e.pieces) {
    if (catalogue.some((c) => c.ref === p.ref)) pieces.push({ ref: p.ref, quantite: Math.max(1, Math.floor(p.quantite || 1)) });
    else manquantes.push(`Référence inconnue : ${p.ref}`);
  }
  const extrait: Compte = {
    lieu_ref: clients.some((c) => c.client_ref === e.lieu_ref) ? e.lieu_ref : null,
    duree_minutes: e.duree_minutes > 0 ? Math.round(e.duree_minutes) : null,
    statut: STATUTS.includes(e.statut as Compte["statut"] & string) ? (e.statut as Compte["statut"]) : null,
    aucune_piece: e.aucune_piece,
    pieces,
    pieces_manquantes: manquantes,
    revisite_jours: e.revisite_jours >= 1 && e.revisite_jours <= 60 ? Math.round(e.revisite_jours) : null,
    notes: String(e.notes ?? "").slice(0, 1000),
    heure_fin: /^([01]\d|2[0-3]):[0-5]\d$/.test(e.heure_fin ?? "") ? e.heure_fin : null,
  };

  const compte = actuel ? fusionner(actuel, extrait) : extrait;
  return NextResponse.json({ compte, manquants: champsManquants(compte), source: "claude" });
}
