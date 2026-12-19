// Transcription de la dictée en open source, dans le navigateur : Whisper (OpenAI, licence MIT) via Transformers.js.
// Rien n'est envoyé à un serveur tiers : l'audio reste sur l'appareil du technicien.
// Le modèle est téléchargé une seule fois, puis gardé en cache par le navigateur.
const MODELE = "onnx-community/whisper-small";

type Transcripteur = (audio: Float32Array, options: { language: string; task: string }) => Promise<{ text: string } | { text: string }[]>;

let chargement: Promise<Transcripteur> | null = null;

// Charge le modèle la première fois. onProgress reçoit un pourcentage de 0 à 100 pendant le téléchargement.
export function chargerTranscripteur(onProgress?: (pourcent: number) => void): Promise<Transcripteur> {
  if (!chargement) {
    chargement = (async () => {
      const { pipeline } = await import("@huggingface/transformers");
      const transcripteur = await pipeline("automatic-speech-recognition", MODELE, {
        device: "wasm",
        dtype: "q8",
        progress_callback: (p: { status: string; progress?: number }) => {
          if (p.status === "progress" && typeof p.progress === "number") onProgress?.(Math.round(p.progress));
        },
      });
      return transcripteur as unknown as Transcripteur;
    })();
    // En cas d'échec (réseau coupé au premier chargement), on pourra réessayer au prochain appel.
    chargement.catch(() => {
      chargement = null;
    });
  }
  return chargement;
}

// Décode l'enregistrement en 16 kHz mono, format attendu par Whisper.
async function decoder(blob: Blob): Promise<Float32Array> {
  const contexte = new AudioContext({ sampleRate: 16000 });
  try {
    const tampon = await contexte.decodeAudioData(await blob.arrayBuffer());
    return tampon.getChannelData(0);
  } finally {
    await contexte.close();
  }
}

// Transcrit un enregistrement en français. Retourne le texte, vide si rien n'est entendu.
export async function transcrire(blob: Blob, onProgress?: (pourcent: number) => void): Promise<string> {
  const transcripteur = await chargerTranscripteur(onProgress);
  const audio = await decoder(blob);
  const resultat = await transcripteur(audio, { language: "french", task: "transcribe" });
  const texte = Array.isArray(resultat) ? resultat[0]?.text : resultat.text;
  return (texte ?? "").trim();
}
