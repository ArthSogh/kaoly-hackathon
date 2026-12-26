// État partagé de la démo entre le téléphone et le PC. Avec une base Redis (Upstash, via Vercel), il est le même
// sur toutes les instances du serveur. Sans base, ou si elle ne répond pas, il reste en mémoire (cas du local).
import { ecrireEtat, lireEtat, type Etat } from "./demo-agent";
import { SERVICES_EXTERNES_COUPES } from "./arret";

const CLE = "brevane:demo:etat";
const URL_REDIS = SERVICES_EXTERNES_COUPES ? undefined : (process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL);
const JETON = SERVICES_EXTERNES_COUPES ? undefined : (process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN);

export type Stockage = "redis" | "memoire";

async function redis(commande: string[]): Promise<{ result: unknown }> {
  const r = await fetch(URL_REDIS as string, {
    method: "POST",
    headers: { authorization: `Bearer ${JETON}`, "content-type": "application/json" },
    body: JSON.stringify(commande),
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  if (!r.ok) throw new Error(`Redis ${r.status}`);
  return r.json();
}

export async function charger(): Promise<{ etat: Etat; stockage: Stockage }> {
  if (URL_REDIS && JETON) {
    try {
      const { result } = await redis(["GET", CLE]);
      if (typeof result === "string") return { etat: JSON.parse(result) as Etat, stockage: "redis" };
      const initial = lireEtat();
      await redis(["SET", CLE, JSON.stringify(initial)]);
      return { etat: initial, stockage: "redis" };
    } catch (e) {
      console.error("demo-store", e);
    }
  }
  return { etat: lireEtat(), stockage: "memoire" };
}

export async function enregistrer(etat: Etat): Promise<void> {
  ecrireEtat(etat);
  if (!URL_REDIS || !JETON) return;
  try {
    await redis(["SET", CLE, JSON.stringify(etat)]);
  } catch (e) {
    console.error("demo-store", e);
  }
}
