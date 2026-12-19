"use client";

import { useEffect, useMemo, useState } from "react";
import clientsJson from "@/demo-data/clients.json";
import techniciensJson from "@/demo-data/techniciens.json";
import passagesDemoJson from "@/demo-data/tournees-demo.json";
import { lireBoite } from "@/lib/boite";
import {
  calculerTournee,
  distanceKm,
  formaterMinutes,
  heureParis,
  instantDuJour,
  jourEtMinutesParis,
  passageDepuisIntervention,
  positionALinstant,
  prevuDe,
  statutPassage,
  type Coord,
  type Passage,
  type PassageCalcule,
  type Position,
  type StatutPassage,
} from "@/lib/tournee";
import { CONTOUR_IDF_APPROX, COORDS_VILLES, ENTREPOT, cheminContour, creerVue } from "@/lib/tournee-geo";

type Client = { client_ref: string; raison_sociale: string; ville: string };
type Technicien = { id: string; nom: string; secteur: string };

const CLIENTS = clientsJson as Client[];
const TECHNICIENS = techniciensJson as Technicien[];
const PASSAGES_DEMO = passagesDemoJson as Passage[];

// Journée de démonstration et plage du curseur (en minutes depuis minuit, heure de Paris).
const JOUR_DEMO = "2026-12-19";
const MIN_CURSEUR = 6 * 60;
const MAX_CURSEUR = 20 * 60;
const HEURE_INITIALE = 10 * 60;

const LARGEUR = 600;
const HAUTEUR = 420;

const CLIENT_PAR_REF = new Map(CLIENTS.map((c) => [c.client_ref, c]));

// Coordonnées approximatives (communes) du site ; null si le site ou sa ville est inconnu.
function coordDuSite(ref: string): Coord | null {
  const client = CLIENT_PAR_REF.get(ref);
  return client ? (COORDS_VILLES[client.ville] ?? null) : null;
}

function nomDuSite(ref: string): string {
  return CLIENT_PAR_REF.get(ref)?.raison_sociale ?? ref;
}

function villeDuSite(ref: string): string {
  return CLIENT_PAR_REF.get(ref)?.ville ?? "";
}

const COULEUR_STATUT: Record<StatutPassage, string> = {
  a_venir: "#8aa0b3",
  en_cours: "#2a7fba",
  terminee: "#2f855a",
};

const LIBELLE_STATUT: Record<StatutPassage, string> = {
  a_venir: "À venir",
  en_cours: "En cours",
  terminee: "Terminée",
};

function texteDePosition(pos: Position): string {
  switch (pos.etat) {
    case "hors_journee":
      if (pos.cause === "aucune_intervention") return "Aucune intervention planifiée ce jour : pas de position estimée.";
      if (pos.cause === "avant_premiere") return "Avant la première intervention de la journée : pas de position estimée.";
      return "Après la dernière intervention de la journée : pas de position estimée.";
    case "sur_site":
      return `Sur site : ${nomDuSite(pos.passage.site_ref)} (intervention n°${pos.passage.ordre}).`;
    case "en_route": {
      const a = coordDuSite(pos.depuis.site_ref);
      const b = coordDuSite(pos.vers.site_ref);
      const km = a && b ? ` ${distanceKm(a, b).toFixed(1)} km à vol d'oiseau.` : "";
      return `En route de ${nomDuSite(pos.depuis.site_ref)} vers ${nomDuSite(pos.vers.site_ref)} : ${Math.round(
        pos.fraction * 100,
      )} % du trajet.${km}`;
    }
    case "sans_coordonnees":
      return `Coordonnées inconnues pour le site ${pos.site_ref} : position non calculable.`;
  }
}

