"use client";

// Back-office (PC, démo). Un sélecteur en haut choisit l'agenda affiché. Par défaut : Cédric,
// le seul agenda vivant (connecté au téléphone). Les autres sont fictifs et statiques.
// En bas : la liste des factures, dans la mise en page de la gestion. Données fictives.
import { useEffect, useRef, useState } from "react";
import { ajouterJours, jourLocal } from "@/lib/agenda";
import type { Etat, Facture, Intervention } from "@/lib/demo-agent";

const JOURS = 5;
const CARTE = { border: "1px solid #d6e3ec", borderRadius: 14, background: "#fff", padding: 14 };
const CEDRIC = "Cédric";

// Agendas fictifs et statiques : [index du jour, heure, titre, durée en minutes].
const FICTIFS: { nom: string; blocs: [number, string, string, number][] }[] = [
  { nom: "Enzo", blocs: [[0, "09:00", "Panne : machine à glaçons", 90], [0, "14:00", "Contrôle étanchéité", 45], [2, "08:30", "Préventive", 135], [4, "10:00", "Devis", 50]] },
  { nom: "Nadia", blocs: [[0, "08:00", "Dépannage frigo", 70], [1, "11:00", "Revisite", 50], [3, "09:30", "Préventive", 135]] },
  { nom: "Lucie", blocs: [[1, "08:30", "Entretien vitrine", 70], [2, "13:00", "Détartrage", 70], [4, "09:00", "Contrôle", 45]] },
  { nom: "Théo", blocs: [[0, "10:00", "Installation", 120], [2, "14:30", "Dépannage", 70], [3, "08:00", "Devis", 50]] },
  { nom: "Léa", blocs: [[1, "09:00", "Préventive", 135], [1, "15:00", "Dépannage", 70], [4, "11:00", "Revisite", 50]] },
  { nom: "Hugo", blocs: [[0, "13:00", "Panne compresseur", 70], [2, "09:00", "Contrôle étanchéité", 45], [3, "15:00", "Préventive", 135]] },
  { nom: "Manon", blocs: [[1, "10:30", "Devis", 50], [3, "09:00", "Dépannage", 70], [4, "14:00", "Entretien vitrine", 70]] },
];
const NOMS = [CEDRIC, ...FICTIFS.map((f) => f.nom)];

const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "numeric" });
};

function carte(titre: string, heure: string, taches: { id: string; texte: string; fait: boolean }[], etiquette: string, couleur: string, fond: string, nouveau: boolean) {
  return (
    <div
      key={`${heure}-${titre}`}
      style={{ border: "1px solid #d6e3ec", borderLeft: `4px solid ${couleur}`, borderRadius: 10, padding: 8, marginBottom: 8, background: nouveau ? "#fdf3dc" : fond, transition: "background 0.6s" }}
    >
      {nouveau && <div style={{ fontSize: 11, fontWeight: 700, color: "#b7791f" }}>NOUVEAU</div>}
      <div style={{ fontWeight: 600, fontSize: 14 }}>
        {heure} | {titre}
      </div>
      {taches.length > 0 && (
        <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
          {taches.map((t) => (
            <li key={t.id} style={{ textDecoration: t.fait ? "line-through" : "none", color: t.fait ? "#5b7085" : "#13293d" }}>
              {t.fait ? "☑" : "☐"} {t.texte}
            </li>
          ))}
        </ul>
      )}
      <div style={{ fontSize: 12, color: "#5b7085", marginTop: 4 }}>{etiquette}</div>
    </div>
  );
}

