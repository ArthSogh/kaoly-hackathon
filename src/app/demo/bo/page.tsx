"use client";

// Back-office (PC, démo). Agenda de la semaine (lundi à dimanche) à hauteur fixe, avec le CR de chaque
// intervention à droite. Un sélecteur choisit l'agenda : par défaut celui de Cédric (connecté au téléphone).
// En bas : la gestion des factures, la même interface que /gestion. Données fictives.
import { useEffect, useRef, useState, type ReactNode } from "react";
import GestionFactures, { type ActionFacture } from "@/components/GestionFactures";
import { ajouterJours, jourLocal } from "@/lib/agenda";
import type { Brouillon } from "@/lib/facture-edition";
import type { Etat, Intervention } from "@/lib/demo-agent";

const CEDRIC = "Cédric";
const HEURE_DEBUT = 7;
const HEURE_FIN = 20;
const PAS = 36; // hauteur d'une heure, en pixels : fixe, quel que soit l'agenda (agenda réduit de 30 %)
const HAUTEUR_GRILLE = (HEURE_FIN - HEURE_DEBUT) * PAS;
const HAUTEUR_GESTION = 720;
const CARTE = { border: "1px solid #e5e8ed", borderRadius: 14, background: "#fff", padding: 14 };
const BOUTON_NAV = { padding: "4px 12px", borderRadius: 999, border: "1px solid #e5e8ed", background: "#fff", cursor: "pointer", fontSize: 14 };

// Agendas statiques : [index du jour (0 = lundi), heure, titre, durée en minutes, compte rendu].
const FICTIFS: { nom: string; blocs: [number, string, string, number, string][] }[] = [
  {
    nom: "Enzo",
    blocs: [
      [0, "09:00", "Panne : vitrine réfrigérée", 90, "Vitrine à 9 °C : ventilateur évaporateur bloqué par le givre. Dégivrage et remise en route, température revenue à 3 °C."],
      [0, "14:00", "Contrôle étanchéité", 45, "Contrôle des raccords au détecteur électronique : aucune fuite. Registre des fluides complété."],
      [2, "08:30", "Préventive", 135, "Condenseurs nettoyés, pressions dans les tolérances, joints de porte vérifiés. Un joint à surveiller au prochain passage."],
      [4, "10:00", "Devis", 50, "Relevé du local et des puissances pour le remplacement d'un groupe froid. Devis à transmettre au client."],
    ],
  },
  {
    nom: "Nadia",
    blocs: [
      [0, "08:00", "Dépannage frigo", 70, "Armoire positive en défaut : sonde NTC hors service, remplacée. Régulation vérifiée."],
      [1, "11:00", "Revisite", 50, "Retour après réparation : température stable sur 24 h, client satisfait."],
      [3, "09:30", "Préventive", 135, "Entretien complet du groupe : filtre changé, condenseur soufflé, intensités relevées conformes."],
    ],
  },
  {
    nom: "Lucie",
    blocs: [
      [1, "08:30", "Entretien vitrine", 70, "Nettoyage de l'évaporateur et de l'écoulement des condensats. Éclairage contrôlé, rien à signaler."],
      [2, "13:00", "Détartrage", 70, "Machine à glaçons détartrée et désinfectée. Cycle complet testé, production normale."],
      [4, "09:00", "Contrôle", 45, "Relevé des températures des chambres froides : conformes. Aucune anomalie."],
    ],
  },
  {
    nom: "Théo",
    blocs: [
      [0, "10:00", "Installation", 120, "Pose d'une nouvelle armoire négative : raccordement, mise à niveau et essai à -18 °C validés avec le client."],
      [2, "14:30", "Dépannage", 70, "Compresseur ne démarrant pas : condensateur de démarrage remplacé. Redémarrage correct."],
      [3, "08:00", "Devis", 50, "Visite pour extension d'une chambre froide : cotes prises, devis à préparer."],
    ],
  },
  {
    nom: "Léa",
    blocs: [
      [1, "09:00", "Préventive", 135, "Préventive annuelle : condenseur nettoyé, charge en fluide contrôlée, dégivrage fonctionnel."],
      [1, "15:00", "Dépannage", 70, "Fuite d'eau sous la chambre froide : écoulement bouché, débouché et testé."],
      [4, "11:00", "Revisite", 50, "Pièce posée lors de la revisite, essai concluant. Intervention soldée."],
    ],
  },
  {
    nom: "Hugo",
    blocs: [
      [0, "13:00", "Panne compresseur", 70, "Compresseur en sécurité thermique : relais de protection remplacé, intensité revenue à la normale."],
      [2, "09:00", "Contrôle étanchéité", 45, "Recherche de fuite sur l'installation : aucune fuite détectée, registre mis à jour."],
      [3, "15:00", "Préventive", 135, "Entretien des deux groupes : nettoyage, resserrage électrique, relevés conformes."],
    ],
  },
  {
    nom: "Manon",
    blocs: [
      [1, "10:30", "Devis", 50, "Besoin client relevé pour une vitrine réfrigérée neuve. Devis à envoyer."],
      [3, "09:00", "Dépannage", 70, "Thermostat défaillant remplacé. Consigne réglée à 4 °C et vérifiée."],
      [4, "14:00", "Entretien vitrine", 70, "Vitrine nettoyée, ventilateurs contrôlés, joints en bon état."],
    ],
  },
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
// Lundi de la semaine qui contient ce jour.
const lundiDe = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  const dow = (new Date(a, m - 1, j).getDay() + 6) % 7;
  return ajouterJours(jour, -dow);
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
        left: 2,
        right: 2,
        top: haut + 1,
        height: hauteur,
        overflow: "hidden",
        boxSizing: "border-box",
        border: "1px solid #e5e8ed",
        borderLeft: `3px solid ${couleur}`,
        borderRadius: 6,
        padding: "2px 4px",
        fontSize: 10,
        lineHeight: 1.25,
        background: nouveau ? "#fdf3dc" : fond,
        transition: "background 0.6s",
      }}
    >
      {nouveau && <div style={{ fontSize: 9, fontWeight: 700, color: "#b7791f" }}>NOUVEAU</div>}
      <div style={{ fontWeight: 600 }}>
        {creneau} {titre}
      </div>
      {sous && <div style={{ color: "#6b7280" }}>{sous}</div>}
    </div>
  );
}