export default function TourneePage() {
  const [techId, setTechId] = useState(TECHNICIENS[0]?.id ?? "");
  const [jour, setJour] = useState(JOUR_DEMO);
  const [minutes, setMinutes] = useState(HEURE_INITIALE);
  const [fondReel, setFondReel] = useState(true); // filtre : fond de carte OpenStreetMap derrière les tracés
  const [boite, setBoite] = useState<Passage[]>([]);

  // Interventions de la boîte (navigateur) : seulement celles qui portent un technicien.
  useEffect(() => {
    setBoite(
      lireBoite()
        .map((i) => passageDepuisIntervention(i))
        .filter((p): p is Passage => p !== null),
    );
  }, []);

  const toutes = useMemo(() => [...PASSAGES_DEMO, ...boite], [boite]);
  const duTechnicien = useMemo(() => toutes.filter((p) => p.technicien_id === techId), [toutes, techId]);
  const sansPlanning = duTechnicien.filter((p) => !p.prevu).length;

  // Seules les interventions planifiées du jour choisi entrent dans la carte.
  const duJour = duTechnicien.filter((p) => {
    const prevu = prevuDe(p);
    return prevu !== null && jourEtMinutesParis(prevu.debut).jour === jour;
  });
  const tournee: PassageCalcule[] = calculerTournee(duJour);

  const t = instantDuJour(jour, minutes);
  const position = positionALinstant(tournee, coordDuSite, t);

  const vue = creerVue(
    tournee.length > 0
      ? [...tournee.map((p) => coordDuSite(p.site_ref)).filter((c): c is Coord => c !== null), ENTREPOT.coord]
      : [ENTREPOT.coord, { lat: 48.6, lon: 2.0 }, { lat: 49.1, lon: 2.7 }],
    LARGEUR,
    HAUTEUR,
  );
  const projeter = vue.projeter;
  const marqueur = position.etat === "sur_site" || position.etat === "en_route" ? projeter(position.coord) : null;

  const maintenant = () => {
    const { jour: aujourdhui, minutes: maintenantMin } = jourEtMinutesParis(Date.now());
    setJour(aujourdhui);
    setMinutes(Math.min(Math.max(maintenantMin, MIN_CURSEUR), MAX_CURSEUR));
  };

  const technicien = TECHNICIENS.find((x) => x.id === techId);

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 16px", fontFamily: "system-ui, sans-serif", color: "#13293d" }}>
      <h1 style={{ fontSize: 22, margin: "0 0 6px" }}>Position estimée du technicien</h1>
      <div
        style={{ background: "#fdf3dc", border: "1px solid #fdf3dc", borderRadius: 14, padding: "8px 12px", fontSize: 13, marginBottom: 14 }}
      >
        Données de démonstration : techniciens fictifs. Positions estimées à partir des villes (coordonnées approximatives
        de communes, non des adresses exactes), trajets à vol d&apos;oiseau. Heures de Paris.
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end", marginBottom: 14 }}>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          Technicien
          <select
            value={techId}
            onChange={(e) => setTechId(e.target.value)}
            style={{ padding: "6px 8px", borderRadius: 10, border: "1px solid #d6e3ec", minWidth: 240 }}
          >
            {TECHNICIENS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nom}, secteur {x.secteur}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
          Jour
          <input
            type="date"
            value={jour}
            onChange={(e) => e.target.value && setJour(e.target.value)}
            style={{ padding: "6px 8px", borderRadius: 10, border: "1px solid #d6e3ec" }}
          />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 13, flex: "1 1 260px" }}>
          Heure affichée : <strong style={{ fontSize: 16 }}>{formaterMinutes(minutes)}</strong>
          <input
            type="range"
            min={MIN_CURSEUR}
            max={MAX_CURSEUR}
            step={1}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          onClick={maintenant}
          style={{ padding: "7px 14px", borderRadius: 10, border: "1px solid #2a7fba", background: "#2a7fba", color: "#fff", cursor: "pointer" }}
        >
          Maintenant
        </button>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, paddingBottom: 6 }}>
          <input type="checkbox" checked={fondReel} onChange={(e) => setFondReel(e.target.checked)} />
          Fond de carte réel
        </label>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
        <section style={{ flex: "1 1 520px", maxWidth: LARGEUR }}>
          <svg
            viewBox={`0 0 ${LARGEUR} ${HAUTEUR}`}
            role="img"
            aria-label={`Carte des interventions de ${technicien?.nom ?? "ce technicien"}`}
            style={{ width: "100%", height: "auto", background: "#f3f8fb", border: "1px solid #d6e3ec", borderRadius: 10 }}
          >
            <defs>
              <clipPath id="cadre-carte">
                <rect x={0} y={0} width={LARGEUR} height={HAUTEUR} />
              </clipPath>
            </defs>
            {fondReel &&
              vue.tuiles.map((t) => (
                <image key={t.url} href={t.url} x={t.x} y={t.y} width={t.taille} height={t.taille} preserveAspectRatio="none" clipPath="url(#cadre-carte)" />
              ))}
            <path
              d={cheminContour(CONTOUR_IDF_APPROX, projeter)}
              fill={fondReel ? "none" : "#f3f8fb"}
              stroke={fondReel ? "#5b7085" : "#d6e3ec"}
              strokeWidth={1}
              clipPath="url(#cadre-carte)"
            />

            {tournee.slice(0, -1).map((a, i) => {
              const b = tournee[i + 1];
              const ca = coordDuSite(a.site_ref);
              const cb = coordDuSite(b.site_ref);
              if (!ca || !cb) return null;
              const pa = projeter(ca);
              const pb = projeter(cb);
              const actif = position.etat === "en_route" && position.depuis.id === a.id;
              return (
                <line
                  key={`trajet-${a.id}`}
                  x1={pa.x}
                  y1={pa.y}
                  x2={pb.x}
                  y2={pb.y}
                  stroke={actif ? "#dc2626" : "#2a7fba"}
                  strokeWidth={actif ? 4 : 2.5}
                  
                />
              );
            })}

            {tournee.length > 0 &&
              (() => {
                const premier = coordDuSite(tournee[0].site_ref);
                const dernier = coordDuSite(tournee[tournee.length - 1].site_ref);
                if (!premier || !dernier) return null;
                const d = projeter(ENTREPOT.coord);
                const p1 = projeter(premier);
                const p2 = projeter(dernier);
                return (
                  <g>
                    <line x1={d.x} y1={d.y} x2={p1.x} y2={p1.y} stroke="#2a7fba" strokeWidth={2.5} />
                    <line x1={p2.x} y1={p2.y} x2={d.x} y2={d.y} stroke="#2a7fba" strokeWidth={2.5} />
                  </g>
                );
              })()}
            <g>
              <rect x={projeter(ENTREPOT.coord).x - 12} y={projeter(ENTREPOT.coord).y - 12} width={24} height={24} rx={4} fill="#13293d" stroke="#fff" strokeWidth={2} />
              <text x={projeter(ENTREPOT.coord).x} y={projeter(ENTREPOT.coord).y} dy="0.35em" textAnchor="middle" fill="#fff" fontSize={12} fontWeight={700}>
                0
              </text>
              <text x={projeter(ENTREPOT.coord).x + 16} y={projeter(ENTREPOT.coord).y - 10} fill="#13293d" fontSize={11} fontWeight={600}>
                Entrepôt
              </text>
            </g>
            {tournee.map((p) => {
              const c = coordDuSite(p.site_ref);
              if (!c) return null;
              const q = projeter(c);
              return (
                <g key={p.id}>
                  <circle cx={q.x} cy={q.y} r={12} fill={COULEUR_STATUT[statutPassage(p, t)]} stroke="#fff" strokeWidth={2} />
                  <text x={q.x} y={q.y} dy="0.35em" textAnchor="middle" fill="#fff" fontSize={12} fontWeight={700}>
                    {p.ordre}
                  </text>
                  <text x={q.x + 15} y={q.y - 10} fill="#13293d" fontSize={11}>
                    {villeDuSite(p.site_ref)}
                  </text>
                  {p.retard_min > 0 && (
                    <text x={q.x + 15} y={q.y + 6} fill="#dc2626" fontSize={12} fontWeight={700}>
                      {p.retard_min} min retard
                    </text>
                  )}
                </g>
              );
            })}

            {marqueur && (
              <g>
                <circle cx={marqueur.x} cy={marqueur.y} r={17} fill="none" stroke="#b7791f" strokeWidth={2} strokeDasharray="3 3" />
                <circle cx={marqueur.x} cy={marqueur.y} r={8} fill="#b7791f" stroke="#13293d" strokeWidth={2} />
              </g>
            )}
          </svg>
          {fondReel && <div style={{ fontSize: 11, color: "#5b7085", marginTop: 4 }}>Fond de carte : &copy; OpenStreetMap contributors</div>}
          <div style={{ fontSize: 12, color: "#5b7085", marginTop: 6, lineHeight: 1.6 }}>
            Points numérotés : sites de la journée, dans l&apos;ordre. Couleur : gris (à venir), bleu (en cours), vert (terminée).
            Trait plein rouge : trajet en cours. Pointillés : trajets à venir. Anneau orange : position estimée.
            Contour d&apos;Île-de-France approximatif.
          </div>
        </section>

        <section style={{ flex: "1 1 320px", minWidth: 300 }}>
          <div
            style={{
              background: position.etat === "hors_journee" ? "#f3f8fb" : "#eaf3f9",
              border: "1px solid #d6e3ec",
              borderRadius: 14,
              padding: 10,
              fontSize: 14,
              marginBottom: 12,
            }}
          >
            <strong>Position à {formaterMinutes(minutes)} :</strong> {texteDePosition(position)}
          </div>

          {tournee.length === 0 ? (
            <p style={{ fontSize: 14, color: "#5b7085" }}>Aucune intervention planifiée pour ce technicien ce jour-là.</p>
          ) : (
            <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
              {tournee.map((p) => {
                const statut = statutPassage(p, t);
                return (
                  <li key={p.id} style={{ border: "1px solid #d6e3ec", borderRadius: 14, padding: 10, background: "#fff" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                      <strong style={{ fontSize: 14 }}>
                        {p.ordre}. {nomDuSite(p.site_ref)}
                      </strong>
                      <span style={{ fontSize: 12, color: "#3a5068", whiteSpace: "nowrap" }}>{LIBELLE_STATUT[statut]}</span>
                    </div>
                    <div style={{ fontSize: 12, color: "#5b7085" }}>{villeDuSite(p.site_ref)}</div>
                    <div style={{ fontSize: 13, marginTop: 4 }}>
                      Prévu : {heureParis(p.debut_prevu)} à {heureParis(p.fin_prevue)}
                    </div>
                    <div style={{ fontSize: 13 }}>
                      Réel : début {heureParis(p.debut_reel)}, CR livré à {heureParis(p.fin_reelle)}
                    </div>
                    {p.retard_min > 0 && (
                      <div style={{ color: "#dc2626", fontWeight: 700, fontSize: 13, marginTop: 4 }}>{p.retard_min} min retard</div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {sansPlanning > 0 && (
            <p style={{ fontSize: 12, color: "#5b7085", marginTop: 10 }}>
              {sansPlanning} intervention(s) sans planning : non affichée(s) sur la carte.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
