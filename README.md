# Brévane 2.0 — nothing gets lost between the call and the invoice

> **One-line pitch:** Staff keep their habits (a phone call, a voice note from the van); an agent turns that speech into the revisit, the part, and the invoice, on top of a graph that links every Brévane record in Paris and Lyon.

> **Project closed.** The hackathon is over: every call to an external service (Gemini, Mistral, Anthropic, Upstash Redis, the Google mail script) is switched off in the code (`src/lib/arret.ts`). The agents no longer answer and no e-mail is sent; the rest of the demo still runs on its built-in rules and in-memory state.

| Field | Details |
|---|---|
| **Team Name** | `Arthur & Jean-Christophe` |
| **Builders (2)** | [Arthur Soghoyan](https://github.com/ArthSogh) · [Jean-Christophe Kour](https://github.com/JCK-Sabords) |
| **Live Frontend / App URL (1-Click Testable)** | **[https://kaoly-hackathon-five.vercel.app](https://kaoly-hackathon-five.vercel.app)** |
| **Demo Link** | Added on BuilderBase with the submission (video, about 2 minutes) |
| **AI Agent Orchestration Chart** | **Embedded in Section 5 below** (+ uploaded on BuilderBase) |

> **Judge 1-Click Access:** No login required. Every page is public.

> **Scope of the submission:** the project presented here is the phone and back-office demo (`/demo/telephone`, `/demo/bo`) and the knowledge graph (`/kg`). The other screens (home, `/support`, `/terrain`, `/technicien`, `/tournee`, `/gestion`, `/stock`) are parts of a complete SaaS that is still under construction. They are not needed for the hackathon project: please do not judge them as part of it.

---

## 1. The Problem & Who This Is Built For

- **Target human user:** the field technician in a van, in Paris and in Lyon, who speaks French and does not want another form. Then the people who wait for the technician's information: dispatch, the parts store, and billing.
- **What we found in Brévane's data** (every number comes from scripts in [`kg/scripts/`](kg/scripts) and is written up in [`kg/STRATEGY.md`](kg/STRATEGY.md)):
  - **The data is already a graph.** Almost every ID link matches at 99–100 % (machine → client, visit → technician, invoice → client). The information exists; it is spread over 20 files and two sets of tools.
  - **Lyon loses the technician.** Lyon job sheets are signed with initials. `DDE` and `LMA` each point to two people, so 2,492 Lyon job sheets (19 %) cannot be given to one technician.
  - **Lyon loses the machine.** 5,808 Lyon job sheets name the machine in free text ("la machine à glaçons salle") instead of an ID.
  - **Lyon loses the invoice link.** 28.6 % of Lyon invoices have no job sheet reference.
  - **One real case, followed end to end:** Hôtels Ondine Lyon-3e (`411LY0136`) reported "plus de glaçons !! on a un événement ce soir". The technician's paper report says the pump `POMPE-INO-135` was not in the kit. That part is at 0 in both warehouses, and the return visit `PLAN-2026-0080` still waits for it.
- **Why current tools fail them:** the information is lost at the moment it is spoken: on the phone, and at the end of a job. A dashboard shows what was typed in; it does nothing about what was never typed. With no hiring allowed, nobody can be added to re-key paper sheets.

---

## 2. What We Built — Brévane 2.0 in Action

1. **The technician talks.** On the phone screen ([`/demo/telephone`](https://kaoly-hackathon-five.vercel.app/demo/telephone)) he dictates his report in French. No form.
2. **An agent decides.** A language model reads the transcript and calls one structured tool: create a revisit, close the job, prepare the invoice, or ask one clarifying question (for example, which pump). The code checks every value against the parts catalogue before applying it.
3. **The office sees it live.** The back-office ([`/demo/bo`](https://kaoly-hackathon-five.vercel.app/demo/bo)) updates within two seconds: the report lands on the agenda, the revisit appears, the invoice is ready to validate. Phone and PC share one state.
4. **The company remembers.** The knowledge graph ([`/kg`](https://kaoly-hackathon-five.vercel.app/kg)) links 185,014 records with 409,178 links, both sites. Anyone can ask a question in French and see which records the answer comes from. Uncertain links are drawn dashed, never hidden.
5. **Real agendas.** The back-office shows the real planned week (1–5 December 2026) of seven Brévane technicians from Paris and Lyon, read from the graph.

Outside the submission (work in progress, parts of a future full SaaS): call intake ([`/support`](https://kaoly-hackathon-five.vercel.app/support)), technician report ([`/terrain`](https://kaoly-hackathon-five.vercel.app/terrain)), map ([`/tournee`](https://kaoly-hackathon-five.vercel.app/tournee)), invoicing ([`/gestion`](https://kaoly-hackathon-five.vercel.app/gestion)), stock ([`/stock`](https://kaoly-hackathon-five.vercel.app/stock)).

**What is real and what is scripted.** The graph, its agent, the parts catalogue, the stock levels, the client sites and the seven technician agendas come from the Brévane files. The phone scenario uses one demo technician ("Cédric") and demo invoices so that judges can replay it; the agent's decisions on that scenario are computed live by the model, not hardcoded. Invoice e-mails are simulated, or sent only to the presenter's own mailbox, never to a client. Supplier orders are not sent.

---

## 3. Live Proof & How to Test in 60 Seconds

**A. Ask the company a question** — open [`/kg`](https://kaoly-hackathon-five.vercel.app/kg)

1. **Try:** type `Qui est DDE à Lyon ?` in the question bar.
2. **Observe:** the agent calls the graph tools and answers that two people share these initials (David Deschamps `E094`, Dylan Deschamps `E101`), then asks which one.
3. **Verify:** type a question of your own, for example `Quelles visites attendent une pièce ?` (43 in the data) or `Combien nous doit Cantine Hôpital Sud II 77 ?`. Click any dot to walk the graph yourself.

**B. Speak, and watch the office update** — open [`/demo/bo`](https://kaoly-hackathon-five.vercel.app/demo/bo) on a PC and [`/demo/telephone`](https://kaoly-hackathon-five.vercel.app/demo/telephone) on a phone (or a second tab)

1. **Try:** on the phone, dictate or type: `La pompe de vidange est morte, je ne l'ai pas dans le camion, il faut revenir.`
2. **Observe:** the agent asks which pump, then creates the revisit. On the PC the report flies onto the agenda and a new visit appears.
3. **Verify:** in the back-office, click `Inès Caron · Lyon`: her real week opens, with the Hôtels Ondine return visit on Thursday. The link "voir dans le graphe" opens her record in the graph.

---

## 4. Business Value & Bigger Vision

- **Immediate impact for Brévane 2.0:** the technician's spoken report replaces the paper sheet that Lyon re-keys later. The missing part is ordered and the return visit is booked the same day, and the invoice is ready when the job closes. No new tool to learn, no hiring, no capex: it runs on a free hosting tier.
- **Paris and Lyon in one view without a migration.** The graph reads both sets of exports as they are, and keeps the doubt where the data is ambiguous. Brévane does not have to merge Sellsy and EBP first.
- **Beyond Brévane:** any field-service SMB with exports from a CRM, an accounting tool and a planning tool has the same shape. The graph builder is deterministic (joins and rules, no model), so it is cheap to rerun and easy to audit.

---

## 5. Mandatory AI Workflow Visual Flowchart (10 Points)

**How the product runs**

```mermaid
flowchart LR
    subgraph IN["What people already do"]
        V["Technician voice note<br/>French, from the van"]
        Q["Question in French<br/>any staff member"]
    end

    subgraph STT["Speech to text"]
        G0["Gemini audio<br/>phone demo, server side"]
        W["Whisper small in the browser<br/>field report, audio stays on device"]
    end

    subgraph DATA["Company memory"]
        RAW["20 Brévane exports<br/>Paris + Lyon"]
        B["build_graph.py<br/>joins, Lyon rules, regex<br/>no LLM"]
        KG[("SQLite graph<br/>185,014 records<br/>409,178 links")]
        RAW --> B --> KG
    end

    subgraph AG["Agents: Gemini Flash, Mistral as fallback"]
        D["Decision agent<br/>1 structured tool call:<br/>revisit / close / invoice / ask"]
        R["Rules fallback<br/>if no model answers"]
        M["Graph agent<br/>loops over 7 tools:<br/>resolve, get, neighbors, timeline,<br/>planning, invoices, search"]
    end

    C{"Code checks<br/>part refs vs catalogue"}
    S[("Redis<br/>shared state")]
    BO["Back-office<br/>agenda, revisit, invoice"]
    A["Answer in French<br/>+ the records it used"]

    V --> G0 --> D
    V --> W --> D
    D --> C
    R -.-> C
    C --> S --> BO
    Q --> M
    M <--> KG
    M --> A
    KG --> BO
```

**How we built it with AI**

```mermaid
flowchart TD
    subgraph P1["10:00 · Discovery"]
        O["Lead agent (Claude Code)<br/>reads rules, scoring, data room"]
        X["Sub-session: data profiling<br/>measures every join rate"]
        O --> X
    end
    subgraph P2["11:00 · Decision"]
        H["Humans choose<br/>graph by joins, not vector RAG<br/>(the measured join rates decided)"]
        X --> H
    end
    subgraph P3["11:30–16:30 · Parallel tracks"]
        T1["Track 1 · Arthur + agent<br/>graph build, graph tools, graph agent, /kg"]
        T2["Track 2 · Jean-Christophe + agent<br/>phone, back-office, invoicing, stock"]
        T3["Track 3 · sub-session<br/>demo video"]
        H --> T1
        H --> T2
        H --> T3
    end
    subgraph P4["Continuous · Verification"]
        K["Agent answers recounted<br/>in SQL on the graph"]
        L["Type-check, then live check<br/>on the Vercel URL in a browser"]
        T1 --> K --> L
        T2 --> L
    end
    L --> SHIP["Push to main = production deploy"]
```

**Key AI workflow choices**

- **Models and roles:** the graph is built with no model at all, because the IDs already link at 99–100 %; a model there would only add errors. Models are used where speech is fuzzy: Gemini audio and Whisper for French dictation, Gemini Flash for the decision (one strict tool call) and for the graph agent (a tool loop). Mistral and a rule-based reader are fallbacks, so the demo never depends on one provider.
- **Orchestration:** one lead agent kept the context and started sub-sessions with a written brief each (data strategy, demo video). The two builders worked on separate folders (`kg/` and `src/app/kg` vs `src/app/demo` and `src/lib`) and pushed small commits to `main`.
- **Verification loop:** each agent answer used in the demo was recounted in SQL on the graph (for example 43 visits waiting for a part). Two wrong answers were fixed in the tools, not in the prompt: each visit is now returned with its client, machine and technician, so the model has nothing to guess.

---

## 6. Architecture, External APIs & Credits

- **Hosted infrastructure:** Next.js 16 on Vercel (serverless functions). The graph is one SQLite file, gzipped in the repo ([`kg/graph/`](kg/graph)), opened read-only with Node's built-in `node:sqlite`. Shared demo state in Upstash Redis.
- **External APIs:** Google Gemini (decision, graph agent, transcription), Mistral (fallback), OpenStreetMap tiles (technician map).
- **Open-source credits:** Whisper small via Transformers.js (dictation in the browser), Next.js, React.
- **Rebuild the graph:** `python3 kg/build_graph.py <data_dir>` (standard library only), then gzip the result into `kg/graph/graph.sqlite.gz`.
- **Run locally:** `npm install`, then `npm run dev`. Set `GEMINI_API_KEY` for the agents; without it the decision falls back to rules.
- **Data:** the Brévane dataset is synthetic and provided by the Kaoly Hackathon organizers.
