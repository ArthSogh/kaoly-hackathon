"use client";

import { useEffect, useRef, useState } from "react";
import clientsJson from "@/demo-data/clients.json";
import stockJson from "@/demo-data/stock.json";
import type { ResultatPostIntervention, Stock } from "@/lib/post-intervention";
import { renderFactureHtml } from "@/lib/invoice-template";

type Reponse = ResultatPostIntervention & {
  client: { client_ref: string; raison_sociale: string; adresse: string; region: string; formule: string | null; contrat_id: string | null };
  localisation: { latitude: number; longitude: number } | null;
  comprehension: number | null; // compréhension de la dictée, en %, null si texte saisi
  email: { objet: string; corps: string } | null;
};

// Couleur d'un score : vert, orange, rouge.
const couleurScore = (s: number) => (s >= 90 ? "#15803d" : s >= 70 ? "#b45309" : "#b91c1c");

const CLIENTS = clientsJson as { client_ref: string; raison_sociale: string; ville: string; contrat: { formule: string } | null }[];
const CLE_STOCK = "brevane-stock";

// Scénarios préparés pour la démo, à dicter ou à coller si le micro ne répond pas.
const SCENARIOS: { titre: string; client: string; texte: string }[] = [
  {
    titre: "Contrat Confort, pièce posée",
    client: CLIENTS.find((c) => c.contrat?.formule === "Confort")?.client_ref ?? "",
    texte:
      "Intervention terminée. J'ai remplacé le condensateur de démarrage, référence CONDO-UNI-100, et une sonde NTC SONDE-UNI-100. Ça a pris une heure et demie sur place. Tout fonctionne.",
  },
  {
    titre: "Hors contrat, pièce manquante",
    client: CLIENTS.find((c) => !c.contrat)?.client_ref ?? "",
    texte:
      "Je n'ai pas pu finir. Il faut un moteur de ventilateur évaporateur EC, je ne l'avais pas dans le camion. Il faudra revenir. J'ai passé 40 minutes.",
  },
  {
    titre: "Client absent",
    client: CLIENTS.find((c) => !c.contrat)?.client_ref ?? "",
    texte: "Client absent, personne n'a ouvert. Je repasse plus tard.",
  },
];

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export default function Terrain() {
  const [clientRef, setClientRef] = useState(CLIENTS[0]?.client_ref ?? "");
  const [texte, setTexte] = useState("");
  const [enregistrement, setEnregistrement] = useState(false);
  const [micDispo, setMicDispo] = useState(true);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState("");
  const [resultat, setResultat] = useState<Reponse | null>(null);
  const [visiteRetour, setVisiteRetour] = useState(false);
  const [samedi, setSamedi] = useState(false);
  const [stock, setStock] = useState<Stock>(stockJson as Stock);
  const [confiance, setConfiance] = useState<number | null>(null); // confiance moyenne de la dictée (0 à 1)
  const [objet, setObjet] = useState("");
  const [corps, setCorps] = useState("");
  const [valide, setValide] = useState(false);
  const reconnaissance = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    const sauve = localStorage.getItem(CLE_STOCK);
    if (sauve) setStock(JSON.parse(sauve));
    const SR = (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown });
    if (!SR.SpeechRecognition && !SR.webkitSpeechRecognition) setMicDispo(false);
  }, []);

  function demarrerVocal() {
    const W = window as unknown as {
      SpeechRecognition?: new () => SpeechRec;
      webkitSpeechRecognition?: new () => SpeechRec;
    };
    const Classe = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Classe) return;
    const r = new Classe();
    r.lang = "fr-FR";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e: SpeechEvent) => {
      const morceaux: string[] = [];
      const confs: number[] = [];
      for (let i = 0; i < e.results.length; i++) {
        morceaux.push(e.results[i][0].transcript);
        if (e.results[i][0].confidence > 0) confs.push(e.results[i][0].confidence);
      }
      setTexte((t) => (t ? t + " " : "") + morceaux.join(" ").trim());
      if (confs.length) setConfiance(confs.reduce((s, x) => s + x, 0) / confs.length);
    };
    r.onerror = () => setEnregistrement(false);
    r.onend = () => setEnregistrement(false);
    r.start();
    reconnaissance.current = r;
    setEnregistrement(true);
  }

  function arreterVocal() {
    reconnaissance.current?.stop();
    setEnregistrement(false);
  }

  function position(): Promise<{ latitude: number; longitude: number } | null> {
    return new Promise((ok) => {
      if (!navigator.geolocation) return ok(null);
      navigator.geolocation.getCurrentPosition(
        (p) => ok({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => ok(null),
        { timeout: 4000 },
      );
    });
  }

  async function envoyer() {
    setErreur("");
    setResultat(null);
    setValide(false);
    if (!texte.trim()) return setErreur("Dictez ou tapez le compte rendu avant d'envoyer.");
    setChargement(true);
    try {
      const loc = await position();
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: texte,
          client_ref: clientRef,
          stock,
          visite_de_retour: visiteRetour,
          samedi_ou_astreinte: samedi,
          confiance_dictee: confiance,
          ...(loc ?? {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur inconnue");
      setResultat(data);
      setObjet(data.email?.objet ?? "");
      setCorps(data.email?.corps ?? "");
      // Le stock est mis à jour côté navigateur (prototype : pas de base de données).
      setStock(data.stock.stockApres);
      localStorage.setItem(CLE_STOCK, JSON.stringify(data.stock.stockApres));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
    } finally {
      setChargement(false);
    }
  }

  function reinitialiserStock() {
    localStorage.removeItem(CLE_STOCK);
    setStock(stockJson as Stock);
  }

  return (
    <main style={{ maxWidth: 720 }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Compte rendu après intervention</h1>
      <p style={{ color: "#555", marginTop: 4 }}>
        Dictez ce qui s&apos;est passé. Le bouton vocal est prévu pour être branché sur WhatsApp : en prototype, il fonctionne ici directement.
      </p>

      <label style={{ display: "block", marginTop: 16 }}>
        Client
        <select value={clientRef} onChange={(e) => setClientRef(e.target.value)} style={{ display: "block", width: "100%", padding: 10, marginTop: 4 }}>
          {CLIENTS.map((c) => (
            <option key={c.client_ref} value={c.client_ref}>
              {c.raison_sociale} ({c.contrat ? `contrat ${c.contrat.formule}` : "hors contrat"})
            </option>
          ))}
        </select>
      </label>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        {SCENARIOS.map((s) => (
          <button
            key={s.titre}
            type="button"
            onClick={() => {
              setClientRef(s.client);
              setTexte(s.texte);
            }}
            style={{ padding: "8px 12px" }}
          >
            Scénario : {s.titre}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
        <button
          type="button"
          onClick={enregistrement ? arreterVocal : demarrerVocal}
          disabled={!micDispo}
          style={{
            padding: "14px 22px",
            fontSize: 16,
            background: enregistrement ? "#b91c1c" : "#1d4ed8",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            cursor: micDispo ? "pointer" : "not-allowed",
          }}
        >
          {enregistrement ? "Arrêter l'enregistrement" : "Dicter le compte rendu"}
        </button>
        {!micDispo && <span style={{ color: "#555" }}>Micro non disponible dans ce navigateur : tapez le texte ci-dessous.</span>}
      </div>

      <label style={{ display: "block", marginTop: 16 }}>
        Compte rendu
        <textarea
          value={texte}
          onChange={(e) => {
            setTexte(e.target.value);
            setConfiance(null); // texte modifié à la main : la confiance de la dictée ne s'applique plus
          }}
          rows={5}
          style={{ display: "block", width: "100%", padding: 10, marginTop: 4 }}
        />
      </label>

      <div style={{ display: "flex", gap: 20, marginTop: 12, flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={visiteRetour} onChange={(e) => setVisiteRetour(e.target.checked)} />
          Visite de retour déjà planifiée
        </label>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={samedi} onChange={(e) => setSamedi(e.target.checked)} />
          Samedi ou astreinte (+50 % sur la main-d&apos;œuvre)
        </label>
      </div>

      <button type="button" onClick={envoyer} disabled={chargement} style={{ marginTop: 12, padding: "12px 20px", fontSize: 16 }}>
        {chargement ? "Analyse en cours…" : "Envoyer le compte rendu"}
      </button>

      {erreur && <p style={{ color: "crimson", marginTop: 12 }}>{erreur}</p>}

      {resultat && (
        <Resultats
          r={resultat}
          objet={objet}
          setObjet={setObjet}
          corps={corps}
          setCorps={setCorps}
          valide={valide}
          setValide={setValide}
        />
      )}

      <details style={{ marginTop: 32, color: "#555" }}>
        <summary>Stock du prototype</summary>
        <p>Le stock est gardé dans ce navigateur. Il part de l&apos;export de l&apos;entreprise.</p>
        <button type="button" onClick={reinitialiserStock}>Réinitialiser le stock</button>
        <p style={{ fontSize: 13 }}>{stock.length} références suivies.</p>
      </details>
    </main>
  );
}

// Aperçu de la facture dans un nouvel onglet, prêt à imprimer en PDF. Rien n'est envoyé.
function apercuFacture(r: Reponse) {
  if (!r.facture) return;
  const date = new Date(r.facture.date_facture);
  const html = renderFactureHtml({
    numero: r.facture.numero,
    date,
    client: { raison: r.client.raison_sociale, adresse: r.client.adresse, reference: r.client.client_ref },
    contratId: r.client.contrat_id,
    interventionId: null,
    devis: r.devis,
    brouillon: true,
  });
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  window.open(url, "_blank");
}

// Valide le mail et la facture en un clic : ouvre l'aperçu imprimable et un brouillon dans la messagerie.
// Rien n'est envoyé : le relecteur joint le PDF et envoie lui-même.
function validerEtPreparer(r: Reponse, objet: string, corps: string, setValide: (v: boolean) => void) {
  setValide(true);
  apercuFacture(r);
  window.location.href = `mailto:?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(corps)}`;
}

function Resultats({
  r,
  objet,
  setObjet,
  corps,
  setCorps,
  valide,
  setValide,
}: {
  r: Reponse;
  objet: string;
  setObjet: (v: string) => void;
  corps: string;
  setCorps: (v: string) => void;
  valide: boolean;
  setValide: (v: boolean) => void;
}) {
  const sousSeuil = r.stock.changements.filter((c) => c.sous_seuil);
  return (
    <section style={{ marginTop: 24, borderTop: "1px solid #ddd", paddingTop: 16 }}>
      <h2 style={{ fontSize: 18, fontWeight: 500 }}>Résultat</h2>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "8px 0 4px" }}>
        <div style={{ border: "1px solid #ddd", borderRadius: 8, padding: "8px 12px", minWidth: 220 }}>
          <div style={{ fontSize: 13, color: "#555" }}>Compréhension du vocal</div>
          {r.comprehension === null ? (
            <div style={{ fontSize: 22, color: "#555" }}>Non mesurée</div>
          ) : (
            <div style={{ fontSize: 22, fontWeight: 600, color: couleurScore(r.comprehension) }}>{r.comprehension} %</div>
          )}
          <div style={{ fontSize: 12, color: "#555" }}>
            {r.comprehension === null ? "Texte saisi au clavier : pas de score de reconnaissance." : "Confiance de la reconnaissance vocale. Relisez si le score est bas."}
          </div>
        </div>
        <div style={{ border: "1px solid #ddd", borderRadius: 8, padding: "8px 12px", minWidth: 220 }}>
          <div style={{ fontSize: 13, color: "#555" }}>Sûreté de la facture</div>
          <div style={{ fontSize: 22, fontWeight: 600, color: couleurScore(r.surete.score) }}>{r.surete.score} %</div>
          <div style={{ fontSize: 12, color: "#555" }}>
            {r.surete.controles.filter((c) => c.ok).length} contrôles sur {r.surete.controles.length} passés.
          </div>
        </div>
      </div>
      <ul style={{ fontSize: 13, margin: "4px 0 0", paddingLeft: 18 }}>
        {r.surete.controles.map((c) => (
          <li key={c.libelle} style={{ color: c.ok ? "#15803d" : "#b91c1c" }}>
            {c.ok ? "OK" : "À vérifier"} : {c.libelle}, <span style={{ color: "#555" }}>{c.detail}</span>
          </li>
        ))}
      </ul>
      <p>
        <strong>Statut :</strong> {r.feedback.statut.replaceAll("_", " ")}, <strong>durée :</strong> {r.feedback.duree_minutes} min, <strong>site :</strong> {r.client.region}
      </p>
      <p style={{ color: "#444" }}>{r.suite}</p>
      {r.feedback.notes && <p style={{ fontStyle: "italic", color: "#444" }}>{r.feedback.notes}</p>}

      <h3 style={{ fontSize: 16, fontWeight: 500, marginTop: 20 }}>Devis (calcul des règles)</h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "1px solid #ccc" }}>
            <th>Ligne</th>
            <th>Montant HT</th>
            <th>Pourquoi</th>
          </tr>
        </thead>
        <tbody>
          {r.devis.lignes.map((l, i) => (
            <tr key={i} style={{ borderBottom: "1px solid #eee", verticalAlign: "top" }}>
              <td>{l.libelle}</td>
              <td>{EUR(l.total_ht)}</td>
              <td style={{ color: "#555" }}>{l.motif}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ textAlign: "right" }}>
        Total HT {EUR(r.devis.total_ht)}, TVA {EUR(r.devis.tva)}, <strong>TTC {EUR(r.devis.total_ttc)}</strong>
      </p>

      {r.facture ? (
        <div style={{ border: "1px dashed #b45309", padding: 12, borderRadius: 8, marginTop: 12 }}>
          <strong>Facture (brouillon, non envoyée)</strong>
          <div style={{ fontSize: 13, color: "#555" }}>
            {r.facture.numero}, {r.facture.client}
          </div>
          <div style={{ fontSize: 13, color: "#555" }}>{r.facture.statut}</div>
          <button type="button" onClick={() => apercuFacture(r)} style={{ marginTop: 8, padding: "6px 12px" }}>
            Ouvrir l&apos;aperçu imprimable
          </button>
        </div>
      ) : (
        <p style={{ color: "#555" }}>Pas de facture pour ce statut.</p>
      )}

      {r.facture && r.email && (
        <div style={{ border: "1px solid #1d4ed8", padding: 12, borderRadius: 8, marginTop: 12 }}>
          <strong>Mail d&apos;envoi (brouillon, relecture humaine)</strong>
          <p style={{ fontSize: 13, color: "#555", margin: "4px 0 8px" }}>
            Relisez, puis validez en un clic : l&apos;aperçu de la facture s&apos;ouvre et le mail part dans votre messagerie avec le texte prérempli.
            Joignez le PDF et envoyez-le vous-même. Rien n&apos;est envoyé par l&apos;application.
          </p>
          <label style={{ display: "block", fontSize: 13 }}>
            Objet
            <input value={objet} onChange={(e) => setObjet(e.target.value)} style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }} />
          </label>
          <label style={{ display: "block", fontSize: 13, marginTop: 8 }}>
            Message
            <textarea value={corps} onChange={(e) => setCorps(e.target.value)} rows={10} style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }} />
          </label>
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => validerEtPreparer(r, objet, corps, setValide)}
              style={{ padding: "10px 16px", background: "#15803d", color: "#fff", border: "none", borderRadius: 6, fontSize: 15 }}
            >
              Valider le mail et la facture
            </button>
            {valide && <span style={{ color: "#15803d", fontSize: 14 }}>Validé : mail prêt dans votre messagerie, PDF à joindre.</span>}
          </div>
        </div>
      )}

      <h3 style={{ fontSize: 16, fontWeight: 500, marginTop: 20 }}>Stock</h3>
      {r.stock.changements.length === 0 ? (
        <p style={{ color: "#555" }}>Aucune pièce posée.</p>
      ) : (
        <ul>
          {r.stock.changements.map((c) => (
            <li key={c.ref}>
              {c.ref} : {c.avant} → {c.apres}
              {c.sous_seuil ? " (sous le seuil)" : ""}
            </li>
          ))}
        </ul>
      )}

      {r.listeCommande.length > 0 && (
        <div style={{ border: "1px dashed #b45309", padding: 12, borderRadius: 8, marginTop: 12 }}>
          <strong>Liste de commande pour l&apos;acheteur (à valider, rien n&apos;est commandé)</strong>
          <ul>
            {r.listeCommande.map((l, i) => (
              <li key={i}>
                {l.libelle} {l.ref ? `(${l.ref})` : ""} : {l.raison}
              </li>
            ))}
          </ul>
          {sousSeuil.length > 0 && <p style={{ fontSize: 13, color: "#555" }}>{sousSeuil.length} référence(s) passée(s) sous le seuil.</p>}
        </div>
      )}

      {r.garantie && (
        <div style={{ border: "1px dashed #b45309", padding: 12, borderRadius: 8, marginTop: 12 }}>
          <strong>Réclamation garantie (brouillon)</strong>
          <p style={{ margin: "4px 0" }}>{r.garantie.verification}</p>
          <ul>
            {r.garantie.pieces.map((p) => (
              <li key={p.ref}>
                {p.libelle} ({p.ref}), {p.marque}, équipement {p.equipement_id}, garantie {p.delai_mois} mois
              </li>
            ))}
          </ul>
        </div>
      )}

      {r.localisation && (
        <p style={{ fontSize: 13, color: "#555" }}>
          Position relevée à la fin de l&apos;intervention :{" "}
          <a href={`https://www.google.com/maps?q=${r.localisation.latitude},${r.localisation.longitude}`} target="_blank" rel="noreferrer">
            voir sur la carte
          </a>
        </p>
      )}
    </section>
  );
}

// Types minimaux pour l'API de reconnaissance vocale (non typée dans TypeScript par défaut).
type SpeechEvent = { results: { length: number; [i: number]: { 0: { transcript: string; confidence: number } } } };
type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: SpeechEvent) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
};
