import { connection, NextResponse } from "next/server";
import { appliquer, decisionParRegles, reinitialiser } from "@/lib/demo-agent";
import { decideAvecIA } from "@/lib/agent-ia";
import { charger, enregistrer } from "@/lib/demo-store";

export const maxDuration = 60;

// Corps : { texte } pour un compte rendu, { reponse } pour répondre à une question, { reset: true } pour recommencer la démo.
export async function POST(req: Request) {
  await connection();
  const corps = (await req.json().catch(() => null)) as { texte?: unknown; reponse?: unknown; reset?: unknown } | null;
  if (corps?.reset === true) {
    const etat = reinitialiser();
    await enregistrer(etat);
    return NextResponse.json({ resultat: null, etat });
  }
  const texte = typeof corps?.texte === "string" ? corps.texte.trim() : "";
  const reponse = typeof corps?.reponse === "string" ? corps.reponse : undefined;
  if (!texte && reponse === undefined) {
    return NextResponse.json({ error: "Compte rendu vide." }, { status: 400 });
  }
  if (texte.length > 2000) return NextResponse.json({ error: "Compte rendu trop long." }, { status: 400 });

  const { etat } = await charger();
  // La réponse à une question reprend le compte rendu d'origine.
  const source = reponse !== undefined && etat.attente ? etat.attente.texte : texte;
  const ia = await decideAvecIA(source, etat, reponse);
  // L'appel au modèle prend quelques secondes : on repart de l'état le plus récent avant d'appliquer.
  const { etat: recent } = await charger();
  const decision = ia ?? decisionParRegles(source, recent, reponse);
  const { etat: apres, resultat } = appliquer(recent, source, decision, ia ? "ia" : "regles", reponse);
  await enregistrer(apres);
  return NextResponse.json({ resultat, etat: apres });
}
