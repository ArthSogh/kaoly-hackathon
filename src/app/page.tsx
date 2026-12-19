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
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "24px 16px" }}>
      <h1 style={{ fontSize: 24, fontWeight: 500, marginTop: 0 }}>Brévane : outil de pilotage</h1>
      <p style={{ color: "#5b7085", fontSize: 14, marginTop: 4 }}>
        Prototype du hackathon. Choisissez l&apos;écran à ouvrir. Les données sont fictives et restent dans ce navigateur.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 14, marginTop: 20 }}>
        {ECRANS.map((e) =>
          e.href ? (
            <a
              key={e.titre}
              href={e.href}
              style={{ display: "block", border: "1px solid #d6e3ec", borderRadius: 10, padding: 16, textDecoration: "none", color: "#13293d", background: "#fff" }}
            >
              <div style={{ fontSize: 11, color: "#2a7fba", textTransform: "uppercase", letterSpacing: 0.4 }}>{e.qui}</div>
              <div style={{ fontSize: 17, fontWeight: 600, marginTop: 4 }}><span aria-hidden="true" style={{ marginRight: 8 }}>{e.icone}</span>{e.titre}</div>
              <div style={{ fontSize: 13, color: "#5b7085", marginTop: 6 }}>{e.description}</div>
            </a>
          ) : (
            <div
              key={e.titre}
              style={{ border: "1px dashed #d6e3ec", borderRadius: 10, padding: 16, color: "#5b7085", background: "#f3f8fb" }}
            >
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4 }}>{e.qui}</div>
              <div style={{ fontSize: 17, fontWeight: 600, marginTop: 4 }}><span aria-hidden="true" style={{ marginRight: 8 }}>{e.icone}</span>{e.titre}</div>
              <div style={{ fontSize: 13, marginTop: 6 }}>{e.description}</div>
            </div>
          ),
        )}
      </div>
    </main>
  );
}
