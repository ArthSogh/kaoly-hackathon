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

// Transcription par le serveur (démo sur téléphone) : rien à télécharger. L'audio est converti en WAV 16 kHz
// mono puis envoyé à Gemini, ou à Mistral en secours.
export async function transcrireEnLigne(blob: Blob): Promise<string> {
  const audio = await decoder(blob);
  const vue = new DataView(new ArrayBuffer(44 + audio.length * 2));
  const ecrire = (position: number, texte: string) => [...texte].forEach((c, i) => vue.setUint8(position + i, c.charCodeAt(0)));
  ecrire(0, "RIFF");
  vue.setUint32(4, 36 + audio.length * 2, true);
  ecrire(8, "WAVEfmt ");
  vue.setUint32(16, 16, true);
  vue.setUint16(20, 1, true); // PCM
  vue.setUint16(22, 1, true); // mono
  vue.setUint32(24, 16000, true);
  vue.setUint32(28, 32000, true);
  vue.setUint16(32, 2, true);
  vue.setUint16(34, 16, true);
  ecrire(36, "data");
  vue.setUint32(40, audio.length * 2, true);
  audio.forEach((v, i) => vue.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  const res = await fetch("/api/demo/transcrire", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: vue.buffer });
  if (!res.ok) throw new Error("Transcription impossible");
  return ((await res.json()) as { texte: string }).texte;
}
