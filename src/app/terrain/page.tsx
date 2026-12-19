"use client";

import { useEffect, useRef, useState } from "react";
import clientsJson from "@/demo-data/clients.json";
import catalogueJson from "@/demo-data/catalogue.json";
import stockJson from "@/demo-data/stock.json";
import type { Stock } from "@/lib/post-intervention";
import { lireMouvements, ecrireMouvements } from "@/lib/stock-pilotage";
import { COMPTE_VIDE, LIBELLE_CHAMP, champsManquants, type Champ, type Compte } from "@/lib/compte-rendu";
import { ajouterOuRemplacer, lireBoite, type Intervention } from "@/lib/boite";
import { jourDe, planningDe } from "@/lib/planning-technicien";
import { ajouterJours, ajouterRevisite, DELAI_REVISITE_JOURS, EVENEMENT_AGENDA, jourLocal } from "@/lib/agenda";
import techniciensJson from "@/demo-data/techniciens.json";
import { transcrire } from "@/lib/dictee";
import { brouillonDepuis } from "@/lib/facture-edition";
import type { Statut } from "@/lib/pricing";

type Site = { client_ref: string; raison_sociale: string; ville: string; contrat: { formule: string } | null };
const SITES = clientsJson as Site[];
const REFS_PIECES = new Set((catalogueJson as { ref: string }[]).map((p) => p.ref));
const CLE_STOCK = "brevane-stock";

const STATUT_LIBELLE: Record<Statut, string> = {
  terminee_facturable: "Terminée, facturable",
  a_revenir: "À revenir",
  client_absent: "Client absent",
  client_ferme: "Site fermé",
  autre: "Autre",
};

// Dictées de démonstration : elles nomment le site, comme un vrai compte rendu.
const SCENARIOS: { titre: string; texte: string }[] = [
  {
    titre: "Contrat Confort, pièce posée",
    texte:
      "Issy-les-Moulineaux, Pausa Café Issy. J'ai remplacé le condensateur de démarrage CONDO-UNI-100 et une sonde NTC SONDE-UNI-100. Une heure et demie sur place. Tout fonctionne.",
  },
  {
    titre: "Hors contrat, pièce manquante",
    texte:
      "Saint-Ouen, Pausa Café Saint-Ouen. Je n'ai pas pu finir. Il faut un moteur de ventilateur évaporateur EC, je ne l'avais pas dans le camion. Il faudra revenir. J'ai passé 40 minutes.",
  },
  {
    titre: "Client absent",
    texte: "Saint-Ouen, Pausa Café Saint-Ouen. Client absent, personne n'a ouvert. Je repasse plus tard. Dix minutes sur place.",
  },
];

const EUR = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

