// Fournisseurs d'IA de la démo (serveur uniquement) : Gemini d'abord (palier gratuit), Mistral en secours.
import { SERVICES_EXTERNES_COUPES } from "./arret";

export type Fournisseur = { nom: "gemini" | "mistral"; cle: string };

export function fournisseurs(): Fournisseur[] {
  if (SERVICES_EXTERNES_COUPES) return [];
  const gemini = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  const mistral = process.env.MISTRAL_API_KEY;
  return [
    ...(gemini ? [{ nom: "gemini" as const, cle: gemini }] : []),
    ...(mistral ? [{ nom: "mistral" as const, cle: mistral }] : []),
  ];
}

const CHAT = {
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", modeles: ["gemini-flash-lite-latest", "gemini-flash-latest"] },
  mistral: { url: "https://api.mistral.ai/v1/chat/completions", modeles: ["mistral-small-latest", "open-mistral-nemo"] },
};

type Outil = { type: "function"; function: { name: string; description: string; parameters: object } };

// Demande un appel d'outil et retourne ses arguments. null si aucun fournisseur ne répond.
export async function appelerOutil(systeme: string, message: string, outil: Outil): Promise<Record<string, unknown> | null> {
  for (const f of fournisseurs()) {
    for (const modele of CHAT[f.nom].modeles) {
      try {
        const r = await fetch(CHAT[f.nom].url, {
          method: "POST",
          signal: AbortSignal.timeout(8000),
          headers: { "content-type": "application/json", authorization: `Bearer ${f.cle}` },
          body: JSON.stringify({
            model: modele,
            messages: [
              { role: "system", content: systeme },
              { role: "user", content: message },
            ],
            tools: [outil],
            tool_choice: "auto",
            temperature: 0.1,
            max_tokens: 1024,
          }),
        });
        if (!r.ok) {
          console.error("llm", modele, r.status);
          continue;
        }
        const appel = (await r.json()).choices?.[0]?.message?.tool_calls?.[0];
        if (appel?.function?.name !== outil.function.name) continue;
        const a = appel.function.arguments;
        return typeof a === "string" ? JSON.parse(a) : a;
      } catch (e) {
        console.error("llm", modele, e);
      }
    }
  }
  return null;
}

async function transcrireGemini(cle: string, wav: Blob): Promise<string> {
  const data = Buffer.from(await wav.arrayBuffer()).toString("base64");
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/json", "x-goog-api-key": cle },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: "Transcris mot pour mot cet enregistrement en français. Réponds uniquement par le texte entendu, rien si tu n'entends aucune parole." },
            { inline_data: { mime_type: "audio/wav", data } },
          ],
        },
      ],
      generationConfig: { temperature: 0 },
    }),
  });
  if (!r.ok) throw new Error(`gemini ${r.status}`);
  const parts = (await r.json()).candidates?.[0]?.content?.parts as { text?: string }[] | undefined;
  return (parts ?? []).map((p) => p.text ?? "").join("").trim();
}

async function transcrireMistral(cle: string, wav: Blob): Promise<string> {
  const corps = new FormData();
  corps.append("file", wav, "compte-rendu.wav");
  corps.append("model", "voxtral-mini-latest");
  corps.append("language", "fr");
  const r = await fetch("https://api.mistral.ai/v1/audio/transcriptions", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: { authorization: `Bearer ${cle}` },
    body: corps,
  });
  if (!r.ok) throw new Error(`mistral ${r.status}`);
  return String((await r.json()).text ?? "").trim();
}

export async function transcrireAudio(wav: Blob): Promise<{ texte: string; fournisseur: string } | null> {
  for (const f of fournisseurs()) {
    try {
      const texte = f.nom === "gemini" ? await transcrireGemini(f.cle, wav) : await transcrireMistral(f.cle, wav);
      return { texte, fournisseur: f.nom };
    } catch (e) {
      console.error("transcription", e);
    }
  }
  return null;
}
