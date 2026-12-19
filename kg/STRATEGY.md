# Company knowledge graph: data map and strategy

Status: proposal. Nothing is built. Arthur chooses first.
Every number below comes from the scripts in `kg/scripts/` run on `_kaoly/data/` on 19 Dec 2026.

```bash
python3 kg/scripts/load_sqlite.py _kaoly/data /tmp/b.sqlite   # 20 files -> raw SQLite (48 MB)
python3 kg/scripts/profile_links.py /tmp/b.sqlite             # ID link fill and match rates
python3 kg/scripts/profile_text.py /tmp/b.sqlite              # how free text links to entities
python3 kg/scripts/profile_lyon_materiel.py /tmp/b.sqlite     # Lyon free-text machines
```

## 1. Short answer

The data is already a graph. Almost every link is an explicit ID with a 100 % match rate, and the
free text is template-like and links with regex. So: **build a typed graph with deterministic
joins, store it in one SQLite file, and give an agent 5 small tools.** No vector database and no
LLM extraction are needed. The LLM is used only at question time.

## 2. What the organizers say about linking

- Join keys: `client_ref` (`CLI-xxxxx` / `411LYxxxx`), `equipement_id` (`EQ-xxxxxx`), `contrat_id` (`CT-...`),
  visit IDs (`INT-IDF-...` / `LYyy-...` / `PLAN-2026-...`), invoices (`FA...` / `LY-F...`), `matricule` (`Exxx`).
- Lyon files: `;` delimiter, UTF-8 BOM, French decimals, mixed `dd/mm/yy` and `dd/mm/yyyy` dates, duration `1h16` or minutes.
- Strip spaces from SIRET before you match clients across Paris and Lyon. Duplicate accounts exist.
- Lyon technician initials are not unique. Filter by site, then check role and dates.
- Lyon job sheets often name the machine in free text, not by ID.
- Return visits do not always link to the first visit. Invoice links can be missing.
- Ship a compact SQLite/DuckDB (10–25 MB) built ahead of time. Do not parse 48 MB per request.
- Keep one live path that accepts a new, unseen input (judges test this).
- Never show raw codes to users. French first.

## 3. Data map

### 3.1 Files (all load with the right delimiter; row counts equal the organizers' counts)

| File | Rows | Key columns | Quirks |
|---|---:|---|---|
| `crm/clients_idf_sellsy.csv` | 4,152 | `id_client`, `siret`, `email`, `telephone`, `commercial_id` | 53 SIRET duplicate pairs (106 rows) |
| `crm/clients_lyon_ebp.csv` | 1,229 | `Code`, `Siret`, `Tél`, `Représentant` | `;`, BOM, no email and no contact name column |
| `parc/parc_equipements.csv` | 28,580 | `equipement_id`, `client_ref`, `contrat_id`, `agence` | Lyon rows use `dd/mm/yyyy` dates |
| `contrats/contrats_maintenance.csv` | 1,675 | `contrat_id`, `client_ref` | 1,290 IDF, 385 Lyon |
| `interventions/interventions_idf.csv` | 41,277 | `intervention_id`, `client_ref`, `equipement_id`, `technicien` | clean |
| `interventions/interventions_lyon.csv` | 12,942 | `N° bon`, `Code client`, `Matériel`, `Tech` | `;`, BOM, initials, free-text machine |
| `interventions/interventions_planifiees.csv` | 190 | `planif_id`, `client_ref`, `equipement_id`, `technicien`, `piece_attendue` | both sites, all links filled |
| `interventions/pieces_utilisees.csv` | 9,128 | `intervention_id`, `ref_piece` | 7,764 IDF visits, 1,364 Lyon visits |
| `finance/factures_idf_sage.csv` | 31,663 | `numero`, `client_ref`, `intervention_id`, `contrat_id` | 2,875 unpaid |
| `finance/factures_lyon_ebp.csv` | 9,661 | `N° pièce`, `Code client`, `Réf. bon` | `;`, BOM, French numbers; 897 unpaid |
| `commerce/devis.csv` | 4,864 | `devis_id`, `client_ref`, `redige_par`, `intervention_liee` | both sites |
| `rh/salaries.csv` | 160 | `matricule`, `initiales`, `site`, `manager`, `email` | 133 distinct initials for 160 people |
| `rh/planning_techniciens.csv` | 30,817 | `date`, `matricule` | 72 technicians, 2024-12-02 to 2026-12-05 |
| `stock/catalogue_pieces.csv` | 571 | `ref` | |
| `stock/stock_magasins.csv` | 571 | `ref` | |
| `stock/stock_vehicules.csv` | 2,480 | `technicien`, `ref` | |
| `stock/garanties_constructeur.csv` | 84 | `demande_id`, `intervention_id`, `equipement_id`, `ref_piece` | |
| `telephonie/appels_aircall.csv` | 93,113 | `client_ref`, `numero_appelant`, `agent` | only 29 distinct notes |
| `messagerie/courriels.jsonl` | 37,462 | `id`, `thread`, `boite`, `de`, `a` | 32,525 threads |
| `messagerie/teams.jsonl` | 10,830 | `id`, `auteur`, `reponse_a`, `canal` | 3,236 distinct texts |

