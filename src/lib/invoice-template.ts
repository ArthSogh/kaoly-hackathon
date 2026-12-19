// Modèle de facture Brévane. Pas de modèle fourni dans le dossier : il reprend les champs des exports Sage
// (numero, date_facture, montant_ht, tva, montant_ttc, date_echeance) et la règle de paiement à 45 jours
// observée dans les données. Les mentions marquées [à compléter] et les mentions légales sont à faire valider.
import type { Devis, LigneFacture } from "./pricing";

// Coordonnées fictives (hackathon). À remplacer par les vraies données de Brévane.
export const EMETTEUR = {
  raison: "Brévane Froid & Cuisine SAS",
  adresse: "12 avenue du Froid, 92230 Gennevilliers",
  siret: "123 456 789 00012",
  tva_intra: "FR 12 123456789",
  contact: "01 23 45 67 89, facturation@brevane.example",
};

export const DELAI_PAIEMENT_JOURS = 45;

export type DonneesFacture = {
  numero: string;
  date: Date;
  client: { raison: string; adresse: string; reference: string };
  contratId: string | null;
  interventionId: string | null;
  devis: Devis;
  brouillon: boolean;
  emetteur?: { raison: string; adresse: string; siret: string; tva_intra: string; contact: string }; // pré-saisi, modifiable
  tauxTva?: number; // en pourcentage, 20 par défaut
};

export function dateEcheance(date: Date): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + DELAI_PAIEMENT_JOURS);
  return d;
}

const fmtEur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const fmtDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Les lignes internes (motif) ne sont pas montrées au client : elles restent dans l'aperçu de contrôle.
function ligne(l: LigneFacture) {
  return `<tr><td>${echapper(l.libelle)}</td><td class="n">${l.quantite.toLocaleString("fr-FR")}</td><td class="n">${fmtEur(l.prix_unitaire_ht)}</td><td class="n">${fmtEur(l.total_ht)}</td></tr>`;
}

export function renderFactureHtml(f: DonneesFacture): string {
  const em = f.emetteur ?? EMETTEUR;
  const taux = f.tauxTva ?? 20;
  const filigrane = f.brouillon ? `<div class="filigrane">BROUILLON, NON ENVOYÉ</div>` : "";
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><title>Facture ${echapper(f.numero)}</title>
<style>
  body { font-family: Arial, sans-serif; color: #111; margin: 32px; font-size: 13px; position: relative; }
  .haut { display: flex; justify-content: space-between; gap: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .muted { color: #555; }
  table { width: 100%; border-collapse: collapse; margin-top: 20px; }
  th, td { border-bottom: 1px solid #ddd; padding: 8px 6px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 600; }
  .n { text-align: right; white-space: nowrap; }
  .totaux { margin-left: auto; width: 260px; margin-top: 12px; }
  .totaux div { display: flex; justify-content: space-between; padding: 4px 0; }
  .totaux .ttc { font-weight: 700; border-top: 2px solid #111; margin-top: 4px; padding-top: 6px; }
  .mentions { margin-top: 28px; font-size: 11px; color: #444; border-top: 1px solid #ddd; padding-top: 10px; }
  .filigrane { position: absolute; top: 40%; left: 10%; font-size: 48px; color: rgba(180, 83, 9, 0.18); transform: rotate(-20deg); font-weight: 700; }
</style></head>
<body>
${filigrane}
<div class="haut">
  <div>
    <h1>${echapper(em.raison)}</h1>
    <div class="muted">${echapper(em.adresse)}</div>
    <div class="muted">SIRET ${echapper(em.siret)}</div>
    <div class="muted">TVA intracommunautaire ${echapper(em.tva_intra)}</div>
    <div class="muted">${echapper(em.contact)}</div>
  </div>
  <div style="text-align:right">
    <h1>Facture ${echapper(f.numero)}</h1>
    <div>Date : ${fmtDate(f.date)}</div>
    <div>Échéance : ${fmtDate(dateEcheance(f.date))}</div>
    ${f.contratId ? `<div>Contrat : ${echapper(f.contratId)}</div>` : ""}
    ${f.interventionId ? `<div>Intervention : ${echapper(f.interventionId)}</div>` : ""}
  </div>
</div>
<div style="margin-top:20px">
  <strong>Facturé à</strong>
  <div>${echapper(f.client.raison)}</div>
  <div class="muted">${echapper(f.client.adresse)}</div>
  <div class="muted">Référence client : ${echapper(f.client.reference)}</div>
</div>
<table>
  <thead><tr><th>Désignation</th><th class="n">Quantité</th><th class="n">Prix unitaire HT</th><th class="n">Montant HT</th></tr></thead>
  <tbody>${f.devis.lignes.map(ligne).join("")}</tbody>
</table>
<div class="totaux">
  <div><span>Total HT</span><span>${fmtEur(f.devis.total_ht)}</span></div>
  <div><span>TVA ${taux} %</span><span>${fmtEur(f.devis.tva)}</span></div>
  <div class="ttc"><span>Total TTC</span><span>${fmtEur(f.devis.total_ttc)}</span></div>
</div>
<div class="mentions">
  Conditions de paiement : à ${DELAI_PAIEMENT_JOURS} jours à compter de la date de facture.
  En cas de retard de paiement, pénalités exigibles au taux d'intérêt légal majoré, et indemnité forfaitaire
  pour frais de recouvrement de 40 €. Aucun escompte pour paiement anticipé.
  [Mentions juridiques et conditions générales à faire valider par Brévane.]
</div>
</body></html>`;
}

// Numéro de facture au format des exports (FA + année + séquence), marqué brouillon tant qu'il n'est pas envoyé.
export function numeroFacture(date: Date, clientRef: string): string {
  const seq = String(Math.abs(hash(clientRef + date.toISOString())) % 1000000).padStart(6, "0"); // heure incluse : deux interventions le même jour ne donnent pas le même numéro
  return `FA${date.getFullYear()}-${seq}`;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
