import { connection, NextResponse } from "next/server";

export const maxDuration = 30;

// Envoie la facture par le script Google du présentateur (docs/envoi-mail.gs), qui n'écrit qu'à lui-même.
// Corps : { url?, numero, destinataire, objet, corps, html }.
export async function POST(req: Request) {
  await connection();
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
    const retour = (await r.json().catch(() => null)) as { ok?: boolean } | null;
    if (!r.ok || !retour?.ok) throw new Error(`script ${r.status}`);
    return NextResponse.json({ envoye: true });
  } catch (e) {
    console.error("envoi", e);
    return NextResponse.json({ error: "Le mail n'est pas parti : vérifiez le script Google (accès « tout le monde »)." }, { status: 502 });
  }
}
