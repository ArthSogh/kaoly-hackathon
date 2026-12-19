// Impact chiffré : où Brévane perd de l'argent, les indicateurs sur lesquels le produit agit, le gain annuel et le prix.
// Les constats viennent des fichiers Brévane (12 mois, du 1er décembre 2025 au 30 novembre 2026) et des comptes de la DAF.
// Les gains et le prix sont des estimations : chaque hypothèse est écrite dans la page.
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Impact chiffré : Brévane 2.0" };

const CONSTATS = [
  { valeur: "−660 k€", nom: "résultat net prévu en 2026", detail: "Pour 14,15 M€ de chiffre d'affaires. Le chiffre monte de 7 à 8 % par an, la marge ne suit pas." },
  { valeur: "27 %", nom: "des dépannages facturables de Lyon ne sont jamais facturés", detail: "474 dépannages sur 1 728 en 12 mois. À Paris, avec l'application mobile : 3 %." },
  { valeur: "15 jours", nom: "entre l'intervention et la facture à Lyon", detail: "Le bon papier est ressaisi 7 jours après la visite. À Paris : 2 jours." },
  { valeur: "1,9 M€", nom: "de factures échues et non payées", detail: "Au 30 novembre 2026, sur les deux agences. Une seule personne fait les relances." },
];

const INDICATEURS = [
  { nom: "Dépannages facturables non facturés à Lyon", avant: "27 %", apres: "3 %", comment: "Le compte rendu vocal crée la facture. Plus de bon papier qui ne revient pas." },
  { nom: "Délai entre l'intervention et la facture à Lyon", avant: "15 jours", apres: "2 jours", comment: "La facture est prête dès la fin de la visite. Le gestionnaire relit et envoie." },
  { nom: "Collecte et ressaisie des bons papier à Lyon", avant: "3 h / semaine", apres: "0 h", comment: "Le technicien parle, l'agent remplit la fiche." },
  { nom: "Retours pour pièce à planifier à la main", avant: "4 372 par an", apres: "0", comment: "Pièce manquante : l'agent demande la référence et planifie le retour tout seul." },
];

const GAINS = [
  { valeur: "+90 000 €", nom: "de chiffre d'affaires par an", detail: "420 dépannages de Lyon facturés en plus, à 215 € HT en moyenne (facture moyenne constatée à Lyon)." },
  { valeur: "+39 000 €", nom: "de trésorerie, une fois", detail: "13 jours de facturation gagnés sur 1,09 M€ TTC de factures d'intervention à Lyon." },
  { valeur: "150 h", nom: "de ressaisie en moins par an", detail: "3 heures par semaine rendues à la planification de Lyon." },
];

const CARTE = { border: "1px solid var(--line)", borderRadius: 16, background: "#fff", padding: 20 } as const;

