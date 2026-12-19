import type { ReactNode } from "react";
import RetourAccueil from "@/components/RetourAccueil";

export const metadata = {
  title: "Kaoly Hackathon",
  description: "Projet du Kaoly Hackathon, Paris, 19 décembre 2026",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: "2rem", maxWidth: 960, marginInline: "auto", background: "#f3f8fb", color: "#13293d" }}>
        <RetourAccueil />
        {children}
      </body>
    </html>
  );
}