### 3.2 Entity model

```mermaid
erDiagram
    CLIENT ||--o{ EQUIPMENT : owns
    CLIENT ||--o{ CONTRACT : signs
    CLIENT ||--o{ VISIT : requests
    CLIENT ||--o{ INVOICE : "is billed"
    CLIENT ||--o{ QUOTE : receives
    CLIENT ||--o{ CALL : makes
    CLIENT ||--o{ EMAIL : "sends / receives"
    CLIENT }o--o| CLIENT : "same SIRET (Paris-Lyon duplicate)"
    CONTRACT ||--o{ EQUIPMENT : covers
    EQUIPMENT ||--o{ VISIT : "is repaired in"
    VISIT ||--o{ PART_USE : consumes
    VISIT ||--o| INVOICE : "is billed by"
    VISIT ||--o{ VISIT : "return visit of"
    VISIT ||--o{ WARRANTY_CLAIM : triggers
    PLANNED_VISIT }o--|| EQUIPMENT : targets
    PLANNED_VISIT }o--|| EMPLOYEE : "assigned to"
    PLANNED_VISIT }o--o| VISIT : "follows"
    PLANNED_VISIT }o--o| PART : "waits for"
    EMPLOYEE ||--o{ VISIT : performs
    EMPLOYEE ||--o{ PLANNING_DAY : "works / is absent"
    EMPLOYEE ||--o{ VAN_STOCK : carries
    EMPLOYEE }o--o| EMPLOYEE : "reports to"
    EMPLOYEE ||--o{ TEAMS_MESSAGE : writes
    EMPLOYEE ||--o{ QUOTE : drafts
    PART ||--o{ PART_USE : "is used in"
    PART ||--o{ VAN_STOCK : "is in van"
    PART ||--|| WAREHOUSE_STOCK : "is in warehouse"
    EMAIL }o--o| INVOICE : mentions
    EMAIL }o--o| QUOTE : mentions
    EMAIL }o--o| CONTRACT : mentions
    TEAMS_MESSAGE }o--o| PART : mentions
    TEAMS_MESSAGE }o--o| CLIENT : mentions
```

About 137,000 core nodes (clients, machines, contracts, visits, invoices, quotes, staff, parts, claims),
plus 141,000 calls, emails and Teams messages. One client has 5.4 machines on average (max 21) and
an IDF client with visits has 10.4 visits on average (max 53): one client's world is small enough to draw.

### 3.3 Link table (fill = rows with a value; match = values found in the parent)

