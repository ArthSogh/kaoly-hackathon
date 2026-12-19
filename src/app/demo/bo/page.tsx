"use client";

// Back-office (PC, démo). En haut : l'agenda de Cédric, fonctionnel et connecté au téléphone.
// Au milieu : sept agendas fictifs et statiques, pour le design. En bas : la liste des factures. Données fictives.
import { useEffect, useRef, useState } from "react";
import { ajouterJours, jourLocal } from "@/lib/agenda";
import type { Etat, Intervention } from "@/lib/demo-agent";

const JOURS = 5;
const CARTE = { border: "1px solid #d6e3ec", borderRadius: 14, background: "#fff", padding: 14 };

// Sept agendas fictifs et statiques (design uniquement) : bloc = [index du jour, heure, titre].
const AGENDAS_FICTIFS: { nom: string; blocs: [number, string, string][] }[] = [
  { nom: "Lucie (fictive)", blocs: [[0, "08:30", "Entretien vitrine"], [2, "10:00", "Détartrage"], [4, "14:00", "Contrôle"]] },
  { nom: "Théo (fictif)", blocs: [[1, "09:00", "Dépannage"], [3, "11:00", "Installation"]] },
  { nom: "Léa (fictive)", blocs: [[0, "13:30", "Révision"], [1, "15:00", "Devis"], [2, "09:00", "Préventive"]] },
  { nom: "Hugo (fictif)", blocs: [[2, "08:00", "Panne compresseur"], [4, "10:30", "Maintenance"]] },
  { nom: "Manon (fictive)", blocs: [[1, "10:00", "Contrôle étanchéité"], [3, "14:00", "Dépannage"]] },
  { nom: "Karim (fictif)", blocs: [[0, "09:30", "Préventive"], [4, "09:00", "Installation"]] },
  { nom: "Inès (fictive)", blocs: [[3, "08:30", "Revisite"], [4, "13:00", "Devis"]] },
];

const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "numeric" });
};

function carteIntervention(it: Intervention, nouveau: boolean) {
  const fait = it.statut === "terminee";
  return (
    <div
      key={it.id}
      style={{
        border: "1px solid #d6e3ec",
        borderLeft: `4px solid ${fait ? "#2f855a" : it.urgent ? "#b91c1c" : "#2a7fba"}`,
        borderRadius: 10,
        padding: 8,
        marginBottom: 8,
        background: nouveau ? "#fdf3dc" : fait ? "#e3f4ea" : "#fff",
        transition: "background 0.6s",
      }}
    >
      {nouveau && <div style={{ fontSize: 11, fontWeight: 700, color: "#b7791f" }}>NOUVEAU</div>}
      <div style={{ fontWeight: 600, fontSize: 14 }}>
        {it.creneau} | {it.titre}
      </div>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
        {it.taches.map((t) => (
          <li key={t.id} style={{ textDecoration: t.fait ? "line-through" : "none", color: t.fait ? "#5b7085" : "#13293d" }}>
            {t.fait ? "☑" : "☐"} {t.texte}
          </li>
        ))}
      </ul>
      <div style={{ fontSize: 12, color: "#5b7085", marginTop: 4 }}>{fait ? "Terminée, facture envoyée" : it.urgent ? "Urgent" : "À faire"}</div>
    </div>
  );
}

