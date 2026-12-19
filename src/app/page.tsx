// Page d'accueil : la promesse, le fonctionnement en trois temps, les chiffres du jeu de données, puis les écrans.
// Super-administrateur : pas de gestion des accès (IAM) dans ce prototype.
import Logo from "@/components/Logo";

type Ecran = { titre: string; description: string; href: string; qui: string; icone: string };

const ETAPES = [
  {
    n: "1",
    titre: "Le client appelle",
    texte: "L'appel est transcrit. Le rendez-vous, le technicien et la pièce attendue sont proposés au support, qui valide.",
    href: "/support",
    lien: "Voir la prise d'appel",
  },
  {
    n: "2",
    titre: "Le technicien raconte",
    texte: "Dans sa camionnette, il dicte son compte rendu en français. Aucun formulaire, aucun bon papier à ressaisir.",
    href: "/demo/telephone",
    lien: "Ouvrir le téléphone",
  },
  {
    n: "3",
    titre: "L'entreprise suit",
    texte: "L'agent crée la revisite, réserve la pièce et prépare la facture. Le back-office se met à jour en direct.",
    href: "/demo/bo",
    lien: "Ouvrir le back-office",
  },
];

// Comptés dans le graphe de l'entreprise (kg/build_graph.py) à partir des exports Brévane.
const CHIFFRES = [
  { valeur: "185 014", nom: "fiches reliées", detail: "clients, machines, visites, factures, messages" },
  { valeur: "409 178", nom: "liens", detail: "dont les liens incertains, marqués comme tels" },
  { valeur: "2", nom: "agences", detail: "Gennevilliers et Vénissieux, dans le même outil" },
  { valeur: "43", nom: "visites en attente de pièce", detail: "sur la semaine du 1er au 5 décembre 2026" },
];

const ECRANS: Ecran[] = [
  { titre: "Compte rendu technicien", icone: "🛠️", description: "Dicter l'intervention, vérifier les champs, envoyer le compte rendu.", href: "/terrain", qui: "Technicien" },
  { titre: "Saisie des interventions", icone: "📞", description: "Recevoir l'appel, créer l'intervention, fixer l'heure et les pièces nécessaires.", href: "/support", qui: "Support" },
  { titre: "Planning des techniciens", icone: "📅", description: "Calendrier semaine par technicien, revisites et interventions à repasser.", href: "/technicien", qui: "Planning" },
  { titre: "Carte des techniciens", icone: "🗺️", description: "Position estimée de chaque technicien, retards et trajets entre les sites.", href: "/tournee", qui: "Dispatch" },
  { titre: "Facturation", icone: "🧾", description: "Factures et mails pré-saisis, modifiables à la main, à valider puis envoyer.", href: "/gestion", qui: "Gestion" },
  { titre: "Gestion des stocks", icone: "📦", description: "Objectif par pièce, évolution sur 7 jours, demande fournisseur et réception.", href: "/stock", qui: "Magasin" },
  { titre: "Graphe de l'entreprise", icone: "🕸️", description: "Toute l'entreprise reliée, Paris et Lyon. Posez une question en français.", href: "/kg", qui: "Mémoire" },
];

export default function Accueil() {
  return (
    <main style={{ maxWidth: 1080, margin: "0 auto" }}>
      <section className="heros">
        <p className="surtitre">Brévane Froid &amp; Cuisine · Kaoly Hackathon 2026</p>
        <h1>
          Vous travaillez comme avant.
          <br />
          <span>Rien ne se perd.</span>
        </h1>
        <div className="heros-bas">
          <p>
            Un appel, un message vocal : c&apos;est tout ce qu&apos;on vous demande.
            <br />
            Le rendez-vous, la pièce, la revisite et la facture suivent seuls.
          </p>
          <div className="actions">
            <a href="/demo/bo" className="bouton-plein">
              Voir la démo
            </a>
            <a href="/kg" className="bouton-clair">
              Explorer le graphe
            </a>
          </div>
        </div>
      </section>

      <section className="bloc" aria-labelledby="comment">
        <h2 id="comment">Comment ça marche</h2>
        <div className="grille-3">
          {ETAPES.map((e) => (
            <a key={e.n} href={e.href} className="etape">
              <span className="numero">{e.n}</span>
              <strong>{e.titre}</strong>
              <span className="texte">{e.texte}</span>
              <span className="lien">{e.lien} →</span>
            </a>
          ))}
        </div>
      </section>

      <section className="bloc" aria-labelledby="chiffres">
        <h2 id="chiffres">Construit sur les données de Brévane</h2>
        <div className="grille-4">
          {CHIFFRES.map((c) => (
            <div key={c.nom} className="chiffre">
              <strong>{c.valeur}</strong>
              <span>{c.nom}</span>
              <small>{c.detail}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="scene" aria-labelledby="ecrans">
        <h2 id="ecrans" style={{ color: "#fff", margin: "0 0 20px", fontSize: 28 }}>
          Un écran par métier
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: 16 }}>
          {ECRANS.map((e) => (
            <a key={e.titre} href={e.href} style={{ display: "block", borderRadius: 16, padding: 20, textDecoration: "none", color: "#1e2939", background: "#fff", boxShadow: "0 20px 40px -24px rgba(0,0,0,0.45)" }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#146aff" }}>{e.qui}</div>
              <div style={{ fontSize: 18, fontWeight: 600, marginTop: 6, letterSpacing: "-0.02em" }}>
                <span aria-hidden="true" style={{ marginRight: 8 }}>
                  {e.icone}
                </span>
                {e.titre}
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.5, color: "#6b7280", marginTop: 8 }}>{e.description}</div>
            </a>
          ))}
        </div>
      </section>

      <footer className="pied">
        <div className="marque">
          <Logo taille={28} />
          Brévane <em>2.0</em>
        </div>
        <p>Prototype construit le 19 décembre 2026 au Kaoly Hackathon, à Paris. Les données Brévane sont synthétiques et fournies par les organisateurs.</p>
        <nav aria-label="Liens">
          <a href="/demo/bo">Démo</a>
          <a href="/kg">Graphe</a>
          <a href="https://github.com/ArthSogh/kaoly-hackathon">Code source</a>
        </nav>
      </footer>
    </main>
  );
}
