"use client";

// Explorer for the company knowledge graph: search an entity, see its world, click to travel.
import { useCallback, useEffect, useState } from "react";

type KgNode = { id: string; type: string; label: string; site: string | null; date: string | null; props: Record<string, string | number> };
type KgLink = { node: KgNode; rel: string; dir: "out" | "in"; conf: number; note: string | null };
type World = { center: KgNode; groups: Record<string, { total: number; links: KgLink[] }> };
type TimelineEvent = { date: string; kind: string; id: string; label: string; props: Record<string, string | number> };

const TYPES: Record<string, { name: string; plural: string; color: string }> = {
  client: { name: "Client", plural: "Clients", color: "#0f766e" },
  equipment: { name: "Machine", plural: "Machines", color: "#1d4ed8" },
  visit: { name: "Intervention", plural: "Interventions", color: "#b45309" },
  planned_visit: { name: "Visite prévue", plural: "Visites prévues", color: "#c2410c" },
  invoice: { name: "Facture", plural: "Factures", color: "#15803d" },
  quote: { name: "Devis", plural: "Devis", color: "#7e22ce" },
  contract: { name: "Contrat", plural: "Contrats", color: "#0e7490" },
  employee: { name: "Salarié", plural: "Salariés", color: "#be123c" },
  part: { name: "Pièce", plural: "Pièces", color: "#4d7c0f" },
  email: { name: "E-mail", plural: "E-mails", color: "#475569" },
  teams_message: { name: "Message Teams", plural: "Messages Teams", color: "#4338ca" },
  warranty_claim: { name: "Garantie", plural: "Garanties", color: "#a16207" },
  call: { name: "Appel", plural: "Appels", color: "#64748b" },
};

const FIELDS: Record<string, string> = {
  contact: "Contact", phone: "Téléphone", email: "E-mail", address: "Adresse", postcode: "Code postal", city: "Ville",
  segment: "Activité", group: "Enseigne", siret: "SIRET", status: "État", created: "Client depuis", credit_limit: "Encours autorisé (€)",
  job: "Poste", department: "Service", initials: "Initiales", hired: "Entrée", left: "Sortie", level: "Niveau",
  kind: "Type", brand: "Marque", model: "Modèle", serial: "N° de série", installed: "Mise en service", room: "Emplacement",
  refrigerant: "Fluide", charge_kg: "Charge (kg)", last_leak_check: "Dernier contrôle d'étanchéité", sold_by_us: "Vendu par Brévane",
  requested: "Demande", channel: "Canal", priority: "Priorité", symptom: "Panne signalée", outcome: "Résultat", report: "Compte rendu",
  onsite_min: "Durée sur place (min)", travel_min: "Trajet (min)", fault_code: "Code panne", report_medium: "Support du rapport",
  equipment_text: "Machine (texte du bon)", keyed_on: "Saisi le", slot: "Créneau", dispatch_note: "Note du planning",
  amount_ht: "Montant HT (€)", amount_ttc: "Montant TTC (€)", due: "Échéance", paid: "Payée", paid_on: "Payée le", reminders: "Relances",
  subject: "Objet", sent: "Envoyé le", answered: "Réponse le", origin: "Origine", plan: "Formule", renewal: "Reconduction",
  yearly_price: "Prix annuel HT (€)", machines: "Machines couvertes", end: "Fin", last_renewal: "Dernier renouvellement",
  family: "Famille", buy_price: "Prix d'achat (€)", sell_price: "Prix de vente (€)", stock_paris: "Stock Gennevilliers",
  stock_lyon: "Stock Vénissieux", reorder_level: "Seuil de réappro", mailbox: "Boîte", sender: "De", to: "À", body: "Message",
  attachments: "Pièces jointes", channel_: "Canal", text: "Message", maker: "Fabricant", claimed_ht: "Réclamé HT (€)", credit_ht: "Avoir HT (€)",
};