export default function BackOffice() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [debut, setDebut] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<string>(CEDRIC);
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
  const vivants = etat.interventions.filter((i) => i.technicien === CEDRIC);
  const fictif = FICTIFS.find((f) => f.nom === agenda);

  function contenuJour(index: number, jour: string) {
    if (agenda === CEDRIC) {
      return vivants
        .filter((i) => i.jour === jour)
        .map((i) =>
          carte(i.titre, i.creneau, i.taches, i.statut === "terminee" ? "Terminée, facture envoyée" : i.urgent ? "Urgent" : "À faire", i.statut === "terminee" ? "#2f855a" : i.urgent ? "#b91c1c" : "#2a7fba", i.statut === "terminee" ? "#e3f4ea" : "#fff", nouveaux.has(i.id)),
        );
    }
    return (fictif?.blocs ?? [])
      .filter(([idx]) => idx === index)
      .map(([, heure, titre, duree]) => carte(titre, heure, [], `${duree} min (fictif)`, "#2a7fba", "#fff", false));
  }

  return (
    <main style={{ padding: 16, maxWidth: 1280, margin: "0 auto", color: "#13293d" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, margin: "0 8px 0 0" }}>Back-office : agenda et agent</h1>
        <span style={{ color: "#5b7085", fontSize: 13 }}>Données fictives. Mise à jour automatique.</span>
        <button type="button" onClick={reinitialiser} style={{ marginLeft: "auto", padding: "6px 12px", borderRadius: 999, border: "1px solid #d6e3ec", background: "#fff", cursor: "pointer" }}>
          Réinitialiser la démo
        </button>
      </header>

      <nav style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }} aria-label="Agendas des techniciens">
        {NOMS.map((n) => {
          const actif = n === agenda;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={actif}
              onClick={() => setAgenda(n)}
              style={{ padding: "6px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${actif ? "#2a7fba" : "#d6e3ec"}`, background: actif ? "#2a7fba" : "#fff", color: actif ? "#fff" : "#13293d", fontWeight: actif ? 600 : 400 }}
            >
              {n}
              {n === CEDRIC ? " (live)" : " (fictif)"}
            </button>
          );
        })}
      </nav>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(260px, 1fr)", gap: 14, marginTop: 14 }}>
        <section style={CARTE}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Agenda de {agenda}</h2>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${JOURS}, minmax(0, 1fr))`, gap: 8 }}>
            {jours.map((jour, index) => (
              <div key={jour}>
                <div style={{ fontWeight: 600, fontSize: 13, textAlign: "center", paddingBottom: 6, borderBottom: "1px solid #d6e3ec", marginBottom: 8 }}>{JOUR_COURT(jour)}</div>
                {contenuJour(index, jour)}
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

      <section style={{ marginTop: 22 }}>
        <h2 style={{ fontSize: 16, marginBottom: 8 }}>Gestion des factures</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 12, marginTop: 12 }}>
            <colgroup>
              {["10%", "22%", "15%", "14%", "11%", "8%", "20%"].map((w, k) => (
                <col key={k} style={{ width: w }} />
              ))}
            </colgroup>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #d6e3ec" }}>
                <th style={{ padding: 5 }}>Reçu le</th>
                <th style={{ padding: 5 }}>Site</th>
                <th style={{ padding: 5 }}>Statut</th>
                <th style={{ padding: 5 }}>Facture</th>
                <th style={{ padding: 5 }}>TTC</th>
                <th style={{ padding: 5 }}>Sûreté</th>
                <th style={{ padding: 5 }} />
              </tr>
            </thead>
            <tbody>
              {etat.factures.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: 8, color: "#5b7085" }}>
                    Aucune facture pour l&apos;instant. Une facture apparaît quand Cédric clôt une intervention.
                  </td>
                </tr>
              )}
              {[...etat.factures].reverse().map((f: Facture) => (
                <tr key={f.numero} style={{ borderBottom: "1px solid #eee", verticalAlign: "top" }}>
                  <td style={{ padding: 5 }}>{f.jour.split("-").reverse().join("/")}</td>
                  <td style={{ padding: 5 }}>{f.site}</td>
                  <td style={{ padding: 5 }}>
                    Envoyée
                    <div style={{ fontSize: 11, color: "#555" }}>{f.jour.split("-").reverse().join("/")}</div>
                  </td>
                  <td style={{ padding: 5 }}>{f.numero}</td>
                  <td style={{ padding: 5 }}>{f.montant_ttc.toFixed(2).replace(".", ",")} €</td>
                  <td style={{ padding: 5, color: "#5b7085" }}>-</td>
                  <td style={{ padding: 5 }}>
                    <button type="button" disabled title="Non branché dans la démo" style={{ padding: "4px 6px", background: "#b45309", color: "#fff", border: "none", borderRadius: 6, fontSize: 11, opacity: 0.5 }}>
                      Relancer
                    </button>
                    <button type="button" disabled title="Non branché dans la démo" style={{ padding: "4px 6px", marginLeft: 4, background: "#1d4ed8", color: "#fff", border: "none", borderRadius: 6, fontSize: 11, opacity: 0.5 }}>
                      Paiement reçu
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