| Link | Rows | Fill | Match |
|---|---:|---:|---:|
| machine → client | 28,580 | 100 % | 100 % |
| machine → contract | 28,580 | 30.0 % | 100 % |
| contract → client | 1,675 | 100 % | 100 % |
| IDF visit → client | 41,277 | 100 % | 100 % |
| IDF visit → machine | 41,277 | 94.0 % | 100 % |
| IDF visit → technician (`matricule`) | 41,277 | 98.5 % | 100 % |
| IDF visit → contract | 41,277 | 32.6 % | 100 % |
| IDF return visit → first visit | 41,277 | 15.4 % | **86.7 %** (847 dangling) |
| Lyon visit → client | 12,942 | 100 % | 100 % |
| Lyon visit → machine (exact `EQ-` ID) | 12,942 | 98.7 % | **54.5 %** (5,808 free text) |
| Lyon visit → technician (initials, Vénissieux) | 12,942 | 100 % | 100 %, but see 3.4 |
| planned visit → client, machine, technician | 190 | 100 % | 100 % |
| planned visit → first visit / awaited part | 190 | 50.0 % | 100 % |
| part use → visit (both sites) | 9,128 | 100 % | 99.7 % |
| part use → catalogue | 9,128 | 100 % | 100 % |
| IDF invoice → client | 31,663 | 97.0 % | 100 % |
| IDF invoice → visit | 31,663 | 89.1 % | 99.6 % |
| IDF invoice → contract | 31,663 | 19.5 % | 100 % |
| Lyon invoice → client | 9,661 | 100 % | 100 % |
| Lyon invoice → job sheet | 9,661 | **71.4 %** | 100 % |
| quote → client, author | 4,864 | 100 % | 100 % |
| quote → visit | 4,864 | 11.2 % | 99.6 % |
| warranty claim → visit / machine / part | 84 | 100 % | 98.8 % / 100 % / 100 % |
| van stock → technician, part | 2,480 | 100 % | 100 % |
| planning → employee | 30,817 | 100 % | 100 % |
| call → client (`client_ref`) | 93,113 | **57.5 %** | 100 % |
| call → client (phone number) | 93,113 | 100 % | 84.7 % (phones are not unique: 443 shared numbers in IDF) |
| call → agent | 93,113 | 85.2 % | 100 % |
| IDF client → sales rep | 4,152 | 100 % | 100 % |
| Lyon client → sales rep (initials) | 1,229 | 100 % | 93.6 % (`ASI`, `RGU` are not Lyon staff) |
| Teams message → author | 10,830 | 100 % | 100 % |
| Teams reply → parent | 10,830 | 44.9 % | 100 % |

### 3.4 Paris ↔ Lyon

- **No shared operations.** Every machine, contract, quote and planned visit of a `CLI-` client is in the
  Gennevilliers branch; every `411LY` one is in Vénissieux. No client has machines in both branches.
  All 41,277 IDF visits were done by Gennevilliers staff.
- **37 clients exist on both sides** (same SIRET after stripping spaces). They are Lyon addresses copied
  into Sellsy (`CLI-300xx`): 36 have activity only in Lyon, 1 has none, 0 have activity on both sides.
  So a `same_as` edge is enough; it merges two cards, not two histories.
- **Lyon initials → employee.** 22 distinct initials in the Lyon job sheets; all exist in `salaries.csv`
  at Vénissieux. Site filter alone leaves 4,271 rows (33 %) with more than one candidate. Add the filter
  `service = Technique` and `LDU` and `MFR` become unique. Two pairs stay:
  `DDE` = E094 David Deschamps or E101 Dylan Deschamps; `LMA` = E092 Lucas Maillard or E097 Laurent Maillard.
  The planning (who worked that day) settles only 382 of those 2,874 rows. **2,492 Lyon job sheets (19 %)
  cannot be given to one person.** The graph must keep both candidates and say so.
- **Lyon free-text machines** (5,808 rows, e.g. "la machine à glaçons salle"): text = spoken type + room.
  Client + room + type keyword gives exactly one machine for 77.4 %, none for 17.6 % (words the keyword
  list does not know yet: "le groupe froid", "la cf neg", "le tour réfrigéré", "les feux"), several for 5.0 %.
- **Lyon clients have no email and no contact name.** The email domain is the slug of the client name
  (`Chez Sakura II 9` → `chezsakuraii9.fr`): this links 49.3 % of `sav-lyon@` emails.

### 3.5 Free text: regex or LLM?

