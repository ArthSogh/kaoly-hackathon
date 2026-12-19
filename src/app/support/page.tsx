"use client";

// Service support (prototype) : reçoit les appels (Aircall, saisie manuelle), crée l'intervention,
// fixe l'heure et les pièces nécessaires. Le planning des techniciens affiche le résultat. Données fictives.
import { useEffect, useState } from "react";
import catalogueJson from "@/demo-data/catalogue.json";
import clientsJson from "@/demo-data/clients.json";
import techniciensJson from "@/demo-data/techniciens.json";
import { EVENEMENT_AGENDA, jourLocal } from "@/lib/agenda";
import { enregistrerBoite, lireBoite, type Intervention } from "@/lib/boite";
import {
  creerIntervention,
  jourDe,
  planningDe,
  trier,
  type Resultat,
  type Site,
  type Technicien,
} from "@/lib/planning-technicien";

const SITES: Site[] = (
  clientsJson as { client_ref: string; raison_sociale: string; adresse: string; contrat?: { contrat_id: string } }[]
).map((c) => ({
  client_ref: c.client_ref,
  raison_sociale: c.raison_sociale,
  adresse: c.adresse,
  contrat_id: c.contrat?.contrat_id ?? null,
}));
const TECHNICIENS = techniciensJson as Technicien[];
const CATALOGUE = catalogueJson as { ref: string; libelle: string }[];

type Piece = { ref: string; quantite: string };

const CHAMP = { padding: 6, width: "100%", boxSizing: "border-box" as const, borderRadius: 8, border: "1px solid #cbd5e1" };
const BOUTON = { padding: "6px 12px", cursor: "pointer", borderRadius: 8, border: "1px solid #2a7fba", background: "#2a7fba", color: "#ffffff" };
const BOUTON_SECONDAIRE = { padding: "6px 12px", cursor: "pointer", borderRadius: 8, border: "1px solid #d6e3ec", background: "#ffffff", color: "#13293d" };

const JOUR = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
};
const libelleTech = (id: string | null) => (id ? `${TECHNICIENS.find((t) => t.id === id)?.nom ?? id}` : "Non assignée");
const libellePiece = (ref: string) => CATALOGUE.find((p) => p.ref === ref)?.libelle ?? ref;

