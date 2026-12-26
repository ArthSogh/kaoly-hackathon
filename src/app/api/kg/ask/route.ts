// Conversational agent over the knowledge graph.
// The model (Gemini or Mistral, key in GEMINI_API_KEY or MISTRAL_API_KEY) never sees the whole graph: it calls the five
// graph tools below, reads the few records they return, then answers in plain French.
import { MESSAGE_COUPE, SERVICES_EXTERNES_COUPES } from "@/lib/arret";
import { context, getNode, invoices, neighbors, plannedVisits, resolve, searchMessages, timeline, type KgNode } from "@/lib/kg";

export const maxDuration = 60;

// Two providers speak the same chat format. Gemini is used when its key is set, else Mistral.
// Models are tried in order: a free plan may not include the larger ones.
const list = (...m: (string | undefined)[]) => m.filter((x): x is string => Boolean(x));
const PROVIDERS = [
  {
    name: "gemini",
    key: process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    models: list(process.env.GEMINI_MODEL, "gemini-flash-lite-latest", "gemini-3.8-flash", "gemini-flash-latest"),
  },
  {
    name: "mistral",
    key: process.env.MISTRAL_API_KEY,
    url: "https://api.mistral.ai/v1/chat/completions",
    models: list(process.env.MISTRAL_MODEL, "mistral-large-latest", "mistral-medium-latest", "mistral-small-latest", "open-mistral-nemo"),
  },
];
type Provider = (typeof PROVIDERS)[number] & { key: string };
const resting: Record<string, number> = {}; // model -> time until which it is skipped after an overload or a timeout
const cursor: Record<string, number> = {}; // first model each key may use, kept while the server stays warm
const MAX_ROUNDS = 6;

const SYSTEM = `Tu es la mémoire de Brévane Froid & Cuisine, une entreprise de dépannage de froid et de cuisines professionnelles (agences de Paris et de Lyon).
Tu réponds à des techniciens et à des salariés qui lisent sur un téléphone, souvent dans un camion.

Règles :
- Réponds toujours en français simple, sans mot anglais, sans jargon informatique. Phrases courtes. Pas de mise en forme Markdown.
- Ne réponds qu'à partir des fiches renvoyées par les outils. N'invente jamais un nom, une date, un montant ou un numéro.
- Pour toute question sur le planning (qui passe où, quelles visites sont prévues, lesquelles attendent une pièce), utilise "planning".
- Lis bien le champ "lien" de chaque fiche liée : il dit ce que la fiche est par rapport à la fiche centrale. Avoir une pièce dans son camion ne veut pas dire être chargé de la visite : le technicien d'une visite prévue est celui du lien "technicien chargé de cette visite".
- Pour les factures d'un client (impayés, montants), utilise "invoices" : il donne les totaux exacts. Ne conclus jamais "tout est réglé" à partir d'une liste partielle.
- Le champ "avec" d'une intervention ou d'une visite donne son client, sa machine et son technicien : cite ces noms-là, jamais d'autres.
- Un même client peut exister dans les deux agences (lien "même client dans l'autre agence") : regarde les deux fiches.
- Commence par "resolve" pour trouver la fiche dont on parle (personne, client, machine, pièce, facture), puis "neighbors" ou "timeline" pour voir ce qui y est lié.
- Les prénoms et les noms sont dans les libellés : "Arnaud" peut être un nom de famille.
- Un lien avec une confiance inférieure à 1 est incertain : dis-le clairement ("à confirmer").
- Avant de citer une fiche pour un jour précis, vérifie que sa date est bien ce jour-là. Si aucune fiche ne correspond au jour demandé, dis-le au lieu de citer un autre jour.
- Si plusieurs fiches répondent à la question (plusieurs visites le même jour, plusieurs factures), cite-les toutes, sans en choisir une seule.
- Si la liste dépasse 8 fiches, ne les cite pas toutes : donne le nombre total, le nombre par jour ou par agence, les 5 premières, puis propose de préciser un jour, une agence ou un technicien.
- Si plusieurs fiches correspondent, cite-les et demande laquelle. Si tu ne trouves rien, dis-le et propose quoi préciser.
- Donne d'abord la réponse, puis les détails utiles : qui, quel client, quelle machine, quelle date, quel numéro de fiche.
- Ne donne jamais de numéro de téléphone ni d'adresse e-mail d'une personne, sauf si on te le demande explicitement.
- La date du jour est le mardi 1er décembre 2026. Le planning couvre la semaine du 1er au 5 décembre 2026. "Mardi dernier" veut dire le 24 novembre 2026.
- Calendrier de la semaine : lundi 30 novembre, mardi 1er décembre, mercredi 2 décembre, jeudi 3 décembre, vendredi 4 décembre, samedi 5 décembre 2026. Utilise ces dates exactes dans les outils (format 2026-12-04 pour vendredi).

Types de fiche : client, employee (salarié), equipment (machine), visit (intervention faite), planned_visit (visite prévue), invoice (facture), quote (devis), contract (contrat), part (pièce), email, teams_message, warranty_claim (demande de garantie).`;