// Grille horaire fixe : une colonne par jour (lundi à dimanche), une ligne par heure.
function Grille({ jours, contenu }: { jours: string[]; contenu: (index: number, jour: string) => ReactNode }) {
  const heures = Array.from({ length: HEURE_FIN - HEURE_DEBUT }, (_, i) => HEURE_DEBUT + i);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `40px repeat(7, minmax(0, 1fr))`, gap: 0 }}>
      <div />
      {jours.map((jour) => (
        <div key={jour} style={{ fontWeight: 600, fontSize: 12, textAlign: "center", padding: "4px 0", borderBottom: "1px solid #e5e8ed" }}>
          {JOUR_COURT(jour)}
        </div>
      ))}
      <div style={{ position: "relative", height: HAUTEUR_GRILLE }}>
        {heures.map((h) => (
          <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS - 6, right: 4, fontSize: 10, color: "#6b7280" }}>
            {String(h).padStart(2, "0")}:00
          </div>
        ))}
      </div>
      {jours.map((jour, index) => (
        <div key={jour} style={{ position: "relative", height: HAUTEUR_GRILLE, borderLeft: "1px solid #f0f2f5" }}>
          {heures.map((h) => (
            <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS, left: 0, right: 0, borderTop: "1px solid #f0f2f5" }} />
          ))}
          {contenu(index, jour)}
        </div>
      ))}
    </div>
  );
}

// Un compte rendu affiché à droite de l'agenda.
type CR = { id: string; jour: string; heure: string; titre: string; auteur: string; texte: string };

