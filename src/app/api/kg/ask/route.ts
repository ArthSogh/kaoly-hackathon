// Conversational agent over the knowledge graph.
// The model (Mistral, key in MISTRAL_API_KEY) never sees the whole graph: it calls the five
// graph tools below, reads the few records they return, then answers in plain French.
import { getNode, neighbors, resolve, searchMessages, timeline, type KgNode } from "@/lib/kg";

export const maxDuration = 60;

// Tried in order: a plan may not include the larger models (HTTP 403 "tier_not_allowed").
const MODELS = [process.env.MISTRAL_MODEL, "mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "open-mistral-nemo"].filter(
  (m): m is string => Boolean(m),
);
let model = 0; // index of the first model this key is allowed to use, kept while the server stays warm
const MAX_ROUNDS = 6;

const SYSTEM = `Tu es la mémoire de Brévane Froid & Cuisine, une entreprise de dépannage de froid et de cuisines professionnelles (agences de Paris et de Lyon).
Tu réponds à des techniciens et à des salariés qui lisent sur un téléphone, souvent dans un camion.

Règles :
- Réponds toujours en français simple, sans mot anglais, sans jargon informatique. Phrases courtes. Pas de mise en forme Markdown.
- Ne réponds qu'à partir des fiches renvoyées par les outils. N'invente jamais un nom, une date, un montant ou un numéro.
- Commence par "resolve" pour trouver la fiche dont on parle (personne, client, machine, pièce, facture), puis "neighbors" ou "timeline" pour voir ce qui y est lié.
- Les prénoms et les noms sont dans les libellés : "Arnaud" peut être un nom de famille.
- Un lien avec une confiance inférieure à 1 est incertain : dis-le clairement ("à confirmer").
- Si plusieurs fiches correspondent, cite-les et demande laquelle. Si tu ne trouves rien, dis-le et propose quoi préciser.
- Donne d'abord la réponse, puis les détails utiles : qui, quel client, quelle machine, quelle date, quel numéro de fiche.
- Ne donne jamais de numéro de téléphone ni d'adresse e-mail d'une personne, sauf si on te le demande explicitement.
- La date du jour est le mardi 1er décembre 2026. Le planning couvre la semaine du 1er au 5 décembre 2026. "Mardi dernier" veut dire le 24 novembre 2026.

Types de fiche : client, employee (salarié), equipment (machine), visit (intervention faite), planned_visit (visite prévue), invoice (facture), quote (devis), contract (contrat), part (pièce), email, teams_message, warranty_claim (demande de garantie).`;

const text = (description: string) => ({ type: "string", description });
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[]) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

const TOOLS = [
  tool(
    "resolve",
    "Find records from free text: a name, a client, a machine, a part reference, an invoice or visit number (digits alone work). Returns up to 8 candidates.",
    { text: text("Words or number to look for"), type: text("Optional record type to restrict to, e.g. employee, client, invoice") },
    ["text"],
  ),
  tool("get", "Read one record in full by its id.", { id: text("Record id") }, ["id"]),
  tool(
    "neighbors",
    "Everything linked to one record, grouped by record type, newest first, with the true total per type.",
    { id: text("Record id"), per_type: { type: "integer", description: "Records to return per type (default 6, max 15)" } },
    ["id"],
  ),
  tool(
    "timeline",
    "Dated events around one record (visits, planned visits, invoices, quotes, messages, calls), newest first.",
    { id: text("Record id"), from: text("Start date YYYY-MM-DD (optional)"), to: text("End date YYYY-MM-DD (optional)") },
    ["id"],
  ),
  tool(
    "search",
    "Full-text search in e-mails and Teams messages. All words must match.",
    { text: text("Words to look for"), entity: text("Optional record id: only messages linked to it") },
    ["text"],
  ),
];

type ToolCall = { id: string; function: { name: string; arguments: string | Record<string, unknown> } };
type Message = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_calls?: ToolCall[]; tool_call_id?: string; name?: string };
type Seen = Map<string, { id: string; type: string; label: string }>;

/** A record small enough to send to the model: empty fields dropped, long texts cut. */
function slim(n: KgNode, seen: Seen) {
  seen.set(n.id, { id: n.id, type: n.type, label: n.label });
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(n.props ?? {})) {
    if (v === null || v === "") continue;
    props[k] = typeof v === "string" && v.length > 240 ? `${v.slice(0, 240)}…` : v;
  }
  return { id: n.id, type: n.type, label: n.label, site: n.site, date: n.date, ...props };
}

