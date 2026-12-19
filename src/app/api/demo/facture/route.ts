import { connection, NextResponse } from "next/server";
import { actionDossier, type ActionDossier } from "@/lib/demo-agent";
import { charger, enregistrer } from "@/lib/demo-store";
import type { Brouillon } from "@/lib/facture-edition";

const GLOBALES = ["nettoyer_tout", "nettoyer_payees", "nettoyer_payees_relancees", "annuler"];
const PAR_DOSSIER = ["enregistrer", "envoyer", "relancer", "paye"];

// Corps : { id, action, brouillon? }. Les actions de nettoyage et d'annulation n'ont pas besoin d'identifiant.
export async function POST(req: Request) {
  await connection();
  const corps = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; brouillon?: unknown } | null;
  const id = typeof corps?.id === "string" ? corps.id : "";
  const action = typeof corps?.action === "string" ? corps.action : "";
  const valide = (GLOBALES.includes(action) && !id) || (PAR_DOSSIER.includes(action) && id !== "");
  if (!valide) return NextResponse.json({ error: "Requête incorrecte." }, { status: 400 });
  const { etat, erreur } = actionDossier((await charger()).etat, id, action as ActionDossier, corps?.brouillon as Brouillon | undefined);
  if (!etat) return NextResponse.json({ error: erreur }, { status: 409 });
  await enregistrer(etat);
  return NextResponse.json({ etat });
}
