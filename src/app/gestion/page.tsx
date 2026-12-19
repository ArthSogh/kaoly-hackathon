"use client";

import { useEffect, useState } from "react";
import { lireBoite, marquerEnvoye, CLE_BOITE, type Intervention } from "@/lib/boite";
import { renderFactureHtml } from "@/lib/invoice-template";
import { LIBELLE_CHAMP } from "@/lib/compte-rendu";

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const DATE = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const STATUT_LIBELLE: Record<string, string> = {
  terminee_facturable: "Terminée, facturable",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
  autre: "Autre",
};

const couleur = (s: number) => (s >= 90 ? "#15803d" : s >= 70 ? "#b45309" : "#b91c1c");

export default function Gestion() {
  const [items, setItems] = useState<Intervention[]>([]);
  const [survol, setSurvol] = useState<string | null>(null);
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
    setMessage(
      `Envoi simulé pour la facture ${it.facture?.numero}. Aucun mail n'est parti : le branchement sur un service d'envoi reste à faire.`,
    );
  }

  function ouvrirPieceJointe(it: Intervention) {
    if (!it.facture) return;
    const html = renderFactureHtml({
      numero: it.facture.numero,
      date: new Date(it.facture.date_facture),
      client: { raison: it.client.raison_sociale, adresse: it.client.adresse, reference: it.client.client_ref },
      contratId: it.client.contrat_id,
      interventionId: null,
      devis: it.devis,
      brouillon: true,
    });
    window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
  }

  const survole = items.find((i) => i.id === survol) ?? null;

  return (
    <main style={{ maxWidth: 1100 }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Gestion des factures</h1>
      <p style={{ color: "#555", marginTop: 4 }}>
        Les comptes rendus reçus des techniciens. Une ligne = une intervention, et une facture quand le scénario le demande. Survolez une ligne pour
        voir la facture et le mail, puis envoyez-les.
      </p>
      {message && <p style={{ color: "#15803d", marginTop: 8 }}>{message}</p>}

      {items.length === 0 ? (
        <p style={{ marginTop: 24, color: "#555" }}>Aucun compte rendu reçu pour l&apos;instant. Envoyez-en un depuis l&apos;interface technicien.</p>
      ) : (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 20, fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #ccc" }}>
              <th style={{ padding: 8 }}>Reçu le</th>
              <th style={{ padding: 8 }}>Site</th>
              <th style={{ padding: 8 }}>Scénario</th>
              <th style={{ padding: 8 }}>Facture</th>
              <th style={{ padding: 8 }}>Compréhension</th>
              <th style={{ padding: 8 }}>Sûreté</th>
              <th style={{ padding: 8 }}>Statut</th>
              <th style={{ padding: 8 }} />
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                onMouseEnter={() => setSurvol(it.id)}
                onMouseLeave={() => setSurvol(null)}
                style={{ borderBottom: "1px solid #eee", background: survol === it.id ? "#f5f7ff" : "transparent" }}
              >
                <td style={{ padding: 8 }}>{DATE(it.date)}</td>
                <td style={{ padding: 8 }}>{it.client.raison_sociale}</td>
                <td style={{ padding: 8 }}>{STATUT_LIBELLE[it.statut] ?? it.statut}</td>
                <td style={{ padding: 8 }}>
                  {it.facture ? (
                    <>
                      {it.facture.numero}
                      <div style={{ color: "#555" }}>{EUR(it.facture.total_ttc)} TTC</div>
                    </>
                  ) : (
                    <span style={{ color: "#555" }}>Pas de facture</span>
                  )}
                </td>
                <td style={{ padding: 8, color: it.comprehension === null ? "#555" : couleur(it.comprehension) }}>
                  {it.comprehension === null ? "Non mesurée" : `${it.comprehension} %`}
                </td>
                <td style={{ padding: 8, color: couleur(it.surete.score), fontWeight: 600 }}>{it.surete.score} %</td>
                <td style={{ padding: 8 }}>{it.envoi ? `Envoyé le ${DATE(it.envoi.date)} (simulé)` : it.facture ? "À valider" : "Sans suite"}</td>
                <td style={{ padding: 8, whiteSpace: "nowrap" }}>
                  {it.facture && !it.envoi && (
                    <button
                      type="button"
                      onClick={() => envoyer(it)}
                      style={{ padding: "8px 12px", background: "#15803d", color: "#fff", border: "none", borderRadius: 6 }}
                    >
                      Envoyer le mail et la facture
                    </button>
                  )}
                  {it.facture && (
                    <button type="button" onClick={() => ouvrirPieceJointe(it)} style={{ padding: "8px 10px", marginLeft: 6 }}>
                      Facture
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {survole && (
        <aside
          style={{
            position: "fixed",
            right: 24,
            top: 80,
            width: 460,
            maxHeight: "78vh",
            overflow: "auto",
            background: "#fff",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            padding: 16,
            boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
          }}
        >
          <div style={{ display: "flex", gap: 12 }}>
            <Jauge titre="Compréhension du vocal" valeur={survole.comprehension} />
            <Jauge titre="Sûreté de la facture" valeur={survole.surete.score} />
          </div>
          <ul style={{ fontSize: 12, paddingLeft: 18, margin: "10px 0" }}>
            {survole.surete.controles.map((c) => (
              <li key={c.libelle} style={{ color: c.ok ? "#15803d" : "#b91c1c" }}>
                {c.ok ? "OK" : "À vérifier"} : {c.libelle}
              </li>
            ))}
          </ul>

          {survole.facture && (
            <>
              <div style={{ fontSize: 13, color: "#555", marginTop: 8 }}>Facture (aperçu)</div>
              <iframe
                title="Aperçu de la facture"
                style={{ width: "100%", height: 300, border: "1px solid #ddd", borderRadius: 6 }}
                srcDoc={renderFactureHtml({
                  numero: survole.facture.numero,
                  date: new Date(survole.facture.date_facture),
                  client: { raison: survole.client.raison_sociale, adresse: survole.client.adresse, reference: survole.client.client_ref },
                  contratId: survole.client.contrat_id,
                  interventionId: null,
                  devis: survole.devis,
                  brouillon: true,
                })}
              />
            </>
          )}

          {survole.email && (
            <>
              <div style={{ fontSize: 13, color: "#555", marginTop: 10 }}>Mail qui sera envoyé</div>
              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{survole.email.objet}</div>
              <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, fontFamily: "inherit", margin: "6px 0 0" }}>{survole.email.corps}</pre>
            </>
          )}

          <div style={{ fontSize: 12, color: "#555", marginTop: 10 }}>
            {LIBELLE_CHAMP.lieu} : {survole.client.raison_sociale}, {survole.compte.duree_minutes} min
          </div>
        </aside>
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
