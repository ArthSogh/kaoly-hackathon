"use client";

import { useEffect, useState } from "react";
import { lireBoite, marquerEnvoye, modifierBrouillon, CLE_BOITE, type Intervention } from "@/lib/boite";
import { renderFactureHtml } from "@/lib/invoice-template";
import { brouillonDepuis, champsModifies, montantLigne, totaux, versDevis, type Brouillon, type LigneEditable } from "@/lib/facture-edition";

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const DATE = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const couleur = (s: number) => (s >= 90 ? "#15803d" : s >= 70 ? "#b45309" : "#b91c1c");
const STATUT_LIBELLE: Record<string, string> = {
  terminee_facturable: "Terminée",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
  autre: "Autre",
};

// Brouillon d'une intervention : celui saisi ou pré-saisi, reconstruit si la ligne est ancienne.
function brouillonDe(it: Intervention): Brouillon | null {
  if (it.brouillon) return it.brouillon;
  if (!it.facture || !it.email) return null;
  return brouillonDepuis({
    numero: it.facture.numero,
    date: it.facture.date_facture.slice(0, 10),
    client: { raison: it.client.raison_sociale, adresse: it.client.adresse, reference: it.client.client_ref },
    lignes: it.devis.lignes,
    mail: it.email,
  });
}

function htmlFacture(b: Brouillon, it: Intervention): string {
  return renderFactureHtml({
    numero: b.numero,
    date: new Date(b.date),
    client: { raison: b.client.raison, adresse: b.client.adresse, reference: b.client.reference },
    contratId: it.client.contrat_id,
    interventionId: null,
    devis: versDevis(b),
    brouillon: false, // facture prête à être envoyée : le relecteur valide avant l'envoi
    emetteur: b.emetteur,
    tauxTva: b.tva_taux,
  });
}

