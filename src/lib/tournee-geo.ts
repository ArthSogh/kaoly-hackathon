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

// Cadrage par défaut (Île-de-France entière) si aucun point à afficher.
const CADRE_DEFAUT = { latMin: 48.2, latMax: 49.17, lonMin: 1.55, lonMax: 3.05 };

// Projection simple (équirectangulaire, mise à l'échelle cos(latitude)) qui cadre les points donnés.
// Renvoie une fonction coordonnée vers pixels SVG (y vers le bas).
export function creerProjection(
  points: Coord[],
  largeur: number,
  hauteur: number,
): (c: Coord) => { x: number; y: number } {
  let { latMin, latMax, lonMin, lonMax } = CADRE_DEFAUT;
  if (points.length > 0) {
    const lats = points.map((p) => p.lat);
    const lons = points.map((p) => p.lon);
    latMin = Math.min(...lats) - 0.02;
    latMax = Math.max(...lats) + 0.02;
    lonMin = Math.min(...lons) - 0.02;
    lonMax = Math.max(...lons) + 0.02;
    // Étendue minimale pour ne pas zoomer à l'excès quand tous les points sont proches.
    const milieuLat = (latMin + latMax) / 2;
    const milieuLon = (lonMin + lonMax) / 2;
    latMin = Math.min(latMin, milieuLat - 0.06);
    latMax = Math.max(latMax, milieuLat + 0.06);
    lonMin = Math.min(lonMin, milieuLon - 0.09);
    lonMax = Math.max(lonMax, milieuLon + 0.09);
  }
  const kx = Math.cos((((latMin + latMax) / 2) * Math.PI) / 180);
  const etendueX = (lonMax - lonMin) * kx;
  const etendueY = latMax - latMin;
  const echelle = Math.min(largeur / etendueX, hauteur / etendueY);
  const decalX = (largeur - etendueX * echelle) / 2;
  const decalY = (hauteur - etendueY * echelle) / 2;
  return (c) => ({
    x: decalX + (c.lon - lonMin) * kx * echelle,
    y: decalY + (latMax - c.lat) * echelle,
  });
}

export function cheminContour(contour: Coord[], projeter: (c: Coord) => { x: number; y: number }): string {
  const pts = contour.map((c) => {
    const p = projeter(c);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  });
  return `M ${pts.join(" L ")} Z`;
}
