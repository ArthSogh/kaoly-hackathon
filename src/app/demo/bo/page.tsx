"use client";

// Back-office (PC, démo). Agenda de la semaine (lundi à dimanche) à hauteur fixe, avec le CR de chaque
// intervention à droite. Un sélecteur choisit l'agenda : par défaut celui de Cédric (connecté au téléphone).
// En bas : la gestion des factures, la même interface que /gestion. Données fictives.
import { useEffect, useRef, useState, type ReactNode } from "react";
import GestionFactures, { brouillonDe, type ActionFacture } from "@/components/GestionFactures";
import { compteRendu } from "@/demo-data/comptes-rendus";
import { AGENDA_CEDRIC } from "@/demo-data/agenda-cedric";
import { ajouterJours, jourLocal } from "@/lib/agenda";
import { envolerFacture, envolerFiche } from "@/lib/vol";
import { totaux, type Brouillon } from "@/lib/facture-edition";
import type { Etat, Intervention } from "@/lib/demo-agent";

const CEDRIC = "Cédric";
const HEURE_DEBUT = 8;
const HEURE_FIN = 18;
const PAS = 36; // hauteur d'une heure, en pixels : fixe, quel que soit l'agenda (agenda réduit de 30 %)
const HAUTEUR_GRILLE = (HEURE_FIN - HEURE_DEBUT) * PAS;
const HAUTEUR_GESTION = 720;
const CARTE = { border: "1px solid #e5e8ed", borderRadius: 16, background: "#fff", padding: 16, boxShadow: "0 20px 40px -30px rgba(22,58,131,0.45)" };
const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const BOUTON_NAV = { padding: "4px 12px", borderRadius: 999, border: "1px solid #e5e8ed", background: "#fff", cursor: "pointer", fontSize: 14 };

// Agendas statiques : [index du jour (0 = lundi), heure, titre, durée en minutes].
const FICTIFS: { nom: string; blocs: [number, string, string, number][] }[] = [
  {
    nom: "Cédric",
    blocs: AGENDA_CEDRIC,
  },
  {
    nom: "Enzo",
    blocs: [
      [0, "09:00", "Panne : vitrine réfrigérée", 90],
      [0, "14:00", "Contrôle étanchéité", 45],
      [1, "10:00", "Dépannage : traiteur", 90],
      [2, "08:30", "Préventive", 135],
      [3, "13:30", "Revisite : traiteur", 70],
      [4, "10:00", "Devis", 50],
      [5, "12:00", "Astreinte : chambre froide", 360],
    ],
  },
  {
    nom: "Nadia",
    blocs: [
      [0, "08:00", "Dépannage frigo", 70],
      [0, "14:00", "Préventive : primeur", 90],
      [1, "11:00", "Revisite", 50],
      [2, "09:00", "Panne groupe froid", 90],
      [3, "09:30", "Préventive", 135],
      [4, "13:30", "Contrôle annuel", 45],
    ],
  },
  {
    nom: "Lucie",
    blocs: [
      [0, "10:00", "Dépannage glacière", 70],
      [1, "08:30", "Entretien vitrine", 70],
      [2, "13:00", "Détartrage", 70],
      [3, "14:00", "Préventive : cantine", 135],
      [4, "09:00", "Contrôle", 45],
      [4, "14:00", "Revisite : meuble à glaces", 50],
    ],
  },
  {
    nom: "Théo",
    blocs: [
      [0, "10:00", "Installation", 120],
      [1, "13:30", "Mise en service", 120],
      [2, "09:00", "Préventive : fleuriste", 70],
      [2, "14:30", "Dépannage", 70],
      [3, "08:00", "Devis", 50],
      [4, "10:30", "Revisite : compresseur", 90],
    ],
  },
  {
    nom: "Léa",
    blocs: [
      [0, "09:00", "Dépannage lave-vaisselle", 90],
      [1, "09:00", "Préventive", 135],
      [1, "15:00", "Dépannage", 70],
      [2, "14:00", "Contrôle étanchéité", 45],
      [3, "10:00", "Préventive : hôtel", 135],
      [4, "11:00", "Revisite", 50],
    ],
  },
  {
    nom: "Hugo",
    blocs: [
      [0, "13:00", "Panne compresseur", 70],
      [1, "08:30", "Dépannage cave à vin", 90],
      [2, "09:00", "Contrôle étanchéité", 45],
      [3, "09:00", "Revisite : cave à vin", 135],
      [3, "15:00", "Préventive", 135],
      [4, "14:30", "Devis remplacement", 50],
    ],
  },
  {
    nom: "Manon",
    blocs: [
      [0, "13:30", "Dépannage armoire", 70],
      [1, "10:30", "Devis", 50],
      [2, "10:00", "Revisite : armoire bruyante", 90],
      [3, "09:00", "Dépannage", 70],
      [4, "08:30", "Contrôle après panne", 45],
      [4, "14:00", "Entretien vitrine", 70],
    ],
  },
];
// Interventions fictives qui n'ont pas abouti, et réinterventions qui les suivent.
const ECHECS = new Set([
  "Cédric|2|10:00",
  "Enzo|1|10:00",
  "Nadia|2|09:00",
  "Lucie|0|10:00",
  "Théo|2|14:30",
  "Léa|0|09:00",
  "Hugo|1|08:30",
  "Manon|0|13:30",
  "urgence-enzo",
]);

