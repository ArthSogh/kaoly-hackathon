import { connection, NextResponse } from "next/server";
import { actionDossier, ecrireEtat, lireEtat, type ActionDossier } from "@/lib/demo-agent";
import type { Brouillon } from "@/lib/facture-edition";

// Corps : { id, action, brouillon? } avec action = "enregistrer" | "envoyer" | "relancer" | "paye" (mêmes actions que la gestion).
export async function POST(req: Request) {
  await connection();
  const corps = (await req.json().catch(() => null)) as { id?: unknown; action?: unknown; brouillon?: unknown } | null;
  const id = typeof corps?.id === "string" ? corps.id : "";
  const action = corps?.action;
  const valides = ["enregistrer", "envoyer", "relancer", "paye"];
  if (!id || typeof action !== "string" || !valides.includes(action)) {
    return NextResponse.json({ error: "Requête incorrecte." }, { status: 400 });
  }
  const { etat, erreur } = actionDossier(lireEtat(), id, action as ActionDossier, corps?.brouillon as Brouillon | undefined);
  if (!etat) return NextResponse.json({ error: erreur }, { status: 409 });
  ecrireEtat(etat);
  return NextResponse.json({ etat });
}