export default function Support() {
  const [jour, setJour] = useState<string | null>(null);
  const [items, setItems] = useState<Intervention[]>([]);
  const [siteRef, setSiteRef] = useState(SITES[0]?.client_ref ?? "");
  const [creneau, setCreneau] = useState("09:00");
  const [duree, setDuree] = useState("60");
  const [technicienId, setTechnicienId] = useState(TECHNICIENS[0]?.id ?? "");
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState<{ texte: string; erreur: boolean }>({ texte: "", erreur: false });

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    setJour(jourLocal(new Date()));
    charger();
    window.addEventListener(EVENEMENT_AGENDA, charger);
    window.addEventListener("storage", charger);
    return () => {
      window.removeEventListener(EVENEMENT_AGENDA, charger);
      window.removeEventListener("storage", charger);
    };
  }, []);

  if (jour === null) return null;

  const dire = (texte: string, erreur = false) => setMessage({ texte, erreur });

  function majPiece(i: number, patch: Partial<Piece>) {
    setPieces(pieces.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  }

  function creer() {
    const site = SITES.find((s) => s.client_ref === siteRef);
    if (!site) return dire("Site inconnu.", true);
    if (!jour) return dire("Date manquante.", true);
    if (!creneau) return dire("L'heure de début est obligatoire.", true);
    const piecesValides: { ref: string; quantite: number }[] = [];
    for (const p of pieces) {
      if (!p.ref) return dire("Une pièce est vide : choisissez-la ou supprimez la ligne.", true);
      const q = Number(p.quantite);
      if (!Number.isInteger(q) || q < 1 || q > 20) return dire(`Quantité invalide pour ${libellePiece(p.ref)} (entier entre 1 et 20).`, true);
      piecesValides.push({ ref: p.ref, quantite: q });
    }
    const id = `plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const r: Resultat = creerIntervention(items, {
      id,
      technicien_id: technicienId,
      site,
      jour,
      creneau,
      duree_prevue_minutes: duree === "" ? null : Number(duree),
      statut: "autre",
      notes,
      pieces: piecesValides,
    });
    if (!r.ok) return dire(r.erreur, true);
    enregistrerBoite(r.items);
    setItems(r.items);
    setPieces([]);
    setNotes("");
    dire(`Intervention créée : ${site.raison_sociale}, ${creneau}, ${libelleTech(technicienId)}.`);
  }

  const creees = trier(items.filter((it) => planningDe(it).origine === "planning"));

  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 4 }}>Support : saisie des interventions</h1>
      <p style={{ color: "#5b7085", marginTop: 0 }}>
        Données fictives. Après un appel reçu (Aircall), créez l&apos;intervention, fixez son heure et les pièces nécessaires. Le planning des techniciens affiche le résultat.
      </p>
      <p>
        <a href="/technicien">Planning des techniciens</a>
      </p>

      <section style={{ border: "1px solid #d6e3ec", borderRadius: 10, padding: 14, background: "#ffffff", marginBottom: 18 }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Nouvelle intervention</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
          <label>
            Site
            <select value={siteRef} onChange={(e) => setSiteRef(e.target.value)} style={CHAMP}>
              {SITES.map((s) => (
                <option key={s.client_ref} value={s.client_ref}>
                  {s.raison_sociale}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input type="date" value={jour} onChange={(e) => setJour(e.target.value)} style={CHAMP} />
          </label>
          <label>
            Heure de début
            <input type="time" value={creneau} onChange={(e) => setCreneau(e.target.value)} required style={CHAMP} />
          </label>
          <label>
            Durée prévue (minutes)
            <input type="number" min={1} max={1440} value={duree} onChange={(e) => setDuree(e.target.value)} style={CHAMP} />
          </label>
          <label>
            Technicien
            <select value={technicienId} onChange={(e) => setTechnicienId(e.target.value)} style={CHAMP}>
              {TECHNICIENS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </select>
          </label>
        </div>

        <h3 style={{ fontSize: 15, marginBottom: 6, marginTop: 16 }}>Pièces nécessaires</h3>
        {pieces.length === 0 && <p style={{ color: "#5b7085", fontSize: 13, marginTop: 0 }}>Aucune pièce prévue.</p>}
        {pieces.map((p, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 90px auto", gap: 8, marginBottom: 6 }}>
            <select value={p.ref} onChange={(e) => majPiece(i, { ref: e.target.value })} style={CHAMP}>
              <option value="">Choisir une pièce</option>
              {CATALOGUE.map((c) => (
                <option key={c.ref} value={c.ref}>
                  {c.libelle} ({c.ref})
                </option>
              ))}
            </select>
            <input type="number" min={1} max={20} value={p.quantite} onChange={(e) => majPiece(i, { quantite: e.target.value })} style={CHAMP} aria-label="Quantité" />
            <button type="button" style={BOUTON_SECONDAIRE} onClick={() => setPieces(pieces.filter((_, k) => k !== i))}>
              Retirer
            </button>
          </div>
        ))}
        <button type="button" style={BOUTON_SECONDAIRE} onClick={() => setPieces([...pieces, { ref: "", quantite: "1" }])}>
          Ajouter une pièce
        </button>

        <label style={{ display: "block", marginTop: 16 }}>
          Motif de l&apos;appel et notes
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} style={CHAMP} />
        </label>

        <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 12 }}>
          <button type="button" style={BOUTON} onClick={creer}>
            Créer l&apos;intervention
          </button>
          {message.texte && (
            <span role="status" style={{ color: message.erreur ? "crimson" : "#256b48" }}>
              {message.texte}
            </span>
          )}
        </div>
      </section>

      <section>
        <h2 style={{ fontSize: 18 }}>Interventions créées au support ({creees.length})</h2>
        {creees.length === 0 && <p style={{ color: "#5b7085" }}>Aucune intervention créée pour l&apos;instant.</p>}
        {creees.map((it) => {
          const p = planningDe(it);
          return (
            <div key={it.id} style={{ border: "1px solid #d6e3ec", borderRadius: 10, padding: 10, marginBottom: 8, background: "#ffffff" }}>
              <div style={{ fontWeight: 600 }}>
                {JOUR(jourDe(it))} | {p.creneau ?? "sans heure"} | {it.client.raison_sociale}
              </div>
              <div style={{ fontSize: 13, color: "#3a5068" }}>
                {libelleTech(p.technicien_id)}
                {p.duree_prevue_minutes ? ` | ${p.duree_prevue_minutes} min` : ""}
                {p.annulee ? " | Annulée" : ""}
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>
                Pièces :{" "}
                {p.pieces_prevues && p.pieces_prevues.length > 0
                  ? p.pieces_prevues.map((x) => `${libellePiece(x.ref)} x${x.quantite}`).join(", ")
                  : "aucune"}
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}