type Statut = "passe" | "en_cours" | "futur" | "echec" | "relance";
const STATUTS: Record<Statut, { nom: string; trait: string; fond: string }> = {
  passe: { nom: "Terminée", trait: "#6b7280", fond: "#e5e7eb" },
  en_cours: { nom: "En cours", trait: "#15803d", fond: "#bbf7d0" },
  futur: { nom: "À venir", trait: "#146aff", fond: "#dbeafe" },
  echec: { nom: "Échec", trait: "#dc2626", fond: "#fecaca" },
  relance: { nom: "Réintervention", trait: "#7c3aed", fond: "#e9d5ff" },
};

// Statut d'un rendez-vous, d'après l'heure de l'ordinateur. Un échec ne se voit qu'une fois l'intervention passée.
function statutDe(jour: string, creneau: string, duree: number, echec: boolean, relance: boolean, close = false): Statut {
  const maintenant = new Date();
  const aujourdhui = jourLocal(maintenant);
  const minutes = maintenant.getHours() * 60 + maintenant.getMinutes() - HEURE_DEBUT * 60;
  const debut = minutesDepuisDebut(creneau);
  const finie = close || jour < aujourdhui || (jour === aujourdhui && minutes >= debut + duree);
  if (finie && echec) return "echec";
  if (!close && jour === aujourdhui && minutes >= debut && minutes < debut + duree) return "en_cours";
  if (relance) return "relance";
  return finie ? "passe" : "futur";
}

// Agendas réels : visites planifiées de techniciens Brévane (Paris et Lyon), lues dans le graphe de l'entreprise.
type AgendaReel = { nom: string; matricule: string; site: string | null; blocs: [number, string, string, number][]; notes: Record<string, string>; attente: string[] };
const SEMAINE_REELLE = "2026-12-01";

