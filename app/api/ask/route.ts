import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";

// La clé reste côté serveur : ANTHROPIC_API_KEY dans les variables d'environnement Vercel.
const client = new Anthropic();

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY non configurée sur le serveur." }, { status: 500 });
  }

  const { question } = (await req.json().catch(() => ({}))) as { question?: string };
  if (!question || typeof question !== "string" || question.length > 4000) {
    return NextResponse.json({ error: "Question invalide." }, { status: 400 });
  }

  const response = await client.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 2048,
    messages: [{ role: "user", content: question }],
  });

  const answer = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");

  return NextResponse.json({ answer });
}
