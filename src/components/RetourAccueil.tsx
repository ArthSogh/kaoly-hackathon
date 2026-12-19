"use client";

// Bouton fixe en haut à gauche pour revenir à l'accueil. Absent de l'accueil lui-même.
import { usePathname } from "next/navigation";

export default function RetourAccueil() {
  const chemin = usePathname();
  if (chemin === "/") return null;
  return (
    <a
      href="/"
      style={{
        position: "fixed",
        top: 12,
        left: 12,
        zIndex: 50,
        padding: "6px 12px",
        borderRadius: 999,
        border: "1px solid #2a7fba",
        background: "#ffffff",
        color: "#2a7fba",
        fontSize: 13,
        fontWeight: 600,
        textDecoration: "none",
        boxShadow: "0 1px 3px rgba(19,41,61,0.12)",
      }}
    >
      ← Accueil
    </a>
  );
}
