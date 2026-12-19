// Page générale de l'outil : un clic pour aller à chaque écran.
// Super-administrateur : pas de gestion des accès (IAM) dans ce prototype.

type Ecran = {
  titre: string;
  description: string;
  href: string | null; // null : pas encore disponible
  qui: string;
  icone: string;
};

const ECRANS: Ecran[] = [
  {
    titre: "Compte rendu technicien",
    icone: "🛠️",
    description: "Dicter l'intervention, vérifier les champs, envoyer le compte rendu.",
    href: "/terrain",
    qui: "Technicien",
  },
  {
    titre: "Support : saisie des interventions",
    icone: "📞",
    description: "Recevoir l'appel, créer l'intervention, fixer l'heure et les pièces nécessaires.",
    href: "/support",
    qui: "Support",
  },
  {
    titre: "Planning des techniciens",
    icone: "📅",
    description: "Calendrier semaine par technicien, revisites et interventions à repasser.",
    href: "/technicien",
    qui: "Planning",
  },
  {
    titre: "Carte des techniciens",
    icone: "🗺️",
    description: "Position estimée de chaque technicien, retards et trajets entre les sites.",
    href: "/tournee",
    qui: "Carte",
  },
  {
    titre: "Facturation",
    icone: "🧾",
    description: "Factures et mails pré-saisis, modifiables à la main, à valider puis envoyer.",
    href: "/gestion",
    qui: "Gestion des factures",
  },
  {
    titre: "Gestion des stocks",
    icone: "📦",
    description: "Objectif par matériel, évolution sur 7 jours, demande fournisseur et réception des commandes.",
    href: "/stock",
    qui: "Stock",
  },
];

export default function Accueil() {
  return (
    <main style={{ maxWidth: 1080, margin: "0 auto" }}>
      <section className="heros">
        <h1>L&apos;outil de pilotage de vos interventions</h1>
        <div className="heros-bas">
          <p>
            Pour chaque intervention Brévane : à l&apos;appel, sur place, à la facture.
            <br />
            Prototype du hackathon, données fictives.
          </p>
          <a href="/demo/telephone" className="bouton-plein">
            Ouvrir le téléphone de Cédric
          </a>
        </div>
      </section>

      <section className="scene" aria-label="Écrans">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: 16 }}>
          {ECRANS.map((e) => {
            const contenu = (
              <>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#146aff" }}>{e.qui}</div>
                <div style={{ fontSize: 18, fontWeight: 600, marginTop: 6, letterSpacing: "-0.02em" }}>
                  <span aria-hidden="true" style={{ marginRight: 8 }}>{e.icone}</span>
                  {e.titre}
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.5, color: "#6b7280", marginTop: 8 }}>{e.description}</div>
              </>
            );
            const carte = { display: "block", borderRadius: 16, padding: 20, textDecoration: "none", color: "#1e2939", background: "#fff", boxShadow: "0 20px 40px -24px rgba(0,0,0,0.45)" };
            return e.href ? (
              <a key={e.titre} href={e.href} style={carte}>
                {contenu}
              </a>
            ) : (
              <div key={e.titre} style={{ ...carte, opacity: 0.7 }}>
                {contenu}
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
