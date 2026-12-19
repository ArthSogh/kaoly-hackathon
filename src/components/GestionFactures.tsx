"use client";

// Gestion des factures : même interface pour /gestion et pour le back-office.
// Gauche : une ligne par intervention, clic pour tout modifier. Droite : mail (survol du site) ou facture A4 (survol ou ligne déroulée).
// Les données et les actions viennent de l'appelant : items, et onAction pour enregistrer, envoyer, relancer, payer.
import { Fragment, useEffect, useRef, useState, type ReactElement } from "react";
import { libelleCycle, type Intervention } from "@/lib/boite";
import { renderFactureHtml } from "@/lib/invoice-template";
import { brouillonDepuis, champsModifies, montantLigne, totaux, versDevis, type Brouillon, type LigneEditable } from "@/lib/facture-edition";

export type ActionFacture = "enregistrer" | "envoyer" | "relancer" | "paye" | "nettoyer_tout" | "nettoyer_payees" | "nettoyer_payees_relancees" | "annuler";

// Format A4 en pixels (96 dpi) : la facture entière est affichée, sans défilement.
const A4_L = 794;
const A4_H = 1123;

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const DATE = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Sûreté : rouge sous 78 %, jaune de 78 à 90 %, vert au-dessus.
const couleur = (s: number) => (s > 90 ? "#2f855a" : s >= 78 ? "#d69e00" : "#e40014");

