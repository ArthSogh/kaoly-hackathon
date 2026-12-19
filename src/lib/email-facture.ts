// Brouillon de mail d'envoi de facture. Il n'est jamais envoyé ici : le relecteur le valide,
// puis joint le PDF et envoie depuis sa messagerie.
import { dateEcheance } from "./invoice-template";

const fmtEur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const fmtDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function emailFacture(p: {
  numero: string;
  client: string;
  date: Date;
  totalHt: number;
  totalTtc: number;
  piecesPosees: string[];
}): { objet: string; corps: string } {
  const objet = `Votre intervention du ${fmtDate(p.date)} et votre facture ${p.numero}`;
  const piecesPhrase =
    p.piecesPosees.length > 0 ? ` Nous avons posé : ${p.piecesPosees.join(", ")}.` : "";
  const corps = [
    `Bonjour à toute l'équipe de ${p.client},`,
    "",
    `Merci pour votre accueil lors de notre intervention du ${fmtDate(p.date)}.${piecesPhrase}`,
    "",
    `Vous trouverez en pièce jointe la facture ${p.numero} : ${fmtEur(p.totalTtc)} TTC (${fmtEur(p.totalHt)} HT). Elle est payable à 45 jours, soit avant le ${fmtDate(dateEcheance(p.date))}.`,
    "",
    "Si une ligne vous paraît peu claire, n'hésitez pas à nous appeler : nous vous expliquons le détail en deux minutes.",
    "",
    "Bien cordialement,",
    "Brévane Froid & Cuisine",
    "Service facturation, 01 23 45 67 89",
  ].join("\n");
  return { objet, corps };
}