// What a linked record is, seen from the central record: [central -> linked, linked -> central].
const LINKS: Record<string, [string, string]> = {
  assigned_to: ["technicien chargé de cette visite", "visite prévue confiée à cette personne"],
  done_by: ["technicien qui a fait cette intervention", "intervention faite par cette personne"],
  carries: ["pièce en stock dans son camion", "a cette pièce en stock dans son camion (ne dit pas qui doit la poser)"],
  waits_for: ["pièce attendue par cette visite", "visite prévue qui attend cette pièce"],
  used_part: ["pièce posée pendant cette intervention", "intervention où cette pièce a été posée"],
  return_of: ["intervention d'origine, dont ceci est le retour", "retour après cette intervention"],
  for_client: ["client concerné", "concerne ce client"],
  of_client: ["client propriétaire de cette machine", "machine de ce client"],
  on_equipment: ["machine concernée", "porte sur cette machine"],
  billed_to: ["client facturé", "facture de ce client"],
  for_visit: ["intervention concernée", "document lié à cette intervention"],
  after_visit: ["intervention qui a précédé", "suite de cette intervention"],
  under_contract: ["contrat qui couvre", "couvert par ce contrat"],
  covered_by: ["contrat qui couvre", "couvert par ce contrat"],
  for_contract: ["contrat concerné", "lié à ce contrat"],
  sales_rep: ["commercial référent", "client suivi par ce commercial"],
  reports_to: ["responsable hiérarchique", "personne de son équipe"],
  about_client: ["client dont parle ce message", "message qui parle de ce client"],
  mentions: ["fiche citée dans ce message", "message qui cite cette fiche"],
  written_by: ["auteur du message", "message écrit par cette personne"],
  sent_by: ["expéditeur", "message envoyé par cette personne"],
  reply_to: ["message auquel ceci répond", "réponse à ce message"],
  same_as: ["même client dans l'autre agence", "même client dans l'autre agence"],
  for_part: ["pièce concernée par la demande de garantie", "demande de garantie sur cette pièce"],
  filed_by: ["personne qui a fait la demande", "demande faite par cette personne"],
};
const meaning = (rel: string, dir: "out" | "in" = "out") => LINKS[rel]?.[dir === "out" ? 0 : 1] ?? rel;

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
    "planning",
    "Planned visits of the week of 1 to 5 December 2026, each with its technician, client, machine and awaited part. All filters are optional.",
    {
      status: { type: "string", enum: ["en_attente_piece", "en_cours", "planifiee"], description: "en_attente_piece = waiting for a part" },
      employee: text("Technician id, e.g. E050"),
      client: text("Client id"),
      date: text("One day, YYYY-MM-DD"),
    },
    [],
  ),
  tool(
    "invoices",
    "All invoices of one client with exact totals: count, total amount, unpaid count and unpaid amount, then the invoices newest first.",
    { client: text("Client id"), unpaid_only: { type: "boolean", description: "List only unpaid invoices" } },
    ["client"],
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

const WITH_CONTEXT = new Set(["visit", "planned_visit", "invoice", "quote", "warranty_claim"]);
/** Client, machine, technician and part of a visit or a document, so the model never has to guess them. */
function withContext(id: string, type: string, seen: Seen) {
  if (!id || !WITH_CONTEXT.has(type)) return {};
  return {
    avec: context(id).map((l) => {
      seen.set(l.id, { id: l.id, type: l.type, label: l.label });
      return { lien: meaning(l.rel), confiance: l.conf, id: l.id, label: l.label };
    }),
  };
}

function runTool(name: string, a: Record<string, unknown>, seen: Seen): unknown {
  const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  switch (name) {
    case "resolve":
      return resolve(s("text"), s("type") || undefined).map((n) => slim(n, seen));
    case "get": {
      const n = getNode(s("id"));
      return n ? { ...slim(n, seen), ...withContext(n.id, n.type, seen) } : { error: "no record with this id" };
    }
    case "neighbors": {
      const w = neighbors(s("id"), Math.min(15, Number(a.per_type) || 6));
      if (!w) return { error: "no record with this id" };
      return {
        center: slim(w.center, seen),
        linked: Object.fromEntries(
          Object.entries(w.groups).map(([type, g]) => [
            type,
            { total: g.total, shown: g.links.map((l) => ({ lien: meaning(l.rel, l.dir), confiance: l.conf, note: l.note ?? undefined, ...slim(l.node, seen), ...withContext(l.node.id, l.node.type, seen) })) },
          ]),
        ),
      };
    }
    case "timeline":
      return timeline(s("id"), s("from"), s("to") ? `${s("to")}~` : "9999", 30).map((e) => {
        if (e.id) seen.set(e.id, { id: e.id, type: e.kind, label: e.label });
        return { date: e.date, type: e.kind, id: e.id || undefined, label: e.label, lien: meaning(e.rel, "in"), ...withContext(e.id, e.kind, seen) };
      });
    case "planning": {
      const p = plannedVisits({ status: s("status") || undefined, employee: s("employee") || undefined, client: s("client") || undefined, date: s("date") || undefined });
      return {
        total: p.total,
        shown: p.visits.map(({ visit, links }) => ({
          ...slim(visit, seen),
          liens: links.map((l) => {
            seen.set(l.id, { id: l.id, type: l.type, label: l.label });
            return { lien: meaning(l.rel), confiance: l.conf, id: l.id, label: l.label };
          }),
        })),
      };
    }
    case "invoices": {
      const r = invoices(s("client"), a.unpaid_only === true);
      return { ...r, invoices: r.invoices.map((n) => slim(n, seen)) };
    }
    case "search":
      return searchMessages(s("text"), s("entity") || undefined, 8).map((n) => slim(n, seen));
    default:
      return { error: `unknown tool ${name}` };
  }
}

async function callModel(messages: Message[], p: Provider, trace: string[]): Promise<Message> {
  let last = "no model answered";
  // Start at the first model this key may use; on overload or timeout, try the next one for this call only.
  for (let at = cursor[p.name] ?? 0; at < p.models.length; at++) {
    if ((resting[p.models[at]] ?? 0) > Date.now() && at < p.models.length - 1) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      const started = Date.now();
      let r: Response;
      try {
        r = await fetch(p.url, {
          method: "POST",
          signal: AbortSignal.timeout(12000),
          headers: { "content-type": "application/json", authorization: `Bearer ${p.key}` },
          body: JSON.stringify({ model: p.models[at], messages, tools: TOOLS, tool_choice: "auto", temperature: 0.1, max_tokens: 1200 }),
        });
      } catch {
        trace.push(`${p.models[at]} no answer after ${Date.now() - started}ms`);
        last = `${p.name}: pas de réponse du modèle`;
        resting[p.models[at]] = Date.now() + 300000;
        break;
      }
      trace.push(`${p.models[at]} ${r.status} ${Date.now() - started}ms`);
      if (r.ok) return (await r.json()).choices[0].message as Message;
      last = `${p.name} ${r.status}: ${(await r.text()).slice(0, 200)}`;
      // Not in this plan, or unknown name: never try this model again.
      if (r.status === 403 || r.status === 404) {
        if ((cursor[p.name] ?? 0) === at) cursor[p.name] = at + 1;
        break;
      }
      // Too many requests: free plans allow few per second. Wait once, then move on.
      if (r.status === 429 && attempt < 2) {
        await new Promise((done) => setTimeout(done, 2500 * (attempt + 1)));
        continue;
      }
      if (r.status === 429 || r.status >= 500) {
        resting[p.models[at]] = Date.now() + (r.status === 429 ? 20000 : 120000);
        break;
      }
      throw new Error(last); // a request error will not improve with another model
    }
  }
  throw new Error(last);
}

