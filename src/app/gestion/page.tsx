"use client";

// Gestion des factures (prototype, navigateur). L'interface est dans src/components/GestionFactures.tsx,
// partagée avec le back-office de la démo.
import { useEffect, useState } from "react";
import GestionFactures, { type ActionFacture } from "@/components/GestionFactures";
import { avancerCycle, CLE_BOITE, lireBoite, marquerEnvoye, modifierBrouillon, type Intervention } from "@/lib/boite";
import type { Brouillon } from "@/lib/facture-edition";

export default function Gestion() {
  const [items, setItems] = useState<Intervention[]>([]);
  const [hauteur, setHauteur] = useState(700);

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    charger();
    setHauteur(window.innerHeight - 16);
    const surRedimension = () => setHauteur(window.innerHeight - 16);
    const surStockage = (e: StorageEvent) => {
      if (e.key === CLE_BOITE) charger();
    };
    window.addEventListener("resize", surRedimension);
    window.addEventListener("storage", surStockage);
    return () => {
      window.removeEventListener("resize", surRedimension);
      window.removeEventListener("storage", surStockage);
    };
  }, []);

  function action(id: string, type: ActionFacture, brouillon?: Brouillon) {
    if (type === "enregistrer" && brouillon) modifierBrouillon(id, brouillon);
    if (type === "envoyer") marquerEnvoye(id);
    if (type === "relancer") avancerCycle(id, "relance");
    if (type === "paye") avancerCycle(id, "paye");
    setItems(lireBoite());
  }

  return (
    <main style={{ margin: 0, padding: 8 }}>
      <GestionFactures items={items} hauteurPx={hauteur} onAction={action} />
    </main>
  );
}
