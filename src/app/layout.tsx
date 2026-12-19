import type { ReactNode } from "react";
import { Geist } from "next/font/google";
import Entete from "@/components/Entete";
import "./theme.css";

const geist = Geist({ subsets: ["latin"] });

export const metadata = {
  title: "Kaoly Hackathon",
  description: "Projet du Kaoly Hackathon, Paris, 19 décembre 2026",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body className={geist.className} style={{ margin: 0, padding: "calc(64px + 1rem) 2rem 2rem", maxWidth: 1280, marginInline: "auto", background: "#f9fafb", color: "#1e2939" }}>
        <Entete />
        {children}
      </body>
    </html>
  );
}
