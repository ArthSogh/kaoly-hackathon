import { NextResponse } from "next/server";
import catalogueJson from "@/demo-data/catalogue.json";
import stockJson from "@/demo-data/stock.json";
import clientsJson from "@/demo-data/clients.json";
import { traiter, type Catalogue, type Client, type Stock } from "@/lib/post-intervention";
import { champsManquants, type Compte } from "@/lib/compte-rendu";
import { emailFacture } from "@/lib/email-facture";
import type { Region } from "@/lib/pricing";

const catalogue = catalogueJson as Catalogue;
const clients = clientsJson as Client[];

type Entree = {
  compte?: unknown;
  stock?: unknown;
  visite_de_retour?: unknown;
  samedi_ou_astreinte?: unknown;
  confiance_dictee?: unknown;
  latitude?: unknown;
  longitude?: unknown;
};

// Envoi du compte rendu validé par le technicien : calcul de la facture, mail brouillon, stock.
// Rien n'est envoyé à un client : le mail part depuis l'interface gestionnaire, après validation.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Entree | null;
  const compte = (body?.compte ?? null) as Compte | null;
  if (!compte) return NextResponse.json({ error: "Compte rendu absent." }, { status: 400 });

  const manque = champsManquants(compte);
  if (manque.length > 0) {
    return NextResponse.json({ error: "Champs obligatoires manquants.", manquants: manque }, { status: 422 });
  }

  const cli = clients.find((c) => c.client_ref === compte.lieu_ref);
  if (!cli) return NextResponse.json({ error: "Site inconnu." }, { status: 404 });
  const region: Region = cli.ville.toLowerCase().includes("lyon") || cli.ville.toLowerCase().includes("vénissieux") ? "Lyon" : "IDF";
  const stock = (Array.isArray(body?.stock) ? body?.stock : stockJson) as Stock;

  const resultat = traiter({
    feedback: {
      statut: compte.statut!,
      duree_minutes: compte.duree_minutes!,
      pieces: compte.pieces,
      pieces_manquantes: compte.pieces_manquantes,
      notes: compte.notes,
    },
    client: cli,
    region,
    catalogue,
    stock,
    date: new Date(),
    visiteDeRetour: body?.visite_de_retour === true,
    samediOuAstreinte: body?.samedi_ou_astreinte === true,
  });

  // Compréhension de la dictée : confiance moyenne du navigateur (0 à 1), null si saisie au clavier.
  const conf = typeof body?.confiance_dictee === "number" ? body.confiance_dictee : null;
  const comprehension = conf !== null && conf > 0 ? Math.round(Math.min(1, conf) * 100) : null;

  const email = resultat.facture
    ? emailFacture({
        numero: resultat.facture.numero,
        client: cli.raison_sociale,
        date: new Date(resultat.facture.date_facture),
        totalHt: resultat.facture.total_ht,
        totalTtc: resultat.facture.total_ttc,
        piecesPosees: compte.pieces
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
    localisation:
      typeof body?.latitude === "number" && typeof body?.longitude === "number" ? { latitude: body.latitude, longitude: body.longitude } : null,
  });
}
