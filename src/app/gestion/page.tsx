"use client";

import { useEffect, useState } from "react";
import { lireBoite, marquerEnvoye, CLE_BOITE, type Intervention } from "@/lib/boite";
import { renderFactureHtml } from "@/lib/invoice-template";

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const DATE = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const STATUT_LIBELLE: Record<string, string> = {
  terminee_facturable: "Terminée, facturable",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
  autre: "Autre",
};

const couleur = (s: number) => (s >= 90 ? "#15803d" : s >= 70 ? "#b45309" : "#b91c1c");

// Contenu affiché dans le panneau : la facture ou le mail, selon la zone survolée.
type Vue = { id: string; quoi: "facture" | "mail" };

// Facture prête à relire et à envoyer : sans filigrane. Le relecteur valide avant l'envoi.
function htmlFacture(it: Intervention): string {
  return renderFactureHtml({
    numero: it.facture!.numero,
    date: new Date(it.facture!.date_facture),
    client: { raison: it.client.raison_sociale, adresse: it.client.adresse, reference: it.client.client_ref },
    contratId: it.client.contrat_id,
    interventionId: null,
    devis: it.devis,
    brouillon: false,
  });
}

export default function Gestion() {
  const [items, setItems] = useState<Intervention[]>([]);
  const [vue, setVue] = useState<Vue | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    charger();
    // Mise à jour quand le technicien envoie depuis un autre onglet.
    const surStockage = (e: StorageEvent) => {
      if (e.key === CLE_BOITE) charger();
    };
    window.addEventListener("storage", surStockage);
    return () => window.removeEventListener("storage", surStockage);
  }, []);

  function envoyer(it: Intervention) {
    marquerEnvoye(it.id);
    setItems(lireBoite());
    setMessage(`Envoi simulé pour la facture ${it.facture?.numero}. Aucun mail n'est parti : le branchement sur un service d'envoi reste à faire.`);
  }

  function ouvrirPieceJointe(it: Intervention) {
    if (!it.facture) return;
    window.open(URL.createObjectURL(new Blob([htmlFacture(it)], { type: "text/html" })), "_blank");
  }

  // Par défaut, le panneau montre la première intervention avec sa facture (ou son mail).
  const actif = items.find((i) => i.id === vue?.id) ?? items[0] ?? null;
  const quoi: Vue["quoi"] = vue?.quoi ?? "facture";

  return (
    <main style={{ margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Gestion des factures</h1>
      <p style={{ color: "#555", marginTop: 4, fontSize: 14 }}>
        Une ligne = une intervention. Survolez la colonne « Facture » pour voir la facture, la colonne « Site » pour voir le mail.
      </p>
      {message && <p style={{ color: "#15803d", marginTop: 8 }}>{message}</p>}

      {items.length === 0 ? (
        <p style={{ marginTop: 24, color: "#555" }}>Aucun compte rendu reçu pour l&apos;instant. Envoyez-en un depuis l&apos;interface technicien.</p>
      ) : (
        <div style={{ display: "flex", gap: 20, alignItems: "flex-start", marginTop: 16 }}>
          <table style={{ flex: 1, minWidth: 0, borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #ccc" }}>
                <th style={{ padding: 6 }}>Reçu le</th>
                <th style={{ padding: 6 }}>Site</th>
                <th style={{ padding: 6 }}>Scénario</th>
                <th style={{ padding: 6 }}>Facture</th>
                <th style={{ padding: 6 }}>Compr.</th>
                <th style={{ padding: 6 }}>Sûreté</th>
                <th style={{ padding: 6 }}>Statut</th>
                <th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const selection = actif?.id === it.id;
                return (
                  <tr key={it.id} style={{ borderBottom: "1px solid #eee", background: selection ? "#f5f7ff" : "transparent", verticalAlign: "top" }}>
                    <td style={{ padding: 6, whiteSpace: "nowrap" }}>{DATE(it.date)}</td>
                    <td
                      onMouseEnter={() => setVue({ id: it.id, quoi: "mail" })}
                      style={{ padding: 6, cursor: "default", textDecoration: "underline dotted #94a3b8" }}
                    >
                      {it.client.raison_sociale}
                    </td>
                    <td style={{ padding: 6 }}>{STATUT_LIBELLE[it.statut] ?? it.statut}</td>
                    <td
                      onMouseEnter={() => it.facture && setVue({ id: it.id, quoi: "facture" })}
                      style={{ padding: 6, cursor: it.facture ? "default" : "auto", textDecoration: it.facture ? "underline dotted #94a3b8" : "none" }}
                    >
                      {it.facture ? (
                        <>
                          {it.facture.numero}
                          <div style={{ color: "#555" }}>{EUR(it.facture.total_ttc)} TTC</div>
                        </>
                      ) : (
                        <span style={{ color: "#555" }}>Pas de facture</span>
                      )}
                    </td>
                    <td style={{ padding: 6, color: it.comprehension === null ? "#555" : couleur(it.comprehension) }}>
                      {it.comprehension === null ? "n.m." : `${it.comprehension} %`}
                    </td>
                    <td style={{ padding: 6, color: couleur(it.surete.score), fontWeight: 600 }}>{it.surete.score} %</td>
                    <td style={{ padding: 6 }}>{it.envoi ? `Envoyé (simulé)` : it.facture ? "À valider" : "Sans suite"}</td>
                    <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                      {it.facture && !it.envoi && (
                        <button
                          type="button"
                          onClick={() => envoyer(it)}
                          style={{ padding: "6px 10px", background: "#15803d", color: "#fff", border: "none", borderRadius: 6, fontSize: 13 }}
                        >
                          Envoyer
                        </button>
                      )}
                      {it.facture && (
                        <button type="button" onClick={() => ouvrirPieceJointe(it)} style={{ padding: "6px 8px", marginLeft: 4, fontSize: 13 }}>
                          Ouvrir
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {actif && (
            <aside
              style={{
                width: 400,
                flexShrink: 0,
                position: "sticky",
                top: 16,
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                padding: 14,
                background: "#fff",
              }}
            >
              <div style={{ display: "flex", gap: 12 }}>
                <Jauge titre="Compréhension du vocal" valeur={actif.comprehension} />
                <Jauge titre="Sûreté de la facture" valeur={actif.surete.score} />
              </div>
              <ul style={{ fontSize: 12, paddingLeft: 18, margin: "8px 0" }}>
                {actif.surete.controles.map((c) => (
                  <li key={c.libelle} style={{ color: c.ok ? "#15803d" : "#b91c1c" }}>
                    {c.ok ? "OK" : "À vérifier"} : {c.libelle}
                  </li>
                ))}
              </ul>

              <div style={{ fontSize: 12, color: "#555", borderTop: "1px solid #eee", paddingTop: 8 }}>
                {actif.client.raison_sociale}, {actif.compte.duree_minutes} min
              </div>

              {quoi === "facture" && actif.facture ? (
                <iframe
                  title="Aperçu de la facture"
                  style={{ width: "100%", height: 300, border: "1px solid #ddd", borderRadius: 6, marginTop: 8 }}
                  srcDoc={htmlFacture(actif)}
                />
              ) : quoi === "mail" && actif.email ? (
                <div style={{ marginTop: 8, height: 300, overflow: "auto", border: "1px solid #ddd", borderRadius: 6, padding: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{actif.email.objet}</div>
                  <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, fontFamily: "inherit", margin: "8px 0 0" }}>{actif.email.corps}</pre>
                </div>
              ) : (
                <div style={{ marginTop: 8, height: 300, display: "flex", alignItems: "center", justifyContent: "center", color: "#555", fontSize: 13, border: "1px dashed #ddd", borderRadius: 6 }}>
                  Pas de facture pour ce scénario : survolez le site pour voir le message.
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </main>
  );
}

// Jauge horizontale : barre colorée et pourcentage. Null = non mesurée.
function Jauge({ titre, valeur }: { titre: string; valeur: number | null }) {
  return (
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 12, color: "#555" }}>{titre}</div>
      <div style={{ fontSize: 20, fontWeight: 600, color: valeur === null ? "#555" : couleur(valeur) }}>
        {valeur === null ? "Non mesurée" : `${valeur} %`}
      </div>
      <div style={{ height: 8, background: "#e5e7eb", borderRadius: 4, marginTop: 4 }}>
        {valeur !== null && <div style={{ width: `${valeur}%`, height: 8, background: couleur(valeur), borderRadius: 4 }} />}
      </div>
    </div>
  );
}