| Source | Rows | Linkable without LLM | How |
|---|---:|---:|---|
| Emails, all | 37,462 | **95.1 %** | client address (75.6 % exact IDF email, 15.0 % name slug) or ID in text (52.9 %) |
| `compta@` | 17,488 | 100 % | invoice number in subject |
| `sav@` | 11,367 | 99.5 % | sender address |
| `sav-lyon@` | 4,671 | 66.8 % | name slug; 999 are technicians' photo-of-job-sheet emails (linked to the sender) |
| `devis@`, `contrats@`, `achats@` | 3,723 | 99–100 % | quote, contract, part number |
| `direction@` | 213 | 0 % | internal management notes, no entity |
| Teams, all | 10,830 | 31.9 % | part reference (23.6 %), exact client name (13.5 %) |
| Teams `#magasin` | 5,110 | 50.0 % | part reference; the rest are short replies ("pas en stock, je commande") |
| Teams `#dispatch-*` | 4,620 | ~12 % | client name; replies ("je prends") link through `reponse_a` |
| Call notes | 31,681 | 0 % by text | only 29 distinct notes ("attend pièce", "P1 créé"); the link is the `client_ref` column |
| Visit reports (`compte_rendu`, `Observations`) | 54,219 | 34–35 % | part reference in text |

The text is short and repetitive (3,236 distinct Teams texts out of 10,830). An LLM extraction pass
would find almost nothing that a regex misses. Semantic search has little to add: SQLite FTS5 is enough.

## 4. Five questions tested by hand

| # | Role, question | Hops | Result |
|---|---|---|---|
| 1 | Technician: "I forgot who I must hand fridge D210 to." | employee → planned visit (this week) → machine → client → contact | Works for IDF: `PLAN-2026-0003`, E050, a Polarys display case at the counter, client "Cantine Hôpital Sud II 77", contact Amandine Maillard + phone + address. **No ID like "D210" exists**: the agent must resolve "the fridge" from the technician's own planned visits (type + room). For Lyon the client file has no contact name: phone and address only. |
| 2 | Customer service: "Arnaud was to see a client last Tuesday about invoice 212." | name → employee → visits on 2026-11-24 → client → invoices | No employee has the first name Arnaud. One has the surname: E050 Chloé Arnaud, technician, **3 visits on Tuesday 2026-11-24**. "212" is the end of 33 IDF and 10 Lyon invoice numbers, so the visit → client → invoice path must narrow it. First names are weak keys: only 16 of 61 are unique. |
| 3 | Collections (Lyon): "Was the job on unpaid invoice LY-F2025-00072 really done, and by whom?" | invoice → job sheet → technician; invoice → emails; client → calls | Works: job `LY24-0215` on 20/12/2024, result "resolu", 4 reminder emails, 1 call tagged "facture". Technician is `DDE`: one of two people (see 3.4). 28.6 % of Lyon invoices have no job sheet link. |
| 4 | Dispatcher: "Return visit PLAN-2026-0018 waits for a part. Where is it?" | planned visit → part → warehouse stock → van stock → employee → Teams | Works: `GENVA-THE-114` is at 0 in both warehouses, but vans of E084 and E107 each hold one. Teams `#magasin` has the requests for the same reference. |
| 5 | Management: "Is this client known on both the Paris and Lyon side?" | client → SIRET → client → machines, contracts | Works: 37 pairs, e.g. `CLI-30064` = `411LY1204` "La des Halles Bis 28" (10 machines, all Lyon). |

What the graph must contain: employees with names and initials, planned visits, machines with type and room,
clients with contact, visits with dates, invoices, parts with both stocks, and the message links.
Every question starts from a fuzzy human reference (a name, "last Tuesday", "the fridge", "212").
So the agent needs a **resolve** step before the graph walk; that is the only part where an LLM adds value.

## 5. Options, ranked

### Option A (recommended): typed graph by deterministic joins, in SQLite, with agent tools

- **What**: one Python build script reads the 20 files, normalises Lyon, writes `nodes(id, type, label, site, props)`,
  `edges(src, rel, dst, confidence, source_file)` and an FTS5 index on labels and message text, into one SQLite
  file. Regex adds the "mentions" edges. Uncertain links (Lyon `DDE`/`LMA`, free-text machines, phone matches)
  carry `confidence < 1` and both candidates.
- **Agent tools** (API routes): `resolve(text, type?)`, `get(id)`, `neighbors(id, rel?, depth)`, `timeline(id, from, to)`,
  `search_messages(query, entity?)`.
