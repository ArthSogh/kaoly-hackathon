import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import catalogueJson from "@/demo-data/catalogue.json";
import stockJson from "@/demo-data/stock.json";
import clientsJson from "@/demo-data/clients.json";
import { traiter, valider, STATUTS, type Catalogue, type Client, type Stock } from "@/lib/post-intervention";
import { emailFacture } from "@/lib/email-facture";
import type { Region } from "@/lib/pricing";

// La clé reste côté serveur : ANTHROPIC_API_KEY dans les variables Vercel.
const client = new Anthropic();
const MODEL = "claude-opus-5-5";

const catalogue = catalogueJson as Catalogue;
const clients = clientsJson as Client[];

const OUTIL = {
  name: "enregistrer_feedback",
  description:
    "Enregistre le compte rendu dicté par le technicien après une intervention : statut, durée, pièces consommées et pièces manquantes.",
  strict: true,
  input_schema: {
    type: "object" as const,
    properties: {
      statut: { type: "string", enum: STATUTS, description: "Issue de l'intervention." },
      duree_minutes: { type: "integer", description: "Temps passé sur site, en minutes." },
      pieces: {
        type: "array",
        description: "Pièces effectivement posées. La référence doit venir du catalogue fourni.",
        items: {
          type: "object",
          properties: {
            ref: { type: "string" },
            quantite: { type: "integer" },
          },
          required: ["ref", "quantite"],
          additionalProperties: false,
        },
      },
      pieces_manquantes: {
        type: "array",
        description: "Pièces dont le technicien a besoin mais qu'il n'a pas, décrites en français, sans référence.",
        items: { type: "string" },
      },
      notes: { type: "string", description: "Résumé court de ce qui a été fait, en français." },
    },
    required: ["statut", "duree_minutes", "pieces", "pieces_manquantes", "notes"],
    additionalProperties: false,
  },
};

const SYSTEM = `Tu lis le compte rendu oral d'un technicien frigoriste après une intervention chez un client.
Appelle toujours l'outil enregistrer_feedback. N'invente rien : si une information manque, mets une valeur prudente et écris-le dans notes.
Statut :
- terminee_facturable : travail fini, le client peut être facturé.
- a_revenir : il faut revenir (pièce à commander, panne non résolue).
- client_absent : personne n'a ouvert.
- client_ferme : site fermé ou non accessible.
- autre : tout le reste.
Pour chaque pièce posée, cherche la référence exacte dans ce catalogue (ref : libellé). Si aucune ne correspond, mets-la dans pieces_manquantes.

Catalogue :
${catalogueJson.map((p) => `${p.ref} : ${p.libelle}`).join("\n")}`;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY non configurée sur le serveur." }, { status: 500 });
  }

  const body = (await req.json().catch(() => null)) as {
    transcript?: unknown;
    client_ref?: unknown;
    stock?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    visite_de_retour?: unknown;
    samedi_ou_astreinte?: unknown;
    equipement_id?: unknown;
    confiance_dictee?: unknown;
  } | null;
  const transcript = typeof body?.transcript === "string" ? body.transcript.trim() : "";
  if (!transcript || transcript.length > 4000) {
    return NextResponse.json({ error: "Compte rendu vide ou trop long." }, { status: 400 });
  }

  const cli = clients.find((c) => c.client_ref === body?.client_ref);
  if (!cli) return NextResponse.json({ error: "Client inconnu." }, { status: 404 });
  const region: Region = cli.ville.toLowerCase().includes("lyon") || cli.ville.toLowerCase().includes("vénissieux") ? "Lyon" : "IDF";
  const stock = (Array.isArray(body?.stock) ? body?.stock : stockJson) as Stock;

  const reponse = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    output_config: { effort: "medium" },
    system: SYSTEM,
    // Pas de tool_choice forcé : Opus 5.5 le refuse. L'instruction du système suffit.
    tools: [OUTIL],
    tool_choice: { type: "auto" },
    messages: [{ role: "user", content: transcript }],
  });

  const appel = reponse.content.find((b) => b.type === "tool_use" && b.name === OUTIL.name);
  if (!appel || appel.type !== "tool_use") {
    return NextResponse.json({ error: "Le compte rendu n'a pas pu être lu. Réessayez ou reformulez." }, { status: 422 });
  }

  const v = valider(appel.input);
  if (!v.ok) return NextResponse.json({ error: v.erreur }, { status: 422 });

  // Vérifie que les références existent vraiment dans le catalogue.
  const inconnues = v.value.pieces.filter((p) => !catalogue.some((c) => c.ref === p.ref));
  if (inconnues.length) {
    v.value.pieces_manquantes.push(...inconnues.map((p) => `Référence inconnue : ${p.ref}`));
    v.value.pieces = v.value.pieces.filter((p) => !inconnues.includes(p));
  }

  const resultat = traiter({
    feedback: v.value,
    client: cli,
    region,
    catalogue,
    stock,
    date: new Date(),
    visiteDeRetour: body?.visite_de_retour === true,
    samediOuAstreinte: body?.samedi_ou_astreinte === true,
    equipementId: typeof body?.equipement_id === "string" ? body.equipement_id : undefined,
  });

  // Compréhension de la dictée : confiance moyenne donnée par le navigateur (0 à 1), null si texte saisi au clavier.
  const conf = typeof body?.confiance_dictee === "number" ? body.confiance_dictee : null;
  const comprehension = conf !== null && conf > 0 ? Math.round(Math.min(1, conf) * 100) : null;

  // Brouillon de mail : le technicien ne l'envoie pas, le relecteur valide puis joint la facture.
  const email = resultat.facture
    ? emailFacture({
        numero: resultat.facture.numero,
        client: cli.raison_sociale,
        date: new Date(resultat.facture.date_facture),
        totalHt: resultat.facture.total_ht,
        totalTtc: resultat.facture.total_ttc,
        piecesPosees: resultat.feedback.pieces
          .map((p) => catalogue.find((c) => c.ref === p.ref)?.libelle)
          .filter((x): x is string => Boolean(x)),
      })
    : null;

  return NextResponse.json({
    ...resultat,
    comprehension,
    email,
    client: {
      client_ref: cli.client_ref,
      raison_sociale: cli.raison_sociale,
      adresse: cli.adresse,
      region,
      formule: resultat.contrat_applique.startsWith("Contrat") ? cli.contrat?.formule ?? null : null,
      contrat_id: cli.contrat?.contrat_id ?? null,
    },
    localisation: typeof body?.latitude === "number" && typeof body?.longitude === "number" ? { latitude: body.latitude, longitude: body.longitude } : null,
  });
}