function runTool(name: string, a: Record<string, unknown>, seen: Seen): unknown {
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  switch (name) {
    case "resolve":
      return resolve(s("text"), s("type") || undefined).map((n) => slim(n, seen));
    case "get": {
      const n = getNode(s("id"));
      return n ? slim(n, seen) : { error: "no record with this id" };
    }
    case "neighbors": {
      const w = neighbors(s("id"), Math.min(15, Number(a.per_type) || 6));
      if (!w) return { error: "no record with this id" };
      return {
        center: slim(w.center, seen),
        linked: Object.fromEntries(
          Object.entries(w.groups).map(([type, g]) => [
            type,
            { total: g.total, shown: g.links.map((l) => ({ link: l.rel, confidence: l.conf, note: l.note ?? undefined, ...slim(l.node, seen) })) },
          ]),
        ),
      };
    }
    case "timeline":
      return timeline(s("id"), s("from"), s("to") || "9999", 30).map((e) => {
        if (e.id) seen.set(e.id, { id: e.id, type: e.kind, label: e.label });
        return { date: e.date, type: e.kind, id: e.id || undefined, label: e.label, link: e.rel };
      });
    case "search":
      return searchMessages(s("text"), s("entity") || undefined, 8).map((n) => slim(n, seen));
    default:
      return { error: `unknown tool ${name}` };
  }
}

async function callModel(messages: Message[], key: string, attempt = 0): Promise<Message> {
  const r = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: MODELS[model], messages, tools: TOOLS, tool_choice: "auto", temperature: 0.1, max_tokens: 900 }),
  });
  // The free plan allows few requests per second: wait and try again.
  if (r.status === 429 && attempt < 3) {
    await new Promise((done) => setTimeout(done, 1500 * (attempt + 1)));
    return callModel(messages, key, attempt + 1);
  }
  if ((r.status === 403 || r.status === 404) && model < MODELS.length - 1) {
    model++;
    return callModel(messages, key, attempt);
  }
  if (!r.ok) throw new Error(`Mistral ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  return data.choices[0].message as Message;
}

export async function POST(request: Request) {
  const key = process.env.MISTRAL_API_KEY;
  if (!key) return Response.json({ error: "MISTRAL_API_KEY n'est pas configurée sur le serveur." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { question?: unknown; history?: unknown };
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question || question.length > 1000) return Response.json({ error: "Question vide ou trop longue." }, { status: 400 });
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((m): m is { role: "user" | "assistant"; content: string } => (m?.role === "user" || m?.role === "assistant") && typeof m?.content === "string")
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));

  const messages: Message[] = [{ role: "system", content: SYSTEM }, ...history, { role: "user", content: question }];
  const seen: Seen = new Map();
  const steps: { tool: string; args: Record<string, unknown> }[] = [];

  try {
    for (let round = 0; round <= MAX_ROUNDS; round++) {
      const reply = await callModel(messages, key);
      const calls = reply.tool_calls ?? [];
      if (!calls.length || round === MAX_ROUNDS) {
        const answer = (typeof reply.content === "string" ? reply.content : "").trim() || "Je n'ai pas trouvé de réponse dans les fiches.";
        // Records the answer names, so the page can show them on the map.
        const cited = [...seen.values()].filter((n) => answer.includes(n.id) || (n.label.length > 5 && answer.includes(n.label))).slice(0, 8);
        return Response.json({ answer, cited, steps, model: MODELS[model] });
      }
      messages.push({ role: "assistant", content: reply.content ?? "", tool_calls: calls });
      for (const call of calls) {
        let args: Record<string, unknown> = {};
        let result: unknown;
        try {
          args = typeof call.function.arguments === "string" ? JSON.parse(call.function.arguments || "{}") : call.function.arguments;
          result = runTool(call.function.name, args, seen);
        } catch (e) {
          result = { error: String(e) };
        }
        steps.push({ tool: call.function.name, args });
        messages.push({ role: "tool", name: call.function.name, tool_call_id: call.id, content: JSON.stringify(result).slice(0, 12000) });
      }
    }
    return Response.json({ error: "Pas de réponse." }, { status: 500 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
