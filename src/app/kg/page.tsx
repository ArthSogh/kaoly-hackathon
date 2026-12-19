"use client";

// Map of the company knowledge graph: filters and search on the left, the graph in the middle,
// the profile of the clicked node on the right, ready-made views at the bottom.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapEngine, type MapEdge, type MapNode } from "./map-engine";

type KgNode = MapNode & { props: Record<string, string | number> };
type KgLink = { node: KgNode; rel: string; dir: "out" | "in"; conf: number; note: string | null };
type World = { center: KgNode; groups: Record<string, { total: number; links: KgLink[] }> };
type GraphMap = { title: string; nodes: MapNode[]; edges: MapEdge[]; capped: boolean };

const TYPES: Record<string, { name: string; plural: string; color: string }> = {
  client: { name: "Client", plural: "Clients", color: "#0d9488" },
  employee: { name: "Salarié", plural: "Salariés", color: "#e11d48" },
  equipment: { name: "Machine", plural: "Machines", color: "#3b82f6" },
  planned_visit: { name: "Visite prévue", plural: "Visites prévues", color: "#f97316" },
  visit: { name: "Intervention", plural: "Interventions", color: "#b45309" },
  part: { name: "Pièce", plural: "Pièces", color: "#65a30d" },
  invoice: { name: "Facture", plural: "Factures", color: "#16a34a" },
  quote: { name: "Devis", plural: "Devis", color: "#9333ea" },
  contract: { name: "Contrat", plural: "Contrats", color: "#0891b2" },
  email: { name: "E-mail", plural: "E-mails", color: "#64748b" },
  teams_message: { name: "Message Teams", plural: "Messages Teams", color: "#6366f1" },
  warranty_claim: { name: "Garantie", plural: "Garanties", color: "#ca8a04" },
};
const COLORS = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.color]));
const SITES = ["Paris", "Lyon", "Commun"];

const FIELDS: Record<string, string> = {
  contact: "Contact", phone: "Téléphone", email: "E-mail", address: "Adresse", city: "Ville", segment: "Activité", group: "Enseigne",
  status: "État", job: "Poste", department: "Service", initials: "Initiales", level: "Niveau", kind: "Type", brand: "Marque",
  model: "Modèle", room: "Emplacement", refrigerant: "Fluide", installed: "Mise en service", last_leak_check: "Dernier contrôle d'étanchéité",
  slot: "Créneau", priority: "Priorité", symptom: "Panne signalée", outcome: "Résultat", report: "Compte rendu",
  equipment_text: "Machine (texte du bon)", dispatch_note: "Note du planning", amount_ttc: "Montant TTC (€)", due: "Échéance",
  paid: "Payée", reminders: "Relances", subject: "Objet", plan: "Formule", yearly_price: "Prix annuel HT (€)", end: "Fin",
  sell_price: "Prix de vente (€)", stock_paris: "Stock Gennevilliers", stock_lyon: "Stock Vénissieux", mailbox: "Boîte", sender: "De",
  body: "Message", text: "Message", maker: "Fabricant", claimed_ht: "Réclamé HT (€)",
};

const VIEWS = [
  { text: "Chloé Arnaud, technicienne à Paris", id: "E050" },
  { text: "Cantine Hôpital Sud II 77, client à Paris", id: "CLI-15898" },
  { text: "La des Halles Bis 28, client à Lyon", id: "411LY1204" },
  { text: "Une visite en attente de pièce", id: "PLAN-2026-0018" },
  { text: "Dylan Deschamps, initiales DDE à Lyon", id: "E101" },
];

const frDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const show = (v: string | number) => {
  if (typeof v === "number") return v.toLocaleString("fr-FR");
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return frDate(v);
  const s = v.replaceAll("_", " ");
  return s.length > 240 ? `${s.slice(0, 239)}…` : s;
};
type Turn = { question: string; answer: string; cited: { id: string; type: string; label: string }[]; steps: number; failed?: boolean };
const QUESTIONS = [
  "Que doit faire Chloé Arnaud cette semaine ?",
  "Quelles visites attendent une pièce ?",
  "Où en est le client Cantine Hôpital Sud II 77 ?",
];
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function toggled<T>(set: Set<T>, value: T) {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export default function KnowledgeMapPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const [graph, setGraph] = useState<GraphMap | null>(null);
  const [hiddenTypes, setHiddenTypes] = useState(new Set<string>());
  const [hiddenSites, setHiddenSites] = useState(new Set<string>());
  const [selected, setSelected] = useState<string | null>(null);
  const [profile, setProfile] = useState<World | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MapNode[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [talk, setTalk] = useState<Turn[]>([]);

  const select = useCallback(async (id: string | null, center = false) => {
    setSelected(id);
    setProfile(null);
    engine.current?.setSelected(id, center);
    if (!id) return;
    const w = await fetch(`/api/kg/neighbors?perType=5&id=${encodeURIComponent(id)}`).then((r) => r.json());
    if (w?.center) setProfile(w);
  }, []);

  const openMap = useCallback(
    async (id?: string) => {
      setBusy(true);
      setError("");
      try {
        const g = await fetch(`/api/kg/map${id ? `?id=${encodeURIComponent(id)}` : ""}`).then((r) => r.json());
        if (!g?.nodes) throw new Error(g?.error ?? "vue introuvable");
        setGraph(g);
        setQuery("");
        setHits([]);
        engine.current?.setMatches(null);
        engine.current?.setData(g.nodes, g.edges);
        select(id ?? null);
      } catch (e) {
        setError(`La carte n'a pas pu être chargée (${e instanceof Error ? e.message : "erreur"}).`);
      } finally {
        setBusy(false);
      }
    },
    [select],
  );

  useEffect(() => {
    if (!canvas.current) return;
    const e = new MapEngine(canvas.current, COLORS, (id) => select(id));
    engine.current = e;
    // /kg?id=E098 opens straight on one record (used by the back-office links).
    openMap(new URLSearchParams(window.location.search).get("id") ?? undefined);
    return () => e.destroy();
  }, [openMap, select]);

  useEffect(() => engine.current?.setFilters(hiddenTypes, hiddenSites), [hiddenTypes, hiddenSites]);
  useEffect(() => engine.current?.setPanel(selected ? 360 : 0), [selected]);

  useEffect(() => {
    const q = query.trim();
    const timer = setTimeout(async () => {
      if (q.length < 2) return setHits([]);
      const r = await fetch(`/api/kg/resolve?q=${encodeURIComponent(q)}`).then((x) => x.json());
      setHits(Array.isArray(r) ? r : []);
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  const onQuery = (text: string) => {
    setQuery(text);
    const q = fold(text.trim());
    engine.current?.setMatches(q.length < 2 || !graph ? null : new Set(graph.nodes.filter((n) => fold(`${n.label} ${n.id}`).includes(q)).map((n) => n.id)));
  };

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || asking) return;
    setAsking(true);
    setQuestion("");
    const history = talk.filter((t) => !t.failed).flatMap((t) => [{ role: "user", content: t.question }, { role: "assistant", content: t.answer }]);
    try {
      const r = await fetch("/api/kg/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, history }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error ?? "erreur");
      setTalk((t) => [...t, { question: q, answer: d.answer, cited: d.cited ?? [], steps: d.steps?.length ?? 0 }]);
      if (d.cited?.[0]) openMap(d.cited[0].id); // show the main record of the answer on the map
    } catch (e) {
      setTalk((t) => [...t, { question: q, answer: `Je n'ai pas pu répondre (${e instanceof Error ? e.message : "erreur"}).`, cited: [], steps: 0, failed: true }]);
    } finally {
      setAsking(false);
    }
  };

  const stats = useMemo(() => {
    const nodes = graph?.nodes ?? [];
    const byType: Record<string, number> = {};
    const bySite: Record<string, number> = {};
    for (const n of nodes) {
      byType[n.type] = (byType[n.type] ?? 0) + 1;
      bySite[n.site ?? "Commun"] = (bySite[n.site ?? "Commun"] ?? 0) + 1;
    }
    const visible = new Set(nodes.filter((n) => !hiddenTypes.has(n.type) && !hiddenSites.has(n.site ?? "Commun")).map((n) => n.id));
    const edges = (graph?.edges ?? []).filter((e) => visible.has(e.s) && visible.has(e.t)).length;
    return { byType, bySite, nodes: visible.size, allNodes: nodes.length, edges, allEdges: graph?.edges.length ?? 0, ids: new Set(nodes.map((n) => n.id)) };
  }, [graph, hiddenTypes, hiddenSites]);

  const c = profile?.center;
  const check = "h-4 w-4 shrink-0 rounded border-slate-300 accent-blue-600";

  return (
    <main className="mx-auto flex min-h-full max-w-[1500px] flex-col gap-4 p-5 pt-14 text-slate-900">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">La mémoire de Brévane</h1>
          <p className="text-sm text-slate-500">Paris et Lyon sur une seule carte : 185 014 fiches et 409 178 liens tirés des 20 exports de l&apos;entreprise.</p>
        </div>
        {graph?.capped && <p className="text-sm text-amber-700">Vous voyez une partie de la carte. Cliquez sur un point pour explorer autour.</p>}
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <form onSubmit={(e) => { e.preventDefault(); ask(question); }} className="flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Posez votre question à la mémoire de Brévane…"
            aria-label="Votre question"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base outline-none transition focus:border-blue-500 focus:bg-white"
          />
          <button disabled={asking || !question.trim()} className="rounded-xl bg-blue-600 px-5 py-3 font-medium text-white transition hover:bg-blue-700 disabled:opacity-40">
            {asking ? "Je cherche…" : "Demander"}
          </button>
        </form>
        {talk.length === 0 && !asking && (
          <div className="mt-3 flex flex-wrap gap-2">
            {QUESTIONS.map((q) => (
              <button key={q} onClick={() => ask(q)} className="rounded-full border border-slate-200 px-3.5 py-1.5 text-sm text-slate-600 transition hover:border-blue-400 hover:text-blue-700">
                {q}
              </button>
            ))}
          </div>
        )}
        {talk.slice(-2).map((t, i) => (
          <div key={`${t.question}-${i}`} className="mt-4 border-t border-slate-100 pt-3">
            <p className="text-sm font-medium text-slate-500">{t.question}</p>
            <p className={`mt-1 whitespace-pre-wrap text-[15px] leading-relaxed ${t.failed ? "text-red-700" : ""}`}>{t.answer}</p>
            {t.cited.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-400">Voir sur la carte :</span>
                {t.cited.map((n) => (
                  <button key={n.id} onClick={() => openMap(n.id)} className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 hover:bg-blue-50 hover:text-blue-700">
                    <span className="h-2 w-2 rounded-full" style={{ background: TYPES[n.type]?.color }} />
                    {n.label}
                  </button>
                ))}
              </div>
            )}
            {t.steps > 0 && <p className="mt-1.5 text-xs text-slate-400">Réponse tirée de {t.steps} recherche{t.steps > 1 ? "s" : ""} dans les fiches.</p>}
          </div>
        ))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[270px_1fr]">
        <aside className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="relative">
            <input
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="Chercher sur la carte…"
              aria-label="Chercher un client, un salarié, une pièce"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[15px] outline-none transition focus:border-blue-500 focus:bg-white"
            />
            {hits.length > 0 && (
              <ul className="mt-2 overflow-hidden rounded-xl border border-slate-200">
                {hits.slice(0, 6).map((h) => (
                  <li key={h.id}>
                    <button onClick={() => (stats.ids.has(h.id) ? select(h.id, true) : openMap(h.id))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TYPES[h.type]?.color }} />
                      <span className="truncate">{h.label}</span>
                      <span className="ml-auto shrink-0 text-xs text-slate-400">{TYPES[h.type]?.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <fieldset>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Type de fiche</legend>
            {Object.entries(TYPES).filter(([t]) => stats.byType[t]).map(([t, info]) => (
              <label key={t} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1.5 text-[15px] hover:bg-slate-50">
                <input type="checkbox" className={check} checked={!hiddenTypes.has(t)} onChange={() => setHiddenTypes((s) => toggled(s, t))} />
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: info.color }} />
                {info.plural}
                <span className="ml-auto tabular-nums text-slate-400">{stats.byType[t]}</span>
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">Agence</legend>
            {SITES.filter((s) => stats.bySite[s]).map((s) => (
              <label key={s} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1.5 text-[15px] hover:bg-slate-50">
                <input type="checkbox" className={check} checked={!hiddenSites.has(s)} onChange={() => setHiddenSites((x) => toggled(x, s))} />
                {s === "Commun" ? "Commun aux deux" : s}
                <span className="ml-auto tabular-nums text-slate-400">{stats.bySite[s]}</span>
              </label>
            ))}
          </fieldset>

          <p className="mt-auto text-xs leading-relaxed text-slate-400">
            Trait en pointillé : lien incertain. Cercle rouge : facture impayée. Molette pour zoomer, glisser pour déplacer.
          </p>
        </aside>

        <section className="relative h-[640px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <canvas ref={canvas} className="h-full w-full cursor-grab touch-none" aria-label="Carte des liens de l'entreprise" />
          <div className="pointer-events-none absolute left-4 top-4 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium">{graph?.title ?? "Chargement…"}</span>
            <span className="rounded-full bg-slate-100 px-3 py-1 tabular-nums">{stats.nodes} / {stats.allNodes} fiches</span>
            <span className="rounded-full bg-slate-100 px-3 py-1 tabular-nums">{stats.edges} / {stats.allEdges} liens</span>
          </div>
          <div className="absolute bottom-4 left-4 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-lg shadow-sm">
            <button onClick={() => engine.current?.zoom(1.35)} className="h-10 w-10 hover:bg-slate-50" aria-label="Zoomer">+</button>
            <button onClick={() => engine.current?.zoom(1 / 1.35)} className="h-10 w-10 border-t border-slate-200 hover:bg-slate-50" aria-label="Dézoomer">−</button>
            <button onClick={() => engine.current?.fit()} className="h-10 w-10 border-t border-slate-200 text-sm hover:bg-slate-50" aria-label="Voir toute la carte">⤢</button>
          </div>
          {(busy || error) && (
            <p className={`absolute inset-x-0 top-16 text-center text-sm ${error ? "text-red-700" : "text-slate-500"}`}>{error || "Chargement de la carte…"}</p>
          )}

          <aside
            className={`absolute inset-y-0 right-0 w-[360px] max-w-full overflow-y-auto border-l border-slate-200 bg-white p-5 transition-transform duration-300 ease-out ${selected ? "translate-x-0" : "translate-x-full"}`}
            aria-hidden={!selected}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{c ? `Fiche ${TYPES[c.type]?.name.toLowerCase()}` : "Fiche"}</p>
              <button onClick={() => select(null)} className="-mr-1 -mt-1 h-8 w-8 rounded-lg text-lg text-slate-500 hover:bg-slate-100" aria-label="Fermer la fiche">×</button>
            </div>
            {!c && selected && <p className="mt-4 text-sm text-slate-400">Chargement…</p>}
            {c && profile && (
              <>
                <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold leading-snug">
                  <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: TYPES[c.type]?.color }} />
                  {c.label}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {TYPES[c.type]?.name}{c.site ? ` · ${c.site}` : ""}{c.date ? ` · ${frDate(c.date)}` : ""}
                </p>
                <button onClick={() => openMap(c.id)} className="mt-3 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-blue-700">
                  Explorer autour de cette fiche
                </button>
                <dl className="mt-4 space-y-2 text-sm">
                  {Object.entries(c.props).filter(([k]) => FIELDS[k]).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-slate-400">{FIELDS[k]}</dt>
                      <dd className="break-words">{show(v)}</dd>
                    </div>
                  ))}
                </dl>
                {Object.entries(profile.groups).map(([type, g]) => (
                  <div key={type} className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{TYPES[type]?.plural} ({g.total.toLocaleString("fr-FR")})</h3>
                    <ul className="mt-1.5">
                      {g.links.map((l, i) => (
                        <li key={`${l.node.id}${i}`}>
                          <button onClick={() => (stats.ids.has(l.node.id) ? select(l.node.id, true) : openMap(l.node.id))} className="flex w-full items-baseline gap-2 rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-slate-50">
                            <span className="h-2.5 w-2.5 shrink-0 translate-y-px rounded-sm" style={{ background: TYPES[type]?.color }} />
                            <span className="min-w-0 flex-1 truncate">{l.node.label}</span>
                            <span className="shrink-0 text-xs text-slate-400">{l.conf < 1 ? "incertain" : frDate(l.node.date)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}
          </aside>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Vues prêtes</h2>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button onClick={() => openMap()} className="rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700">
            Vue générale : la semaine du 1er au 5 décembre
          </button>
          {VIEWS.map((v) => (
            <button key={v.id} onClick={() => openMap(v.id)} className="rounded-full border border-slate-200 px-4 py-2 text-sm transition hover:border-blue-500 hover:text-blue-700">
              {v.text}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
