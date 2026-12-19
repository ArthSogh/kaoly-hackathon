// Géographie de la carte de tournée.
// Les coordonnées des communes viennent de src/demo-data/communes.json : elles sont APPROXIMATIVES
// (centre de commune saisi à la main, non vérifié sur les mairies). Ce ne sont pas les adresses des clients.
// Le contour d'Île-de-France est un tracé grossier, uniquement pour situer la carte.

import communesJson from "@/demo-data/communes.json";
import type { Coord } from "./tournee";

type Commune = { ville: string; latitude: number; longitude: number; precision: string };

// Ville (telle que dans clients.json) vers coordonnées approximatives.
export const COORDS_VILLES: Record<string, Coord> = Object.fromEntries(
  (communesJson as Commune[]).map((c) => [c.ville, { lat: c.latitude, lon: c.longitude }]),
);

// Contour approximatif de l'Île-de-France (tracé grossier, ordre des points sans importance).
// Entrepôt de départ et d'arrivée du camion (point 0). Position approximative de Gennevilliers, fictive.
export const ENTREPOT = { nom: "Entrepôt Brévane (Gennevilliers, fictif)", coord: { lat: 48.934, lon: 2.305 } as Coord };

export const CONTOUR_IDF_APPROX: Coord[] = [
  { lat: 49.1, lon: 1.85 },
  { lat: 49.17, lon: 2.1 },
  { lat: 49.12, lon: 2.4 },
  { lat: 49.05, lon: 2.62 },
  { lat: 48.98, lon: 2.8 },
  { lat: 48.85, lon: 3.0 },
  { lat: 48.7, lon: 3.05 },
  { lat: 48.52, lon: 2.9 },
  { lat: 48.38, lon: 2.75 },
  { lat: 48.3, lon: 2.5 },
  { lat: 48.22, lon: 2.25 },
  { lat: 48.35, lon: 2.0 },
  { lat: 48.45, lon: 1.75 },
  { lat: 48.62, lon: 1.6 },
  { lat: 48.8, lon: 1.55 },
  { lat: 48.95, lon: 1.65 },
];

// Vue de la carte : projection Web Mercator (celle des tuiles OpenStreetMap), cadrée sur les points.
// Toutes les coordonnées passent par projeter(), donc le tracé, les tuiles et les marqueurs restent alignés.
export type Tuile = { url: string; x: number; y: number; taille: number };
export type Vue = { projeter: (c: Coord) => { x: number; y: number }; tuiles: Tuile[] };

// Coordonnée Mercator normalisée : x et y entre 0 et 1 sur le monde entier (y vers le sud).
function mercator(c: Coord): { x: number; y: number } {
  const phi = (c.lat * Math.PI) / 180;
  return {
    x: (c.lon + 180) / 360,
    y: (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2,
  };
}

// Cadrage de référence (Île-de-France) si aucun point à afficher.
const CADRE_DEFAUT = { latMin: 48.2, latMax: 49.17, lonMin: 1.55, lonMax: 3.05 };

export function creerVue(points: Coord[], largeur: number, hauteur: number): Vue {
  let bornes = {
    xmin: 0,
    xmax: 0,
    ymin: 0,
    ymax: 0,
  };
  const coins: Coord[] = points.length > 0 ? points : [
    { lat: CADRE_DEFAUT.latMin, lon: CADRE_DEFAUT.lonMin },
    { lat: CADRE_DEFAUT.latMax, lon: CADRE_DEFAUT.lonMax },
  ];
  const ps = coins.map(mercator);
  bornes = {
    xmin: Math.min(...ps.map((p) => p.x)),
    xmax: Math.max(...ps.map((p) => p.x)),
    ymin: Math.min(...ps.map((p) => p.y)),
    ymax: Math.max(...ps.map((p) => p.y)),
  };
  // Marge, puis étendue minimale pour ne pas zoomer à l'excès quand les points sont proches.
  const marge = 0.15;
  const cx = (bornes.xmin + bornes.xmax) / 2;
  const cy = (bornes.ymin + bornes.ymax) / 2;
  // Étendue minimale : environ 0,1 degré de longitude (fractions du monde, 0,0003 = 0,1 degré).
  const demiX = Math.max((bornes.xmax - bornes.xmin) / 2 * (1 + marge), 0.0003);
  const demiY = Math.max((bornes.ymax - bornes.ymin) / 2 * (1 + marge), (0.0003 * hauteur) / largeur);
  const xmin = cx - demiX;
  const ymin = cy - demiY;
  const echelle = Math.min(largeur / (2 * demiX), hauteur / (2 * demiY)); // pixels SVG par unité Mercator
  const decalX = (largeur - 2 * demiX * echelle) / 2;
  const decalY = (hauteur - 2 * demiY * echelle) / 2;

  const projeter = (c: Coord) => {
    const m = mercator(c);
    return { x: decalX + (m.x - xmin) * echelle, y: decalY + (m.y - ymin) * echelle };
  };

  // Niveau de zoom : une tuile (256 px) occupe environ 256 pixels SVG.
  const z = Math.min(Math.max(Math.round(Math.log2(echelle / 256)), 4), 14);
  const n = 2 ** z;
  const tuiles: Tuile[] = [];
  // Tuiles couvrant tout le cadre SVG (pas seulement l'emprise des points).
  const gauche = xmin - decalX / echelle;
  const droite = xmin + largeur / echelle;
  const haut = ymin - decalY / echelle;
  const bas = ymin + hauteur / echelle;
  for (let tx = Math.floor(gauche * n); tx <= Math.floor(droite * n); tx++) {
    for (let ty = Math.floor(haut * n); ty <= Math.floor(bas * n); ty++) {
      if (tx < 0 || ty < 0 || tx >= n || ty >= n) continue;
      tuiles.push({
        url: `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`,
        x: decalX + (tx / n - xmin) * echelle,
        y: decalY + (ty / n - ymin) * echelle,
        taille: echelle / n,
      });
    }
  }
  return { projeter, tuiles };
}

export function cheminContour(contour: Coord[], projeter: (c: Coord) => { x: number; y: number }): string {
  const pts = contour.map((c) => {
    const p = projeter(c);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  });
  return `M ${pts.join(" L ")} Z`;
}
