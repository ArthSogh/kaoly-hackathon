import { connection, NextResponse } from "next/server";
import { MESSAGE_COUPE, SERVICES_EXTERNES_COUPES } from "@/lib/arret";

export const maxDuration = 30;

// Traduit la page renvoyée par Google en une cause lisible.
function cause(statut: number, page: string): string {
  const texte = page.replace(/<(style|script)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (statut === 401 || statut === 403 || /ServiceLogin|accounts\.google\.com/.test(page)) return "Google demande une connexion : redéployez avec l'accès « Tout le monde » (pas « avec un compte Google »).";
  if (statut === 404) return "Adresse introuvable : recopiez l'URL du déploiement, celle qui finit par /exec.";
  return `Réponse du script (${statut}) : ${texte.slice(0, 250)}`;
}

// Envoie la facture par le script Google du présentateur (docs/envoi-mail.gs), qui n'écrit qu'à lui-même.
// Corps : { url?, numero, destinataire, objet, corps, html }.
export async function POST(req: Request) {
  await connection();
  // Aucun mail ne part : le front retombe sur un envoi simulé (statut 501).
  if (SERVICES_EXTERNES_COUPES) return NextResponse.json({ error: MESSAGE_COUPE }, { status: 501 });
  const d = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const texte = (cle: string) => (typeof d?.[cle] === "string" ? (d[cle] as string) : "");
  const url = process.env.MAIL_WEBHOOK_URL ?? texte("url");
  // Seules les adresses Apps Script sont acceptées.
  if (!url.startsWith("https://script.google.com/macros/s/")) {
    return NextResponse.json({ error: "Envoi réel non configuré." }, { status: 501 });
  }
  if (!texte("objet") || !texte("html") || texte("html").length > 200_000) {
    return NextResponse.json({ error: "Facture incomplète." }, { status: 400 });
  }
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ numero: texte("numero"), destinataire: texte("destinataire"), objet: texte("objet"), corps: texte("corps"), html: texte("html") }),
      signal: AbortSignal.timeout(25000),
    });
    const reponse = await r.text();
    if (r.ok && /"ok"\s*:\s*true/.test(reponse)) return NextResponse.json({ envoye: true });
    console.error("envoi", r.status, reponse.slice(0, 500));
    return NextResponse.json({ error: `Le mail n'est pas parti. ${cause(r.status, reponse)}` }, { status: 502 });
  } catch (e) {
    console.error("envoi", e);
    return NextResponse.json({ error: "Le mail n'est pas parti : le script Google n'a pas répondu à temps." }, { status: 502 });
  }
}
