// Read-only access to the company knowledge graph (kg/graph/graph.sqlite.gz, built by kg/build_graph.py).
// These five functions are the tools an agent calls: resolve, getNode, neighbors, timeline, searchMessages.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

type Row = Record<string, string | number | null>;
type Db = { prepare(sql: string): { all(...args: unknown[]): Row[]; get(...args: unknown[]): Row | undefined } };

export type KgNode = {
  id: string;
  type: string;
  label: string;
  site: string | null;
  date: string | null;
  props: Record<string, string | number>;
};
export type KgLink = { node: KgNode; rel: string; dir: "out" | "in"; conf: number; note: string | null };

let cached: Db | null = null;

function db(): Db {
  if (cached) return cached;
  const dir = path.join(process.cwd(), "kg", "graph");
  let file = path.join(dir, "graph.sqlite");
  if (!existsSync(file)) {
    // Serverless: only the .gz is deployed. Unpack it once per cold start into the temp folder.
    file = path.join(tmpdir(), "brevane-graph.sqlite");
    if (!existsSync(file)) writeFileSync(file, gunzipSync(readFileSync(path.join(dir, "graph.sqlite.gz"))));
  }
  // node:sqlite is built into Node 22.5+. Loaded at run time so the bundler does not try to resolve it.
  const load = (process as unknown as { getBuiltinModule(name: string): { DatabaseSync: new (file: string, opts: object) => Db } }).getBuiltinModule;
  const { DatabaseSync } = load("node:sqlite");
  cached = new DatabaseSync(file, { readOnly: true });
  return cached;
}

function toNode(r: Row): KgNode {
  return {
    id: String(r.id),
    type: String(r.type),
    label: String(r.label ?? r.id),
    site: r.site as string | null,
    date: r.date as string | null,
    props: JSON.parse(String(r.props ?? "{}")),
  };
}

const ENTITY_TYPES = ["client", "employee", "part"];

function ftsQuery(text: string, joiner: " AND " | " OR "): string {
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return tokens.map((t) => `"${t}"*`).join(joiner);
}

/** Turn what a person typed (a name, an ID, the end of an invoice number) into candidate nodes. */
export function resolve(text: string, type?: string, limit = 8): KgNode[] {
  const q = text.trim();
  if (!q) return [];
  const exact = db().prepare("SELECT * FROM nodes WHERE id = ?").get(q.toUpperCase());
  if (exact) return [toNode(exact)];
  if (/^\d{3,}$/.test(q)) {
    // Only digits: the end of a document number, for example "212" for invoice FA2026-000212.
    const kinds = type ? [type] : ["invoice", "quote", "visit", "contract"];
    const byNumber = db()
      .prepare(`SELECT * FROM nodes WHERE id LIKE ? AND type IN (${kinds.map(() => "?").join(",")}) ORDER BY date DESC LIMIT ?`)
      .all(`%${q}`, ...kinds, limit);
    if (byNumber.length) return byNumber.map(toNode);
  }
  const types = type ? [type] : ENTITY_TYPES;
  const marks = types.map(() => "?").join(",");
  const sql = `SELECT n.* FROM search s JOIN nodes n ON n.id = s.id
               WHERE search MATCH ? AND s.type IN (${marks}) ORDER BY bm25(search) LIMIT ?`;
  let rows = db().prepare(sql).all(ftsQuery(q, " AND "), ...types, limit);
  if (!rows.length) rows = db().prepare(sql).all(ftsQuery(q, " OR "), ...types, limit);
  if (!rows.length && /^[\w-]{3,}$/.test(q)) {
    // Partial ID, for example "212" for an invoice or "17522" for a visit.
    rows = db()
      .prepare("SELECT * FROM nodes WHERE id LIKE ? AND type NOT IN ('email','teams_message') ORDER BY date DESC LIMIT ?")
      .all(`%${q.toUpperCase()}`, limit);
  }
  return rows.map(toNode);
}

export function getNode(id: string): KgNode | null {
  const r = db().prepare("SELECT * FROM nodes WHERE id = ?").get(id);
  return r ? toNode(r) : null;
}

function links(id: string): KgLink[] {
  const rows = db()
    .prepare(
      `SELECT n.*, e.rel, e.conf, e.note, 'out' AS dir FROM edges e JOIN nodes n ON n.id = e.dst WHERE e.src = ?
       UNION ALL
       SELECT n.*, e.rel, e.conf, e.note, 'in' AS dir FROM edges e JOIN nodes n ON n.id = e.src WHERE e.dst = ?`,
    )
    .all(id, id);
  return rows.map((r) => ({
    node: toNode(r),
    rel: String(r.rel),
    dir: r.dir as "out" | "in",
    conf: Number(r.conf),
    note: r.note as string | null,
  }));
}

