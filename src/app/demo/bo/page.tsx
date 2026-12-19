"use client";

// Back-office (PC, démo). Un sélecteur en haut choisit l'agenda affiché ; par défaut, celui de Cédric
// (connecté au téléphone). Agenda à hauteur fixe : 7 h à 20 h, comme Google Agenda. En bas : la gestion
// des factures, la même interface que /gestion. Données fictives.
import { useEffect, useRef, useState, type ReactNode } from "react";
import GestionFactures, { type ActionFacture } from "@/components/GestionFactures";
import { ajouterJours, jourLocal } from "@/lib/agenda";
import type { Brouillon } from "@/lib/facture-edition";
import type { Etat, Intervention } from "@/lib/demo-agent";

const JOURS = 5;
const CEDRIC = "Cédric";
const HEURE_DEBUT = 7;
const HEURE_FIN = 20;
const PAS = 52; // hauteur d'une heure, en pixels : fixe, quel que soit l'agenda
const HAUTEUR_GRILLE = (HEURE_FIN - HEURE_DEBUT) * PAS;
const HAUTEUR_GESTION = 720;
const CARTE = { border: "1px solid #d6e3ec", borderRadius: 14, background: "#fff", padding: 14 };

// Agendas statiques : [index du jour, heure, titre, durée en minutes].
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
const minutesDepuisDebut = (creneau: string) => {
  const [h, m] = creneau.split(":").map(Number);
  return h * 60 + m - HEURE_DEBUT * 60;
};

// Un bloc positionné selon son heure de début et sa durée, comme dans un agenda.
function bloc(key: string, creneau: string, duree: number, titre: string, sous: string, couleur: string, fond: string, nouveau: boolean) {
  const haut = Math.max(0, minutesDepuisDebut(creneau)) * (PAS / 60);
  const hauteur = Math.max(duree, 30) * (PAS / 60) - 3;
  return (
    <div
      key={key}
      title={`${creneau} | ${titre}`}
      style={{
        position: "absolute",
        left: 3,
        right: 3,
        top: haut + 1,
        height: hauteur,
        overflow: "hidden",
        boxSizing: "border-box",
        border: "1px solid #d6e3ec",
        borderLeft: `4px solid ${couleur}`,
        borderRadius: 8,
        padding: "3px 5px",
        fontSize: 11,
        lineHeight: 1.3,
        background: nouveau ? "#fdf3dc" : fond,
        transition: "background 0.6s",
      }}
    >
      {nouveau && <div style={{ fontSize: 10, fontWeight: 700, color: "#b7791f" }}>NOUVEAU</div>}
      <div style={{ fontWeight: 600 }}>
        {creneau} {titre}
      </div>
      {sous && <div style={{ color: "#5b7085" }}>{sous}</div>}
    </div>
  );
}

// Grille horaire fixe : une colonne par jour, une ligne par heure.
function Grille({ jours, contenu }: { jours: string[]; contenu: (index: number, jour: string) => ReactNode }) {
  const heures = Array.from({ length: HEURE_FIN - HEURE_DEBUT }, (_, i) => HEURE_DEBUT + i);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `44px repeat(${JOURS}, minmax(0, 1fr))`, gap: 0 }}>
      <div />
      {jours.map((jour) => (
        <div key={jour} style={{ fontWeight: 600, fontSize: 13, textAlign: "center", padding: "4px 0", borderBottom: "1px solid #d6e3ec" }}>
          {JOUR_COURT(jour)}
        </div>
      ))}
      <div style={{ position: "relative", height: HAUTEUR_GRILLE }}>
        {heures.map((h) => (
          <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS - 7, right: 6, fontSize: 11, color: "#5b7085" }}>
            {String(h).padStart(2, "0")}:00
          </div>
        ))}
      </div>
      {jours.map((jour, index) => (
        <div key={jour} style={{ position: "relative", height: HAUTEUR_GRILLE, borderLeft: "1px solid #e6eef4" }}>
          {heures.map((h) => (
            <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS, left: 0, right: 0, borderTop: "1px solid #eef3f7" }} />
          ))}
          {contenu(index, jour)}
        </div>
      ))}
    </div>
  );
}

export default function BackOffice() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [debut, setDebut] = useState<string | null>(null);
  const [agenda, setAgenda] = useState<string>(CEDRIC);
  const [nouveaux, setNouveaux] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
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

  async function action(id: string, type: ActionFacture, brouillon?: Brouillon) {
    const res = await fetch("/api/demo/facture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: type, brouillon }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error ?? "Action impossible.");
      return;
    }
    setMessage("");
    setEtat(data.etat as Etat);
  }

  if (!etat || debut === null) return null;

  const jours = Array.from({ length: JOURS }, (_, i) => ajouterJours(debut, i));
  const vivants = etat.interventions.filter((i) => i.technicien === CEDRIC);
  const fictif = FICTIFS.find((f) => f.nom === agenda);

  function contenuJour(index: number, jour: string) {
    if (agenda === CEDRIC) {
      return vivants
        .filter((i: Intervention) => i.jour === jour)
        .map((i) => {
          const faites = i.taches.filter((t) => t.fait).length;
          const fait = i.statut === "terminee";
          return bloc(
            i.id,
            i.creneau,
            i.duree_minutes,
            i.titre,
            fait ? "Terminée, facture à valider" : `${faites}/${i.taches.length} tâches`,
            fait ? "#2f855a" : i.urgent ? "#b91c1c" : "#2a7fba",
            fait ? "#e3f4ea" : "#fff",
            nouveaux.has(i.id),
          );
        });
    }
    return (fictif?.blocs ?? [])
      .filter(([idx]) => idx === index)
      .map(([, heure, titre, duree]) => bloc(`${agenda}-${heure}-${titre}`, heure, duree, titre, "", "#2a7fba", "#fff", false));
  }

  return (
    <main style={{ padding: 16, maxWidth: 1280, margin: "0 auto", color: "#13293d" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, margin: "0 8px 0 0" }}>Back-office : agenda et agent</h1>
        <span style={{ color: "#5b7085", fontSize: 13 }}>Mise à jour automatique.</span>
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
            </button>
          );
        })}
      </nav>

      <section style={{ ...CARTE, marginTop: 14 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Agenda de {agenda}</h2>
        <Grille jours={jours} contenu={contenuJour} />
      </section>

      {message && <p role="alert" style={{ color: "crimson", fontSize: 13, margin: "8px 0 0" }}>{message}</p>}

      <div style={{ marginTop: 22 }}>
        <GestionFactures items={etat.boite} hauteurPx={HAUTEUR_GESTION} onAction={action} />
      </div>
    </main>
  );
}