export default function BackOffice() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [debut, setDebut] = useState<string | null>(null);
  const [nouveaux, setNouveaux] = useState<Set<string>>(new Set());
  const connus = useRef<Set<string> | null>(null);

  useEffect(() => {
    setDebut(jourLocal(new Date()));
    let actif = true;
    const charger = async () => {
      const res = await fetch("/api/demo/etat", { cache: "no-store" });
      const data = (await res.json()) as Etat;
      if (!actif) return;
      const ids = new Set(data.interventions.map((i) => i.id));
      if (connus.current) {
        const ajoutes = [...ids].filter((id) => !connus.current!.has(id));
        if (ajoutes.length > 0) {
          setNouveaux(new Set(ajoutes));
          setTimeout(() => setNouveaux(new Set()), 6000);
        }
      }
      connus.current = ids;
      setEtat(data);
    };
    charger();
    const minuterie = setInterval(charger, 2000);
    return () => {
      actif = false;
      clearInterval(minuterie);
    };
  }, []);

  async function reinitialiser() {
    const res = await fetch("/api/demo/evenement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reset: true }) });
    const data = await res.json();
    connus.current = null;
    setEtat(data.etat as Etat);
  }

  if (!etat || debut === null) return null;

  const jours = Array.from({ length: JOURS }, (_, i) => ajouterJours(debut, i));
  const agenda = etat.interventions.filter((i) => i.technicien === "Cédric");

  return (
    <main style={{ padding: 16, maxWidth: 1280, margin: "0 auto", color: "#13293d" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, margin: "0 8px 0 0" }}>Back-office : agenda et agent</h1>
        <span style={{ color: "#5b7085", fontSize: 13 }}>Données fictives. Mise à jour automatique.</span>
        <button type="button" onClick={reinitialiser} style={{ marginLeft: "auto", padding: "6px 12px", borderRadius: 999, border: "1px solid #d6e3ec", background: "#fff", cursor: "pointer" }}>
          Réinitialiser la démo
        </button>
      </header>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(260px, 1fr)", gap: 14, marginTop: 14 }}>
        <section style={CARTE}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Agenda de Cédric</h2>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${JOURS}, minmax(0, 1fr))`, gap: 8 }}>
            {jours.map((jour) => (
              <div key={jour}>
                <div style={{ fontWeight: 600, fontSize: 13, textAlign: "center", paddingBottom: 6, borderBottom: "1px solid #d6e3ec", marginBottom: 8 }}>{JOUR_COURT(jour)}</div>
                {agenda.filter((i) => i.jour === jour).map((i) => carteIntervention(i, nouveaux.has(i.id)))}
              </div>
            ))}
          </div>
        </section>

        <section style={CARTE}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Journal de l&apos;agent</h2>
          {etat.journal.length === 0 && <p style={{ color: "#5b7085", fontSize: 13 }}>Rien pour l&apos;instant.</p>}
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }}>
            {[...etat.journal].reverse().map((e) => (
              <li key={e.id} style={{ marginBottom: 6 }}>
                <span style={{ color: "#5b7085" }}>{e.heure}</span> {e.texte}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <h2 style={{ fontSize: 16, marginTop: 22 }}>Les autres techniciens (fictifs, pour la démo)</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 10 }}>
        {AGENDAS_FICTIFS.map((a) => (
          <div key={a.nom} style={{ ...CARTE, padding: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{a.nom}</div>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${JOURS}, minmax(0, 1fr))`, gap: 3 }}>
              {Array.from({ length: JOURS }, (_, j) => (
                <div key={j} style={{ position: "relative", height: 90, borderLeft: "1px solid #e6eef4" }}>
                  {a.blocs
                    .filter(([idx]) => idx === j)
                    .map(([, heure, titre]) => (
                      <div key={heure + titre} style={{ position: "absolute", left: 2, right: 2, top: 4, background: "#eaf3f9", borderLeft: "3px solid #2a7fba", borderRadius: 4, padding: "2px 4px", fontSize: 10, lineHeight: 1.3 }}>
                        <strong>{heure}</strong> {titre}
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <section style={{ ...CARTE, marginTop: 22 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Facturation</h2>
        {etat.factures.length === 0 && <p style={{ color: "#5b7085", fontSize: 13 }}>Aucune facture envoyée pour l&apos;instant.</p>}
        {etat.factures.length > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: "#5b7085" }}>
                <th style={{ padding: 6 }}>Numéro</th>
                <th style={{ padding: 6 }}>Date</th>
                <th style={{ padding: 6 }}>Site</th>
                <th style={{ padding: 6, textAlign: "right" }}>TTC</th>
                <th style={{ padding: 6 }}>Statut</th>
              </tr>
            </thead>
            <tbody>
              {etat.factures.map((f) => (
                <tr key={f.numero} style={{ borderTop: "1px solid #d6e3ec" }}>
                  <td style={{ padding: 6 }}>{f.numero}</td>
                  <td style={{ padding: 6 }}>{f.jour.split("-").reverse().join("/")}</td>
                  <td style={{ padding: 6 }}>{f.site}</td>
                  <td style={{ padding: 6, textAlign: "right" }}>{f.montant_ttc.toFixed(2).replace(".", ",")} €</td>
                  <td style={{ padding: 6 }}>Envoyée, en attente de paiement</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