/** Which providers have a key on this server. Names only, never the values. */
export async function GET() {
  const names = Object.keys(process.env).filter((k) => /GEMINI|GOOGLE|MISTRAL/i.test(k));
  return Response.json({ providers: PROVIDERS.map((p) => ({ name: p.name, ready: Boolean(p.key) })), variables: names });
}

export async function POST(request: Request) {
  if (SERVICES_EXTERNES_COUPES) return Response.json({ error: MESSAGE_COUPE }, { status: 503 });
  const provider = PROVIDERS.find((p): p is Provider => Boolean(p.key));
  if (!provider) return Response.json({ error: "Aucune clé (GEMINI_API_KEY ou MISTRAL_API_KEY) n'est configurée sur le serveur." }, { status: 503 });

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
  const trace: string[] = [];
  const deadline = Date.now() + 40000;

  try {
    for (let round = 0; round <= MAX_ROUNDS; round++) {
      const reply = await callModel(messages, provider, trace);
      const calls = reply.tool_calls ?? [];
      if (!calls.length || round === MAX_ROUNDS || Date.now() > deadline) {
        const answer = (typeof reply.content === "string" ? reply.content : "").trim() || "Je n'ai pas trouvé de réponse dans les fiches.";
        // Records the answer names, so the page can show them on the map.
        const cited = [...seen.values()].filter((n) => answer.includes(n.id) || (n.label.length > 5 && answer.includes(n.label))).slice(0, 8);
        return Response.json({ answer, cited, steps, trace });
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
        messages.push({ role: "tool", ...(provider.name === "mistral" ? { name: call.function.name } : {}), tool_call_id: call.id, content: JSON.stringify(result).slice(0, 40000) });
      }
    }
    return Response.json({ error: "Pas de réponse." }, { status: 500 });
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    const error = / 429/.test(detail) ? "Trop de questions en même temps pour l'offre gratuite. Réessayez dans une minute." : detail;
    return Response.json({ error, steps, trace }, { status: 502 });
  }
}