/** Everything one hop away, grouped by node type, newest first, with the true total per type. */
export function neighbors(id: string, perType = 8) {
  const center = getNode(id);
  if (!center) return null;
  const groups: Record<string, { total: number; links: KgLink[] }> = {};
  for (const l of links(id)) (groups[l.node.type] ??= { total: 0, links: [] }).links.push(l);
  for (const g of Object.values(groups)) {
    g.total = g.links.length;
    g.links.sort((a, b) => (b.node.date ?? "").localeCompare(a.node.date ?? ""));
    g.links = g.links.slice(0, perType);
  }
  return { center, groups };
}

/** Dated events around a node (visits, invoices, quotes, messages, calls), newest first. */
export function timeline(id: string, from = "", to = "9999", limit = 60) {
  const events = links(id)
    .filter((l) => l.node.date && l.node.date >= from && l.node.date <= to)
    .map((l) => ({ date: l.node.date as string, kind: l.node.type, id: l.node.id, label: l.node.label, rel: l.rel, props: l.node.props }));
  const calls = db()
    .prepare("SELECT * FROM calls WHERE client = ? AND date >= ? AND date <= ?")
    .all(id, from, to)
    .map((c) => ({ date: String(c.date), kind: "call", id: "", label: String(c.reason || "appel"), rel: "call", props: c as KgNode["props"] }));
  return [...events, ...calls].sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

/** Full-text search in emails and Teams messages, optionally only those linked to one entity. */
export function searchMessages(text: string, entity?: string, limit = 20): KgNode[] {
  const match = ftsQuery(text, " AND ");
  if (!match) return [];
  const scope = entity ? "AND (s.id IN (SELECT src FROM edges WHERE dst = ?))" : "";
  const args = entity ? [match, entity, limit] : [match, limit];
  return db()
    .prepare(
      `SELECT n.* FROM search s JOIN nodes n ON n.id = s.id
       WHERE search MATCH ? AND s.type IN ('email','teams_message') ${scope} ORDER BY n.date DESC LIMIT ?`,
    )
    .all(...args)
    .map(toNode);
}

// ---------- map views: a light subgraph to draw (no props) ----------
export type MapNode = { id: string; type: string; label: string; site: string | null; date: string | null; unpaid?: boolean };
export type MapEdge = { s: string; t: string; rel: string; conf: number };
export type GraphMap = { title: string; nodes: MapNode[]; edges: MapEdge[]; capped: boolean };

function light(r: Row): MapNode {
  const unpaid = r.type === "invoice" && String(r.props).includes('"paid":"non"');
  return { id: String(r.id), type: String(r.type), label: String(r.label ?? r.id), site: r.site as string | null, date: r.date as string | null, ...(unpaid ? { unpaid } : {}) };
}

// Van stock links ("carries") tie every technician to dozens of parts and bury the map:
// they are kept only around the entity the map is centred on.
function edgesWithin(ids: string[], center = ""): MapEdge[] {
  return db()
    .prepare(
      `SELECT src, dst, rel, conf FROM edges
       WHERE src IN (SELECT value FROM json_each(?)) AND dst IN (SELECT value FROM json_each(?))
         AND (rel <> 'carries' OR src = ? OR dst = ?)`,
    )
    .all(JSON.stringify(ids), JSON.stringify(ids), center, center)
    .map((e) => ({ s: String(e.src), t: String(e.dst), rel: String(e.rel), conf: Number(e.conf) }));
}

/** General view: the live week (1-5 Dec 2026). Every planned visit with its technician, client, machine, part. */
export function weekMap(): GraphMap {
  const planned = "SELECT id FROM nodes WHERE type = 'planned_visit'";
  const nodes = db()
    .prepare(
      `SELECT * FROM nodes WHERE type = 'planned_visit'
       UNION SELECT n.* FROM edges e JOIN nodes n ON n.id = e.dst WHERE e.src IN (${planned})`,
    )
    .all()
    .map(light);
  return { title: "Semaine du 1er au 5 décembre 2026", nodes, edges: edgesWithin(nodes.map((n) => n.id)), capped: true };
}

/** Focused view: one entity, its neighbours, and a few neighbours of each neighbour. */
export function egoMap(id: string, perType = 20, perNeighbour = 4, cap = 420): GraphMap | null {
  const center = db().prepare("SELECT * FROM nodes WHERE id = ?").get(id);
  if (!center) return null;
  const picked = new Map<string, MapNode>([[id, light(center)]]);
  const hop = (from: string, perKind: number, total: number) => {
    const rows = db()
      .prepare(
        `SELECT n.* FROM edges e JOIN nodes n ON n.id = e.dst WHERE e.src = ?
         UNION SELECT n.* FROM edges e JOIN nodes n ON n.id = e.src WHERE e.dst = ?
         ORDER BY date DESC`,
      )
      .all(from, from);
    const seen: Record<string, number> = {};
    let added = 0;
    let skipped = 0;
    for (const r of rows) {
      const key = String(r.id);
      if (picked.has(key)) continue;
      const kind = String(r.type);
      if ((seen[kind] ?? 0) >= perKind || added >= total || picked.size >= cap) {
        skipped++;
        continue;
      }
      seen[kind] = (seen[kind] ?? 0) + 1;
      added++;
      picked.set(key, light(r));
    }
    return skipped;
  };
  let skipped = hop(id, perType, cap);
  for (const n of [...picked.keys()].slice(1)) skipped += hop(n, 2, perNeighbour);
  const nodes = [...picked.values()];
  return { title: nodes[0].label, nodes, edges: edgesWithin(nodes.map((n) => n.id), id), capped: skipped > 0 };
}

/** Planned visits of the live week, each with its technician, client, machine and awaited part. */
export function plannedVisits(filter: { status?: string; employee?: string; date?: string; client?: string } = {}, limit = 40) {
  const where = ["n.type = 'planned_visit'"];
  const args: string[] = [];
  if (filter.status) {
    where.push("json_extract(n.props, '$.status') = ?");
    args.push(filter.status);
  }
  if (filter.date) {
    where.push("n.date = ?");
    args.push(filter.date);
  }
  for (const [rel, id] of [["assigned_to", filter.employee], ["for_client", filter.client]] as const) {
    if (!id) continue;
    where.push("n.id IN (SELECT src FROM edges WHERE rel = ? AND dst = ?)");
    args.push(rel, id);
  }
  const rows = db().prepare(`SELECT n.* FROM nodes n WHERE ${where.join(" AND ")} ORDER BY n.date, json_extract(n.props, '$.slot')`).all(...args).map(toNode);
  const linked = db().prepare(
    `SELECT e.rel, e.conf, m.id, m.label, m.type FROM edges e JOIN nodes m ON m.id = e.dst
     WHERE e.src = ? AND e.rel IN ('assigned_to','for_client','on_equipment','waits_for')`,
  );
  return {
    total: rows.length,
    visits: rows.slice(0, limit).map((v) => ({ visit: v, links: linked.all(v.id).map((l) => ({ rel: String(l.rel), conf: Number(l.conf), id: String(l.id), label: String(l.label), type: String(l.type) })) })),
  };
}

/** The main records one record points to (client, machine, technician, part), with their labels. */
export function context(id: string) {
  return db()
    .prepare(
      `SELECT DISTINCT e.rel, e.conf, m.id, m.label, m.type FROM edges e JOIN nodes m ON m.id = e.dst
       WHERE e.src = ? AND e.rel IN ('assigned_to','done_by','for_client','billed_to','on_equipment','waits_for','used_part','for_visit')`,
    )
    .all(id)
    .map((l) => ({ rel: String(l.rel), conf: Number(l.conf), id: String(l.id), label: String(l.label), type: String(l.type) }));
}

/** All invoices of one client with exact totals, newest first. */
export function invoices(client: string, unpaidOnly = false, limit = 25) {
  const rows = db()
    .prepare("SELECT n.* FROM edges e JOIN nodes n ON n.id = e.src WHERE e.rel = 'billed_to' AND e.dst = ? AND n.type = 'invoice' ORDER BY n.date DESC")
    .all(client)
    .map(toNode);
  const unpaid = rows.filter((n) => n.props?.paid === "non");
  const sum = (list: KgNode[]) => Math.round(list.reduce((t, n) => t + (Number(n.props?.amount_ttc) || 0), 0) * 100) / 100;
  return { total: rows.length, total_ttc: sum(rows), unpaid_count: unpaid.length, unpaid_ttc: sum(unpaid), invoices: (unpaidOnly ? unpaid : rows).slice(0, limit) };
}