const pretty = (v: string | number) => (typeof v === "number" ? v.toLocaleString("fr-FR") : v.replaceAll("_", " "));
const frDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}${d.length > 10 ? ` ${d.slice(11, 16)}` : ""}` : "");
const short = (s: string, n = 26) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const unpaid = (n: KgNode) => n.type === "invoice" && n.props.paid === "non";

const EXAMPLES = [
  { text: "Chloé Arnaud (technicienne, Paris)", id: "E050" },
  { text: "Cantine Hôpital Sud II 77 (client, Paris)", id: "CLI-15898" },
  { text: "La des Halles Bis 28 (client, Lyon)", id: "411LY1204" },
  { text: "Visite prévue en attente de pièce", id: "PLAN-2026-0018" },
  { text: "Dylan Deschamps (initiales DDE, Lyon)", id: "E101" },
];

const W = 1000, H = 660, CX = W / 2, CY = H / 2;

function layout(world: World) {
  const items: { link?: KgLink; more?: number; type: string }[] = [];
  for (const [type, g] of Object.entries(world.groups)) {
    for (const link of g.links) items.push({ link, type });
    if (g.total > g.links.length) items.push({ more: g.total - g.links.length, type });
  }
  return items.map((it, i) => {
    const angle = (2 * Math.PI * i) / Math.max(items.length, 1) - Math.PI / 2;
    const r = items.length > 14 ? [150, 215, 280][i % 3] : 200;
    const side = Math.cos(angle) > 0.25 ? 1 : Math.cos(angle) < -0.25 ? -1 : 0; // label goes outward
    return { ...it, side, x: CX + r * 1.15 * Math.cos(angle), y: CY + r * Math.sin(angle) };
  });
}

export default function KnowledgeGraphPage() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<KgNode[]>([]);
  const [world, setWorld] = useState<World | null>(null);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [trail, setTrail] = useState<KgNode[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = useCallback(async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const [w, t] = await Promise.all([
        fetch(`/api/kg/neighbors?perType=6&id=${encodeURIComponent(id)}`).then((r) => r.json()),
        fetch(`/api/kg/timeline?id=${encodeURIComponent(id)}`).then((r) => r.json()),
      ]);
      if (!w || w.error) throw new Error(w?.error ?? "Introuvable");
      setWorld(w);
      setEvents(Array.isArray(t) ? t : []);
      setTrail((old) => [...old.filter((n) => n.id !== w.center.id), w.center].slice(-6));
      setHits([]);
    } catch (e) {
      setError(`Impossible de charger cette fiche. ${e instanceof Error ? e.message : ""}`);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (query.trim().length < 2) return setHits([]);
      const r = await fetch(`/api/kg/resolve?q=${encodeURIComponent(query)}`).then((x) => x.json());
      setHits(Array.isArray(r) ? r : []);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const points = world ? layout(world) : [];
  const c = world?.center;

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-white px-6 py-4">
        <h1 className="text-xl font-semibold">La mémoire de Brévane</h1>
        <p className="text-sm text-stone-600">
          Paris et Lyon réunis : 185 014 fiches et 409 178 liens, construits à partir des 20 exports de l&apos;entreprise.
        </p>
        <div className="relative mt-3 max-w-2xl">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && hits[0] && open(hits[0].id)}
            placeholder="Un client, un salarié, une pièce, un numéro de facture…"
            className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-700"
            aria-label="Rechercher dans la mémoire de Brévane"
          />
          {hits.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-stone-200 bg-white shadow-lg">
              {hits.map((h) => (
                <li key={h.id}>
                  <button onClick={() => open(h.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-stone-100">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TYPES[h.type]?.color }} />
                    <span className="font-medium">{h.label}</span>
                    <span className="text-sm text-stone-500">
                      {TYPES[h.type]?.name}
                      {h.site ? ` · ${h.site}` : ""}
                      {h.props.city ? ` · ${h.props.city}` : ""}
                      {h.props.job ? ` · ${h.props.job}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex.id} onClick={() => open(ex.id)} className="rounded-full border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700">
              {ex.text}
            </button>
          ))}
        </div>
      </header>

      {error && <p className="px-6 py-3 text-red-700">{error}</p>}
      {!world && !error && (
        <p className="px-6 py-10 text-stone-600">{busy ? "Chargement…" : "Cherchez un nom ou choisissez un exemple pour voir tout ce que l'entreprise sait à son sujet."}</p>
      )}

      {world && c && (
        <div className="grid gap-4 p-4 lg:grid-cols-[1fr_380px]">
          <section className="rounded-xl border border-stone-200 bg-white">
            {trail.length > 1 && (
              <nav className="flex flex-wrap items-center gap-1 border-b border-stone-100 px-4 py-2 text-sm text-stone-500">
                {trail.map((n, i) => (
                  <span key={n.id}>
                    {i > 0 && " → "}
                    <button onClick={() => open(n.id)} className={i === trail.length - 1 ? "font-medium text-stone-900" : "hover:underline"}>
                      {short(n.label, 30)}
                    </button>
                  </span>
                ))}
              </nav>
            )}
            <svg viewBox={`-70 0 ${W + 140} ${H}`} className={`w-full ${busy ? "opacity-50" : ""}`} role="img" aria-label={`Liens de ${c.label}`}>
              {points.map((p, i) => (
                <line
                  key={`l${i}`} x1={CX} y1={CY} x2={p.x} y2={p.y}
                  stroke={p.link && unpaid(p.link.node) ? "#dc2626" : "#a8a29e"}
                  strokeWidth={1.2}
                  strokeDasharray={p.link && p.link.conf < 1 ? "5 4" : p.more ? "1 4" : undefined}
                />
              ))}
              {points.map((p, i) => {
                const t = TYPES[p.type];
                const n = p.link?.node;
                return (
                  <g key={`n${i}`} transform={`translate(${p.x},${p.y})`} onClick={() => n && open(n.id)} className={n ? "cursor-pointer" : ""}>
                    <title>{n ? `${t?.name} ${n.id}${p.link?.note ? ` — ${p.link.note}` : ""}` : `${p.more} autres ${t?.plural.toLowerCase()}`}</title>
                    <circle r={n ? 9 : 6} fill={n ? t?.color : "#fff"} stroke={n && unpaid(n) ? "#dc2626" : t?.color} strokeWidth={n && unpaid(n) ? 3 : 1.5} />
                    <text
                      x={p.side * 14} y={p.side ? 4 : -14}
                      textAnchor={p.side > 0 ? "start" : p.side < 0 ? "end" : "middle"} fontSize={11.5} fill="#1c1917"
                    >
                      {n ? short(n.label, 24) : `+ ${p.more} ${t?.plural.toLowerCase()}`}
                      {n && (
                        <tspan fill="#78716c" fontSize={10}>
                          {n.date ? ` ${frDate(n.date).slice(0, 10)}` : ""}
                          {p.link && p.link.conf < 1 ? " · incertain" : ""}
                          {unpaid(n) ? " · impayée" : ""}
                        </tspan>
                      )}
                    </text>
                  </g>
                );
              })}
              <circle cx={CX} cy={CY} r={26} fill={TYPES[c.type]?.color} />
              <text x={CX} y={CY + 44} textAnchor="middle" fontSize={15} fontWeight={600} fill="#1c1917">{short(c.label, 44)}</text>
              <text x={CX} y={CY + 61} textAnchor="middle" fontSize={11.5} fill="#57534e">{TYPES[c.type]?.name}{c.site ? ` · ${c.site}` : ""}</text>
            </svg>
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-stone-100 px-4 py-3 text-sm text-stone-600">
              {Object.entries(world.groups).map(([type, g]) => (
                <span key={type} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: TYPES[type]?.color }} />
                  {g.total.toLocaleString("fr-FR")} {(g.total > 1 ? TYPES[type]?.plural : TYPES[type]?.name)?.toLowerCase()}
                </span>
              ))}
              <span>— — lien incertain</span>
              <span className="text-red-700">● facture impayée</span>
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section className="rounded-xl border border-stone-200 bg-white p-4">
              <p className="text-sm text-stone-500">{TYPES[c.type]?.name}{c.site ? ` · ${c.site}` : ""}{c.date ? ` · ${frDate(c.date)}` : ""}</p>
              <h2 className="text-lg font-semibold">{c.label}</h2>
              <dl className="mt-3 space-y-1.5 text-sm">
                {Object.entries(c.props).filter(([k]) => FIELDS[k]).map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[130px_1fr] gap-2">
                    <dt className="text-stone-500">{FIELDS[k]}</dt>
                    <dd className="break-words">{/^\d{4}-\d{2}-\d{2}/.test(String(v)) ? frDate(String(v)) : pretty(v)}</dd>
                  </div>
                ))}
              </dl>
              {Object.values(world.groups).flatMap((g) => g.links).filter((l) => l.conf < 1 && l.note).slice(0, 2).map((l, i) => (
                <p key={i} className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Lien incertain vers {l.node.label} : {l.note}.
                </p>
              ))}
            </section>
            <section className="rounded-xl border border-stone-200 bg-white p-4">
              <h2 className="font-semibold">Historique</h2>
              {events.length === 0 && <p className="mt-2 text-sm text-stone-500">Aucun événement daté.</p>}
              <ol className="mt-2 max-h-[420px] space-y-2 overflow-y-auto text-sm">
                {events.map((e, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: TYPES[e.kind]?.color }} />
                    <button disabled={!e.id} onClick={() => e.id && open(e.id)} className="text-left enabled:hover:underline">
                      <span className="text-stone-500">{frDate(e.date)} · {TYPES[e.kind]?.name}</span>
                      <br />
                      {pretty(e.label)}
                      {e.kind === "call" && e.props.note ? ` — ${e.props.note}` : ""}
                      {e.kind === "invoice" ? ` — ${pretty(e.props.amount_ttc ?? "")} € ${e.props.paid === "non" ? "(impayée)" : ""}` : ""}
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          </aside>
        </div>
      )}
    </main>
  );
}