export default function Impact() {
  return (
    <main>
      <section className="heros">
        <p className="surtitre">Impact chiffré · données Brévane, 12 mois</p>
        <h1>
          Brévane travaille à plein régime.
          <br />
          <span>L&apos;argent se perd en route.</span>
        </h1>
        <div className="heros-bas">
          <p>
            Entre l&apos;intervention et la facture, il y a un bon papier, une ressaisie, un oubli.
            <br />
            Notre produit supprime ce trajet : le technicien parle, la facture part.
          </p>
          <div className="actions">
            <a href="/demo/bo" className="bouton-plein">
              Voir la démo
            </a>
          </div>
        </div>
      </section>

      <section className="bloc" aria-labelledby="constats">
        <h2 id="constats">1. Là où l&apos;entreprise va mal</h2>
        <div className="grille-4">
          {CONSTATS.map((c) => (
            <div key={c.nom} className="chiffre">
              <strong style={{ color: "#c2410c" }}>{c.valeur}</strong>
              <span>{c.nom}</span>
              <small>{c.detail}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="bloc" aria-labelledby="indicateurs">
        <h2 id="indicateurs">2. Les indicateurs sur lesquels on agit</h2>
        <div style={{ ...CARTE, padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15, minWidth: 640 }}>
            <thead>
              <tr style={{ textAlign: "left", fontSize: 12, color: "#6b7280", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                <th style={{ padding: "14px 20px" }}>Indicateur</th>
                <th style={{ padding: "14px 12px" }}>Aujourd&apos;hui</th>
                <th style={{ padding: "14px 12px" }}>Cible</th>
                <th style={{ padding: "14px 20px" }}>Comment</th>
              </tr>
            </thead>
            <tbody>
              {INDICATEURS.map((i) => (
                <tr key={i.nom} style={{ borderTop: "1px solid var(--line)", verticalAlign: "top" }}>
                  <td style={{ padding: "14px 20px", fontWeight: 600 }}>{i.nom}</td>
                  <td style={{ padding: "14px 12px", color: "#c2410c", fontWeight: 600, whiteSpace: "nowrap" }}>{i.avant}</td>
                  <td style={{ padding: "14px 12px", color: "#2f855a", fontWeight: 600, whiteSpace: "nowrap" }}>{i.apres}</td>
                  <td style={{ padding: "14px 20px", color: "#4d5761" }}>{i.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: 14, color: "#6b7280", margin: "12px 0 0" }}>La cible de Lyon est le niveau déjà atteint à Paris avec l&apos;application mobile.</p>
      </section>

      <section className="bloc" aria-labelledby="gains">
        <h2 id="gains">3. Ce que Brévane y gagne</h2>
        <div className="grille-3">
          {GAINS.map((g) => (
            <div key={g.nom} className="chiffre">
              <strong style={{ color: "#2f855a" }}>{g.valeur}</strong>
              <span>{g.nom}</span>
              <small>{g.detail}</small>
            </div>
          ))}
        </div>
        <p style={{ fontSize: 15, lineHeight: 1.6, color: "#4d5761", margin: "16px 0 0", maxWidth: 820 }}>
          90 000 € par an, c&apos;est environ 14 % de la perte prévue en 2026. Le produit ne sauve pas l&apos;entreprise à lui seul : il ferme la fuite la plus simple à fermer, sans embauche et sans changer les
          habitudes. Si Paris ferme aussi son écart de 3 %, le gain monte jusqu&apos;à 137 000 € par an.
        </p>
      </section>

      <section className="bloc" aria-labelledby="prix">
        <h2 id="prix">4. Ce que nous facturerions</h2>
        <div className="grille-3">
          <div className="chiffre">
            <strong>8 000 €</strong>
            <span>de mise en place, une fois</span>
            <small>Sous le seuil de 10 000 € : pas d&apos;accord du tribunal à demander pendant la sauvegarde.</small>
          </div>
          <div className="chiffre">
            <strong>1 900 € / mois</strong>
            <span>d&apos;abonnement, soit 22 800 € par an</span>
            <small>Environ 31 € par technicien et par mois, pour 62 techniciens. Sans engagement de durée.</small>
          </div>
          <div className="chiffre">
            <strong style={{ color: "#2f855a" }}>× 2,9</strong>
            <span>de retour dès la première année</span>
            <small>90 000 € gagnés pour 30 800 € payés. Le produit est remboursé en 4 mois environ.</small>
          </div>
        </div>
      </section>

      <section className="bloc" aria-labelledby="methode">
        <h2 id="methode">Méthode et limites</h2>
        <ul style={{ ...CARTE, margin: 0, paddingLeft: 40, fontSize: 14, lineHeight: 1.7, color: "#4d5761" }}>
          <li>Les constats sont calculés sur les fichiers Brévane, du 1er décembre 2025 au 30 novembre 2026. Les comptes et le délai de paiement viennent des notes de la directrice financière.</li>
          <li>Dépannage facturable : dépannage terminé et résolu, chez un client sans contrat de maintenance. Non facturé : aucune facture ne cite le bon.</li>
          <li>Le gain de chiffre d&apos;affaires suppose que Lyon atteint le taux de Paris (3 %). C&apos;est une estimation, pas une mesure.</li>
          <li>4 372 retours par an : interventions closes sur « pièce à commander » dans les deux agences, sur 12 mois. Chacune demande de planifier un retour.</li>
          <li>Le prix est une proposition de notre part. Il n&apos;a pas été discuté avec Brévane.</li>
        </ul>
      </section>

      <footer className="pied">Brévane 2.0 · Kaoly Hackathon 2026</footer>
    </main>
  );
}
