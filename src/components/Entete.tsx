"use client";

// En-tête fixe de l'application : marque, accès aux écrans, bouton vers la démo. Absent de la carte /kg. Sur les écrans de démo : la marque seule.
import { usePathname } from "next/navigation";
import Logo from "@/components/Logo";

// Le site mène à la démo : les écrans de travail (compte rendu, support, planning...) restent accessibles par leur adresse.
const LIENS = [
  { href: "/impact", nom: "Impact chiffré" },
  { href: "/kg", nom: "Graphe de l'entreprise" },
];

export default function Entete() {
  const chemin = usePathname();
  if (chemin.startsWith("/kg")) return null;
  // Démo : pas de menu ni de bouton, rien qui renvoie vers le reste de l'application.
  if (chemin.startsWith("/demo")) {
    return (
      <header className="entete entete-demo">
        <a href="/" className="marque">
          <Logo taille={32} />
          Brévane <em>2.0</em>
        </a>
        <a href="/" style={{ fontSize: 14, color: "#4d5761" }}>
          ← Accueil
        </a>
      </header>
    );
  }
  return (
    <header className="entete">
      <a href="/" className="marque">
        <Logo taille={32} />
        Brévane <em>2.0</em>
      </a>
      <nav aria-label="Écrans">
        {LIENS.map((l) => (
          <a key={l.href} href={l.href} aria-current={chemin === l.href ? "page" : undefined}>
            {l.nom}
          </a>
        ))}
      </nav>
      <div className="actions">
        <a href="/demo/bo" className="bouton-plein">
          Ouvrir la démo
        </a>
        <a href="/demo/telephone" className="bouton-rond" aria-label="Ouvrir le téléphone du technicien" title="Téléphone du technicien">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <rect x="6" y="2" width="12" height="20" rx="3" />
            <path d="M11 18h2" />
          </svg>
        </a>
      </div>
    </header>
  );
}
