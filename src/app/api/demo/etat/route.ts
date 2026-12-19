import { connection, NextResponse } from "next/server";
import { charger } from "@/lib/demo-store";

// L'état change à chaque compte rendu : on le lit à chaque requête, sans cache.
export async function GET() {
  await connection();
  const { etat, stockage } = await charger();
  return NextResponse.json({ ...etat, stockage });
}
