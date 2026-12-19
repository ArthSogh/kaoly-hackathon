import { connection, NextResponse } from "next/server";
import { actionFacture, ecrireEtat, lireEtat, type ActionFacture } from "@/lib/demo-agent";

// Corps : { numero, action } avec action = "envoyer" | "relancer" | "paye" (mêmes actions que la gestion).
export async function POST(req: Request) {
  await connection();
  const corps = (await req.json().catch(() => null)) as { numero?: unknown; action?: unknown } | null;
  const numero = typeof corps?.numero === "string" ? corps.numero : "";
  const action = corps?.action;
  if (!numero || (action !== "envoyer" && action !== "relancer" && action !== "paye")) {
    return NextResponse.json({ error: "Requête incorrecte." }, { status: 400 });
  }
  const { etat, erreur } = actionFacture(lireEtat(), numero, action as ActionFacture);
  if (!etat) return NextResponse.json({ error: erreur }, { status: 409 });
  ecrireEtat(etat);
  return NextResponse.json({ etat });
}
