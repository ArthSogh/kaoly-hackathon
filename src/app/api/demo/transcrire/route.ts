import { connection, NextResponse } from "next/server";
import { transcrireAudio } from "@/lib/llm";

export const maxDuration = 45;

// Corps : un fichier WAV (16 kHz mono) de 2 minutes au plus.
export async function POST(req: Request) {
  await connection();
  const wav = await req.blob();
  if (wav.size === 0 || wav.size > 4_000_000) {
    return NextResponse.json({ error: "Enregistrement vide ou trop long." }, { status: 400 });
  }
  const r = await transcrireAudio(new Blob([wav], { type: "audio/wav" }));
  if (!r) return NextResponse.json({ error: "Transcription indisponible." }, { status: 503 });
  return NextResponse.json(r);
}