const JOUR_COURT = (jour: string) => {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(a, m - 1, j).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "numeric" });
};
const duree = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`);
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
type Selection = { choisi: boolean; survoler: (dessus: boolean) => void; cliquer: () => void };

function bloc(key: string, creneau: string, duree: number, titre: string, sous: string, statut: Statut, nouveau: boolean, sel: Selection, moitie?: "gauche" | "droite") {
  const { nom, trait, fond } = STATUTS[statut];
  const haut = Math.max(0, minutesDepuisDebut(creneau)) * (PAS / 60);
  const hauteur = Math.max(duree, 30) * (PAS / 60) - 3;
  return (
    <div
      key={key}
      className="rdv"
      data-cle={key}
      title={`${creneau} | ${titre}`}
      role="button"
      tabIndex={0}
      aria-pressed={sel.choisi}
      onMouseEnter={() => sel.survoler(true)}
      onMouseLeave={() => sel.survoler(false)}
      onFocus={() => sel.survoler(true)}
      onBlur={() => sel.survoler(false)}
      onClick={sel.cliquer}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") sel.cliquer();
      }}
      style={{
        position: "absolute",
        // Deux rendez-vous aux mêmes heures : chacun prend la moitié de la colonne.
        left: moitie === "droite" ? "50%" : 2,
        right: moitie === "gauche" ? "50%" : 2,
        top: haut + 1,
        height: hauteur,
        overflow: "hidden",
        boxSizing: "border-box",
        border: "1px solid #e5e8ed",
        borderLeft: `4px solid ${trait}`,
        borderRadius: 6,
        padding: "2px 4px",
        fontSize: 10,
        lineHeight: 1.25,
        background: nouveau ? "#fef08a" : fond,
        cursor: "pointer",
        outline: sel.choisi ? "2px solid #146aff" : "none",
      }}
    >
      {nouveau && <div style={{ fontSize: 9, fontWeight: 700, color: "#8a5a14" }}>NOUVEAU</div>}
      {statut !== "passe" && statut !== "futur" && <div style={{ fontSize: 9, fontWeight: 700, color: trait, textTransform: "uppercase" }}>{nom}</div>}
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
  const maintenant = new Date();
  const aujourdhui = jourLocal(maintenant);
  // Position du trait « maintenant » dans la grille, en pixels.
  const trait = ((maintenant.getHours() - HEURE_DEBUT) * 60 + maintenant.getMinutes()) * (PAS / 60);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `40px repeat(7, minmax(0, 1fr))`, gap: 0 }}>
      <div />
      {jours.map((jour) => (
        <div key={jour} data-entete={jour} style={{ fontWeight: 600, fontSize: 12, textAlign: "center", padding: "4px 0", borderBottom: "1px solid #e5e8ed", color: jour === aujourdhui ? "#146aff" : undefined, background: jour === aujourdhui ? "#eef4ff" : undefined }}>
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
        <div key={jour} style={{ position: "relative", height: HAUTEUR_GRILLE, borderLeft: "1px solid #f0f2f5", background: jour === aujourdhui ? "#f3f7ff" : undefined }}>
          {heures.map((h) => (
            <div key={h} style={{ position: "absolute", top: (h - HEURE_DEBUT) * PAS, left: 0, right: 0, borderTop: "1px solid #f0f2f5" }} />
          ))}
          {contenu(index, jour)}
          {jour === aujourdhui && trait >= 0 && trait <= HAUTEUR_GRILLE && (
            <div aria-hidden="true" className="maintenant" style={{ top: trait }} />
          )}
        </div>
      ))}
    </div>
  );
}

// Un compte rendu affiché à droite de l'agenda.
type CR = { id: string; cle: string; attendu?: boolean; jour: string; heure: string; titre: string; auteur: string; texte: string };

export default function BackOffice() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [aujourdhui, setAujourdhui] = useState<string | null>(null);
  const [semaine, setSemaine] = useState<string | null>(null); // un jour de la semaine affichée
  const [agenda, setAgenda] = useState<string>(CEDRIC);
  const [nouveaux, setNouveaux] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [survole, setSurvole] = useState<string | null>(null); // intervention sous la souris
  const [clique, setClique] = useState<string | null>(null); // dernière intervention cliquée
  const [reelsKg, setReelsKg] = useState<AgendaReel[]>([]);
  useEffect(() => {
    fetch("/api/kg/agenda")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setReelsKg((d?.agendas as AgendaReel[]) ?? []))
      .catch(() => {});
  }, []);
  const connus = useRef<Set<string> | null>(null);
  const [factureEnAvant, setFactureEnAvant] = useState<string | null>(null); // facture que l'agent vient de préparer
  const facturesConnues = useRef<Set<string> | null>(null);

  // À chaque compte rendu reçu, une fiche glisse vers l'agenda ; la nouvelle intervention suit la sienne.
  const vu = useRef<number | null>(null);
  const file = useRef<Promise<void>>(Promise.resolve());
  const panneau = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!etat) return;
    // Factures apparues depuis le dernier état : elles auront leur propre animation, après celle du compte rendu.
    let nouvellesFactures = facturesConnues.current ? etat.boite.filter((b) => !facturesConnues.current!.has(b.id)) : [];
    facturesConnues.current = new Set(etat.boite.map((b) => b.id));
    const n = etat.recu?.n ?? 0;
    const premier = vu.current === null;
    if (n === vu.current) return;
    vu.current = n;
    const recu = etat.recu;
    // Arrivée depuis le téléphone (?recu=1) : le compte rendu est déjà appliqué, on rejoue quand même son arrivée.
    const depuisTelephone = premier && new URLSearchParams(window.location.search).has("recu");
    if ((premier && !depuisTelephone) || !recu) return;
    if (depuisTelephone) {
      window.history.replaceState(null, "", window.location.pathname); // pas de nouvelle animation si on recharge la page
      nouvellesFactures = etat.boite.filter((b) => b.id === recu.clos && !b.envoi);
    }
    // Attend que l'agenda demandé soit affiché, puis retrouve l'élément visé.
    const viser = async (jour: string, selecteur: string) => {
      setAgenda(CEDRIC);
      setSemaine(jour);
      window.scrollTo({ top: 0, behavior: "smooth" });
      await new Promise((fini) => setTimeout(fini, 450));
      return document.querySelector<HTMLElement>(selecteur);
    };
    file.current = file.current
      .then(async () => {
        const clos = etat.interventions.find((i) => i.id === recu.clos);
        const nouvelle = etat.interventions.find((i) => i.id === recu.nouvelle);
        const jourCR = clos?.jour ?? jourLocal(new Date());
        const cible = await viser(jourCR, clos ? `[data-cle="${clos.id}"]` : `[data-entete="${jourCR}"]`);
        if (cible && panneau.current) {
          await envolerFiche({ depart: panneau.current, cible, surtitre: "Compte rendu reçu", titre: clos?.titre ?? "Compte rendu de Cédric", lignes: recu.lignes, couleur: "#15803d" });
          if (clos) setClique(clos.id);
        }
        if (!nouvelle) return;
        const place = await viser(nouvelle.jour, `[data-cle="${nouvelle.id}"]`);
        if (place && panneau.current) {
          await envolerFiche({
            depart: panneau.current,
            cible: place,
            surtitre: "Nouvelle intervention",
            titre: `${JOUR_COURT(nouvelle.jour)} ${nouvelle.creneau} | ${nouvelle.titre}`,
            lignes: nouvelle.attendu ?? [],
            couleur: "#7c3aed",
            masquerCible: true,
          });
          setClique(nouvelle.id);
        }
      })
      .then(async () => {
        const facture = nouvellesFactures[0];
        const zone = document.querySelector<HTMLElement>("[data-factures]");
        if (!facture || !zone || !panneau.current) return;
        const b = brouillonDe(facture);
        await envolerFacture({
          depart: panneau.current,
          zone,
          ligne: () => document.querySelector<HTMLElement>(`[data-facture="${facture.id}"]`),
          apercu: () => document.querySelector<HTMLElement>("[data-apercu]"),
          titre: facture.client.raison_sociale,
          lignes: b ? [`Facture ${b.numero}`, ...b.lignes.slice(0, 3).map((l) => l.libelle), `Total TTC : ${EUR(totaux(b).ttc)}`] : ["Compte rendu reçu, facture à compléter"],
          montrer: () => setFactureEnAvant(facture.id),
        });
      })
      .catch(() => {});
  }, [etat]);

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
    setMessage("Démo réinitialisée.");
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
  // Cédric porte le scénario du téléphone ; les autres agendas viennent des données Brévane.
  const reel = reelsKg.find((f) => f.nom === agenda);
  const fictif = reel ? (debut === lundiDe(SEMAINE_REELLE) ? reel : undefined) : FICTIFS.find((f) => f.nom === agenda);
  const NOMS = reelsKg.length > 0 ? [CEDRIC, ...reelsKg.map((f) => f.nom)] : FICTIFS.map((f) => f.nom);

  const suivies = etat.interventions.filter((i) => i.technicien === agenda);
  const selection = (cle: string): Selection => ({
    choisi: clique === cle,
    survoler: (dessus) => setSurvole(dessus ? cle : null),
    cliquer: () => setClique(cle),
  });

  const remplace = (jour: string, heure: string) => suivies.some((i) => i.id === `agenda-${jour}-${heure}`);

  function contenuJour(index: number, jour: string) {
    const chevauche = (a: string, da: number, b: string, db: number) => minutesDepuisDebut(a) < minutesDepuisDebut(b) + db && minutesDepuisDebut(b) < minutesDepuisDebut(a) + da;
    const duJour = suivies.filter((i: Intervention) => i.jour === jour);
    // Un créneau prévu qui a reçu son compte rendu est remplacé par l'intervention suivie.
    const fixesDuJour = (fictif?.blocs ?? []).filter(([idx, h]) => idx === index && !remplace(jour, h));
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
            i.retard_minutes ? `Retard : ${duree(i.retard_minutes)}` : fait ? "Compte rendu reçu" : `${faites}/${i.taches.length} tâches`,
          statutDe(i.jour, i.creneau, i.duree_minutes, i.echec === true || ECHECS.has(i.id), i.id.startsWith("revisite-"), fait),
          nouveaux.has(i.id),
          selection(i.id),
          fixesDuJour.some(([, h, , d]) => chevauche(i.creneau, i.duree_minutes, h, d)) ? "droite" : undefined,
        );
      });
    const fixes = fixesDuJour
      .map(([, heure, titre, duree]) => bloc(`${agenda}-${heure}-${titre}`, heure, duree, titre, "", statutDe(jour, heure, duree, !reel && ECHECS.has(`${agenda}|${index}|${heure}`), titre.startsWith("Revisite")), false, selection(`${agenda}-${index}-${heure}`), duJour.some((i) => chevauche(i.creneau, i.duree_minutes, heure, duree)) ? "gauche" : undefined));
    return [...fixes, ...reels];
  }

  // Comptes rendus de la semaine affichée, pour les rendez-vous de l'agenda choisi.
  const crs: CR[] = [
    ...(fictif?.blocs ?? []).filter(([idx, heure]) => !remplace(jours[idx], heure)).map(([idx, heure, titre]) => ({ id: `${agenda}-${idx}-${heure}`, cle: `${agenda}-${idx}-${heure}`, jour: jours[idx], heure, titre, auteur: agenda, texte: reel ? (reel.notes[`${idx}|${heure}`] ?? "") : compteRendu(`${agenda}|${idx}|${heure}`) })),
    ...suivies.flatMap((i) => i.compte_rendu.map((texte, k) => ({ id: `${i.id}-${k}`, cle: i.id, jour: i.jour, heure: i.creneau, titre: i.titre, auteur: i.technicien, texte }))),
    // Intervention à venir : pas encore de compte rendu, mais ce qu'on en attend.
    ...suivies
      .filter((i) => i.attendu && i.compte_rendu.length === 0)
      .map((i) => ({ id: `${i.id}-attendu`, cle: i.id, attendu: true, jour: i.jour, heure: i.creneau, titre: i.titre, auteur: i.technicien, texte: (i.attendu ?? []).join("\n") })),
  ]
    .filter((c) => c.jour >= debut && c.jour <= fin)
    .sort((a, b) => (a.jour + a.heure < b.jour + b.heure ? -1 : 1));
  // Le survol l'emporte ; sinon la dernière intervention cliquée.
  const affiches = crs.filter((c) => c.cle === (survole ?? clique));

  return (
    <main style={{ padding: 16, maxWidth: 1500, margin: "0 auto", color: "#1e2939" }}>
      <header className="demo-tete">
        <div>
          <p className="surtitre">Démo en direct · back-office</p>
          <h1>
            Le terrain parle. <span>Le bureau suit.</span>
          </h1>
        </div>
        <div className="droite">
          <span className="puce-live">Relié au téléphone</span>
          <a href="/demo/telephone" target="_blank" rel="noreferrer" className="bouton-clair">
            Ouvrir le téléphone
          </a>
          <button type="button" onClick={reinitialiser} className="bouton-clair">
            Réinitialiser
          </button>
        </div>
      </header>

      <div className="kpis" aria-label="Activité de la démo">
        {(
          [
            [etat.interventions.filter((i) => i.compte_rendu.length > 0).length, "comptes rendus reçus"],
            [etat.interventions.filter((i) => i.id.startsWith("revisite-") && i.statut !== "terminee").length, "revisites planifiées par l'agent"],
            [etat.boite.filter((b) => !b.envoi).length, "factures prêtes à valider"],
            [etat.boite.filter((b) => b.envoi && b.cycle?.etat !== "payee").length, "factures en attente de paiement"],
          ] as [number, string][]
        ).map(([valeur, nom]) => (
          // La clé change avec la valeur : le chiffre rejoue son animation quand il bouge.
          <div key={`${nom}-${valeur}`} className="kpi bouge">
            <strong>{valeur}</strong>
            <span>{nom}</span>
          </div>
        ))}
      </div>

      <nav style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 18 }} aria-label="Agendas des techniciens">
        {NOMS.map((n) => {
          const actif = n === agenda;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={actif}
              onClick={() => {
                setAgenda(n);
                // Un agenda réel s'ouvre sur sa semaine dans les données (1er au 5 décembre 2026).
                setSemaine(reelsKg.some((f) => f.nom === n) ? SEMAINE_REELLE : aujourdhui);
              }}
              style={{ padding: "6px 12px", borderRadius: 999, cursor: "pointer", border: `1px solid ${actif ? "#146aff" : "#e5e8ed"}`, background: actif ? "#146aff" : "#fff", color: actif ? "#fff" : "#1e2939", fontWeight: actif ? 600 : 400 }}
            >
              {n}
              {reelsKg.find((f) => f.nom === n)?.site ? ` (${reelsKg.find((f) => f.nom === n)?.site})` : ""}
            </button>
          );
        })}
      </nav>

      <div style={{ display: "flex", gap: 14, marginTop: 14, alignItems: "stretch", position: "relative" }}>
        <section style={{ ...CARTE, flex: "1 1 0", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <h2 style={{ fontSize: 16, margin: 0, marginRight: "auto" }}>
              Agenda de {agenda} : semaine du {JOUR_COURT(debut)} au {JOUR_COURT(fin)}
            </h2>
            {reel && (
              <a href={`/kg?id=${reel.matricule}`} style={{ fontSize: 12, color: "#146aff" }}>
                Données Brévane ({reel.matricule}) : voir dans le graphe
              </a>
            )}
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
          {/* La clé relance la transition à chaque changement de semaine ou de technicien. */}
          <div key={`${agenda}-${debut}`} className="glisse">
            <Grille jours={jours} contenu={contenuJour} />
          </div>
          <ul aria-label="Légende" style={{ display: "flex", flexWrap: "wrap", gap: 16, listStyle: "none", margin: "12px 0 0", padding: 0, fontSize: 12 }}>
            {Object.values(STATUTS).map((st) => (
              <li key={st.nom} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 16, height: 12, borderRadius: 3, background: st.fond, borderLeft: `4px solid ${st.trait}` }} />
                {st.nom}
              </li>
            ))}
          </ul>
        </section>

        {/* Replié tant qu'aucune intervention n'est cliquée. Il reste en place, invisible, pour que la fiche reçue parte de la droite. */}
        <section
          ref={panneau}
          className={clique ? "glisse" : undefined}
          style={{ ...CARTE, boxSizing: "border-box", flex: "0 0 270px", height: HAUTEUR_GRILLE + 90, overflowY: "auto", ...(clique ? {} : { position: "absolute", top: 0, right: 0, width: 270, visibility: "hidden" }) }}
        >
          <div style={{ display: "flex", alignItems: "center" }}>
            <h2 style={{ fontSize: 16, margin: 0, marginRight: "auto" }}>Compte rendu</h2>
            <button type="button" aria-label="Fermer le compte rendu" onClick={() => setClique(null)} style={{ ...BOUTON_NAV, padding: "2px 10px" }}>
              ×
            </button>
          </div>
          {affiches.length === 0 && (
            <p style={{ color: "#6b7280", fontSize: 13 }}>
              {survole ? "Pas encore de compte rendu pour cette intervention." : "Aucune intervention sélectionnée."}
            </p>
          )}
          {affiches.map((c) => (
            <div key={c.id + c.texte} style={{ borderTop: "1px solid #f0f2f5", padding: "8px 0", fontSize: 12 }}>
              <div style={{ fontWeight: 600 }}>
                {JOUR_COURT(c.jour)} {c.heure} | {c.titre}
              </div>
              <div style={{ color: "#6b7280", fontSize: 11 }}>{c.attendu ? `${c.auteur} | À venir : ce qui est attendu` : c.auteur}</div>
              <ul style={{ margin: "4px 0 0", paddingLeft: 16, listStyle: "disc", lineHeight: 1.45 }}>
                {c.texte.split("\n").map((ligne, i) => (
                  <li key={i}>{ligne}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>

      {message && <p role="alert" style={{ color: "#2f855a", fontSize: 13, margin: "8px 0 0" }}>{message}</p>}

      <div style={{ marginTop: 22 }}>
        <GestionFactures items={etat.boite} hauteurPx={HAUTEUR_GESTION} onAction={action} annulable={etat.annulable !== null} miseEnAvant={factureEnAvant} />
      </div>
    </main>
  );
}