// Démo : la sûreté est simulée, entre 72 et 100 %. Elle est tirée du dossier, donc stable d'un affichage à l'autre.
function sureteDemo(it: Intervention): number {
  let h = 2166136261;
  for (const c of `${it.id}|${it.date}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return 72 + ((h >>> 0) % 29);
}

// Brouillon d'une intervention : celui saisi ou pré-saisi, reconstruit si la ligne est ancienne.
export function brouillonDe(it: Intervention): Brouillon | null {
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

export default function GestionFactures({
  items,
  hauteurPx,
  onAction,
  annulable = false,
  miseEnAvant = null,
}: {
  items: Intervention[];
  hauteurPx: number;
  onAction: (id: string, action: ActionFacture, brouillon?: Brouillon) => void;
  annulable?: boolean; // vrai juste après un nettoyage : le bouton « Annuler » est proposé
  miseEnAvant?: string | null; // facture que l'agent vient de préparer : surlignée, avec son aperçu à droite
}) {
  const [survolLigne, setSurvolLigne] = useState<string | null>(null);
  const [survolMail, setSurvolMail] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [original, setOriginal] = useState<Brouillon | null>(null);
  const [saisi, setSaisi] = useState<Brouillon | null>(null);
  const [message, setMessage] = useState("");
  const [urlMail, setUrlMail] = useState(""); // script Google d'envoi (docs/envoi-mail.gs), gardé dans ce navigateur
  const [menu, setMenu] = useState(false);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  useEffect(() => setUrlMail(localStorage.getItem("mail-webhook") ?? ""), []);
  function configurerEnvoi() {
    const saisie = window.prompt("URL du script Google d'envoi (finit par /exec). Laisser vide pour un envoi simulé.", urlMail);
    if (saisie === null) return;
    localStorage.setItem("mail-webhook", saisie.trim());
    setUrlMail(saisie.trim());
  }
  const [zoom, setZoom] = useState(0.6);

  // Zoom de la facture A4 : d'après la largeur réelle du panneau de droite (et non celle de la fenêtre).
  const panneauDroite = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panneauDroite.current;
    if (!el) return;
    const ajuster = () => {
      const largeur = el.clientWidth - 24;
      const hauteur = el.clientHeight - 24;
      setZoom(Math.max(0.3, Math.min(1, hauteur / A4_H, largeur / A4_L)));
    };
    ajuster();
    const observateur = new ResizeObserver(ajuster);
    observateur.observe(el);
    return () => observateur.disconnect();
  }, [hauteurPx]);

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
    onAction(ouvert, "enregistrer", { ...saisi, modifie });
    setOriginal({ ...saisi, modifie });
    setSaisi({ ...saisi, modifie });
    setMessage(modifie.length ? `Enregistré. Champs modifiés à la main : ${modifie.join(", ")}.` : "Enregistré. Aucune modification par rapport à la pré-saisie.");
  }

  async function envoyer(it: Intervention, b: Brouillon) {
    if (envoiEnCours) return;
    if (!b.client.destinataire.includes("@")) {
      setMessage("Adresse du destinataire invalide : impossible d'envoyer.");
      return;
    }
    if (ouvert === it.id && saisi) enregistrer();
    setEnvoiEnCours(true);
    setMessage("Envoi en cours…");
    try {
      const res = await fetch("/api/demo/envoyer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlMail, numero: b.numero, destinataire: b.client.destinataire, objet: b.mail.objet, corps: b.mail.corps, html: htmlFacture(b, it) }),
      });
      if (res.status === 501) {
        onAction(it.id, "envoyer");
        setMessage(`Envoi simulé de la facture ${b.numero} : aucun mail n'est parti. « Configurer l'envoi des mails » pour un envoi réel.`);
      } else if (res.ok) {
        onAction(it.id, "envoyer");
        setMessage(`Mail parti dans votre boîte avec la facture ${b.numero} en PDF (destinataire prévu : ${b.client.destinataire}).`);
      } else {
        setMessage(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Le mail n'est pas parti.");
      }
    } catch {
      setMessage("Le mail n'est pas parti : réseau indisponible.");
    } finally {
      setEnvoiEnCours(false);
    }
  }

  function relancer(it: Intervention) {
    onAction(it.id, "relancer");
    setMessage(`Relance envoyée (simulée) pour ${it.client.raison_sociale}. Aucun mail n'est parti.`);
  }

  function paiementRecu(it: Intervention) {
    onAction(it.id, "paye");
    setMessage(`Paiement enregistré pour ${it.client.raison_sociale}.`);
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

  // Ce qui s'affiche à droite : mail (survol du site) > facture de la ligne déroulée > facture survolée > rien.
  let droite: ReactElement | null = null;
  const itMail = items.find((i) => i.id === survolMail);
  const itFacture = items.find((i) => i.id === (ouvert ?? survolLigne ?? miseEnAvant));
  if (itMail && brouillonDe(itMail)) {
    const b = brouillonDe(itMail)!;
    droite = (
      <div style={{ width: "100%", maxWidth: 560, border: "1px solid #e5e8ed", borderRadius: 10, padding: 16, background: "#fff" }}>
        <div style={{ fontSize: 12, color: "#6b7280" }}>Mail à {b.client.destinataire}</div>
        <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>{b.mail.objet}</div>
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 13, fontFamily: "inherit", marginTop: 10 }}>{b.mail.corps}</pre>
      </div>
    );
  } else if (itFacture) {
    const b = ouvert === itFacture.id && saisi ? saisi : brouillonDe(itFacture);
    if (b) {
      droite = (
        <div style={{ width: A4_L * zoom, height: A4_H * zoom, position: "relative" }}>
          <iframe
            title="Facture A4"
            srcDoc={htmlFacture(b, itFacture)}
            style={{ width: A4_L, height: A4_H, border: "none", background: "#fff", transform: `scale(${zoom})`, transformOrigin: "top left", position: "absolute", top: 0, left: 0, boxShadow: "0 2px 10px rgba(0,0,0,0.12)" }}
          />
        </div>
      );
    }
  }

  return (
    <div data-factures style={{ display: "flex", height: hauteurPx, overflow: "hidden", margin: 0, border: "1px solid #e5e8ed", borderRadius: 16, background: "#fff", boxShadow: "0 20px 40px -30px rgba(22,58,131,0.45)", scrollMarginTop: 80 }}>
      <section style={{ width: "56%", height: hauteurPx, overflowY: "auto", overflowX: "auto", padding: "16px 14px", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: 0, marginRight: "auto" }}>Factures</h1>
          {annulable && (
            <button type="button" onClick={() => onAction("", "annuler")} style={{ padding: "4px 10px", background: "#146aff", color: "#fff", border: "none", borderRadius: 999, fontSize: 11, cursor: "pointer" }}>
              Annuler
            </button>
          )}
          <div
            className="menu"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setMenu(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setMenu(false);
            }}
          >
            <button type="button" aria-label="Autres actions" aria-expanded={menu} onClick={() => setMenu(!menu)} style={{ width: 34, height: 30, background: "#fff", border: "1px solid #e5e8ed", cursor: "pointer", fontSize: 16 }}>
              ⋯
            </button>
            {menu && (
              <div className="menu-liste">
                {(
                  [
                    ["Nettoyer les payées", () => onAction("", "nettoyer_payees")],
                    ["Nettoyer les payées et relancées", () => onAction("", "nettoyer_payees_relancees")],
                    ["Nettoyer tout", () => onAction("", "nettoyer_tout")],
                    [urlMail ? "Envoi réel activé" : "Configurer l'envoi des mails", configurerEnvoi],
                  ] as [string, () => void][]
                ).map(([nom, agir]) => (
                  <button
                    key={nom}
                    type="button"
                    // Safari ne donne pas le focus au clic : on l'empêche de quitter le bouton « ⋯ » avant l'action.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setMenu(false);
                      agir();
                    }}
                    style={{ color: nom === "Nettoyer tout" ? "#e40014" : "#1e2939" }}
                  >
                    {nom}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {message && <p style={{ color: /pas parti|invalide/.test(message) ? "#e40014" : "#2f855a", fontSize: 13, marginTop: 6 }}>{message}</p>}

        {items.length === 0 ? (
          <p style={{ marginTop: 24, color: "#6b7280" }}>Aucun compte rendu reçu pour l&apos;instant. Envoyez-en un depuis l&apos;interface technicien.</p>
        ) : (
          <table style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 13, marginTop: 12 }}>
            <colgroup>
              {["31%", "23%", "20%", "10%", "16%"].map((w, k) => (
                <col key={k} style={{ width: w }} />
              ))}
            </colgroup>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e8ed", fontSize: 11, color: "#6b7280", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                <th style={{ padding: "6px 8px", fontWeight: 600 }}>Site</th>
                <th style={{ padding: "6px 8px", fontWeight: 600 }}>Statut</th>
                <th style={{ padding: "6px 8px", fontWeight: 600 }}>Facture</th>
                <th style={{ padding: "6px 8px", fontWeight: 600 }}>Sûreté</th>
                <th style={{ padding: "6px 8px" }} />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const b = brouillonDe(it);
                const estOuvert = ouvert === it.id;
                const cellule = { padding: "8px", overflow: "hidden" as const };
                const coupe = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const };
                const petit = { ...coupe, fontSize: 11, color: "#6b7280", marginTop: 2 };
                const bouton = (fond: string) => ({ width: "100%", padding: "5px 6px", background: fond, color: "#fff", border: "none", borderRadius: 999, fontSize: 11, fontWeight: 600, cursor: "pointer", ...coupe });
                return (
                  <Fragment key={it.id}>
                    <tr
                      data-facture={it.id}
                      className="ligne-facture"
                      onMouseEnter={() => setSurvolLigne(it.id)}
                      onMouseLeave={() => setSurvolLigne(null)}
                      onClick={() => (estOuvert ? fermer() : ouvrir(it))}
                      style={{ borderBottom: estOuvert ? "none" : "1px solid #eef1f5", background: estOuvert || miseEnAvant === it.id ? "#eff5ff" : undefined, cursor: "pointer", verticalAlign: "top" }}
                    >
                      <td style={cellule}>
                        <div
                          title={it.client.raison_sociale}
                          style={{ ...coupe, fontWeight: 600, textDecoration: "underline dotted #9ca3af" }}
                          onMouseEnter={(e) => {
                            e.stopPropagation();
                            setSurvolMail(it.id);
                          }}
                          onMouseLeave={() => setSurvolMail(null)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {it.client.raison_sociale}
                        </div>
                        <div style={petit}>Reçu le {new Date(it.date).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div>
                      </td>
                      <td style={cellule}>
                        <Pastille it={it} />
                        {it.cycle && <div style={petit}>{DATE(it.cycle.maj)}</div>}
                      </td>
                      <td style={cellule}>
                        <div style={{ ...coupe, fontWeight: 600 }}>{b ? EUR(totaux(b).ttc) : "-"}</div>
                        <div style={petit} title={b?.numero}>{b ? b.numero : "Pas de facture"}</div>
                      </td>
                      <td style={{ ...cellule, color: couleur(sureteDemo(it)), fontWeight: 600 }}>
                        {sureteDemo(it)} %
                        <div style={{ width: "100%", height: 4, background: "#e5e8ed", borderRadius: 10, marginTop: 4 }}>
                          <div style={{ width: `${sureteDemo(it)}%`, height: 4, background: couleur(sureteDemo(it)), borderRadius: 10 }} />
                        </div>
                      </td>
                      <td style={cellule} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          {b && !it.envoi && (
                            <button type="button" onClick={() => envoyer(it, b)} style={bouton("#2f855a")}>
                              Envoyer
                            </button>
                          )}
                          {b && it.envoi && it.cycle?.etat !== "payee" && (
                            <>
                              <button type="button" onClick={() => relancer(it)} style={bouton("#b7791f")}>
                                Relancer
                              </button>
                              <button type="button" onClick={() => paiementRecu(it)} style={bouton("#146aff")}>
                                Payée
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {estOuvert && saisi && original && (
                      <tr style={{ borderBottom: "1px solid #e5e8ed" }}>
                        <td colSpan={5} style={{ padding: "4px 6px 12px", background: "#f9fafb" }}>
                          <Editeur
                            it={it}
                            saisi={saisi}
                            modifies={champsModifies(original, saisi)}
                            majChamp={majChamp}
                            majLigne={majLigne}
                            majMontant={majMontant}
                            setSaisi={setSaisi}
                            enregistrer={enregistrer}
                            envoyer={() => envoyer(it, saisi)}
                            reinitialiser={() => setSaisi(structuredClone(original))}
                            fermer={fermer}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section ref={panneauDroite} data-apercu style={{ width: "44%", height: hauteurPx, overflow: "hidden", borderLeft: "1px solid #e5e8ed", background: "#f9fafb", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 12, boxSizing: "border-box" }}>
        {droite}
      </section>
    </div>
  );
}

// Clic sur une ligne : tous les champs de la facture et du mail, pré-saisis et modifiables à la main.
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
    <label style={{ display: "block", fontSize: 11, marginTop: 5 }}>
      {label}
      {cle && p.modifies.includes(cle) && <span style={{ color: "#b7791f", marginLeft: 6 }}>(modifié)</span>}
      <input
        type={type}
        step={type === "number" ? "0.01" : undefined}
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        style={{ display: "block", width: "100%", padding: 4, marginTop: 2, fontSize: 12, boxSizing: "border-box" }}
      />
    </label>
  );
  const titre = (t: string) => <div style={{ fontSize: 12, fontWeight: 600, marginTop: 10, borderTop: "1px solid #e5e8ed", paddingTop: 6 }}>{t}</div>;
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <Jauge titre="Sûreté" valeur={sureteDemo(p.it)} />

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
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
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
              <td><input value={l.libelle} onChange={(e) => p.majLigne(i, { libelle: e.target.value })} style={{ width: "100%", fontSize: 11 }} /></td>
              <td><input type="number" step="0.5" value={l.quantite} onChange={(e) => p.majLigne(i, { quantite: Number(e.target.value) })} style={{ width: 46, fontSize: 11 }} /></td>
              <td><input type="number" step="0.01" value={l.prix_unitaire_ht} onChange={(e) => p.majLigne(i, { prix_unitaire_ht: Number(e.target.value) })} style={{ width: 68, fontSize: 11 }} /></td>
              <td><input type="number" step="0.01" value={montantLigne(l)} onChange={(e) => p.majMontant(i, Number(e.target.value))} style={{ width: 76, fontSize: 11 }} /></td>
              <td><button type="button" onClick={() => p.setSaisi({ ...s, lignes: s.lignes.filter((_, k) => k !== i) })} style={{ fontSize: 10 }}>x</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => p.setSaisi({ ...s, lignes: [...s.lignes, { libelle: "Ligne ajoutée", quantite: 1, prix_unitaire_ht: 0, motif: "Ajoutée à la main" }] })} style={{ marginTop: 4, fontSize: 11, padding: "2px 8px" }}>
        Ajouter une ligne
      </button>
      <div style={{ textAlign: "right", marginTop: 6, fontSize: 12 }}>
        HT {EUR(t.ht)} | TVA {EUR(t.tva)} | <strong>TTC {EUR(t.ttc)}</strong>
      </div>

      {titre("Mail (pré-saisi avec le mail initial)")}
      {champ("Objet", s.mail.objet, (v) => p.majChamp("mail.objet", v), "text", "mail")}
      <label style={{ display: "block", fontSize: 11, marginTop: 5 }}>
        Message
        <textarea value={s.mail.corps} onChange={(e) => p.majChamp("mail.corps", e.target.value)} rows={7} style={{ display: "block", width: "100%", padding: 4, fontSize: 12, boxSizing: "border-box" }} />
      </label>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" onClick={p.enregistrer} style={{ padding: "6px 10px", fontSize: 12 }}>Enregistrer</button>
        <button type="button" onClick={p.reinitialiser} style={{ padding: "6px 10px", fontSize: 12 }}>Revenir à la pré-saisie</button>
        {!p.it.envoi && (
          <button type="button" onClick={p.envoyer} style={{ padding: "6px 10px", fontSize: 12, background: "#2f855a", color: "#fff", border: "none", borderRadius: 10 }}>
            Envoyer le mail et la facture
          </button>
        )}
      </div>
      {p.modifies.length > 0 && <div style={{ marginTop: 6, fontSize: 11, color: "#b7791f" }}>Modifié à la main : {p.modifies.join(", ")}</div>}
    </div>
  );
}

// Statut de la facture en pastille colorée : à valider, envoyée, relancée, payée.
function Pastille({ it }: { it: Intervention }) {
  const libelle = libelleCycle(it);
  const style = libelle === "Payée"
    ? { fond: "#e3f4ea", texte: "#256b48", point: "#2f855a" }
    : libelle.startsWith("Relance")
      ? { fond: "#fdf3dc", texte: "#8a5a14", point: "#b7791f" }
      : libelle === "Envoyée"
        ? { fond: "#eff5ff", texte: "#0f55d1", point: "#146aff" }
        : { fond: "#f0f2f5", texte: "#4d5761", point: "#9ca3af" };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", boxSizing: "border-box", padding: "2px 10px", borderRadius: 999, background: style.fond, color: style.texte, fontSize: 11, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden" }} title={libelle}>
      <span style={{ flex: "none", width: 6, height: 6, borderRadius: 999, background: style.point }} />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{libelle}</span>
    </span>
  );
}

function Jauge({ titre, valeur }: { titre: string; valeur: number }) {
  return (
    <div style={{ width: 130 }}>
      <div style={{ fontSize: 11, color: "#6b7280" }}>{titre}</div>
      <div style={{ fontSize: 15, fontWeight: 600, color: couleur(valeur) }}>{valeur} %</div>
      <div style={{ height: 6, background: "#e5e8ed", borderRadius: 10, marginTop: 3 }}>
        <div style={{ width: `${valeur}%`, height: 6, background: couleur(valeur), borderRadius: 10 }} />
      </div>
    </div>
  );
}