- **Answers that others cannot**: exact multi-hop questions (all five above), with the path shown as proof.
  Honest about ambiguity. Works the same for Paris and Lyon.
- **Build time**: about 2 h 30 for graph + tools + graph view (plan in section 7).
- **Demo-time runtime**: a read-only SQLite file bundled with the Vercel function. No external service.
- **Accounts / keys**: none for the graph and the graph view. One LLM key for the agent only.
- **Cost**: 0 € except LLM tokens (a few cents per question).
- **Arthur's manual steps**: add the LLM key in Vercel env vars. Nothing else.
- **Demo**: type a client name, see its world as an interactive graph (machines, visits, invoices, people,
  messages; red = unpaid, dashed = uncertain link), then ask a question and watch the agent's path light up.

### Option B: A + vector search on messages (Qdrant Cloud free tier or pgvector)

- **Adds**: fuzzy recall on message wording ("clients angry about waiting").
- **Why second**: section 3.5 shows the text is short and repetitive; FTS5 covers it. Needs an embedding key
  plus a Qdrant or Neon account, an embedding run on 48,000 messages, and one more service that can fail in the demo.
- **Build time**: +1 h. **Arthur**: create the account, paste 2 keys.
- Take it only if a judge-facing feature needs semantic search on the 13 memos and 15 interviews
  (28 files: these fit in the LLM prompt, no index needed).

### Option C: LLM-extracted graph (GraphRAG, LightRAG, Neo4j Aura + LLM graph builder)

- **Adds**: entities that have no ID. In this data there are almost none (section 3.5).
- **Why last**: hours of LLM calls on 48,000 messages, an API key that does not exist yet, and an extracted graph
  that would be less exact than the IDs already in the files. LightRAG and GraphRAG need a Python process:
  not a fit for Vercel serverless. Neo4j Aura free works from serverless but needs an account and a data load,
  and its free tier limit (not checked today) is likely below the 278,000 nodes.
- **Build time**: 3 h or more, uncertain.

## 6. Recommendation

Option A. The data decides: ID links match at 99–100 %, 95 % of emails link by address or regex, and the
three real difficulties (Lyon initials, Lyon free-text machines, Paris–Lyon duplicates) are solved by rules
with a confidence value, not by embeddings. It needs no account, runs inside Vercel, and its proof is visible:
the answer comes with the path through the graph. It also covers Lyon, which the judges check.

## 7. Build plan (about 2 h 30)

| Step | Work | Time |
|---|---|---:|
| 1 | `kg/build_graph.py`: load 20 files, normalise Lyon dates, numbers, durations; write entity tables | 30 min |
| 2 | Resolvers: SIRET `same_as`; Lyon initials → employee (site + service, planning, keep both if unsure); Lyon free-text machine (client + room + type keyword, extend the keyword list) | 25 min |
| 3 | Message links: address → client, ID regex, exact client name, Teams reply chain; FTS5 index | 20 min |
| 4 | Export `nodes` / `edges` SQLite (drop unused columns; target under 25 MB); copy into the app | 10 min |
| 5 | Five API routes in Next.js that read the SQLite file | 25 min |
| 6 | Agent route: LLM with the five tools, French answers, returns the path it used | 20 min |
| 7 | Graph view of one entity's neighbourhood (for example `react-force-graph` or Cytoscape) | 25 min |

Steps 1–4 touch only `kg/`. Steps 5–7 touch `src/` and must be agreed with the main session.

## 8. Not verified

- How SQLite runs on Vercel serverless for this app (`better-sqlite3` native module, built-in `node:sqlite`,
  or `sql.js`): not tested. Fallback: export per-entity JSON files.
- Size of the final graph file: the raw load is 48 MB; the 25 MB target is an estimate.
- Free-tier limits of Qdrant Cloud, Neo4j Aura and LLM providers: not checked today.
- Which LLM key the sponsors give. Any tool-calling model works.
- Link rates are exact-match counts. Wrong-but-matching IDs (a visit linked to the wrong machine) were not audited.
- Call → client by phone number (84.7 %) counts a match on any client with that number; shared numbers make some of them ambiguous.
