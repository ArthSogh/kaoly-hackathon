"use client";

// Gestion des factures (prototype, navigateur). L'interface est dans src/components/GestionFactures.tsx,
// partagée avec le back-office de la démo.
import { useEffect, useState } from "react";
import GestionFactures, { type ActionFacture } from "@/components/GestionFactures";
import { avancerCycle, CLE_BOITE, enregistrerBoite, lireBoite, marquerEnvoye, modifierBrouillon, type Intervention } from "@/lib/boite";
import type { Brouillon } from "@/lib/facture-edition";

// Dossiers retirés par un nettoyage : même règle que le back-office.
function retire(i: Intervention, mode: ActionFacture): boolean {
  if (mode === "nettoyer_tout") return true;
  if (i.cycle?.etat === "payee") return true;
  return mode === "nettoyer_payees_relancees" && i.cycle?.etat === "relance";
}

export default function Gestion() {
  const [items, setItems] = useState<Intervention[]>([]);
  const [hauteur, setHauteur] = useState(700);
  const [avantNettoyage, setAvantNettoyage] = useState<Intervention[] | null>(null);

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    charger();
    setHauteur(window.innerHeight - 80);
    const surRedimension = () => setHauteur(window.innerHeight - 80);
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
    if (type === "annuler") {
      if (avantNettoyage) enregistrerBoite(avantNettoyage);
      setAvantNettoyage(null);
      setItems(lireBoite());
      return;
    }
    if (type === "nettoyer_tout" || type === "nettoyer_payees" || type === "nettoyer_payees_relancees") {
      const actuels = lireBoite();
      setAvantNettoyage(actuels);
      enregistrerBoite(actuels.filter((i) => !retire(i, type)));
      setItems(lireBoite());
      return;
    }
    setAvantNettoyage(null);
    if (type === "enregistrer" && brouillon) modifierBrouillon(id, brouillon);
    if (type === "envoyer") marquerEnvoye(id);
    if (type === "relancer") avancerCycle(id, "relance");
    if (type === "paye") avancerCycle(id, "paye");
    setItems(lireBoite());
  }

  return (
    <main style={{ margin: 0, padding: 8 }}>
      <GestionFactures items={items} hauteurPx={hauteur} onAction={action} annulable={avantNettoyage !== null} />
    </main>
  );
}