export default function Gestion() {
  const [items, setItems] = useState<Intervention[]>([]);
  const [survol, setSurvol] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [original, setOriginal] = useState<Brouillon | null>(null);
  const [saisi, setSaisi] = useState<Brouillon | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const charger = () => setItems(lireBoite());
    charger();
    const surStockage = (e: StorageEvent) => {
      if (e.key === CLE_BOITE) charger();
    };
    window.addEventListener("storage", surStockage);
    return () => window.removeEventListener("storage", surStockage);
  }, []);

  function ouvrir(it: Intervention) {
    const b = brouillonDe(it);
    if (!b) return;
    setOuvert(it.id);
    setOriginal(b);
    setSaisi(structuredClone(b));
    setMessage("");
  }

  function fermer() {
    setOuvert(null);
    setSaisi(null);
    setOriginal(null);
  }

  function enregistrer() {
    if (!ouvert || !saisi || !original) return;
    const modifie = champsModifies(original, saisi);
    modifierBrouillon(ouvert, { ...saisi, modifie });
    setItems(lireBoite());
    setOriginal({ ...saisi, modifie });
    setSaisi({ ...saisi, modifie });
    setMessage(modifie.length ? `Enregistré. Champs modifiés à la main : ${modifie.join(", ")}.` : "Enregistré. Aucune modification par rapport à la pré-saisie.");
  }

  function envoyer(it: Intervention, b: Brouillon) {
    if (!b.client.destinataire.includes("@")) {
      setMessage("Adresse du destinataire invalide : impossible d'envoyer.");
      return;
    }
    if (ouvert === it.id && saisi) enregistrer();
    marquerEnvoye(it.id);
    setItems(lireBoite());
    setMessage(`Envoi simulé de la facture ${b.numero} à ${b.client.destinataire}. Aucun mail n'est parti : le branchement sur un service d'envoi reste à faire.`);
  }

  function majLigne(i: number, patch: Partial<LigneEditable>) {
    if (!saisi) return;
    setSaisi({ ...saisi, lignes: saisi.lignes.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  }

  // Modifier le montant recalcule le prix unitaire, pour que quantité et montant restent cohérents.
  function majMontant(i: number, montant: number) {
    if (!saisi) return;
    const l = saisi.lignes[i];
    majLigne(i, { prix_unitaire_ht: l.quantite > 0 ? Math.round((montant / l.quantite) * 100) / 100 : montant });
  }

  function majChamp(chemin: string, valeur: string | number) {
    if (!saisi) return;
    const copie = structuredClone(saisi) as unknown as Record<string, unknown>;
    const morceaux = chemin.split(".");
    let cible = copie as Record<string, unknown>;
    for (const m of morceaux.slice(0, -1)) cible = cible[m] as Record<string, unknown>;
    cible[morceaux[morceaux.length - 1]] = valeur;
    setSaisi(copie as unknown as Brouillon);
  }

  const survole = items.find((i) => i.id === survol) ?? null;
  const edite = items.find((i) => i.id === ouvert) ?? null;

  return (
    <main style={{ margin: "0 auto" }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Gestion des factures</h1>
      <p style={{ color: "#555", fontSize: 14, marginTop: 4 }}>
        Une ligne = une intervention. Survolez une ligne pour voir la facture, le mail et les jauges. Cliquez pour modifier tous les champs à la main.
      </p>
      {message && <p style={{ color: "#15803d", fontSize: 14, marginTop: 6 }}>{message}</p>}

      {items.length === 0 ? (
        <p style={{ marginTop: 24, color: "#555" }}>Aucun compte rendu reçu pour l&apos;instant. Envoyez-en un depuis l&apos;interface technicien.</p>
      ) : (
        <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginTop: 14 }}>
          <table style={{ flex: 1, minWidth: 0, borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #ccc" }}>
                <th style={{ padding: 6 }}>Reçu le</th>
                <th style={{ padding: 6 }}>Site</th>
                <th style={{ padding: 6 }}>Scénario</th>
                <th style={{ padding: 6 }}>Facture</th>
                <th style={{ padding: 6 }}>TTC</th>
                <th style={{ padding: 6 }}>Sûreté</th>
                <th style={{ padding: 6 }}>Statut</th>
                <th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const b = brouillonDe(it);
                const ttc = b ? totaux(b).ttc : null;
                const estOuvert = ouvert === it.id;
                return (
                  <tr
                    key={it.id}
                    onMouseEnter={() => setSurvol(it.id)}
                    onMouseLeave={() => setSurvol(null)}
                    onClick={() => (estOuvert ? fermer() : ouvrir(it))}
                    style={{ borderBottom: "1px solid #eee", background: estOuvert ? "#eef2ff" : "transparent", cursor: "pointer", verticalAlign: "top" }}
                  >
                    <td style={{ padding: 6, whiteSpace: "nowrap" }}>{DATE(it.date)}</td>
                    <td style={{ padding: 6 }}>{it.client.raison_sociale}</td>
                    <td style={{ padding: 6 }}>{STATUT_LIBELLE[it.statut] ?? it.statut}</td>
                    <td style={{ padding: 6 }}>{b ? b.numero : <span style={{ color: "#555" }}>Pas de facture</span>}</td>
                    <td style={{ padding: 6 }}>{ttc !== null ? EUR(ttc) : "-"}</td>
                    <td style={{ padding: 6, color: couleur(it.surete.score), fontWeight: 600 }}>{it.surete.score} %</td>
                    <td style={{ padding: 6 }}>{it.envoi ? "Envoyé (simulé)" : b ? "À valider" : "Sans suite"}</td>
                    <td style={{ padding: 6, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                      {b && !it.envoi && (
                        <button
                          type="button"
                          onClick={() => envoyer(it, b)}
                          style={{ padding: "6px 10px", background: "#15803d", color: "#fff", border: "none", borderRadius: 6, fontSize: 13 }}
                        >
                          Envoyer
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <aside style={{ width: 460, flexShrink: 0, position: "sticky", top: 12, maxHeight: "calc(100vh - 24px)", overflowY: "auto", border: "1px solid #cbd5e1", borderRadius: 10, padding: 12, background: "#fff" }}>
            {edite && saisi && original ? (
              <Editeur
                it={edite}
                saisi={saisi}
                modifies={champsModifies(original, saisi)}
                majChamp={majChamp}
                majLigne={majLigne}
                majMontant={majMontant}
                setSaisi={setSaisi}
                enregistrer={enregistrer}
                envoyer={() => envoyer(edite, saisi)}
                reinitialiser={() => setSaisi(structuredClone(original))}
                fermer={fermer}
              />
            ) : survole && brouillonDe(survole) ? (
              <Survol it={survole} b={brouillonDe(survole)!} envoyer={() => envoyer(survole, brouillonDe(survole)!)} />
            ) : (
              <p style={{ color: "#555", fontSize: 13, margin: 0 }}>Survolez une ligne pour voir la facture, le mail et les jauges. Cliquez pour modifier.</p>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}

// Au survol : jauges, facture, mail et bouton d'envoi, sans rien modifier.
function Survol({ it, b, envoyer }: { it: Intervention; b: Brouillon; envoyer: () => void }) {
  return (
    <div>
      <Jauges it={it} />
      <iframe title="Facture" style={{ width: "100%", height: 260, border: "1px solid #ddd", borderRadius: 6, marginTop: 8 }} srcDoc={htmlFacture(b, it)} />
      <div style={{ marginTop: 8, fontSize: 12, color: "#555" }}>Mail à {b.client.destinataire}</div>
      <div style={{ fontSize: 13, fontWeight: 600 }}>{b.mail.objet}</div>
      <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, fontFamily: "inherit", margin: "4px 0 0", maxHeight: 110, overflow: "auto" }}>{b.mail.corps}</pre>
      {!it.envoi && (
        <button type="button" onClick={envoyer} style={{ marginTop: 8, width: "100%", padding: 10, background: "#15803d", color: "#fff", border: "none", borderRadius: 6 }}>
          Envoyer le mail et la facture
        </button>
      )}
    </div>
  );
}

// Clic sur une ligne : tous les champs de la facture et du mail, modifiables à la main.
function Editeur(p: {
  it: Intervention;
  saisi: Brouillon;
  modifies: string[];
  majChamp: (chemin: string, valeur: string | number) => void;
  majLigne: (i: number, patch: Partial<LigneEditable>) => void;
  majMontant: (i: number, montant: number) => void;
  setSaisi: (b: Brouillon) => void;
  enregistrer: () => void;
  envoyer: () => void;
  reinitialiser: () => void;
  fermer: () => void;
}) {
  const s = p.saisi;
  const t = totaux(s);
  const champ = (label: string, valeur: string | number, onChange: (v: string) => void, type = "text", cle?: string) => (
    <label style={{ display: "block", fontSize: 12, marginTop: 6 }}>
      {label}
      {cle && p.modifies.includes(cle) && <span style={{ color: "#b45309", marginLeft: 6 }}>(modifié)</span>}
      <input
        type={type}
        step={type === "number" ? "0.01" : undefined}
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        style={{ display: "block", width: "100%", padding: 5, marginTop: 2, fontSize: 13, boxSizing: "border-box" }}
      />
    </label>
  );
  const titre = (t: string) => <div style={{ fontSize: 12, fontWeight: 600, marginTop: 12, borderTop: "1px solid #eee", paddingTop: 8 }}>{t}</div>;
  return (
    <div style={{ fontSize: 13 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>Édition : {s.numero}</strong>
        <button type="button" onClick={p.fermer} style={{ fontSize: 12, padding: "2px 8px" }}>Fermer</button>
      </div>
      <Jauges it={p.it} />

      {titre("Facture")}
      {champ("Numéro", s.numero, (v) => p.majChamp("numero", v), "text", "numero")}
      {champ("Date (AAAA-MM-JJ)", s.date, (v) => p.majChamp("date", v), "text", "date")}
      {champ("Taux de TVA (%)", s.tva_taux, (v) => p.majChamp("tva_taux", Number(v)), "number", "tva_taux")}

      {titre("Émetteur")}
      {champ("Raison sociale", s.emetteur.raison, (v) => p.majChamp("emetteur.raison", v), "text", "emetteur")}
      {champ("Adresse", s.emetteur.adresse, (v) => p.majChamp("emetteur.adresse", v))}
      {champ("SIRET", s.emetteur.siret, (v) => p.majChamp("emetteur.siret", v))}
      {champ("TVA intracommunautaire", s.emetteur.tva_intra, (v) => p.majChamp("emetteur.tva_intra", v))}
      {champ("Contact", s.emetteur.contact, (v) => p.majChamp("emetteur.contact", v))}

      {titre("Client et destinataire")}
      {champ("Raison sociale", s.client.raison, (v) => p.majChamp("client.raison", v), "text", "client")}
      {champ("Adresse", s.client.adresse, (v) => p.majChamp("client.adresse", v))}
      {champ("Référence client", s.client.reference, (v) => p.majChamp("client.reference", v))}
      {champ("E-mail du destinataire", s.client.destinataire, (v) => p.majChamp("client.destinataire", v))}

      {titre("Lignes de facture")}
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead>
          <tr style={{ textAlign: "left" }}>
            <th>Libellé</th>
            <th>Qté</th>
            <th>PU HT</th>
            <th>Montant HT</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {s.lignes.map((l, i) => (
            <tr key={i} style={{ verticalAlign: "top" }}>
              <td><input value={l.libelle} onChange={(e) => p.majLigne(i, { libelle: e.target.value })} style={{ width: "100%", fontSize: 12 }} /></td>
              <td><input type="number" step="0.5" value={l.quantite} onChange={(e) => p.majLigne(i, { quantite: Number(e.target.value) })} style={{ width: 52, fontSize: 12 }} /></td>
              <td><input type="number" step="0.01" value={l.prix_unitaire_ht} onChange={(e) => p.majLigne(i, { prix_unitaire_ht: Number(e.target.value) })} style={{ width: 72, fontSize: 12 }} /></td>
              <td><input type="number" step="0.01" value={montantLigne(l)} onChange={(e) => p.majMontant(i, Number(e.target.value))} style={{ width: 80, fontSize: 12 }} /></td>
              <td><button type="button" onClick={() => p.setSaisi({ ...s, lignes: s.lignes.filter((_, k) => k !== i) })} style={{ fontSize: 11 }}>x</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        onClick={() => p.setSaisi({ ...s, lignes: [...s.lignes, { libelle: "Ligne ajoutée", quantite: 1, prix_unitaire_ht: 0, motif: "Ajoutée à la main" }] })}
        style={{ marginTop: 6, fontSize: 12, padding: "2px 8px" }}
      >
        Ajouter une ligne
      </button>
      <div style={{ textAlign: "right", marginTop: 8, fontSize: 12 }}>
        HT {EUR(t.ht)} | TVA {EUR(t.tva)} | <strong>TTC {EUR(t.ttc)}</strong>
      </div>

      {titre("Mail")}
      {champ("Objet", s.mail.objet, (v) => p.majChamp("mail.objet", v), "text", "mail")}
      <label style={{ display: "block", fontSize: 12, marginTop: 6 }}>
        Message
        <textarea value={s.mail.corps} onChange={(e) => p.majChamp("mail.corps", e.target.value)} rows={8} style={{ display: "block", width: "100%", padding: 5, fontSize: 12, boxSizing: "border-box" }} />
      </label>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
        <button type="button" onClick={p.enregistrer} style={{ padding: "7px 10px", fontSize: 13 }}>Enregistrer</button>
        <button type="button" onClick={p.reinitialiser} style={{ padding: "7px 10px", fontSize: 13 }}>Revenir à la pré-saisie</button>
        {!p.it.envoi && (
          <button type="button" onClick={p.envoyer} style={{ padding: "7px 10px", fontSize: 13, background: "#15803d", color: "#fff", border: "none", borderRadius: 6 }}>
            Envoyer le mail et la facture
          </button>
        )}
      </div>
      {p.modifies.length > 0 && <div style={{ marginTop: 6, fontSize: 12, color: "#b45309" }}>Modifié à la main : {p.modifies.join(", ")}</div>}
    </div>
  );
}

function Jauges({ it }: { it: Intervention }) {
  return (
    <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
      <Jauge titre="Compréhension" valeur={it.comprehension} />
      <Jauge titre="Sûreté" valeur={it.surete.score} />
    </div>
  );
}

function Jauge({ titre, valeur }: { titre: string; valeur: number | null }) {
  return (
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 11, color: "#555" }}>{titre}</div>
      <div style={{ fontSize: 16, fontWeight: 600, color: valeur === null ? "#555" : couleur(valeur) }}>{valeur === null ? "Non mesurée" : `${valeur} %`}</div>
      <div style={{ height: 6, background: "#e5e7eb", borderRadius: 3, marginTop: 3 }}>
        {valeur !== null && <div style={{ width: `${valeur}%`, height: 6, background: couleur(valeur), borderRadius: 3 }} />}
      </div>
    </div>
  );
}