export default function BackOffice() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [aujourdhui, setAujourdhui] = useState<string | null>(null);
  const [semaine, setSemaine] = useState<string | null>(null); // un jour de la semaine affichée
  const [agenda, setAgenda] = useState<string>(CEDRIC);
  const [nouveaux, setNouveaux] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const connus = useRef<Set<string> | null>(null);

  useEffect(() => {
    const aujourdhuiLocal = jourLocal(new Date());
    setAujourdhui(aujourdhuiLocal);
    setSemaine(aujourdhuiLocal);
    let actif = true;
    const charger = async () => {
      const res = await fetch("/api/demo/etat", { cache: "no-store" });
      if (!res.ok) return;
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

  // Réinitialise la démo : efface les données saisies (serveur et navigateur), ne garde que les données fictives.
  async function reinitialiser() {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("brevane"))
      .forEach((k) => localStorage.removeItem(k));
    const res = await fetch("/api/demo/evenement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reset: true }) });
    const data = await res.json();
    connus.current = null;
    setEtat(data.etat as Etat);
    setMessage("Démo réinitialisée : seules les données fictives sont conservées.");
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

  if (!etat || aujourdhui === null || semaine === null) return null;

  const debut = lundiDe(semaine);
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(debut, i));
  const fin = jours[6];
  const fictif = FICTIFS.find((f) => f.nom === agenda);

  const suivies = etat.interventions.filter((i) => i.technicien === agenda);

  function contenuJour(index: number, jour: string) {
    // Rendez-vous suivis par l'agent (tâches, clôture) : affichés dans l'agenda de leur technicien.
    const reels = suivies
      .filter((i: Intervention) => i.jour === jour)
      .map((i) => {
          const faites = i.taches.filter((t) => t.fait).length;
          const fait = i.statut === "terminee";
          return bloc(
            i.id,
            i.creneau,
            i.duree_minutes,
            i.titre,
            fait ? "Terminée, à valider" : `${faites}/${i.taches.length} tâches`,
            fait ? "#2f855a" : i.urgent ? "#e40014" : "#146aff",
            fait ? "#e3f4ea" : "#fff",
          nouveaux.has(i.id),
        );
      });
    const fixes = (fictif?.blocs ?? [])
      .filter(([idx]) => idx === index)
      .map(([, heure, titre, duree]) => bloc(`${agenda}-${heure}-${titre}`, heure, duree, titre, "", "#146aff", "#fff", false));
    return [...fixes, ...reels];
  }

  // Comptes rendus de la semaine affichée, pour les rendez-vous de l'agenda choisi.
  const crs: CR[] = [
    ...(fictif?.blocs ?? []).map(([idx, heure, titre, , texte]) => ({ id: `${agenda}-${idx}-${heure}`, jour: jours[idx], heure, titre, auteur: agenda, texte })),
    ...suivies.flatMap((i) => i.compte_rendu.map((texte, k) => ({ id: `${i.id}-${k}`, jour: i.jour, heure: i.creneau, titre: i.titre, auteur: i.technicien, texte }))),
  ]
    .filter((c) => c.jour >= debut && c.jour <= fin)
    .sort((a, b) => (a.jour + a.heure < b.jour + b.heure ? -1 : 1));

  return (
    <main style={{ padding: 16, maxWidth: 1500, margin: "0 auto", color: "#1e2939" }}>
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, margin: "0 8px 0 0" }}>Back-office : agenda et agent</h1>
        <button type="button" onClick={reinitialiser} style={{ marginLeft: "auto", padding: "6px 12px", borderRadius: 999, border: "1px solid #e5e8ed", background: "#fff", cursor: "pointer" }}>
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
              style={{ padding: "6px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${actif ? "#146aff" : "#e5e8ed"}`, background: actif ? "#146aff" : "#fff", color: actif ? "#fff" : "#1e2939", fontWeight: actif ? 600 : 400 }}
            >
              {n}
            </button>
          );
        })}
      </nav>

      <div style={{ display: "flex", gap: 14, marginTop: 14, alignItems: "stretch" }}>
        <section style={{ ...CARTE, flex: "1 1 0", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <h2 style={{ fontSize: 16, margin: 0, marginRight: "auto" }}>
              Agenda de {agenda} : semaine du {JOUR_COURT(debut)} au {JOUR_COURT(fin)}
            </h2>
            <button type="button" aria-label="Semaine précédente" onClick={() => setSemaine(ajouterJours(debut, -7))} style={BOUTON_NAV}>
              ←
            </button>
            <button type="button" aria-label="Semaine en cours" title="Semaine en cours" onClick={() => setSemaine(aujourdhui)} style={BOUTON_NAV}>
              📅
            </button>
            <button type="button" aria-label="Semaine suivante" onClick={() => setSemaine(ajouterJours(debut, 7))} style={BOUTON_NAV}>
              →
            </button>
          </div>
          <Grille jours={jours} contenu={contenuJour} />
        </section>

        <section style={{ ...CARTE, flex: "0 0 300px", height: HAUTEUR_GRILLE + 60, overflowY: "auto" }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>Comptes rendus</h2>
          {crs.length === 0 && <p style={{ color: "#6b7280", fontSize: 13 }}>Aucun compte rendu cette semaine.</p>}
          {crs.map((c) => (
            <div key={c.id + c.texte} style={{ borderTop: "1px solid #f0f2f5", padding: "8px 0", fontSize: 12 }}>
              <div style={{ fontWeight: 600 }}>
                {JOUR_COURT(c.jour)} {c.heure} | {c.titre}
              </div>
              <div style={{ color: "#6b7280", fontSize: 11 }}>{c.auteur}</div>
              <div style={{ marginTop: 3, lineHeight: 1.4 }}>{c.texte}</div>
            </div>
          ))}
        </section>
      </div>

      {message && <p role="alert" style={{ color: "#2f855a", fontSize: 13, margin: "8px 0 0" }}>{message}</p>}

      <div style={{ marginTop: 22 }}>
        <GestionFactures items={etat.boite} hauteurPx={HAUTEUR_GESTION} onAction={action} annulable={etat.annulable !== null} />
      </div>
    </main>
  );
}
