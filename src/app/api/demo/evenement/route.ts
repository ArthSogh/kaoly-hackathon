import { connection, NextResponse } from "next/server";
import { appliquer, decisionParRegles, ecrireEtat, lireEtat, reinitialiser } from "@/lib/demo-agent";
import { decideAvecHaiku } from "@/lib/agent-haiku";

// Corps : { texte } pour un compte rendu, { reponse } pour répondre à une question, { reset: true } pour recommencer la démo.
export async function POST(req: Request) {
  await connection();
  const corps = (await req.json().catch(() => null)) as { texte?: unknown; reponse?: unknown; reset?: unknown } | null;
  if (corps?.reset === true) {
    const etat = reinitialiser();
    return NextResponse.json({ resultat: null, etat });
  }
  const texte = typeof corps?.texte === "string" ? corps.texte.trim() : "";
  const reponse = typeof corps?.reponse === "string" ? corps.reponse : undefined;
  if (!texte && reponse === undefined) {
    return NextResponse.json({ error: "Compte rendu vide." }, { status: 400 });
  }
  if (texte.length > 2000) return NextResponse.json({ error: "Compte rendu trop long." }, { status: 400 });

  const etat = lireEtat();
  // La réponse à une question reprend le compte rendu d'origine.
  const source = reponse !== undefined && etat.attente ? etat.attente.texte : texte;
  const haiku = await decideAvecHaiku(source, etat, reponse);
  const decision = haiku ?? decisionParRegles(source, etat, reponse);
  const { etat: apres, resultat } = appliquer(etat, source, decision, haiku ? "claude" : "regles", reponse);
  ecrireEtat(apres);
  return NextResponse.json({ resultat, etat: apres });
}