// Heure "HH:MM" plus un nombre de minutes.
function ajouterMinutes(creneau: string, minutes: number): string {
  const [h, m] = creneau.split(":").map(Number);
  const total = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export default function Terrain() {
  const [texte, setTexte] = useState("");
  const [enregistrement, setEnregistrement] = useState(false);
  const [micDispo, setMicDispo] = useState(true);
  const [extraction, setExtraction] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [compte, setCompte] = useState<Compte | null>(null);
  const [confiance, setConfiance] = useState<number | null>(null);
  const [saisie, setSaisie] = useState(false);
  const [brouillon, setBrouillon] = useState<Compte>(COMPTE_VIDE);
  const [visiteRetour, setVisiteRetour] = useState(false);
  const [samedi, setSamedi] = useState(false);
  const [stock, setStock] = useState<Stock>(stockJson as Stock);

  const enregistreur = useRef<MediaRecorder | null>(null);
  const [transcription, setTranscription] = useState(false);
  // Lien avec le planning : le technicien choisi et l'intervention planifiée du jour qu'il réalise.
  const [techId, setTechId] = useState("TEC-01");
  const [planifiee, setPlanifiee] = useState("");
  const [planifiees, setPlanifiees] = useState<Intervention[]>([]);
  const rafraichirPlanifiees = () =>
    setPlanifiees(
      lireBoite().filter(
        (i) =>
          planningDe(i).origine === "planning" &&
          !planningDe(i).annulee &&
          planningDe(i).technicien_id === techId &&
          jourDe(i) === jourLocal(new Date()),
      ),
    );
  useEffect(() => {
    rafraichirPlanifiees();
    window.addEventListener(EVENEMENT_AGENDA, rafraichirPlanifiees);
    return () => window.removeEventListener(EVENEMENT_AGENDA, rafraichirPlanifiees);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [techId]);
  const [progression, setProgression] = useState<number | null>(null);
  const compteRef = useRef<Compte | null>(null); // lu par les rappels de la dictée, toujours à jour
  const baseRef = useRef("");
  const confianceRef = useRef<number | null>(null);

  useEffect(() => {
    const sauve = localStorage.getItem(CLE_STOCK);
    if (sauve) setStock(JSON.parse(sauve));
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") setMicDispo(false);
  }, []);

  function majCompte(c: Compte | null) {
    compteRef.current = c;
    setCompte(c);
  }

  // Dictée : enregistrement du micro, puis transcription open source (Whisper) dans le navigateur.
  // Sans complément, on repart de zéro (redictée). Avec complément, le compte rendu est conservé.
  function demarrerVocal(complement: boolean) {
    if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") return;
    setErreur("");
    setSaisie(false);
    if (!complement) {
      majCompte(null);
      setConfiance(null);
      confianceRef.current = null;
      baseRef.current = "";
      setTexte("");
    } else {
      baseRef.current = texte;
    }

    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((flux) => {
        const morceaux: Blob[] = [];
        const enr = new MediaRecorder(flux);
        enregistreur.current = enr;
        enr.ondataavailable = (e) => {
          if (e.data.size) morceaux.push(e.data);
        };
        enr.onstop = async () => {
          flux.getTracks().forEach((piste) => piste.stop());
          setEnregistrement(false);
          const blob = new Blob(morceaux, { type: enr.mimeType });
          if (blob.size === 0) return setErreur("Rien n'a été enregistré. Redictez ou saisissez.");
          setTranscription(true);
          try {
            const t = await transcrire(blob, (p) => setProgression(p));
            if (!t) return setErreur("Rien n'a été entendu. Redictez ou saisissez.");
            setTexte((baseRef.current ? baseRef.current + " " : "") + t);
            await extraire(t);
          } catch (e) {
            setErreur("Transcription impossible : " + (e instanceof Error ? e.message : "erreur inconnue") + ". Saisissez le texte.");
          } finally {
            setTranscription(false);
            setProgression(null);
          }
        };
        enr.start();
        setEnregistrement(true);
      })
      .catch(() => setErreur("Micro refusé ou indisponible : saisissez le compte rendu."));
  }

  function arreterVocal() {
    enregistreur.current?.stop();
  }

  // Envoie la dictée à l'extraction. Le serveur renvoie les champs et la liste des obligatoires manquants.
  async function extraire(t: string, depuis: Compte | null = compteRef.current, base?: string) {
    setExtraction(true);
    setErreur("");
    try {
      const res = await fetch("/api/extraire", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: t, compte: depuis }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur inconnue");
      majCompte(data.compte as Compte);
      if (base !== undefined) setTexte(base);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
    } finally {
      setExtraction(false);
    }
  }

  function scenario(s: { titre: string; texte: string }) {
    setTexte(s.texte);
    majCompte(null);
    setConfiance(null);
    confianceRef.current = null;
    extraire(s.texte, null);
  }

  function ouvrirSaisie() {
    setBrouillon(compte ?? COMPTE_VIDE);
    setSaisie(true);
  }

  // Applique la saisie manuelle : pièces au format "REF, REF" (quantité 1), manquantes séparées par des virgules.
  function appliquerSaisie() {
    const pieces = brouillon.pieces
      .map((p) => ({ ref: p.ref.trim(), quantite: p.quantite }))
      .filter((p) => p.ref);
    const inconnues = pieces.filter((p) => !REFS_PIECES.has(p.ref)).map((p) => `Référence inconnue : ${p.ref}`);
    majCompte({
      ...brouillon,
      pieces: pieces.filter((p) => REFS_PIECES.has(p.ref)),
      pieces_manquantes: [...brouillon.pieces_manquantes.filter((x) => !x.startsWith("Référence inconnue")), ...inconnues],
    });
    setSaisie(false);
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

  async function envoyerCompteRendu() {
    if (!compte) return;
    // Site de l'intervention planifiée choisie, si la dictée ne le nomme pas.
    const planifieeEnvoi = planifiee ? lireBoite().find((i) => i.id === planifiee) : undefined;
    const compteEnvoi: Compte = planifieeEnvoi && !compte.lieu_ref ? { ...compte, lieu_ref: planifieeEnvoi.client.client_ref } : compte;
    setEnvoi(true);
    setErreur("");
    setConfirmation("");
    try {
      const loc = await position();
      const res = await fetch("/api/envoyer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          compte: compteEnvoi,
          stock,
          visite_de_retour: visiteRetour,
          samedi_ou_astreinte: samedi,
          confiance_dictee: confianceRef.current,
          ...(loc ?? {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Envoi impossible");

      // Le stock est mis à jour dans ce navigateur (prototype : pas de base de données).
      setStock(data.stock.stockApres);
      localStorage.setItem(CLE_STOCK, JSON.stringify(data.stock.stockApres));
      // Journal des mouvements : chaque pièce consommée sur cette intervention.
      const jourCr = jourLocal(new Date());
      const mouvementsCr = (data.stock.changements as { ref: string; avant: number; apres: number }[])
        .filter((c) => c.apres !== c.avant)
        .map((c, i) => ({
          id: `cr-${Date.now()}-${i}`,
          jour: jourCr,
          ref: c.ref,
          delta: c.apres - c.avant,
          origine: "cr" as const,
          reference: `Intervention ${data.client.raison_sociale}`,
        }));
      ecrireMouvements([...lireMouvements(), ...mouvementsCr]);

      const prevu = planifiee ? lireBoite().find((i) => i.id === planifiee) : undefined;
      const creneauPrevu = prevu ? planningDe(prevu).creneau : null;
      // Fin effective : l'heure dictée, sinon début prévu plus durée de la dictée.
      const finEffective = compte.heure_fin ?? (creneauPrevu && compte.duree_minutes ? ajouterMinutes(creneauPrevu, compte.duree_minutes) : null);
      const item: Intervention = {
        id: prevu ? prevu.id : `${Date.now()}`,
        date: prevu ? prevu.date : new Date().toISOString(),
        client: { ...data.client, region: data.client.region },
        compte,
        statut: compte.statut!,
        comprehension: data.comprehension,
        surete: data.surete,
        devis: data.devis,
        facture: data.facture
          ? { numero: data.facture.numero, date_facture: data.facture.date_facture, total_ht: data.facture.total_ht, total_ttc: data.facture.total_ttc }
          : null,
        email: data.email,
        brouillon: data.facture && data.email
          ? brouillonDepuis({
              numero: data.facture.numero,
              date: data.facture.date_facture.slice(0, 10),
              client: { raison: data.client.raison_sociale, adresse: data.client.adresse, reference: data.client.client_ref },
              lignes: data.devis.lignes,
              mail: data.email,
            })
          : null,
        suite: data.suite,
        localisation: data.localisation,
        envoi: null,
        planning: prevu ? { ...planningDe(prevu), validee: true, fin_effective: finEffective } : null,
      };
      ajouterOuRemplacer(item);
      rafraichirPlanifiees();
      setPlanifiee("");

      // À repasser : une revisite est créée à J+2, ou au délai dicté (« revenir dans trois jours »).
      let suiteRevisite = "";
      if (compte.statut === "a_revenir" || compte.statut === "client_absent") {
        const jour = ajouterJours(jourLocal(new Date()), compte.revisite_jours ?? DELAI_REVISITE_JOURS);
        ajouterRevisite({
          id: `rev-${item.id}`,
          client_ref: data.client.client_ref,
          raison_sociale: data.client.raison_sociale,
          jour,
          origine: item.id,
          etat: "planifiee",
        });
        const [a, m, j] = jour.split("-");
        suiteRevisite = ` Revisite planifiée le ${j}/${m}/${a}.`;
      }

      setConfirmation(
        item.facture
          ? `Compte rendu envoyé au gestionnaire. Facture ${item.facture.numero} en attente de validation.`
          : "Compte rendu envoyé au gestionnaire. Pas de facture pour ce scénario.",
      );
      if (suiteRevisite) setConfirmation((c) => c + suiteRevisite);
      majCompte(null);
      setTexte("");
      setConfiance(null);
      confianceRef.current = null;
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Erreur inconnue");
    } finally {
      setEnvoi(false);
    }
  }

  const manquants: Champ[] = champsManquants(compte ?? COMPTE_VIDE);
  const busy = enregistrement || extraction || transcription;

  return (
    <main style={{ maxWidth: 760 }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, marginTop: 0 }}>Compte rendu après intervention</h1>
      <p style={{ color: "#6b7280", marginTop: 4 }}>
        Dictez ce qui s&apos;est passé. La transcription se fait dans votre navigateur (Whisper, open source) : l&apos;audio ne quitte pas votre appareil.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        {SCENARIOS.map((s) => (
          <button key={s.titre} type="button" disabled={busy} onClick={() => scenario(s)} style={{ padding: "8px 12px" }}>
            Scénario : {s.titre}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {!enregistrement ? (
          <button
            type="button"
            onClick={() => demarrerVocal(false)}
            disabled={!micDispo || busy}
            style={{ padding: "14px 22px", fontSize: 16, background: "#146aff", color: "#fff", border: "none", borderRadius: 14 }}
          >
            {compte ? "Redicter" : "Dicter le compte rendu"}
          </button>
        ) : (
          <button
            type="button"
            onClick={arreterVocal}
            style={{ padding: "14px 22px", fontSize: 16, background: "#e40014", color: "#fff", border: "none", borderRadius: 14 }}
          >
            Arrêter l&apos;enregistrement
          </button>
        )}
        {!micDispo && <span style={{ color: "#6b7280" }}>Micro non disponible dans ce navigateur : utilisez la saisie.</span>}
        {transcription && (
          <span style={{ color: "#6b7280" }}>
            {progression !== null && progression < 100 ? `Téléchargement du modèle de reconnaissance (première fois) : ${progression} %` : "Transcription en cours…"}
          </span>
        )}
        {extraction && <span style={{ color: "#6b7280" }}>Lecture de la dictée…</span>}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end", marginTop: 12 }}>
        <label>
          Technicien
          <br />
          <select
            value={techId}
            onChange={(e) => {
              setTechId(e.target.value);
              setPlanifiee("");
            }}
            style={{ padding: 6 }}
          >
            {(techniciensJson as { id: string; nom: string }[]).map((t) => (
              <option key={t.id} value={t.id}>
                {t.nom}
              </option>
            ))}
          </select>
        </label>
        <label>
          Intervention planifiée aujourd&apos;hui
          <br />
          <select
            value={planifiee}
            onChange={(e) => {
              setPlanifiee(e.target.value);
              // Le site vient de l'intervention planifiée choisie.
              const choisie = planifiees.find((i) => i.id === e.target.value);
              if (choisie && compte) majCompte({ ...compte, lieu_ref: choisie.client.client_ref });
            }}
            style={{ padding: 6, minWidth: 260 }}
          >
            <option value="">Nouvelle intervention (hors planning)</option>
            {planifiees.map((i) => (
              <option key={i.id} value={i.id}>
                {planningDe(i).creneau ?? "sans heure"} | {i.client.raison_sociale}
              </option>
            ))}
          </select>
        </label>
        <label>
          Heure de fin effective
          <br />
          <input
            type="time"
            value={compte?.heure_fin ?? ""}
            disabled={!compte}
            onChange={(e) => compte && majCompte({ ...compte, heure_fin: e.target.value || null })}
            style={{ padding: 6 }}
          />
        </label>
      </div>

      <label style={{ display: "block", marginTop: 16 }}>
        Dictée
        <textarea
          value={texte}
          onChange={(e) => {
            setTexte(e.target.value);
            setConfiance(null);
            confianceRef.current = null;
          }}
          rows={4}
          style={{ display: "block", width: "100%", padding: 10, marginTop: 4 }}
        />
      </label>

      {erreur && <p style={{ color: "crimson", marginTop: 12 }}>{erreur}</p>}
      {confirmation && <p style={{ color: "#2f855a", marginTop: 12 }}>{confirmation}</p>}

      {compte && (
        <section style={{ marginTop: 20, borderTop: "1px solid #e5e8ed", paddingTop: 16 }}>
          <h2 style={{ fontSize: 17, fontWeight: 500, marginTop: 0 }}>Champs du compte rendu</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <tbody>
              <Ligne champ="lieu" manquants={manquants} valeur={SITES.find((s) => s.client_ref === compte.lieu_ref)?.raison_sociale ?? null} />
              <Ligne champ="duree" manquants={manquants} valeur={compte.duree_minutes ? `${compte.duree_minutes} min sur site` : null} />
              <Ligne champ="statut" manquants={manquants} valeur={compte.statut ? STATUT_LIBELLE[compte.statut] : null} />
              <Ligne
                champ="pieces"
                manquants={manquants}
                valeur={
                  compte.pieces.length
                    ? compte.pieces.map((p) => `${p.ref} × ${p.quantite}`).join(", ")
                    : compte.aucune_piece
                      ? "Aucune pièce posée"
                      : compte.statut === "terminee_facturable" || !compte.statut
                        ? null
                        : "Non demandé pour ce scénario"
                }
              />
              {(compte.statut === "a_revenir" || compte.pieces_manquantes.length > 0) && (
                <Ligne
                  champ="pieces_manquantes"
                  manquants={manquants}
                  valeur={compte.pieces_manquantes.length ? compte.pieces_manquantes.join(", ") : null}
                />
              )}
            </tbody>
          </table>

          {manquants.length > 0 && !saisie && (
            <div style={{ marginTop: 14, border: "1px dashed #e40014", borderRadius: 14, padding: 12 }}>
              <div style={{ color: "#e40014", fontSize: 14 }}>
                Il manque une information obligatoire. Choisissez une action :
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <button type="button" onClick={() => demarrerVocal(false)} disabled={busy || enregistrement} style={{ padding: "8px 12px" }}>
                  Redicter
                </button>
                <button type="button" onClick={ouvrirSaisie} disabled={busy} style={{ padding: "8px 12px" }}>
                  Saisir
                </button>
                <button type="button" onClick={() => demarrerVocal(true)} disabled={busy || enregistrement} style={{ padding: "8px 12px" }}>
                  Dicter un complément
                </button>
              </div>
            </div>
          )}

          {saisie && (
            <div style={{ marginTop: 14, border: "1px solid #e5e8ed", borderRadius: 14, padding: 12, fontSize: 14 }}>
              <label style={{ display: "block" }}>
                Lieu d&apos;intervention
                <select
                  value={brouillon.lieu_ref ?? ""}
                  onChange={(e) => setBrouillon({ ...brouillon, lieu_ref: e.target.value || null })}
                  style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
                >
                  <option value="">Choisir un site</option>
                  {SITES.map((s) => (
                    <option key={s.client_ref} value={s.client_ref}>
                      {s.raison_sociale} ({s.contrat ? `contrat ${s.contrat.formule}` : "hors contrat"})
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: "block", marginTop: 8 }}>
                Durée sur site (minutes)
                <input
                  type="number"
                  min={1}
                  value={brouillon.duree_minutes ?? ""}
                  onChange={(e) => setBrouillon({ ...brouillon, duree_minutes: e.target.value ? Number(e.target.value) : null })}
                  style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
                />
              </label>
              <label style={{ display: "block", marginTop: 8 }}>
                Type de scénario
                <select
                  value={brouillon.statut ?? ""}
                  onChange={(e) => setBrouillon({ ...brouillon, statut: (e.target.value || null) as Statut | null })}
                  style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
                >
                  <option value="">Choisir</option>
                  {(Object.keys(STATUT_LIBELLE) as Statut[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUT_LIBELLE[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ display: "block", marginTop: 8 }}>
                Pièces consommées (références séparées par des virgules, une pièce chacune)
                <input
                  value={brouillon.pieces.map((p) => p.ref).join(", ")}
                  onChange={(e) =>
                    setBrouillon({
                      ...brouillon,
                      pieces: e.target.value.split(",").map((r) => ({ ref: r.trim(), quantite: 1 })).filter((p) => p.ref),
                    })
                  }
                  style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
                />
              </label>
              <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={brouillon.aucune_piece}
                  onChange={(e) => setBrouillon({ ...brouillon, aucune_piece: e.target.checked })}
                />
                Aucune pièce posée
              </label>
              <label style={{ display: "block", marginTop: 8 }}>
                Pièces manquantes (libellés séparés par des virgules)
                <input
                  value={brouillon.pieces_manquantes.join(", ")}
                  onChange={(e) =>
                    setBrouillon({ ...brouillon, pieces_manquantes: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })
                  }
                  style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
                />
              </label>
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button type="button" onClick={appliquerSaisie} style={{ padding: "8px 12px", background: "#146aff", color: "#fff", border: "none", borderRadius: 10 }}>
                  Appliquer
                </button>
                <button type="button" onClick={() => setSaisie(false)} style={{ padding: "8px 12px" }}>
                  Annuler
                </button>
              </div>
            </div>
          )}

          {manquants.length === 0 && !saisie && (
            <div style={{ marginTop: 16 }}>
              <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 14 }}>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="checkbox" checked={visiteRetour} onChange={(e) => setVisiteRetour(e.target.checked)} />
                  Visite de retour déjà planifiée
                </label>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="checkbox" checked={samedi} onChange={(e) => setSamedi(e.target.checked)} />
                  Samedi ou astreinte (+50 % sur la main-d&apos;œuvre)
                </label>
              </div>
              <button
                type="button"
                onClick={envoyerCompteRendu}
                disabled={envoi || busy}
                style={{ marginTop: 12, padding: "12px 20px", fontSize: 16, background: "#2f855a", color: "#fff", border: "none", borderRadius: 14 }}
              >
                {envoi ? "Envoi en cours…" : "Envoyer le compte rendu"}
              </button>
            </div>
          )}
        </section>
      )}

      <details style={{ marginTop: 32, color: "#6b7280" }}>
        <summary>Stock du prototype</summary>
        <p>Le stock est gardé dans ce navigateur. Il part de l&apos;export de l&apos;entreprise.</p>
        <button
          type="button"
          onClick={() => {
            localStorage.removeItem(CLE_STOCK);
            setStock(stockJson as Stock);
          }}
        >
          Réinitialiser le stock
        </button>
        <p style={{ fontSize: 13 }}>{stock.length} références suivies.</p>
      </details>
    </main>
  );
}

// Une ligne du tableau des champs : valeur, ou « À renseigner » en rouge si le champ manque.
function Ligne({ champ, manquants, valeur }: { champ: Champ; manquants: Champ[]; valeur: string | null }) {
  const manque = manquants.includes(champ);
  return (
    <tr style={{ borderBottom: "1px solid #e5e8ed", verticalAlign: "top" }}>
      <td style={{ padding: "6px 0", width: "38%", color: "#6b7280" }}>{LIBELLE_CHAMP[champ]}</td>
      <td style={{ padding: "6px 0", color: manque ? "#e40014" : "#1e2939", fontWeight: manque ? 500 : 400 }}>
        {valeur ?? "À renseigner"}
      </td>
    </tr>
  );
}
