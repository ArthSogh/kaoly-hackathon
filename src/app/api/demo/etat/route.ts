import { connection, NextResponse } from "next/server";
import { lireEtat } from "@/lib/demo-agent";

// L'état change à chaque compte rendu : on le lit à chaque requête, sans cache.
export async function GET() {
  await connection();
  return NextResponse.json(lireEtat());
}
